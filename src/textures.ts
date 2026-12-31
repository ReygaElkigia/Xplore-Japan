import { type EmbeddedImage, GltfImageLoader, GltfLoaderUtil, Sampler, TextureMinificationFilter } from "cesium";
import type { PhotoReply, PhotoRequest } from "./photo.worker";
import { memory } from "./sheet";

/**
 * Buildings only take the colour of their walls from the photo. A sixteenth of the
 * size is enough for that, and takes hardly any memory. Some photos in the source
 * data are 8192 pixels wide, and take 270 MB each while they are open.
 */
const COLOR_ONLY = 1 / 16;
/** So only a few are open at the same time: this many files, and millions of pixels on a computer and on a phone. */
const AT_ONCE = 6;
const PIXELS = 210;
const PIXELS_LITTLE = 70;
let [open, pixels] = [0, 0];
const queue: { size: number; go: () => void }[] = [];

/** Lets the next ones in line begin, as long as there is room. A very large one still gets its turn alone. */
function begin(): void {
  while (queue.length && open < AT_ONCE && (!open || pixels + queue[0].size <= (memory.little ? PIXELS_LITTLE : PIXELS))) {
    const { size, go } = queue.shift()!;
    open++;
    pixels += size;
    go();
  }
}

async function shrink(o: EmbeddedImage): Promise<ImageBitmap> {
  const [width, height] = sizeOf(o.uint8Array) ?? [4096, 4096];
  const size = (width * height) / 1e6;
  await new Promise<void>((go) => {
    queue.push({ size, go });
    begin();
  });
  try {
    const [small, low] = [width, height].map((n) => Math.max(1, Math.round(n * COLOR_ONLY)));
    return await opened({ id: next++, bytes: o.uint8Array.slice(), type: o.format, width: small, height: low });
  } finally {
    open--;
    pixels -= size;
    begin();
  }
}

/**
 * The browser opens a picture beside the page, but makes it small in the page itself. That is a tenth of
 * a second for the largest ones, in which nothing else can move, so it happens in a worker.
 */
let worker: Worker | undefined;
const waiting = new Map<number, (reply: PhotoReply) => void>();
let next = 0;

async function opened(request: PhotoRequest): Promise<ImageBitmap> {
  if (!worker) {
    worker = new Worker(new URL("./photo.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<PhotoReply>) => {
      waiting.get(data.id)?.(data);
      waiting.delete(data.id);
    };
  }
  const { image } = await new Promise<PhotoReply>((resolve) => {
    waiting.set(request.id, resolve);
    worker!.postMessage(request, [request.bytes.buffer]);
  });
  if (!image) throw new Error("Could not open a photo of a building");
  return image;
}

/** Width and height as the file itself tells them, to make a picture small while it is opened. */
function sizeOf(bytes: Uint8Array): [width: number, height: number] | undefined {
  const text = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  const [low, high] = [(at: number) => bytes[at] | (bytes[at + 1] << 8), (at: number) => (bytes[at] << 8) | bytes[at + 1]];
  if (text(0) === "RIFF") {
    const kind = text(12);
    if (kind === "VP8 ") return [low(26) & 0x3fff, low(28) & 0x3fff];
    if (kind === "VP8L") return [(low(21) & 0x3fff) + 1, (((low(23) << 2) | (bytes[22] >> 6)) & 0x3fff) + 1];
    if (kind === "VP8X") return [(low(24) | (bytes[26] << 16)) + 1, (low(27) | (bytes[29] << 16)) + 1];
  }
  if (text(1) === "PNG\r") return [high(18), high(22)];
  if (high(0) === 0xffd8)
    for (let at = 2; at < bytes.length - 9; at += 2 + high(at + 2)) {
      // The part that says how large it is. Three of these numbers mean something else.
      const part = bytes[at + 1];
      if (part >= 0xc0 && part <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(part)) return [high(at + 7), high(at + 5)];
    }
}

/** Makes Cesium load only the small versions of the photos. Call it before the first city data loads. */
export function prepareTextures(): void {
  // Many tiles hold the same photo dozens of times. Unpack it once.
  const recent = new Map<string, Promise<unknown>>();
  GltfImageLoader._loadImageFromTypedArray = (o) => {
    const key = fingerprint(o.uint8Array);
    let image = recent.get(key);
    if (!image) {
      image = shrink(o);
      image.catch(() => recent.delete(key));
      recent.set(key, image);
      if (recent.size > 200) recent.delete(recent.keys().next().value!);
    }
    return image;
  };

  // Facades run away from you along a street. Without anisotropic filtering they
  // smear, and without mip levels they shimmer.
  const createSampler = GltfLoaderUtil.createSampler;
  GltfLoaderUtil.createSampler = (o) => {
    const { wrapS, wrapT, magnificationFilter } = createSampler(o);
    const minificationFilter = TextureMinificationFilter.LINEAR_MIPMAP_LINEAR;
    return new Sampler({ wrapS, wrapT, magnificationFilter, minificationFilter, maximumAnisotropy: 8 });
  };
}

/** Tells files apart by their length and some four thousand of their bytes. */
function fingerprint(bytes: Uint8Array): string {
  let hash = 2_166_136_261;
  const step = Math.max(1, Math.floor(bytes.length / 4096));
  for (let i = 0; i < bytes.length; i += step) hash = Math.imul(hash ^ bytes[i], 16_777_619);
  return `${bytes.length} ${hash}`;
}

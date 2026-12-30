import {
  CompressedTextureBuffer,
  type EmbeddedImage,
  GltfImageLoader,
  GltfLoaderUtil,
  PixelDatatype,
  PixelFormat,
  Sampler,
  TextureMinificationFilter,
} from "cesium";
import type { CompressReply, CompressRequest } from "./compress.worker";

/**
 * Most buildings only take the colour of their walls from the photo. A sixteenth
 * of the size is enough for that, and takes hardly any memory.
 */
const COLOR_ONLY = 1 / 16;
let photos = false;
/** For landmarks: keep the photos large enough to look at. */
export function keepPhotos(keep: boolean): void {
  photos = keep;
}

/** Unpacked, a photo can take 350 MB, so only a few are open at the same time. */
const AT_ONCE = 4;
/** Files below this many bytes are small pictures that need not wait. */
const SMALL = 120_000;
let open = 0;
const queue: (() => void)[] = [];

async function shrink(o: EmbeddedImage, scaleFor: (longest: number) => number): Promise<ImageBitmap> {
  const waits = o.uint8Array.length > SMALL;
  if (waits && open >= AT_ONCE) await new Promise<void>((resolve) => queue.push(resolve));
  if (waits) open++;
  try {
    const options: ImageBitmapOptions = { premultiplyAlpha: "none", colorSpaceConversion: "none" };
    const image = await createImageBitmap(new Blob([o.uint8Array], { type: o.format }), options);
    const scale = scaleFor(Math.max(image.width, image.height));
    if (scale >= 1) return image;
    const resizeWidth = Math.max(1, Math.round(image.width * scale));
    const resizeHeight = Math.max(1, Math.round(image.height * scale));
    const small = await createImageBitmap(image, { ...options, resizeWidth, resizeHeight, resizeQuality: "medium" });
    image.close();
    return small;
  } finally {
    if (waits) {
      open--;
      queue.shift()?.();
    }
  }
}

/** Whether the graphics chip can use BC1 textures. Most phones can't. */
const hasBc1 = () =>
  !!document.createElement("canvas").getContext("webgl2")?.getExtension("WEBGL_compressed_texture_s3tc");

/**
 * Some facade photos in the source data are 8192 pixels wide and take 350 MB of
 * graphics memory each as plain images. Together they fill the memory, and then
 * buildings are thrown out and fetched again all the time. Compressed, they stay
 * sharp and all fit. Without support for that, photos are made smaller instead.
 */
export function prepareTextures(): void {
  const plain = GltfImageLoader._loadImageFromTypedArray;

  if (hasBc1()) {
    const worker = new Worker(new URL("./compress.worker.ts", import.meta.url), { type: "module" });
    const waiting = new Map<number, (reply: CompressReply) => void>();
    let next = 0;
    let broken = false;
    worker.onmessage = ({ data }: MessageEvent<CompressReply>) => {
      waiting.get(data.id)?.(data);
      waiting.delete(data.id);
    };
    worker.onerror = () => {
      broken = true;
      for (const [id, resolve] of waiting) resolve({ id });
      waiting.clear();
    };
    GltfImageLoader._loadImageFromTypedArray = async (o) => {
      if (!photos) return shrink(o, () => COLOR_ONLY);
      if (broken) return plain(o);
      const alpha = hasAlpha(o);
      const id = next++;
      const bytes = o.uint8Array.slice();
      const { width, height, levels } = await new Promise<CompressReply>((resolve) => {
        waiting.set(id, resolve);
        const request: CompressRequest = { id, bytes, type: o.format, limit: 2048, alpha };
        worker.postMessage(request, [bytes.buffer]);
      });
      if (!width || !height || !levels) return plain(o);
      const format = alpha ? PixelFormat.RGBA_DXT5 : PixelFormat.RGB_DXT1;
      return levels.map(
        (data, i) =>
          new CompressedTextureBuffer(format, PixelDatatype.UNSIGNED_BYTE, Math.max(1, width >> i), Math.max(1, height >> i), data),
      );
    };
  } else {
    GltfImageLoader._loadImageFromTypedArray = (o) => shrink(o, photos ? (longest) => 1024 / longest : () => COLOR_ONLY);
  }

  // Many tiles hold the same photo dozens of times. Unpack it once.
  const load = GltfImageLoader._loadImageFromTypedArray;
  const recent = new Map<string, Promise<unknown>>();
  GltfImageLoader._loadImageFromTypedArray = (o) => {
    const key = `${photos} ${fingerprint(o.uint8Array)}`;
    let image = recent.get(key);
    if (!image) {
      image = load(o);
      image.catch(() => recent.delete(key));
      recent.set(key, image);
      if (recent.size > (photos ? 12 : 200)) recent.delete(recent.keys().next().value!);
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

function hasAlpha({ uint8Array: b, format }: EmbeddedImage): boolean {
  if (format === "image/png") return b[25] === 4 || b[25] === 6;
  if (format !== "image/webp" || b.length < 30) return false;
  // The third letter after "VP8" tells the variant: X (extended) or L (lossless).
  return (b[15] === 0x58 && (b[20] & 0x10) !== 0) || (b[15] === 0x4c && (b[24] & 0x10) !== 0);
}

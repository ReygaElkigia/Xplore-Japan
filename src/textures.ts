import { type EmbeddedImage, GltfImageLoader, GltfLoaderUtil, Sampler, TextureMinificationFilter } from "cesium";

/**
 * Buildings only take the colour of their walls from the photo. A sixteenth of the
 * size is enough for that, and takes hardly any memory. Some photos in the source
 * data are 8192 pixels wide and take 350 MB each.
 */
const COLOR_ONLY = 1 / 16;
/** So only a few are open at the same time. */
const AT_ONCE = 4;
/** Files below this many bytes are small pictures that need not wait. */
const SMALL = 120_000;
let open = 0;
const queue: (() => void)[] = [];

async function shrink(o: EmbeddedImage): Promise<ImageBitmap> {
  const waits = o.uint8Array.length > SMALL;
  if (waits && open >= AT_ONCE) await new Promise<void>((resolve) => queue.push(resolve));
  if (waits) open++;
  try {
    const options: ImageBitmapOptions = { premultiplyAlpha: "none", colorSpaceConversion: "none" };
    const image = await createImageBitmap(new Blob([o.uint8Array], { type: o.format }), options);
    const resizeWidth = Math.max(1, Math.round(image.width * COLOR_ONLY));
    const resizeHeight = Math.max(1, Math.round(image.height * COLOR_ONLY));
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

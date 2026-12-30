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
      if (broken) return plain(o);
      const alpha = hasAlpha(o);
      const id = next++;
      const bytes = o.uint8Array.slice();
      const { width, height, levels } = await new Promise<CompressReply>((resolve) => {
        waiting.set(id, resolve);
        const request: CompressRequest = { id, bytes, type: o.format, limit: 4096, alpha };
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
    GltfImageLoader._loadImageFromTypedArray = async (o) => {
      const options: ImageBitmapOptions = { premultiplyAlpha: "none", colorSpaceConversion: "none" };
      const image = await createImageBitmap(new Blob([o.uint8Array], { type: o.format }), options);
      const scale = 1024 / Math.max(image.width, image.height);
      if (scale >= 1) return image;
      const resizeWidth = Math.max(1, Math.round(image.width * scale));
      const resizeHeight = Math.max(1, Math.round(image.height * scale));
      const small = await createImageBitmap(image, { ...options, resizeWidth, resizeHeight, resizeQuality: "medium" });
      image.close();
      return small;
    };
  }

  // Facades run away from you along a street. Without anisotropic filtering they
  // smear, and without mip levels they shimmer.
  const createSampler = GltfLoaderUtil.createSampler;
  GltfLoaderUtil.createSampler = (o) => {
    const { wrapS, wrapT, magnificationFilter } = createSampler(o);
    const minificationFilter = TextureMinificationFilter.LINEAR_MIPMAP_LINEAR;
    return new Sampler({ wrapS, wrapT, magnificationFilter, minificationFilter, maximumAnisotropy: 8 });
  };
}

function hasAlpha({ uint8Array: b, format }: EmbeddedImage): boolean {
  if (format === "image/png") return b[25] === 4 || b[25] === 6;
  if (format !== "image/webp" || b.length < 30) return false;
  // The third letter after "VP8" tells the variant: X (extended) or L (lossless).
  return (b[15] === 0x58 && (b[20] & 0x10) !== 0) || (b[15] === 0x4c && (b[24] & 0x10) !== 0);
}

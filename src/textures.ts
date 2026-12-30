/** Largest side, in pixels. WebP images are atlases for a whole tile; JPEGs show a single wall. */
const LIMITS: Record<string, number> = { "image/webp": 2048, "image/jpeg": 512 };

/**
 * Some facade photos in the source data are 8192 pixels wide and take 350 MB of
 * graphics memory each. A few of them fill the memory budget, and then the city
 * falls back to its blurriest version. This shrinks oversized images while they
 * are being decoded, so the full-size version never reaches the graphics chip.
 */
export function limitTextureSize(): void {
  const decode = window.createImageBitmap.bind(window) as (
    source: ImageBitmapSource,
    options?: ImageBitmapOptions,
  ) => Promise<ImageBitmap>;

  const limited = async (source: ImageBitmapSource, options?: ImageBitmapOptions): Promise<ImageBitmap> => {
    // Only textures from 3D tiles: Cesium asks for those with their colours untouched.
    const limit = source instanceof Blob && options?.colorSpaceConversion === "none" ? LIMITS[source.type] : undefined;
    const size = limit ? await imageSize(source as Blob) : null;
    const scale = limit && size ? limit / Math.max(...size) : 1;
    if (!size || scale >= 1) return decode(source, options);
    return decode(source, {
      ...options,
      resizeWidth: Math.max(1, Math.round(size[0] * scale)),
      resizeHeight: Math.max(1, Math.round(size[1] * scale)),
      resizeQuality: "medium",
    });
  };
  window.createImageBitmap = limited as typeof window.createImageBitmap;
}

/** Reads the dimensions from the file header, without decoding the image. */
async function imageSize(blob: Blob): Promise<[number, number] | null> {
  if (blob.size < 30) return null;
  const v = new DataView(await blob.slice(0, 256 * 1024).arrayBuffer());
  return blob.type === "image/webp" ? webpSize(v) : jpegSize(v);
}

function webpSize(v: DataView): [number, number] | null {
  const u24 = (at: number) => v.getUint16(at, true) | (v.getUint8(at + 2) << 16);
  switch (v.getUint32(12)) {
    case 0x56503858: // "VP8X"
      return [1 + u24(24), 1 + u24(27)];
    case 0x56503820: // "VP8 "
      return [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff];
    case 0x5650384c: { // "VP8L"
      const bits = v.getUint32(21, true);
      return [1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)];
    }
    default:
      return null;
  }
}

function jpegSize(v: DataView): [number, number] | null {
  let at = 2;
  while (at + 9 < v.byteLength && v.getUint8(at) === 0xff) {
    const marker = v.getUint8(at + 1);
    // Start-of-frame markers, leaving out the three in that range that are not.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return [v.getUint16(at + 7), v.getUint16(at + 5)];
    at += 2 + v.getUint16(at + 2);
  }
  return null;
}

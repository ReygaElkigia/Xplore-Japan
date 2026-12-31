/** A photo as the file of a building holds it, and how large it is wanted. */
export interface PhotoRequest {
  id: number;
  bytes: Uint8Array<ArrayBuffer>;
  type: string;
  width: number;
  height: number;
}
export interface PhotoReply {
  id: number;
  /** Nothing when it could not be read. */
  image?: ImageBitmap;
}

self.onmessage = async ({ data: { id, bytes, type, width, height } }: MessageEvent<PhotoRequest>) => {
  const reply: PhotoReply = { id };
  try {
    reply.image = await createImageBitmap(new Blob([bytes], { type }), { premultiplyAlpha: "none", colorSpaceConversion: "none", resizeWidth: width, resizeHeight: height, resizeQuality: "medium" });
  } catch (err) {
    console.warn("Could not open a photo of a building", err);
  }
  self.postMessage(reply, { transfer: reply.image ? [reply.image] : [] });
};

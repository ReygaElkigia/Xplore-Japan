import { type ImageryTypes, type Rectangle, type Request, type TileProviderError, UrlTemplateImageryProvider } from "cesium";
import type { GroundReply, GroundRequest } from "./ground.worker";

/** Finest level of the pictures of the ground. */
export const SHARPEST = 20;

/** Ground that is painted in the browser, see ground.worker.ts. */
export class PaintedGround extends UrlTemplateImageryProvider {
  private readonly worker = new Worker(new URL("./ground.worker.ts", import.meta.url), { type: "module" });
  private readonly waiting = new Map<number, { resolve(image: ImageBitmap): void; reject(err: Error): void }>();
  private next = 0;

  constructor(rectangle: Rectangle) {
    super({ url: "painted", tileWidth: 512, tileHeight: 512, minimumLevel: 5, maximumLevel: SHARPEST, rectangle });
    this.worker.onmessage = ({ data }: MessageEvent<GroundReply>) => {
      const asked = this.waiting.get(data.id);
      this.waiting.delete(data.id);
      if (data.image) asked?.resolve(data.image);
      else asked?.reject(new Error("Could not paint this piece of ground"));
    };
    // That happens while the line is down, and would leave the ground blurred. After so many times in a row, there must be another reason.
    this.errorEvent.addEventListener((error: TileProviderError) => void (error.retry = error.timesRetried < 50));
  }

  override requestImage(x: number, y: number, level: number, _request?: Request): Promise<ImageryTypes> | undefined {
    // Returning nothing makes Cesium ask again later, with the most needed tiles first.
    if (this.waiting.size >= 12) return undefined;
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      const request: GroundRequest = { id, x, y, level };
      this.worker.postMessage(request);
    });
  }
}

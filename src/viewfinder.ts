import type { Stage } from "./stage";

/** Width over height of a photo, how many pixels wide it is, and how much of the window the finder takes. */
const SHAPE = 3 / 2;
const PIXELS = 1_620;
const FILLS = 0.86;
const MOST = 5;
const part = (id: string) => document.getElementById(id)!;

/** What one sees through the camera, and what it takes. */
export class Viewfinder {
  zoom = 1;
  private busy = false;
  private readonly frame = part("finder");

  constructor(private readonly stage: Stage) {}

  get isOpen(): boolean { return !this.frame.hidden; }
  open(): void {
    this.frame.hidden = false;
    this.stage.bodyless = true;
    this.set(1);
  }
  close(): void {
    if (!this.isOpen) return;
    this.set(1);
    this.frame.hidden = true;
    this.stage.bodyless = false;
  }

  /** Brings all of it so many times as close as it is now. */
  closer(times: number): void {
    if (this.isOpen) this.set(this.zoom * times);
  }
  private set(zoom: number): void {
    this.zoom = Math.min(MOST, Math.max(1, zoom));
    this.stage.zoom = this.zoom;
    part("finder-zoom").textContent = `${this.zoom.toFixed(1)}×`;
  }

  /** Takes a photo of what is in the frame. Gives nothing while the last one is still being written. */
  async shoot(): Promise<Blob | undefined> {
    if (this.busy) return;
    this.busy = true;
    try {
      const blink = part("finder-blink");
      blink.classList.remove("on");
      void blink.offsetWidth;
      blink.classList.add("on");
      const { innerWidth: w, innerHeight: h } = window;
      // The same frame as the lines on the screen.
      const wide = Math.min(w, h * SHAPE) * FILLS;
      const picture = Object.assign(document.createElement("canvas"), { width: PIXELS, height: Math.round(PIXELS / SHAPE) });
      this.stage.picture(PIXELS / wide, (canvas) => {
        const k = canvas.width / w;
        picture.getContext("2d")!.drawImage(canvas, ((w - wide) / 2) * k, ((h - wide / SHAPE) / 2) * k, wide * k, (wide / SHAPE) * k, 0, 0, picture.width, picture.height);
      });
      return (await new Promise<Blob | null>((done) => picture.toBlob(done, "image/jpeg", 0.92))) ?? undefined;
    } finally {
      this.busy = false;
    }
  }
}

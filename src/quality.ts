import type { CesiumWidget } from "cesium";

const MIN_SCALE = 0.6;

/** Lowers the render resolution when frames take too long, and restores it when they don't. */
export class AdaptiveQuality {
  private average = 1 / 40;
  private since = 0;

  constructor(private readonly widget: CesiumWidget) {}

  update(dt: number): void {
    // A hidden or stalled tab says nothing about the graphics chip.
    if (dt >= 0.1) return;
    this.average += (dt - this.average) * 0.04;
    this.since += dt;
    if (this.since < 1.5) return;
    const { widget } = this;
    if (this.average > 1 / 28 && widget.resolutionScale > MIN_SCALE) this.set(widget.resolutionScale - 0.1);
    else if (this.average < 1 / 52 && widget.resolutionScale < 1) this.set(widget.resolutionScale + 0.1);
  }

  private set(scale: number): void {
    this.widget.resolutionScale = Math.min(1, Math.max(MIN_SCALE, scale));
    this.since = 0;
  }
}

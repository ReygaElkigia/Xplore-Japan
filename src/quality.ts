import type { CesiumWidget } from "cesium";
import type { Atmosphere } from "./atmosphere";

/** From best to fastest. Resolution goes down first, because that shows the least. */
const LEVELS = [
  { scale: 1, samples: 2, contact: true, shadows: true },
  { scale: 0.9, samples: 2, contact: true, shadows: true },
  { scale: 0.8, samples: 2, contact: true, shadows: true },
  { scale: 0.8, samples: 1, contact: false, shadows: true },
  { scale: 0.7, samples: 1, contact: false, shadows: true },
  { scale: 0.6, samples: 1, contact: false, shadows: false },
];
/** What a laptop without a separate graphics card can keep up with. */
const START = 2;

/** Makes the picture simpler when frames take too long, and restores it when they don't. */
export class AdaptiveQuality {
  private average = 1 / 40;
  private since = 0;
  private level = START;
  /** Phones have far more pixels than anyone can see while walking. */
  private readonly full = Math.min(1, 1.5 / devicePixelRatio);
  /** The best level that turned out too slow here, so it is not tried over and over. */
  private tooSlow = -1;

  constructor(
    private readonly widget: CesiumWidget,
    private readonly atmosphere: Atmosphere,
  ) {}

  update(dt: number): void {
    // A hidden or stalled tab says nothing about the graphics chip.
    if (dt >= 0.1) return;
    this.average += (dt - this.average) * 0.04;
    this.since += dt;
    if (this.since < 1.5) return;
    if (this.average > 1 / 28 && this.level < LEVELS.length - 1) {
      this.tooSlow = this.level;
      this.set(this.level + 1);
    } else if (this.average < 1 / 50 && this.level > this.tooSlow + 1) this.set(this.level - 1);
  }

  /** The map is light work, so it is always sharp. */
  sharp(): void {
    this.widget.resolutionScale = this.full;
  }

  /** For the start in a new place. */
  reset(): void {
    this.average = 1 / 40;
    this.set(this.level);
  }

  private set(level: number): void {
    this.level = level;
    const { scale, samples, contact, shadows } = LEVELS[level];
    this.widget.resolutionScale = scale * this.full;
    if (this.widget.scene.msaaSamples !== samples) this.widget.scene.msaaSamples = samples;
    this.atmosphere.detail = contact;
    this.atmosphere.shadows = shadows;
    this.since = 0;
  }
}

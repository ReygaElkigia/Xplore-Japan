import { shared } from "./shared";

const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));

/** Seconds that breath can be seen for, and between two breaths at rest and after a run. */
const SEEN = 2.2;
const [CALM, QUICK] = [4.6, 2.4];

/** What the weather does right in front of the eyes: drops of rain on the lens, and breath in the cold. See `LENS` in look.ts. */
export class Lens {
  private since = 0;
  private tired = 0;

  /** `covered` is 1 below an open umbrella, `up` the way one looks in radians, and `runs` is 1 while running. */
  update(dt: number, covered: number, up: number, runs: number): void {
    const { rain, flakes, cold, roofed } = shared;
    const falls = Math.max(rain, 0.3 * flakes) * (1 - Math.max(covered, roofed)) * clamp(0.75 + up);
    // They come one by one, and are gone some seconds after it stops.
    shared.lens = clamp(shared.lens + dt * (falls > 0.02 ? 0.16 * falls : -0.14), 0, Math.max(falls, shared.lens));
    this.tired += (runs - this.tired) * (1 - Math.exp(-dt / (runs > this.tired ? 4 : 9)));
    this.since += dt;
    if (this.since > CALM + (QUICK - CALM) * this.tired) this.since = 0;
    // From about eight degrees on, one can see it.
    shared.breath = cold > 0.86 && this.since < SEEN ? this.since / SEEN : 0;
  }
  /** Dry again, somewhere else. */
  clear(): void {
    shared.lens = shared.breath = this.tired = 0;
  }
}

import { Cartesian3 } from "cesium";
import type { Span } from "./mesh";
import type { View } from "./parts";
import type { Placed } from "./wall-fitter";

/** Nobody sees what lies between two houses in the list. But if it has less than so many corners, to draw it takes less time than to start anew after it. */
const GAP = 900;
/** The share of the range of sight at which the mist is so thick that only sky is left, see look.ts. */
const MIST = 0.96;

/** What is the same for all houses. */
export interface Sight {
  /** How far one can see, in metres. */
  view: number;
  /** Goes up whenever a house is hidden or shown. */
  changes: number;
}

/**
 * Of a piece of the city, only the houses are drawn that one can see. Cesium knows no more than the whole piece,
 * with hundreds of them: many are beside or behind the player, others so far away that the mist hides them, and
 * nearly all that have a detailed version are in there a second time, as a simple one that is not shown.
 */
export class HousesInView {
  private readonly shown: Uint8Array;
  private changes = -1;
  private frame = -1;
  private volume?: object;
  private last: Span[] = [];

  constructor(
    private readonly part: Placed,
    /** The ways east, north and up along which it was measured. */
    private readonly axes: Cartesian3[],
    private readonly sight: Sight,
    /** Under a house, nobody sees the floor. Under a bridge one does. */
    private readonly floors: boolean,
    private readonly hidden?: (owner: number) => boolean,
  ) {
    this.shown = new Uint8Array(part.stretches.length / 4);
  }

  /** The corners to be drawn. */
  choose({ map, volume, eye, frame }: View): Span[] {
    const { stretches, sizes, origin } = this.part;
    // The depths of a picture are drawn before its colours, and both need the same.
    if (this.frame === frame && this.volume === volume) return this.last;
    if (this.changes !== this.sight.changes) this.look();
    const { shown, axes } = this;
    // The sides of what is seen, from the origin of the piece and along its axes.
    const planes = volume.planes.map((plane) => {
      const [a, b, c] = axes.map((axis) => axis.x * plane.x + axis.y * plane.y + axis.z * plane.z);
      return [a, b, c, origin.x * plane.x + origin.y * plane.y + origin.z * plane.z + plane.w, Math.abs(a), Math.abs(b), Math.abs(c)];
    });
    const away = Cartesian3.subtract(eye, origin, new Cartesian3());
    const [east, north] = axes.map((axis) => Cartesian3.dot(axis, away));
    // Shadows also come from what stands in the mist.
    const far = map === undefined ? (this.sight.view * MIST + 1) ** 2 : Infinity;
    const spans: Span[] = [];
    let end = -Infinity;
    next: for (let i = 0; i < shown.length; i++) {
      if (!shown[i]) continue;
      const [x, y, z, wide, deep, high] = [sizes[i * 6], sizes[i * 6 + 1], sizes[i * 6 + 2], sizes[i * 6 + 3], sizes[i * 6 + 4], sizes[i * 6 + 5]];
      const [dx, dy] = [Math.max(0, Math.abs(x - east) - wide), Math.max(0, Math.abs(y - north) - deep)];
      if (dx * dx + dy * dy > far) continue;
      for (const [a, b, c, d, e, f, g] of planes) if (a * x + b * y + c * z + d + e * wide + f * deep + g * high < 0) continue next;
      const [start, count] = [stretches[i * 4], stretches[i * 4 + 1]];
      if (start - end <= GAP) spans[spans.length - 1][1] = start + count - spans[spans.length - 1][0];
      else spans.push([start, count]);
      end = start + count;
    }
    Object.assign(this, { frame, volume, last: spans });
    return spans;
  }

  /** Asks which houses are shown at all. */
  private look(): void {
    const { stretches } = this.part;
    this.changes = this.sight.changes;
    for (let i = 0; i < this.shown.length; i++) {
      const [owner, floor] = [stretches[i * 4 + 2], stretches[i * 4 + 3]];
      this.shown[i] = +((this.floors || !floor) && !this.hidden?.(owner));
    }
  }
}

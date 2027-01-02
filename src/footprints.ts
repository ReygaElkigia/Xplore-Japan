import type { P2 } from "./mesh";
import { type Crossing, eachUnder, hypot, lineAt, withinHouses } from "./shapes";

/** Numbers for each triangle of a wall: its corners as metres east, north and up, and which building it belongs to. */
export const PER_WALL = 10;
/** Stands there instead of a building when the triangle is no wall, but what one sees of a bridge or an open roof from below. */
export const COVER = -1;
/** The walls of the 3D city around a spot, see `CityStreamer.wallsAround`. */
export type Walls = Float32Array<ArrayBuffer>;
/** Metres over the ground at which walls are looked at. */
const LEVEL = 1;
/** Metres beyond the edges of a square for which its houses are known. */
export const MARGIN = 9;
/** Metres to a side of the squares in which walls are looked up, and of those that are inside of a house or not. */
const CELL = 4;
const FINE = 0.5;
/** Metres of height that people need. */
const PERSON = 2.4;
/** What lies lower than that under the street is a bridge on which the street is. */
const BELOW = -0.4;

/** Where the houses and bridges of the 3D city really stand in a square, which is up to a metre or two off the map. */
export class Footprints {
  /** Six numbers for each wall, those of `lineAt`. */
  private readonly walls: number[] = [];
  private readonly cells = new Map<number, number[]>();
  private readonly side: number;
  private readonly inner: Uint8Array;
  /** How many metres over the ground a bridge begins, for each small square. Only there when there is a bridge. */
  private lids?: Float32Array;

  /** All within `half` metres east, north, west and south of a spot. `ground` tells how high the street is there, see ground-nodes.ts. */
  constructor(
    triangles: Walls,
    private readonly half: number,
    ground: (x: number, y: number) => number,
  ) {
    this.side = Math.ceil((2 * half) / FINE);
    this.inner = new Uint8Array(this.side * this.side);
    /** For every row of small squares, where it goes into a house and out of it. */
    const rows: Crossing[][] = Array.from({ length: this.side }, () => []);
    for (let i = 0; i < triangles.length; i += PER_WALL) {
      if (triangles[i + 9] === COVER) {
        this.cover(triangles.subarray(i, i + 9), ground);
        continue;
      }
      const [x, y] = [(triangles[i] + triangles[i + 3] + triangles[i + 6]) / 3, (triangles[i + 1] + triangles[i + 4] + triangles[i + 7]) / 3];
      const z = ground(x, y) + LEVEL;
      const line = Number.isNaN(z) ? undefined : lineAt(triangles, i, z);
      if (!line) continue;
      const [ax, ay, bx, by, nx] = line;
      const at = this.walls.length;
      this.walls.push(...line);
      const parts = Math.max(1, Math.ceil(hypot(bx - ax, by - ay) / (CELL / 2)));
      let last = -1;
      for (let k = 0; k <= parts; k++) {
        const key = this.key(ax + ((bx - ax) * k) / parts, ay + ((by - ay) * k) / parts);
        if (key === last) continue;
        last = key;
        const cell = this.cells.get(key);
        if (cell) cell.push(at);
        else this.cells.set(key, [at]);
      }
      const row = (v: number) => (v + half) / FINE - 0.5;
      for (let j = Math.max(0, Math.ceil(row(Math.min(ay, by)))); j <= Math.min(this.side - 1, Math.floor(row(Math.max(ay, by)))); j++) {
        const v = (j + 0.5) * FINE - half;
        if (ay >= v === by >= v) continue;
        rows[j].push([ax + ((bx - ax) * (v - ay)) / (by - ay), nx < 0, triangles[i + 9]]);
      }
    }
    rows.forEach((row, j) => {
      for (const [from, to] of withinHouses(row, false)) this.inner.fill(1, j * this.side + this.column(from), j * this.side + this.column(to));
    });
  }

  private cover(triangle: Walls, ground: (x: number, y: number) => number): void {
    const { half, side } = this;
    const lids = (this.lids ??= new Float32Array(side * side).fill(Infinity));
    eachUnder(triangle, half, side, FINE, (column, row, high) => {
      const z = high - ground((column + 0.5) * FINE - half, (row + 0.5) * FINE - half);
      const at = row * side + column;
      if (z > BELOW && z < lids[at]) lids[at] = z;
    });
  }

  private column(x: number): number {
    return Math.min(this.side, Math.max(0, Math.round((x + this.half) / FINE)));
  }
  private key(x: number, y: number): number {
    return Math.floor(x / CELL) * 4096 + Math.floor(y / CELL);
  }
  /** The walls within some metres of a spot, by their place in `walls`. */
  private *near(x: number, y: number, metres: number): Generator<number> {
    const { walls } = this;
    for (let i = Math.floor((x - metres) / CELL); i <= Math.floor((x + metres) / CELL); i++)
      for (let j = Math.floor((y - metres) / CELL); j <= Math.floor((y + metres) / CELL); j++) for (const at of this.cells.get(i * 4096 + j) ?? []) if (walls[at] !== undefined) yield at;
  }

  inside(x: number, y: number): boolean {
    const [i, j] = [Math.floor((x + this.half) / FINE), Math.floor((y + this.half) / FINE)];
    return i >= 0 && j >= 0 && i < this.side && j < this.side && !!this.inner[j * this.side + i];
  }

  /** The nearest wall within `most` metres: how far it is, and the nearest spot on it. */
  nearest(x: number, y: number, most: number): { far: number; to: P2; out: P2 } | undefined {
    const { walls } = this;
    let best: { far: number; to: P2; out: P2 } | undefined;
    for (const at of this.near(x, y, most)) {
      const [ax, ay, dx, dy] = [walls[at], walls[at + 1], walls[at + 2] - walls[at], walls[at + 3] - walls[at + 1]];
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const to: P2 = [ax + dx * t, ay + dy * t];
      const far = hypot(x - to[0], y - to[1]);
      if (far <= (best?.far ?? most)) best = { far, to, out: [walls[at + 4], walls[at + 5]] };
    }
    return best;
  }

  /** How high over the ground a bridge begins that is within so many metres of a spot. */
  lid(x: number, y: number, radius: number): number {
    let lowest = Infinity;
    for (const [z] of this.covered(x, y, radius)) lowest = Math.min(lowest, z);
    return lowest;
  }
  /** Metres to the nearest bridge that begins lower than `tall`, as far as it is within `most`. */
  bridge(x: number, y: number, most: number, tall: number): number {
    let nearest = Infinity;
    for (const [z, far] of this.covered(x, y, most)) if (z < tall) nearest = Math.min(nearest, far);
    return nearest;
  }
  /** The small squares near a spot that lie under a bridge: how high that is, and how far away they are. */
  private *covered(x: number, y: number, radius: number): Generator<[lid: number, far: number]> {
    const { lids, half, side } = this;
    if (!lids) return;
    const [u, v] = [(x + half) / FINE - 0.5, (y + half) / FINE - 0.5];
    const reach = radius / FINE + 0.5;
    for (let j = Math.max(0, Math.ceil(v - reach)); j <= Math.min(side - 1, v + reach); j++)
      for (let i = Math.max(0, Math.ceil(u - reach)); i <= Math.min(side - 1, u + reach); i++) {
        const far = Math.max(0, hypot(i - u, j - v) - 0.5) * FINE;
        if (far <= radius && lids[j * side + i] < Infinity) yield [lids[j * side + i], far];
      }
  }

  /** Whether something as wide and as high as this would be in a house or its wall, or in a bridge. */
  blocks(x: number, y: number, radius: number, tall = PERSON): boolean {
    return this.inside(x, y) || !!this.nearest(x, y, radius) || this.lid(x, y, radius) < tall;
  }

  /**
   * The nearest spot where something has room between the houses and not under a bridge, or nothing within
   * `most` metres. That may be where it is already.
   */
  free([x, y]: P2, radius: number, most: number, tall = PERSON): P2 | undefined {
    const [x0, y0] = [x, y];
    for (let turn = 0; turn < 4; turn++) {
      const within = this.inside(x, y);
      const wall = this.nearest(x, y, within ? most + 0.5 : radius);
      if (!wall) return within || this.lid(x, y, radius) < tall ? undefined : [x, y];
      const { far, to, out } = wall;
      const [dx, dy] = far > 0.02 ? [(x - to[0]) / far, (y - to[1]) / far].map((v) => (within ? -v : v)) : out;
      [x, y] = [to[0] + dx * (radius + 0.03), to[1] + dy * (radius + 0.03)];
      if (hypot(x - x0, y - y0) > most) return;
    }
    return this.blocks(x, y, radius, tall) ? undefined : [x, y];
  }
}

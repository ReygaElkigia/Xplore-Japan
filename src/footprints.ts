import type { P2 } from "./mesh";
import { groundAt } from "./relief";
import { lineAt } from "./shapes";

/** Numbers for each triangle of a wall: its corners as metres east, north and up, and which building it belongs to. */
export const PER_WALL = 10;
/** The walls of the 3D city around a spot, see `CityStreamer.wallsAround`. */
export type Walls = Float32Array<ArrayBuffer>;
/** Metres over the ground at which walls are looked at. */
const LEVEL = 1;
/** Metres between the spots at which the height of the ground is asked for. */
const STEP = 12;
/** Metres beyond the edges of a square for which its houses are known. */
export const MARGIN = 9;
/** Metres to a side of the squares in which walls are looked up, and of those that are inside of a house or not. */
const CELL = 4;
const FINE = 0.5;

/** Where a line goes through a wall, whether it goes into the house there, and which house that is. */
export type Crossing = [at: number, enters: boolean, house: number];

/**
 * The parts of a line that lie in houses, from where it goes through their walls. With `open`, a house may go
 * on beyond what is known of it. Otherwise nothing is said about one that lacks a wall.
 */
export function withinHouses(crossings: Crossing[], open: boolean): [from: number, to: number][] {
  const houses = new Map<number, Crossing[]>();
  for (const one of crossings) {
    const list = houses.get(one[2]);
    if (list) list.push(one);
    else houses.set(one[2], [one]);
  }
  const parts: [number, number][] = [];
  for (const list of houses.values()) {
    list.sort((a, b) => a[0] - b[0]);
    let [deep, least, most] = [0, 0, 0];
    for (const [, enters] of list) {
      deep += enters ? 1 : -1;
      [least, most] = [Math.min(least, deep), Math.max(most, deep)];
    }
    // In some files, all walls of a house face inwards.
    const sign = !open && !deep && least < 0 && !most ? -1 : 1;
    const whole = !deep && (sign > 0 ? !least : true);
    let now = open ? -least : 0;
    if (now > 0) parts.push([-Infinity, list[0][0]]);
    list.forEach(([at, enters], i) => {
      now += enters ? sign : -sign;
      const next = list[i + 1];
      if (open || whole ? now > 0 : enters && next && !next[1]) parts.push([at, next?.[0] ?? Infinity]);
    });
  }
  return parts;
}

/** Where the houses of the 3D city really stand in a square, which is up to a metre or two off the map. */
export class Footprints {
  /** Seven numbers for each wall: those of `lineAt`, and how high it is. */
  private readonly walls: number[] = [];
  private readonly cells = new Map<number, number[]>();
  private readonly side: number;
  private readonly inner: Uint8Array;

  private constructor(
    triangles: Float32Array,
    /** Metres from the middle that are known. */
    private readonly half: number,
    ground: (x: number, y: number) => number,
  ) {
    this.side = Math.ceil((2 * half) / FINE);
    this.inner = new Uint8Array(this.side * this.side);
    /** For every row of small squares, where it goes into a house and out of it. */
    const rows: Crossing[][] = Array.from({ length: this.side }, () => []);
    for (let i = 0; i < triangles.length; i += PER_WALL) {
      const [x, y] = [(triangles[i] + triangles[i + 3] + triangles[i + 6]) / 3, (triangles[i + 1] + triangles[i + 4] + triangles[i + 7]) / 3];
      const low = ground(x, y);
      const z = low + LEVEL;
      const line = Number.isNaN(z) ? undefined : lineAt(triangles, i, z);
      if (!line) continue;
      const [ax, ay, bx, by, nx] = line;
      const at = this.walls.length;
      this.walls.push(...line, Math.max(triangles[i + 2], triangles[i + 5], triangles[i + 8]) - low);
      const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL / 2)));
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

  /** For a square with this spot in its middle, or nothing where the 3D city is not known. */
  static async of(triangles: Float32Array | undefined, lon: number, lat: number, half: number, [perLon, perLat]: readonly [number, number]): Promise<Footprints | undefined> {
    if (!triangles?.length) return;
    const count = Math.ceil((2 * half) / STEP) + 1;
    const points = new Float64Array(count * count * 2);
    for (let j = 0; j < count; j++) for (let i = 0; i < count; i++) points.set([lon + (i * STEP - half) / perLon, lat + (j * STEP - half) / perLat], (j * count + i) * 2);
    const heights = await groundAt(points);
    return new Footprints(triangles, half, (x, y) => {
      const [u, v] = [(x + half) / STEP, (y + half) / STEP].map((w) => Math.min(count - 1.001, Math.max(0, w)));
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const at = (a: number, b: number) => heights[(j + b) * count + i + a];
      return (at(0, 0) * (1 - u + i) + at(1, 0) * (u - i)) * (1 - v + j) + (at(0, 1) * (1 - u + i) + at(1, 1) * (u - i)) * (v - j);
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
      const far = Math.hypot(x - to[0], y - to[1]);
      if (far <= (best?.far ?? most)) best = { far, to, out: [walls[at + 4], walls[at + 5]] };
    }
    return best;
  }

  /** Whether something as wide as this would be in a house, or in its wall. */
  blocks(x: number, y: number, radius: number): boolean {
    return this.inside(x, y) || !!this.nearest(x, y, radius);
  }

  /**
   * The nearest spot where something has room between the houses, or nothing within `most` metres.
   * That may be where it is already.
   */
  free([x, y]: P2, radius: number, most: number): P2 | undefined {
    const [x0, y0] = [x, y];
    for (let turn = 0; turn < 4; turn++) {
      const within = this.inside(x, y);
      const wall = this.nearest(x, y, within ? most + 0.5 : radius);
      if (!wall) return within ? undefined : [x, y];
      const { far, to, out } = wall;
      const [dx, dy] = far > 0.02 ? [(x - to[0]) / far, (y - to[1]) / far].map((v) => (within ? -v : v)) : out;
      [x, y] = [to[0] + dx * (radius + 0.03), to[1] + dy * (radius + 0.03)];
      if (Math.hypot(x - x0, y - y0) > most) return;
    }
    return this.blocks(x, y, radius) ? undefined : [x, y];
  }

  /**
   * How many metres further out than on the map a wall really is, for one that faces (nx, ny) and should be
   * at a spot, and how high it is. Nothing when there is no such wall.
   */
  wall(x: number, y: number, nx: number, ny: number, most = 2.6): { out: number; top: number } | undefined {
    const { walls } = this;
    let best: { out: number; top: number } | undefined;
    for (const at of this.near(x, y, most)) {
      if (walls[at + 4] * nx + walls[at + 5] * ny < 0.75) continue;
      const [ax, ay, dx, dy] = [walls[at] - x, walls[at + 1] - y, walls[at + 2] - walls[at], walls[at + 3] - walls[at + 1]];
      const across = nx * dy - ny * dx;
      if (Math.abs(across) < 1e-9) continue;
      const [far, t] = [(ax * dy - ay * dx) / across, (ax * ny - ay * nx) / across];
      if (t < -0.01 || t > 1.01 || Math.abs(far) > most) continue;
      if (!best || Math.abs(far) < Math.abs(best.out) - 0.05) best = { out: far, top: walls[at + 6] };
      else if (Math.abs(far - best.out) < 0.05) best.top = Math.max(best.top, walls[at + 6]);
    }
    return best;
  }
}

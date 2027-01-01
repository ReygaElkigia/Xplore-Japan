import { type P2, type P3, type Region, toGlb } from "./mesh";

/** What a piece of street is. The numbers are read by the shader in road-paint.ts. */
export const Floor = { Road: 0, Pavement: 1, Stone: 2, Kerb: 3, Junction: 4, Word: 5, Cover: 6, Corner: 7, Paint: 8, Wall: 9, Earth: 10 } as const;
/** Height of the kerb stones and of the pavement behind them, in metres. */
export const KERB = 0.15;
export const PAVEMENT = 0.05;
/** Width of a kerb stone. */
export const STONE = 0.17;
/** Streets are no further than this from the ground they lie on, in metres, but are not cut into shorter pieces than these. */
const BEND = 0.015;
const SHORTEST = 1.2;

/** A spot on the middle line of a road, with the way to its left. */
export interface Spot {
  at: P2;
  left: P2;
  /** Metres from where the road begins. */
  s: number;
}

/** A place on a road: metres along it and to the left of its middle, and the way it runs there. */
export interface OnRoad {
  at: P2;
  way: number;
  s: number;
  side: number;
}

/** Points along a line between two distances from its start, at most `step` metres apart. */
export function spotsAlong(line: P2[], from: number, to: number, step: number): Spot[] {
  const ways = line.slice(1).map(([x, y], i): P2 => {
    const [dx, dy] = [x - line[i][0], y - line[i][1]];
    const l = Math.hypot(dx, dy) || 1e-9;
    return [dx / l, dy / l];
  });
  const starts = [0];
  line.slice(1).forEach(([x, y], i) => starts.push(starts[i] + Math.hypot(x - line[i][0], y - line[i][1])));
  const marks = [from, ...starts.filter((s) => s > from + 0.05 && s < to - 0.05), to];
  const out: Spot[] = [];
  marks.forEach((s, k) => {
    const next = marks[k + 1] ?? s;
    const parts = Math.max(1, Math.ceil((next - s) / step));
    for (let n = 0; n < (k === marks.length - 1 ? 1 : parts); n++) {
      const here = s + ((next - s) * n) / parts;
      let i = Math.min(ways.length - 1, Math.max(0, starts.findIndex((v) => v > here) - 1));
      if (here >= starts.at(-1)!) i = ways.length - 1;
      const [ux, uy] = ways[i];
      const at: P2 = [line[i][0] + ux * (here - starts[i]), line[i][1] + uy * (here - starts[i])];
      let left: P2 = [-uy, ux];
      // At a bend the edges meet halfway between both directions.
      const bend = i > 0 && Math.abs(here - starts[i]) < 0.02 ? ways[i - 1] : undefined;
      if (bend) {
        const [mx, my] = [-(uy + bend[1]), ux + bend[0]];
        const l = Math.hypot(mx, my) || 1;
        const reach = Math.min(1.5, 1 / Math.max(0.2, (mx * -uy + my * ux) / l));
        left = [(mx / l) * reach, (my / l) * reach];
      }
      out.push({ at, left, s: here });
    }
  });
  return out;
}
export const beside = ({ at, left }: Spot, side: number): P2 => [at[0] + left[0] * side, at[1] + left[1] * side];

/** Numbers for the shader: metres from the middle to the edge, what the road has, how long it is, and one more. */
export interface Look {
  kind: number;
  seed: number;
  half?: number;
  has?: number;
  length?: number;
  extra?: number;
}

/** Collects flat things that lie on the ground, such as roads, and finds out later how high that is. */
export class Carpet {
  readonly at: number[] = [];
  private readonly lift: number[] = [];
  private readonly normals: number[] = [];
  private readonly spots: number[] = [];
  private readonly kinds: number[] = [];
  private readonly sizes: number[] = [];
  private readonly more: number[] = [];
  readonly corners: number[] = [];
  raised = false;
  /** Whether what comes next lies on the ground, also below a bridge, and which corners do. */
  low = false;
  readonly lies: boolean[] = [];

  corner([x, y]: P2, lift: number, u: number, v: number, { kind, seed, half = 0, has = 0, length = 0, extra = 0 }: Look, normal: P3 = [0, 0, 1]): number {
    this.at.push(x, y);
    this.lies.push(this.low);
    this.lift.push(lift);
    this.normals.push(...normal);
    this.spots.push(u, v);
    this.kinds.push(kind, seed);
    this.sizes.push(half, has);
    this.more.push(length, extra);
    return this.lift.length - 1;
  }
  quad(a: number, b: number, c: number, d: number): void {
    this.corners.push(a, b, c, a, c, d);
  }

  /** A band along a road between two distances to the left of its middle, `lift` metres above the ground. */
  band(spots: Spot[], own: (p: P2) => boolean, low: number, high: number, look: Look, from = 0, lift: (s: number) => [number, number] = () => [0, 0], shift = 0): void {
    const parts = Math.max(1, Math.ceil(Math.abs(high - low) / 3.6));
    for (let k = 0; k < parts; k++) {
      const [a, b] = [low + ((high - low) * k) / parts, low + ((high - low) * (k + 1)) / parts];
      let last: [number, number] | undefined;
      spots.forEach((spot, i) => {
        const [la, lb] = lift(spot.s);
        const l = Math.hypot(b - a, lb - la) || 1;
        const [side, up] = [(-(lb - la) / l) * Math.sign(b - a), Math.abs(b - a) / l];
        const normal: P3 = [spot.left[0] * side, spot.left[1] * side, up];
        const mine = [spots[i - 1], spots[i + 1]].some((n) => n && own([(n.at[0] + spot.at[0]) / 2, (n.at[1] + spot.at[1]) / 2]));
        if (!mine) return void (last = undefined);
        const now: [number, number] = [this.corner(beside(spot, a), la, spot.s - from, a - shift, look, normal), this.corner(beside(spot, b), lb, spot.s - from, b - shift, look, normal)];
        if (last && own([(spots[i - 1].at[0] + spot.at[0]) / 2, (spots[i - 1].at[1] + spot.at[1]) / 2])) this.quad(last[0], now[0], now[1], last[1]);
        last = now;
      });
    }
  }

  /** An upright wall along a road, on the side of its middle that `side` says and seen from there, or from the middle with `inwards`. */
  upright(spots: Spot[], own: (p: P2) => boolean, side: number, look: Look, from: number, height: (spot: Spot) => [low: number, high: number], inwards = false): void {
    const face = Math.sign(side) * (inwards ? -1 : 1);
    let last: [number, number] | undefined;
    spots.forEach((spot, i) => {
      const [low, high] = height(spot);
      const now = [low, high].map((z) => this.corner(beside(spot, side), z, spot.s - from, z, look, [spot.left[0] * face, spot.left[1] * face, 0])) as [number, number];
      if (last && own([(spots[i - 1].at[0] + spot.at[0]) / 2, (spots[i - 1].at[1] + spot.at[1]) / 2])) this.quad(last[0], now[0], now[1], last[1]);
      last = now;
    });
  }

  /** The same along any two lines with equally many points. */
  between(a: P2[], b: P2[], look: Look, lift: (i: number) => [number, number], spotOf: (p: P2) => P2): void {
    let last: [number, number] | undefined;
    a.forEach((p, i) => {
      const q = b[i];
      const [la, lb] = lift(i);
      const wide = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const l = Math.hypot(wide, lb - la);
      const [ox, oy] = [(q[0] - p[0]) / (wide || 1), (q[1] - p[1]) / (wide || 1)];
      const normal: P3 = l ? [(-(lb - la) / l) * ox, (-(lb - la) / l) * oy, wide / l] : [0, 0, 1];
      const now: [number, number] = [this.corner(p, la, ...spotOf(p), look, normal), this.corner(q, lb, ...spotOf(q), look, normal)];
      if (last) this.quad(last[0], now[0], now[1], last[1]);
      last = now;
    });
  }

  /**
   * A picture from the sheet that lies on the road, turned to the left by `turn`: `long` metres
   * along that way and `wide` across. `half` is that of the road.
   */
  picture({ at: [x, y], way, s, side }: OnRoad, turn: number, long: number, wide: number, [a, b, c, d]: Region, kind: number, seed: number, half: number, extra = 0): void {
    const [cos, sin, ownCos, ownSin] = [Math.cos(way + turn), Math.sin(way + turn), Math.cos(turn), Math.sin(turn)];
    // The tar around the picture is painted once more, so the shader has to know where on the road it is.
    const corner = (u: number, v: number, sheetX: number, sheetY: number) =>
      this.corner([x + cos * u - sin * v, y + sin * u + cos * v], 0.006, sheetX, sheetY, { kind, seed, half: s + ownCos * u - ownSin * v, has: side + ownSin * u + ownCos * v, length: half, extra });
    // The top of a picture lies furthest along the way.
    this.quad(corner(-long / 2, wide / 2, a, b), corner(-long / 2, -wide / 2, c, b), corner(long / 2, -wide / 2, c, d), corner(long / 2, wide / 2, a, d));
  }

  /** Something painted on the ground, given as triangles. Long ones are cut so that they follow it. */
  shape(points: P2[], corners: number[], look: Look): void {
    const first = points.map(([x, y]) => this.corner([x, y], 0.006, x, y, look));
    const halves = new Map<string, number>();
    const at = (i: number): P2 => [this.at[i * 2], this.at[i * 2 + 1]];
    const between = (a: number, b: number): number => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      let half = halves.get(key);
      if (half === undefined) {
        const [[ax, ay], [bx, by]] = [at(a), at(b)];
        half = this.corner([(ax + bx) / 2, (ay + by) / 2], 0.006, (ax + bx) / 2, (ay + by) / 2, look);
        halves.set(key, half);
      }
      return half;
    };
    const add = (a: number, b: number, c: number): void => {
      const long = (i: number, j: number) => Math.hypot(at(i)[0] - at(j)[0], at(i)[1] - at(j)[1]);
      const [ab, bc, ca] = [long(a, b), long(b, c), long(c, a)];
      const most = Math.max(ab, bc, ca);
      if (most < 5) return void this.corners.push(a, b, c);
      const [p, q, r] = most === ab ? [a, b, c] : most === bc ? [b, c, a] : [c, a, b];
      const m = between(p, q);
      add(p, m, r);
      add(m, q, r);
    };
    for (let i = 0; i < corners.length; i += 3) add(first[corners[i]], first[corners[i + 1]], first[corners[i + 2]]);
  }

  /** A new corner halfway between two others. */
  private half(a: number, b: number): number {
    for (const list of [this.at, this.spots, this.kinds, this.sizes, this.more]) list.push((list[a * 2] + list[b * 2]) / 2, (list[a * 2 + 1] + list[b * 2 + 1]) / 2);
    this.normals.push(...[0, 1, 2].map((k) => (this.normals[a * 3 + k] + this.normals[b * 3 + k]) / 2));
    this.lies.push(this.lies[a] && this.lies[b]);
    return this.lift.push((this.lift[a] + this.lift[b]) / 2) - 1;
  }

  /** Finds out how high each corner lies, and cuts triangles up where the ground below them bends, or it would come through. */
  async fit(measure: (at: number[], lies: boolean[]) => Promise<Float32Array>): Promise<number[]> {
    const heights = Array.from(await measure(this.at, this.lies));
    const nameOf = (a: number, b: number) => Math.min(a, b) * 2 ** 26 + Math.max(a, b);
    let open = this.corners.splice(0);
    for (let turn = 0; turn < 3; turn++) {
      const edges = new Map<number, [number, number]>();
      open.forEach((a, i) => {
        const b = open[i % 3 < 2 ? i + 1 : i - 2];
        if (Math.hypot(this.at[a * 2] - this.at[b * 2], this.at[a * 2 + 1] - this.at[b * 2 + 1]) > SHORTEST) edges.set(nameOf(a, b), [a, b]);
      });
      const pairs = [...edges.values()];
      // Three spots along each edge.
      const shares = [0.5, 0.25, 0.75];
      const between = (list: number[], a: number, b: number, t: number) => list[a] + (list[b] - list[a]) * t;
      const ground = await measure(pairs.flatMap(([a, b]) => shares.flatMap((t) => [0, 1].map((k) => between(this.at, a * 2 + k, b * 2 + k, t)))), pairs.flatMap(([a, b]) => shares.map(() => this.lies[a] && this.lies[b])));
      const [halves, first] = [new Map<number, number>(), heights.length];
      pairs.forEach(([a, b], i) => {
        if (!shares.some((t, k) => Math.abs(ground[i * 3 + k] - between(heights, a, b, t)) > BEND)) return;
        halves.set(nameOf(a, b), this.half(a, b));
        heights.push(ground[i * 3]);
      });
      const pieces: number[] = [];
      for (let i = 0; i < open.length; i += 3) {
        const ring = [0, 1, 2].flatMap((k) => {
          const half = halves.get(nameOf(open[i + k], open[i + ((k + 1) % 3)]));
          return half === undefined ? [open[i + k]] : [open[i + k], half];
        });
        // The pieces meet in one of the new corners.
        const start = ring.findIndex((corner) => corner >= first);
        if (start < 0) this.corners.push(...ring);
        else for (let k = 1; k < ring.length - 1; k++) pieces.push(...[0, k, k + 1].map((n) => ring[(start + n) % ring.length]));
      }
      open = pieces;
    }
    for (const corner of open) this.corners.push(corner);
    return heights;
  }

  toFile(heights: ArrayLike<number>, middle: number): Blob {
    const points = new Float32Array(this.lift.length * 3);
    this.lift.forEach((lift, i) => {
      const h = heights[i];
      points.set([this.at[i * 2], this.at[i * 2 + 1], (Number.isNaN(h) ? 0 : h - middle) + lift], i * 3);
    });
    return toGlb(
      {
        POSITION: [3, points],
        NORMAL: [3, new Float32Array(this.normals)],
        TEXCOORD_0: [2, new Float32Array(this.spots)],
        TEXCOORD_1: [2, new Float32Array(this.kinds)],
        TEXCOORD_2: [2, new Float32Array(this.sizes)],
        TEXCOORD_3: [2, new Float32Array(this.more)],
      },
      this.corners,
    );
  }
}

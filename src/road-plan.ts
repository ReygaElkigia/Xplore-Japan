import { type Arm, halfOf, kinksOn, latOf, lengthOf, lonOf, MAP, mapTile, metresPerDegree, pavementOf, type Point, RAISED, raisedAt, type Road, stones, stoneStreets, stopsOf, stripesNear, xOf, yOf } from "./map-data";
import { type P2, type P3, type Region, toGlb } from "./mesh";
import { randomAt, walkOf } from "./avenue";
import { streetAt } from "./decks";
import { groundAt } from "./relief";
import { type Furnished, PARTS } from "./street-plan";
import { type Painted, paintedNear } from "./survey";

/** What a piece of street is. The numbers are read by the shader in road-paint.ts. */
export const Floor = { Road: 0, Pavement: 1, Stone: 2, Kerb: 3, Junction: 4, Word: 5, Cover: 6, Corner: 7, Paint: 8, Wall: 9, Earth: 10 } as const;
/** One square of streets, with its middle. */
export type Paved = { file: Blob; /** Parts of it lie higher than the ground, and have to carry people. */ raised?: boolean } & Pick<Furnished, "lon" | "lat" | "height">;
/** What a road has, added up. For stone floors, the first one means tiles. */
export const Has = { crossingAtStart: 1, crossingAtEnd: 2, stopAtStart: 4, stopAtEnd: 8, gutter: 16, lids: 32, bikes: 64, centre: 128, yellow: 256, sides: 512, surveyed: 1024 } as const;
/** Height of the kerb stones and of the pavement behind them, in metres. */
const KERB = 0.15;
export const PAVEMENT = 0.05;
/** Width of a kerb stone. */
const STONE = 0.17;
/** Streets are no further than this from the ground they lie on, in metres, but are not cut into shorter pieces than these. */
const BEND = 0.015;
const SHORTEST = 1.2;

/** Pictures on the sheet, as columns and rows of a grid of 8 by 8. See paintRoads. */
const WORDS = { stop: [0, 1, 2], "20": [3, 6], "30": [4, 6], "40": [5, 6], ahead: [7], left: [8], right: [9], diamond: [10], bicycle: [11] } as const;
const word = (n: number): Region => [(n % 8) / 8, 1 - (Math.floor(n / 8) + 1) / 4, (n % 8 + 1) / 8, 1 - Math.floor(n / 8) / 4];
const cover = (n: number): Region => [(n % 4) / 4, 0.25 - Math.floor(n / 4) * 0.25, ((n % 4) + 1) / 4, 0.5 - Math.floor(n / 4) * 0.25];

/** A spot on the middle line of a road, with the way to its left. */
interface Spot {
  at: P2;
  left: P2;
  /** Metres from where the road begins. */
  s: number;
}

/** A place on a road: metres along it and to the left of its middle, and the way it runs there. */
interface OnRoad {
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
const beside = ({ at, left }: Spot, side: number): P2 => [at[0] + left[0] * side, at[1] + left[1] * side];

/** Numbers for the shader: metres from the middle to the edge, what the road has, how long it is, and one more. */
interface Look {
  kind: number;
  seed: number;
  half?: number;
  has?: number;
  length?: number;
  extra?: number;
}

/** Collects flat things that lie on the ground, and finds out later how high that is. */
class Carpet {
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
      const l = Math.hypot(wide, lb - la) || 1;
      const [ox, oy] = [(q[0] - p[0]) / (wide || 1), (q[1] - p[1]) / (wide || 1)];
      const normal: P3 = [(-(lb - la) / l) * ox, (-(lb - la) / l) * oy, wide / l];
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

/** Everything one walks and drives on in one square, with kerbs, gutters, markings and covers, or null. */
export async function pave(px: number, py: number): Promise<Paved | null> {
  const [tx, ty] = [Math.floor(px / PARTS), Math.floor(py / PARTS)];
  const { roads, junctions } = await mapTile(MAP, tx, ty);
  const [west, north, size] = [px / PARTS, py / PARTS, 1 / PARTS];
  const [lon, lat] = [lonOf(west + size / 2), latOf(north + size / 2)];
  const [perLon, perLat] = metresPerDegree(lat);
  const local = ([x, y]: Point): P2 => [(lonOf(x) - lon) * perLon, (latOf(y) - lat) * perLat];
  const half = local([west + size, north + size / 2])[0];
  // Temples have floors of their own, see `stones`.
  const floors = stones.map(({ corners }) => corners.map(local)).filter((ring) => ring.some(([x, y]) => Math.hypot(x, y) < 600));
  const inside = ([x, y]: P2) => x >= -half && x < half && y >= -half && y < half && !floors.some((ring) => contains(ring, [x, y]));
  const carpet = new Carpet();
  const survey = new Survey(await paintedNear(lon, lat, half * 1.42 + 60).catch(() => []), (p) => [(p[0] - lon) * perLon, (p[1] - lat) * perLat], half + 60);

  for (const road of roads) {
    if (road.kind !== "road") continue;
    const line = road.points.map(local);
    if (!line.some(([x, y]) => Math.abs(x) < half + 200 && Math.abs(y) < half + 200)) continue;
    const length = lengthOf(line);
    const [from, to] = [road.trim[0], length - road.trim[1]];
    if (to - from < 0.4) continue;
    carpet.low = !road.deck;
    const spots = spotsAlong(line, from, to, 3);
    for (const end of [0, 1] as const) {
      const left = joint(road, line, end);
      if (left) spots.at(-end)!.left = left;
    }
    const seed = Math.floor(randomAt(road.points[0][0] * 64, road.points[0][1] * 64)() * 997);
    const chance = (n: number) => (((seed * 7919 + n * 104_729) % 1009) + 1009) % 1009 / 1009;
    const w = halfOf(road);

    if (isStone(road)) {
      carpet.band(spots, inside, -w, w, { kind: Floor.Stone, seed, half: w, has: stoneStreets(road.points[0]) === "tiles" ? 1 : 0, length: to - from }, from);
      continue;
    }
    const pavement = pavementOf(road);
    const drive = w * 2;
    let has = 0;
    if (road.crossing[0]) has += Has.crossingAtStart;
    if (road.crossing[1]) has += Has.crossingAtEnd;
    const stops = stopsOf(road, junctions);
    if (stops[0]) has += Has.stopAtStart;
    if (stops[1]) has += Has.stopAtEnd;
    if (pavement || chance(1) < 0.3) has += Has.gutter;
    else if (chance(1) < 0.85) has += Has.lids;
    if (drive >= 9 && chance(2) < 0.7) has += Has.bikes;
    if (drive >= 5.5) has += Has.centre;
    if (drive >= 9) has += Has.yellow;
    if (drive >= 4.4) has += Has.sides;
    // Where the real markings are known, those are used.
    const known = survey.share(line, from, to, w) > 0.3;
    let drawn = has + (known ? Has.surveyed : 0);
    if (!known && road.crossing[0] && survey.share(line, from, from + 6, w) > 0.3) drawn -= Has.crossingAtStart + Has.stopAtStart;
    if (!known && road.crossing[1] && survey.share(line, to - 6, to, w) > 0.3) drawn -= Has.crossingAtEnd + Has.stopAtEnd;
    carpet.band(spots, inside, -w, w, { kind: Floor.Road, seed, half: w, has: drawn, length: to - from, extra: road.middle ?? 0 }, from);
    if (road.middle) promenade(carpet, inside, road, line, seed, walkOf(road, length, junctions), ([x, y]) => raisedAt([xOf(lon + x / perLon), yOf(lat + y / perLat)]));

    if (pavement) {
      // The kerb goes down where cars drive over it and where people cross.
      const drives = [-1, 1].map((side) => {
        const list: number[] = [];
        for (let s = from + 9 + chance(5 + side) * 14; s < to - 9; s += 13 + chance(Math.round(s) + side) * 22) list.push(s);
        return list;
      });
      for (const [n, side] of [-1, 1].entries()) {
        const high = (s: number) => {
          let share = 1;
          for (const d of drives[n]) share = Math.min(share, Math.max(0, (Math.abs(s - d) - 1.9) / 0.5));
          if (road.crossing[0]) share = Math.min(share, Math.max(0, (s - from - 4.2) / 0.5));
          if (road.crossing[1]) share = Math.min(share, Math.max(0, (to - s - 4.2) / 0.5));
          return PAVEMENT + 0.012 + (KERB - PAVEMENT - 0.012) * Math.min(1, share);
        };
        // More points where the kerb goes up or down.
        const marks = [...drives[n].flatMap((d) => [d - 2.4, d - 1.9, d + 1.9, d + 2.4]), ...(road.crossing[0] ? [from + 4.2, from + 4.7] : []), ...(road.crossing[1] ? [to - 4.7, to - 4.2] : [])];
        const fine = [...spots, ...marks.filter((s) => s > from + 0.1 && s < to - 0.1).flatMap((s) => spotsAlong(line, s, s + 0.01, 1).slice(0, 1))].sort((a, b) => a.s - b.s);
        const kerb = { kind: Floor.Kerb, seed, half: 1 };
        carpet.band(fine, inside, side * w, side * (w + 0.02), kerb, from, (s) => [-0.05, high(s)]);
        carpet.band(fine, inside, side * (w + 0.02), side * (w + STONE), { ...kerb, half: 0 }, from, (s) => [high(s), high(s)]);
        carpet.band(fine, inside, side * (w + STONE), side * (w + STONE + 0.004), { ...kerb, half: 2 }, from, (s) => [high(s), 0.03]);
        carpet.band(spots, inside, side * (w + STONE), side * (road.width / 2 + 0.5), { kind: Floor.Pavement, seed, half: pavement - STONE, has, length: to - from, extra: pavingOf(road) }, from, () => [PAVEMENT, PAVEMENT], side * (w + STONE));
      }
    }
    markings(carpet, inside, road, line, from, to, seed, drawn, stops, chance);
  }

  carpet.low = false;
  for (const { at, arms } of junctions) {
    const middle = local(at);
    if (inside(middle)) corners(carpet, middle, arms, local);
  }

  for (const stripe of stripesNear(lon, lat, half * 1.42)) {
    const points = stripe.map(([a, b]): P2 => [(a - lon) * perLon, (b - lat) * perLat]);
    if (inside(points[0])) carpet.shape(points, [0, 1, 2, 0, 2, 3], { kind: Floor.Paint, seed: Math.floor(Math.abs(points[0][0] * 3 + points[0][1] * 5)) % 997 });
  }

  const real = survey.things.filter(({ points: [first] }) => inside(first));
  if (real.length) {
    // Some of it lies on motorways above the streets.
    const under = await streetAt(Float64Array.from(real.flatMap(({ points: [[x, y]] }) => [lon + x / perLon, lat + y / perLat])));
    real.forEach(({ points, corners: triangles, yellow, height }, i) => {
      const seed = Math.floor(Math.abs(points[0][0] * 3 + points[0][1] * 5)) % 997;
      if (Math.abs(under[i] - height) < 3) carpet.shape(points, triangles, { kind: Floor.Paint, seed, extra: yellow ? 1 : 0 });
    });
  }

  if (!carpet.corners.length) return null;
  const [height] = await streetAt(Float64Array.of(lon, lat));
  if (Number.isNaN(height)) return null;
  const inDegrees = (at: number[]) => Float64Array.from(at, (v, i) => (i % 2 ? lat + v / perLat : lon + v / perLon));
  const heights = await carpet.fit((at, lies) => streetAt(inDegrees(at), (i) => lies[i]));
  const [streets, ground] = await Promise.all([true, false].map((all) => groundAt(inDegrees(carpet.at), all)));
  return { file: carpet.toFile(heights, height), raised: carpet.raised || streets.some((h, i) => h > ground[i] + 0.04), lon, lat, height };
}

/** The real markings around a square, in metres from its middle. */
class Survey {
  readonly things: { yellow: boolean; height: number; points: P2[]; corners: number[] }[];
  /** Squares of a metre and a half with paint in them. */
  private readonly marked = new Set<number>();

  constructor(all: Painted[], local: (p: P2) => P2, reach: number) {
    this.things = all.map((t) => ({ ...t, points: t.points.map(local) })).filter(({ points: [[x, y]] }) => Math.abs(x) < reach && Math.abs(y) < reach);
    for (const { points, corners: c } of this.things)
      for (let i = 0; i < c.length; i += 3)
        for (const k of [0, 1, 2]) {
          const [[ax, ay], [bx, by]] = [points[c[i + k]], points[c[i + ((k + 1) % 3)]]];
          const n = Math.ceil(Math.hypot(bx - ax, by - ay));
          for (let j = 0; j <= n; j++) this.marked.add(this.cell(ax + ((bx - ax) * j) / (n || 1), ay + ((by - ay) * j) / (n || 1)));
        }
  }
  private cell = (x: number, y: number) => Math.floor(x / 1.5) * 100_000 + Math.floor(y / 1.5);

  /** How much of a road between two distances from its start has paint on it, from 0 to 1. */
  share(line: P2[], from: number, to: number, half: number): number {
    if (!this.things.length) return 0;
    const spots = spotsAlong(line, from, to, 2.5);
    const sides = Array.from({ length: Math.ceil((half * 2) / 1.2) + 1 }, (_, i) => Math.min(half, i * 1.2 - half));
    return spots.filter((spot) => sides.some((side) => this.marked.has(this.cell(...beside(spot, side))))).length / spots.length;
  }
}

/** Which blocks a walk in the middle of an avenue has, as in `pavingOf`, and a raised one. */
const PROMENADE = 0;
const TERRACE = 4;
/** Narrow streets of old quarters are paved with stone, as in ground.worker.ts. */
const isStone = (road: Road) => road.width < 9 && !!stoneStreets(road.points[0]);

/** Which blocks a pavement has, and ten times their colour. Streets of one width in one quarter have the same. */
function pavingOf(road: Road): number {
  const [[x, y]] = road.points;
  const r = randomAt(Math.floor(x * 2.5) + road.width * 7, Math.floor(y * 2.5));
  const among = pavementOf(road) >= 2 ? [0, 0, 1, 2, 2] : [3, 3, 1, 0];
  return among[Math.floor(r() * among.length)] + 10 * Math.floor(r() * 3);
}

/**
 * The walk between both directions of an avenue, with a kerb all around it that is low where people step up.
 * `rise` says how far above that a spot in the middle lies.
 */
function promenade(carpet: Carpet, inside: (p: P2) => boolean, road: Road, line: P2[], seed: number, [from, to]: [number, number], rise: (p: P2) => number): void {
  if (to - from < 4) return;
  const w = road.middle!;
  const length = lengthOf(line);
  const high = (s: number) => {
    const share = Math.min(from ? (s - from - 0.4) / 0.5 : 1, to < length ? (to - s - 0.4) / 0.5 : 1, 1);
    return PAVEMENT + 0.012 + (KERB - PAVEMENT - 0.012) * Math.max(0, share);
  };
  const kinks = road.raised ? kinksOn(road.points).filter((s) => s > from + 0.1 && s < to - 0.1) : [];
  const spots = [...spotsAlong(line, from, to, 3), ...[from + 0.4, from + 0.9, to - 0.9, to - 0.4, ...kinks].flatMap((s) => spotsAlong(line, s, s + 0.01, 1).slice(0, 1))].sort((a, b) => a.s - b.s);
  const kerb = { kind: Floor.Kerb, seed, half: 1 };
  for (const side of [-1, 1]) {
    carpet.band(spots, inside, side * w, side * (w - 0.02), kerb, from, (s) => [-0.05, high(s)]);
    carpet.band(spots, inside, side * (w - 0.02), side * (w - STONE), { ...kerb, half: 0 }, from, (s) => [high(s), high(s)]);
    carpet.band(spots, inside, side * (w - STONE), side * (w - STONE - 0.004), { ...kerb, half: 2 }, from, (s) => [high(s), 0.03]);
  }
  const floor = w - STONE;
  const paving = { kind: road.raised ? Floor.Corner : Floor.Pavement, seed, half: floor * 2, length: to - from, extra: PROMENADE };
  if (!road.raised) carpet.band(spots, inside, -floor, floor, paving, from, () => [PAVEMENT, PAVEMENT], -floor);
  else {
    // Level at its ends and where people cross, and else on a wall.
    let part: Spot[] = [];
    const high_ = (i: number) => rise([(spots[i].at[0] + spots[i + 1].at[0]) / 2, (spots[i].at[1] + spots[i + 1].at[1]) / 2]) > 0;
    spots.forEach((spot, i) => {
      part.push(spot);
      if (part.length < 2 || (i < spots.length - 1 && high_(i) === high_(i - 1))) return;
      if (high_(i - 1)) {
        for (const side of [-1, 1]) carpet.band(part, inside, side * floor, side * WALL, paving, from, () => [PAVEMENT, PAVEMENT], -floor);
        terrace(carpet, inside, part, seed, from, rise);
      } else carpet.band(part, inside, -floor, floor, paving, from, () => [PAVEMENT, PAVEMENT], -floor);
      part = [spot];
    });
  }
  for (const [s, way] of [[from, 1], [to, -1]]) {
    if (s === 0 || s === length) continue;
    const across = (away: number) => {
      const [spot] = spotsAlong(line, s + way * away, s + way * away + 0.01, 1);
      return Array.from({ length: 5 }, (_, i) => beside(spot, (i / 2 - 1) * w));
    };
    if (!inside(across(0)[2])) continue;
    const along = (p: P2): P2 => [Math.hypot(p[0] - across(0)[0][0], p[1] - across(0)[0][1]), 0];
    carpet.between(across(0), across(0.02), kerb, () => [-0.05, PAVEMENT + 0.012], along);
    carpet.between(across(0.02), across(STONE), { ...kerb, half: 0 }, () => [PAVEMENT + 0.012, PAVEMENT + 0.012], along);
  }
}

/** Metres from the middle of a raised walk to its walls, to the inner side of the stones on top of them, and to the path. */
const WALL = 4;
const COPING = 3.7;
const PATH = 2.6;
/** The part of a walk that lies higher than the road: a path between two beds with trees, and walls of stone around them. */
function terrace(carpet: Carpet, inside: (p: P2) => boolean, spots: Spot[], seed: number, from: number, rise: (p: P2) => number): void {
  if (spots.some(({ at }) => inside(at))) carpet.raised = true;
  const heights = new Map(spots.map((spot) => [spot.s, rise(spot.at)]));
  /** Metres over the road, for what is so many metres above the path. */
  const over = (more: number) => (s: number): [number, number] => {
    const up = heights.get(s)!;
    const z = PAVEMENT + up + (more * up) / RAISED;
    return [z, z];
  };
  const upright = (side: number, look: Look, low: number, high: number, inwards = false) => carpet.upright(spots, inside, side, look, from, ({ s }) => [low < -9 ? 0.03 : over(low)(s)[0], over(high)(s)[0]], inwards);
  // Cars do not come here, so that no stone is yellow.
  const stone = { kind: Floor.Kerb, seed: seed + 1, half: 0, has: 1 };
  for (const side of [-1, 1]) {
    upright(side * WALL, { kind: Floor.Wall, seed }, -10, 0.1);
    carpet.band(spots, inside, side * WALL, side * COPING, stone, from, over(0.1));
    upright(side * COPING, { ...stone, half: 2 }, 0, 0.1, true);
    carpet.band(spots, inside, side * COPING, side * (PATH + 0.12), { kind: Floor.Earth, seed }, from, over(0.03));
    upright(side * (PATH + 0.12), { ...stone, half: 2 }, 0, 0.07);
    carpet.band(spots, inside, side * (PATH + 0.12), side * PATH, stone, from, over(0.07));
    upright(side * PATH, { ...stone, half: 2 }, 0, 0.07, true);
  }
  carpet.band(spots, inside, -PATH, PATH, { kind: Floor.Corner, seed, extra: TERRACE }, from, over(0), -PATH);
}

/** The edge that a road shares with the one that goes on from its end, where the two bend. */
function joint(road: Road, line: P2[], end: 0 | 1): P2 | undefined {
  const next = road.on[end];
  if (next === undefined) return;
  const [a, b] = end ? line.slice(-2) : line;
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const own: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  const sign = end ? 1 : -1;
  const left: P2 = [-own[1] - sign * Math.sin(next), own[0] + sign * Math.cos(next)];
  const wide = Math.hypot(...left);
  if (wide < 0.9) return;
  const reach = Math.min(1.5, 1 / Math.max(0.3, (left[1] * own[0] - left[0] * own[1]) / wide)) / wide;
  return [left[0] * reach, left[1] * reach];
}

const contains = (ring: P2[], [x, y]: P2) =>
  ring.reduce((odd, [ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd;
  }, false);

/** Words, arrows and manhole covers. */
function markings(carpet: Carpet, inside: (p: P2) => boolean, road: Road, line: P2[], from: number, to: number, seed: number, has: number, stops: boolean[], chance: (n: number) => number): void {
  const half = halfOf(road);
  const drive = half * 2;
  const long = to - from;
  const spot = (s: number, side: number): OnRoad => {
    const [a] = spotsAlong(line, s, s + 0.01, 1);
    return { at: beside(a, side), way: Math.atan2(-a.left[0], a.left[1]), s: s - from, side };
  };
  const put = (on: OnRoad, turn: number, tall: number, wide: number, region: Region, kind: number, extra = 0) => {
    if (inside(on.at)) carpet.picture(on, turn, tall, wide, region, kind, seed, half, extra);
  };
  /** Pictures one after the other along a lane, the first one furthest away for who drives there. */
  const write = (names: readonly number[], end: number, s: number, side: number, tall: number, wide: number, yellow = false) =>
    names.forEach((name, i) => put(spot(s - (end ? 1 : -1) * (i * tall * 1.1 + tall / 2), side), end ? 0 : Math.PI, tall, wide, word(name), Floor.Word, yellow ? 1 : 0));
  const words = !(has & Has.surveyed);
  // Traffic keeps left, so the lane towards the end is on the left side of the line.
  const [middle, first] = road.middle ? [road.middle, road.middle + 0.3] : [0, 0];
  const lane = has & Has.centre ? first + (half - first) * 0.47 : 0;
  const lanes = Math.max(1, Math.floor((half - middle) / 3.1));
  for (const end of [0, 1]) {
    if (!stops[end] || !words) continue;
    const way = end ? 1 : -1;
    /** The spot this far before the end, for who comes to it. */
    const before = (metres: number) => (end ? to - metres : from + metres);
    if (!road.crossing[end]) {
      if (long > 14) write(WORDS.stop, end, before(1.3), lane ? lane * way : half * 0.18 * way, drive < 4.4 ? 1.35 : 1.7, drive < 4.4 ? 1.3 : 1.6);
    } else if (lanes > 1 && long > 40)
      // Lanes of large roads say where they lead.
      for (let i = 0; i < lanes; i++) write([i === 0 ? WORDS.right[0] : i === lanes - 1 ? WORDS.left[0] : WORDS.ahead[0]], end, before(9.5), (first + ((i + 0.5) * (half - first - 0.7)) / lanes) * way, 4.6, 1.5);
    else if (lane && long > 70) for (const away of [30, 44]) write(WORDS.diamond, end, before(away), lane * way, 4.4, 1.3);
  }
  if (long > 60 && lane && words)
    for (const end of [0, 1]) {
      const s = from + long * (end ? 0.62 : 0.38);
      const way = end ? 1 : -1;
      WORDS[drive >= 11 ? "40" : "30"].forEach((name, i) => put(spot(s, (lane - (i - 0.5) * 1.0) * way), end ? 0 : Math.PI, 3, 0.85, word(name), Floor.Word, 1));
    }
  if (has & Has.bikes && words) for (let s = from + 18.6; s < to - 12; s += 45) for (const way of [-1, 1]) put(spot(s, (half - 1.18) * way), way > 0 ? 0 : Math.PI, 0.95, 0.75, word(WORDS.bicycle[0]), Floor.Word);
  // Covers over sewers, valves and cables.
  let n = 11;
  for (let s = from + 9 + chance(9) * 9; s < to - 8; s += 19 + chance(n) * 14, n += 3) {
    const side = middle ? (chance(n + 3) < 0.5 ? 1 : -1) * (first + (0.2 + chance(n + 1) * 0.6) * (half - first)) : (chance(n + 1) - 0.5) * drive * 0.42;
    put(spot(s, side), chance(n + 2) * 3, 0.64, 0.64, cover(Math.floor(chance(n + 2) * 3.99)), Floor.Cover);
    if (chance(n + 2) < 0.5) put(spot(s + 3, side * -0.8), 0, 0.22, 0.22, cover(chance(n + 2) < 0.3 ? 5 : 7), Floor.Cover);
    if (chance(n + 4) < 0.18 && drive > 3.6) put(spot(s + 5.5, half - 1.6), 0, 0.76, 1.0, cover(4), Floor.Cover);
    const pavement = pavementOf(road);
    if (pavement >= 2 && chance(n + 5) < 0.6) put(spot(s + 2, (half + pavement * 0.27) * (chance(n + 6) < 0.5 ? 1 : -1)), 0, 1.2, 0.6, cover(6), Floor.Cover, 1);
  }
}

/** The middle of a junction, with round kerbs and pavement at its corners. */
function corners(carpet: Carpet, middle: P2, arms: Arm[], local: (p: Point) => P2): void {
  const mouths = arms.map(({ road, end }) => {
    const line = road.points.map(local);
    const length = lengthOf(line);
    const [spot] = spotsAlong(line, end ? length - road.trim[1] : road.trim[0], length, 1000);
    // Seen from the middle, looking outwards.
    const sign = end ? -1 : 1;
    const left: P2 = [spot.left[0] * sign, spot.left[1] * sign];
    const w = halfOf(road);
    const pavement = isStone(road) ? 0 : pavementOf(road);
    const on = (side: number): P2 => [spot.at[0] + left[0] * side, spot.at[1] + left[1] * side];
    return { road, on, w, pavement, out: [left[1], -left[0]] as P2, low: !pavement || road.crossing[end] };
  });
  type Mouth = (typeof mouths)[number];
  /** Where the lines along the sides of two roads meet. */
  const meet = (a: Mouth, sa: number, b: Mouth, sb: number): P2 => {
    const [p, q] = [a.on(sa), b.on(sb)];
    const det = a.out[0] * b.out[1] - a.out[1] * b.out[0];
    const half: P2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    if (Math.abs(det) < 0.18) return half;
    const t = ((q[0] - p[0]) * b.out[1] - (q[1] - p[1]) * b.out[0]) / det;
    const x: P2 = [p[0] + a.out[0] * t, p[1] + a.out[1] * t];
    return t > 0 || Math.hypot(x[0] - half[0], x[1] - half[1]) > 30 ? half : x;
  };
  const curve = (a: P2, x: P2, b: P2, n: number): P2[] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      return [a[0] * (1 - t) ** 2 + 2 * x[0] * t * (1 - t) + b[0] * t * t, a[1] * (1 - t) ** 2 + 2 * x[1] * t * (1 - t) + b[1] * t * t];
    });
  const seed = Math.floor(Math.abs(middle[0] * 7 + middle[1] * 13)) % 997;
  const rim: P2[] = [];
  mouths.forEach((a, i) => {
    const b = mouths[(i + 1) % mouths.length];
    const [start, end] = [a.on(a.w), b.on(-b.w)];
    const steps = 8;
    const kerb = curve(start, meet(a, a.w, b, -b.w), end, steps);
    rim.push(a.on(-a.w), ...kerb);
    if (!a.pavement && !b.pavement) return;
    const [wa, wb] = [a.w + a.pavement + 0.5, b.w + b.pavement + 0.5];
    const [oa, ob] = [a.on(wa), b.on(-wb)];
    const outer = meet(a, wa, b, -wb);
    const behind = Array.from({ length: steps + 1 }, (_, k): P2 => {
      const t = (k / steps) * 2;
      return t <= 1 ? [oa[0] + (outer[0] - oa[0]) * t, oa[1] + (outer[1] - oa[1]) * t] : [outer[0] + (ob[0] - outer[0]) * (t - 1), outer[1] + (ob[1] - outer[1]) * (t - 1)];
    });
    const back = kerb.map((p, k): P2 => {
      const [dx, dy] = [behind[k][0] - p[0], behind[k][1] - p[1]];
      const l = Math.hypot(dx, dy) || 1;
      const reach = Math.min(STONE, l);
      return [p[0] + (dx / l) * reach, p[1] + (dy / l) * reach];
    });
    let walked = 0;
    const along = new Map(kerb.map((p, k) => [p, (walked += k ? Math.hypot(p[0] - kerb[k - 1][0], p[1] - kerb[k - 1][1]) : 0)]));
    const length = walked;
    const high = (k: number) => {
      const s = along.get(kerb[k])!;
      const share = Math.min(a.low ? s / 0.8 : 1, b.low ? (length - s) / 0.8 : 1, 1);
      return PAVEMENT + 0.012 + (KERB - PAVEMENT - 0.012) * Math.max(0, share);
    };
    const look = { kind: Floor.Kerb, seed };
    const spotOf = (list: P2[]) => (p: P2): P2 => [along.get(kerb[Math.max(0, list.indexOf(p))]) ?? 0, 0];
    const top = kerb.map((p, k): P2 => [p[0] + (back[k][0] - p[0]) * 0.1, p[1] + (back[k][1] - p[1]) * 0.1]);
    const both = (list: P2[], other: P2[]) => (p: P2): P2 => [spotOf(list.includes(p) ? list : other)(p)[0], 0];
    carpet.between(kerb, top, { ...look, half: 1 }, (k) => [-0.05, high(k)], both(kerb, top));
    carpet.between(top, back, look, (k) => [high(k), high(k)], both(top, back));
    carpet.between(back, back.map(([x, y], k): P2 => [x + (behind[k][0] - x) * 0.002, y + (behind[k][1] - y) * 0.002]), { ...look, half: 2 }, (k) => [high(k), 0.03], () => [0, 0]);
    // The pattern of the pavement goes on around the corner.
    const from = a.pavement ? a : b;
    const spot = ([x, y]: P2): P2 => {
      const [ox, oy] = from.on(0);
      return [(x - ox) * from.out[0] + (y - oy) * from.out[1], (x - ox) * -from.out[1] + (y - oy) * from.out[0]];
    };
    const paving = { kind: Floor.Corner, seed, extra: pavingOf(from.road) };
    carpet.between(back, behind, paving, () => [PAVEMENT, PAVEMENT], spot);
  });
  // The tar in the middle, in two rings so that it follows the ground.
  const paved = mouths.filter(({ road }) => isStone(road));
  const all = paved.length === mouths.length;
  const look = all ? { kind: Floor.Stone, seed: 7, half: 99, has: stoneStreets(arms[0].road.points[0]) === "tiles" ? 1 : 0 } : { kind: Floor.Junction, seed };
  // Stones go on in the direction of one of the streets.
  const [ux, uy] = all ? mouths[0].out : [1, 0];
  const add = ([x, y]: P2) => carpet.corner([x, y], 0, x * ux + y * uy, y * ux - x * uy, look);
  const centre = add(middle);
  const ring = (share: number) => rim.map(([x, y]) => add([middle[0] + (x - middle[0]) * share, middle[1] + (y - middle[1]) * share]));
  const [near, far] = [ring(0.5), ring(1)];
  rim.forEach((_, i) => {
    const j = (i + 1) % rim.length;
    carpet.corners.push(centre, near[i], near[j]);
    carpet.quad(near[i], far[i], far[j], near[j]);
  });
}

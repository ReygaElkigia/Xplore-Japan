import { type Arm, halfOf, kinksOn, latOf, lengthOf, lonOf, MAP, mapTile, metresPerDegree, PARTS, pavementOf, type Point, RAISED, raisedAt, type Road, stones, stoneStreets, stopsOf, stripesNear, xOf, yOf } from "./map-data";
import type { P2, Region } from "./mesh";
import { randomAt, walkOf } from "./avenue";
import { beside, Carpet, Floor, KERB, type Look, type OnRoad, PAVEMENT, type Spot, spotsAlong, STONE } from "./carpet";
import { streetAt } from "./decks";
import { groundAt } from "./relief";
import type { Furnished } from "./street-plan";
import { type Painted, paintedNear } from "./survey";

/** One square of streets, with its middle. */
export type Paved = { file: Blob; /** Parts of it lie higher than the ground, and have to carry people. */ raised?: boolean } & Pick<Furnished, "lon" | "lat" | "height">;
/** What a road has, added up. For stone floors, the first one means tiles. */
export const Has = { crossingAtStart: 1, crossingAtEnd: 2, stopAtStart: 4, stopAtEnd: 8, gutter: 16, lids: 32, bikes: 64, centre: 128, yellow: 256, sides: 512, surveyed: 1024 } as const;

/** Pictures on the sheet, as columns and rows of a grid of 8 by 8. See paintRoads. */
const WORDS = { stop: [0, 1, 2], "20": [3, 6], "30": [4, 6], "40": [5, 6], ahead: [7], left: [8], right: [9], diamond: [10], bicycle: [11] } as const;
const word = (n: number): Region => [(n % 8) / 8, 1 - (Math.floor(n / 8) + 1) / 4, (n % 8 + 1) / 8, 1 - Math.floor(n / 8) / 4];
const cover = (n: number): Region => [(n % 4) / 4, 0.25 - Math.floor(n / 4) * 0.25, ((n % 4) + 1) / 4, 0.5 - Math.floor(n / 4) * 0.25];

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
    const spots = ribbonOf(road, line);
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

/** The spots along a road between its junctions, on which its tar is laid. */
export function ribbonOf(road: Road, line: P2[]): Spot[] {
  const spots = spotsAlong(line, road.trim[0], lengthOf(line) - road.trim[1], 3);
  for (const end of [0, 1] as const) {
    const left = joint(road, line, end);
    if (left) spots.at(-end)!.left = left;
  }
  return spots;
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

/** Where a road begins at a junction, seen from its middle. */
interface Mouth {
  road: Road;
  /** The spot so many metres to the left of the middle of the road. */
  on(side: number): P2;
  out: P2;
  /** Metres from the middle to the kerb, and the pavement behind that. */
  w: number;
  pavement: number;
  /** The kerb is low there. */
  low: boolean;
}
const mouthsOf = (arms: Arm[], local: (p: Point) => P2): Mouth[] =>
  arms.map(({ road, end }) => {
    const line = road.points.map(local);
    const length = lengthOf(line);
    const [spot] = spotsAlong(line, end ? length - road.trim[1] : road.trim[0], length, 1000);
    // Seen from the middle, looking outwards.
    const sign = end ? -1 : 1;
    const left: P2 = [spot.left[0] * sign, spot.left[1] * sign];
    const w = halfOf(road);
    const pavement = isStone(road) ? 0 : pavementOf(road);
    const on = (side: number): P2 => [spot.at[0] + left[0] * side, spot.at[1] + left[1] * side];
    return { road, on, w, pavement, out: [left[1], -left[0]], low: !pavement || road.crossing[end] };
  });
/** Where the lines along the sides of two roads meet. */
function meet(a: Mouth, sa: number, b: Mouth, sb: number): P2 {
  const [p, q] = [a.on(sa), b.on(sb)];
  const det = a.out[0] * b.out[1] - a.out[1] * b.out[0];
  const half: P2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  if (Math.abs(det) < 0.18) return half;
  const t = ((q[0] - p[0]) * b.out[1] - (q[1] - p[1]) * b.out[0]) / det;
  const x: P2 = [p[0] + a.out[0] * t, p[1] + a.out[1] * t];
  return t > 0 || Math.hypot(x[0] - half[0], x[1] - half[1]) > 30 ? half : x;
}
/** Pieces of the round kerb between two roads. */
const ROUND = 8;
/** The kerb from one road at a junction to the next one, against the clock. */
function kerbOf(a: Mouth, b: Mouth): P2[] {
  const [start, x, end] = [a.on(a.w), meet(a, a.w, b, -b.w), b.on(-b.w)];
  return Array.from({ length: ROUND + 1 }, (_, i) => {
    const t = i / ROUND;
    return [0, 1].map((k) => start[k] * (1 - t) ** 2 + 2 * x[k] * t * (1 - t) + end[k] * t * t) as P2;
  });
}
/** All around the tar of a junction. */
export function rimOf(arms: Arm[], local: (p: Point) => P2): P2[] {
  const mouths = mouthsOf(arms, local);
  return mouths.flatMap((a, i) => [a.on(-a.w), ...kerbOf(a, mouths[(i + 1) % mouths.length])]);
}

/** The middle of a junction, with round kerbs and pavement at its corners. */
function corners(carpet: Carpet, middle: P2, arms: Arm[], local: (p: Point) => P2): void {
  const mouths = mouthsOf(arms, local);
  const seed = Math.floor(Math.abs(middle[0] * 7 + middle[1] * 13)) % 997;
  const rim = rimOf(arms, local);
  mouths.forEach((a, i) => {
    const b = mouths[(i + 1) % mouths.length];
    if (!a.pavement && !b.pavement) return;
    const kerb = kerbOf(a, b);
    const steps = ROUND;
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

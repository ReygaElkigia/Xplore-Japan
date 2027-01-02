import { type Junction, latOf, lengthOf, lonOf, onAvenue, pavementOf, RAISED, raisedAt, type Road } from "./map-data";
import type { P2 } from "./mesh";
import type { Tree } from "./plants";
import { hypot } from "./shapes";

/** What the plans of streets and of woods need to know about a road. */

/** Repeatable random numbers for a spot, so that a street looks the same on every visit. */
export function randomAt(x: number, y: number): () => number {
  let seed = (Math.round(x * 2 ** 14) * 73_856_093) ^ (Math.round(y * 2 ** 14) * 19_349_663);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export interface Street {
  road: Road;
  /** The same road in metres from the middle of a square. */
  line: P2[];
}

/** The spot `s` metres along a line and `side` metres to its left, and which way the line runs there. */
export function along(line: P2[], s: number, side: number): { at: P2; turn: number } {
  for (let i = 1; ; i++) {
    const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
    const length = hypot(bx - ax, by - ay) || 1e-6;
    if (s > length && i < line.length - 1) {
      s -= length;
      continue;
    }
    const [ux, uy] = [(bx - ax) / length, (by - ay) / length];
    return { at: [ax + ux * s - uy * side, ay + uy * s + ux * side], turn: Math.atan2(uy, ux) };
  }
}

/** Metres to the edge of the nearest road apart from one, so that nothing stands in a side street. */
export function nearestOther(streets: Street[], own: Road, [x, y]: P2): number {
  let best = Infinity;
  for (const { road, line } of streets) {
    if (road === own) continue;
    for (let i = 1; i < line.length; i++) {
      const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
      if (Math.min(ax, bx) - x > 40 || x - Math.max(ax, bx) > 40 || Math.min(ay, by) - y > 40 || y - Math.max(ay, by) > 40) continue;
      const [dx, dy] = [bx - ax, by - ay];
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      // The next piece of the same road starts where this one ends.
      if (t === 0 || t === 1) continue;
      best = Math.min(best, hypot(x - ax - dx * t, y - ay - dy * t) - road.width / 2);
    }
  }
  return best;
}

/** The part of a road without junctions and crossings, in metres from its start. */
export const freeOf = (road: Road, length: number): [from: number, to: number] => [road.trim[0] + (road.crossing[0] ? 6 : 1), length - road.trim[1] - (road.crossing[1] ? 6 : 1)];

/**
 * Where the walk in the middle of an avenue begins and ends, in metres from the start of the road. It goes
 * on over the mouths of small side streets, so that both ends may lie in the middle of a junction.
 */
export function walkOf(road: Road, length: number, junctions: Junction[]): [from: number, to: number] {
  const free = ([0, 1] as const).map((end) => {
    if (road.crossing[end]) return road.trim[end] + 5.2;
    const arms = junctions.find(({ arms: all }) => all.some((a) => a.road === road && a.end === end))?.arms ?? [];
    return !arms.length || arms.some((a) => a.road !== road && a.road.middle && !a.road.crossing[a.end]) ? 0 : road.trim[end] + 1;
  });
  return [free[0], length - free[1]];
}

/** Avenues that everybody knows for their trees: longitude, latitude, metres around it, and the tree. */
const KNOWN: [number, number, number, Tree][] = [
  [140.8686, 38.2661, 420, "zelkova"], // Jozenji Avenue
  [127.687, 26.2155, 900, "palm"], // Kokusai Street
  [139.7625, 35.6818, 260, "ginkgo"], // From Tokyo Station to the Imperial Palace
  [139.5535, 35.3215, 700, "cherry"], // Wakamiya Avenue
  [135.4995, 34.699, 500, "ginkgo"], // Midosuji
];

/** Islands in the far south, where trees never lose their leaves. */
export const isSouthern = (lat: number) => lat < 28.6;

export interface Avenue {
  tree: Tree;
  /** Times the size of a tree along a usual street, and metres from one to the next. */
  size: number;
  step: number;
  /** Bushes between the trees. */
  hedges: boolean;
  /** Every tree: metres along the road, and to the left of its middle. */
  spots: { at: P2; turn: number; side: number; s: number }[];
}
/** The trees along a road with wide pavements, apart from spots that are `taken`. */
export function avenueOf(own: Street, streets: Street[], junctions: Junction[], taken: (at: P2, room?: number) => boolean): Avenue | undefined {
  const { road, line } = own;
  const pavement = pavementOf(road);
  if (pavement < 2 || road.deck) return;
  const r = randomAt(road.points[0][0] * 64 + 9, road.points[0][1] * 64);
  const [lon, lat] = [lonOf(road.points[0][0]), latOf(road.points[0][1])];
  const known = KNOWN.find(([a, b, metres]) => hypot((lon - a) * 111_320 * Math.cos((lat * Math.PI) / 180), (lat - b) * 110_950) < metres)?.[3];
  const usual: Tree[] = isSouthern(lat) ? ["camphor", "palm", "oak"] : lat > 39.5 ? ["zelkova", "ginkgo", "maple", "zelkova"] : ["ginkgo", "zelkova", "camphor", "ginkgo", "cherry", "zelkova", "camphor"];
  const any = usual[Math.floor(r() * usual.length)];
  // The wider the pavement, the larger the trees.
  const size = road.raised ? 0.96 : road.middle ? 2 : 1 + Math.min(0.5, Math.max(0, pavement - 3) * 0.1);
  const step = road.raised ? 5.2 : 9 * size ** 0.75;
  const spots: Avenue["spots"] = [];
  const row = (from: number, to: number, away: number, most: number) => {
    for (let s = from + 3; s < to; s += step)
      for (const side of [-away, away]) {
        const spot = along(line, s, side);
        if (randomAt(spot.at[0] + 3, spot.at[1])() > most || nearestOther(streets, road, spot.at) < 0.5 || taken(spot.at, 0.7)) continue;
        spots.push({ ...spot, side, s });
      }
  };
  const length = lengthOf(line);
  if (road.raised) {
    // Two rows of young cherries along the whole walk, also where side streets end beside it.
    const metre = lengthOf(road.points) / length;
    const [from, to] = [road.points[0], road.points.at(-1)!].map(onAvenue);
    for (let k = Math.ceil(Math.min(from, to) / step); k * step < Math.max(from, to); k++) {
      const s = Math.abs(k * step - from);
      const { at: here } = along(road.points, s * metre, 0);
      if (raisedAt(here) > RAISED - 0.01) for (const side of [-1, 1]) spots.push({ ...along(line, s, side * (road.middle! - 1.2)), side: side * (road.middle! - 1.2), s });
    }
    return { tree: "cherry", size, step, hedges: true, spots };
  }
  row(...freeOf(road, length), road.width / 2 - pavement + 0.75, 0.92);
  if (road.middle) {
    const [from, to] = walkOf(road, length, junctions);
    row(from + step * 0.4, to - 2, road.middle - 1.25, 0.96);
  }
  return { tree: known ?? any, size, step, hedges: !!road.middle || (pavement >= 3 && r() < 0.4), spots };
}

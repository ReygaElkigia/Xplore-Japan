import { cut, halfOf, keyOf, latOf, lonOf, MAP, mapTile, metresPerDegree, metresPerUnit, type Point, remember, type Road, sew, xOf, yOf } from "./map-data";
import type { P2 } from "./mesh";
import { groundAt } from "./relief";
import { hypot, inside } from "./shapes";
import { LEDGE, SLOPE } from "./waters";

/**
 * Bridges that the city data lacks. Each hangs in a gentle arch between the heights that the ground has
 * at its ends. Whatever stands, walks or drives on a street asks `streetAt` how high that is, and so gets
 * over the water. What a bridge looks like is in spans.ts.
 */
export interface Deck {
  /** The middle line on the map, and the metres from its start to each point. */
  points: Point[];
  marks: number[];
  /** Metres, pavements included, and from the middle to the kerb. */
  width: number;
  half: number;
  /** Only for people. */
  walked: boolean;
  /** Height over the ellipsoid at both ends, and how much it bends up in between. */
  ends: [number, number];
  bend: number;
  /** Whether each end is on land. Otherwise it meets another one over the water. */
  landed: [boolean, boolean];
}

/** Metres that a bridge rises in the middle for each metre of its length: one for cars, and one for people. */
const ARCH = { driven: 1 / 130, walked: 1 / 50 };
const HIGHEST = 1;

export const longOf = ({ marks }: Pick<Deck, "marks">) => marks.at(-1)!;
/** Height over the ellipsoid, so many metres from the start. */
export function heightOn(deck: Deck, s: number): number {
  const { ends: [a, b], bend } = deck;
  const long = longOf(deck);
  return a + ((b - a) * s) / long + (bend * s * (long - s)) / 2;
}

/** A deck of which one only knows where it is. To tell how high it is takes the land at its ends, and at those of all that are joined to it, which may be far away. */
export interface Plan extends Omit<Deck, "ends"> {
  raised(): Promise<Deck>;
}

/** All decks that reach into a map tile. */
export const decksIn = remember(60, async (_, tx, ty): Promise<Plan[]> => {
  const [pieces, seen]: [Road[], Set<string>] = [[], new Set()];
  /** Where other streets end, and whether cars drive there. */
  const others = new Map<string, boolean>();
  const water: Point[][][] = [];
  const queue: Point[] = [[tx, ty]];
  for (const [x, y] of queue) {
    if (seen.has(`${x},${y}`) || Math.max(Math.abs(x - tx), Math.abs(y - ty)) > 1) continue;
    seen.add(`${x},${y}`);
    const tile = await mapTile(MAP, x, y);
    water.push(...tile.water);
    for (const road of tile.roads) {
      if (!road.deck) {
        for (const p of [road.points[0], road.points.at(-1)!]) others.set(keyOf(p), others.get(keyOf(p)) || road.kind === "road");
        continue;
      }
      for (const points of cut(road.points, x, y)) {
        pieces.push({ ...road, points });
        // It goes on in the next tile.
        for (const [u, v] of [points[0], points.at(-1)!]) {
          if (Math.abs(u - x) < 1e-5) queue.push([x - 1, y]);
          if (Math.abs(u - x - 1) < 1e-5) queue.push([x + 1, y]);
          if (Math.abs(v - y) < 1e-5) queue.push([x, y - 1]);
          if (Math.abs(v - y - 1) < 1e-5) queue.push([x, y + 1]);
        }
      }
    }
  }
  if (!pieces.length) return [];

  const roads = sew(pieces);
  // The same way round for each tile, so that all of them see the same bridge.
  for (const road of roads) {
    const [[ax, ay], [bx, by]] = [road.points[0], road.points.at(-1)!];
    if (ax + ay * 0.37 > bx + by * 0.37) road.points = [...road.points].reverse();
  }
  const wet = (at: Point) => water.some((rings) => rings.reduce((odd, ring) => (inside(ring, ...at) ? !odd : odd), false));
  const metre = 1 / metresPerUnit(ty + 0.5);
  const count = new Map<string, number>();
  for (const { points } of roads) for (const p of [points[0], points.at(-1)!]) count.set(keyOf(p), (count.get(keyOf(p)) ?? 0) + 1);
  /** So many metres straight on from the start of a line, or from its end. */
  const beyond = (points: Point[], end: number, metres: number): Point => {
    const [a, b] = end ? [points.at(-1)!, points.at(-2)!] : points;
    const long = hypot(a[0] - b[0], a[1] - b[1]) || 1;
    return [a[0] + ((a[0] - b[0]) / long) * metres * metre, a[1] + ((a[1] - b[1]) / long) * metres * metre];
  };
  /** The ends on land, and whether cars come from there. */
  const landings = new Map<string, boolean>();
  for (const road of roads)
    for (const end of [0, 1]) {
      const at = road.points.at(-end)!;
      if (count.get(keyOf(at))! > 1) {
        if (others.has(keyOf(at))) landings.set(keyOf(at), others.get(keyOf(at))!);
        continue;
      }
      // On the map, some begin only over the water, and others end a few metres before the other bank.
      const last = Array.from({ length: 16 }, (_, i) => 15 - i).find((i) => wet(beyond(road.points, end, i)) && !wet(beyond(road.points, end, i + 1)));
      if (last === undefined && wet(at)) continue;
      const driven = !!others.get(keyOf(at));
      if (last !== undefined && last < (others.has(keyOf(at)) ? 5 : 15)) {
        const next = beyond(road.points, end, last + 1 + (driven ? 1 : LEDGE + SLOPE.least));
        road.points = end ? [...road.points.slice(0, -1), next] : [next, ...road.points.slice(1)];
      }
      landings.set(keyOf(road.points.at(-end)!), driven);
    }
  const marks = roads.map(({ points }) => {
    const [perLon, perLat] = metresPerDegree(latOf(points[0][1]));
    let s = 0;
    return points.map(([x, y], i) => (s += i ? hypot((lonOf(x) - lonOf(points[i - 1][0])) * perLon, (latOf(y) - latOf(points[i - 1][1])) * perLat) : 0));
  });
  /** Where decks begin and end, with those that do so there, and where the ground counts for that. */
  const nodes = new Map<string, { decks: number[]; landed: boolean; around: Point[] }>();
  const endsOf = ({ points }: Road) => [keyOf(points[0]), keyOf(points.at(-1)!)];
  roads.forEach(({ points }, i) =>
    [points[0], points.at(-1)!].forEach((at, end) => {
      const node = nodes.get(keyOf(at));
      if (node) return void node.decks.push(i);
      // Streets are level up to the water. Paths end where the bank goes down already, so the height is that of its top.
      const around = landings.get(keyOf(at)) ? [at] : [0, 2, 4, 5.5].map((metres) => beyond(points, end, metres));
      nodes.set(keyOf(at), { decks: [i], landed: landings.has(keyOf(at)), around });
    }),
  );
  /** How high the ends of decks are that are joined, by their names. */
  const levels = async (ends: string[], bend: number): Promise<Map<string, number>> => {
    const spots = ends.map((key) => nodes.get(key)!.around);
    const ground = await groundAt(Float64Array.from(spots.flatMap((around) => around.flatMap(([x, y]) => [lonOf(x), latOf(y)]))), true);
    let next = 0;
    const heights = new Map(ends.map((key, i) => [key, Math.max(...spots[i].map(() => ground[next++] || 0))]));
    for (let turn = 0; turn < 60; turn++)
      for (const key of ends) {
        const { landed, decks } = nodes.get(key)!;
        if (landed) continue;
        let [sum, weight] = [0, 0];
        for (const i of decks) {
          const [a, b] = endsOf(roads[i]);
          const long = marks[i].at(-1)! || 1;
          sum += heights.get(a === key ? b : a)! / long + (bend * long) / 2;
          weight += 1 / long;
        }
        heights.set(key, sum / weight);
      }
    return heights;
  };
  // Those that are joined over the water bend together.
  const joined: { bend: number; heights: () => Promise<Map<string, number>> }[] = [];
  roads.forEach((_, first) => {
    if (joined[first]) return;
    const group = new Set([first]);
    for (const i of group) for (const key of endsOf(roads[i])) if (!nodes.get(key)!.landed) for (const next of nodes.get(key)!.decks) group.add(next);
    const long = Math.max(...[...group].map((i) => marks[i].at(-1)!)) * (group.size > 1 ? 1.8 : 1);
    const arch = [...group].every((i) => roads[i].kind === "path") ? ARCH.walked : ARCH.driven;
    const bend = (8 * Math.min(HIGHEST, long * arch)) / (long * long || 1);
    const own = new Set([...group].flatMap((i) => endsOf(roads[i])));
    const ends = [...nodes.keys()].filter((key) => own.has(key));
    let known: Promise<Map<string, number>> | undefined;
    const heights = () => {
      if (!known) (known = levels(ends, bend)).catch(() => (known = undefined));
      return known;
    };
    for (const i of group) joined[i] = { bend, heights };
  });
  return roads.map((road, i): Plan => {
    const { bend, heights } = joined[i];
    const [a, b] = endsOf(road);
    const plan = { points: road.points, marks: marks[i], width: road.width, half: halfOf(road), walked: road.kind === "path", bend, landed: [a, b].map((key) => nodes.get(key)!.landed) as [boolean, boolean] };
    return { ...plan, raised: async () => heights().then((high) => ({ ...plan, ends: [high.get(a)!, high.get(b)!] })) };
  });
});

/** Metres from the middle of a line, and from its start, or nothing for spots beyond its ends. */
export function placeOn(line: P2[], marks: number[], x: number, y: number): { far: number; s: number } | undefined {
  let best: { far: number; s: number } | undefined;
  for (let i = 1; i < line.length; i++) {
    const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
    const [dx, dy] = [bx - ax, by - ay];
    const long = hypot(dx, dy) || 1e-6;
    const s = ((x - ax) * dx + (y - ay) * dy) / long;
    if ((i === 1 && s < -0.4) || (i === line.length - 1 && s > long + 0.4)) continue;
    const on = Math.min(long, Math.max(0, s));
    const far = hypot(x - ax - (dx * on) / long, y - ay - (dy * on) / long);
    if (!best || far < best.far) best = { far, s: marks[i - 1] + on };
  }
  return best;
}

/**
 * Height of the street at any point, or NaN: that of a bridge of ours, and about that of the ground elsewhere.
 * What `low` tells of belongs to a way on the ground, which goes on below a bridge.
 */
export async function streetAt(points: Float64Array, low: (i: number) => boolean = () => false): Promise<Float32Array> {
  const out = await groundAt(points, true);
  const tiles = new Set<number>();
  // Wide bridges reach over the edge of the tile that they are in.
  const near = 0.05;
  for (let i = 0; i < points.length; i += 2) {
    const [x, y] = [xOf(points[i]), yOf(points[i + 1])];
    for (let u = Math.floor(x - near); u <= x + near; u++) for (let v = Math.floor(y - near); v <= y + near; v++) tiles.add(u * 2 ** MAP + v);
  }
  const decks = new Set((await Promise.all([...tiles].map((key) => decksIn(MAP, Math.floor(key / 2 ** MAP), key % 2 ** MAP)))).flat());
  /** The points on each of them or near it. */
  const found: { deck: Promise<Deck>; on: [i: number, far: number, s: number][] }[] = [];
  for (const deck of decks) {
    const [lon, lat] = [lonOf(deck.points[0][0]), latOf(deck.points[0][1])];
    const [perLon, perLat] = metresPerDegree(lat);
    const line = deck.points.map(([x, y]): P2 => [(lonOf(x) - lon) * perLon, (latOf(y) - lat) * perLat]);
    const [reach, long] = [deck.width / 2 + 5, longOf(deck)];
    const [xs, ys] = [line.map(([x]) => x), line.map(([, y]) => y)];
    const [west, east, south, north] = [Math.min(...xs) - reach, Math.max(...xs) + reach, Math.min(...ys) - reach, Math.max(...ys) + reach];
    const spots: [i: number, far: number, s: number][] = [];
    for (let i = 0; i < points.length; i += 2) {
      const [x, y] = [(points[i] - lon) * perLon, (points[i + 1] - lat) * perLat];
      if (x < west || x > east || y < south || y > north) continue;
      const on = placeOn(line, deck.marks, x, y);
      if (on && on.far <= reach && !(on.s > 5 && on.s < long - 5 && low(i / 2))) spots.push([i / 2, on.far, on.s]);
    }
    if (spots.length) found.push({ deck: deck.raised(), on: spots });
  }
  for (const { deck, on } of await Promise.all(found.map(async ({ deck, on }) => ({ deck: await deck, on }))))
    for (const [i, far, s] of on) {
      const height = heightOn(deck, s);
      const ground = out[i];
      // The round corner of a side road may stick out over the water.
      if (far < deck.width / 2 + 0.7 ? !(ground > height) : ground < height - 1.2) out[i] = height;
    }
  return out;
}

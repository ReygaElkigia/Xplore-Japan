import { streetAt } from "./decks";
import { kiosksIn } from "./kiosks";
import { chain, crowdOn, cut, halfOf, joinUp, keyOf, kinksOn, latOf, lonOf, MAP, mapTile, metresPerDegree, type Point, raisedAt, type Road, ROUNDS, sew, signalOf, stoneStreets, stones, stopsOf, xOf, yOf } from "./map-data";
import type { P2, P3 } from "./mesh";
import { spotsAlong } from "./road-plan";
import { nearestOn } from "./shapes";
import type { Signal } from "./signals";
import { paintedNear } from "./survey";
import { type Block, type Path, PER_STEP, type Walkways, walkways } from "./walkways";

/** How a street is joined to others at one of its ends. */
export interface End {
  /** Which of the nodes. */
  node: number;
  /** Metres from the node to where the street begins. Between lies the junction. */
  trim: number;
  /** Metres from where the street begins to the line at which cars stop, or -1 when they need not. */
  stop: number;
  /** The same to the middle of the crossing for people, or -1 when there is none. */
  zebra: number;
  signal?: Signal;
}
/** Numbers for each spot along a street: x, y and z, and the way to the left. */
export const PER_SPOT = 5;
/** The middle line of a street, with what cars and people have to know. In metres, x east and y north. */
export interface Lane {
  spots: Float32Array;
  length: number;
  /** From the middle to the kerb. */
  half: number;
  /** Half of the width of a walk that lies between both directions, or 0. */
  middle: number;
  /** Where a walk that lies higher than the road starts or ends to climb, in metres from the start. */
  kinks?: number[];
  /** Width of the pavements. */
  pavement: number;
  cars: boolean;
  /** Leads over water, and nothing on it gets in the way of what goes on below. */
  bridge: boolean;
  ends: [End, End];
}
export interface Node {
  at: P3;
  /** In order against the clock, with the way each leaves in radians to the left of east. */
  arms: { lane: number; end: 0 | 1; angle: number }[];
  /** At the edge of what was looked at: streets go on, but not in here. */
  edge: boolean;
}
export interface Net extends Walkways {
  lanes: Lane[];
  nodes: Node[];
  /** Walls of buildings as x and y of both ends. What is behind one cannot be seen. */
  walls: Float32Array;
  /** 0 for quiet streets with houses, 1 for a city centre with large buildings. */
  urban: number;
}

/** The streets around a spot, as far as `reach` metres, joined over the edges of map tiles. Heights count from that of `origin`. */
export async function netAround(lon: number, lat: number, reach: number, origin: { lon: number; lat: number; height: number }): Promise<Net> {
  const [perLon, perLat] = metresPerDegree(origin.lat);
  const [x, y] = [xOf(lon), yOf(lat)];
  const unit = 1 / (perLon * (lonOf(x + 1) - lonOf(x)));
  const far = reach * unit;
  const local = ([u, v]: Point): P2 => [(lonOf(u) - origin.lon) * perLon, (latOf(v) - origin.lat) * perLat];
  const tiles: Promise<Road[]>[] = [];
  const walls: number[] = [];
  const count = { all: 0, large: 0 };
  const things: Promise<Omit<Block, "pass">[]>[] = [];
  for (let tx = Math.floor(x - far); tx <= Math.floor(x + far); tx++)
    for (let ty = Math.floor(y - far); ty <= Math.floor(y + far); ty++) {
      things.push(kiosksIn(MAP, tx, ty).then((all) => all.map(({ lon, lat, way, long, wide }) => ({ at: [(lon - origin.lon) * perLon, (lat - origin.lat) * perLat], turn: way, long, wide }))));
      tiles.push(mapTile(MAP, tx, ty).then(({ roads, buildings }) => {
        for (const { ring, size } of buildings) {
          if (Math.hypot(ring[0][0] - x, ring[0][1] - y) > far) continue;
          count.all++;
          if (size > 0) count.large++;
          const line = ring.map(local);
          line.forEach(([u, v], i) => {
            const [s, t] = line[(i + 1) % line.length];
            if (Math.hypot(s - u, t - v) > 2.5) walls.push(u, v, s, t);
          });
        }
        return roads.filter(({ kind }) => kind === "road" || kind === "path").flatMap((road) => cut(road.points, tx, ty).map((points) => ({ ...road, points })));
      }));
    }
  const near = ({ points }: Road) => points.some(([u, v], i) => i && toLine([x, y], points[i - 1], [u, v]) < far);
  const known = (await Promise.all(tiles)).flat();
  const all = chain(sew(known.filter(({ kind }) => kind === "road")));
  const roads = all.filter(near).map((road): Road => ({ ...road, trim: [0, 0], crossing: [false, false], on: [] }));
  const left = new Set(all.filter((road) => !near(road)).flatMap(({ points }) => [keyOf(points[0]), keyOf(points.at(-1)!)]));
  const junctions = joinUp(roads);

  const lines = roads.map(({ points }) => points.map(local));
  const spots = lines.map((line) => spotsAlong(line, 0, lengthOfLine(line), 5));
  const middles = junctions.map(({ at }) => local(at));
  const low = spots.flatMap((line, i) => line.map(() => !roads[i].deck));
  const heights = await streetAt(Float64Array.from([...spots.flat().map(({ at }) => at), ...middles].flatMap(([u, v]) => [origin.lon + u / perLon, origin.lat + v / perLat])), (i) => !!low[i]);
  const high = (i: number) => (Number.isNaN(heights[i]) ? 0 : heights[i] - origin.height);

  const index = new Map(roads.map((road, i) => [road, i]));
  let done = 0;
  const lanes = roads.map((road, i): Lane => {
    const numbers = new Float32Array(spots[i].length * PER_SPOT);
    spots[i].forEach(({ at, left }, k) => numbers.set([...at, high(done + k), ...left], k * PER_SPOT));
    done += spots[i].length;
    const stone = isStone(road);
    const stops = stopsOf(road, junctions);
    const ends = [0, 1].map((end): End => ({ node: -1, trim: road.trim[end], stop: stops[end] ? (road.crossing[end] ? 6.8 : 1.0) : -1, zebra: road.crossing[end] ? 2.2 : -1 })) as [End, End];
    return { spots: numbers, length: lengthOfLine(lines[i]), half: stone ? road.width / 2 : halfOf(road), middle: road.middle ?? 0, kinks: road.raised ? kinksOn(road.points) : undefined, pavement: stone ? 0 : (road.width - 2 * halfOf(road)) / 2, cars: !stone && halfOf(road) >= 1.7, bridge: !!road.deck, ends };
  });
  const nodes = junctions.map((junction, n): Node => {
    const { arms, at } = junction;
    return {
      at: [...middles[n], high(done + n)],
      edge: left.has(keyOf(at)),
      arms: arms.map((arm) => {
        const lane = index.get(arm.road)!;
        const end = lanes[lane].ends[arm.end];
        end.node = n;
        if (arm.road.crossing[arm.end]) end.signal = signalOf(junction, arm);
        return { lane, end: arm.end, angle: arm.angle };
      }),
    };
  });
  await measure(lanes, nodes, lon, lat, reach, (lon_, lat_) => [(lon_ - origin.lon) * perLon, (lat_ - origin.lat) * perLat]);

  const paths = sew(known.filter(({ kind }) => kind === "path")).filter(near).flatMap(({ points, width, deck }): Path[] => {
    const rest = { width, bridge: !!deck, ends: [keyOf(points[0]), keyOf(points.at(-1)!)] as [string, string], crowd: crowdOn(points) };
    return around(points.map(local), ROUNDS.map(([a, b, away]) => [...local([xOf(a), yOf(b)]), away])).map((line, _, all) => ({ ...rest, line, crowd: rest.crowd / all.length }));
  });
  const blocks = (await Promise.all(things)).flat().map((block): Block => ({ ...block, pass: passing(block, lines, lanes) }));
  const ways = walkways(lanes, nodes, paths, blocks);
  const steps = ways.walks.flatMap(({ line }) => Array.from({ length: line.length / PER_STEP }, (_, i): P2 => [origin.lon + line[i * PER_STEP] / perLon, origin.lat + line[i * PER_STEP + 1] / perLat]));
  const below = ways.walks.flatMap(({ line, lane, bridge }) => Array.from({ length: line.length / PER_STEP }, () => !(bridge || lanes[lane]?.bridge)));
  const ground = await streetAt(Float64Array.from(steps.flat()), (i) => below[i]);
  let step = 0;
  for (const { line } of ways.walks)
    for (let i = 2; i < line.length; i += PER_STEP, step++) {
      if (!Number.isNaN(ground[step])) line[i] += ground[step] - origin.height;
      line[i] += raisedAt([xOf(steps[step][0]), yOf(steps[step][1])]);
    }
  const urban = Math.min(1, Math.max(0, (count.large / Math.max(1, count.all) - 0.15) / 0.45));
  return { lanes, nodes, walls: Float32Array.from(walls), urban, ...ways };
}

/** On which side people pass something on the pavement: between it and the houses, unless there is no room for that. */
function passing({ at, turn, wide }: Omit<Block, "pass">, lines: P2[][], lanes: Lane[]): 1 | -1 {
  let [best, side]: [number, 1 | -1] = [Infinity, 1];
  lines.forEach((line, i) => {
    const { far, to } = nearestOn(line, ...at);
    const { half, pavement } = lanes[i];
    const kerb = far - half;
    if (kerb >= best) return;
    best = kerb;
    const behind = -Math.sin(turn) * (at[0] - to[0]) + Math.cos(turn) * (at[1] - to[1]) > 0;
    const room = pavement - kerb - wide / 2;
    side = behind === (room > 0.9 || room >= kerb - wide / 2) ? 1 : -1;
  });
  return side;
}

const lengthOfLine = (line: P2[]) => line.reduce((sum, [u, v], i) => (i ? sum + Math.hypot(u - line[i - 1][0], v - line[i - 1][1]) : 0), 0);
function toLine([x, y]: P2, [ax, ay]: P2, [bx, by]: P2): number {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
}

/** Splits a path in two where something stands in the middle of it. */
function around(line: P2[], things: [x: number, y: number, away: number][]): P2[][] {
  for (const [x, y, away] of things)
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [ux, uy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
      const [s, side] = [(x - a[0]) * ux + (y - a[1]) * uy, (y - a[1]) * ux - (x - a[0]) * uy];
      if (Math.abs(side) > away * 0.6 || s < away * 2 || s > long - away * 2) continue;
      return [-1, 1].map((left) => {
        const bend = [[-1.8, 0], [-0.75, 0.8], [0, 1], [0.75, 0.8], [1.8, 0]].map(([t, out]): P2 => [a[0] + ux * (s + t * away) - uy * (side + left * away) * out, a[1] + uy * (s + t * away) + ux * (side + left * away) * out]);
        return [...line.slice(0, i), ...bend, ...line.slice(i)];
      });
    }
  return [line];
}

/** Streets that are closed to cars: stone lanes of old quarters, and the grounds of the temple. */
function isStone(road: Road): boolean {
  if (road.width < 9 && stoneStreets(road.points[0])) return true;
  const [x, y] = road.points[Math.floor(road.points.length / 2)];
  return stones.some(({ corners }) =>
    corners.reduce((odd, [ax, ay], i) => {
      const [bx, by] = corners[(i + 1) % corners.length];
      return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd;
    }, false),
  );
}

/** Where the real markings are known, cars stop at the real lines and people walk over the real stripes. */
async function measure(lanes: Lane[], nodes: Node[], lon: number, lat: number, reach: number, local: (lon: number, lat: number) => P2): Promise<void> {
  const shapes = (await paintedNear(lon, lat, reach).catch(() => [])).map(({ points }) => {
    const ring = points.map(([a, b]) => local(a, b));
    const middle: P2 = [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
    // The long way through the shape, and how long and wide it is.
    let [xx, xy, yy] = [0, 0, 0];
    for (const [x, y] of ring) [xx, xy, yy] = [xx + (x - middle[0]) ** 2, xy + (x - middle[0]) * (y - middle[1]), yy + (y - middle[1]) ** 2];
    const turn = 0.5 * Math.atan2(2 * xy, xx - yy);
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const along = ring.map(([x, y]) => (x - middle[0]) * cos + (y - middle[1]) * sin);
    const across = ring.map(([x, y]) => (y - middle[1]) * cos - (x - middle[0]) * sin);
    return { middle, turn, long: Math.max(...along) - Math.min(...along), wide: Math.max(...across) - Math.min(...across) };
  });
  if (!shapes.length) return;
  for (const node of nodes)
    for (const { lane, end, angle } of node.arms) {
      const { half, ends } = lanes[lane];
      const own = ends[end];
      if (own.zebra < 0) continue;
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const [lines, bars]: [number[], number[]] = [[], []];
      for (const { middle, turn, long, wide } of shapes) {
        const [dx, dy] = [middle[0] - node.at[0], middle[1] - node.at[1]];
        const [s, side] = [dx * cos + dy * sin - own.trim, dy * cos - dx * sin];
        if (s < -8 || s > 34 || Math.abs(side) > half + 1 || wide > 0.8) continue;
        const same = Math.abs(Math.cos(turn - angle));
        // Who comes to the junction keeps left, which is the right side as seen from here.
        if (same < 0.3 && long > 1.8 && wide > 0.2 && side < 0) lines.push(s);
        else if (same > 0.93 && long > 1.6 && long < 7 && wide > 0.28 && s < 18) bars.push(s);
      }
      if (bars.length >= 4) own.zebra = bars.sort((a, b) => a - b)[bars.length >> 1];
      const beyond = lines.filter((s) => s > own.zebra + 1);
      if (beyond.length) own.stop = Math.min(...beyond) + 0.4;
      else own.stop = Math.max(own.stop, own.zebra + 4.4);
    }
}

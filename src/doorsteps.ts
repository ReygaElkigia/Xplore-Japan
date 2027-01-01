import type { Street } from "./avenue";
import { dice, type Front } from "./bays";
import { Carpet, Floor, type Look, spotsAlong, STONE } from "./carpet";
import type { Footprints } from "./footprints";
import { carsReach } from "./lanes";
import { halfOf, isStone, type Junction, lengthOf, pavementOf, type Point, type Road } from "./map-data";
import type { P2 } from "./mesh";
import { Has, ribbonOf, rimOf } from "./road-plan";
import { type Box, boxOf, inside, overlap } from "./shapes";

/**
 * The map and the 3D city were measured in different years, so that some houses stand at the very edge of a road or
 * in it. In front of those, the street gets a strip of pavement with a kerb, as wide as cars leave room for. Where a
 * road leads right into a house, its lines end before that, and posts stand at the kerb.
 */

/** Metres in front of a wall at which there has to be tar. */
const NEAR = 0.3;
/** How high a strip lies, and the stones at its edge. That is lower than a pavement, as people walk there without knowing of it. */
const FLOOR = 0.03;
const EDGE = 0.04;
/** How wide it is at shops and elsewhere, and what remains where cars need the room. */
const WIDE = { shop: 1.3, other: 0.75, least: 0.36 };
/** Metres of the gutter in front of it. */
const GUTTER = 0.46;
/** Metres between the spots at which the street before a wall is looked at. */
const STEP = 0.7;
/** Metres before a house at which the lines of a road end. */
const PLAIN = 6;
/** A little higher than the road, for what lies on it. */
const ON_ROAD = 0.008;

interface Tar {
  road: Road;
  line: P2[];
  /** All of it is in here. */
  box: Box;
  half: number;
  /** Metres from the middle to the outside of the cars. */
  reach: number;
  /** The part of the line between junctions. */
  from: number;
  to: number;
}
/** What the street before a spot on a wall leaves room for. */
interface Room {
  /** Metres that a strip can be wide, or 0 where there is no tar. */
  wide: number;
  /** The road there. */
  road?: Road;
  /** It leads right up to the wall. */
  ends?: boolean;
}
/** Metres along a wall, and how wide the strip is there. */
type Stop = [s: number, wide: number];
/** A straight piece of a wall. Outside is to the right of its way. */
interface Piece {
  front: Front;
  at: P2;
  way: P2;
  long: number;
  stops: Stop[];
  road?: Road;
  /** The pieces that meet it at a corner, where both have a strip. */
  before?: Piece;
  after?: Piece;
}
/** A spot on the kerb, or that when it is moved in by so many metres, and what lies behind it at the wall. */
interface Rib {
  at(inset: number): P2;
  foot: P2;
}

const spotOn = ({ at: [x, y], way: [u, v] }: Pick<Piece, "at" | "way">, s: number, out: number): P2 => [x + u * s + v * out, y + v * s - u * out];

/** Everything on the ground that has to do with the walls of one square, and where posts stand. */
export function doorsteps(streets: Street[], junctions: Junction[], local: (p: Point) => P2, fronts: Front[], real: Footprints | undefined, own: (p: P2) => boolean): { carpet: Carpet; posts: { at: P2; turn: number }[] } {
  const carpet = new Carpet();
  carpet.low = true;
  const posts: { at: P2; turn: number }[] = [];
  const tar = streets
    .filter(({ road }) => !isStone(road) && !road.deck)
    .map(({ road, line }): Tar => {
      const half = halfOf(road);
      return { road, line, box: boxOf(line, half), half, reach: carsReach({ half, middle: road.middle ?? 0 }), from: road.trim[0], to: lengthOf(line) - road.trim[1] };
    });
  const rims = junctions.filter(({ arms }) => !arms.every(({ road }) => isStone(road))).map(({ arms }) => {
    const rim = rimOf(arms, local);
    return { rim, box: boxOf(rim) };
  });

  const pieces = fronts.flatMap(piecesOf);
  for (const piece of pieces) {
    const { long, way } = piece;
    const before = boxOf([spotOn(piece, 0, NEAR), spotOn(piece, long, NEAR)], 0.01);
    const [roads, crossings] = [tar.filter(({ box }) => overlap(box, before)), rims.filter(({ box }) => overlap(box, before)).map(({ rim }) => rim)];
    const roomAt = (s: number) => roomBefore(piece, s, roads, crossings, real);
    const count = Math.max(1, Math.ceil(long / STEP));
    const stops = Array.from({ length: count + 1 }, (_, i): Stop => {
      const s = (long * i) / count;
      const { wide, road } = roomAt(Math.min(long - 0.05, Math.max(0.05, s)));
      piece.road ??= road;
      return [s, wide];
    });
    piece.stops = joined(stops);
    // Cars could come straight at the wall there.
    for (let s = 0.7; s < long - 0.3; s += 1.4) {
      const { wide, ends } = roomAt(s);
      const at = spotOn(piece, s, wide - 0.32);
      if (ends && own(at)) posts.push({ at, turn: Math.atan2(way[1], way[0]) });
    }
  }
  for (const piece of pieces) {
    const end = spotOn(piece, piece.long, 0);
    const next = piece.stops.at(-1)![1] ? pieces.find((other) => other !== piece && !other.before && other.stops[0][1] && Math.hypot(other.at[0] - end[0], other.at[1] - end[1]) < 0.12) : undefined;
    if (!next) continue;
    [piece.after, next.before] = [next, piece];
    // Where a wall only bends a little, two widths would meet far away from there.
    const [a, b] = [piece.stops.at(-1)!, next.stops[0]];
    if (Math.abs(piece.way[0] * next.way[1] - piece.way[1] * next.way[0]) < 0.8) a[1] = b[1] = Math.min(a[1], b[1]);
  }
  for (const piece of pieces) for (const run of runsOf(piece.stops)) lay(carpet, piece, run, own);
  if (real) for (const one of tar) plain(carpet, one, real, own);
  return { carpet, posts };
}

/** The straight pieces of a wall, as far as one can see them. */
function piecesOf(front: Front): Piece[] {
  const { foot, from, to } = front;
  const found: Piece[] = [];
  for (let i = 0; i < foot.length; i += 6) {
    const [ax, ay, bx, by, low, high] = foot.slice(i, i + 6);
    const start = Math.max(low, from);
    const long = Math.min(high, to) - start;
    if (long < 0.2) continue;
    const l = Math.hypot(bx - ax, by - ay) || 1;
    const way: P2 = [(bx - ax) / l, (by - ay) / l];
    found.push({ front, at: [ax + way[0] * (start - low), ay + way[1] * (start - low)], way, long, stops: [] });
  }
  return found;
}

/** Looks at the street before a spot on a wall. */
function roomBefore(piece: Piece, s: number, tar: Tar[], rims: P2[][], real?: Footprints): Room {
  const [wall, [x, y]] = [spotOn(piece, s, 0), spotOn(piece, s, NEAR)];
  // Another house may stand there.
  if (real?.inside(...spotOn(piece, s, 0.8))) return { wide: 0 };
  const [out, most]: [P2, number] = [[piece.way[1], -piece.way[0]], piece.front.shop ? WIDE.shop : WIDE.other];
  const room: Room = { wide: 0 };
  for (const { road, line, half, reach, from, to } of tar) {
    const near = onLine(line, x, y);
    if (near.far > half || near.s < from || near.s > to) continue;
    const along = Math.abs(near.way[0] * piece.way[0] + near.way[1] * piece.way[1]);
    let wide = most;
    if (along > 0.77) {
      const [dx, dy] = [near.to[0] - wall[0], near.to[1] - wall[1]];
      const far = Math.hypot(dx, dy);
      const faces = dx * out[0] + dy * out[1] > 0;
      // In a small street, one expects tar and a drain up to the walls.
      if (faces && half < 2.75 && half - far < 0.35) continue;
      wide = faces ? far - reach - 0.1 : WIDE.least;
    }
    if (along < 0.5 && half >= 1.7) room.ends = true;
    room.wide = Math.max(WIDE.least, Math.min(room.wide || most, wide));
    room.road ??= road;
  }
  if (!room.wide && rims.some((rim) => inside(rim, x, y))) room.wide = Math.min(most, WIDE.other);
  return room;
}

/** The nearest spot on a line: how far it is, metres from the start of the line, and the way that it runs there. */
function onLine(line: P2[], x: number, y: number): { far: number; to: P2; s: number; way: P2 } {
  let best = { far: Infinity, to: line[0], s: 0, way: [1, 0] as P2 };
  let gone = 0;
  for (let i = 1; i < line.length; i++) {
    const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
    const [dx, dy] = [bx - ax, by - ay];
    const l = Math.hypot(dx, dy) || 1e-9;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (l * l)));
    const to: P2 = [ax + dx * t, ay + dy * t];
    const far = Math.hypot(x - to[0], y - to[1]);
    if (far < best.far) best = { far, to, s: gone + l * t, way: [dx / l, dy / l] };
    gone += l;
  }
  return best;
}

/** Closes small gaps in a strip, leaves out what would be too short, and lets its kerb come no nearer to the cars between two stops. */
function joined(stops: Stop[]): Stop[] {
  const wide = stops.map(([, w]) => w);
  for (const on of [false, true])
    for (let i = 0, to = 0; i < wide.length; i = to + 1) {
      for (to = i; to + 1 < wide.length && wide[to + 1] > 0 === wide[i] > 0; ) to++;
      const [first, last] = [i === 0, to === wide.length - 1];
      if (wide[i] > 0 !== on || (first && last) || (!on && (first || last))) continue;
      const long = stops[to][0] - stops[i][0];
      if (long < (on ? 1.3 : 2)) wide.fill(on ? 0 : WIDE.least, i, to + 1);
    }
  return stops.map(([s], i) => [s, wide[i] && Math.min(...[wide[i - 1], wide[i], wide[i + 1]].filter((w) => w > 0))]);
}

/** The parts of a wall that get a strip, with no more stops than needed. */
function runsOf(stops: Stop[]): Stop[][] {
  const runs: Stop[][] = [[]];
  for (const stop of stops) {
    if (stop[1]) runs.at(-1)!.push(stop);
    else if (runs.at(-1)!.length) runs.push([]);
  }
  return runs
    .filter((run) => run.length > 1)
    .map((run) => {
      let last = run[0];
      return run.filter((stop, i) => {
        const keep = !i || i === run.length - 1 || Math.abs(stop[1] - run[i - 1][1]) > 0.01 || Math.abs(stop[1] - run[i + 1][1]) > 0.01 || run[i + 1][0] - last[0] > 3;
        if (keep) last = stop;
        return keep;
      });
    });
}

/** Where the strips of two walls meet at a corner. */
function cornerOf(a: Piece, b: Piece): Rib {
  const [wa, wb] = [a.stops.at(-1)![1], b.stops[0][1]];
  const turn = a.way[0] * b.way[1] - a.way[1] * b.way[0];
  const straight = a.way[0] * b.way[0] + a.way[1] * b.way[1];
  const at = (inset: number): P2 => {
    const [p, q] = [spotOn(a, a.long, wa - inset), spotOn(b, 0, wb - inset)];
    if (Math.abs(turn) < 0.12 || straight < -0.6) return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const t = ((q[0] - p[0]) * b.way[1] - (q[1] - p[1]) * b.way[0]) / turn;
    return [p[0] + a.way[0] * t, p[1] + a.way[1] * t];
  };
  return { at, foot: b.at };
}

/** The end of a strip, where its kerb turns to the wall. `way` leads into the strip. */
function endOf(piece: Piece, [s, wide]: Stop, way: 1 | -1, most: number): Rib[] {
  const r = Math.min(0.3, wide * 0.5, most);
  const round = [0, 1, 2, 3].map((k) => {
    const angle = (k / 3) * (Math.PI / 2);
    return (inset: number): [number, number] => {
      const left = Math.max(0, r - inset);
      return [s + way * (inset + left * (1 - Math.cos(angle))), wide - inset - left * (1 - Math.sin(angle))];
    };
  });
  return [(inset: number): [number, number] => [s + way * inset, -0.03], ...round].map((at) => ({ at: (inset) => spotOn(piece, ...at(inset)), foot: spotOn(piece, at(STONE)[0], -0.03) }));
}

/** Lays one strip: a gutter, the stones of a kerb, and paving behind them. */
function lay(carpet: Carpet, piece: Piece, run: Stop[], own: (p: P2) => boolean): void {
  const { front, stops, at, way, road, before, after } = piece;
  const [first, last] = [run[0], run.at(-1)!];
  const along = ([x, y]: P2) => (x - at[0]) * way[0] + (y - at[1]) * way[1];
  const away = ([x, y]: P2) => (x - at[0]) * way[1] - (y - at[1]) * way[0];
  const most = (last[0] - first[0]) / 2 - 0.02;
  const start = before && first === stops[0] ? [cornerOf(before, piece)] : endOf(piece, first, 1, most);
  const end = after && last === stops.at(-1) ? [cornerOf(piece, after)] : endOf(piece, last, -1, most).reverse();
  // In an inner corner, the kerb ends before the wall does.
  const [from, to] = [Math.max(along(start.at(-1)!.at(0)), along(start.at(-1)!.at(STONE))) + 0.05, Math.min(along(end[0].at(0)), along(end[0].at(STONE))) - 0.05];
  const ribs = [...start, ...run.filter(([s]) => s > from && s < to).map(([s, wide]): Rib => ({ at: (inset) => spotOn(piece, s, wide - inset), foot: spotOn(piece, s, -0.03) })), ...end];

  const pick = (n: number) => dice(front.id, n, 91);
  const seed = Math.floor(pick(0) * 997);
  // What two houses have in the same place must not flicker.
  const more = pick(1) * 0.003;
  const kerb: Look = { kind: Floor.Kerb, seed, has: 1 };
  const paving: Look = { kind: Floor.Corner, seed, extra: [1, 0, 2, 1, 0][Math.floor(pick(2) * 5)] + 10 * Math.floor(pick(3) * 3) };
  const drain: Look = { kind: Floor.Road, seed, half: 5, has: road && !pavementOf(road) ? Has.lids : Has.gutter, length: 1000 };
  let gone = pick(4) * 20;
  const marks = ribs.map((rib, i) => (gone += i ? Math.hypot(rib.at(0)[0] - ribs[i - 1].at(0)[0], rib.at(0)[1] - ribs[i - 1].at(0)[1]) : 0));
  let part: number[] = [];
  const mine = (i: number) => own([(ribs[i].foot[0] + ribs[i + 1].foot[0]) / 2, (ribs[i].foot[1] + ribs[i + 1].foot[1]) / 2]);
  ribs.forEach((_, i) => {
    part.push(i);
    if (i < ribs.length - 1 && mine(i)) return;
    if (part.length > 1) {
      const line = (inset: number) => part.map((k) => ribs[k].at(inset));
      const [drained, edge, top, back, foot] = [line(-GUTTER), line(0), line(0.02), line(STONE), part.map((k) => ribs[k].foot)];
      const mark = (lists: P2[][], off: (n: number) => number) => (p: P2): P2 => {
        const n = lists.findIndex((list) => list.includes(p));
        return [marks[part[lists[n].indexOf(p)]], off(n)];
      };
      carpet.between(drained, edge, drain, () => [ON_ROAD + 0.004 + more, ON_ROAD + 0.004 + more], mark([drained, edge], (n) => 5 - (n ? 0 : GUTTER)));
      carpet.between(edge, top, { ...kerb, half: 1 }, () => [-0.05, EDGE + more], mark([edge, top], () => 0));
      carpet.between(top, back, kerb, () => [EDGE + more, EDGE + more], mark([top, back], () => 0));
      carpet.between(back, foot, paving, () => [FLOOR + more, FLOOR + more], (p) => [along(p), away(p)]);
    }
    part = [i];
  });
}

/** Lays plain tar over the lines of a road where it leads into a house. */
function plain(carpet: Carpet, { road, line, half, from, to }: Tar, real: Footprints, own: (p: P2) => boolean): void {
  if (to - from < 1) return;
  const hits = spotsAlong(line, from, to, 1).filter(({ at }) => real.inside(...at));
  if (!hits.length) return;
  const look: Look = { kind: Floor.Junction, seed: Math.floor(Math.abs(line[0][0] * 7 + line[0][1] * 13)) % 997 };
  let part: typeof hits = [];
  // The same spots as those of the road, so that both bend in the same places.
  const spots = ribbonOf(road, line);
  spots.forEach((spot, i) => {
    const near = hits.some(({ s }) => Math.abs(s - spot.s) < PLAIN);
    if (near) part.push(spot);
    if (near && i < spots.length - 1) return;
    if (part.length > 1) carpet.band(part, own, -half, half, look, 0, () => [ON_ROAD, ON_ROAD]);
    part = [];
  });
}

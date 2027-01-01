import type { P2, P3 } from "./mesh";
import type { Lane } from "./lanes";
import type { Net, Node } from "./net";
import type { Signal } from "./signals";

/** Numbers for each point of a walk: x, y and z, the metres from its start, and east and north of the way it runs there. */
export const PER_STEP = 6;

/** A way for people between two knots: along one side of a street, over it, or through a park. */
export interface Walk {
  line: Float32Array;
  length: number;
  knots: [number, number];
  /** Metres that people may leave its middle to either side. */
  room: number;
  /** People for each ten metres when it is busy, and nobody where one only passes through. */
  much: number;
  /** Where the houses are: 1 for the left side, -1 for the right one, 0 for neither. */
  wall: -1 | 0 | 1;
  /** Which street, or -1. */
  lane: number;
  /** Cars drive here as well. */
  shared: boolean;
  /** A path that leads over water. */
  bridge?: boolean;
  /** Over a road: metres from its start to the kerb on this side and to the one on the other side. */
  over?: { from: number; to: number; signal?: Signal; /** From corner to corner: metres that the kerb is further back for each metre to the side. */ corner?: number };
}
export interface Knot {
  at: P2;
  walks: number[];
}
/** Something that takes a part of the pavement: its middle, which way it runs, and its size in metres. */
export interface Block {
  at: P2;
  turn: number;
  long: number;
  wide: number;
  /** On which side people pass it: 1 for the left one, seen along the way it runs, and -1 for the right one. */
  pass: 1 | -1;
}
export interface Walkways {
  walks: Walk[];
  knots: Knot[];
  /** What people have to walk around, apart from the houses. */
  blocks: Block[];
}
/** A path in a park, with the keys of its ends. */
export interface Path {
  line: P2[];
  width: number;
  ends: [string, string];
  /** How many times as many people as usual walk here. */
  crowd: number;
  /** Leads over water. */
  bridge: boolean;
}

/** The height of a pavement over the road, as in road-plan.ts. */
const HIGH = 0.05;
/** Streets that one may cross anywhere, as half of the part for cars. */
const NARROW = 3.6;

/** Metres from the middle of a street to where people walk, and how far they may leave that. */
function bandOf({ half, pavement, cars }: Lane): { off: number; room: number; much: number } {
  if (!cars && !pavement) return { off: half * 0.5, room: Math.max(0.15, half * 0.5 - 0.45), much: half > 1.6 ? 3.2 : 1 };
  // Lamps, trees and boxes stand at the kerb, and shops put things in front of their walls.
  if (pavement >= 2.4) {
    const more = pavement - 3;
    return { off: half + 1.72 + more * 0.55, room: 0.55 + more * 0.4, much: 3 + more * 0.5 };
  }
  if (pavement >= 1.9) return { off: half + 1.28, room: 0.3, much: 1.8 };
  if (pavement >= 1.4) return { off: half + 0.95, room: 0.22, much: 1.1 };
  return half >= 2.6 ? { off: half - 0.85, room: 0.35, much: 0.4 } : half >= 1.5 ? { off: half - 0.62, room: 0.25, much: 0.2 } : { off: half * 0.35, room: 0.2, much: 0.08 };
}

/** One end of a street, seen from its junction and looking outwards. */
interface Arm {
  lane: number;
  end: 0 | 1;
  /** A spot at this distance to the left. */
  on(side: number): P2;
  out: P2;
  band: ReturnType<typeof bandOf>;
}

const PER_SPOT = 5;
const away = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const between = (a: P2, b: P2, t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Whether cars drive over a spot. */
export const inTraffic = ({ lanes }: Pick<Net, "lanes">, x: number, y: number): boolean =>
  lanes.some(({ cars, half, middle, spots }) => {
    if (!cars) return false;
    let far = Infinity;
    for (let i = PER_SPOT; i < spots.length; i += PER_SPOT) {
      const [ax, ay] = [spots[i - PER_SPOT] - x, spots[i - PER_SPOT + 1] - y];
      const [dx, dy] = [spots[i] - x - ax, spots[i + 1] - y - ay];
      const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      far = Math.min(far, Math.hypot(ax + dx * t, ay + dy * t));
    }
    // On some avenues, people walk in the middle.
    return far < half + 0.4 && far >= (middle && middle - 0.4);
  });

/** Spots where people walk along the streets near a point: metres east, north and up. */
export function sidewalks({ walks }: Pick<Net, "walks">, reach: number): P3[] {
  const chosen: P3[] = [];
  for (const { line, over } of walks) {
    if (over) continue;
    let last = -Infinity;
    for (let i = 0; i < line.length; i += PER_STEP) {
      const [x, y, z, s] = line.subarray(i, i + 4);
      if (s - last < 3 || Math.hypot(x, y) > reach) continue;
      chosen.push([x, y, z]);
      last = s;
    }
  }
  return chosen;
}

/** Works out where people can walk. The heights are still missing, only what lies above the ground is there. */
export function walkways(lanes: Lane[], nodes: Node[], paths: Path[], blocks: Block[]): Walkways {
  const walks: Walk[] = [];
  const knots: Knot[] = [];
  const knot = (at: P2) => knots.push({ at, walks: [] }) - 1;
  /** Moves a spot in something that takes the pavement to the side on which people pass that. */
  const aside = (at: P2): P2 => {
    for (const { at: [x, y], turn, long, wide, pass } of blocks) {
      const [c, s, dx, dy] = [Math.cos(turn), Math.sin(turn), at[0] - x, at[1] - y];
      const [u, side] = [dx * c + dy * s, wide / 2 + 0.7];
      if (Math.abs(u) < long / 2 + 0.6 && Math.abs(dy * c - dx * s) < side) return [x + c * u - s * pass * side, y + s * u + c * pass * side];
    }
    return at;
  };
  /** `lift` is the height of each point over the ground. */
  const link = (points: P2[], lift: (i: number) => number, a: number, b: number, more: Omit<Walk, "line" | "length" | "knots">): void => {
    const clean = points.map((at, i) => ({ at, z: lift(i) })).filter(({ at }, i, all) => !i || away(at, all[i - 1].at) > 0.05);
    if (clean.length < 2) clean.push({ ...clean[0], at: [clean[0].at[0] + 0.1, clean[0].at[1]] });
    const line = new Float32Array(clean.length * PER_STEP);
    let length = 0;
    const ways = clean.slice(1).map(({ at }, i): P2 => {
      const from = clean[i].at;
      const l = away(at, from) || 1;
      return [(at[0] - from[0]) / l, (at[1] - from[1]) / l];
    });
    clean.forEach(({ at, z }, i) => {
      if (i) length += away(at, clean[i - 1].at);
      // At a bend, halfway between both directions. That keeps those who walk on its inside from turning in circles.
      const [before, after] = [ways[Math.max(0, i - 1)], ways[Math.min(ways.length - 1, i)]];
      const [x, y] = [before[0] + after[0], before[1] + after[1]];
      const l = Math.hypot(x, y);
      line.set([...at, z, length, ...(l > 0.05 ? [x / l, y / l] : after)], i * PER_STEP);
    });
    const n = walks.push({ line, length, knots: [a, b], ...more }) - 1;
    knots[a].walks.push(n);
    knots[b].walks.push(n);
  };

  const streets = new Streets(lanes);
  /** The same for a way that may lead over roads which are not its own. Each part leads over one at most. */
  const linkAcross = (points: P2[], lift: number, a: number, b: number, more: Omit<Walk, "line" | "length" | "knots">): void => {
    const over = streets.over(points);
    let [start, from] = [0, a];
    over.forEach((road, i) => {
      const cut = i < over.length - 1 ? (road.to + over[i + 1].from) / 2 : Infinity;
      const part = piece(points, start, cut);
      const to = cut < Infinity ? knot(part.at(-1)!) : b;
      link(part, () => lift, from, to, { ...more, over: { from: road.from - start, to: road.to - start } });
      [start, from] = [cut, to];
    });
    if (!over.length) link(points, () => lift, a, b, more);
  };

  /** The spot of a street at some distance from its start, and the way to its left. */
  const spotOf = ({ spots, length }: Lane, s: number): { at: P2; left: P2 } => {
    const count = spots.length / PER_SPOT;
    let walked = 0;
    const want = Math.min(length, Math.max(0, s));
    for (let i = 1; i < count; i++) {
      const [j, k] = [(i - 1) * PER_SPOT, i * PER_SPOT];
      const step = Math.hypot(spots[k] - spots[j], spots[k + 1] - spots[j + 1]);
      if (walked + step >= want || i === count - 1) {
        const t = step ? Math.min(1, (want - walked) / step) : 0;
        const at = between([spots[j], spots[j + 1]], [spots[k], spots[k + 1]], t);
        const l = step || 1;
        return { at, left: [-(spots[k + 1] - spots[j + 1]) / l, (spots[k] - spots[j]) / l] };
      }
      walked += step;
    }
    return { at: [spots[0], spots[1]], left: [spots[3], spots[4]] };
  };
  const bands = lanes.map(bandOf);

  // ---- Corners: where the ways along two streets next to each other meet.
  /** Knots by street, end and side (1 for the left of the street). */
  const ends = lanes.map((): Record<string, number> => ({}));
  const corners: number[][] = nodes.map(({ at, arms }) => {
    const all = arms.map(({ lane, end }): Arm => {
      const own = lanes[lane];
      const { at: from, left } = spotOf(own, end ? own.length - own.ends[1].trim : own.ends[0].trim);
      const sign = end ? -1 : 1;
      const side: P2 = [left[0] * sign, left[1] * sign];
      return { lane, end, band: bands[lane], on: (s) => [from[0] + side[0] * s, from[1] + side[1] * s], out: [side[1], -side[0]] };
    });
    if (all.length === 1) {
      const n = knot([at[0], at[1]]);
      for (const side of [1, -1]) ends[all[0].lane][`${all[0].end}${side}`] = n;
      return [n];
    }
    return all.map((a, i) => {
      const b = all[(i + 1) % all.length];
      const n = knot(aside(meet(a, a.band.off, b, -b.band.off)));
      // The left of an arm is the left of its street when that starts here, and the right one when it ends.
      ends[a.lane][`${a.end}${a.end ? -1 : 1}`] = n;
      ends[b.lane][`${b.end}${b.end ? 1 : -1}`] = n;
      return n;
    });
  });

  // ---- Paths end at the pavement, not in the middle of the street
  const joints = new Map<string, number>();
  const doors: { lane: number; side: number; s: number; n: number }[] = [];
  /** The way of a path from one of its ends on, without the part on the street, and the knot where it begins. */
  const enter = (line: P2[], key: string): { line: P2[]; n: number } | undefined => {
    const { cut, lane } = streets.leave(line, bands);
    if (lane < 0) {
      if (!joints.has(key)) joints.set(key, knot(line[0]));
      return { line, n: joints.get(key)! };
    }
    const rest = piece(line, cut, Infinity);
    if (rest.length < 2) return;
    const own = lanes[lane];
    const { s, side } = streets.along(lane, rest[0]);
    const [first, last] = [ends[lane][`0${side}`], ends[lane][`1${side}`]];
    // At a junction, that is its corner.
    let n = s < own.ends[0].trim + 2 ? first : s > own.length - own.ends[1].trim - 2 ? last : doors.find((d) => d.lane === lane && d.side === side && Math.abs(d.s - s) < 1.5)?.n;
    if (n === undefined) {
      const { at, left } = spotOf(own, s);
      const off = bands[lane].off * side;
      n = knot(aside([at[0] + left[0] * off, at[1] + left[1] * off]));
      doors.push({ lane, side, s, n });
    }
    return { line: [knots[n].at, ...rest], n };
  };
  const inPark = paths.flatMap(({ line, ends: [first, last], ...rest }) => {
    const start = enter(line, first);
    const end = start && enter([...start.line].reverse(), last);
    return end ? [{ line: end.line.reverse(), a: start.n, b: end.n, ...rest }] : [];
  });

  // ---- Along both sides of each street
  /** Knots on the walks in the middle of avenues, by the junction where they go on. */
  const middles = new Map<number, number>();
  lanes.forEach((lane, i) => {
    const { half, pavement, cars, length } = lane;
    const { off, room, much } = bands[i];
    const lift = pavement ? HIGH : 0;
    const crossings = [0, 1].map((end) => lane.ends[end].zebra >= 0);
    const [from, to] = [lane.ends[0].trim, length - lane.ends[1].trim];
    const stripes = [0, 1].map((end) => {
      if (!crossings[end]) return;
      const s = end ? to - lane.ends[1].zebra : from + lane.ends[0].zebra;
      const { at, left } = spotOf(lane, s);
      return { s, sides: [1, -1].map((side) => knot([at[0] + left[0] * off * side, at[1] + left[1] * off * side])), centre: lane.middle ? knot(at) : -1 };
    });
    [1, -1].forEach((side, k) => {
      const [first, last] = [ends[i][`0${side}`], ends[i][`1${side}`]];
      if (first === undefined || last === undefined) return;
      const on = (s: number): P2 => {
        const { at, left } = spotOf(lane, s);
        return [at[0] + left[0] * off * side, at[1] + left[1] * off * side];
      };
      /** How far along the street a corner is. */
      const reach = (n: number, end: 0 | 1) => {
        const { at, left } = spotOf(lane, end ? length : 0);
        const [dx, dy] = [knots[n].at[0] - at[0], knots[n].at[1] - at[1]];
        return (end ? length : 0) + dx * left[1] - dy * left[0];
      };
      const stops: { n: number; s: number }[] = [{ n: first, s: Math.min(reach(first, 0), length * 0.5) }];
      for (const stripe of stripes) if (stripe) stops.push({ n: stripe.sides[k], s: stripe.s });
      for (const door of doors) if (door.lane === i && door.side === side) stops.push(door);
      stops.push({ n: last, s: Math.max(reach(last, 1), length * 0.5) });
      const middle = stops.splice(1, stops.length - 2).sort((a, b) => a.s - b.s);
      stops.splice(1, 0, ...middle);
      for (let j = 1; j < stops.length; j++) {
        const [a, b] = [stops[j - 1], stops[j]];
        const points: P2[] = [knots[a.n].at];
        const [s0, s1] = [Math.max(a.s, 0) + 0.8, Math.min(b.s, length) - 0.8];
        const count = Math.max(0, Math.ceil((s1 - s0) / 4));
        /** Whether one point lies ahead of the last one, seen along the street. On the inside of a bend, some do not. */
        const ahead = (p: P2, s: number) => {
          const { left } = spotOf(lane, s);
          const [x, y] = points.at(-1)!;
          return (p[0] - x) * left[1] - (p[1] - y) * left[0] > 0.2;
        };
        for (let c = 0; c <= count && s1 > s0; c++) {
          const s = count ? s0 + ((s1 - s0) * c) / count : s0;
          const p = aside(on(s));
          if (ahead(p, s)) points.push(p);
        }
        while (points.length > 1 && !ahead(knots[b.n].at, Math.max(s0, s1))) points.pop();
        points.push(knots[b.n].at);
        const more = { room, much, wall: side as 1 | -1, lane: i, shared: cars && !pavement };
        if (more.shared) link(points, () => lift, a.n, b.n, more);
        else linkAcross(points, lift, a.n, b.n, more);
      }
    });
    // Over the stripes, from the left side to the right one.
    stripes.forEach((stripe, end) => {
      if (!stripe) return;
      const [a, b] = stripe.sides.map((n) => knots[n].at);
      const long = away(a, b);
      const edge = Math.max(0, off - half);
      const { signal } = lane.ends[end];
      if (lane.middle) {
        // With a rest in the middle, where one may also go on along the walk.
        const marks = [0, edge - 0.05, edge + 0.12, long / 2];
        for (const [p, n] of [[a, stripe.sides[0]], [b, stripe.sides[1]]] as const) {
          const at = marks.map((s) => between(p, knots[stripe.centre].at, s / (long / 2)));
          link(at, (k) => (k < 2 ? HIGH : 0), n, stripe.centre, { room: 1.45, much: 0, wall: 0, lane: i, shared: false, over: { from: edge, to: long / 2 - lane.middle, signal } });
        }
        return;
      }
      const marks = pavement ? [0, edge - 0.05, edge + 0.12, long / 2, long - edge - 0.12, long - edge + 0.05, long] : [0, long / 2, long];
      link(marks.map((s) => between(a, b, s / long)), (n) => (pavement && (n < 2 || n > 4) ? HIGH : 0), stripe.sides[0], stripe.sides[1], { room: 1.45, much: 0, wall: 0, lane: i, shared: false, over: { from: edge, to: long - edge, signal } });
    });
    if (lane.middle) {
      // Along the walk between both directions. It goes on over the mouths of side streets.
      const [a, b] = [0, 1].map((end): { n: number; s: number; steps: boolean } => {
        const stripe = stripes[end];
        if (stripe) return { n: stripe.centre, s: stripe.s, steps: true };
        const { node } = lane.ends[end];
        const goes = nodes[node]?.arms.some((arm) => arm.lane !== i && lanes[arm.lane].middle && lanes[arm.lane].ends[arm.end].zebra < 0);
        if (goes && !middles.has(node)) middles.set(node, knot([nodes[node].at[0], nodes[node].at[1]]));
        return goes ? { n: middles.get(node)!, s: end ? length : 0, steps: false } : { n: -1, s: end ? to - 1.5 : from + 1.5, steps: false };
      });
      if (b.s - a.s < 6) return;
      const parts = Math.ceil((b.s - a.s) / 4);
      const marks = [...Array.from({ length: parts + 1 }, (_, k) => a.s + ((b.s - a.s) * k) / parts), ...(lane.kinks ?? []).filter((s) => s > a.s + 0.3 && s < b.s - 0.3)].sort((p, q) => p - q);
      const line = marks.map((s) => spotOf(lane, s).at);
      const last = line.length - 1;
      const [n, m] = [a, b].map(({ n: known }, k) => (known < 0 ? knot(line[k * last]) : known));
      // Benches and lamps stand on a wide walk, and trees in beds beside a raised one.
      link(line, (k) => ((k === 0 && a.steps) || (k === last && b.steps) ? 0 : HIGH), n, m, { room: lane.middle - (lane.kinks ? 2.2 : 3.4), much: 5, wall: 0, lane: i, shared: false });
    }
  });

  // ---- Where people cross in all directions at once
  nodes.forEach(({ arms }, n) => {
    const signal = arms.map(({ lane, end }) => lanes[lane].ends[end].signal).find((s) => s?.scramble);
    if (!signal) return;
    // Such crossings are where the crowds are.
    for (const walk of walks) {
      const far = Math.min(...[0, 1].map((k) => away(knots[walk.knots[k]].at, [nodes[n].at[0], nodes[n].at[1]])));
      if (!walk.over && walk.much > 0.3) walk.much *= 1 + 2 * Math.max(0, 1 - far / 60);
    }
    const own = corners[n];
    /** Metres from a corner to the kerb: more where the pavements are wide. */
    const edges = own.map((_, i) => 1.5 + 0.7 * [arms[i], arms[(i + 1) % arms.length]].reduce((sum, { lane }) => sum + bands[lane].off - lanes[lane].half - 1.72, 0));
    own.forEach((a, i) => {
      for (let j = i + 2; j < own.length; j++) {
        if (i === 0 && j === own.length - 1) continue;
        const [p, q] = [knots[a].at, knots[own[j]].at];
        const long = away(p, q);
        if (long < 10 || long > 60) continue;
        const [from, to] = [edges[i], long - edges[j]];
        const marks = [0, from - 0.05, from + 0.12, long / 2, to - 0.12, to + 0.05, long];
        link(marks.map((s) => between(p, q, s / long)), (k) => (k < 2 || k > 4 ? HIGH : 0), a, own[j], { room: 2.2, much: 0, wall: 0, lane: -1, shared: false, over: { from, to, signal, corner: 0.6 } });
      }
    });
  });

  // ---- Over the mouths of small streets, from corner to corner
  nodes.forEach(({ arms }, n) => {
    if (arms.length < 2) return;
    arms.forEach(({ lane, end }, k) => {
      const own = lanes[lane];
      if (own.ends[end].zebra >= 0 || (own.cars && own.half > NARROW)) return;
      const [a, b] = [corners[n][(k + arms.length - 1) % arms.length], corners[n][k]];
      if (a === b) return;
      const [p, q] = [knots[a].at, knots[b].at];
      const long = away(p, q);
      if (long < 0.2 || long > 24) return;
      const edge = own.pavement ? ((bands[lane].off - own.half) / (2 * bands[lane].off)) * long : 0;
      const raised = own.pavement > 0;
      const marks = raised ? [0, edge - 0.05, edge + 0.12, long / 2, long - edge - 0.12, long - edge + 0.05, long] : [0, long / 2, long];
      link(marks.map((s) => between(p, q, s / long)), (i) => (raised && (i < 2 || i > 4) ? HIGH : 0), a, b, { room: Math.min(0.5, bands[lane].room + 0.1), much: 0, wall: 0, lane, shared: own.cars && !own.pavement, over: own.cars ? { from: edge, to: long - edge } : undefined });
    });
  });

  // ---- Through parks and gardens
  for (const { line, a, b, width, crowd, bridge } of inPark) {
    // Close enough together to follow the ground.
    const points = line.flatMap((p, i): P2[] => {
      if (!i) return [p];
      const parts = Math.max(1, Math.ceil(away(p, line[i - 1]) / 4));
      return Array.from({ length: parts }, (_, k) => between(line[i - 1], p, (k + 1) / parts));
    });
    linkAcross(points, 0, a, b, { room: Math.max(0.2, Math.min(2.2, width / 2 - 0.35)), much: (width > 2.6 ? 0.6 : 0.3) * crowd, wall: 0, lane: -1, shared: false, bridge });
  }
  return { walks, knots, blocks };
}

/** The part of a line between two distances from its start. */
function piece(points: P2[], from: number, to: number): P2[] {
  const out: P2[] = [];
  let s = 0;
  points.forEach((p, i) => {
    if (!i) return void (from <= 0 && out.push(p));
    const last = points[i - 1];
    const step = away(p, last) || 1e-6;
    if (from > s && from < s + step) out.push(between(last, p, (from - s) / step));
    if (to > s && to <= s + step) out.push(between(last, p, (to - s) / step));
    else if (s + step >= from && s + step < to) out.push(p);
    s += step;
  });
  return out;
}

/** Finds the streets that a point lies on, by squares of sixteen metres. */
class Streets {
  /** Which street, and both ends of a piece of it. */
  private readonly cells = new Map<number, number[]>();
  constructor(private readonly lanes: Lane[]) {
    lanes.forEach(({ spots, half }, i) => {
      for (let k = PER_SPOT; k < spots.length; k += PER_SPOT) {
        const [ax, ay, bx, by] = [spots[k - PER_SPOT], spots[k - PER_SPOT + 1], spots[k], spots[k + 1]];
        const reach = half + 2;
        for (let cx = Math.floor((Math.min(ax, bx) - reach) / 16); cx <= Math.floor((Math.max(ax, bx) + reach) / 16); cx++)
          for (let cy = Math.floor((Math.min(ay, by) - reach) / 16); cy <= Math.floor((Math.max(ay, by) + reach) / 16); cy++) {
            const list = this.cells.get(cx * 4096 + cy);
            if (list) list.push(i, ax, ay, bx, by);
            else this.cells.set(cx * 4096 + cy, [i, ax, ay, bx, by]);
          }
      }
    });
  }
  /** The street that has a point nearer to its middle than `reach` says, or -1. */
  private at([x, y]: P2, reach: (lane: number) => number): number {
    const list = this.cells.get(Math.floor(x / 16) * 4096 + Math.floor(y / 16)) ?? [];
    for (let i = 0; i < list.length; i += 5) {
      const [ax, ay] = [list[i + 1], list[i + 2]];
      const [dx, dy] = [list[i + 3] - ax, list[i + 4] - ay];
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < reach(list[i])) return list[i];
    }
    return -1;
  }
  /** Metres from the start of a line to where it reaches the pavement, and the street it comes from, or -1 when it does not start on one. */
  leave(line: P2[], bands: { off: number }[]): { cut: number; lane: number } {
    let [s, lane] = [0, -1];
    for (let i = 1; i < line.length; i++) {
      const step = away(line[i], line[i - 1]);
      for (let t = 0; t < step; t += 0.4) {
        const now = this.at(between(line[i - 1], line[i], t / step), (n) => bands[n].off - 0.05);
        if (now < 0) return { cut: s + t, lane };
        lane = now;
      }
      s += step;
    }
    return { cut: s, lane };
  }
  /** Metres along a street to the spot next to a point, and the side that is on. */
  along(lane: number, [x, y]: P2): { s: number; side: 1 | -1 } {
    const { spots } = this.lanes[lane];
    let [best, walked, s, side]: [number, number, number, 1 | -1] = [Infinity, 0, 0, 1];
    for (let k = PER_SPOT; k < spots.length; k += PER_SPOT) {
      const [ax, ay] = [spots[k - PER_SPOT], spots[k - PER_SPOT + 1]];
      const [dx, dy] = [spots[k] - ax, spots[k + 1] - ay];
      const step = Math.hypot(dx, dy) || 1e-6;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (step * step)));
      const far = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      if (far < best) [best, s, side] = [far, walked + step * t, dx * (y - ay) - dy * (x - ax) > 0 ? 1 : -1];
      walked += step;
    }
    return { s, side };
  }
  /** Where a line leads over streets with cars, and not below them: metres from its start to both kerbs, one after the other. */
  over(points: P2[]): { from: number; to: number }[] {
    const found: { from: number; to: number }[] = [];
    let s = 0;
    for (let i = 1; i < points.length; i++) {
      const step = away(points[i], points[i - 1]);
      for (let t = 0; t < step; t += 0.8) {
        if (this.at(between(points[i - 1], points[i], t / step), (n) => (this.lanes[n].cars && !this.lanes[n].bridge ? this.lanes[n].half - 0.2 : 0)) < 0) continue;
        const last = found.at(-1);
        if (last && s + t - last.to < 2.5) last.to = s + t;
        else found.push({ from: s + t, to: s + t });
      }
      s += step;
    }
    return found.filter(({ from, to }) => to - from > 2).map(({ from, to }) => ({ from: Math.max(0, from - 0.6), to: Math.min(s, to + 0.8) }));
  }
}

/** Where the lines along the sides of two streets meet, as for the kerbs in road-plan.ts. */
function meet(a: Arm, sa: number, b: Arm, sb: number): P2 {
  const [p, q] = [a.on(sa), b.on(sb)];
  const half = between(p, q, 0.5);
  const det = a.out[0] * b.out[1] - a.out[1] * b.out[0];
  if (Math.abs(det) < 0.18) return half;
  const t = ((q[0] - p[0]) * b.out[1] - (q[1] - p[1]) * b.out[0]) / det;
  const x: P2 = [p[0] + a.out[0] * t, p[1] + a.out[1] * t];
  return t > 0.5 || away(x, half) > 30 ? half : x;
}

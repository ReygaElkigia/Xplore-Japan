import type { Point } from "./map-data";
import { type Mesh, type P2, type P3, type Paint, Stuff } from "./mesh";
import { hypot, inside, nearestOn } from "./shapes";
import { bench, gardenLamp } from "./street-details";
import { isDeep, LEDGE, SLOPE, type Water } from "./waters";

/**
 * The edge of the water up close: a wall of stone, a walk of slabs on top of it, and a railing.
 * The ground below only goes down in a slope, see relief.ts.
 */

/** One spot on the shore, in metres from the middle of a square. */
interface Stop {
  at: P2;
  /** Towards the land, longer in corners. */
  out: P2;
  /** Metres from the start of the shore. */
  s: number;
  /** How wide the walk can be. */
  room: number;
  top: number;
  water: number;
  /** The ground behind the walk. */
  back: number;
  /** Below a bridge of ours, where only the wall goes on. */
  below: boolean;
}
export interface Quay {
  stops: Stop[];
  /** Whether this square makes the piece after each stop, and nothing crosses the shore there. */
  open: boolean[];
}
interface Way {
  line: P2[];
  width: number;
  /** Whether an end lies at narrower ones, which go on along the shore. */
  met: [boolean, boolean];
  /** Nobody drives there. */
  walked: boolean;
  /** Passes over the shore on a bridge of ours. */
  over: boolean;
}

/** Wide enough to hide the slope below. */
const WALK = LEDGE + SLOPE.least + 0.3;
/** Metres between two stops. */
const STEP = 4;
/** So many stops to both sides have a say in how high the wall is. */
const AROUND = 7;
/** Higher walls are shown by the ground itself. Those of castles are bare: no walk, and nothing to hold on to. */
const HIGHEST = { town: 6.5, castle: 3 };

const paint = (stuff: number, r: number, g: number, b: number): Paint => ({ stuff, color: [r, g, b] });
const mix = ([ax, ay]: P2, [bx, by]: P2, t: number): P2 => [ax + (bx - ax) * t, ay + (by - ay) * t];

/** Where two lines cross. */
function meets(one: P2[], other: P2[]): P2[] {
  const found: P2[] = [];
  for (let i = 1; i < one.length; i++)
    for (let k = 1; k < other.length; k++) {
      const [[ax, ay], [bx, by], [cx, cy], [dx, dy]] = [one[i - 1], one[i], other[k - 1], other[k]];
      const wide = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
      if (!wide) continue;
      const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / wide;
      const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / wide;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) found.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
    }
  return found;
}

/** Finds the shores in a square. `local` turns a spot on the map into metres from its middle. */
export function quaysOf(waters: Water[], local: (p: Point) => P2, ways: Way[], houses: P2[][], isHere: (p: P2) => boolean): Quay[] {
  const found: Quay[] = [];
  /** Where a bridge of ours begins. The street that leads up to it does not cross the shore. */
  const heads = ways.filter(({ over }) => over).flatMap(({ line }) => [line[0], line.at(-1)!]);
  for (const water of waters) {
    if (!isDeep(water)) continue;
    const rings = water.rings.map((ring) => ring.map(local));
    const wet = ([x, y]: P2) => rings.reduce((odd, ring) => (inside(ring, x, y) ? !odd : odd), false);
    for (const shore of water.shore) {
      let line = shore.map(local).filter(([x, y], i, all) => !i || i === all.length - 1 || hypot(x - all[i - 1][0], y - all[i - 1][1]) > 0.8);
      if (!line.some((p) => isHere(p)) && !line.some((p, i) => i && isHere(mix(line[i - 1], p, 0.5)))) continue;
      // The land is on the left.
      const longest = line.slice(1).map((b, i) => hypot(b[0] - line[i][0], b[1] - line[i][1]));
      const k = longest.indexOf(Math.max(...longest));
      if (!(longest[k] > 0.3)) continue;
      const [a, b] = [line[k], line[k + 1]];
      const middle = mix(a, b, 0.5);
      if (wet([middle[0] - ((b[1] - a[1]) / longest[k]) * 0.2, middle[1] + ((b[0] - a[0]) / longest[k]) * 0.2])) line = line.reverse();

      const spots: P2[] = [line[0]];
      for (let i = 1; i < line.length; i++) {
        const parts = Math.max(1, Math.ceil(hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]) / STEP));
        for (let n = 1; n <= parts; n++) spots.push(mix(line[i - 1], line[i], n / parts));
      }
      const closed = hypot(spots[0][0] - spots.at(-1)![0], spots[0][1] - spots.at(-1)![1]) < 0.01;
      const left = (i: number): P2 | undefined => {
        const [p, q] = [spots[i], spots[i + 1]];
        if (!p || !q) return undefined;
        const l = hypot(q[0] - p[0], q[1] - p[1]) || 1;
        return [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
      };
      /** Where a street that has no bridge goes out onto the water, as on a dam. */
      const dams = ways.flatMap((way) => (way.over ? [] : meets(way.line, line).map((at) => ({ way, at })))).filter(({ at: [x, y] }) => !heads.some((p) => hypot(p[0] - x, p[1] - y) < 5));
      let s = 0;
      const crossed: boolean[] = [];
      const stops = spots.map((at, i): Stop => {
        if (i) s += hypot(at[0] - spots[i - 1][0], at[1] - spots[i - 1][1]);
        const before = left(i - 1) ?? (closed ? left(spots.length - 2) : undefined) ?? left(i)!;
        const after = left(i) ?? (closed ? left(0) : undefined) ?? before;
        const sum: P2 = [before[0] + after[0], before[1] + after[1]];
        const half = (sum[0] ** 2 + sum[1] ** 2) / 2 || 1;
        const out: P2 = half > 0.7 ? [sum[0] / half, sum[1] / half] : after;
        let [room, below] = [WALK, false];
        crossed.push(false);
        for (const way of ways) {
          const { far, to } = nearestOn(way.line, ...at);
          const edge = far - way.width / 2;
          if (edge > WALK + 0.2) continue;
          if (way.over || heads.some((p) => hypot(p[0] - to[0], p[1] - to[1]) < 0.3)) {
            if (edge < 0.7) below = true;
          } else if (edge < 0.5 && dams.some((dam) => dam.way === way && hypot(dam.at[0] - at[0], dam.at[1] - at[1]) < way.width * 1.5 + 2)) crossed[i] = true;
          // Cars leave less room. Paths along the shore are part of the walk.
          else if (!way.walked && ![way.line[0], way.line.at(-1)!].some((p, end) => way.met[end] && hypot(p[0] - to[0], p[1] - to[1]) < 0.01)) room = Math.min(room, edge - 0.1);
        }
        for (const house of houses) {
          const [x, y] = house[0];
          if (Math.abs(x - at[0]) > 90 || Math.abs(y - at[1]) > 90) continue;
          room = Math.min(room, nearestOn(house, ...at).far - 0.05);
        }
        return { at, out, s, room: Math.max(0.35, room), top: -Infinity, water: Infinity, back: Infinity, below };
      });
      const open = stops.map((stop, i) => !!stops[i + 1] && !crossed[i] && !crossed[i + 1] && isHere(mix(stop.at, stops[i + 1].at, 0.5)));
      if (open.includes(true)) found.push({ stops, open });
    }
  }
  return found;
}

/** Where the height of the ground has to be known for a stop, and what to do with it. */
export function measures(quay: Quay): { at: P2; draw: (ground: number) => void }[] {
  return quay.stops.flatMap((stop, i) => {
    // Those of the next square as well, so that both make the same of it.
    if (!quay.open.slice(Math.max(0, i - AROUND), i + AROUND).includes(true)) return [];
    const on = (far: number): P2 => [stop.at[0] + stop.out[0] * far, stop.at[1] + stop.out[1] * far];
    return [
      ...[0.5, 1.6, 2.8, WALK + 0.3].map((far) => ({ at: on(far), draw: (z: number) => void (stop.top = Math.max(stop.top, z + 0.04)) })),
      { at: on(stop.room + 0.4), draw: (z: number) => void (stop.back = z) },
      { at: on(-2.5), draw: (z: number) => void (stop.water = Math.min(stop.water, z)) },
    ];
  });
}

const [GRANITE, BLOCKS, ROCKS] = [paint(Stuff.Stone, 172, 168, 158), paint(Stuff.Stone, 146, 142, 132), paint(Stuff.Boulders, 146, 141, 130)];
const [METAL, LOG] = [paint(Stuff.Steel, 84, 80, 74), paint(Stuff.Bark, 106, 86, 68)];

/** Builds everything along a shore. `rustic` is for parks and castles: rough stones, and a fence like one of logs. */
export function buildQuay(m: Mesh, { stops, open }: Quay, rustic: boolean, castle: boolean): void {
  const wall = rustic ? ROCKS : BLOCKS;
  // Its top is level, even where the ground behind is not.
  const near = (i: number, use: (at: Stop, k: number) => number) => stops.map((at, k) => [at, k] as const).slice(Math.max(0, i - 3), i + 4).filter(([{ top }]) => top > -Infinity).map(([at, k]) => use(at, k));
  const highest = stops.map(({ top }, i) => Math.min(top + 0.5, Math.max(...near(i, (at) => at.top))));
  const level = stops.map((_, i) => near(i, (_at, k) => highest[k])).map((all) => all.reduce((sum, z) => sum + z, 0) / all.length);
  stops.forEach((stop, i) => (stop.top = Math.max(stop.top, level[i] || -Infinity)));
  const fits = (i: number) => open[i] && [stops[i], stops[i + 1]].every(({ top, water }) => top - water > 0.35 && top - water < HIGHEST[castle ? "castle" : "town"]);
  const on = ({ at, out }: Stop, far: number, z: number): P3 => [at[0] + out[0] * far, at[1] + out[1] * far, z];
  /** A strip between two lines along the shore, each so far from it and so high. */
  const strip = (into: Mesh, style: Paint, a: Stop, b: Stop, first: (at: Stop) => [far: number, z: number], second: (at: Stop) => [far: number, z: number]) => {
    const spot = (at: Stop, line: typeof first): P2 => {
      const [far, z] = line(at);
      return [at.s, Math.abs(first(at)[1] - second(at)[1]) > 0.02 ? z : far];
    };
    into.quad(style, [on(a, ...first(a)), on(b, ...first(b)), on(b, ...second(b)), on(a, ...second(a))], [spot(a, first), spot(b, first), spot(b, second), spot(a, second)]);
  };
  for (let i = 0; i < stops.length - 1; i++) {
    if (!fits(i)) continue;
    const [a, b] = [stops[i], stops[i + 1]];
    if (a.below || b.below) {
      // The bridge covers the rest.
      m.together(...a.at, () => {
        strip(m, wall, a, b, ({ top, water }) => [-0.14 * (top - water), water - 0.6], ({ top }) => [0, top - 0.75]);
        strip(m, GRANITE, a, b, ({ top }) => [0, top - 0.75], ({ top }) => [WALK, top - 0.75]);
      });
      continue;
    }
    m.together(...a.at, () => {
      strip(m, wall, a, b, ({ top, water }) => [-0.14 * (top - water), water - 0.6], ({ top }) => [0, top - 0.12]);
      // The stones at the edge stick out a little, and stand a step above the walk.
      strip(m, GRANITE, a, b, ({ top }) => [-0.06, top - 0.14], ({ top }) => [-0.06, top + 0.1]);
      strip(m, GRANITE, a, b, ({ top }) => [-0.06, top + 0.1], ({ top }) => [0.34, top + 0.1]);
      if (Math.min(a.room, b.room) > 0.4) {
        strip(m, GRANITE, b, a, ({ top }) => [0.34, top], ({ top }) => [0.34, top + 0.1]);
        strip(m, GRANITE, a, b, ({ top }) => [0.34, top], ({ top, room }) => [room, top]);
      }
      strip(m, GRANITE, b, a, ({ top, room, back }) => [Math.max(0.34, room), Math.min(top, back) - 0.4], ({ top, room }) => [Math.max(0.34, room), room > 0.4 ? top : top + 0.1]);
      // The ends beside a bridge.
      const ends = (n: number) => !fits(n) || stops[n].below || stops[n + 1].below;
      for (const [at, last, flip] of [[a, ends(i - 1), 1], [b, ends(i + 1), -1]] as const) {
        if (!last) continue;
        const [far, z] = [Math.max(0.34, at.room), at.top];
        const face: P3[] = [on(at, far, at.water - 0.6), on(at, -0.14 * (z - at.water), at.water - 0.6), on(at, -0.06, z), on(at, far, z)];
        if (flip < 0) face.reverse();
        m.quad(wall, face as [P3, P3, P3, P3], face.map(([, , h], n) => [n % 3 ? 0 : far, h]) as [P2, P2, P2, P2]);
      }
    });
    // Where the walk is wide enough, a lamp or a bench at its back, which look at the water.
    const what = Math.round(a.s / STEP) % 7;
    if (!castle && (what === 2 || what === 4) && Math.min(a.room, b.room) >= WALK - 0.1)
      m.together(...a.at, () => m.at(...on(a, a.room - 0.42, a.top), Math.atan2(-a.out[0], a.out[1]), () => (what === 2 ? gardenLamp(m) : bench(m, 1.7))));
    m.together(...a.at, () => {
      const height = rustic ? 0.82 : 1.0;
      const post = (at: Stop) => {
        const [x, y, z] = on(at, 0.14, at.top + 0.1);
        if (rustic) m.at(x, y, z, 0, () => m.round(LOG, 0, 0, [[0.075, 0], [0.07, height + 0.1], [0, height + 0.13]], 7));
        else m.at(x, y, z, 0, () => m.round(METAL, 0, 0, [[0.032, 0], [0.032, height]], 6));
      };
      const half: Stop = { ...a, at: mix(a.at, b.at, 0.5), out: mix(a.out, b.out, 0.5), top: (a.top + b.top) / 2 };
      post(a);
      if (b.s - a.s > 2.4) post(half);
      if (!fits(i + 1) || stops[i + 2].below) post(b);
      for (const [z, thick] of rustic ? [[0.42, 0.1], [height, 0.11]] : [[0.18, 0.026], [0.45, 0.026], [0.72, 0.026], [height, 0.06]]) m.bar(rustic ? LOG : METAL, on(a, 0.14, a.top + 0.1 + z), on(b, 0.14, b.top + 0.1 + z), thick);
    });
  }
}

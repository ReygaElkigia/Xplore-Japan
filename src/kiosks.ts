import { LARGE } from "./art";
import { along, freeOf, nearestOther, randomAt } from "./avenue";
import { latOf, lengthOf, lonOf, MAP, mapTile, metresPerDegree, pavementOf, type Point, remember, stoneStreets } from "./map-data";
import { type Mesh, type P2, type P3, type Paint, type Region, Stuff } from "./mesh";
import { hypot, inside, nearestOn } from "./shapes";
import { SIGNS } from "./street-sheet";
import { standingNear } from "./survey";

/** A small building on a pavement: a way down to the subway, a lift, or a shelter where buses stop. */
export interface Kiosk {
  what: "subway" | "lift" | "shelter";
  /** Its middle. */
  lon: number;
  lat: number;
  /** Which way its longer side runs, in radians from east. For stairs, the way one goes down. */
  way: number;
  /** In metres. */
  long: number;
  wide: number;
  /** Panes on low walls, and a roof that slopes down with the stairs. Others have higher walls and are open above them. */
  glass: boolean;
  /** Which of the signs for exits it has. */
  exit: number;
}

/** What is built where the survey knows of none. It takes this much of the pavement, counted from the kerb. */
const USUAL = { long: 6.6, wide: 2.2, kerb: 0.55 };
/** Metres from the platforms on the map to a way down, and from one to the next. */
const REACH = 45;
const APART = 28;
/** The picture of the stairs goes no further down, see `Stuff.Stairs`. */
const LONGEST = 16;
/** Where the survey knows some, there are no others within so many metres. */
const SURVEYED = 130;

/** All of them in a map tile: the real ones, as far as they are known, and ways down by rule on wide pavements near the platforms that the map shows. */
export const kiosksIn = remember(60, async (_, tx, ty): Promise<Kiosk[]> => {
  const { roads, platforms, buildings } = await mapTile(MAP, tx, ty);
  const [lon, lat] = [lonOf(tx + 0.5), latOf(ty + 0.5)];
  const [perLon, perLat] = metresPerDegree(lat);
  const local = ([x, y]: Point): P2 => [(lonOf(x) - lon) * perLon, (latOf(y) - lat) * perLat];
  const real = (await standingNear(lon, lat, 700)).flatMap(({ what, turn, ...one }, i) => (what === "subway" || what === "lift" || what === "shelter" ? [{ ...one, long: Math.min(one.long, LONGEST), what, at: [(one.lon - lon) * perLon, (one.lat - lat) * perLat] as P2, way: turn, glass: one.long > 9, exit: i }] : []));
  const half = local([tx + 1, ty + 0.5])[0];
  const found: (Kiosk & { at: P2 })[] = real.filter(({ at: [x, y] }) => Math.abs(x) <= half && Math.abs(y) <= half);
  if (!platforms.length) return found;

  const lines = platforms.map((line) => line.map(local));
  const streets = roads.filter(({ kind }) => kind === "road").map((road) => ({ road, line: road.points.map(local) }));
  const houses = buildings.map(({ ring }) => ring.map(local));
  /** Whether a house stands within so many metres of a spot, to the side where the houses are, or in front of the stairs. */
  const tight = (at: P2, way: number, side: number): boolean => {
    const [c, s] = [Math.cos(way), Math.sin(way)];
    const [u0, u1, v0, v1] = [-USUAL.long / 2 - 3, USUAL.long / 2 + 1, -USUAL.wide / 2, USUAL.wide / 2 + 1.3];
    const near = houses.filter((ring) => ring.some((p) => away(p, at) < 60));
    const corner = near.some((ring) => ring.some(([x, y]) => {
      const [u, v] = [(x - at[0]) * c + (y - at[1]) * s, ((y - at[1]) * c - (x - at[0]) * s) * side];
      return u > u0 && u < u1 && v > v0 && v < v1;
    }));
    if (corner) return true;
    for (let u = u0; u <= u1; u += 0.9)
      for (const v of [v0, 0, USUAL.wide / 2, v1]) if (near.some((ring) => inside(ring, at[0] + c * u - s * v * side, at[1] + s * u + c * v * side))) return true;
    return false;
  };
  for (const { road, line } of streets) {
    const pavement = pavementOf(road);
    if (pavement < USUAL.kerb + USUAL.wide + 1.6 || road.deck || road.raised || stoneStreets(road.points[0])) continue;
    const length = lengthOf(line);
    const [from, to] = freeOf(road, length);
    if (to - from < USUAL.long + 16) continue;
    for (const end of [0, 1])
      for (const side of [-1, 1]) {
        if (!road.crossing[end]) continue;
        const { at, turn } = along(line, end ? to - 5 - USUAL.long / 2 : from + 5 + USUAL.long / 2, side * (road.width / 2 - pavement + USUAL.kerb + USUAL.wide / 2));
        const r = randomAt(at[0] + tx, at[1] + ty);
        if (r() > 0.75 || lines.every((l) => nearestOn(l, ...at).far > REACH) || nearestOther(streets, road, at) < 3) continue;
        // Most stairs lead towards the crossing, below which the station is.
        const inward = r() < 0.6;
        const way = turn + (!!end === inward ? 0 : Math.PI);
        if (real.some((one) => one.what === "subway" && away(one.at, at) < SURVEYED) || found.some((one) => away(one.at, at) < APART) || tight(at, way, !!end === inward ? side : -side)) continue;
        found.push({ what: "subway", at, lon: lon + at[0] / perLon, lat: lat + at[1] / perLat, way, long: USUAL.long, wide: USUAL.wide, glass: randomAt(lines[0][0][0], lines[0][0][1])() < 0.6, exit: found.length });
      }
  }
  return found.map(({ at: _at, ...one }) => one);
});
const away = (a: P2, b: P2) => hypot(a[0] - b[0], a[1] - b[1]);

/** Those near a square, and whether one of them takes the room at a spot, in metres from the middle of the square. */
export async function kiosksNear(tx: number, ty: number, lon: number, lat: number): Promise<{ kiosks: (Kiosk & { at: P2 })[]; taken(at: P2, room?: number): boolean }> {
  const [perLon, perLat] = metresPerDegree(lat);
  const kiosks = (await kiosksIn(MAP, tx, ty)).map((one) => ({ ...one, at: [(one.lon - lon) * perLon, (one.lat - lat) * perLat] as P2 })).filter(({ at: [x, y] }) => Math.abs(x) < 90 && Math.abs(y) < 90);
  return {
    kiosks,
    taken: ([x, y], room = 0.4) =>
      kiosks.some(({ what, at, way, long, wide }) => {
        const [dx, dy, c, s] = [x - at[0], y - at[1], Math.cos(way), Math.sin(way)];
        // Also a few metres in front of the stairs, or of those who wait, for people who come and go.
        const down = dx * c + dy * s;
        if (what !== "subway") room += what === "lift" ? 0.7 : 1.3;
        return down < long / 2 + room && down > -long / 2 - room - (what === "subway" ? 2.6 : 0) && Math.abs(dy * c - dx * s) < wide / 2 + room;
      }),
  };
}

const paint = (stuff: number, r: number, g: number, b: number): Paint => ({ stuff, color: [r, g, b] });
const GRANITE = paint(Stuff.Stone, 172, 168, 160);
const CAP = paint(Stuff.Concrete, 192, 189, 182);
const FRAME = paint(Stuff.Steel, 84, 90, 96);
const STEEL = paint(Stuff.Steel, 196, 200, 204);
const ROOF = paint(Stuff.Steel, 118, 124, 130);
const UNDER = paint(Stuff.Plain, 214, 216, 214);
const BLUE = paint(Stuff.Lacquer, 20, 66, 156);
const PANE = paint(Stuff.Glass, 150, 176, 186);
const TUBE = paint(Stuff.Glow, 240, 246, 255);
const LIT = paint(Stuff.LitSheet, 255, 255, 255);
const POSTER = paint(Stuff.Art, 255, 255, 255);
const BILLS = Object.values(LARGE);
/** For what is printed on white. Lit from inside, that would only dazzle at night. */
const PAPER = paint(Stuff.Cutout, 240, 240, 236);
/** How steep the stairs are. The shader has the same number, see model-paint.ts. */
const STEEP = 0.56;
const WALL = 0.16;

/** What people cannot walk through: circles along the walls of an entrance, with the first step free to look down. */
export function around({ long, wide }: Pick<Kiosk, "long" | "wide">): [radius: number, x: number, y: number][] {
  const [r, x, y] = [0.32, wide / 2 - 0.32, long / 2 - 0.32];
  const solid: [number, number, number][] = [];
  const steps = Math.ceil((2 * y) / 0.8);
  for (let i = 0; i <= steps; i++) for (const s of [-1, 1]) solid.push([r, s * x, -y + (2 * y * i) / steps]);
  for (let u = -x + 0.6; u < x; u += 0.6) solid.push([r, u, y], [r, u, -y + 0.35]);
  return solid;
}

/** Stairs that lead down between low walls, under a roof with lamps and a sign. One goes in at y < 0. The street rises by `rise` for each metre along them. */
export function entrance(m: Mesh, { long, wide, glass, exit }: Kiosk, rise: number): void {
  const [x, y] = [wide / 2, long / 2];
  const front = -y + 0.1;
  const low = glass ? 0.5 : 0.94;
  // ---- Walls, and the hole between them
  const wall = (x0: number, y0: number, x1: number, y1: number) => {
    m.box(GRANITE, x0, y0, -0.4, x1, y1, low);
    m.box(CAP, x0 - 0.02, y0 - 0.02, low, x1 + 0.02, y1 + 0.02, low + 0.05, true);
  };
  for (const s of [-1, 1]) wall(s > 0 ? x - WALL : -x, front, s > 0 ? x : WALL - x, y);
  wall(WALL - x, y - WALL, x - WALL, y);
  const [w, deep] = [x - WALL, y - WALL - front];
  /** Both lie just above the pavement. */
  const across = (color: Paint, from: number, to: number, extra?: number) => {
    const [a, b] = [from, to].map((v) => 0.072 + rise * v);
    m.quad(color, [[-w, from, a], [w, from, a], [w, to, b], [-w, to, b]], [[-w, 0], [w, 0], [w, to - from], [-w, to - from]], undefined, extra);
  };
  across(paint(Stuff.Stairs, (w / 3) * 255, (deep / 16) * 255, 0), front, y - WALL);
  across(paint(Stuff.Stairs, 226, 178, 34), front - 0.34, front - 0.04, 1);
  // Handrails go down with the stairs, on both sides and in the middle of wide ones.
  for (const u of [-w + 0.1, ...(w > 1.15 ? [0] : []), w - 0.1]) {
    m.bar(STEEL, [u, front + 0.12, 0.06], [u, front + 0.12, 0.9], 0.045);
    m.bar(STEEL, [u, front + 0.1, 0.9], [u, front + 0.1 + 0.84 / STEEP, 0.06], 0.045);
  }

  // ---- Posts and the roof
  const [high, back] = glass ? [2.72, 2.24] : [2.56, 2.56];
  const [begin, end] = [-y - 0.45, y + 0.14];
  const topAt = (v: number) => high + ((back - high) * (v - begin)) / (end - begin);
  const count = Math.max(1, Math.round((long - 0.3) / 2.1));
  const stands = Array.from({ length: count + 1 }, (_, i) => front + 0.05 + ((y - WALL / 2 - front - 0.05) * i) / count);
  for (const s of [-1, 1])
    stands.forEach((v, i) => {
      const u = s * (x - WALL / 2);
      m.box(FRAME, u - 0.045, v - 0.045, i ? low : 0, u + 0.045, v + 0.045, topAt(v));
      if (!i) return;
      const from = stands[i - 1];
      if (glass) {
        m.quad(PANE, [[u, from + 0.045, low + 0.1], [u, v - 0.045, low + 0.1], [u, v - 0.045, topAt(v) - 0.05], [u, from + 0.045, topAt(from) - 0.05]]);
        // White dots so that nobody walks into the glass.
        for (const z of [1.25, 1.42]) for (let k = 0; k < 7; k++) m.box(UNDER, u - 0.012, from + 0.2 + ((v - from - 0.4) * k) / 6 - 0.02, z, u + 0.012, from + 0.2 + ((v - from - 0.4) * k) / 6 + 0.02, z + 0.04, true);
      }
      m.bar(FRAME, [u, from, low + 0.1], [u, v, low + 0.1], glass ? 0.05 : 0.04);
      if (!glass) m.bar(STEEL, [u, from, 1.14], [u, v, 1.14], 0.05);
    });
  if (glass) {
    m.wall(PANE, [WALL - x, y - WALL / 2], [x - WALL, y - WALL / 2], low + 0.1, topAt(y) - 0.05);
    m.bar(FRAME, [-x + 0.08, y - WALL / 2, low + 0.1], [x - 0.08, y - WALL / 2, low + 0.1], 0.05);
  } else m.bar(STEEL, [-x + 0.08, y - WALL / 2, 1.14], [x - 0.08, y - WALL / 2, 1.14], 0.05);
  const slab = (over: number, z0: number, z1: number, sides: Paint, top: Paint, below: Paint) => {
    const at = (u: number, v: number, z: number): P3 => [u * (x + over), v < 0 ? begin : end, topAt(v < 0 ? begin : end) + z];
    m.quad(top, [at(-1, -1, z1), at(1, -1, z1), at(1, 1, z1), at(-1, 1, z1)]);
    m.quad(below, [at(-1, -1, z0), at(1, -1, z0), at(1, 1, z0), at(-1, 1, z0)]);
    for (const [a, b] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) m.quad(sides, [at(a[0], a[1], z0), at(b[0], b[1], z0), at(b[0], b[1], z1), at(a[0], a[1], z1)]);
  };
  slab(0.2, 0, 0.13, FRAME, ROOF, UNDER);
  for (const s of [-1, 1]) m.quad(TUBE, [[s * w * 0.55 - 0.06, begin + 0.5, topAt(begin + 0.5) - 0.012], [s * w * 0.55 + 0.06, begin + 0.5, topAt(begin + 0.5) - 0.012], [s * w * 0.55 + 0.06, y - 0.4, topAt(y - 0.4) - 0.012], [s * w * 0.55 - 0.06, y - 0.4, topAt(y - 0.4) - 0.012]]);

  // ---- Signs: over the way in, on both sides, and the number of the exit on the roof
  const picture = (region: Region, at: P3, along_: P2, long_: number, tall: number, color = LIT, light = 0) => m.wall(color, [at[0] - (along_[0] * long_) / 2, at[1] - (along_[1] * long_) / 2], [at[0] + (along_[0] * long_) / 2, at[1] + (along_[1] * long_) / 2], at[2] - tall / 2, at[2] + tall / 2, region, light);
  const band = high - 0.2;
  m.box(BLUE, -x - 0.12, begin - 0.05, band - 0.21, x + 0.12, begin + 0.07, band + 0.21, true);
  picture(SIGNS.subway, [0, begin - 0.056, band], [1, 0], Math.min(1.6, wide - 0.2), Math.min(1.6, wide - 0.2) / 4.27);
  for (const s of [-1, 1]) {
    const v = begin + 1.05;
    m.box(BLUE, s * (x + 0.1) - 0.04, v - 0.72, topAt(v) - 0.4, s * (x + 0.1) + 0.04, v + 0.72, topAt(v) - 0.03, true);
    picture(SIGNS.subway, [s * (x + 0.146), v, topAt(v) - 0.215], [0, s], 1.4, 0.33);
  }
  m.at(-x + 0.12, begin + 0.3, high + 0.13, 0, () => {
    m.box(FRAME, -0.03, -0.03, 0, 0.03, 0.03, 0.16);
    m.box(FRAME, -0.24, -0.24, 0.14, 0.24, 0.24, 0.66, true);
    for (const [u, v] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) picture(SIGNS.exits[exit % SIGNS.exits.length], [u * 0.246, v * 0.246, 0.4], [-v, u], 0.44, 0.44);
  });
  // ---- At the back, what a visitor would like to know
  const board = glass ? topAt(y) - 0.62 : 1.62;
  if (!glass) for (const s of [-1, 1]) m.box(FRAME, s * (w - 0.1) - 0.04, y - 0.1, low, s * (w - 0.1) + 0.04, y - 0.02, 2.1);
  m.box(FRAME, -w + 0.06, y - 0.03, board - 0.52, w - 0.06, y + 0.05, board + 0.52, true);
  const [each, first] = [Math.min(0.86, w * 0.6), w > 1.1 ? [-w * 0.45, w * 0.42] : [-w * 0.38, w * 0.44]];
  picture(SIGNS.timetable, [-first[0], y + 0.056, board], [-1, 0], each, 0.88, PAPER);
  picture(BILLS[(exit * 5) % BILLS.length].region, [-first[1], y + 0.056, board], [-1, 0], 0.62, 0.877, POSTER, 0.9);
  m.lamp(0, begin - 0.5, [0.84, 0.94, 1], 8, 0.85);
  m.lamp(0, y + 0.9, [0.84, 0.94, 1], 4, 0.4);
}

/** A lift from the pavement to the station, with panes all around. Its door is at y < 0. */
export function lift(m: Mesh, wide: number, deep: number): void {
  const [x, y] = [wide / 2 - 0.08, deep / 2 - 0.08];
  const [door, sill] = [Math.min(1.05, wide - 0.9) / 2, 0.34];
  const [top, dark] = [2.72, paint(Stuff.Steel, 62, 68, 74)];
  m.box(GRANITE, -x - 0.05, -y - 0.05, -0.3, x + 0.05, y + 0.05, 0.03);
  for (const u of [-x, x]) for (const v of [-y, y]) m.box(FRAME, u - 0.06, v - 0.06, 0, u + 0.06, v + 0.06, top);
  // Panes on low walls, with white dots so that nobody walks into them, and the rails of the cage behind.
  const side = (a: P2, b: P2) => {
    const length = hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const on = (t: number, out = 0): P2 => [a[0] + ux * t + uy * out, a[1] + uy * t - ux * out];
    m.wall(CAP, a, b, 0.03, sill);
    m.wall(PANE, a, b, sill, top - 0.1);
    for (const z of [sill, 1.02, top - 0.62]) m.bar(FRAME, [...a, z], [...b, z], 0.045);
    const panes = Math.max(1, Math.round(length / 1.15));
    for (let i = 1; i < panes; i++) m.bar(FRAME, [...on((length * i) / panes), sill], [...on((length * i) / panes), top - 0.1], 0.045);
    for (let i = 0; i < panes; i++)
      for (let k = 0; k < 5; k++) {
        const t = (length * (i + 0.2 + k * 0.15)) / panes;
        for (const z of [1.28, 1.44]) m.wall(UNDER, on(t - 0.02, 0.012), on(t + 0.02, 0.012), z, z + 0.04);
      }
    // The edge of the cage that waits up here, and its handrail.
    for (const z of [0.5, 2.02]) m.wall(dark, on(length * 0.08, 0.006), on(length * 0.92, 0.006), z, z + 0.06);
    m.wall(STEEL, on(length * 0.14, 0.007), on(length * 0.86, 0.007), 0.88, 0.925);
  };
  side([x, -y], [x, y]);
  side([x, y], [-x, y]);
  side([-x, y], [-x, -y]);
  // The front: steel, with a door of two leaves that have a window each.
  for (const s of [-1, 1]) {
    m.box(STEEL, s < 0 ? -x : door + 0.08, -y - 0.03, 0.03, s < 0 ? -door - 0.08 : x, -y + 0.03, top - 0.1);
    m.box(dark, s * (door + 0.04) - 0.04, -y - 0.06, 0.03, s * (door + 0.04) + 0.04, -y + 0.03, 2.2);
    m.box(STEEL, s < 0 ? -door : 0.008, -y - 0.015, 0.04, s < 0 ? -0.008 : door, -y + 0.02, 2.12);
    m.wall(PANE, [s * door * 0.5 - door * 0.26, -y - 0.02], [s * door * 0.5 + door * 0.26, -y - 0.02], 0.62, 1.86);
  }
  m.box(dark, -door - 0.08, -y - 0.06, 2.12, door + 0.08, -y + 0.03, 2.22, true);
  m.box(STEEL, -door - 0.08, -y - 0.03, 2.22, door + 0.08, -y + 0.03, top - 0.1);
  // Buttons, also low enough for a wheelchair.
  const plate = door + 0.08 + (x - door - 0.08) / 2;
  for (const z of [0.92, 1.2]) {
    m.box(dark, plate - 0.06, -y - 0.05, z - 0.1, plate + 0.06, -y - 0.03, z + 0.1, true);
    m.wall(paint(Stuff.Glow, 255, 176, 70), [plate - 0.022, -y - 0.053], [plate + 0.022, -y - 0.053], z - 0.022, z + 0.022);
  }
  // A roof that keeps the rain off those who wait, with the sign on it.
  m.box(FRAME, -x - 0.14, -y - 0.75, top - 0.1, x + 0.14, y + 0.14, top + 0.06, true);
  m.box(ROOF, -x - 0.04, -y + 0.2, top + 0.06, x + 0.04, y + 0.04, top + 0.42);
  m.floor(TUBE, -door, -y - 0.45, door, -y - 0.33, top - 0.108);
  for (const v of [-y - 0.76, y + 0.12]) {
    m.box(BLUE, -0.3, v - 0.04, top - 0.06, 0.3, v + 0.04, top + 0.54, true);
    for (const s of [-1, 1]) m.wall(LIT, [-0.27 * s, v - s * 0.046], [0.27 * s, v - s * 0.046], top - 0.03, top + 0.51, SIGNS.lift);
  }
  // Boards on the back: how to use it, and what is on in town.
  if (x > 0.8) {
    const board = (u: number, half: number, tall: number, region: Region, color: Paint, light = 0) => {
      m.box(FRAME, u - half - 0.04, y + 0.01, 1.42 - tall / 2 - 0.04, u + half + 0.04, y + 0.05, 1.42 + tall / 2 + 0.04, true);
      m.wall(color, [u + half, y + 0.056], [u - half, y + 0.056], 1.42 - tall / 2, 1.42 + tall / 2, region, light);
    };
    board(-x * 0.5, 0.32, 0.64, SIGNS.timetable, PAPER);
    board(x * 0.5, 0.33, 0.933, BILLS[Math.floor((wide + deep) * 10) % BILLS.length].region, POSTER, 0.9);
  }
  m.quad(paint(Stuff.Stairs, 226, 178, 34), [[-door, -y - 0.72, 0.072], [door, -y - 0.72, 0.072], [door, -y - 0.42, 0.072], [-door, -y - 0.42, 0.072]], [[-door, 0], [door, 0], [door, 0.3], [-door, 0.3]], undefined, 1);
  m.lamp(0, -y - 0.6, [0.84, 0.94, 1], 5.5, 0.7);
}

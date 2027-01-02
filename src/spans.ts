import { type Deck, heightOn, longOf } from "./decks";
import { type Mesh, type P2, type P3, type Paint, Stuff } from "./mesh";
import { spotsAlong } from "./carpet";
import { hypot } from "./shapes";

/**
 * What the bridges of decks.ts look like: a deck on girders and piers, with a railing and pillars at its ends.
 * Some hang from an arch over the road, stand on arches of steel, or go through a truss like those of old railways.
 */
export type Look = "wood" | "red" | "stone" | "steel" | "arch" | "vault" | "truss";

/** What a bridge has to know about the square that it is built in. In metres from its middle. */
export interface Site {
  /** The middle line of the bridge. */
  line: P2[];
  /** Height that the model counts from. */
  base: number;
  /** Height of the water or the ground below, so many metres from the start of the bridge. */
  under(s: number): number;
  /** Whether a spot is in this square, which then builds what is there. */
  isHere(p: P2): boolean;
  /** Whether a street comes in there, so that the railing has a gap. */
  isOpen(p: P2): boolean;
}

/** A spot along the middle of a bridge, with the way to its left. */
interface Station {
  at: P2;
  left: P2;
  s: number;
  z: number;
}

const paint = (stuff: number, r: number, g: number, b: number): Paint => ({ stuff, color: [r, g, b] });
const ASPHALT = paint(Stuff.Concrete, 74, 76, 80);
const WALK = paint(Stuff.Stone, 168, 162, 150);
const BRONZE = paint(Stuff.Steel, 116, 92, 58);
const LAMP = paint(Stuff.Glow, 255, 236, 204);
const RAIL = paint(Stuff.Steel, 112, 98, 86);
interface Style {
  /** The side of the deck, what carries it, and what stands in the water. */
  side: Paint;
  girder: Paint;
  pier: Paint;
  rail: Paint;
  /** The floor of a bridge for people. */
  floor: Paint;
  /** Metres from one pier to the next. */
  span: number;
}
const STYLES: Record<Look, Style> = {
  wood: { side: paint(Stuff.Bark, 112, 88, 66), girder: paint(Stuff.Bark, 92, 72, 54), pier: paint(Stuff.Bark, 96, 78, 60), rail: paint(Stuff.Bark, 124, 96, 70), floor: paint(Stuff.Boards, 150, 122, 92), span: 6.5 },
  red: { side: paint(Stuff.Lacquer, 176, 44, 26), girder: paint(Stuff.Lacquer, 150, 36, 22), pier: paint(Stuff.Concrete, 156, 150, 138), rail: paint(Stuff.Lacquer, 196, 48, 28), floor: paint(Stuff.Boards, 158, 124, 92), span: 8 },
  stone: { side: paint(Stuff.Concrete, 186, 180, 166), girder: paint(Stuff.Concrete, 172, 166, 152), pier: paint(Stuff.Stone, 160, 154, 142), rail: paint(Stuff.Concrete, 192, 186, 172), floor: WALK, span: 17 },
  steel: { side: paint(Stuff.Concrete, 180, 180, 176), girder: paint(Stuff.Steel, 118, 142, 152), pier: paint(Stuff.Concrete, 168, 166, 160), rail: paint(Stuff.Steel, 176, 182, 186), floor: WALK, span: 27 },
  arch: { side: paint(Stuff.Steel, 112, 146, 170), girder: paint(Stuff.Steel, 98, 132, 158), pier: paint(Stuff.Stone, 164, 158, 146), rail: paint(Stuff.Steel, 146, 172, 188), floor: WALK, span: 75 },
  vault: { side: paint(Stuff.Steel, 172, 56, 42), girder: paint(Stuff.Steel, 158, 48, 36), pier: paint(Stuff.Stone, 164, 158, 146), rail: paint(Stuff.Steel, 188, 72, 54), floor: WALK, span: 49 },
  truss: { side: paint(Stuff.Steel, 198, 200, 192), girder: paint(Stuff.Steel, 176, 178, 170), pier: paint(Stuff.Stone, 158, 138, 116), rail: paint(Stuff.Steel, 184, 186, 178), floor: paint(Stuff.Boards, 142, 118, 92), span: 31 },
};
/** Metres from the kerb to an arch over the road, and from the street to the upper edge of a truss. */
const ARCH = 1;
const TRUSS = 5.6;
/** From the middle to the rails of the trains that once went there. */
const GAUGE = 1.067 / 2;
/** Thickness of the deck itself, and how far it lies below the street that is drawn on top of it. */
const SLAB = 0.5;
const BELOW = 0.05;

/** Builds the part of a bridge that is in a square. */
export function buildSpan(m: Mesh, deck: Deck, look: Look, { line, base, under, isHere, isOpen }: Site): void {
  const long = longOf(deck);
  if (long < 1) return;
  const style = STYLES[look];
  const timber = look === "wood" || look === "red";
  /** From the middle to the outside, and to the railing. */
  const out = deck.width / 2 + 0.5;
  const edge = out - 0.2;
  const z = (s: number) => heightOn(deck, s) - base;
  const stations = spotsAlong(line, 0, long, 3).map((spot): Station => ({ ...spot, z: z(spot.s) }));
  const on = ({ at, left, z: own }: Station, side: number, up: number): P3 => [at[0] + left[0] * side, at[1] + left[1] * side, own + up];
  const pieces = stations.slice(1).flatMap((b, i) => (isHere([(stations[i].at[0] + b.at[0]) / 2, (stations[i].at[1] + b.at[1]) / 2]) ? [[stations[i], b] as const] : []));
  if (!pieces.length) return;

  // Piers stand where the water is well below.
  const low = stations.filter(({ s, z: own }) => own - under(s) > 1.6);
  const [first, last] = low.length ? [low[0].s, low.at(-1)!.s] : [0, 0];
  const count = Math.max(1, Math.round((last - first) / style.span));
  const each = (last - first) / count;
  /** The arch over the road spans the middle half. */
  const [from, to] = [first + (last - first) * 0.25, last - (last - first) * 0.25];
  const piers = look === "arch" ? [from, to] : Array.from({ length: count - 1 }, (_, k) => first + each * (k + 1));
  const rise = Math.min(13, (to - from) * 0.18);
  const arch = (s: number) => rise * (1 - ((s - (from + to) / 2) / ((to - from) / 2)) ** 2);
  /** How deep the girders are below the deck: on arches, the more the closer it is to a pier. */
  const depth = (s: number): number => {
    const clear = Math.max(0.3, z(s) - under(s) - SLAB - 0.7);
    if (timber) return Math.min(0.42, clear);
    if (look === "truss") return Math.min(0.5, clear);
    if (look === "steel" || look === "arch") return Math.min(clear, Math.min(1.5, Math.max(0.55, each / 24)));
    const t = each ? (((s - first) % each) + each) % each / each : 0.5;
    return s < first || s > last ? clear : Math.min(clear, 0.3 + (2 * t - 1) ** 2 * (look === "vault" ? 4.4 : Math.min(2.6, each * 0.15)));
  };
  /** A strip along the bridge, between two lines at a side and a height. */
  const strip = (style_: Paint, a: Station, b: Station, side0: number, up0: (s: number) => number, side1: number, up1: (s: number) => number, across = false) => {
    const spot = (at: Station, side: number, up: number): P2 => (Math.abs(side0 - side1) > 0.02 ? (across ? [side, at.s] : [at.s, side]) : [at.s, up + 3]);
    m.quad(style_, [on(a, side0, up0(a.s)), on(b, side0, up0(b.s)), on(b, side1, up1(b.s)), on(a, side1, up1(a.s))], [spot(a, side0, up0(a.s)), spot(b, side0, up0(b.s)), spot(b, side1, up1(b.s)), spot(a, side1, up1(a.s))]);
  };
  const flat = (up: number) => () => up;

  for (const [a, b] of pieces)
    m.together(...a.at, () => {
      // What one walks and drives on, which shows from far away or where no street is drawn on it.
      if (deck.walked) {
        strip(style.floor, b, a, -out, flat(-0.01), out, flat(-0.01), true);
        if (look === "truss") for (const s of [-GAUGE, GAUGE]) strip(RAIL, b, a, s - 0.035, flat(0.004), s + 0.035, flat(0.004));
      } else {
        strip(ASPHALT, b, a, -deck.half, flat(-BELOW), deck.half, flat(-BELOW));
        for (const s of [-1, 1]) strip(WALK, s > 0 ? b : a, s > 0 ? a : b, s * deck.half, flat(-BELOW), s * out, flat(-BELOW));
      }
      strip(style.girder, a, b, -out, flat(-SLAB), out, flat(-SLAB));
      for (const s of [-1, 1]) strip(style.side, s > 0 ? b : a, s > 0 ? a : b, s * out, flat(-SLAB), s * out, flat(timber ? 0.02 : 0.1));

      if (look === "stone") {
        // One vault over the whole width.
        const down = (s: number) => -SLAB - depth(s);
        for (const s of [-1, 1]) strip(style.girder, s > 0 ? b : a, s > 0 ? a : b, s * (out - 0.12), down, s * (out - 0.12), flat(-SLAB));
        strip(style.girder, a, b, -(out - 0.12), down, out - 0.12, down);
        return;
      }
      const down = (s: number) => -SLAB - depth(s);
      /** A beam along the bridge, so thick and from one height to another. */
      const rib = (side: number, thick: number, low: (s: number) => number, high: (s: number) => number) => {
        strip(style.girder, a, b, side - thick / 2, low, side - thick / 2, high);
        strip(style.girder, b, a, side + thick / 2, low, side + thick / 2, high);
        strip(style.girder, a, b, side - thick / 2, low, side + thick / 2, low);
        strip(style.girder, b, a, side - thick / 2, high, side + thick / 2, high);
      };
      if (look === "vault") {
        const ribs = Math.max(2, Math.round((out * 2) / 3.2));
        for (let k = 0; k < ribs; k++) {
          const side = -(out - 0.4) + ((out - 0.4) * 2 * k) / (ribs - 1);
          rib(side, 0.4, down, (s) => Math.min(down(s) + 0.8, -SLAB));
          rib(side, 0.3, flat(-SLAB - 0.35), flat(-SLAB));
          if (depth(a.s) > 1.3) m.bar(style.girder, on(a, side, down(a.s) + 0.7), on(a, side, -SLAB), 0.2);
        }
        return;
      }
      if (look === "arch" && b.s > from - 2 && a.s < to + 2) {
        const side = deck.half + ARCH;
        const [low, high] = [(s: number) => arch(s) - 0.6, (s: number) => arch(s) + 0.6];
        for (const s of [-side, side]) {
          rib(s, 0.6, low, high);
          if (low(a.s) > 0.8) m.bar(style.rail, on(a, s, 0), on(a, s, low(a.s)), 0.14);
        }
        // High enough above the traffic, both are held together.
        if (low(a.s) > 5.4) m.bar(style.girder, on(a, -side, arch(a.s)), on(a, side, arch(a.s)), 0.42);
        if (Math.min(low(a.s), low(b.s)) > 5.4) for (const s of [-side, side]) m.bar(style.girder, on(a, s, arch(a.s)), on(b, 0, arch(b.s)), 0.2);
      }
      const beams = timber ? Math.max(2, Math.round((out * 2) / 1.7)) : Math.max(2, Math.round((out * 2) / Math.max(3, deck.width / 7)));
      const thick = timber ? 0.26 : 0.16;
      for (let k = 0; k < beams; k++) {
        const side = -(out - 0.45) + ((out - 0.45) * 2 * k) / (beams - 1);
        strip(style.girder, a, b, side - thick / 2, down, side - thick / 2, flat(-SLAB));
        strip(style.girder, b, a, side + thick / 2, down, side + thick / 2, flat(-SLAB));
        // The lower edge of a steel girder is wide.
        const foot = timber ? thick / 2 : 0.26;
        strip(style.girder, a, b, side - foot, down, side + foot, down);
      }
    });

  const spotAt = (s: number): Station => ({ ...spotsAlong(line, s, s + 0.01, 1)[0], z: z(s) });
  for (const s of piers) {
    const spot = spotAt(s);
    if (isHere(spot.at)) pier(m, look, style, spot, out, -SLAB - depth(s), under(s) - z(s) - 0.8);
  }
  if (look === "truss")
    for (let k = 0; k < count; k++) {
      // Between two piers, with frames at both ends to go through.
      const parts = Math.max(4, Math.round(each / 5));
      const nodes = Array.from({ length: parts + 1 }, (_, i) => spotAt(first + each * (k + i / parts)));
      nodes.slice(1).forEach((b, i) => {
        const a = nodes[i];
        const middle: P2 = [(a.at[0] + b.at[0]) / 2, (a.at[1] + b.at[1]) / 2];
        if (!isHere(middle)) return;
        const [starts, ends] = [!i, i === parts - 1];
        m.together(...middle, () => {
          for (const side of [-out, out]) {
            m.bar(style.side, on(a, side, 0), on(b, side, 0), 0.34);
            m.bar(style.side, on(a, side, starts ? 0 : TRUSS), on(b, side, ends ? 0 : TRUSS), 0.34);
            if (!starts) m.bar(style.side, on(a, side, 0), on(a, side, TRUSS), 0.2);
            // They lean towards the middle.
            if (!starts && !ends) m.bar(style.girder, on(a, side, i < parts / 2 ? TRUSS : 0), on(b, side, i < parts / 2 ? 0 : TRUSS), 0.13);
          }
          if (starts) return;
          m.bar(style.side, on(a, -out, TRUSS), on(a, out, TRUSS), 0.24);
          if (i === 1 || ends) m.bar(style.side, on(a, -out, TRUSS - 0.9), on(a, out, TRUSS - 0.9), 0.18);
          if (!ends) for (const s of [-out, out]) m.bar(style.girder, on(a, s, TRUSS), on(b, -s, TRUSS), 0.08);
        });
      });
    }
  railing(m, look, timber, style, stations, pieces, edge, on, isOpen);

  // Pillars where the bridge begins, with its name on them.
  for (const end of [0, 1] as const) {
    if (!deck.landed[end]) continue;
    const at = stations.at(-end)!;
    const way = Math.atan2(-at.left[0], at.left[1]) + (end ? Math.PI : 0);
    for (const s of [-1, 1]) {
      const p = on(at, s * edge, 0);
      if (!isHere([p[0], p[1]]) || isOpen([p[0], p[1]])) continue;
      m.at(p[0], p[1], p[2], way, () => pillar(m, look, style));
    }
  }
}

/** What stands in the water: a wall with round ends, or posts under a beam. Heights count from the street. */
function pier(m: Mesh, look: Look, style: Style, { at, left, z }: Station, out: number, top: number, bottom: number): void {
  const wide = out - (look === "stone" ? 0.1 : 0.7);
  m.together(...at, () =>
    m.at(at[0], at[1], z, Math.atan2(-left[0], left[1]), () => {
      if (look === "wood" || look === "red") {
        const posts = Math.max(2, Math.round((wide * 2) / 1.9) + 1);
        for (let k = 0; k < posts; k++) m.post(style.pier, 0, -wide + (wide * 2 * k) / (posts - 1), bottom, top - 0.2, 0.17, 8);
        m.box(style.girder, -0.2, -out - 0.12, top - 0.32, 0.2, out + 0.12, top, true);
        if (top - bottom > 2.6) m.box(style.girder, -0.09, -wide - 0.3, top - 1.5, 0.09, wide + 0.3, top - 1.28, true);
        return;
      }
      const half = look === "stone" ? 0.8 : 0.65;
      const wall = (from: number, to: number, more: number) => {
        const [w, h] = [wide + more, half + more];
        const ring: P2[] = [[-h, -w], [-h * 0.72, -w - h * 0.62], [0, -w - h * 0.9], [h * 0.72, -w - h * 0.62], [h, -w], [h, w], [h * 0.72, w + h * 0.62], [0, w + h * 0.9], [-h * 0.72, w + h * 0.62], [-h, w]];
        ring.forEach((p, i) => m.wall(style.pier, p, ring[(i + 1) % ring.length], from, to));
        m.floor(style.pier, -h, -w, h, w, to);
        for (const s of [-1, 1]) m.quad(style.pier, [[-h * 0.72, s * (w + h * 0.62), to], [0, s * (w + h * 0.9), to], [h * 0.72, s * (w + h * 0.62), to], [0, s * w, to]]);
      };
      wall(bottom, top - (look === "stone" ? 0 : 0.7), 0);
      if (look !== "stone") wall(top - 0.7, top - 0.02, 0.22);
    }),
  );
}

function railing(m: Mesh, look: Look, timber: boolean, style: Style, stations: Station[], pieces: (readonly [Station, Station])[], edge: number, on: (at: Station, side: number, up: number) => P3, isOpen: (p: P2) => boolean): void {
  const flat = (p: P3): P2 => [p[0], p[1]];
  for (const [a, b] of pieces)
    for (const s of [-1, 1]) {
      const [p, q] = [on(a, s * edge, 0), on(b, s * edge, 0)];
      const middle: P2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      if (isOpen(middle)) continue;
      const up = ([x, y, z]: P3, h: number): P3 => [x, y, z + h];
      const between = (t: number): P3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      const turn = Math.atan2(q[1] - p[1], q[0] - p[0]);
      const post = (t: number, draw: () => void) => {
        const [x, y, z] = between(t);
        m.at(x, y, z, turn, draw);
      };
      const long = hypot(q[0] - p[0], q[1] - p[1]);
      const ends = b === stations.at(-1) || isOpen(flat(on(stations[stations.indexOf(b) + 1] ?? b, s * edge, 0))) ? [0, 1] : [0];
      m.together(...middle, () => {
        if (look === "stone") {
          // A balustrade: a beam below, a beam on top, and small columns.
          m.beam(style.rail, [up(p, -0.02), up(q, -0.02)], 0.34, 0.24);
          m.beam(style.rail, [up(p, 0.84), up(q, 0.84)], 0.3, 0.15);
          for (const t of ends) post(t, () => m.box(style.rail, -0.17, -0.19, 0, 0.17, 0.19, 1.12));
          const n = Math.max(1, Math.round(long / 0.5));
          for (let k = 1; k < n; k++) post(k / n, () => m.round(style.rail, 0, 0, [[0.055, 0.22], [0.095, 0.42], [0.055, 0.66], [0.075, 0.86]], 6));
        } else if (!timber) {
          m.beam(style.side, [up(p, -0.02), up(q, -0.02)], 0.34, 0.3);
          for (const h of [0.45, 0.62, 0.79, 0.96]) m.bar(style.rail, up(p, h), up(q, h), 0.034);
          m.beam(style.rail, [up(p, 1.12), up(q, 1.12)], 0.11, 0.05);
          const n = Math.max(1, Math.round(long / 1.5));
          for (const t of [...Array.from({ length: n }, (_, k) => k / n), ...ends.slice(1)]) post(t, () => m.box(style.rail, -0.03, -0.055, 0.26, 0.03, 0.055, 1.13));
        } else {
          for (const [h, thick] of [[0.2, 0.11], [0.56, 0.09], [0.94, 0.14]]) m.bar(style.rail, up(p, h), up(q, h), thick);
          const n = Math.max(1, Math.round(long / 1.5));
          for (const t of [...Array.from({ length: n }, (_, k) => k / n), ...ends.slice(1)]) post(t, () => m.box(style.rail, -0.07, -0.07, -0.05, 0.07, 0.07, 0.96));
        }
      });
    }
}

/** At the end of a bridge, with x along the way onto it. */
function pillar(m: Mesh, look: Look, style: Style): void {
  if (look === "wood" || look === "red") {
    m.round(style.rail, 0, 0, [[0.16, -0.3], [0.155, 1.22]], 10);
    // The cap has the shape of an onion.
    m.round(look === "red" ? paint(Stuff.Gold, 176, 142, 72) : paint(Stuff.Steel, 62, 72, 66), 0, 0, [[0.175, 1.2], [0.18, 1.33], [0.1, 1.38], [0.115, 1.42], [0.165, 1.52], [0.14, 1.63], [0.05, 1.72], [0, 1.8]], 10);
    return;
  }
  const stone = paint(Stuff.Concrete, 176, 170, 158);
  m.box(stone, -0.36, -0.36, -0.4, 0.36, 0.36, 0.2);
  m.box(stone, -0.3, -0.3, 0.2, 0.3, 0.3, 1.36);
  m.box(stone, -0.36, -0.36, 1.36, 0.36, 0.36, 1.48, true);
  // Plates with the name, on the side of the street and for who arrives.
  m.quad(BRONZE, [[-0.305, 0.17, 0.62], [-0.305, -0.17, 0.62], [-0.305, -0.17, 1.2], [-0.305, 0.17, 1.2]]);
  m.round(BRONZE, 0, 0, [[0.16, 1.48], [0.06, 1.56], [0.06, 1.66], [0.12, 1.7]], 8);
  m.round(LAMP, 0, 0, [[0.11, 1.7], [0.2, 1.8], [0.21, 1.92], [0.15, 2.05], [0, 2.1]], 10);
  m.lamp(0, 0, [1, 0.82, 0.58], 8, 0.5);
}

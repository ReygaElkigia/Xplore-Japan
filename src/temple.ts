import { Mesh, type P2, type P3, type Paint, type Region, Stuff } from "./mesh";
import { hypot } from "./shapes";
import { PICTURE, SIGNS } from "./temple-paint";

/**
 * Models of Senso-ji and its street of shops. The public data has only plain blocks
 * for them. Sizes follow the real buildings: the gates are 11.7 and 22.7 metres high,
 * the hall 29.4 and the pagoda 53. The front is at y < 0.
 */

export const paint = (stuff: number, r: number, g: number, b: number): Paint => ({ stuff, color: [r, g, b] });
const RED = paint(Stuff.Timber, 200, 62, 38);
const DARK_RED = paint(Stuff.Timber, 132, 40, 28);
const WHITE = paint(Stuff.Plain, 238, 231, 217);
const YELLOW = paint(Stuff.Plain, 226, 178, 62);
const BLACK = paint(Stuff.Plain, 34, 31, 30);
const DARK = paint(Stuff.Timber, 52, 34, 28);
const LAMP = paint(Stuff.Plain, 255, 226, 172);
const RIDGE = paint(Stuff.Plain, 84, 89, 98);
const STRAW = paint(Stuff.Plain, 206, 172, 104);
const TILES = paint(Stuff.Tiles, 116, 122, 133);
const RAFTERS = paint(Stuff.Rafters, 200, 62, 38);
const LATTICE = paint(Stuff.Lattice, 62, 128, 98);
const RED_BARS = paint(Stuff.Lattice, 200, 62, 38);
const PANELS = paint(Stuff.Panels, 190, 56, 34);
const STONE = paint(Stuff.Stone, 198, 193, 182);
const GOLD = paint(Stuff.Gold, 232, 184, 74);
const BRONZE = paint(Stuff.Gold, 122, 104, 66);
const GOODS = paint(Stuff.Goods, 255, 255, 255);
const SHUTTER = paint(Stuff.Shutter, 206, 204, 196);
const SHEET = paint(Stuff.Sheet, 255, 255, 255);
const PAPER = paint(Stuff.Paper, 255, 255, 255);

export const spread = (from: number, to: number, parts: number) => Array.from({ length: parts + 1 }, (_, i) => from + ((to - from) * i) / parts);
export const SIDES = [-1, 1] as const;

// ---- Parts ----------------------------------------------------------------

export interface Roof {
  /** Size at the eaves. */
  w: number;
  d: number;
  /** Height of the top of the eaves, and of the ridge above it. */
  z: number;
  rise: number;
  /** How far the roofs at the two ends reach in: 0 for a plain gable, d / 2 for no gable. */
  hip: number;
  /** How much the corners turn up. */
  lift: number;
  /** Size of the walls below. */
  walls: P2;
  /** Size of the ridges and ornaments. */
  scale: number;
  tiles?: Paint;
  trim?: Trim;
}
/** Colours of everything on a roof that is not a tile. */
export interface Trim {
  edge: Paint;
  under: Paint;
  timber: Paint;
  board: Paint;
  gable: Paint;
  ridge: Paint;
  ornament: Paint;
}
const TEMPLE_TRIM: Trim = { edge: RED, under: RAFTERS, timber: RED, board: DARK_RED, gable: WHITE, ridge: RIDGE, ornament: GOLD };

/** A Japanese temple roof: hollow slopes, turned-up corners, and a gable in the upper part. */
export function roof(m: Mesh, { w, d, z, rise, hip, lift, walls, scale, tiles = TILES, trim = TEMPLE_TRIM }: Roof): void {
  const [hw, hd] = [w / 2, d / 2];
  const gabled = hip < hd - 0.01;
  const up = (t: number) => {
    const s = Math.min(1, t / hd);
    return rise * (0.58 * s + 0.42 * s * s);
  };
  const corner = (x: number, y: number) => lift * Math.min(1, Math.abs(x / hw)) ** 6 * Math.min(1, Math.abs(y / hd)) ** 6;
  const on = (x: number, y: number, t: number, below = 0): P3 => [x, y, z + up(t) + corner(x, y) - below];
  const end = hip === 0 ? hw : hw - hip + 0.7 * scale;
  const columns = spread(-1, 1, Math.max(8, Math.round(w / 1.8)));
  const slope = (t: number) => t + up(t) * 0.45;

  const strips: { from: number; to: number; reach: (t: number) => number }[] = [];
  if (hip > 0) for (const [i, t] of spread(0, hip, 6).entries()) if (i) strips.push({ from: t - hip / 6, to: t, reach: (a) => hw - a });
  if (gabled) for (const [i, t] of spread(hip, hd, 6).entries()) if (i) strips.push({ from: t - (hd - hip) / 6, to: t, reach: () => end });
  for (const side of SIDES)
    for (const { from, to, reach } of strips)
      for (let i = 1; i < columns.length; i++) {
        const [a, b] = [columns[i - 1], columns[i]];
        const x: P2[] = [[a * reach(from), from], [b * reach(from), from], [b * reach(to), to], [a * reach(to), to]];
        const spots = x.map(([u, t]) => [u, slope(t)]) as [P2, P2, P2, P2];
        m.quad(tiles, x.map(([u, t]) => on(u, side * (hd - t), t)) as [P3, P3, P3, P3], spots);
        // A plain gable is open below, so one sees the rafters.
        if (hip === 0) m.quad(trim.under, x.map(([u, t]) => on(u, side * (hd - t), t, 0.3)) as [P3, P3, P3, P3], x.map(([u, t]) => [u, t]) as [P2, P2, P2, P2]);
      }
  const rows = spread(-1, 1, Math.max(8, Math.round(d / 1.8)));
  if (hip > 0)
    for (const side of SIDES)
      for (let r = 1; r <= 6; r++)
        for (let i = 1; i < rows.length; i++) {
          const [from, to] = [((r - 1) * hip) / 6, (r * hip) / 6];
          const y: P2[] = [[rows[i - 1] * (hd - from), from], [rows[i] * (hd - from), from], [rows[i] * (hd - to), to], [rows[i - 1] * (hd - to), to]];
          m.quad(tiles, y.map(([v, t]) => on(side * (hw - t), v, t)) as [P3, P3, P3, P3], y.map(([v, t]) => [v, slope(t)]) as [P2, P2, P2, P2]);
        }

  // Along the edge: tile ends, a board, and the rafters below.
  const thick = 0.34 * Math.sqrt(scale) + 0.06;
  const rim = (points: P2[], inner: (p: P2) => P2) => {
    let walked = 0;
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      const l = hypot(b[0] - a[0], b[1] - a[1]);
      const at = (p: P2, below: number): P3 => on(p[0], p[1], 0, below);
      m.quad({ ...tiles, stuff: Stuff.TileEnds }, [at(a, 0.24), at(b, 0.24), at(b, -0.02), at(a, -0.02)], [[walked, 0], [walked + l, 0], [walked + l, 0.26], [walked, 0.26]]);
      m.quad(trim.edge, [at(a, thick), at(b, thick), at(b, 0.24), at(a, 0.24)]);
      if (hip > 0) {
        const [c, e] = [inner(a), inner(b)];
        const deep = hypot(a[0] - c[0], a[1] - c[1]);
        const under = (p: P2): P3 => [p[0], p[1], z - thick + 0.05 * deep];
        m.quad(trim.under, [at(a, thick), at(b, thick), under(e), under(c)], [[walked, 0], [walked + l, 0], [walked + l, deep], [walked, deep]]);
      }
      walked += l;
    }
  };
  for (const side of SIDES) {
    rim(columns.map((u) => [u * hw, side * hd]), ([x]) => [(x * walls[0]) / w, (side * walls[1]) / 2]);
    if (hip > 0) rim(rows.map((v) => [side * hw, v * hd]), ([, y]) => [(side * walls[0]) / 2, (y * walls[1]) / d]);
  }

  if (gabled) {
    for (const side of SIDES) {
      // The gable: white, with red timber and gold.
      const x = side * (hip === 0 ? walls[0] / 2 : hw - hip - 0.25);
      const half = hip === 0 ? walls[1] / 2 : hd - hip;
      const low = z + (hip === 0 ? -thick : up(hip) - 0.3);
      const top = (y: number) => z + up(hd - Math.abs(y)) - 0.25;
      const ys = spread(-half, half, 10);
      for (let i = 1; i < ys.length; i++) {
        const [a, b] = [ys[i - 1], ys[i]];
        m.quad(trim.gable, [[x, a, low], [x, b, low], [x, b, top(b)], [x, a, top(a)]]);
      }
      const out = x + side * 0.12;
      for (const y of spread(-half * 0.6, half * 0.6, 4)) m.box(trim.timber, out - 0.12, y - 0.13 * scale, low, out + 0.12, y + 0.13 * scale, top(y));
      const beamAt = low + (top(half * 0.55) - low) * 0.55;
      m.box(trim.timber, out - 0.14, -half * 0.62, beamAt, out + 0.14, half * 0.62, beamAt + 0.3 * scale);
      // Boards that follow the edge of the roof, and the ornament below the top.
      const edge = side * (end - 0.08);
      for (const way of SIDES)
        m.beam(trim.board, spread(hip, hd, 8).map((t): P3 => [edge, way * (hd - t), z + up(t) - 0.55 * scale]), 0.14, 0.5 * scale);
      m.box(trim.ornament, edge - 0.1, -0.35 * scale, z + rise - 1.5 * scale, edge + 0.1, 0.35 * scale, z + rise - 0.45 * scale, true);
      m.box(trim.ridge, side * end - 0.22, -0.45 * scale, z + rise - 0.3, side * end + 0.22, 0.45 * scale, z + rise + 1.15 * scale);
      m.box(trim.ornament, side * (end + 0.12) - 0.13, -0.2 * scale, z + rise + 0.35 * scale, side * (end + 0.12) + 0.13, 0.2 * scale, z + rise + 0.75 * scale, true);
      for (const way of SIDES)
        m.beam(trim.ridge, spread(hd, hip, 8).map((t): P3 => [side * (end - 0.45 * scale), way * (hd - t), z + up(t) - 0.05]), 0.36 * scale, 0.42 * scale);
    }
    m.beam(trim.ridge, [[-end, 0, z + rise - 0.15], [end, 0, z + rise - 0.15]], 0.5 * scale, 0.95 * scale);
    m.beam(tiles, [[-end, 0, z + rise + 0.8 * scale], [end, 0, z + rise + 0.8 * scale]], 0.62 * scale, 0.12 * scale);
  }
  if (hip > 0)
    for (const a of SIDES)
      for (const b of SIDES) {
        m.beam(trim.ridge, spread(hip, 0, 8).map((t): P3 => on(a * (hw - t), b * (hd - t), t, 0.05)), 0.36 * scale, 0.36 * scale);
        const [x, y, h] = on(a * (hw - 0.15), b * (hd - 0.15), 0);
        m.box(trim.ridge, x - 0.2 * scale, y - 0.2 * scale, h, x + 0.2 * scale, y + 0.2 * scale, h + 0.7 * scale);
      }
}

/** `z` is the bottom. The picture shows in front and at the back. */
export function lantern(m: Mesh, x: number, y: number, z: number, height: number, radius: number, region: Region): void {
  const big = radius > 0.5;
  const cap = height * 0.09;
  const paper = spread(0, 1, big ? 10 : 5).map((t): P2 => [radius * (0.8 + 0.2 * Math.sqrt(Math.sin(Math.PI * Math.min(0.999, Math.max(0.001, t))))), z + cap + t * (height - 2 * cap)]);
  m.round(PAPER, x, y, paper, big ? 28 : 10, region, (big ? 14 : 5) / (height - 2 * cap));
  for (const from of [z, z + height - cap]) {
    m.round(BLACK, x, y, [[0, from], [radius * 0.84, from], [radius * 0.84, from + cap], [0, from + cap]], big ? 24 : 10);
    if (big) m.round(GOLD, x, y, [[radius * 0.86, from + cap * 0.3], [radius * 0.86, from + cap * 0.7]], 24);
  }
  m.post(BLACK, x, y, z + height, z + height * 1.1, radius * 0.12, 6);
}

type Bay = "white" | "window" | "door" | "open" | "niche";

interface Walls {
  /** Where the pillars stand, from left to right and from front to back. */
  xs: number[];
  ys: number[];
  z: number;
  height: number;
  /** Radius of the pillars. */
  r: number;
  front: Bay[];
  back: Bay[];
  side: Bay[];
}

/** Red pillars with beams, and white walls, green windows or doors between them. */
function walls(m: Mesh, { xs, ys, z, height, r, front, back, side }: Walls): void {
  const [x0, x1, y0, y1] = [xs[0], xs[xs.length - 1], ys[0], ys[ys.length - 1]];
  const bay = (kind: Bay, x: number, y: number, turn: number, w: number) =>
    m.at(x, y, z, turn, () => {
      const [a, b] = [-w / 2, w / 2];
      if (kind === "open") return;
      m.box(RED, a, -r * 0.8, 0, b, r * 0.8, 0.3);
      const top = height * 0.74;
      m.wall(WHITE, [a, 0], [b, 0], kind === "white" ? 0 : top, height);
      if (kind === "door") {
        m.wall(PANELS, [a, -0.05], [b, -0.05], 0, top, [0, 0, 1.05 * Math.max(2, Math.round(w / 1.1)), 1.15 * Math.max(2, Math.round(top / 1.3))]);
        for (const x of [-0.25, 0.25]) m.box(GOLD, x - 0.07, -0.12, top * 0.42, x + 0.07, -0.04, top * 0.5);
      } else if (kind === "window") {
        m.wall(WHITE, [a, 0], [b, 0], 0, top);
        m.wall(LATTICE, [a + r + 0.35, -0.08], [b - r - 0.35, -0.08], top * 0.36, top * 0.9);
        for (const h of [top * 0.33, top * 0.9]) m.box(RED, a, -0.16, h, b, 0.1, h + 0.16);
        for (const x of [a + r + 0.25, b - r - 0.4]) m.box(RED, x, -0.16, top * 0.33, x + 0.15, 0.1, top * 0.92);
      } else if (kind === "niche") {
        m.wall(PANELS, [a, -0.05], [b, -0.05], 0, 1.15);
        m.wall(RED_BARS, [a, -0.05], [b, -0.05], 1.15, 2.1);
      }
      m.box(RED, a, -r * 0.7, top, b, r * 0.7, top + 0.32, true);
    });
  for (let i = 1; i < xs.length; i++) {
    const [x, w] = [(xs[i] + xs[i - 1]) / 2, xs[i] - xs[i - 1]];
    bay(front[i - 1], x, y0, 0, w);
    bay(back[i - 1], x, y1, Math.PI, w);
  }
  for (let i = 1; i < ys.length; i++) {
    const [y, w] = [(ys[i] + ys[i - 1]) / 2, ys[i] - ys[i - 1]];
    bay(side[i - 1], x0, y, -Math.PI / 2, w);
    bay(side[i - 1], x1, y, Math.PI / 2, w);
  }
  const stand = (x: number, y: number) => {
    m.post(RED, x, y, z, z + height, r, 12);
    m.post(STONE, x, y, z, z + 0.22, r * 1.35, 12);
    m.post(GOLD, x, y, z + 0.22, z + 0.34, r * 1.06, 12);
  };
  for (const x of xs) for (const y of [y0, y1]) stand(x, y);
  for (const y of ys.slice(1, -1)) for (const x of [x0, x1]) stand(x, y);
  const top = z + height - 0.42;
  for (const y of [y0, y1]) m.box(RED, x0 - r * 1.8, y - r * 0.75, top, x1 + r * 1.8, y + r * 0.75, top + 0.42, true);
  for (const x of [x0, x1]) m.box(RED, x - r * 0.75, y0 - r * 1.8, top, x + r * 0.75, y1 + r * 1.8, top + 0.42, true);
}

/** Stacked arms that carry the eaves, all around walls of `w` by `d`. They are 1.25 times `s` high. */
function brackets(m: Mesh, w: number, d: number, z: number, s: number, apart: number): void {
  for (const [turn, along, away] of [[0, w, d], [Math.PI, w, d], [-Math.PI / 2, d, w], [Math.PI / 2, d, w]] as const)
    m.at(0, 0, z, turn, () => {
      const y = -away / 2;
      m.wall(WHITE, [-along / 2, y], [along / 2, y], 0, 1.4 * s);
      for (const x of spread(-along / 2, along / 2, Math.max(2, Math.round(along / apart)))) {
        m.box(RED, x - 0.25 * s, y - 0.25 * s, 0, x + 0.25 * s, y + 0.2, 0.26 * s, true);
        for (let k = 0; k < 3; k++) {
          const [out, h] = [y - (0.42 + 0.4 * k) * s, (0.26 + 0.33 * k) * s];
          m.box(RED, x - 0.1 * s, out, h, x + 0.1 * s, y, h + 0.2 * s, true);
          m.box(YELLOW, x - 0.1 * s, out - 0.03, h, x + 0.1 * s, out, h + 0.2 * s, true);
          m.box(RED, x - 0.58 * s, out + 0.06 * s, h + 0.17 * s, x + 0.58 * s, out + 0.24 * s, h + 0.33 * s, true);
          for (const e of SIDES) m.box(YELLOW, x + e * 0.58 * s - 0.02, out + 0.06 * s, h + 0.17 * s, x + e * 0.58 * s + 0.02, out + 0.24 * s, h + 0.33 * s);
        }
      }
    });
}

/** A red railing with gold knobs along a line of points. */
function railing(m: Mesh, points: P2[], z: number, height = 1): void {
  for (let i = 1; i < points.length; i++) {
    const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
    for (const [h, t] of [[0.12, 0.1], [0.52, 0.08], [0.9, 0.12]]) m.beam(RED, [[ax, ay, z + h * height], [bx, by, z + h * height]], t, t);
    const parts = Math.max(1, Math.round(hypot(bx - ax, by - ay) / 2.2));
    for (const s of spread(0, 1, parts)) {
      const [x, y] = [ax + (bx - ax) * s, ay + (by - ay) * s];
      m.box(RED, x - 0.08, y - 0.08, z, x + 0.08, y + 0.08, z + height * 1.05);
      if (s === 0 || s === 1) m.round(GOLD, x, y, [[0.07, z + height * 1.05], [0.12, z + height * 1.16], [0.09, z + height * 1.27], [0, z + height * 1.36]], 8);
    }
  }
}

const ring = (w: number, d: number, y = 0): P2[] => [[-w / 2, y - d / 2], [w / 2, y - d / 2], [w / 2, y + d / 2], [-w / 2, y + d / 2], [-w / 2, y - d / 2]];

/** One of the guardians that stand in the gates. */
function guardian(m: Mesh, x: number, y: number, z: number, height: number, skin: Paint, cloth: Paint): void {
  const h = height;
  m.box(STONE, x - h * 0.24, y - h * 0.18, z, x + h * 0.24, y + h * 0.18, z + h * 0.1);
  for (const s of SIDES) m.round(skin, x + s * h * 0.09, y, [[h * 0.06, z + h * 0.1], [h * 0.05, z + h * 0.25], [h * 0.08, z + h * 0.42]], 8);
  m.round(cloth, x, y, [[h * 0.2, z + h * 0.24], [h * 0.17, z + h * 0.42], [h * 0.12, z + h * 0.52]], 12);
  m.round(skin, x, y, [[h * 0.12, z + h * 0.5], [h * 0.18, z + h * 0.66], [h * 0.16, z + h * 0.76], [h * 0.06, z + h * 0.8]], 12);
  m.round(skin, x, y - h * 0.02, [[0, z + h * 0.78], [h * 0.075, z + h * 0.82], [h * 0.085, z + h * 0.88], [h * 0.05, z + h * 0.95], [0, z + h * 0.97]], 12);
  m.beam(skin, [[x - h * 0.16, y, z + h * 0.68], [x - h * 0.27, y - h * 0.05, z + h * 0.6], [x - h * 0.24, y - h * 0.14, z + h * 0.46]], h * 0.08, h * 0.08);
  m.beam(skin, [[x + h * 0.16, y, z + h * 0.68], [x + h * 0.28, y - h * 0.04, z + h * 0.78], [x + h * 0.24, y - h * 0.1, z + h * 0.94]], h * 0.08, h * 0.08);
  // A band of cloth that floats behind the shoulders.
  m.beam(GOLD, spread(-0.2, 1.2, 12).map((t): P3 => [x + Math.cos(Math.PI * t) * h * 0.3, y + h * 0.1, z + h * (0.68 + Math.sin(Math.PI * t) * 0.36)]), 0.05 * h, 0.03 * h);
}

function sandal(m: Mesh, x: number, y: number, z: number, height: number): void {
  const oval = (paint: Paint, grow: number, out: number) => {
    const at = spread(-1, 1, 12).map((t) => [Math.sqrt(Math.max(0, 1 - Math.abs(t) ** 3)) * height * 0.17 * grow, z + height / 2 + (t * height * grow) / 2]);
    for (let i = 1; i < at.length; i++) {
      const [[a, h], [b, k]] = [at[i - 1], at[i]];
      m.quad(paint, [[x - a, out, h], [x + a, out, h], [x + b, out, k], [x - b, out, k]]);
    }
  };
  oval(paint(Stuff.Plain, 164, 128, 70), 1, y);
  oval(STRAW, 0.9, y + 0.06);
  for (const s of SIDES) m.beam(DARK_RED, [[x, y + 0.12, z + height * 0.82], [x + s * height * 0.12, y + 0.14, z + height * 0.45]], 0.1, 0.12);
}

const sign = (m: Mesh, y: number, z: number, w: number, h: number, region: Region) => {
  m.box(BLACK, -w / 2 - 0.08, y, z - 0.08, w / 2 + 0.08, y + 0.2, z + h + 0.08, true);
  m.wall(SHEET, [-w / 2, y - 0.02], [w / 2, y - 0.02], z, z + h, region);
};

// ---- Buildings ------------------------------------------------------------

export function kaminarimon(): Mesh {
  const m = new Mesh();
  const [xs, ys] = [[-5.7, -2.2, 2.2, 5.7], [-3.4, 0, 3.4]];
  m.box(STONE, -6.6, -4.3, -1, 6.6, 4.3, 0.15);
  walls(m, { xs, ys, z: 0.15, height: 5.9, r: 0.36, front: ["niche", "open", "niche"], back: ["niche", "open", "niche"], side: ["white", "white"] });
  for (const s of SIDES) {
    m.wall(PANELS, [s * 2.2, -3.4], [s * 2.2, 3.4], 0.15, 4.5);
    m.wall(WHITE, [s * 2.2, -3.4], [s * 2.2, 3.4], 4.5, 6.05);
    m.wall(DARK, [s * 2.2, 0], [s * 5.7, 0], 0.15, 6.05);
    lantern(m, s * 3.95, -4.15, 3.5, 1.05, 0.36, PICTURE.white);
    lantern(m, s * 3.95, 4.15, 3.5, 1.05, 0.36, PICTURE.white);
  }
  // The gods of wind and thunder.
  guardian(m, 3.95, -1.6, 0.6, 3.5, paint(Stuff.Plain, 74, 132, 104), YELLOW);
  guardian(m, -3.95, -1.6, 0.6, 3.5, paint(Stuff.Plain, 178, 74, 52), WHITE);
  guardian(m, 3.95, 1.6, 0.6, 3.2, WHITE, GOLD);
  guardian(m, -3.95, 1.6, 0.6, 3.2, YELLOW, LATTICE);
  m.floor(PANELS, -5.7, -3.4, 5.7, 3.4, 6.04);
  lantern(m, 0, -1.4, 1.95, 3.85, 1.6, PICTURE.kaminarimon);
  brackets(m, 11.8, 7.2, 6.05, 0.85, 1.75);
  sign(m, -4.75, 6.1, 1.7, 0.95, PICTURE.kinryuzan);
  roof(m, { w: 17.3, d: 12.4, z: 7.5, rise: 3.6, hip: 0, lift: 0, walls: [12, 7.4], scale: 0.85 });
  return m;
}

export function hozomon(): Mesh {
  const m = new Mesh();
  const xs = [-10.5, -6.5, -2.4, 2.4, 6.5, 10.5];
  const ys = [-4, 0, 4];
  m.box(STONE, -11.8, -5.3, -1, 11.8, 5.3, 0.2);
  walls(m, { xs, ys, z: 0.2, height: 6.5, r: 0.48, front: ["niche", "open", "open", "open", "niche"], back: ["white", "open", "open", "open", "white"], side: ["white", "white"] });
  for (const s of SIDES) {
    m.wall(PANELS, [s * 6.5, -4], [s * 6.5, 4], 0.2, 5);
    m.wall(WHITE, [s * 6.5, -4], [s * 6.5, 4], 5, 6.7);
    m.wall(DARK, [s * 6.5, 0], [s * 10.5, 0], 0.2, 6.7);
    for (const y of ys) m.post(RED, s * 2.4, y, 0.2, 6.7, 0.48, 12);
    m.post(RED, s * 6.5, 0, 0.2, 6.7, 0.48, 12);
    guardian(m, s * 8.5, -1.9, 0.9, 4.2, paint(Stuff.Plain, 186, 72, 48), s > 0 ? YELLOW : LATTICE);
    // Straw sandals, 4.5 metres long, that scare off demons.
    sandal(m, s * 8.5, 4.6, 1.2, 4.5);
    m.round(BRONZE, s * 4.45, -2.2, [[0, 2.9], [0.5, 2.9], [0.72, 3.2], [0.72, 5], [0.95, 5.3], [0.3, 5.7], [0.1, 6.1]], 12);
    m.round(GOLD, s * 4.45, -2.2, [[0.74, 3.5], [0.74, 4.7]], 12);
  }
  m.floor(PANELS, -10.5, -4, 10.5, 4, 6.68);
  lantern(m, 0, -2, 2.4, 3.75, 1.36, PICTURE.hozomon);
  brackets(m, 21.6, 8.6, 6.7, 0.95, 1.75);
  roof(m, { w: 29.6, d: 17.4, z: 8.3, rise: 4.6, hip: 8.7, lift: 0.8, walls: [21.6, 8.6], scale: 0.9 });
  // Upper floor behind a balcony.
  m.box(RED, -11.2, -5, 10, 11.2, 5, 10.35, true);
  railing(m, ring(22, 9.6), 10.35);
  const upper = xs.map((x) => x * 0.94);
  walls(m, { xs: upper, ys: [-3.6, 0, 3.6], z: 10.35, height: 3.3, r: 0.34, front: ["window", "door", "door", "door", "window"], back: ["window", "door", "door", "door", "window"], side: ["window", "window"] });
  brackets(m, 20.2, 7.6, 13.65, 0.95, 1.7);
  sign(m, -5.5, 13.5, 2.9, 1.45, PICTURE.sensoji);
  roof(m, { w: 31.8, d: 19.4, z: 15.3, rise: 6.3, hip: 4.6, lift: 1.1, walls: [20.2, 7.6], scale: 1.1 });
  return m;
}

/** The gate in the east, built in 1618: four pillars carry it, with four more in front and four behind. */
export function nitenmon(): Mesh {
  const m = new Mesh();
  const [xs, ys] = [[-4.05, -1.6, 1.6, 4.05], [-2.5, 0, 2.5]];
  m.box(STONE, -5.3, -3.7, -1, 5.3, 3.7, 0.15);
  walls(m, { xs, ys, z: 0.15, height: 4.5, r: 0.25, front: ["niche", "open", "niche"], back: ["niche", "open", "niche"], side: ["open", "open"] });
  for (const s of SIDES) {
    m.wall(PANELS, [s * 4.05, -2.5], [s * 4.05, 2.5], 0.15, 4.65, [0, 0, 4.2, 3.45]);
    m.wall(PANELS, [s * 1.6, -2.5], [s * 1.6, 2.5], 0.15, 3.5, [0, 0, 4.2, 2.3]);
    m.wall(WHITE, [s * 1.6, -2.5], [s * 1.6, 2.5], 3.5, 4.65);
    m.wall(DARK, [s * 1.6, 0], [s * 4.05, 0], 0.15, 4.65);
    m.post(RED, s * 1.6, 0, 0.15, 4.65, 0.28, 12);
    m.box(RED, s * 1.6 - 0.1, -2.5, 3.4, s * 1.6 + 0.1, 2.5, 3.65);
    for (const z of [0.15, 1.7, 3.4]) m.box(RED, s * 4.05 - 0.1, -2.5, z, s * 4.05 + 0.1, 2.5, z + 0.24);
    // The doors, folded back beside the way.
    m.box(DARK_RED, s * 1.44 - 0.05, 0.3, 0.3, s * 1.44 + 0.05, 1.85, 3.35);
    for (const z of [0.7, 1.8, 2.9]) m.box(GOLD, s * 1.44 - 0.07, 0.3, z, s * 1.44 + 0.07, 0.9, z + 0.09);
  }
  // Two of the four kings who guard the directions of the sky.
  guardian(m, 2.82, -1.25, 0.45, 2.7, paint(Stuff.Plain, 82, 128, 122), GOLD);
  guardian(m, -2.82, -1.25, 0.45, 2.7, paint(Stuff.Plain, 172, 78, 56), LATTICE);
  m.floor(PANELS, -4.05, -2.5, 4.05, 2.5, 4.64);
  brackets(m, 8.3, 5.2, 4.65, 0.85, 1.6);
  sign(m, -3.78, 4.5, 1, 1.45, PICTURE.nitenmon);
  roof(m, { w: 12.7, d: 10.5, z: 6.1, rise: 3.3, hip: 0, lift: 0, walls: [8.5, 5.4], scale: 0.75 });
  return m;
}

export function hall(): Mesh {
  const m = new Mesh();
  const middle = 2.6;
  const xs = spread(-17.5, 17.5, 7);
  const ys = spread(middle - 16.5, middle + 16.5, 6);
  const [floor, edge] = [2.6, middle - 20];
  m.box(STONE, -21, edge, -1, 21, middle + 20, floor);
  walls(m, { xs, ys, z: floor, height: 7.5, r: 0.5, front: ["window", "door", "open", "open", "open", "door", "window"], back: ["window", "window", "door", "door", "door", "window", "window"], side: ["door", "window", "window", "window", "window", "window"] });
  // The room behind the open doors, with a golden altar in lamplight.
  const front = ys[0];
  m.wall(DARK_RED, [-7.5, front + 6], [7.5, front + 6], floor, floor + 7.5);
  for (const s of SIDES) m.wall(DARK_RED, [s * 7.5, front], [s * 7.5, front + 6], floor, floor + 7.5);
  m.floor(paint(Stuff.Panels, 208, 150, 74), -7.5, front, 7.5, front + 6, floor + 7.3);
  m.box(DARK, -5, front + 4.4, floor, 5, front + 6, floor + 1.4);
  m.box(GOLD, -3.6, front + 5, floor + 1.4, 3.6, front + 6, floor + 2.2);
  m.box(GOLD, -1.7, front + 5.3, floor + 2.2, 1.7, front + 6, floor + 5.6);
  m.box(DARK, -1.1, front + 5.25, floor + 2.5, 1.1, front + 5.4, floor + 5);
  for (const x of [-4.4, -2.6, 2.6, 4.4]) m.round(LAMP, x, front + 4.8, [[0.05, floor + 2.6], [0.3, floor + 2.8], [0.3, floor + 3.5], [0.05, floor + 3.7]], 10);
  for (const x of [-2.5, 2.5]) m.post(RED, x, front + 6, floor, floor + 7.5, 0.5, 12);

  // Steps, and the railing that leaves them open.
  const steps = 13;
  for (let i = 0; i < steps; i++) m.box(STONE, -11.5, edge - 0.42 * (steps - i), -1, 11.5, edge, (floor * (i + 1)) / (steps + 1));
  const foot = edge - 0.42 * steps;
  railing(m, [[-11.7, edge + 0.3], [-20.7, edge + 0.3], [-20.7, middle + 19.7], [20.7, middle + 19.7], [20.7, edge + 0.3], [11.7, edge + 0.3]], floor);
  for (const x of [-11.6, -3.8, 3.8, 11.6]) {
    for (const h of [0.5, 0.92]) m.beam(RED, [[x, foot, h], [x, edge, floor + h]], 0.11, 0.11);
    for (const s of spread(0, 1, 4)) m.box(RED, x - 0.08, foot + (edge - foot) * s - 0.08, floor * s - 0.2, x + 0.08, foot + (edge - foot) * s + 0.08, floor * s + 1.02);
    m.round(GOLD, x, foot, [[0.08, 1.02], [0.13, 1.12], [0.09, 1.24], [0, 1.34]], 8);
  }

  m.at(0, middle, 0, 0, () => {
    brackets(m, 35.8, 33.8, floor + 7.5, 1.2, 2.5);
    roof(m, { w: 48.4, d: 44, z: 12.1, rise: 16, hip: 9.5, lift: 1.5, walls: [35.8, 33.8], scale: 1.7 });
  });

  // The roof over the steps grows out of the main one.
  const [back, tip, half] = [middle - 22 + 3.4, foot - 2.2, 12.6];
  const line = spread(0, 1, 7).map((t): P2 => [tip + (back - tip) * t, 9.9 + 4.1 * (0.62 * t + 0.38 * t * t)]);
  for (let i = 1; i < line.length; i++) {
    const [[y0, z0], [y1, z1]] = [line[i - 1], line[i]];
    for (const x of spread(-half, half, 10).slice(1).map((x) => [x - (2 * half) / 10, x])) {
      const spots = (z: number): [P2, P2, P2, P2] => [[x[0], y0 - tip - z], [x[1], y0 - tip - z], [x[1], y1 - tip - z], [x[0], y1 - tip - z]];
      m.quad(TILES, [[x[0], y0, z0], [x[1], y0, z0], [x[1], y1, z1], [x[0], y1, z1]], spots(0));
      m.quad(RAFTERS, [[x[0], y0, z0 - 0.5], [x[1], y0, z0 - 0.5], [x[1], y1, z1 - 0.5], [x[0], y1, z1 - 0.5]], spots(0));
    }
    for (const s of SIDES) m.quad(RED, [[s * half, y0, z0 - 0.5], [s * half, y1, z1 - 0.5], [s * half, y1, z1], [s * half, y0, z0]]);
  }
  m.wall({ ...TILES, stuff: Stuff.TileEnds }, [-half, tip], [half, tip], 9.66, 9.92);
  m.wall(RED, [-half, tip], [half, tip], 9.4, 9.66);
  for (const s of SIDES) m.beam(RIDGE, line.map(([y, z]): P3 => [s * (half - 0.4), y, z]), 0.55, 0.5);
  const porch = foot - 0.5;
  for (const x of [-11, -3.8, 3.8, 11]) {
    m.box(RED, x - 0.42, porch - 0.42, 0, x + 0.42, porch + 0.42, 8.2);
    m.box(STONE, x - 0.65, porch - 0.65, -1, x + 0.65, porch + 0.65, 0.3);
    for (const z of [0.35, 7.3]) m.box(GOLD, x - 0.45, porch - 0.45, z, x + 0.45, porch + 0.45, z + 0.2);
    m.beam(RED, [[x, porch, 7.5], [x, front, 9.4]], 0.4, 0.55);
    m.at(x, porch, 8.6, 0, () => {
      for (let k = 0; k < 2; k++) {
        m.box(RED, -0.7 - 0.45 * k, -0.2, 0.32 * k, 0.7 + 0.45 * k, 0.2, 0.32 * k + 0.24, true);
        for (const s of SIDES) m.box(YELLOW, s * (0.7 + 0.45 * k) - 0.03, -0.2, 0.32 * k, s * (0.7 + 0.45 * k) + 0.03, 0.2, 0.32 * k + 0.24);
      }
    });
  }
  m.box(RED, -12.2, porch - 0.28, 7.6, 12.2, porch + 0.28, 8.3, true);
  m.box(GOLD, -12.3, porch - 0.3, 7.75, -12.1, porch + 0.3, 8.15, true);
  m.box(GOLD, 12.1, porch - 0.3, 7.75, 12.3, porch + 0.3, 8.15, true);
  lantern(m, 0, edge - 2.4, 4.3, 4.5, 1.75, PICTURE.hall);
  for (const s of SIDES) lantern(m, s * 7.4, edge - 2.4, 5.7, 2.1, 0.75, PICTURE.white);
  m.at(0, front - 0.6, 0, 0, () => sign(m, 0, floor + 5.7, 4.6, 1.7, PICTURE.semui));
  return m;
}

export function pagoda(): Mesh {
  const m = new Mesh();
  // Stands on the roof of a hall for memorial tablets.
  m.box(STONE, -6.6, -6.6, -1, 6.6, 6.6, 5);
  let z = 5;
  for (let i = 0; i < 5; i++) {
    const side = 8.6 - 0.7 * i;
    const eaves = 17.8 - 1.2 * i;
    const last = i === 4;
    m.box(RED, -side / 2 - 0.9, -side / 2 - 0.9, z - 0.25, side / 2 + 0.9, side / 2 + 0.9, z, true);
    railing(m, ring(side + 1.6, side + 1.6), z, 0.75);
    const at = spread(-side / 2, side / 2, 3);
    const face: Bay[] = ["window", "door", "window"];
    walls(m, { xs: at, ys: at, z, height: 2.7, r: 0.24, front: face, back: face, side: face });
    brackets(m, side + 0.4, side + 0.4, z + 2.7, 0.82, 1.5);
    roof(m, { w: eaves, d: eaves, z: z + 4.15, rise: last ? 4.4 : 3.2, hip: eaves / 2, lift: 0.75, walls: [side + 0.4, side + 0.4], scale: 0.7 });
    z += last ? 8.3 : 5.55;
  }
  // The spire with its nine rings.
  m.box(GOLD, -0.7, -0.7, z - 0.5, 0.7, 0.7, z + 0.4);
  m.round(GOLD, 0, 0, [[0.75, z + 0.4], [0.6, z + 0.9], [0.2, z + 1.2]], 14);
  m.post(GOLD, 0, 0, z, z + 14, 0.13, 8);
  for (let i = 0; i < 9; i++) {
    const [r, h] = [1 - 0.05 * i, z + 2.2 + i * 0.95];
    m.round(GOLD, 0, 0, [[r * 0.72, h], [r, h + 0.06], [r, h + 0.2], [r * 0.72, h + 0.26]], 16);
    m.box(GOLD, -r, -0.05, h + 0.08, r, 0.05, h + 0.18, true);
    m.box(GOLD, -0.05, -r, h + 0.08, 0.05, r, h + 0.18, true);
  }
  for (const turn of [0, Math.PI / 2]) m.at(0, 0, z + 11.3, turn, () => m.quad(GOLD, [[-0.65, 0, 0.2], [0, 0, 0], [0.65, 0, 0.2], [0, 0, 1.7]]));
  m.round(GOLD, 0, 0, [[0, z + 13.4], [0.24, z + 13.7], [0.2, z + 14], [0, z + 14.4]], 10);
  return m;
}

/** The great incense burner between the gate and the hall. */
export function burner(): Mesh {
  const m = new Mesh();
  m.box(STONE, -2.2, -2.2, -1, 2.2, 2.2, 0.16);
  for (const x of SIDES) for (const y of SIDES) m.box(RED, x * 1.6 - 0.11, y * 1.6 - 0.11, 0.16, x * 1.6 + 0.11, y * 1.6 + 0.11, 2.7);
  for (const s of SIDES) {
    m.box(RED, -1.8, s * 1.6 - 0.1, 2.45, 1.8, s * 1.6 + 0.1, 2.7, true);
    m.box(RED, s * 1.6 - 0.1, -1.8, 2.45, s * 1.6 + 0.1, 1.8, 2.7, true);
  }
  roof(m, { w: 4.8, d: 4.8, z: 3, rise: 1.5, hip: 1.3, lift: 0.3, walls: [3.4, 3.4], scale: 0.4 });
  m.round(BRONZE, 0, 0, [[0.5, 0.16], [0.42, 0.5], [0.85, 0.75], [1.05, 1.05], [0.98, 1.3], [1.1, 1.4], [1.1, 1.48], [0.9, 1.48], [0.85, 1.3], [0, 1.3]], 20);
  return m;
}

/**
 * One row of Nakamise shops, `length` metres long and `width` wide at the roof. The
 * front faces y < 0. `seed` decides who sells what.
 */
export function shops(length: number, width: number, seed: number): Mesh {
  const m = new Mesh();
  const tiles = paint(Stuff.Tiles, 150, 92, 78);
  const [front, back] = [-width / 2 + 0.75, width / 2 - 0.45];
  const inner = front + Math.min(1.7, width * 0.3);
  const half = length / 2 - 0.45;
  const count = Math.round((2 * half) / 3.1);
  const posts = spread(-half, half, count);
  m.box(STONE, -half - 0.15, front - 0.12, -1, half + 0.15, back + 0.12, 0.1);
  // Behind the shops: white walls with red timber and shutters.
  m.wall(WHITE, [-half, back], [half, back], 0.1, 4.3);
  for (const s of SIDES) {
    m.wall(WHITE, [s * half, front], [s * half, back], 0.1, 4.3);
    for (const y of [front, back]) m.box(RED, s * half - 0.14, y - 0.14, 0.1, s * half + 0.14, y + 0.14, 4.3);
    for (const h of [2.75, 4.05]) m.box(RED, s * half - 0.1, front, h, s * half + 0.1, back, h + 0.24, true);
  }
  m.wall(DARK, [-half, inner], [half, inner], 0.1, 3);
  m.floor(LAMP, -half, front, half, inner, 2.86);
  for (let i = 0; i < count; i++) {
    const [a, b] = [posts[i], posts[i + 1]];
    const x = (a + b) / 2;
    const w = b - a;
    const kind = seed * 5 + i * 7;
    m.box(RED, a - 0.11, front - 0.11, 0.1, a + 0.11, front + 0.11, 4.3);
    m.box(RED, a - 0.1, back - 0.08, 0.1, a + 0.1, back + 0.1, 4.3);
    m.wall(DARK_RED, [a, front], [a, inner], 0.1, 0.95);
    m.wall(GOODS, [a, front], [a, inner], 0.95, 2.9, [i, 0, i + inner - front, 1.95]);
    m.wall(SHUTTER, [a + 0.3, back + 0.04], [b - 0.3, back + 0.04], 0.1, 2.4);
    if (kind % 11 === 4) {
      m.wall(SHUTTER, [a + 0.1, front + 0.05], [b - 0.1, front + 0.05], 0.1, 2.3);
    } else {
      // Goods on steps, with more on the shelves behind.
      m.wall(GOODS, [a + 0.1, inner - 0.05], [b - 0.1, inner - 0.05], 0.95, 2.75, [i, 0, i + w - 0.2, 1.8]);
      for (const [out, h] of [[-0.32, 0.72], [0.18, 1], [0.66, 1.28]]) {
        const cloth = kind % 3 ? DARK_RED : DARK;
        m.wall(cloth, [a + 0.2, front + out], [b - 0.2, front + out], 0.1, h);
        m.floor(cloth, a + 0.2, front + out, b - 0.2, front + out + 0.5, h);
        m.wall(GOODS, [a + 0.24, front + out + 0.1], [b - 0.24, front + out + 0.1], h, h + 0.19, [i * 3 + h * 5, 0, i * 3 + h * 5 + w - 0.5, 0.19]);
        m.floor(GOODS, a + 0.24, front + out + 0.1, b - 0.24, front + out + 0.48, h + 0.19);
        for (const e of [a + 0.2, b - 0.2]) m.wall(cloth, [e, front + out], [e, front + out + 0.5], 0.1, h);
      }
      m.lamp(x, front - 1.4, [1, 0.76, 0.48], 6, 0.42);
    }
    m.box(RED, a, front - 0.09, 2.3, b, front + 0.09, 2.42, true);
    m.at(x, front - 0.14, 0, 0, () => sign(m, 0, 2.46, w - 0.3, 0.52, SIGNS[kind % SIGNS.length]));
    // Above: white panels and a lattice between red timber.
    m.wall(WHITE, [a, front], [b, front], 3, 4.3);
    m.wall(LATTICE, [a + 0.5, front - 0.04], [b - 0.5, front - 0.04], 3.62, 4.02);
    const bright = i % 2 ? PICTURE.small : PICTURE.white;
    // Turned towards the people who walk along the street.
    m.at(a, front - 0.62, 2.42, Math.PI / 2, () => lantern(m, 0, 0, 0, 0.56, 0.19, bright));
  }
  m.box(RED, half - 0.11, front - 0.11, 0.1, half + 0.11, front + 0.11, 4.3);
  m.box(RED, -half, front - 0.1, 4.06, half, front + 0.1, 4.3, true);
  // A small roof over the pavement.
  const [out, low, high] = [front - 0.95, 3.12, 3.52];
  for (const [p, q] of posts.slice(1).map((q, i) => [posts[i], q])) {
    m.quad(tiles, [[p, out, low], [q, out, low], [q, front, high], [p, front, high]], [[p, 0], [q, 0], [q, 1.03], [p, 1.03]]);
    m.quad(RAFTERS, [[p, out, low - 0.14], [q, out, low - 0.14], [q, front, high - 0.14], [p, front, high - 0.14]], [[p, 0], [q, 0], [q, 1.03], [p, 1.03]]);
  }
  m.wall(RED, [-half, out], [half, out], low - 0.14, low);
  roof(m, { w: length, d: width, z: 4.62, rise: 1.35, hip: 0, lift: 0, walls: [2 * half, back - front], scale: 0.42, tiles });
  return m;
}

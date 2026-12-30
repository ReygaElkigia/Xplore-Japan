import { Mesh, type P2, type P3, type Paint, Stuff } from "./mesh";
import { paint, SIDES, spread } from "./temple";

/** Steel towers, drawn bar by bar. z = 0 is the ground; the front is at y < 0. */

const ORANGE = paint(Stuff.Plain, 232, 78, 36);
const WHITE = paint(Stuff.Plain, 240, 240, 236);
const SILVER = paint(Stuff.Plain, 176, 184, 190);
const RED = paint(Stuff.Plain, 200, 52, 40);
const GLASS = paint(Stuff.Panes, 214, 220, 224);
const DARK = paint(Stuff.Plain, 62, 66, 72);
const CONCRETE = paint(Stuff.Plain, 206, 204, 198);

/** Half the width of the tower at any height, from points along its outline. */
const outline = (points: P2[]) => (z: number) => {
  const i = Math.max(1, points.findIndex(([h]) => h >= z));
  const [[z0, w0], [z1, w1]] = [points[i - 1], points[i] ?? points[points.length - 1]];
  return w0 + ((w1 - w0) * (z - z0)) / Math.max(1e-6, z1 - z0);
};

interface Lattice {
  width(z: number): number;
  from: number;
  to: number;
  /** How high each crossed panel is for its width. */
  shape: number;
  color(z: number): Paint;
  /** Thickness of the legs for the half width at that height. */
  thick(w: number): number;
}

/** Four legs with crossed bars between them. */
function lattice(m: Mesh, { width, from, to, shape, color, thick }: Lattice): void {
  for (let z = from; z < to - 0.5; ) {
    const w = width(z);
    let up = Math.min(to, z + Math.max(3, w * 2 * shape));
    if (to - up < 2) up = to;
    const v = width(up);
    const [paint_, t] = [color((z + up) / 2), thick(w)];
    for (const turn of [0, 1, 2, 3])
      m.at(0, 0, 0, (turn * Math.PI) / 2, () => {
        const [a, b, c, d]: P3[] = [[-w, -w, z], [w, -w, z], [v, -v, up], [-v, -v, up]];
        m.bar(paint_, a, d, t);
        m.bar(paint_, d, c, t * 0.6);
        m.bar(paint_, a, c, t * 0.45);
        m.bar(paint_, b, d, t * 0.45);
        if (w > 9) {
          // Large panels have a second, finer net.
          const [left, right]: P3[] = [[-(w + v) / 2, -(w + v) / 2, (z + up) / 2], [(w + v) / 2, -(w + v) / 2, (z + up) / 2]];
          const [low, high]: P3[] = [[0, -w, z], [0, -v, up]];
          m.bar(paint_, left, right, t * 0.4);
          for (const [p, q] of [[left, low], [low, right], [left, high], [high, right]]) m.bar(paint_, p, q, t * 0.28);
        }
      });
    z = up;
  }
}

/** A square viewing deck with windows all around. */
function deck(m: Mesh, half: number, z: number, floors: number, frame: Paint): void {
  const height = floors * 4.2;
  m.box(frame, -half, -half, z - 0.8, half, half, z, true);
  for (const turn of [0, 1, 2, 3])
    m.at(0, 0, 0, (turn * Math.PI) / 2, () => {
      m.wall(GLASS, [-half, -half], [half, -half], z, z + height, [0, 0, Math.round(half / 0.9), floors]);
      for (let i = 1; i <= floors; i++) m.box(frame, -half - 0.1, -half - 0.15, z + i * 4.2 - 0.6, half + 0.1, -half, z + i * 4.2, true);
    });
  m.box(frame, -half - 0.2, -half - 0.2, z + height, half + 0.2, half + 0.2, z + height + 0.6);
}

export function tokyoTower(): Mesh {
  const m = new Mesh();
  const width = outline([[0, 44], [22, 35.5], [45, 27.5], [70, 20.5], [100, 14.5], [145, 9.2], [200, 5.6], [250, 3.2], [262, 1.8], [315, 0.9]]);
  const bands: [number, Paint][] = [[62, ORANGE], [100, ORANGE], [140, WHITE], [182, ORANGE], [216, WHITE], [250, ORANGE], [283, WHITE], [340, ORANGE]];
  const color = (z: number) => bands.find(([top]) => z < top)![1];
  const thick = (w: number) => 0.35 + w * 0.045;
  // The four feet stand apart, with an arch between them.
  for (const a of SIDES)
    for (const b of SIDES) {
      m.box(CONCRETE, a * 44 - 4, b * 44 - 4, -3, a * 44 + 4, b * 44 + 4, 2.4);
      const foot = spread(0, 40, 4);
      for (let i = 1; i < foot.length; i++) {
        const [z0, z1] = [foot[i - 1], foot[i]];
        const spot = (z: number, inX: number, inY: number): P3 => [a * (width(z) - inX), b * (width(z) - inY), z + 1];
        const deep = (z: number) => 7.5 - z * 0.06;
        const [lower, upper] = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => [spot(z0, i * deep(z0), j * deep(z0)), spot(z1, i * deep(z1), j * deep(z1))]).reduce<[P3[], P3[]]>(([l, u], [p, q]) => [[...l, p], [...u, q]], [[], []]);
        for (let k = 0; k < 4; k++) {
          const n = (k + 1) % 4;
          m.bar(ORANGE, lower[k], upper[k], k === 0 ? 1.7 : 1.1);
          m.bar(ORANGE, lower[k], upper[n], 0.5);
          m.bar(ORANGE, lower[n], upper[k], 0.5);
          m.bar(ORANGE, upper[k], upper[n], 0.6);
        }
      }
    }
  lattice(m, { width, from: 41, to: 250, shape: 0.62, color, thick });
  lattice(m, { width, from: 250, to: 315, shape: 1.4, color, thick: () => 0.32 });
  m.bar(ORANGE, [0, 0, 315], [0, 0, 333], 0.5);
  // The lift shaft in the middle.
  m.box(paint(Stuff.Panes, 230, 226, 220), -4, -4, 20, 4, 4, 150);
  for (const turn of [0, 1, 2, 3]) m.at(0, 0, 0, (turn * Math.PI) / 2, () => {
    const arch = spread(-1, 1, 12).map((t): P3 => [t * 27, -width(41) + 0.5, 41 - 27 * (1 - Math.sqrt(1 - Math.min(1, t * t * 0.98)))]);
    for (let i = 1; i < arch.length; i++) m.bar(ORANGE, arch[i - 1], arch[i], 1);
  });
  deck(m, 13.4, 146, 2, WHITE);
  deck(m, 5, 249, 1, WHITE);
  // The building between the feet.
  const block = paint(Stuff.Panes, 226, 222, 214);
  for (const turn of [0, 1, 2, 3]) m.at(0, 0, 0, (turn * Math.PI) / 2, () => {
    const [along, away] = turn % 2 ? [21, 36] : [36, 21];
    m.wall(paint(Stuff.Panes, 214, 206, 196), [-along, -away], [along, -away], 0, 4.4, [0, 0, along / 1.6, 1]);
    m.wall(block, [-along, -away], [along, -away], 4.4, 20, [0, 0, along / 1.2, 4]);
    m.box(ORANGE, -along - 0.2, -away - 0.5, 4.2, along + 0.2, -away, 5, true);
  });
  m.floor(CONCRETE, -36, -21, 36, 21, 20);
  m.box(CONCRETE, -12, -8, 20, 12, 8, 24);
  return m;
}

/** The television towers of Nagoya (180 metres, silver) and Sapporo (147 metres, red). */
export function televisionTower(city: "nagoya" | "sapporo"): Mesh {
  const m = new Mesh();
  const nagoya = city === "nagoya";
  const [main, dark] = nagoya ? [SILVER, DARK] : [RED, DARK];
  const width = nagoya
    ? outline([[0, 17], [22, 11.5], [50, 7.4], [90, 5], [130, 2.6], [180, 0.8]])
    : outline([[0, 13.5], [16, 9.6], [40, 6.4], [88, 4], [105, 2], [147, 0.6]]);
  const [low, high, top] = nagoya ? [20, 90, 180] : [14, 88, 147];
  // Legs that open into an arch.
  for (const a of SIDES)
    for (const b of SIDES) {
      const line = spread(0, low, 5).map((z): P3 => [a * width(z), b * width(z), z]);
      for (let i = 1; i < line.length; i++) {
        m.bar(main, line[i - 1], line[i], 1.5);
        for (const [dx, dy] of [[2.6, 0], [0, 2.6]]) {
          const inner = (p: P3): P3 => [p[0] - a * dx, p[1] - b * dy, p[2]];
          m.bar(main, inner(line[i - 1]), inner(line[i]), 0.7);
          m.bar(main, line[i - 1], inner(line[i]), 0.35);
          m.bar(main, line[i], inner(line[i]), 0.35);
        }
      }
    }
  lattice(m, { width, from: low, to: high, shape: 0.7, color: () => main, thick: (w) => 0.3 + w * 0.05 });
  lattice(m, { width, from: high + 10, to: top - 12, shape: 1.2, color: (z) => (nagoya || Math.floor(z / 14) % 2 ? main : WHITE), thick: () => 0.3 });
  m.bar(main, [0, 0, top - 12], [0, 0, top], 0.4);
  m.box(paint(Stuff.Panes, 200, 204, 206), -2.2, -2.2, 0, 2.2, 2.2, high);
  const wide = nagoya ? 9 : 8.6;
  if (nagoya) {
    m.box(CONCRETE, -12, -12, 14, 12, 12, 15, true);
    for (const turn of [0, 1, 2, 3]) m.at(0, 0, 0, (turn * Math.PI) / 2, () => m.wall(GLASS, [-11, -11], [11, -11], 15, 21, [0, 0, 14, 2]));
    m.floor(CONCRETE, -11, -11, 11, 11, 21);
  } else {
    const wall = paint(Stuff.Panes, 214, 206, 200);
    for (const turn of [0, 1, 2, 3]) m.at(0, 0, 0, (turn * Math.PI) / 2, () => m.wall(wall, [-9.4, -9.4], [9.4, -9.4], 0, 13, [0, 0, 11, 3]));
    m.floor(CONCRETE, -9.4, -9.4, 9.4, 9.4, 13);
    // The clock that everybody in Sapporo reads the time from.
    for (const turn of [0, 1, 2, 3])
      m.at(0, 0, 62, (turn * Math.PI) / 2, () => {
        m.box(dark, -6.6, -7.2, 0, 6.6, -6.2, 6, true);
        const lit = paint(Stuff.Glow, 255, 190, 60);
        [-4.6, -1.9, 1.9, 4.6].forEach((x, i) => {
          for (const [x0, z0, x1, z1, digits] of [[-0.8, 4.9, 0.8, 5.3, "023456789"], [-0.8, 2.8, 0.8, 3.2, "2345689"], [-0.8, 0.7, 0.8, 1.1, "0235689"], [0.5, 3, 0.9, 5.2, "01234789"], [0.5, 0.8, 0.9, 3, "013456789"], [-0.9, 3, -0.5, 5.2, "045689"], [-0.9, 0.8, -0.5, 3, "0268"]] as const)
            if (digits.includes("0921"[i])) m.wall(lit, [x + x0, -7.24], [x + x1, -7.24], z0, z1);
        });
        for (const z of [1.8, 3.8]) m.wall(lit, [-0.2, -7.24], [0.2, -7.24], z, z + 0.4);
      });
  }
  m.at(0, 0, 0, 0, () => {
    for (let i = 0; i < 5; i++) m.box(main, -wide * (0.55 + i * 0.09), -wide * (0.55 + i * 0.09), high - 5 + i, wide * (0.55 + i * 0.09), wide * (0.55 + i * 0.09), high - 4 + i, true);
    deck(m, wide, high, 2, nagoya ? SILVER : WHITE);
  });
  return m;
}

export function skytree(): Mesh {
  const m = new Mesh();
  const steel = paint(Stuff.Plain, 214, 224, 232);
  const shade = paint(Stuff.Plain, 172, 186, 198);
  /** Three-cornered at the ground and round from 300 metres up, like the real one. */
  const spot = (angle: number, z: number): P3 => {
    const t = Math.min(1, z / 300);
    const sector = ((((angle + Math.PI / 3) % ((2 * Math.PI) / 3)) + (2 * Math.PI) / 3) % ((2 * Math.PI) / 3)) - Math.PI / 3;
    const triangle = Math.min(38, 21.5 / Math.cos(sector));
    const circle = z < 300 ? 27 - z * 0.03 : z < 350 ? 18 - (z - 300) * 0.02 : 13 - (z - 350) * 0.035;
    const r = triangle * (1 - t) + circle * t;
    return [Math.cos(angle) * r, Math.sin(angle) * r, z];
  };
  const net = (from: number, to: number, levels: number, sides: number, thick: number) => {
    const step = (2 * Math.PI) / sides;
    const zs = spread(from, to, levels);
    for (let i = 1; i < zs.length; i++)
      for (let k = 0; k < sides; k++) {
        const [a, b, c, d] = [spot(k * step, zs[i - 1]), spot((k + 1) * step, zs[i - 1]), spot((k + 1) * step, zs[i]), spot(k * step, zs[i])];
        m.bar(steel, a, d, thick);
        m.bar(shade, d, c, thick * 0.5);
        m.bar(steel, a, c, thick * 0.55);
        m.bar(steel, b, d, thick * 0.55);
      }
  };
  net(0, 340, 34, 18, 1.25);
  net(375, 440, 9, 14, 0.8);
  m.round(shade, 0, 0, [[8, 0], [8, 340], [6, 372], [6, 440]], 16);
  // Two round decks that widen upwards, with a ring of windows.
  const platform = (z: number, low: number, wide: number, height: number) => {
    m.round(steel, 0, 0, [[low, z], [wide, z + height * 0.45]], 36);
    const count = 48;
    for (let i = 0; i < count; i++) {
      const [a, b] = [(i / count) * 2 * Math.PI, ((i + 1) / count) * 2 * Math.PI];
      const [p, q]: P2[] = [[Math.cos(a) * wide, Math.sin(a) * wide], [Math.cos(b) * wide, Math.sin(b) * wide]];
      m.quad(GLASS, [[...p, z + height * 0.45], [...q, z + height * 0.45], [...q, z + height * 0.85], [...p, z + height * 0.85]], [[i, 0], [i + 1, 0], [i + 1, 3], [i, 3]]);
    }
    m.round(steel, 0, 0, [[wide + 0.4, z + height * 0.85], [wide + 0.4, z + height], [0, z + height + 1.5]], 36);
  };
  platform(338, 19, 30, 34);
  platform(438, 13, 20, 24);
  m.round(steel, 0, 0, [[6, 462], [6, 495]], 16);
  m.round(shade, 0, 0, [[4.4, 495], [4.4, 570]], 14);
  m.round(steel, 0, 0, [[3, 570], [3, 634], [0, 634.2]], 12);
  for (let z = 500; z < 630; z += 9) m.round(steel, 0, 0, [[z < 570 ? 5.4 : 4, z], [z < 570 ? 5.4 : 4, z + 1.4]], 14);
  return m;
}

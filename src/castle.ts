import { Mesh, type P2, type P3, type Paint, Stuff } from "./mesh";
import { paint, roof, SIDES, spread, type Trim } from "./temple";

/**
 * Castle keeps. The heights follow the real buildings: Himeji 46 metres with its stone
 * base, Osaka 55, Matsue 30. The front is at y < 0, z = 0 is the ground.
 */

const PLASTER = paint(Stuff.Plain, 244, 242, 234);
const CREAM = paint(Stuff.Plain, 232, 226, 210);
const SHADE = paint(Stuff.Plain, 58, 54, 50);
const BLACK = paint(Stuff.Plain, 36, 34, 34);
const BOARDS = paint(Stuff.Boards, 66, 58, 52);
const ROCK = paint(Stuff.Boulders, 160, 152, 138);
const GOLD = paint(Stuff.Gold, 236, 190, 82);

interface Style {
  walls: Paint;
  /** Boards that cover the lower part of each floor's walls. */
  boards?: Paint;
  tiles: Paint;
  trim: Trim;
  windows: Paint;
}

const trimOf = (edge: Paint, ridge: [number, number, number], ornament: Paint): Trim => ({
  edge,
  under: paint(Stuff.Rafters, 226, 222, 210),
  timber: edge,
  board: edge,
  gable: PLASTER,
  ridge: paint(Stuff.Plain, ...ridge),
  ornament,
});
const HIMEJI: Style = { walls: PLASTER, tiles: paint(Stuff.Tiles, 168, 172, 176), trim: trimOf(PLASTER, [196, 198, 198], paint(Stuff.Plain, 92, 96, 100)), windows: SHADE };
const OSAKA: Style = { walls: CREAM, tiles: paint(Stuff.Tiles, 104, 146, 124), trim: trimOf(CREAM, [112, 150, 130], GOLD), windows: SHADE };
const MATSUE: Style = { walls: CREAM, boards: BOARDS, tiles: paint(Stuff.Tiles, 98, 102, 108), trim: trimOf(paint(Stuff.Plain, 92, 82, 72), [84, 88, 94], paint(Stuff.Plain, 70, 72, 76)), windows: BLACK };

/** A stone base that curves outwards towards the ground, like a folding fan. */
function stoneBase(m: Mesh, w: number, d: number, height: number, lean: number, below = 5): void {
  const rings = spread(0, 1, 6).map((t) => ({ out: lean * (1 - t) ** 1.7, z: t * height }));
  rings.unshift({ out: lean * 1.25, z: -below });
  for (let i = 1; i < rings.length; i++) {
    const [a, b] = [rings[i - 1], rings[i]];
    for (const [turn, along, away] of [[0, w, d], [Math.PI, w, d], [-Math.PI / 2, d, w], [Math.PI / 2, d, w]])
      m.at(0, 0, 0, turn, () => {
        const [x0, x1, y0, y1] = [along / 2 + a.out, along / 2 + b.out, -away / 2 - a.out, -away / 2 - b.out];
        m.quad(ROCK, [[-x0, y0, a.z], [x0, y0, a.z], [x1, y1, b.z], [-x1, y1, b.z]], [[-x0, a.z], [x0, a.z], [x1, b.z], [-x1, b.z]]);
      });
  }
  m.floor(paint(Stuff.Stone, 170, 164, 152), -w / 2, -d / 2, w / 2, d / 2, height);
}

/** Walls of one floor with rows of latticed windows. */
function storey(m: Mesh, style: Style, w: number, d: number, z: number, height: number, windowAt = 0.45): void {
  for (const [turn, along, away] of [[0, w, d], [Math.PI, w, d], [-Math.PI / 2, d, w], [Math.PI / 2, d, w]])
    m.at(0, 0, z, turn, () => {
      const [a, y] = [along / 2, -away / 2];
      m.wall(style.walls, [-a, y], [a, y], 0, height);
      if (style.boards) m.wall(style.boards, [-a - 0.04, y - 0.06], [a + 0.04, y - 0.06], 0, height * 0.62);
      const count = Math.max(1, Math.floor(along / 3.4));
      const tall = Math.min(1.5, height * 0.34);
      for (let i = 0; i < count; i++) {
        const x = -a + ((i + 0.5) * along) / count;
        const low = height * windowAt;
        // Two narrow openings with thick bars.
        for (const s of SIDES) {
          m.wall(style.windows, [x + s * 0.62 - 0.45, y - 0.09], [x + s * 0.62 + 0.45, y - 0.09], low, low + tall);
          for (const b of [-0.2, 0.05, 0.3]) m.box(style.walls === PLASTER ? PLASTER : style.windows === BLACK ? BOARDS : CREAM, x + s * 0.62 + b - 0.06, y - 0.16, low, x + s * 0.62 + b + 0.06, y - 0.08, low + tall);
        }
      }
    });
}

/** A gable that sits on a roof, with its front at y = 0 and its body behind it. */
function dormer(m: Mesh, { tiles, trim }: Style, width: number, height: number, deep: number, curved = false): void {
  const half = width / 2;
  const line = spread(-1, 1, 10).map((t): P2 => {
    // Straight sides, or the round brow over many castle entrances.
    const rise = curved ? 0.5 + 0.5 * Math.cos(Math.PI * t) : 1 - Math.abs(t) * (0.82 + 0.18 * Math.abs(t));
    return [t * half, rise * height];
  });
  for (let i = 1; i < line.length; i++) {
    const [[x0, z0], [x1, z1]] = [line[i - 1], line[i]];
    m.quad(tiles, [[x0, -0.5, z0 + 0.35], [x1, -0.5, z1 + 0.35], [x1, deep, z1 + 0.35], [x0, deep, z0 + 0.35]], [[0, x0], [0, x1], [deep, x1], [deep, x0]]);
    m.quad(trim.gable, [[x0, 0, -0.3], [x1, 0, -0.3], [x1, 0, z1 + 0.1], [x0, 0, z0 + 0.1]]);
    m.quad(trim.edge, [[x0, -0.52, z0 - 0.1], [x1, -0.52, z1 - 0.1], [x1, -0.52, z1 + 0.4], [x0, -0.52, z0 + 0.4]]);
  }
  if (!curved) {
    m.box(trim.ridge, -0.2, -0.6, height + 0.25, 0.2, deep, height + 0.75);
    m.box(trim.ornament, -0.3, -0.6, height - 1.1, 0.3, -0.5, height - 0.3, true);
    if (height > 2.4) m.wall(SHADE, [-0.7, -0.04], [0.7, -0.04], height * 0.16, height * 0.42);
  }
}

/** One of the pair of tiger-headed fish on the ridge. */
function fish(m: Mesh, x: number, z: number, side: number, size: number, color: Paint): void {
  const line = spread(0, 1, 6).map((t): P3 => [x - side * Math.sin(t * 2.2) * size * 0.25, 0, z + t * size]);
  for (let i = 1; i < line.length; i++) m.bar(color, line[i - 1], line[i], size * (0.42 - i * 0.05));
  const top = line[line.length - 1];
  for (const s of SIDES) m.bar(color, top, [top[0] + s * size * 0.22, 0, top[2] + size * 0.3], size * 0.12);
}

interface Floor {
  w: number;
  d: number;
  /** Bottom and height of the walls. */
  z: number;
  height: number;
  /** How far the roof above reaches out, and how much it rises to the middle. */
  out: number;
  rise: number;
  gables?: { side: 0 | 1 | 2 | 3; at?: number; width: number; height: number; curved?: boolean }[];
  /** Overrides the walls of this floor. */
  style?: Partial<Style>;
}

const TURNS = [0, Math.PI / 2, Math.PI, -Math.PI / 2];

function keep(m: Mesh, style: Style, floors: Floor[], top: { hip: number; scale: number; fish: number }): void {
  floors.forEach(({ w, d, z, height, out, rise, gables = [], style: own }, i) => {
    const last = i === floors.length - 1;
    storey(m, { ...style, ...own }, w, d, z, height);
    const [rw, rd] = [w + out * 2, d + out * 2];
    const eave = z + height;
    roof(m, { w: rw, d: rd, z: eave, rise, hip: last ? top.hip : Math.min(rw, rd) / 2, lift: last ? 0.9 : 0.6, walls: [w, d], scale: last ? top.scale : 0.7, tiles: style.tiles, trim: style.trim });
    for (const { side, at = 0, width, height: tall, curved } of gables)
      m.at(0, 0, 0, TURNS[side], () => {
        const front = (side % 2 ? rw : rd) / 2;
        m.at(at, -front + 0.9, eave + 0.35, 0, () => dormer(m, style, width, tall, Math.min(front, 5.5), curved));
      });
    if (last && top.fish) for (const s of SIDES) fish(m, s * (rw / 2 - top.hip - 0.6), eave + rise + 0.7 * top.scale, s, top.fish, style.trim.ornament);
  });
}

export function himejiKeep(): Mesh {
  const m = new Mesh();
  stoneBase(m, 28, 21.5, 14.5, 4.5);
  keep(m, HIMEJI, [
    { w: 26.5, d: 20, z: 14.5, height: 5, out: 1.7, rise: 4.2, gables: [{ side: 0, width: 8, height: 1.5, curved: true }] },
    { w: 24, d: 17.8, z: 20.6, height: 4, out: 1.8, rise: 4, gables: [{ side: 1, width: 13, height: 4.6 }, { side: 3, width: 13, height: 4.6 }, { side: 0, at: -5.4, width: 6.4, height: 2.7 }, { side: 0, at: 5.4, width: 6.4, height: 2.7 }, { side: 2, at: -5.4, width: 6.4, height: 2.7 }, { side: 2, at: 5.4, width: 6.4, height: 2.7 }] },
    { w: 19.6, d: 14.2, z: 26.4, height: 3.6, out: 1.7, rise: 3.6, gables: [{ side: 0, width: 7.4, height: 3.1 }, { side: 2, width: 7.4, height: 3.1 }] },
    { w: 15.6, d: 11, z: 31.4, height: 3.2, out: 1.6, rise: 3, gables: [{ side: 0, width: 5.6, height: 1.3, curved: true }, { side: 2, width: 5.6, height: 1.3, curved: true }] },
    { w: 13, d: 9.2, z: 35.8, height: 3.9, out: 1.9, rise: 4.6 },
  ], { hip: 2.4, scale: 1, fish: 1.9 });
  return m;
}

/** The smaller keeps of Himeji, on the same hill. */
export function himejiTower(size: number, base: number): Mesh {
  const m = new Mesh();
  stoneBase(m, size + 1, size + 1, base, 2.2);
  keep(m, HIMEJI, [
    { w: size, d: size, z: base, height: 4.4, out: 1.3, rise: 2.4, gables: [{ side: 0, width: 4.4, height: 1.9 }, { side: 2, width: 4.4, height: 1.9 }] },
    { w: size * 0.86, d: size * 0.86, z: base + 5.6, height: 3, out: 1.2, rise: 2.2 },
    { w: size * 0.66, d: size * 0.66, z: base + 9.6, height: 3.2, out: 1.4, rise: 3 },
  ], { hip: 1.4, scale: 0.7, fish: 1.1 });
  return m;
}

/** The covered way between two of the keeps. */
export function himejiPassage(length: number, base: number): Mesh {
  const m = new Mesh();
  stoneBase(m, length, 5.5, base, 1.6);
  storey(m, HIMEJI, length, 5.5, base, 5.4, 0.55);
  roof(m, { w: length + 1, d: 7.8, z: base + 5.4, rise: 2.6, hip: 0, lift: 0, walls: [length, 5.5], scale: 0.6, tiles: HIMEJI.tiles, trim: HIMEJI.trim });
  return m;
}

export function osakaKeep(): Mesh {
  const m = new Mesh();
  stoneBase(m, 34, 36, 14, 4.2);
  // The small forecourt in front of the entrance.
  m.at(0, -23, 0, 0, () => stoneBase(m, 19, 12, 7, 2));
  for (let i = 0; i < 14; i++) m.box(paint(Stuff.Stone, 196, 190, 178), -4, -29 - (14 - i) * 0.38, i * 0.5, 4, -28.6, (i + 1) * 0.5);
  m.box(CREAM, -5, -20, 7, 5, -16, 12.4);
  m.wall(SHADE, [-2, -20.05], [2, -20.05], 7, 10.8);
  m.at(0, -20.4, 12.4, 0, () => dormer(m, OSAKA, 13, 3.4, 5));
  keep(m, OSAKA, [
    { w: 31, d: 33, z: 14, height: 7, out: 2, rise: 5.2, gables: [{ side: 0, at: -7.5, width: 11, height: 4.8 }, { side: 0, at: 7.5, width: 11, height: 4.8 }, { side: 2, at: -7.5, width: 11, height: 4.8 }, { side: 2, at: 7.5, width: 11, height: 4.8 }, { side: 1, width: 13, height: 5.4 }, { side: 3, width: 13, height: 5.4 }] },
    { w: 26, d: 27.5, z: 22.4, height: 5.2, out: 2, rise: 4.6, gables: [{ side: 0, width: 12, height: 5 }, { side: 2, width: 12, height: 5 }] },
    { w: 20.5, d: 21.5, z: 29.4, height: 4.6, out: 1.9, rise: 4, gables: [{ side: 1, width: 8.5, height: 3.6 }, { side: 3, width: 8.5, height: 3.6 }] },
    { w: 16, d: 16.5, z: 35.6, height: 4, out: 1.8, rise: 3.2, gables: [{ side: 0, width: 6.4, height: 1.7, curved: true }, { side: 2, width: 6.4, height: 1.7, curved: true }] },
    { w: 13.4, d: 13.4, z: 41.2, height: 5.4, out: 2.2, rise: 5.6, style: { walls: BLACK, windows: BLACK } },
  ], { hip: 3, scale: 1.1, fish: 2.3 });
  // The top floor is black with gold, with a balcony around it and tigers below the windows.
  for (const turn of TURNS)
    m.at(0, 0, 41.2, turn, () => {
      const y = -6.7;
      m.box(CREAM, -8, y - 1.3, 0.2, 8, y, 0.5, true);
      for (const z of [0.9, 1.4]) m.bar(BLACK, [-7.9, y - 1.2, z], [7.9, y - 1.2, z], 0.12);
      for (const x of spread(-7.9, 7.9, 8)) m.box(BLACK, x - 0.07, y - 1.27, 0.5, x + 0.07, y - 1.13, 1.6);
      for (const z of [2.0, 4.6]) m.box(GOLD, -6.7, y - 0.12, z, 6.7, y - 0.02, z + 0.16);
      for (const x of spread(-6.6, 6.6, 6)) m.box(GOLD, x - 0.08, y - 0.12, 0.4, x + 0.08, y - 0.02, 5.2);
      for (const x of [-4.4, -2.2, 0, 2.2, 4.4]) m.wall(paint(Stuff.Lattice, 232, 222, 190), [x - 0.75, y - 0.06], [x + 0.75, y - 0.06], 2.4, 4.4);
      for (const s of SIDES) {
        const cat = (dx: number, z: number): P3 => [s * (4.4 - dx), y - 0.2, z];
        m.bar(GOLD, cat(0, 1.1), cat(2.2, 1.35), 0.5);
        m.bar(GOLD, cat(2.2, 1.35), cat(2.8, 1.75), 0.42);
        for (const x of [0.2, 0.7, 1.7, 2.2]) m.bar(GOLD, cat(x, 1), cat(x + 0.15, 0.6), 0.16);
        m.bar(GOLD, cat(0, 1.2), cat(-0.6, 1.8), 0.13);
      }
    });
  return m;
}

export function matsueKeep(): Mesh {
  const m = new Mesh();
  stoneBase(m, 25, 21, 7.4, 2.2);
  keep(m, MATSUE, [
    { w: 23.4, d: 19.5, z: 7.4, height: 4.6, out: 1.6, rise: 3.2 },
    { w: 21.6, d: 17.6, z: 13, height: 3.6, out: 1.8, rise: 5.4, gables: [{ side: 1, width: 16, height: 5.8 }, { side: 3, width: 16, height: 5.8 }] },
    { w: 13, d: 12.4, z: 18.6, height: 3, out: 1.4, rise: 2.6, gables: [{ side: 0, width: 7, height: 2.4 }, { side: 2, width: 7, height: 2.4 }] },
    { w: 11, d: 9.4, z: 22.6, height: 3.3, out: 1.7, rise: 3.6, style: { boards: undefined, walls: BOARDS } },
  ], { hip: 1.9, scale: 0.95, fish: 2 });
  // The porch in front.
  m.at(0, -14, 0, 0, () => {
    stoneBase(m, 11, 8.5, 2.6, 1, 4);
    storey(m, MATSUE, 10.4, 8, 2.6, 4.8);
    m.wall(BLACK, [-1.7, -4.12], [1.7, -4.12], 2.6, 5.6);
    roof(m, { w: 13.4, d: 11, z: 7.4, rise: 4, hip: 2.4, lift: 0.4, walls: [10.4, 8], scale: 0.7, tiles: MATSUE.tiles, trim: MATSUE.trim });
    for (let i = 0; i < 6; i++) m.box(paint(Stuff.Stone, 176, 170, 158), -2.6, -8 + i * 0.5, 0, 2.6, -4.6, (i + 1) * 0.43);
  });
  return m;
}

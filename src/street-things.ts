import { type Mesh, type P2, type P3, type Paint, Stuff } from "./mesh";
import { TALL_SIGNS, WIDE_SIGNS } from "./signs";

/** What stands and hangs along Japanese streets. Fronts are at y < 0, sizes in metres. */

const paint = (stuff: number, r: number, g: number, b: number): Paint => ({ stuff, color: [r, g, b] });
type Color = readonly [number, number, number];
const tint = (stuff: number, [r, g, b]: Color): Paint => paint(stuff, r, g, b);
const CONCRETE = paint(Stuff.Plain, 168, 166, 160);
const STEEL = paint(Stuff.Plain, 122, 126, 130);
const DARK = paint(Stuff.Plain, 44, 46, 50);
const WIRE = paint(Stuff.Wire, 28, 28, 30);
const WHITE = paint(Stuff.Plain, 232, 232, 228);
const LAMP = paint(Stuff.Glow, 255, 244, 214);
const GOODS = paint(Stuff.Goods, 255, 255, 255);
const SHEET = paint(Stuff.LitSheet, 255, 255, 255);
const CLOTH = paint(Stuff.Sheet, 255, 255, 255);
const TILES = paint(Stuff.Tiles, 108, 112, 120);
const TIMBER = paint(Stuff.Plain, 74, 48, 32);
const BARK = paint(Stuff.Plain, 92, 74, 58);
const GLASS = paint(Stuff.Glass, 60, 74, 88);
const RUBBER = paint(Stuff.Plain, 30, 30, 32);

export type Random = () => number;
const pick = <T>(list: readonly T[], r: Random): T => list[Math.floor(r() * list.length)];

/** Concrete pole with arms, insulators and sometimes a transformer. The street is along x. */
export function utilityPole(m: Mesh, r: Random): void {
  m.round(CONCRETE, 0, 0, [[0.17, 0], [0.11, 10]], 8);
  m.box(TIMBER, -0.05, -0.75, 9.2, 0.05, 0.75, 9.32, true);
  m.box(STEEL, -0.05, -0.6, 8.4, 0.05, 0.6, 8.5, true);
  for (const y of WIRES) m.box(WHITE, -0.05, y - 0.05, 9.32, 0.05, y + 0.05, 9.5);
  if (r() < 0.4) {
    m.round(STEEL, 0.05, 0.42, [[0, 7.1], [0.27, 7.1], [0.27, 8.0], [0, 8.05]], 10);
    m.box(DARK, -0.1, 0, 7.3, 0.1, 0.42, 7.4, true);
  }
  if (r() < 0.5) {
    // A lamp for the lane.
    m.bar(STEEL, [0, 0, 5.2], [0, -0.9, 5.5], 0.06);
    m.box(LAMP, -0.12, -1.15, 5.44, 0.12, -0.75, 5.5, true);
  }
  // The yellow and black stripes that keep cars off.
  for (let i = 0; i < 5; i++) m.round(i % 2 ? paint(Stuff.Plain, 236, 190, 40) : DARK, 0, 0, [[0.175, 0.5 + i * 0.22], [0.175, 0.72 + i * 0.22]], 8);
}
/** Where the wires pass a pole, across the street. */
export const WIRES = [-0.65, 0.05, 0.65];

/** Wires between two pole tops, sagging a little. */
export function wires(m: Mesh, a: P3, b: P3, across: P2): void {
  const hang = (y: number, from: number, sag: number, thick: number) => {
    let last: P3 | undefined;
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const at: P3 = [a[0] + (b[0] - a[0]) * t + across[0] * y, a[1] + (b[1] - a[1]) * t + across[1] * y, a[2] + (b[2] - a[2]) * t + from - sag * 4 * t * (1 - t)];
      if (last) m.bar(WIRE, last, at, thick);
      last = at;
    }
  };
  for (const y of WIRES) hang(y, 9.5, 0.5, 0.025);
  hang(0, 7.0, 0.7, 0.06);
  hang(0.12, 6.6, 0.8, 0.045);
}

export function streetLamp(m: Mesh): void {
  m.round(DARK, 0, 0, [[0.11, 0], [0.06, 7.6]], 8);
  m.bar(DARK, [0, 0, 7.5], [0, -1.8, 8], 0.08);
  m.box(DARK, -0.16, -2.3, 7.98, 0.16, -1.6, 8.08, true);
  m.floor(LAMP, -0.13, -2.25, 0.13, -1.65, 7.97);
}

/** Japanese traffic lights lie on their side: green left, red right. The arm reaches towards -y, lights face -x. */
export function trafficLight(m: Mesh, reach: number): void {
  m.round(CONCRETE, 0, 0, [[0.13, 0], [0.1, 6.2]], 8);
  m.bar(STEEL, [0, 0, 5.8], [0, -reach, 5.9], 0.09);
  m.box(DARK, -0.12, -reach - 0.65, 5.3, 0.12, -reach + 0.65, 5.75, true);
  for (const [y, color] of [[0.42, paint(Stuff.Glow, 20, 190, 150)], [0, paint(Stuff.Plain, 92, 74, 20)], [-0.42, paint(Stuff.Plain, 92, 24, 20)]] as const)
    m.at(-0.13, -reach + y, 5.52, Math.PI / 2, () => disc(m, color, 0.16));
  // The one for people, with its button box.
  m.box(DARK, -0.45, -0.15, 2.6, -0.15, 0.15, 3.3, true);
  m.box(paint(Stuff.Glow, 20, 190, 150), -0.43, -0.17, 2.65, -0.17, -0.15, 2.92);
  m.box(paint(Stuff.Plain, 230, 190, 40), -0.1, -0.2, 0.9, 0.1, -0.1, 1.2, true);
}

/** A disc in the x-z plane around the origin, seen from y < 0. */
function disc(m: Mesh, color: Paint, radius: number): void {
  const at = (i: number): P3 => [Math.cos((i * Math.PI) / 4) * radius, 0, Math.sin((i * Math.PI) / 4) * radius];
  for (let i = 0; i < 4; i++) m.quad(color, [[0, 0, 0], at(i * 2), at(i * 2 + 1), at(i * 2 + 2)]);
}

/** Drinks machine: the first thing many visitors notice. */
export function vendingMachine(m: Mesh, r: Random): void {
  const body = pick<Color>([[214, 32, 30], [236, 236, 232], [28, 84, 172], [240, 240, 238], [30, 110, 84]], r);
  const color = tint(Stuff.Lacquer, body);
  m.box(color, -0.5, -0.36, 0.05, 0.5, 0.36, 1.83);
  m.wall(paint(Stuff.Glow, 206, 214, 220), [-0.44, -0.365], [0.44, -0.365], 0.86, 1.74);
  for (let row = 0; row < 3; row++) m.wall(GOODS, [-0.41, -0.37], [0.41, -0.37], 0.92 + row * 0.28, 1.11 + row * 0.28, [0, row * 3 + Math.floor(r() * 9) * 0.19, 1.92, row * 3 + 0.17]);
  m.wall(DARK, [-0.42, -0.37], [0.2, -0.37], 0.16, 0.38);
  m.wall(DARK, [0.26, -0.37], [0.42, -0.37], 0.5, 0.8);
}

/** The outdoor part of an air conditioner. */
export function coolingUnit(m: Mesh): void {
  m.box(WHITE, -0.4, -0.32, 0, 0.4, 0, 0.62, true);
  m.at(-0.1, -0.33, 0.31, 0, () => disc(m, paint(Stuff.Plain, 74, 78, 82), 0.24));
}

/** A lit sign that sticks out from a wall into the street, along -y. */
export function hangingSign(m: Mesh, z: number, width: number, height: number, sign: number): void {
  const region = TALL_SIGNS[sign];
  m.box(DARK, -0.13, -width - 0.25, z, 0.13, -0.25, z + height, true);
  m.quad(SHEET, [[-0.14, -0.29, z + 0.04], [-0.14, -width - 0.21, z + 0.04], [-0.14, -width - 0.21, z + height - 0.04], [-0.14, -0.29, z + height - 0.04]], corners(region));
  m.quad(SHEET, [[0.14, -width - 0.21, z + 0.04], [0.14, -0.29, z + 0.04], [0.14, -0.29, z + height - 0.04], [0.14, -width - 0.21, z + height - 0.04]], corners(region));
  for (const h of [z + height * 0.15, z + height * 0.85]) m.bar(STEEL, [0, 0.3, h], [0, -0.3, h], 0.07);
}
const corners = ([a, b, c, d]: [number, number, number, number]): [P2, P2, P2, P2] => [[a, b], [c, b], [c, d], [a, d]];

/** Small signs above each other, one for each floor of the building. */
export function signStack(m: Mesh, z: number, count: number, first: number): void {
  const [width, height] = [1.5, 0.52];
  for (let i = 0; i < count; i++) {
    const [low, region] = [z + i * (height + 0.05), WIDE_SIGNS[(first + i * 5) % 24]];
    m.box(DARK, -0.1, -width - 0.2, low, 0.1, -0.2, low + height, true);
    m.quad(SHEET, [[-0.11, -0.22, low + 0.02], [-0.11, -width - 0.18, low + 0.02], [-0.11, -width - 0.18, low + height - 0.02], [-0.11, -0.22, low + height - 0.02]], corners(region));
    m.quad(SHEET, [[0.11, -width - 0.18, low + 0.02], [0.11, -0.22, low + 0.02], [0.11, -0.22, low + height - 0.02], [0.11, -width - 0.18, low + height - 0.02]], corners(region));
  }
  m.bar(STEEL, [0, -0.2, z - 0.2], [0, -0.2, z + count * (height + 0.05) + 0.2], 0.08);
  for (const h of [z, z + count * (height + 0.05)]) m.bar(STEEL, [0, 0.3, h], [0, -0.2, h], 0.06);
}

/** A board on the pavement in front of a shop. */
export function standingBoard(m: Mesh, sign: number): void {
  const [a, b, c, d] = TALL_SIGNS[sign];
  for (const s of [-1, 1]) m.quad(SHEET, [[-0.26, s * 0.24, 0.05], [0.26, s * 0.24, 0.05], [0.26, s * 0.04, 1.1], [-0.26, s * 0.04, 1.1]], corners([a, b + (d - b) * 0.42, c, d]));
}

/** A tall cloth banner on a pole. */
export function banner(m: Mesh, sign: number): void {
  m.round(DARK, 0, 0, [[0.16, 0], [0.16, 0.12], [0, 0.14]], 8);
  m.post(WHITE, 0, 0, 0.1, 2.5, 0.015, 4);
  m.bar(WHITE, [0, 0, 2.45], [0.55, 0, 2.45], 0.02);
  const [a, b, c, d] = TALL_SIGNS[sign];
  m.quad(CLOTH, [[0.02, 0, 0.65], [0.52, -0.08, 0.68], [0.53, 0, 2.43], [0.02, 0, 2.43]], corners([a, b, c, d]));
}

/** Red paper lantern of a place to eat. */
export function redLantern(m: Mesh, z: number, white: boolean): void {
  m.round(white ? paint(Stuff.Glow, 224, 208, 172) : paint(Stuff.Glow, 196, 40, 26), 0, -0.45, [[0.1, z], [0.2, z + 0.12], [0.23, z + 0.3], [0.2, z + 0.48], [0.1, z + 0.6]], 9);
  for (const h of [z - 0.04, z + 0.58]) m.round(DARK, 0, -0.45, [[0.11, h], [0.11, h + 0.06]], 8);
  m.bar(DARK, [0, 0.1, z + 0.72], [0, -0.45, z + 0.72], 0.03);
}

/** The narrow tiled roof over the ground floor of old houses. */
export function eaves(m: Mesh, length: number, z: number, deep: number): void {
  const [a, b] = [-length / 2, length / 2];
  m.quad(TILES, [[a, -deep, z], [b, -deep, z], [b, 0.15, z + deep * 0.42], [a, 0.15, z + deep * 0.42]], [[0, 0], [length, 0], [length, deep * 1.2], [0, deep * 1.2]]);
  m.quad(TIMBER, [[a, -deep, z - 0.12], [b, -deep, z - 0.12], [b, 0.1, z + 0.1], [a, 0.1, z + 0.1]]);
  m.quad(paint(Stuff.TileEnds, 108, 112, 120), [[a, -deep - 0.01, z - 0.18], [b, -deep - 0.01, z - 0.18], [b, -deep - 0.01, z + 0.06], [a, -deep - 0.01, z + 0.06]], [[0, 0], [length, 0], [length, 0.26], [0, 0.26]]);
}

/** A cloth roof over a shop window. */
export function awning(m: Mesh, length: number, z: number, r: Random): void {
  const [a, b] = [-length / 2, length / 2];
  const color = pick<Color>([[178, 36, 30], [32, 96, 70], [36, 62, 118], [120, 70, 40], [60, 62, 66]], r);
  const stripes = Math.max(2, Math.round(length / 0.5));
  const plain = r() < 0.5;
  for (let i = 0; i < stripes; i++) {
    const [x0, x1] = [a + ((b - a) * i) / stripes, a + ((b - a) * (i + 1)) / stripes];
    const cloth = plain || i % 2 ? tint(Stuff.Plain, color) : WHITE;
    m.quad(cloth, [[x0, -1.15, z], [x1, -1.15, z], [x1, 0.1, z + 0.5], [x0, 0.1, z + 0.5]]);
    m.quad(cloth, [[x0, -1.15, z - 0.22], [x1, -1.15, z - 0.22], [x1, -1.15, z], [x0, -1.15, z]]);
  }
}

/** A large advertisement flat on a wall, in a dark frame. */
export function wallBoard(m: Mesh, z: number, width: number, height: number, sign: number): void {
  m.box(DARK, -width / 2 - 0.1, -0.3, z - 0.1, width / 2 + 0.1, 0.4, z + height + 0.1, true);
  m.wall(SHEET, [-width / 2, -0.32], [width / 2, -0.32], z, z + height, WIDE_SIGNS[sign]);
}

/** White pipes along the edge of the pavement. */
export function guardRail(m: Mesh, length: number): void {
  for (const z of [0.42, 0.75]) m.bar(WHITE, [0, 0, z], [length, 0, z], 0.05);
  for (let x = 0; x <= length + 0.01; x += length / Math.max(1, Math.round(length / 2))) m.post(WHITE, x, 0, 0, 0.8, 0.04, 6);
}

const LEAVES = { green: [92, 138, 58], cherry: [244, 196, 208], pine: [52, 84, 48] } as const;
export type Tree = keyof typeof LEAVES;

export function tree(m: Mesh, kind: Tree, r: Random): void {
  const s = 0.85 + r() * 0.4;
  const [cr, cg, cb] = LEAVES[kind];
  const shade = 0.9 + r() * 0.2;
  const leaf = paint(Stuff.Leaves, Math.min(255, cr * shade), Math.min(255, cg * shade), Math.min(255, cb * shade));
  m.round(BARK, 0, 0, [[0.2 * s, 0], [0.13 * s, 1.6 * s], [0.1 * s, 3 * s]], 7);
  // Many small tufts around the middle of the crown.
  const [wide, tall, middle] = kind === "pine" ? [1.3, 1.5, 3.9] : kind === "cherry" ? [2.1, 1.0, 3.4] : [1.6, 1.4, 3.7];
  const count = 9;
  for (let i = 0; i < count; i++) {
    const [a, up] = [i * 2.4 + r(), 1 - (2 * (i + 0.5)) / count];
    const out = Math.sqrt(1 - up * up) * wide * (0.62 + r() * 0.3);
    const [x, y, z] = [Math.cos(a) * out * s, Math.sin(a) * out * s, (middle + up * tall * 0.85) * s];
    const size = (0.95 + r() * 0.4) * s;
    m.round(leaf, x, y, [[0, z - size * 0.72], [size * 0.7, z - size * 0.45], [size, z + size * 0.05], [size * 0.68, z + size * 0.55], [0, z + size * 0.8]], 7);
    if (i % 2) m.bar(BARK, [0, 0, 1.9 * s], [x * 0.7, y * 0.7, z - 0.2 * s], 0.08 * s);
  }
}

type Shape = { length: number; width: number; height: number; hood: number; tail: number; waist: number };
const CARS: { shape: Shape; colors: readonly Color[]; taxi?: boolean }[] = [
  { shape: { length: 4.4, width: 1.7, height: 1.75, hood: 1.0, tail: 0.25, waist: 0.95 }, colors: [[22, 24, 34], [22, 24, 34], [236, 186, 30]], taxi: true },
  { shape: { length: 3.4, width: 1.48, height: 1.75, hood: 0.55, tail: 0.1, waist: 0.95 }, colors: [[238, 238, 234], [196, 208, 196], [222, 190, 170], [120, 170, 200]] },
  { shape: { length: 4.6, width: 1.76, height: 1.45, hood: 1.25, tail: 0.75, waist: 0.88 }, colors: [[240, 240, 238], [176, 180, 184], [40, 42, 46], [150, 30, 34], [40, 66, 120]] },
];

/** A car that points towards +x. */
export function car(m: Mesh, r: Random): void {
  const { shape, colors, taxi } = pick(CARS, r);
  const { length, width, height, hood, tail, waist } = shape;
  const body = tint(Stuff.Lacquer, pick(colors, r));
  const [l, w] = [length / 2, width / 2];
  // The side view, from the back over the roof to the front.
  const loop: P2[] = [[-l, 0.35], [-l, waist], [-l + tail + 0.12, waist + 0.02], [-l + tail + 0.5, height], [l - hood - 0.7, height], [l - hood, waist + 0.02], [l - 0.06, waist - 0.14], [l, 0.35]];
  const narrow = (z: number) => (z > waist + 0.1 ? w * 0.86 : w);
  for (let i = 1; i < loop.length; i++) {
    const [[x0, z0], [x1, z1]] = [loop[i - 1], loop[i]];
    const window = i === 3 || i === 5;
    m.quad(window ? GLASS : body, [[x0, -narrow(z0), z0], [x0, narrow(z0), z0], [x1, narrow(z1), z1], [x1, -narrow(z1), z1]]);
  }
  for (const s of [-1, 1]) {
    m.quad(body, [[-l, s * w, 0.35], [l, s * w, 0.35], [l - 0.06, s * w, waist - 0.14], [-l, s * w, waist]]);
    m.quad(body, [[l - 0.06, s * w, waist - 0.14], [l - hood, s * w, waist + 0.02], [-l + tail + 0.12, s * w, waist + 0.02], [-l, s * w, waist]]);
    m.quad(GLASS, [[-l + tail + 0.12, s * w, waist + 0.02], [l - hood, s * w, waist + 0.02], [l - hood - 0.7, s * w * 0.86, height], [-l + tail + 0.5, s * w * 0.86, height]]);
    m.bar(body, [-0.1, s * w * 1.0, waist], [-0.1, s * w * 0.88, height - 0.03], 0.09);
    for (const x of [-l + 0.75, l - 0.75]) m.at(x, s * (w - 0.02), 0.31, s < 0 ? 0 : Math.PI, () => {
      m.box(RUBBER, -0.2, -0.02, -0.29, 0.2, 0.16, 0.24);
      m.at(0, -0.04, 0, 0, () => { disc(m, RUBBER, 0.31); m.at(0, -0.01, 0, 0, () => disc(m, STEEL, 0.17)); });
    });
    m.box(paint(Stuff.Glow, 236, 236, 224), l - 0.04, s * w * 0.72 - 0.16, 0.6, l + 0.01, s * w * 0.72 + 0.16, 0.74);
    m.box(paint(Stuff.Lacquer, 176, 20, 18), -l - 0.01, s * w * 0.8 - 0.1, 0.7, -l + 0.03, s * w * 0.8 + 0.1, 0.92);
  }
  m.box(WHITE, -l - 0.02, -0.17, 0.5, -l, 0.17, 0.66);
  m.box(WHITE, l, -0.17, 0.42, l + 0.02, 0.17, 0.58);
  if (taxi) m.box(paint(Stuff.Glow, 240, 214, 120), -0.15, -0.28, height, 0.1, 0.28, height + 0.16);
}

/** A delivery van or small truck that points towards +x. */
export function truck(m: Mesh, r: Random): void {
  const cab = paint(Stuff.Lacquer, 238, 238, 236);
  const load = tint(Stuff.Lacquer, pick<Color>([[238, 238, 236], [30, 92, 60], [236, 236, 232], [40, 78, 150]], r));
  m.box(load, -2.6, -1, 0.75, 1.1, 1, 2.85);
  m.box(cab, 1.2, -0.95, 0.4, 2.6, 0.95, 1.2);
  m.quad(GLASS, [[2.6, -0.95, 1.2], [2.6, 0.95, 1.2], [2.25, 0.9, 2.1], [2.25, -0.9, 2.1]]);
  m.box(cab, 1.2, -0.9, 2.05, 2.25, 0.9, 2.12);
  for (const s of [-1, 1]) {
    m.quad(GLASS, [[1.35, s * 0.95, 1.2], [2.6, s * 0.95, 1.2], [2.25, s * 0.9, 2.1], [1.35, s * 0.9, 2.1]]);
    for (const x of [-1.7, 1.8]) m.at(x, s * 0.9, 0.38, s < 0 ? 0 : Math.PI, () => { m.box(RUBBER, -0.25, 0, -0.36, 0.25, 0.2, 0.3); m.at(0, -0.02, 0, 0, () => { disc(m, RUBBER, 0.38); m.at(0, -0.01, 0, 0, () => disc(m, STEEL, 0.2)); }); });
    m.box(paint(Stuff.Glow, 236, 236, 224), 2.58, s * 0.7 - 0.13, 0.6, 2.62, s * 0.7 + 0.13, 0.76);
  }
  m.box(DARK, -2.6, -0.8, 0.5, 2.4, 0.8, 0.76);
}

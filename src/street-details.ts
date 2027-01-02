import { FLYERS, LARGE, partOf, type Picture, shapeOf, SMALL } from "./art";
import { Use } from "./handles";
import { COUNTER } from "./counter";
import { type Mesh, type P2, type P3, type Paint, type Region, Stuff } from "./mesh";
import { SIGNS } from "./street-sheet";

/** Smaller things along Japanese streets. Fronts are at y < 0, sizes in metres. */

type Random = () => number;
type Color = readonly [number, number, number];
const paint = (stuff: number, r: number, g: number, b: number): Paint => ({ stuff, color: [r, g, b] });
const pick = <T>(list: readonly T[], r: Random): T => list[Math.floor(r() * list.length)];
const STEEL = paint(Stuff.Steel, 158, 162, 166);
const DARK = paint(Stuff.Plain, 44, 46, 50);
const BLACK = paint(Stuff.Plain, 24, 25, 27);
const WHITE = paint(Stuff.Lacquer, 232, 232, 228);
const PICTURE = paint(Stuff.Cutout, 255, 255, 255);
const PRINT = paint(Stuff.Art, 255, 255, 255);
const [BILLS, SMALLER] = [Object.values(LARGE), Object.values(SMALL)];

const around = ([a, b, c, d]: Region): [P2, P2, P2, P2] => [[a, b], [c, b], [c, d], [a, d]];
/** A picture that hangs in the x-z plane at `y`, seen from y < 0, or from the other side when `s` is 1. */
const picture = (m: Mesh, region: Region, x: number, y: number, z: number, wide: number, tall: number, color: Paint = PICTURE, s = -1, extra = 0) =>
  m.quad(color, [[x + (s * wide) / 2, y, z - tall / 2], [x - (s * wide) / 2, y, z - tall / 2], [x - (s * wide) / 2, y, z + tall / 2], [x + (s * wide) / 2, y, z + tall / 2]], around(region), undefined, extra);
/** A poster around x and z, as high as its shape asks for. `light` is how much of that comes through it at night. */
export const print = (m: Mesh, one: Picture, x: number, y: number, z: number, wide: number, light = 0, s = -1): void =>
  picture(m, one.region, x, y, z, wide, wide * shapeOf(one), PRINT, s, light);
/** A round disc in the x-z plane at `y`, seen from y < 0. */
const disc = (m: Mesh, color: Paint, x: number, y: number, z: number, r: number, sides = 14) => {
  const at = (i: number): P3 => [x + Math.cos((i / sides) * 2 * Math.PI) * r, y, z + Math.sin((i / sides) * 2 * Math.PI) * r];
  const on = (i: number): P2 => [Math.cos((i / sides) * 2 * Math.PI), Math.sin((i / sides) * 2 * Math.PI)];
  for (let i = 0; i < sides; i += 2) m.quad(color, [[x, y, z], at(i), at(i + 1), at(i + 2)], [[0, 0], on(i), on(i + 1), on(i + 2)]);
};

// ---- Poles and signs ------------------------------------------------------

const SIGN_SIZES: Record<string, [wide: number, tall: number]> = { stop: [0.82, 0.82], oneWay: [0.9, 0.45], crossing: [0.8, 0.8], hydrant: [0.6, 0.6] };
export type RoadSign = "stop" | "thirty" | "forty" | "noEntry" | "noParking" | "crossing" | "oneWay" | "walkers";

/** Official signs on a steel tube, one above the other. They face -y. */
export function signPost(m: Mesh, signs: RoadSign[], tall = 2.9): void {
  m.round(STEEL, 0, 0, [[0.038, 0], [0.038, tall + 0.35]], 8);
  m.round(STEEL, 0, 0, [[0.045, tall + 0.35], [0, tall + 0.39]], 8);
  let z = tall;
  for (const name of signs) {
    const [w, h] = SIGN_SIZES[name] ?? [0.62, 0.62];
    picture(m, SIGNS[name], 0, -0.062, z, w, h);
    // The grey back of the plate.
    picture(m, SIGNS[name], 0, -0.052, z, w, h, paint(Stuff.Cutout, 120, 122, 126));
    for (const dz of [-h * 0.22, h * 0.22]) m.box(STEEL, -0.06, -0.05, z + dz - 0.02, 0.06, 0.045, z + dz + 0.02, true);
    z -= h * 0.5 + 0.36;
  }
}

/** The red round sign beside a hydrant, with an advertisement below that pays for it. */
export function hydrantSign(m: Mesh, ad: number): void {
  m.round(paint(Stuff.Steel, 188, 40, 34), 0, 0, [[0.045, 0], [0.04, 3.3]], 8);
  for (const s of [-1, 1]) {
    picture(m, SIGNS.hydrant, 0, s * 0.055, 2.95, 0.62, 0.62, PICTURE, s);
    picture(m, SIGNS.poleAds[ad % 4], 0, s * 0.05, 2.15, 0.48, 0.86, PICTURE, s);
  }
}

/** Orange post with one or two round mirrors, for corners that nobody can see around. */
export function curveMirror(m: Mesh, two: boolean): void {
  const orange = paint(Stuff.Lacquer, 226, 98, 30);
  m.round(orange, 0, 0, [[0.05, 0], [0.045, 2.9]], 9);
  for (const s of two ? [-1, 1] : [0]) {
    m.at(s * 0.36, -0.1, 2.75, s * 0.7, () => {
      m.bar(orange, [0, 0.12, 0], [0, 0.02, 0], 0.05);
      disc(m, orange, 0, 0.004, 0, 0.36);
      disc(m, paint(Stuff.Mirror, 255, 255, 255), 0, -0.012, 0, 0.315);
      // A small roof against the rain.
      m.quad(orange, [[-0.24, -0.16, 0.30], [0.24, -0.16, 0.30], [0.26, 0.02, 0.36], [-0.26, 0.02, 0.36]]);
    });
  }
  picture(m, SIGNS.notices[2], 0, -0.055, 1.75, 0.2, 0.3);
}

/** Red post box with two slots. */
export function postBox(m: Mesh): void {
  const red = paint(Stuff.Lacquer, 196, 28, 24);
  m.box(DARK, -0.17, -0.13, 0, 0.17, 0.13, 0.42);
  m.box(red, -0.25, -0.21, 0.42, 0.25, 0.21, 1.27);
  m.quad(red, [[-0.27, -0.24, 1.27], [0.27, -0.24, 1.27], [0.24, 0.0, 1.38], [-0.24, 0.0, 1.38]]);
  m.quad(red, [[-0.24, 0.0, 1.38], [0.24, 0.0, 1.38], [0.27, 0.23, 1.27], [-0.27, 0.23, 1.27]]);
  for (const x of [-0.12, 0.12]) m.wall(BLACK, [x - 0.095, -0.216], [x + 0.095, -0.216], 1.1, 1.15);
  m.wall(paint(Stuff.Plain, 238, 238, 234), [-0.2, -0.214], [0.2, -0.214], 0.62, 0.9);
  // The sign of the post: two bars and a stem.
  for (const [x0, z0, x1, z1] of [[-0.07, 1.025, 0.07, 1.045], [-0.07, 0.99, 0.07, 1.008], [-0.01, 0.925, 0.01, 0.99]]) m.wall(WHITE, [x0, -0.217], [x1, -0.217], z0, z1);
  for (let i = 0; i < 4; i++) m.wall(paint(Stuff.Plain, 120, 122, 126), [-0.17, -0.216], [0.17, -0.216], 0.66 + i * 0.055, 0.675 + i * 0.055);
}

/** A box for cables under the pavement, where there are no poles. */
export function cabinet(m: Mesh, r: Random): void {
  const color = pick([paint(Stuff.Steel, 176, 168, 146), paint(Stuff.Steel, 120, 128, 112), paint(Stuff.Steel, 150, 146, 138)], r);
  const wide = r() < 0.5 ? 1.1 : 0.7;
  m.box(paint(Stuff.Concrete, 150, 148, 142), -wide / 2 - 0.05, -0.27, 0, wide / 2 + 0.05, 0.27, 0.14);
  m.box(color, -wide / 2, -0.225, 0.14, wide / 2, 0.225, 1.42);
  m.box(color, -wide / 2 - 0.025, -0.25, 1.42, wide / 2 + 0.025, 0.25, 1.47, true);
  // Doors, slits, a lock and a warning.
  m.wall(BLACK, [-0.006, -0.228], [0.006, -0.228], 0.18, 1.38);
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) m.wall(BLACK, [s * wide * 0.25 - 0.11, -0.228], [s * wide * 0.25 + 0.11, -0.228], 1.16 + i * 0.04, 1.178 + i * 0.04);
  m.wall(BLACK, [0.03, -0.23], [0.07, -0.23], 0.78, 0.9);
  picture(m, pick(SIGNS.notices, r), -wide * 0.25, -0.229, 0.86, 0.17, 0.25);
}

/** A phone box, as they still stand at stations and parks: clear panes, a green phone, and light at night. One goes in at y < 0. */
export function phoneBox(m: Mesh): void {
  const [frame, green, dark] = [paint(Stuff.Steel, 198, 200, 196), paint(Stuff.Lacquer, 58, 150, 82), paint(Stuff.Lacquer, 30, 84, 48)];
  const w = 0.45;
  m.box(paint(Stuff.Concrete, 160, 158, 152), -w - 0.04, -w - 0.04, 0, w + 0.04, w + 0.04, 0.09);
  for (const x of [-1, 1]) for (const y of [-1, 1]) m.box(frame, x * w - 0.03, y * w - 0.03, 0.09, x * w + 0.03, y * w + 0.03, 2.06);
  m.box(frame, -w - 0.07, -w - 0.07, 2.06, w + 0.07, w + 0.07, 2.32, true);
  m.box(frame, -w, -w, 2.32, w, w, 2.37);
  for (let k = 0; k < 4; k++)
    m.at(0, 0, 0, (k * Math.PI) / 2, () => {
      picture(m, SIGNS.phone, 0, -w - 0.076, 2.19, 0.44, 0.21, paint(Stuff.LitSheet, 255, 255, 255));
      m.box(frame, -w, -w - 0.02, 0.09, w, -w + 0.02, 0.24);
      m.box(frame, -w, -w - 0.012, 0.98, w, -w + 0.012, 1.03, true);
      // Stripes on the panes, so that nobody walks into them.
      for (const z of [1.2, 1.27]) m.box(green, -w, -w - 0.004, z, w, -w + 0.004, z + 0.03, true);
      if (!k) m.box(DARK, w - 0.12, -w - 0.06, 0.9, w - 0.08, -w - 0.02, 1.18, true);
    });
  m.floor(paint(Stuff.Glow, 240, 246, 255), -0.3, -0.12, 0.3, 0.12, 2.052);
  // The phone on its shelf, with a thick book below.
  m.box(frame, -0.34, 0.12, 0.92, 0.34, w - 0.02, 0.95, true);
  m.box(green, -0.17, 0.2, 0.95, 0.17, w - 0.04, 1.42);
  m.wall(DARK, [-0.03, 0.196], [0.14, 0.196], 1.27, 1.36);
  m.wall(STEEL, [-0.03, 0.196], [0.14, 0.196], 1.02, 1.22);
  for (let i = 0; i < 12; i++) m.wall(WHITE, [-0.015 + (i % 3) * 0.05, 0.193], [0.02 + (i % 3) * 0.05, 0.193], 1.035 + Math.floor(i / 3) * 0.045, 1.065 + Math.floor(i / 3) * 0.045);
  m.tube(dark, [[-0.115, 0.17, 1.02], [-0.115, 0.13, 1.18], [-0.115, 0.17, 1.36]], 0.05, 0.05);
  m.tube(BLACK, [[-0.115, 0.16, 1.02], [-0.2, 0.08, 0.8], [-0.17, 0.24, 0.97]], 0.014, 0.014, 5);
  m.box(paint(Stuff.Plain, 226, 190, 60), -0.12, 0.16, 0.95, 0.12, 0.19, 0.99, true);
  m.lamp(0, -0.7, [0.84, 0.94, 1], 4.5, 0.5);
}

/** A meter for the cars that park at the kerb. Drivers read it from y < 0. */
export function parkingMeter(m: Mesh): void {
  const shell = paint(Stuff.Lacquer, 138, 145, 152);
  m.round(STEEL, 0, 0, [[0.09, 0], [0.09, 0.03], [0.04, 0.05], [0.038, 1.02]], 10);
  m.box(shell, -0.14, -0.09, 1, 0.14, 0.09, 1.42, true);
  m.quad(shell, [[-0.14, -0.09, 1.42], [0.14, -0.09, 1.42], [0.11, 0, 1.5], [-0.11, 0, 1.5]]);
  m.quad(shell, [[-0.11, 0, 1.5], [0.11, 0, 1.5], [0.14, 0.09, 1.42], [-0.14, 0.09, 1.42]]);
  for (const s of [-1, 1]) m.quad(shell, [[s * 0.14, -0.09, 1.42], [s * 0.14, 0.09, 1.42], [s * 0.11, 0, 1.5], [s * 0.11, 0, 1.5]]);
  m.wall(BLACK, [-0.1, -0.093], [0.1, -0.093], 1.28, 1.39);
  m.wall(paint(Stuff.Glow, 90, 200, 120), [-0.05, -0.096], [0.03, -0.096], 1.31, 1.35);
  picture(m, SIGNS.meter, 0, -0.094, 1.19, 0.22, 0.11);
  m.wall(BLACK, [-0.03, -0.093], [0.03, -0.093], 1.05, 1.07);
  picture(m, SIGNS.meter, 0, 0.094, 1.2, 0.22, 0.11);
}

export function busStop(m: Mesh): void {
  m.round(paint(Stuff.Concrete, 160, 158, 152), 0, 0, [[0.27, 0], [0.24, 0.13], [0, 0.14]], 14);
  m.round(STEEL, 0, 0, [[0.03, 0.1], [0.03, 2.5]], 8);
  for (const s of [-1, 1]) {
    picture(m, SIGNS.busStop, 0, s * 0.035, 2.28, 0.52, 0.52, PICTURE, s);
    picture(m, SIGNS.timetable, 0, s * 0.035, 1.42, 0.44, 0.62, PICTURE, s);
  }
  m.box(STEEL, -0.24, -0.03, 1.08, 0.24, 0.03, 1.11, true);
}

/** A roof for those who wait for a bus, with frosted panes, a bench and a poster that is lit at night. The street is at y < 0. */
export function busShelter(m: Mesh, r: Random): void {
  const metal = paint(Stuff.Steel, 92, 98, 102);
  for (const x of [-1.85, 0, 1.85]) m.box(metal, x - 0.04, 0.5, 0, x + 0.04, 0.58, 2.44);
  m.box(metal, -2.05, -0.8, 2.48, 2.05, 0.7, 2.58, true);
  m.box(paint(Stuff.Plain, 216, 220, 222), -2, -0.76, 2.44, 2, 0.66, 2.48, true);
  for (const x of [-0.925, 0.925]) {
    m.box(paint(Stuff.Glass, 158, 178, 182), x - 0.82, 0.53, 0.3, x + 0.82, 0.55, 2.2, true);
    for (const z of [0.27, 2.2]) m.box(metal, x - 0.88, 0.51, z, x + 0.88, 0.57, z + 0.04, true);
  }
  // An advertisement stands at the end, across the pavement, lit from inside.
  m.box(metal, 1.74, -0.74, 0.12, 1.9, 0.5, 2.36, true);
  for (const s of [-1, 1]) m.at(1.82, -0.12, 0, (s * Math.PI) / 2, () => print(m, pick(BILLS, r), 0, -0.085, 1.26, 1.14, 0.95));
  const wood = paint(Stuff.Boards, 158, 116, 78);
  for (const y of [0.14, 0.29]) m.box(wood, -1.6, y, 0.42, 1.2, y + 0.13, 0.46, true);
  for (const x of [-1.4, -0.2, 1]) m.box(metal, x - 0.03, 0.18, 0, x + 0.03, 0.4, 0.42);
  for (const x of [-0.9, 0.7]) m.floor(paint(Stuff.Glow, 235, 244, 255), x - 0.5, -0.14, x + 0.5, -0.06, 2.436);
  m.lamp(0, -0.2, [0.84, 0.94, 1], 6, 0.6);
}

/** A bench with wooden slats on legs of cast iron. One sits on it looking towards y < 0. */
export function bench(m: Mesh, wide: number): void {
  m.handle(Use.bench, 0, -0.02);
  const [wood, iron] = [paint(Stuff.Boards, 156, 108, 70), paint(Stuff.Steel, 48, 54, 52)];
  for (const x of [0.18 - wide / 2, wide / 2 - 0.18]) {
    m.box(iron, x - 0.03, -0.23, 0, x + 0.03, -0.17, 0.4);
    m.box(iron, x - 0.03, 0.16, 0, x + 0.03, 0.22, 0.4);
    m.box(iron, x - 0.03, -0.25, 0.38, x + 0.03, 0.24, 0.42, true);
    m.bar(iron, [x, 0.2, 0.4], [x, 0.34, 0.86], 0.045);
    m.bar(iron, [x, -0.21, 0.4], [x, -0.21, 0.63], 0.035);
    m.bar(iron, [x, -0.24, 0.63], [x, 0.26, 0.63], 0.045);
  }
  for (let i = 0; i < 4; i++) m.box(wood, -wide / 2, i * 0.118 - 0.25, 0.42, wide / 2, i * 0.118 - 0.148, 0.455, true);
  for (let i = 0; i < 3; i++) m.box(wood, -wide / 2, 0.215 + i * 0.036, 0.54 + i * 0.118, wide / 2, 0.24 + i * 0.036, 0.64 + i * 0.118, true);
}

/** The low, warm lamp of a park. */
export function gardenLamp(m: Mesh): void {
  const iron = paint(Stuff.Steel, 48, 54, 52);
  m.round(iron, 0, 0, [[0.16, 0], [0.15, 0.2], [0.075, 0.3], [0.05, 3.1]], 10);
  for (const [z, w] of [[0.95, 0.075], [2.8, 0.08]]) m.round(iron, 0, 0, [[w, z], [w, z + 0.05]], 10);
  m.round(iron, 0, 0, [[0.05, 3.08], [0.15, 3.17], [0.15, 3.21]], 10);
  m.round(paint(Stuff.Glow, 255, 230, 186), 0, 0, [[0.13, 3.21], [0.2, 3.34], [0.2, 3.46], [0.14, 3.6]], 12);
  m.round(iron, 0, 0, [[0.23, 3.58], [0.12, 3.69], [0, 3.74]], 12);
  m.lamp(0, -0.8, [1, 0.78, 0.5], 12, 0.7);
}

/** A lantern of granite, as they stand along the way to a shrine. */
export function stoneLantern(m: Mesh): void {
  const stone = paint(Stuff.Concrete, 158, 154, 142);
  m.box(stone, -0.28, -0.28, -0.05, 0.28, 0.28, 0.16);
  m.box(stone, -0.21, -0.21, 0.16, 0.21, 0.21, 0.26);
  m.round(stone, 0, 0, [[0.13, 0.26], [0.115, 0.6], [0.13, 1.02]], 8);
  m.round(stone, 0, 0, [[0.14, 1.0], [0.27, 1.12], [0.27, 1.2], [0, 1.205]], 6);
  // The house of the light, with a window on every side.
  m.box(paint(Stuff.Glow, 255, 214, 150), -0.125, -0.125, 1.2, 0.125, 0.125, 1.5);
  for (const x of [-0.14, 0.14]) for (const y of [-0.14, 0.14]) m.box(stone, x - 0.04, y - 0.04, 1.2, x + 0.04, y + 0.04, 1.5);
  m.box(stone, -0.18, -0.18, 1.48, 0.18, 0.18, 1.55, true);
  // Its roof turns up at the corners.
  const [low, high] = [1.55, 1.82];
  for (let i = 0; i < 4; i++)
    m.at(0, 0, 0, (i * Math.PI) / 2, () => {
      m.quad(stone, [[-0.33, -0.33, low + 0.07], [0, -0.31, low], [0, -0.07, high], [-0.07, -0.07, high]]);
      m.quad(stone, [[0, -0.31, low], [0.33, -0.33, low + 0.07], [0.07, -0.07, high], [0, -0.07, high]]);
      m.quad(stone, [[0.33, -0.33, low + 0.07], [0, -0.31, low], [0, 0, low + 0.02], [0.1, -0.1, low + 0.02]]);
      m.quad(stone, [[0, -0.31, low], [-0.33, -0.33, low + 0.07], [-0.1, -0.1, low + 0.02], [0, 0, low + 0.02]]);
    });
  m.round(stone, 0, 0, [[0.09, 1.8], [0.05, 1.86], [0.085, 1.93], [0.06, 2.0], [0, 2.06]], 8);
  m.lamp(0, -0.7, [1, 0.72, 0.4], 6, 0.55);
}

/** A dancer of bronze on a block of granite. */
export function statue(m: Mesh, r: Random): void {
  const [granite, bronze] = [paint(Stuff.Concrete, 150, 144, 136), paint(Stuff.Lacquer, 86, 78, 58)];
  m.box(granite, -0.56, -0.56, 0, 0.56, 0.56, 0.16);
  m.box(granite, -0.4, -0.4, 0.16, 0.4, 0.4, 0.98);
  m.box(bronze, -0.2, -0.415, 0.52, 0.2, -0.4, 0.74, true);
  m.at(0, 0, 0.98, (r() - 0.5) * 1.4, () => {
    const s = r() < 0.5 ? 1 : -1;
    m.round(bronze, 0, 0, [[0.3, 0], [0.28, 0.05], [0, 0.06]], 12);
    m.tube(bronze, [[s * 0.03, 0, 0.02], [s * 0.05, -0.02, 0.3], [s * 0.06, 0, 0.7]], 0.045, 0.085);
    m.tube(bronze, [[-s * 0.3, 0.22, 0.2], [-s * 0.17, 0.05, 0.42], [-s * 0.06, 0, 0.72]], 0.035, 0.085);
    // Her skirt, waist, shoulders and head.
    m.round(bronze, 0, 0, [[0.27, 0.46], [0.235, 0.62], [0.17, 0.82], [0.105, 1.0], [0.125, 1.16], [0.15, 1.26], [0.12, 1.34], [0.045, 1.38], [0.042, 1.46], [0.075, 1.5], [0.095, 1.58], [0.08, 1.67], [0, 1.72]], 14);
    m.round(bronze, 0, 0.1, [[0, 1.55], [0.05, 1.59], [0.05, 1.65], [0, 1.69]], 8);
    m.tube(bronze, [[s * 0.13, 0, 1.3], [s * 0.36, -0.06, 1.46], [s * 0.3, -0.12, 1.78]], 0.042, 0.022);
    m.tube(bronze, [[-s * 0.13, 0, 1.3], [-s * 0.38, -0.1, 1.2], [-s * 0.62, -0.18, 1.34]], 0.042, 0.022);
  });
}

/** A bicycle for errands, with a basket. It stands along x, leaning on its stand. */
export function bicycle(m: Mesh, r: Random): void {
  const color = pick<Color>([[150, 152, 156], [36, 38, 44], [120, 26, 30], [44, 74, 120], [196, 190, 176], [60, 92, 74], [214, 214, 210]], r);
  const [a, b, c, d] = SIGNS.bicycle;
  const lean = 0.05;
  // The side view, seen from both sides.
  m.quad({ stuff: Stuff.Cutout, color: [...color] }, [[-0.92, 0, 0], [0.91, 0, 0], [0.91, lean, 1.143], [-0.92, lean, 1.143]], [[a, b], [c, b], [c, d], [a, d]]);
  // Saddle, handlebar with grips, basket, light, pedals.
  m.box(BLACK, -0.30, lean - 0.09, 0.86, -0.04, lean + 0.09, 0.93, true);
  m.bar(STEEL, [0.34, lean - 0.25, 1.05], [0.34, lean + 0.25, 1.05], 0.025);
  for (const s of [-1, 1]) {
    m.bar(STEEL, [0.34, lean + s * 0.25, 1.05], [0.19, lean + s * 0.27, 1.03], 0.025);
    m.bar(BLACK, [0.21, lean + s * 0.27, 1.03], [0.08, lean + s * 0.27, 1.01], 0.035);
    m.bar(BLACK, [-0.06, s * 0.07, 0.34 + s * 0.12], [-0.06, s * 0.19, 0.34 + s * 0.12], 0.05);
  }
  const wire = paint(Stuff.Steel, 120, 122, 126);
  for (const z of [0.74, 0.86, 0.98])
    for (const [p, q] of [[[0.46, -0.14], [0.76, -0.17]], [[0.76, -0.17], [0.76, 0.17]], [[0.76, 0.17], [0.46, 0.14]], [[0.46, 0.14], [0.46, -0.14]]] as [P2, P2][]) m.string(wire, [p[0], p[1] + lean, z], [q[0], q[1] + lean, z], z > 0.9 ? 0.02 : 0.01);
  for (const [x, y] of [[0.46, -0.14], [0.61, -0.155], [0.76, -0.17], [0.76, 0], [0.76, 0.17], [0.61, 0.155], [0.46, 0.14], [0.46, 0]]) m.string(wire, [x, y + lean, 0.72], [x, y + lean, 0.98], 0.01);
  m.floor(wire, 0.47, lean - 0.13, 0.74, lean + 0.13, 0.725);
  m.box(paint(Stuff.Plain, 190, 30, 26), -0.94, lean - 0.03, 0.55, -0.92, lean + 0.03, 0.61, true);
  // Some carry a child behind.
  if (r() < 0.22) {
    const seat = paint(Stuff.Plain, 40, 42, 46);
    m.box(seat, -0.86, lean - 0.17, 0.74, -0.5, lean + 0.17, 0.82, true);
    m.box(seat, -0.9, lean - 0.19, 0.78, -0.84, lean + 0.19, 1.3, true);
    for (const s of [-1, 1]) m.box(seat, -0.86, lean + s * 0.18 - 0.02, 0.8, -0.52, lean + s * 0.18 + 0.02, 1.02, true);
  }
}

// ---- Kerbside -------------------------------------------------------------

/** White steel band on posts, the usual guard along roads. */
export function beamRail(m: Mesh, length: number): void {
  const band = paint(Stuff.Steel, 226, 226, 222);
  const profile: P2[] = [[0, 0.46], [-0.05, 0.50], [-0.05, 0.56], [-0.005, 0.61], [-0.05, 0.66], [-0.05, 0.72], [0, 0.76]];
  for (let i = 1; i < profile.length; i++) {
    const [[y0, z0], [y1, z1]] = [profile[i - 1], profile[i]];
    m.quad(band, [[0, y0, z0], [length, y0, z0], [length, y1, z1], [0, y1, z1]]);
  }
  const count = Math.max(1, Math.round(length / 2));
  for (let i = 0; i <= count; i++) {
    m.post(paint(Stuff.Steel, 214, 214, 210), (length * i) / count, 0.07, 0, 0.8, 0.055, 8);
    m.round(paint(Stuff.Steel, 214, 214, 210), (length * i) / count, 0.07, [[0.055, 0.8], [0, 0.83]], 8);
  }
  for (const x of [0, length]) m.round(band, x, 0.02, [[0.075, 0.47], [0.085, 0.61], [0.075, 0.75]], 8);
}

export function bollard(m: Mesh, kind: number): void {
  if (kind < 0.5) {
    // Orange rubber with silver bands.
    const orange = paint(Stuff.Plain, 224, 92, 32);
    m.round(orange, 0, 0, [[0.11, 0], [0.11, 0.03], [0.045, 0.05], [0.042, 0.78], [0.02, 0.82], [0, 0.82]], 9);
    for (const z of [0.5, 0.64]) m.round(paint(Stuff.Glow, 190, 192, 196), 0, 0, [[0.047, z], [0.047, z + 0.07]], 9);
  } else {
    m.round(paint(Stuff.Concrete, 150, 146, 138), 0, 0, [[0.115, 0], [0.105, 0.68], [0.08, 0.76], [0, 0.79]], 10);
    m.round(DARK, 0, 0, [[0.113, 0.55], [0.112, 0.6]], 10);
  }
}

/** Steps of concrete in front of a door whose floor, at 0, is `rise` metres over the street. */
export function doorSteps(m: Mesh, rise: number, wide: number): void {
  const concrete = paint(Stuff.Concrete, 156, 153, 146);
  const count = Math.ceil(rise / 0.17);
  // The highest one is as high as the floor, and they reach a little into the street.
  for (let i = 0, from = 0.04; i < count; i++) {
    const to = -0.34 - i * 0.29;
    m.box(concrete, -wide / 2, to, -rise - 0.3, wide / 2, from, (-i * rise) / count);
    from = to;
  }
}

export function cone(m: Mesh): void {
  const red = paint(Stuff.Plain, 222, 58, 32);
  m.box(red, -0.19, -0.19, 0, 0.19, 0.19, 0.03);
  m.round(red, 0, 0, [[0.14, 0.03], [0.095, 0.28]], 10);
  m.round(paint(Stuff.Plain, 236, 236, 232), 0, 0, [[0.095, 0.28], [0.065, 0.46]], 10);
  m.round(red, 0, 0, [[0.065, 0.46], [0.025, 0.7], [0, 0.7]], 10);
}

/** Two cones with a striped bar between them. */
export function coneBar(m: Mesh, length: number): void {
  for (const x of [0, length]) m.at(x, 0, 0, 0, () => cone(m));
  const parts = Math.round(length / 0.2);
  for (let i = 0; i < parts; i++) m.bar(i % 2 ? paint(Stuff.Plain, 236, 190, 40) : BLACK, [(length * i) / parts, 0, 0.6], [(length * (i + 1)) / parts, 0, 0.6], 0.035);
}

/** For cans and bottles, always next to the drinks machines. */
export function recycleBin(m: Mesh): void {
  m.handle(Use.bin, 0, -0.25);
  m.box(paint(Stuff.Plain, 196, 200, 204), -0.24, -0.24, 0, 0.24, 0.14, 0.92);
  m.box(paint(Stuff.Plain, 42, 96, 158), -0.25, -0.25, 0.92, 0.25, 0.15, 1.02);
  for (const x of [-0.11, 0.11]) disc(m, BLACK, x, -0.246, 0.79, 0.062, 10);
  m.wall(paint(Stuff.Counter, 255, 255, 255), [-0.2, -0.244], [0.2, -0.244], 0.36, 0.62, COUNTER.bin);
}

/** Goods outside a shop, on a sloping stand or in crates above each other. */
export function goods(m: Mesh, r: Random, stand = r() < 0.5): void {
  const crate = pick([paint(Stuff.Plain, 196, 158, 40), paint(Stuff.Plain, 60, 98, 160), paint(Stuff.Boards, 172, 136, 92), paint(Stuff.Plain, 188, 52, 44)], r);
  if (stand) {
    for (let i = 0; i < 3; i++) {
      const [y, z] = [-0.62 + i * 0.3, 0.42 + i * 0.2];
      m.box(crate, -0.75, y, z - 0.12, 0.75, y + 0.3, z, true);
      m.quad(paint(Stuff.Goods, 255, 255, 255), [[-0.72, y + 0.02, z + 0.02], [0.72, y + 0.02, z + 0.02], [0.72, y + 0.28, z + 0.15], [-0.72, y + 0.28, z + 0.15]], [[0, i], [1.44, i], [1.44, i + 0.38], [0, i + 0.38]]);
      m.wall(paint(Stuff.Goods, 255, 255, 255), [-0.72, y + 0.02], [0.72, y + 0.02], z, z + 0.1, [3, i * 3, 4.44, i * 3 + 0.19]);
    }
    for (const x of [-0.7, 0.7]) for (const y of [-0.55, 0.2]) m.bar(STEEL, [x, y, 0], [x, y, 0.5], 0.03);
  } else {
    const count = 2 + Math.floor(r() * 3);
    for (let i = 0; i < count; i++) m.at((r() - 0.5) * 0.06, (r() - 0.5) * 0.05, i * 0.31, (r() - 0.5) * 0.12, () => {
      m.box(crate, -0.27, -0.19, 0, 0.27, 0.19, 0.29, true);
      for (const z of [0.06, 0.16]) m.wall(BLACK, [-0.2, -0.193], [0.2, -0.193], z, z + 0.045);
    });
  }
}

/** Lamp of a shopping street: slim and dark, with a flag. */
export function shoppingLamp(m: Mesh): void {
  const metal = paint(Stuff.Steel, 58, 62, 60);
  m.round(metal, 0, 0, [[0.13, 0], [0.12, 0.35], [0.065, 0.42], [0.055, 4.7]], 10);
  for (const [z, w] of [[0.36, 0.14], [1.0, 0.075], [4.2, 0.075]]) m.round(metal, 0, 0, [[w, z], [w, z + 0.06]], 10);
  m.bar(metal, [0, 0, 4.6], [0, -0.62, 4.82], 0.05);
  m.round(paint(Stuff.Glow, 255, 238, 204), 0, -0.66, [[0.05, 4.36], [0.17, 4.5], [0.18, 4.66], [0.08, 4.78]], 12);
  m.round(metal, 0, -0.66, [[0.21, 4.76], [0.1, 4.86], [0, 4.92]], 12);
  m.lamp(0, -0.9, [1, 0.78, 0.5], 13, 0.6);
  // The whole street has the same flag, printed on both sides.
  for (const z of [3.75, 2.81]) m.bar(metal, [0, 0, z], [0.72, 0, z], 0.025);
  for (const s of [-1, 1]) print(m, SMALL.blossom, 0.38, s * 0.008, 3.28, 0.64, -0.02, s);
}

// ---- On walls -------------------------------------------------------------

/** Rain pipe from the roof, with brackets. The wall is at y = 0. */
export function downPipe(m: Mesh, top: number, dark: boolean): void {
  const pipe = dark ? paint(Stuff.Steel, 84, 72, 62) : paint(Stuff.Steel, 178, 176, 168);
  m.round(pipe, 0, -0.075, [[0.045, 0.12], [0.045, top]], 7);
  m.bar(pipe, [0, -0.075, 0.14], [0, -0.2, 0.04], 0.08);
  for (let z = 0.8; z < top - 0.4; z += 1.8) m.box(DARK, -0.055, -0.13, z, 0.055, 0, z + 0.03, true);
}

/** Meters for electricity and gas, with their pipes. */
export function meters(m: Mesh, r: Random): void {
  const pipe = paint(Stuff.Steel, 196, 190, 176);
  m.box(paint(Stuff.Plain, 206, 204, 196), -0.09, -0.13, 1.62, 0.09, 0, 1.94, true);
  disc(m, paint(Stuff.Mirror, 255, 255, 255), 0, -0.134, 1.82, 0.066, 10);
  m.bar(DARK, [0, -0.05, 1.94], [0, -0.05, 3.1], 0.028);
  if (r() < 0.75) {
    m.box(paint(Stuff.Steel, 222, 220, 212), 0.3, -0.2, 0.62, 0.58, -0.03, 0.9, true);
    m.wall(BLACK, [0.36, -0.204], [0.52, -0.204], 0.78, 0.84);
    for (const x of [0.36, 0.52]) m.bar(pipe, [x, -0.11, x < 0.4 ? 0 : 0.9], [x, -0.11, x < 0.4 ? 0.62 : 1.2], 0.035);
    m.bar(pipe, [0.52, -0.11, 1.2], [0.52, 0.02, 1.2], 0.035);
  }
}

/** Shining duct that takes the smoke of a kitchen up to the roof. */
export function kitchenDuct(m: Mesh, top: number): void {
  const tin = paint(Stuff.Steel, 176, 180, 184);
  m.bar(tin, [0, 0.05, 2.7], [0, -0.32, 2.7], 0.3);
  m.round(tin, 0, -0.3, [[0.17, 2.55], [0.17, top]], 10);
  for (let z = 3.4; z < top; z += 1.2) m.round(tin, 0, -0.3, [[0.185, z], [0.185, z + 0.05]], 10);
  m.round(tin, 0, -0.3, [[0.24, top], [0.28, top + 0.1], [0, top + 0.24]], 10);
}

/** A lamp over a door or on a garden wall. */
export function wallLamp(m: Mesh, z: number): void {
  m.box(DARK, -0.05, -0.05, z, 0.05, 0, z + 0.16, true);
  m.round(paint(Stuff.Glow, 255, 226, 176), 0, -0.12, [[0.05, z - 0.02], [0.075, z + 0.06], [0.05, z + 0.14]], 9);
  m.lamp(0, -0.5, [1, 0.74, 0.44], 4.5, 0.4);
}

/** The plate with the name of the quarter, on a wall or a pole. */
export const addressPlate = (m: Mesh, z: number, y = -0.012): void => picture(m, SIGNS.address, 0, y, z, 0.17, 0.34);
/** Some posters side by side on a wall, in the size in which most are printed. Now and then there is a notice among them. */
export function posters(m: Mesh, r: Random, count: number): void {
  const first = Math.floor(r() * SMALLER.length);
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * 0.55;
    if (r() < 0.15) picture(m, pick(SIGNS.notices, r), x, -0.012, 1.58, 0.49, 0.728);
    else print(m, SMALLER[(first + i * 7) % SMALLER.length], x, -0.012, 1.58, 0.515);
  }
}
/** One in a window, stuck to the glass from inside, so that the light of the shop comes through. */
export const windowPoster = (m: Mesh, one: Picture, z: number, wide: number): void => print(m, one, 0, -0.012, z, wide, 0.3);
/** One with lamps behind it in a frame of metal, as they hang in passages. `nth` says which. */
export function lightBox(m: Mesh, nth: number): void {
  const one = BILLS[nth % BILLS.length];
  const [wide, z] = [0.86, 1.56];
  const [x, high] = [wide / 2 + 0.05, (wide * shapeOf(one)) / 2 + 0.05];
  m.box(paint(Stuff.Steel, 138, 142, 146), -x, -0.09, z - high, x, 0, z + high, true);
  print(m, one, 0, -0.094, z, wide, 0.8);
  m.lamp(0, -0.6, one.glow, 3.5, 0.3);
}
/** An old one behind glass, in a narrow frame of dark wood. */
export function framed(m: Mesh, one: Picture, z: number, wide: number): void {
  const [x, high] = [wide / 2 + 0.03, (wide * shapeOf(one)) / 2 + 0.03];
  m.box(paint(Stuff.Timber, 62, 40, 27), -x, -0.03, z - high, x, 0, z + high, true);
  print(m, one, 0, -0.034, z, wide);
}
/** The menu of a place to eat with photographs of its dishes: all eight of them, or a row of four. */
export const photoMenu = (m: Mesh, z: number, wide: number, row?: 0 | 1): void => print(m, row === undefined ? FLYERS.dishes : partOf(FLYERS.dishes, [0, row / 2], [1, (row + 1) / 2]), 0, -0.02, z, wide, 0.4);

/** A folding board that stands on the pavement, with the same poster on both sides. */
export function easel(m: Mesh, one: Picture): void {
  const [wood, tall] = [paint(Stuff.Timber, 118, 82, 52), 1.16];
  /** So many metres up along the board at the side `s`, and out from it. */
  const on = (s: number, t: number, out = 0): [y: number, z: number] => [s * (0.27 - 0.21 * t + 0.98 * out), 0.98 * t + 0.21 * out];
  const lay = (s: number, color: Paint, half: number, from: number, to: number, out: number, region: Region) => {
    const [[y0, z0], [y1, z1]] = [on(s, from, out), on(s, to, out)];
    m.quad(color, [[s * half, y0, z0], [-s * half, y0, z0], [-s * half, y1, z1], [s * half, y1, z1]], around(region));
  };
  for (const s of [-1, 1]) {
    for (const x of [-0.325, 0.325]) m.bar(wood, [x, ...on(s, 0)], [x, ...on(s, tall)], 0.036);
    for (const t of [0.17, tall - 0.02]) m.bar(wood, [-0.325, ...on(s, t)], [0.325, ...on(s, t)], 0.036);
    lay(s, wood, 0.32, 0.17, tall, 0, [0, 0, 1, 1]);
    lay(s, PRINT, 0.3, 0.235, 0.235 + 0.6 * shapeOf(one), 0.012, one.region);
  }
}

/** The notice board of a neighbourhood: posters and slips of paper on green felt, below a small roof. */
export function noticeBoard(m: Mesh, r: Random): void {
  const [steel, felt] = [paint(Stuff.Steel, 128, 112, 92), paint(Stuff.Plain, 52, 88, 66)];
  for (const x of [-0.98, 0.98]) m.box(steel, x - 0.03, -0.03, 0, x + 0.03, 0.03, 2.06);
  m.box(steel, -1, -0.045, 0.86, 1, 0.03, 1.94, true);
  m.wall(felt, [-0.94, -0.05], [0.94, -0.05], 0.92, 1.88);
  m.quad(steel, [[-1.08, -0.27, 1.96], [1.08, -0.27, 1.96], [1.08, 0.12, 2.12], [-1.08, 0.12, 2.12]]);
  m.quad(steel, [[-1.08, -0.27, 1.92], [1.08, -0.27, 1.92], [1.08, -0.27, 1.96], [-1.08, -0.27, 1.96]]);
  m.quad(steel, [[-1.08, -0.27, 1.92], [1.08, -0.27, 1.92], [1.08, 0.12, 2.08], [-1.08, 0.12, 2.08]]);
  const first = Math.floor(r() * SMALLER.length);
  for (let i = 0; i < 4; i++) {
    const [x, z] = [-0.69 + i * 0.46 + (r() - 0.5) * 0.03, 1.42 + (r() - 0.5) * 0.14];
    if (r() < 0.3) picture(m, pick(SIGNS.notices, r), x, -0.055, z, 0.4, 0.59);
    else print(m, SMALLER[(first + i * 3) % SMALLER.length], x, -0.055, z, 0.42);
  }
}

/** A long cloth on a wall or a rail, with a cord at each corner. `z` is its middle. */
export function cloth(m: Mesh, one: Picture, z: number, wide: number, y = -0.06): void {
  const [half, high] = [wide / 2, (wide * shapeOf(one)) / 2];
  print(m, one, 0, y, z, wide, -0.012);
  for (const s of [-1, 1]) for (const t of [-1, 1]) m.string(WHITE, [s * half, y, z + t * high], [s * (half + 0.16), y + 0.05, z + t * (high + 0.07)], 0.012);
}
export const poleAd = (m: Mesh, z: number, which: number): void => {
  // Wrapped around the pole.
  m.round({ stuff: Stuff.Cutout, color: [255, 255, 255] }, 0, 0, [[0.166, z], [0.163, z + 1.2]], 10, SIGNS.poleAds[which % 4]);
};
export const poleNumber = (m: Mesh, z: number): void => picture(m, SIGNS.number, 0, -0.17, z, 0.14, 0.28);

import { type Picture, shapeOf } from "./art";
import { Use } from "./handles";
import { CELL, COUNTER } from "./counter";
import { type Light, type Mesh, type P2, type P3, type Paint, type Region, Stuff } from "./mesh";
import { Lamp, lampCode, type Signal } from "./signals";
import { TALL_GLOW, TALL_SIGNS, WIDE_GLOW, WIDE_SIGNS } from "./signs";
import { poleAd, poleNumber, print } from "./street-details";
import { SIGNS } from "./street-sheet";

/** What stands and hangs along Japanese streets. Fronts are at y < 0, sizes in metres. */

const paint = (stuff: number, r: number, g: number, b: number): Paint => ({ stuff, color: [r, g, b] });
type Color = readonly [number, number, number];
const tint = (stuff: number, [r, g, b]: Color): Paint => paint(stuff, r, g, b);
const STEEL = paint(Stuff.Plain, 122, 126, 130);
const DARK = paint(Stuff.Plain, 44, 46, 50);
const WIRE = paint(Stuff.Wire, 28, 28, 30);
const WHITE = paint(Stuff.Plain, 232, 232, 228);
const LAMP = paint(Stuff.Glow, 255, 244, 214);
const SHEET = paint(Stuff.LitSheet, 255, 255, 255);
const CLOTH = paint(Stuff.Flag, 255, 255, 255);
const TILES = paint(Stuff.Tiles, 108, 112, 120);
const TIMBER = paint(Stuff.Plain, 74, 48, 32);

export const LIGHT = { white: [0.84, 0.94, 1], warm: [1, 0.7, 0.38], red: [1, 0.24, 0.1], green: [0.2, 1, 0.7] } satisfies Record<string, Light>;

export type Random = () => number;
const pick = <T>(list: readonly T[], r: Random): T => list[Math.floor(r() * list.length)];

/**
 * A pole as it stands in nearly every street: high voltage on top, transformers, then the lines to the
 * houses and the bundles of the telephone companies. Small parts go into `f`. The street is towards -y.
 */
export function utilityPole(m: Mesh, f: Mesh, r: Random): void {
  const pole = paint(Stuff.Concrete, 182, 178, 170);
  const steel = paint(Stuff.Steel, 150, 154, 158);
  m.round(pole, 0, 0, [[0.165, 0], [0.105, 11]], 10);
  m.round(pole, 0, 0, [[0.105, 11], [0, 11.03]], 10);
  // The top arm, with an insulator for each line.
  m.box(steel, -0.045, -0.78, 10.36, 0.045, 0.78, 10.45, true);
  for (const y of WIRES) f.round(paint(Stuff.Lacquer, 226, 226, 220), 0, y, [[0.03, 10.45], [0.06, 10.5], [0.035, 10.55], [0.055, 10.6], [0.02, 10.66]], 7);
  for (const s of [-1, 1]) f.bar(steel, [0, s * 0.5, 10.38], [0, 0, 9.9], 0.03);
  const has = r();
  if (has < 0.45) {
    // Transformers with ribs to cool them.
    for (const s of has < 0.14 ? [-1, 1] : [1]) {
      const [y, can] = [s * 0.5, paint(Stuff.Steel, 168, 172, 172)];
      m.round(can, 0, y, [[0.05, 8.5], [0.25, 8.54], [0.25, 9.3], [0.27, 9.33], [0.2, 9.42], [0, 9.45]], 12);
      f.box(steel, -0.22, Math.min(0, y), 8.42, 0.22, Math.max(0, y), 8.5, true);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * 2 * Math.PI + 0.2;
        f.at(Math.cos(a) * 0.27, y + Math.sin(a) * 0.27, 8.62, a, () => f.box(can, -0.03, -0.012, 0, 0.035, 0.012, 0.56, true));
      }
      for (const x of [-0.1, 0.1]) {
        f.round(paint(Stuff.Lacquer, 120, 62, 40), x, y, [[0.03, 9.42], [0.045, 9.48], [0.03, 9.53], [0.04, 9.58], [0.012, 9.64]], 6);
        f.string(WIRE, [x, y, 9.62], [x * 0.4, y * 0.9, 10.42], 0.018);
      }
    }
  }
  // The rack for the lines to the houses, and the arm for the telephone.
  for (const z of LOW) f.round(paint(Stuff.Lacquer, 224, 224, 218), 0.02, -0.16, [[0.045, z - 0.05], [0.03, z], [0.045, z + 0.05]], 7);
  f.box(steel, -0.02, -0.18, LOW[2] - 0.12, 0.02, -0.09, LOW[0] + 0.12, true);
  m.bar(steel, [0, 0, PHONE[0].z + 0.02], [0, -0.42, PHONE[0].z + 0.02], 0.05);
  f.round(DARK, 0.28, -0.3, [[0, PHONE[0].z - 0.19], [0.075, PHONE[0].z - 0.17], [0.075, PHONE[0].z - 0.05], [0, PHONE[0].z - 0.04]], 8);
  f.at(-0.75, -0.3, PHONE[1].z - 0.12, 0, () => f.box(DARK, -0.28, -0.07, -0.06, 0.28, 0.07, 0.08, true));
  // Bands, steps to climb, a pipe for the cable that goes into the ground.
  for (const z of [3.1, 5.6, 6.9, 8.4, 9.8]) f.round(steel, 0, 0, [[0.172 - z * 0.0052, z], [0.172 - z * 0.0052, z + 0.045]], 10);
  for (let z = 1.95, i = 0; z < 9.8; z += 0.45, i++) f.bar(steel, [0, 0, z], [i % 2 ? 0.27 : -0.27, 0, z], 0.022);
  if (r() < 0.5) {
    f.bar(paint(Stuff.Steel, 92, 94, 96), [0.06, 0.16, 0], [0.05, 0.13, 5.9], 0.07);
    f.box(paint(Stuff.Steel, 188, 186, 176), -0.13, 0.13, 3.4, 0.13, 0.3, 3.85, true);
  }
  if (r() < 0.55) {
    // A lamp for the lane.
    m.bar(steel, [0, 0, 5.15], [0, -0.85, 5.42], 0.05);
    m.box(paint(Stuff.Steel, 198, 200, 200), -0.1, -1.25, 5.42, 0.1, -0.72, 5.49, true);
    m.floor(LAMP, -0.075, -1.22, 0.075, -0.8, 5.415);
    m.lamp(0, -1, LIGHT.white, 13, 0.62);
  }
  // Yellow and black stripes keep cars off, and firms from around the corner pay for the rest.
  for (let i = 0; i < 6; i++) f.round(i % 2 ? paint(Stuff.Plain, 236, 190, 40) : DARK, 0, 0, [[0.172, 0.35 + i * 0.18], [0.171, 0.53 + i * 0.18]], 10);
  if (r() < 0.42) poleAd(f, 1.75, Math.floor(r() * 4));
  if (r() < 0.6) poleNumber(f, 3.35);
}
/** Where the high lines pass a pole, across the street, and the heights of the others. */
export const WIRES = [-0.66, 0.06, 0.66];
const LOW = [8.05, 7.8, 7.55];
const PHONE = [{ z: 6.35, y: -0.4, thick: 0.055 }, { z: 6.1, y: -0.28, thick: 0.04 }, { z: 5.9, y: -0.16, thick: 0.034 }, { z: 5.72, y: -0.3, thick: 0.026 }];

/** Wires between two pole tops, sagging a little. `across` points away from the street. */
export function wires(m: Mesh, a: P3, b: P3, across: P2): void {
  const hang = (y: number, from: number, sag: number, thick: number) => {
    let last: P3 | undefined;
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const at: P3 = [a[0] + (b[0] - a[0]) * t + across[0] * y, a[1] + (b[1] - a[1]) * t + across[1] * y, a[2] + (b[2] - a[2]) * t + from - sag * 4 * t * (1 - t)];
      if (last) m.string(WIRE, last, at, thick);
      last = at;
    }
  };
  for (const y of WIRES) hang(y, 10.66, 0.42, 0.02);
  LOW.forEach((z, i) => hang(-0.17, z, 0.5 + i * 0.03, 0.022));
  PHONE.forEach(({ z, y, thick }, i) => hang(y, z, 0.55 + i * 0.09, thick));
}

/** A thin line from a pole to a house. */
export function dropWire(m: Mesh, a: P3, b: P3): void {
  let last = a;
  for (let i = 1; i <= 4; i++) {
    const t = i / 4;
    const at: P3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t - 0.35 * 4 * t * (1 - t)];
    m.string(WIRE, last, at, 0.02);
    last = at;
  }
}

export function streetLamp(m: Mesh): void {
  m.round(DARK, 0, 0, [[0.11, 0], [0.06, 7.6]], 8);
  m.bar(DARK, [0, 0, 7.5], [0, -1.8, 8], 0.08);
  m.box(DARK, -0.16, -2.3, 7.98, 0.16, -1.6, 8.08, true);
  m.floor(LAMP, -0.13, -2.25, 0.13, -1.65, 7.97);
  m.lamp(0, -2, LIGHT.white, 19, 0.7);
}

const LENS = paint(Stuff.Signal, 255, 255, 255);
/** One lamp of a traffic light around the origin, in the x-z plane and seen from y < 0, with its hood. */
function lens(m: Mesh, f: Mesh, radius: number, code: number, housing: Paint): void {
  const r = radius;
  m.quad(LENS, [[-r, 0, -r], [r, 0, -r], [r, 0, r], [-r, 0, r]], [[-1, -1], [1, -1], [1, 1], [-1, 1]], undefined, code);
  const on = (i: number): P2 => [Math.cos((i / 6) * Math.PI * 1.2 - 0.3) * r * 1.08, Math.sin((i / 6) * Math.PI * 1.2 - 0.3) * r * 1.08];
  for (let i = 0; i < 6; i++) {
    const [[ax, az], [bx, bz]] = [on(i), on(i + 1)];
    f.quad(housing, [[ax, 0.01, az], [bx, 0.01, bz], [bx, -0.17, bz - 0.03], [ax, -0.17, az - 0.03]]);
  }
}

/**
 * Japanese traffic lights lie on their side: green left, red right. The arm reaches towards -y over the
 * road, lights face -x. The light for people faces -y, across the road. Large junctions have a street
 * lamp on the same pole.
 */
export function trafficLight(m: Mesh, f: Mesh, reach: number, signal: Signal, lamp: boolean): void {
  const pole = paint(Stuff.Steel, 176, 178, 176);
  const housing = paint(Stuff.Steel, 196, 200, 200);
  const top = lamp ? 8.8 : 6.5;
  m.round(pole, 0, 0, [[0.14, 0], [0.13, 1.2], [0.11, 1.25], [0.075, top], [0, top + 0.02]], 10);
  m.bar(pole, [0, 0, 5.75], [0, -reach - 0.2, 5.95], 0.085);
  m.bar(pole, [0, 0, 6.35], [0, -reach * 0.55, 5.9], 0.04);
  // Thin, as those with diodes are, on two short holders.
  const z = 5.45;
  m.box(housing, -0.08, -reach - 0.62, z - 0.2, 0.03, -reach + 0.62, z + 0.2, true);
  for (const s of [-0.4, 0.4]) f.bar(pole, [0, -reach + s, z + 0.18], [0, -reach + s, 5.95], 0.04);
  for (const [y, which] of [[0.4, Lamp.green], [0, Lamp.yellow], [-0.4, Lamp.red]]) m.at(-0.085, -reach + y, z, -Math.PI / 2, () => lens(m, f, 0.15, lampCode(which, signal), housing));
  m.at(-0.02, -0.2, 0, 0, () => walkLight(m, signal));
  f.box(paint(Stuff.Lacquer, 236, 190, 40), -0.09, -0.24, 0.92, 0.09, -0.12, 1.2, true);
  f.at(0, -0.245, 1.0, 0, () => disc(f, paint(Stuff.Lacquer, 190, 30, 26), 0.035));
  f.box(paint(Stuff.Steel, 190, 192, 188), 0.1, -0.16, 1.7, 0.42, 0.1, 2.35, true);
  if (!lamp) return;
  m.bar(pole, [0, 0, top - 0.1], [0, -2.1, top + 0.25], 0.07);
  m.box(DARK, -0.15, -2.7, top + 0.22, 0.15, -2, top + 0.31, true);
  m.floor(LAMP, -0.12, -2.65, 0.12, -2.05, top + 0.215);
  m.lamp(0, -3, LIGHT.white, 18 + reach * 2.4, 0.95);
}

/** The red and the green man, who face -y. Their middle is at the origin. */
export function walkLight(m: Mesh, signal: Signal): void {
  const housing = paint(Stuff.Steel, 190, 194, 194);
  m.box(housing, -0.17, -0.07, 2.52, 0.17, 0.07, 3.22, true);
  for (const [z, which, picture] of [[2.9, Lamp.stop, SIGNS.manStops], [2.56, Lamp.walk, SIGNS.manGoes]] as const) {
    m.quad(LENS, [[-0.14, -0.075, z], [0.14, -0.075, z], [0.14, -0.075, z + 0.28], [-0.14, -0.075, z + 0.28]], corners(picture), undefined, lampCode(which, signal));
    m.box(housing, -0.17, -0.2, z + 0.29, 0.17, -0.07, z + 0.31, true);
  }
}
/** A pole with nothing but the light for people. */
export function walkPole(m: Mesh, signal: Signal): void {
  const pole = paint(Stuff.Steel, 176, 178, 176);
  m.round(pole, 0, 0, [[0.07, 0], [0.05, 3.4], [0, 3.42]], 8);
  m.at(0, -0.12, 0, 0, () => walkLight(m, signal));
}

/** A disc in the x-z plane around the origin, seen from y < 0. */
function disc(m: Mesh, color: Paint, radius: number): void {
  const at = (i: number): P3 => [Math.cos((i * Math.PI) / 8) * radius, 0, Math.sin((i * Math.PI) / 8) * radius];
  for (let i = 0; i < 8; i++) m.quad(color, [[0, 0, 0], at(i * 2), at(i * 2 + 1), at(i * 2 + 2)]);
}

/** Drinks machine: the first thing many visitors notice. */
export function vendingMachine(m: Mesh, r: Random): void {
  m.handle(Use.drinks, 0, -0.4);
  const body = pick<Color>([[204, 28, 26], [232, 232, 228], [28, 84, 172], [236, 236, 232], [30, 104, 80], [36, 40, 48]], r);
  const [color, printed] = [tint(Stuff.Lacquer, body), paint(Stuff.Counter, 255, 255, 255)];
  m.box(DARK, -0.47, -0.33, 0, 0.47, 0.34, 0.07);
  m.box(color, -0.5, -0.36, 0.06, 0.5, 0.36, 1.83);
  const [front, low, high] = [-0.4, 0.84, 0.84 + 3 * CELL.tall];
  const wide = CELL.wide * 5;
  // The door, around the window with three rows of ten.
  for (const s of [-1, 1]) m.box(color, Math.min(s * wide, s * 0.495), front, 0.07, Math.max(s * wide, s * 0.495), -0.36, 1.825, true);
  m.box(color, -wide, front, 0.07, wide, -0.36, low - 0.02, true);
  m.box(color, -wide, front, high + 0.012, wide, -0.36, 1.825, true);
  const first = Math.floor(r() * 40) * 3;
  m.wall(paint(Stuff.Drinks, 255, 255, 255), [-wide, -0.372], [wide, -0.372], low, high, [0, first, 10, first + 3]);
  // Thin rails of metal, and the name over it with a lamp inside.
  for (const z of [low - 0.02, high]) m.box(STEEL, -wide - 0.008, front - 0.006, z, wide + 0.008, -0.36, z + 0.014, true);
  for (const s of [-1, 1]) m.box(STEEL, s * wide - 0.006, front - 0.006, low - 0.02, s * wide + 0.006, -0.36, high, true);
  m.wall(printed, [-wide, front - 0.002], [wide, front - 0.002], high + 0.022, high + 0.108, COUNTER.top, 1);
  m.lamp(0, -0.8, LIGHT.white, 4.5, 0.55);
  // Where the money goes in and the bottle comes out, and a picture between them.
  const plates = [[0.235, 0.42, 0.43, 0.76, COUNTER.money, 0.25], [-0.43, 0.41, 0.2, 0.78, pick(COUNTER.pictures, r), 0.5], [-0.43, 0.13, 0.2, 0.36, COUNTER.flap, 0]] as const;
  for (const [x0, z0, x1, z1, region, light] of plates) {
    m.box(DARK, x0 - 0.008, front - 0.008, z0 - 0.008, x1 + 0.008, front, z1 + 0.008, true);
    m.wall(printed, [x0, front - 0.01], [x1, front - 0.01], z0, z1, region, light);
  }
}

/** The outdoor part of an air conditioner, on two feet, with a pipe up the wall. The grille and other small parts go into `f`. */
export function coolingUnit(m: Mesh, f: Mesh, r: Random): void {
  const body = tint(Stuff.Steel, pick([[214, 212, 200], [222, 222, 216], [198, 194, 180]] as const, r));
  const [high, front] = [0.08, -0.36];
  m.box(body, -0.4, front, high, 0.4, -0.06, high + 0.58, true);
  for (const x of [-0.27, 0.27]) f.box(paint(Stuff.Concrete, 150, 148, 142), x - 0.07, front - 0.02, 0, x + 0.07, -0.03, high, true);
  f.box(body, -0.41, front - 0.01, high + 0.55, 0.41, -0.05, high + 0.6, true);
  const [x, z, wide] = [-0.11, high + 0.285, 0.235];
  m.at(x, front - 0.004, z, 0, () => disc(m, paint(Stuff.Plain, 34, 36, 38), wide));
  // The guard in front of the fan.
  for (let k = -5; k <= 5; k++) {
    const [h, half] = [k * 0.04, Math.sqrt(wide * wide - (k * 0.04) ** 2)];
    f.box(body, x - half, front - 0.02, z + h - 0.004, x + half, front - 0.012, z + h + 0.004, true);
  }
  f.at(x, front - 0.022, z, 0, () => disc(f, body, 0.055));
  f.box(body, 0.17, front - 0.012, high + 0.06, 0.37, front, high + 0.5, true);
  f.wall(paint(Stuff.Plain, 60, 66, 74), [0.2, front - 0.014], [0.33, front - 0.014], high + 0.42, high + 0.45);
  // Copper in white tape, and the hose for the water.
  const tape = paint(Stuff.Plain, 226, 222, 210);
  f.bar(tape, [0.43, -0.16, high + 0.16], [0.52, -0.04, high + 0.42], 0.055);
  f.bar(tape, [0.52, -0.04, high + 0.42], [0.52, -0.04, 2.3], 0.06);
  f.bar(paint(Stuff.Plain, 170, 168, 160), [0.36, -0.1, high], [0.5, front - 0.05, 0.015], 0.02);
}

/** A lit sign that sticks out from a wall into the street, along -y. */
export function hangingSign(m: Mesh, z: number, width: number, height: number, sign: number): void {
  const region = TALL_SIGNS[sign];
  if (z < 6) m.lamp(0, -width / 2 - 0.25, TALL_GLOW[sign], 5 + height, 0.5);
  m.box(DARK, -0.13, -width - 0.25, z, 0.13, -0.25, z + height, true);
  m.quad(SHEET, [[-0.14, -0.29, z + 0.04], [-0.14, -width - 0.21, z + 0.04], [-0.14, -width - 0.21, z + height - 0.04], [-0.14, -0.29, z + height - 0.04]], corners(region));
  m.quad(SHEET, [[0.14, -width - 0.21, z + 0.04], [0.14, -0.29, z + 0.04], [0.14, -0.29, z + height - 0.04], [0.14, -width - 0.21, z + height - 0.04]], corners(region));
  for (const h of [z + height * 0.15, z + height * 0.85]) m.bar(STEEL, [0, 0.3, h], [0, -0.3, h], 0.07);
}
const corners = ([a, b, c, d]: [number, number, number, number]): [P2, P2, P2, P2] => [[a, b], [c, b], [c, d], [a, d]];

/**
 * The lit box over a shop, with its back at the wall. A long one has bare ends, and at `corners` of the house, left and
 * right, it meets the box on the other wall. `opens` tells when it is lit: from so many of all shops on.
 */
export function shopSign(m: Mesh, z: number, width: number, height: number, sign: number, opens: number, corners = [false, false]): void {
  const [left, low, right, high] = WIDE_SIGNS[sign];
  const [half, art, front] = [width / 2, Math.min(width, 4.9) / 2, -0.17];
  const [from, to] = corners.map((corner) => half + (corner ? 0.15 - front - 0.005 : 0));
  m.box(DARK, -from - (corners[0] ? 0 : 0.03), front + 0.01, z - 0.03, to + (corners[1] ? 0 : 0.03), 0.05, z + height + 0.03, true);
  for (const [a, b, u, v] of [[-from, -art, left, left], [-art, art, left, right], [art, to, right, right]]) if (b > a) m.wall(SHEET, [a, front], [b, front], z, z + height, [u, low, v, high], opens);
}

/** Metres from one small sign to the next above it. */
export const STORY = 0.43;
/** Small signs above each other, one for each floor of the building. */
export function signStack(m: Mesh, z: number, count: number, first: number): void {
  const [width, height] = [1.5, STORY - 0.05];
  m.lamp(0, -1, WIDE_GLOW[first % 24], 6, 0.45);
  for (let i = 0; i < count; i++) {
    const [low, region] = [z + i * STORY, WIDE_SIGNS[(first + i * 5) % 24]];
    m.box(DARK, -0.1, -width - 0.2, low, 0.1, -0.2, low + height, true);
    m.quad(SHEET, [[-0.11, -0.22, low + 0.02], [-0.11, -width - 0.18, low + 0.02], [-0.11, -width - 0.18, low + height - 0.02], [-0.11, -0.22, low + height - 0.02]], corners(region));
    m.quad(SHEET, [[0.11, -width - 0.18, low + 0.02], [0.11, -0.22, low + 0.02], [0.11, -0.22, low + height - 0.02], [0.11, -width - 0.18, low + height - 0.02]], corners(region));
  }
  m.bar(STEEL, [0, -0.2, z - 0.2], [0, -0.2, z + count * STORY + 0.2], 0.08);
  for (const h of [z, z + count * STORY]) m.bar(STEEL, [0, 0.3, h], [0, -0.2, h], 0.06);
}

/** A lit box on the pavement in front of a shop. */
export function standingBoard(m: Mesh, sign: number): void {
  m.box(DARK, -0.27, -0.2, 0, 0.27, 0.2, 0.07);
  m.box(DARK, -0.23, -0.11, 0.07, 0.23, 0.11, 1.64);
  for (const s of [-1, 1]) m.wall(SHEET, [s * 0.19, s * 0.115], [-s * 0.19, s * 0.115], 0.1, 1.61, TALL_SIGNS[sign]);
  m.lamp(0, -0.3, TALL_GLOW[sign], 2.5, 0.3);
}

/** A tall cloth banner on a pole. */
export function banner(m: Mesh, sign: number): void {
  m.round(DARK, 0, 0, [[0.16, 0], [0.16, 0.12], [0, 0.14]], 8);
  m.post(WHITE, 0, 0, 0.1, 2.5, 0.015, 4);
  m.bar(WHITE, [0, 0, 2.45], [0.55, 0, 2.45], 0.02);
  const [a, b, c, d] = TALL_SIGNS[sign];
  m.quad(CLOTH, [[0.02, 0, 0.65], [0.52, -0.08, 0.68], [0.53, 0, 2.43], [0.02, 0, 2.43]], corners([a, b, c, d]), undefined, 0.02);
}

/** Red paper lantern of a place to eat. */
export function redLantern(m: Mesh, z: number, white: boolean): void {
  m.round(white ? paint(Stuff.Glow, 224, 208, 172) : paint(Stuff.Glow, 196, 40, 26), 0, -0.45, [[0.1, z], [0.2, z + 0.12], [0.23, z + 0.3], [0.2, z + 0.48], [0.1, z + 0.6]], 9);
  for (const h of [z - 0.04, z + 0.58]) m.round(DARK, 0, -0.45, [[0.11, h], [0.11, h + 0.06]], 8);
  m.bar(DARK, [0, 0.1, z + 0.72], [0, -0.45, z + 0.72], 0.03);
  m.lamp(0, -0.6, white ? LIGHT.warm : LIGHT.red, 4, 0.5);
}

/** The narrow tiled roof over the ground floor of old houses. */
export function eaves(m: Mesh, length: number, z: number, deep: number): void {
  const [a, b] = [-length / 2, length / 2];
  m.quad(TILES, [[a, -deep, z], [b, -deep, z], [b, 0.15, z + deep * 0.42], [a, 0.15, z + deep * 0.42]], [[0, 0], [length, 0], [length, deep * 1.2], [0, deep * 1.2]]);
  m.quad(TIMBER, [[a, -deep, z - 0.12], [b, -deep, z - 0.12], [b, 0.1, z + 0.1], [a, 0.1, z + 0.1]]);
  m.quad(paint(Stuff.TileEnds, 108, 112, 120), [[a, -deep - 0.01, z - 0.18], [b, -deep - 0.01, z - 0.18], [b, -deep - 0.01, z + 0.06], [a, -deep - 0.01, z + 0.06]], [[0, 0], [length, 0], [length, 0.26], [0, 0.26]]);
}

/** A cloth roof over a shop window, `z` metres up at its outer edge. With two colours it has stripes. */
export function awning(m: Mesh, length: number, z: number, deep: number, color: Color, other = color): void {
  const [half, high] = [length / 2, z + 0.45];
  const stripes = color === other ? 1 : Math.max(3, Math.round(length / 0.8) * 2 + 1);
  const cloths = [tint(Stuff.Plain, color), tint(Stuff.Plain, other)];
  const on = (k: number) => -half + (length * k) / stripes;
  for (let i = 0; i < stripes; i++) {
    const [cloth, a, b] = [cloths[i % 2], on(i), on(i + 1)];
    m.quad(cloth, [[a, -deep, z], [b, -deep, z], [b, 0.05, high], [a, 0.05, high]]);
    m.quad(cloth, [[a, -deep - 0.01, z - 0.2], [b, -deep - 0.01, z - 0.2], [b, -deep, z], [a, -deep, z]]);
  }
  for (const x of [-half, half]) {
    // Its sides, and the arms that hold it.
    m.quad(cloths[0], [[x, -deep, z - 0.2], [x, 0.05, z - 0.2], [x, 0.05, high], [x, -deep, z]]);
    m.bar(STEEL, [x * 0.97, -deep + 0.03, z - 0.03], [x * 0.97, 0, z - 0.42], 0.03);
  }
}

/** The name of a shop, large and flat on a wall in a dark frame: how high it is for each metre of its width. */
export const LONG = 0.215;
export function wallBoard(m: Mesh, z: number, width: number, sign: number): void {
  const height = width * LONG;
  m.box(DARK, -width / 2 - 0.1, -0.3, z - 0.1, width / 2 + 0.1, 0.4, z + height + 0.1, true);
  m.wall(SHEET, [-width / 2, -0.32], [width / 2, -0.32], z, z + height, WIDE_SIGNS[sign]);
  m.lamp(0, -2, WIDE_GLOW[sign], width * 1.2, 0.5);
}

/** The same of wood in an old town, over the door. */
export function nameBoard(m: Mesh, z: number, width: number, height: number, region: Region): void {
  m.box(TIMBER, -width / 2 - 0.03, -0.06, z - 0.03, width / 2 + 0.03, 0, z + height + 0.03, true);
  m.wall(paint(Stuff.Sheet, 255, 255, 255), [-width / 2, -0.063], [width / 2, -0.063], z, z + height, region);
}

/** A large picture flat on a wall, with lamps on arms over it. */
export function pictureBoard(m: Mesh, z: number, width: number, one: Picture): void {
  const high = width * shapeOf(one);
  const top = z + high + 0.1;
  m.box(DARK, -width / 2 - 0.1, -0.3, z - 0.1, width / 2 + 0.1, 0.4, top, true);
  print(m, one, 0, -0.32, z + high / 2, width, 0.9);
  const lamps = Math.max(2, Math.round(width / 1.7));
  for (let i = 0; i < lamps; i++) {
    const x = ((i + 0.5) / lamps - 0.5) * width;
    m.bar(DARK, [x, -0.2, top], [x, -1.05, top + 0.28], 0.05);
    m.box(DARK, x - 0.16, -1.16, top + 0.2, x + 0.16, -0.98, top + 0.3, true);
  }
  m.lamp(0, -2, one.glow, width * 1.2, 0.5);
}

/** White pipes along the edge of the pavement. */
export function guardRail(m: Mesh, length: number): void {
  for (const z of [0.42, 0.75]) m.bar(WHITE, [0, 0, z], [length, 0, z], 0.05);
  for (let x = 0; x <= length + 0.01; x += length / Math.max(1, Math.round(length / 2))) m.post(WHITE, x, 0, 0, 0.8, 0.04, 6);
}

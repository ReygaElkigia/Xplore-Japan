import { randomAt } from "./avenue";
import { Use } from "./handles";
import type { Site } from "./landmarks";
import { STATION } from "./map-data";
import { Mesh, type P2, type Paint, type Region, Stuff } from "./mesh";
import { hypot } from "./shapes";
import { WIDE_SIGNS } from "./signs";
import { goods } from "./street-details";
import { BOARDS } from "./street-sheet";
import { awning, banner, LIGHT, type Random, vendingMachine } from "./street-things";
import { paint, SIDES, spread } from "./temple";

/**
 * The rest houses at the end of the road up Mount Fuji, which no city data has: like houses in the
 * Alps, with plaster and dark timber over open shops. Where they stand, their size and the colours of
 * their roofs are from the aerial photo. Fronts are at y = 0, and a house reaches back from there.
 */

interface Look {
  wall: Paint;
  timber: Paint;
  shutter: Paint;
  roof: Paint;
}
const [CREAM, WHITE] = [paint(Stuff.Plain, 232, 222, 200), paint(Stuff.Plain, 238, 236, 228)];
const TIMBER = paint(Stuff.Timber, 70, 44, 30);
const LOG = paint(Stuff.Bark, 112, 82, 56);
const PLANKS = paint(Stuff.Boards, 128, 92, 62);
const ROCK = paint(Stuff.Boulders, 132, 126, 118);
const STONE = paint(Stuff.Stone, 168, 164, 156);
const METAL = paint(Stuff.Steel, 150, 154, 158);
const PANES = paint(Stuff.Panes, 236, 234, 226);
const GOODS = paint(Stuff.Goods, 255, 255, 255);
const SHEET = paint(Stuff.Sheet, 255, 255, 255);
const FLOOR = 2.85;

const RED: Look = { wall: CREAM, timber: TIMBER, shutter: paint(Stuff.Panels, 116, 44, 32), roof: paint(Stuff.Shutter, 158, 66, 52) };
const BLUE: Look = { wall: WHITE, timber: TIMBER, shutter: paint(Stuff.Panels, 52, 88, 112), roof: paint(Stuff.Shutter, 104, 162, 186) };
const BROWN: Look = { wall: CREAM, timber: paint(Stuff.Plain, 58, 38, 28), shutter: paint(Stuff.Panels, 54, 84, 56), roof: paint(Stuff.Slate, 92, 74, 64) };

function pane(m: Mesh, x: number, z: number, { timber, shutter }: Look, r: Random): void {
  m.wall(PANES, [x - 0.5, -0.04], [x + 0.5, -0.04], z + 0.85, z + 2.2, [0, 0, 2, 2], Math.floor(r() * 90));
  m.box(timber, x - 0.62, -0.13, z + 0.76, x + 0.62, 0, z + 0.85, true);
  m.box(timber, x - 0.62, -0.09, z + 2.2, x + 0.62, 0, z + 2.3, true);
  for (const s of SIDES) m.box(shutter, x + s * 0.68 - 0.16, -0.06, z + 0.85, x + s * 0.68 + 0.16, 0, z + 2.2);
}

/** One side of a house above its ground floor: plaster between timbers. `top` is how high the wall reaches at a spot. */
function side(m: Mesh, w: number, z: number, top: (x: number) => number, look: Look, r: Random): void {
  const bays = 2 * Math.max(1, Math.round(w / 4.3));
  const xs = spread(-w / 2, w / 2, bays);
  for (const x of xs) m.box(look.timber, x - 0.1, -0.07, z, x + 0.1, 0.02, Math.max(z + 0.1, top(x) - 0.1));
  for (let i = 1; i <= bays; i++) {
    const [a, b] = [xs[i - 1], xs[i]];
    m.quad(look.wall, [[a, 0, z], [b, 0, z], [b, 0, top(b)], [a, 0, top(a)]], [[a, z], [b, z], [b, top(b)], [a, top(a)]]);
  }
  for (let floor = 0; top(0) > z + floor * FLOOR + 1.2; floor++) {
    const low = z + floor * FLOOR;
    const high = spread(-w / 2, w / 2, 80).filter((x) => top(x) > low + 0.2);
    m.box(look.timber, high[0], -0.11, low - 0.15, high.at(-1)!, 0.02, low + 0.15, true);
    for (let i = 1; i <= bays; i++) {
      const [a, b] = [xs[i - 1], xs[i]];
      const room = Math.min(top(a), top(b)) - low;
      if (room > 2.45 && (i * 2 + floor) % 5) pane(m, (a + b) / 2, low, look, r);
      else if (room > 0.8) {
        // Braces that lean against each other.
        const up = low + Math.min(2.6, room - 0.15);
        const [from, to] = (i + floor) % 2 ? [a + 0.1, b - 0.1] : [b - 0.1, a + 0.1];
        m.bar(look.timber, [from, -0.02, low + 0.15], [to, -0.02, up], 0.15);
        if (room > 2.45) m.bar(look.timber, [to, -0.02, low + 0.15], [from, -0.02, up], 0.15);
      }
    }
  }
}

/** A roof whose ridge runs from the front to the back, `long` metres, over walls that are `w` apart. */
function gabled(m: Mesh, w: number, long: number, z: number, rise: number, { roof, timber }: Look, over = 1.2): void {
  const [half, low, top] = [w / 2 + over, z - (rise * over) / (w / 2), z + rise];
  const slope = hypot(half, top - low);
  const [front, back] = [-over, long + over];
  // Sheet metal has seams from the ridge down, slates lie in rows.
  const seams = roof.stuff === Stuff.Shutter;
  const spot = (y: number, up: number): P2 => (seams ? [up, y * 0.2] : [y, up]);
  for (const s of SIDES) {
    const x = s * half;
    m.quad(roof, [[x, front, low], [x, back, low], [0, back, top], [0, front, top]], [spot(front, 0), spot(back, 0), spot(back, slope), spot(front, slope)]);
    m.quad(timber, [[x, front, low - 0.24], [x, back, low - 0.24], [0, back, top - 0.24], [0, front, top - 0.24]]);
    m.quad(timber, [[x, front, low - 0.24], [x, back, low - 0.24], [x, back, low], [x, front, low]]);
    for (const y of [front, back]) m.bar(timber, [x, y, low - 0.1], [0, y, top - 0.1], 0.3);
    // The ends of the beams that carry it.
    for (const t of [0.12, 0.5, 0.88]) m.bar(timber, [x * t, front - 0.15, top - (top - low) * t - 0.34], [x * t, 0.1, top - (top - low) * t - 0.34], 0.2);
  }
  m.box(roof, -0.2, front, top - 0.08, 0.2, back, top + 0.07);
}

function balcony(m: Mesh, from: number, to: number, z: number, timber: Paint): void {
  m.box(PLANKS, from, -1.15, z - 0.12, to, 0, z, true);
  for (let x = from + 0.4; x < to; x += 2.1) m.bar(timber, [x, 0, z - 0.95], [x, -1.0, z - 0.14], 0.12);
  for (const up of [0.14, 0.98]) m.box(timber, from, -1.15, z + up - 0.05, to, -1.05, z + up + 0.05, true);
  for (let x = from + 0.06; x < to; x += 0.27) m.box(timber, x - 0.03, -1.13, z + 0.1, x + 0.03, -1.07, z + 0.95);
  for (const x of [from, to]) for (const up of [0.14, 0.98]) m.bar(timber, [x, -1.1, z + up], [x, 0, z + up], 0.09);
}

/** An open ground floor full of souvenirs between pillars of rock, up some steps from the square. */
function shops(m: Mesh, w: number, high: number, look: Look, names: Region[], r: Random): void {
  const [deep, plinth] = [2.6, 0.42];
  for (const [k, out] of [1.1, 0.55].entries()) m.box(STONE, -w / 2 - 0.1, -out, -1.5, w / 2 + 0.1, 0.3, (plinth / 3) * (k + 1));
  m.box(STONE, -w / 2 - 0.1, -0.05, -1.5, w / 2 + 0.1, deep, plinth);
  m.wall(GOODS, [-w / 2, deep], [w / 2, deep], plinth, high - 0.5);
  for (let z = plinth + 0.5; z < high - 0.6; z += 0.57) m.box(PLANKS, -w / 2, deep - 0.3, z - 0.05, w / 2, deep, z, true);
  for (const s of SIDES) m.wall(PLANKS, [(s * w) / 2, 0], [(s * w) / 2, deep], plinth, high);
  m.floor(paint(Stuff.Glow, 236, 206, 156), -w / 2, 0.4, w / 2, deep, high - 0.5);
  m.box(look.timber, -w / 2 - 0.05, -0.06, high - 0.82, w / 2 + 0.05, 0.4, high, true);
  const bays = Math.max(1, Math.round(w / 4.8));
  const xs = spread(-w / 2, w / 2, bays);
  for (const x of xs) m.box(ROCK, x - 0.3, -0.12, 0, x + 0.3, 0.45, high - 0.62);
  for (let i = 1; i <= bays; i++) {
    const [x, wide] = [(xs[i - 1] + xs[i]) / 2, xs[i] - xs[i - 1]];
    m.at(x, -0.12, 0, 0, () => awning(m, wide - 0.7, high - 1.42, 1.15, [178, 36, 30], i % 2 ? [236, 230, 216] : undefined));
    if (names.length) m.wall(SHEET, [x - 1.24, -0.1], [x + 1.24, -0.1], high - 0.79, high - 0.17, names[(i - 1) % names.length]);
    for (const at of [-0.24, 0.2]) m.at(x + at * wide, 0.9, plinth, 0, () => goods(m, r));
    m.lamp(x, -1.4, LIGHT.warm, 7.5, 0.7);
  }
}

interface House {
  w: number;
  d: number;
  /** Height of the ground floor, of the eaves and of the roof above them. */
  ground: number;
  eaves: number;
  rise: number;
  look: Look;
  names?: Region[];
  /** Whether the ridge runs along the front. Otherwise the front has the gable. */
  along?: boolean;
}
function house(m: Mesh, { w, d, ground, eaves, rise, look, names = [], along = false }: House, r: Random): void {
  shops(m, w, ground, look, names, r);
  const flat = () => eaves;
  const peak = (wide: number) => (x: number) => eaves + rise * (1 - Math.abs(x) / (wide / 2));
  side(m, w, ground, along ? flat : peak(w), look, r);
  // The other sides, on walls of rock that reach into the slope.
  for (const [x, y, turn, wide] of [[w / 2, d / 2, Math.PI / 2, d], [-w / 2, d / 2, -Math.PI / 2, d], [0, d, Math.PI, w]])
    m.at(x, y, 0, turn, () => {
      m.wall(ROCK, [-wide / 2, 0], [wide / 2, 0], -3, ground);
      side(m, wide, ground, (y === d) === along ? flat : peak(wide), look, r);
    });
  if (along) m.at(-w / 2, d / 2, 0, -Math.PI / 2, () => gabled(m, d, w, eaves, rise, look));
  else gabled(m, w, d, eaves, rise, look);
}

/** The large one with a red roof beside the square, and a lower wing with a pale one. */
function restHouse(): Mesh {
  const m = new Mesh();
  const r = randomAt(3, 8);
  const [w, wing] = [23.5, 12.5];
  m.at(-wing / 2, 0, 0, 0, () => {
    house(m, { w, d: 34, ground: 3.9, eaves: 9.7, rise: 7.2, look: RED, names: [BOARDS.rest, WIDE_SIGNS[31], WIDE_SIGNS[25]] }, r);
    balcony(m, -w / 2 + 1.4, w / 2 - 1.4, 3.9 + FLOOR, TIMBER);
    // A clock in the gable, which shows the time in Japan.
    m.box(TIMBER, -1.15, -0.3, 12.2, 1.15, 0, 14.5, true);
    m.wall(paint(Stuff.Clock, 255, 255, 255), [-1, -0.32], [1, -0.32], 12.35, 14.35, [-1, -1, 1, 1], 1);
    m.box(ROCK, -6.4, 22, 9, -5.1, 23.3, 17.2);
    for (const x of [-9.6, -4.8, 0, 4.8, 9.6]) m.at(x + 2.35, -1.5, 0, 0, () => banner(m, r() < 0.5 ? 27 : 31));
  });
  m.at(w / 2, 0, 0, 0, () => {
    house(m, { w: wing, d: 34, ground: 3.9, eaves: 8.1, rise: 2.4, look: { ...RED, roof: paint(Stuff.Shutter, 206, 208, 206) }, names: [BOARDS.rest, WIDE_SIGNS[9]] }, r);
    for (const x of [-0.6, 0.5]) m.at(x - 4.7, -1.55, 0, 0, () => vendingMachine(m, r));
  });
  return m;
}

/** The narrow one next to it, with a roof as blue as the sky. */
function blueHouse(): Mesh {
  const m = new Mesh();
  const r = randomAt(5, 2);
  house(m, { w: 10, d: 21, ground: 3.7, eaves: 9.4, rise: 4.2, look: BLUE, names: [BOARDS.rest, WIDE_SIGNS[2]] }, r);
  balcony(m, -4.2, 4.2, 3.7, TIMBER);
  m.at(3.4, -1.5, 0, 0, () => banner(m, 25));
  return m;
}

/** A long dark one beside the way up, with two gables to the front. */
function longHouse(): Mesh {
  const m = new Mesh();
  const r = randomAt(9, 4);
  const [w, d, ground, eaves] = [37, 12.4, 3.7, 9.4];
  house(m, { w, d, ground, eaves, rise: 4.6, look: BROWN, names: [WIDE_SIGNS[31], BOARDS.rest, WIDE_SIGNS[24]], along: true }, r);
  for (const x of [-9.3, 9.3])
    m.at(x, -0.9, 0, 0, () => {
      const top = (at: number) => 9.7 + 3.6 * (1 - Math.abs(at) / 3.9);
      side(m, 7.8, ground, top, BROWN, r);
      for (const s of SIDES) m.wall(BROWN.wall, [s * 3.9, 0], [s * 3.9, 1], ground, 9.7);
      m.box(BROWN.timber, -3.95, -0.05, ground - 0.2, 3.95, 1, ground, true);
      gabled(m, 7.8, d / 2, 9.7, 3.6, BROWN, 0.8);
    });
  balcony(m, -5.2, 5.2, ground + FLOOR, BROWN.timber);
  m.box(ROCK, 3, 7, 10, 4.2, 8.2, 16);
  return m;
}

/** The one on the next terrace down. */
function lowerHouse(): Mesh {
  const m = new Mesh();
  house(m, { w: 32, d: 18, ground: 3.6, eaves: 6.8, rise: 5.6, look: { ...BROWN, wall: PLANKS, roof: paint(Stuff.Slate, 104, 92, 84) }, along: true }, randomAt(1, 6));
  return m;
}

/** The visitor centre: glass and larch under a flat roof, with a shelter for those who wait for the bus. */
function visitorCentre(): Mesh {
  const m = new Mesh();
  const [w, d, high] = [44, 18, 8.2];
  const concrete = paint(Stuff.Concrete, 186, 184, 178);
  const larch = paint(Stuff.Boards, 168, 122, 80);
  m.box(STONE, -w / 2 - 0.4, -0.8, -1.6, w / 2 + 0.4, d, 0.16);
  m.wall(PANES, [-w / 2, 0], [w / 2, 0], 0.16, 3.7, [0, 0, 28, 2], 7);
  for (let x = -w / 2; x <= w / 2; x += w / 10) m.box(concrete, x - 0.22, -0.18, 0, x + 0.22, 0.1, high);
  m.box(concrete, -w / 2, -0.22, 3.7, w / 2, 0.1, 4.5, true);
  m.wall(PANES, [-w / 2, 0], [w / 2, 0], 4.5, high - 0.7, [0, 0, 28, 2], 23);
  // Larch slats in front of the upper windows.
  for (let k = 0; k < 10; k++) if (k % 3 !== 1) for (let i = 0; i < 9; i++) m.box(larch, -w / 2 + (k * w) / 10 + 0.5 + i * 0.44, -0.3, 4.5, -w / 2 + (k * w) / 10 + 0.6 + i * 0.44, -0.12, high - 0.7);
  for (const s of SIDES) m.wall(larch, [(s * w) / 2, 0], [(s * w) / 2, d], -2, high);
  m.wall(concrete, [-w / 2, d], [w / 2, d], -2, high);
  m.box(METAL, -w / 2 - 1.2, -1.7, high - 0.1, w / 2 + 1.2, d + 0.6, high + 0.45, true);
  m.wall(SHEET, [-3.6, -0.24], [3.6, -0.24], 3.62, 4.62 + 0.8, BOARDS.station);
  for (let x = -18; x <= 18; x += 7.2) m.lamp(x, -1.6, LIGHT.white, 9, 0.6);
  // The shelter.
  m.at(9.5, -9.4, 0, 0, () => {
    m.box(METAL, -7.6, -3, 3.3, 7.6, 3, 3.6, true);
    for (const x of [-6.6, 0, 6.6]) for (const y of [-2.2, 2.2]) m.post(METAL, x, y, -1, 3.3, 0.11, 10);
    for (const x of [-3.3, 3.3]) bench(m, x, 0);
    m.lamp(0, 0, LIGHT.white, 8, 0.6);
  });
  return m;
}

function bench(m: Mesh, x: number, y: number): void {
  m.handle(Use.bench, x, y);
  for (const at of [-0.75, 0.75]) m.box(LOG, x + at - 0.1, y - 0.2, 0, x + at + 0.1, y + 0.2, 0.4);
  for (const at of [-0.13, 0.13]) m.box(PLANKS, x - 1, y + at - 0.11, 0.4, x + 1, y + at + 0.11, 0.47, true);
}

/** The board with the name and height of the place, on logs and under a small roof. Everybody takes a picture here. */
function nameBoard(): Mesh {
  const m = new Mesh();
  for (const s of SIDES) m.post(LOG, s * 1.95, 0, -0.5, 2.75, 0.14, 10);
  m.box(PLANKS, -1.95, -0.07, 0.85, 1.95, 0.07, 2.5, true);
  for (const y of [-0.075, 0.075]) m.wall(SHEET, y < 0 ? [-1.75, y] : [1.75, y], y < 0 ? [1.75, y] : [-1.75, y], 0.8 + 0.02, 2.55, BOARDS.station);
  m.at(0, 0, 0, Math.PI / 2, () => m.at(0, -2.3, 0, 0, () => gabled(m, 0.7, 4.6, 2.72, 0.32, BROWN, 0.14)));
  for (const x of [-2.6, -1.3, 0, 1.3, 2.6]) m.round(ROCK, x * 0.8, -0.5 + Math.abs(x) * 0.1, [[0.26, -0.1], [0.24, 0.16], [0.12, 0.26], [0, 0.28]], 7);
  return m;
}

/** Where the climb begins. */
function trailHead(): Mesh {
  const m = new Mesh();
  m.post(LOG, 0, 0, -0.5, 3, 0.13, 10);
  // Arms that point the ways.
  for (const [z, turn, sign] of [[2.2, 0, BOARDS.shops], [1.6, -1.85, BOARDS.trail]] as const) m.at(0, 0, z, turn, () => {
    m.box(PLANKS, 0.05, -0.05, 0, 1.35, 0.05, 0.5, true);
    m.wall(SHEET, [0.25, -0.055], [1.2, -0.055], 0.012, 0.488, sign);
    m.wall(SHEET, [1.2, 0.055], [0.25, 0.055], 0.012, 0.488, sign);
  });
  for (let k = 0; k < 5; k++) m.at(-1.2 - k * 1.7, 0.4, 0, 0, () => {
    m.post(LOG, 0, 0, -0.5, 0.85, 0.07, 8);
    if (k) m.string(paint(Stuff.Plain, 208, 200, 176), [0, 0, 0.72], [1.7, 0, 0.72], 0.05);
  });
  return m;
}

function benches(): Mesh {
  const m = new Mesh();
  bench(m, 0, 0);
  bench(m, 3.4, 0);
  return m;
}

export const FUJI: Site = {
  ...STATION,
  buildings: [
    { east: 8.7, north: 4.4, turn: -15.9, make: restHouse },
    { east: 28.4, north: -10.2, turn: -17.5, make: blueHouse },
    { east: 47.2, north: -41, turn: -51.9, make: longHouse },
    { east: -20, north: 50, turn: -12, make: lowerHouse },
    { east: -48.5, north: -33, turn: -178, make: visitorCentre },
    { east: 3, north: -28, turn: 172, make: nameBoard },
    { east: 33, north: -44.5, turn: 60, make: trailHead },
    { east: 10, north: -31.5, turn: 172, make: benches },
    { east: -14, north: -26, turn: 172, make: benches },
  ],
};

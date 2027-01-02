import type { P2 } from "./mesh";

/**
 * How the walls of the city are divided: into bays with a shop or a door each, strips with tall signs, and windows.
 * The shader in facade.ts paints them, and frontage.ts puts things in front of them, so both have to come to the
 * same result. That is why all of this is worked out in whole numbers, which no two computers round differently.
 */

/** So many metres are one step in the numbers that the shader gets for each wall. */
export const STEP = 0.02;
export const inSteps = (metres: number) => Math.min(32_767, Math.max(0, Math.round(metres / STEP)));

/** About how wide a bay is: that of a shop, of a house in an old town, and any other. */
export const BAY = { shop: 4.6, old: 3.64, plain: 4.1 };
/** Tall signs hang in strips of their own: one for so many metres of wall, how wide it is, how much wall it needs, and from how high on. */
export const STRIP = { every: 14, wide: 1.5, room: 5, from: 10 };

/**
 * Each bay keeps one level on a hill, that of the highest spot of the street before it: so many metres in front of its
 * middle, and as far to both sides as this share of its width. So no door is in the ground, and a base shows on the
 * lower side. At a corner, both ends of the shop on the other wall count too.
 */
export const BEFORE = { out: 1.5, aside: 0.45 };
/** Where the street falls by more metres along a bay, or the roof is lower than this over it, there is just a wall. */
export const ROOM = { falls: 0.75, high: 2.3 };

/** The walls of houses go on so many metres into the ground, as the city data has many a house on a little hill where there is none. */
export const DEEPER = 4;

/** What a throw of the dice is for. */
export const Throw = { Shop: 1, Open: 2, Old: 3, Strips: 4, Strip: 5, Cell: 6, Ground: 7, Late: 8 };
/** What is behind the pavement where there is no shop, and in old towns: each up to so much of the dice. The rest are windows, or a quiet door. `posters` is a bare wall for them. */
export const GROUND = { entrance: 0.18, garage: 0.36, pipes: 0.52, bicycles: 0.68, posters: 0.8 };
export const OLD = { tavern: 0.27, lattice: 0.6, shop: 0.2 };
/** By the numbers of the wide signs in signs.ts: the shops that say they never close, and the painted front under each sign. */
export const ALL_NIGHT = [5, 14];
export const SHOP_OF = [4, 3, 2, 0, 0, 0, 2, 3, 0, 4, 0, 0, 0, 0, 0, 1, 1, 1, 0, 1, 3, 3, 1, 1, 5, 5, 5, 5, 5, 5, 5, 5];
export const Shop = { Auto: 0, Dark: 1, Cafe: 2, Tavern: 3, Noodles: 4, Stall: 5 };
/** Some shops are closed all day, as never more than this share of them is open. */
export const MOST_OPEN = 0.95;
/** How wide these are painted, and by how much they may be squeezed and stretched. */
export const SHOP_FORM = [4.6, 0.74, 1.12];
export const OLD_FORM = [BAY.old, 0.8, 1.15];

/** Turns three whole numbers into one that looks random, from 0 to 1: a house, a place on it, and what it is for. */
export function dice(house: number, place: number, purpose: number): number {
  let h = Math.imul(house, 0x9e3779b1) ^ Math.imul(place, 0x85ebca6b) ^ Math.imul(purpose, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) & 0xffff) / 65_536;
}
/** The same for shaders. */
export const DICE = /* glsl */ `
float dice(uint house, uint place, int purpose) {
  uint h = house * 0x9e3779b1u ^ place * 0x85ebca6bu ^ uint(purpose) * 0xc2b2ae35u;
  h ^= h >> 15u;
  h *= 0x2c1b3c6du;
  return float((h ^ (h >> 13u)) & 0xffffu) / 65536.0;
}
`;

/** Some of the numbers in uses.ts for what a building is for: a turret or gate of a castle, a hall of a temple, a workshop. */
export const USE = { shed: 10, turret: 11, temple: 12 };
/** How many buildings have shops, by those numbers: homes with shops and places of trade do, most houses and public buildings do not. */
const TRADE = [0.82, 0, 1, 0.07, 0.07, 1, 0.45, 1, 0.35];
export const hasShops = (id: number, use: number, shops: number) => (id * 0.618) % 1 < (TRADE[use] ?? 0) * shops;
/** The same for shaders, of a house that we built. The city data does not say what those are for. */
export const HAS_SHOPS = `fract(id * 0.618) < ${TRADE[0]} * u_shops`;
/** What others have to know about a building, see uses.ts. */
export interface Kind {
  /** Its number, which is the same in all versions of it. */
  id: number;
  use: number;
  large: boolean;
  shops: boolean;
}
/** A shop that goes on around a corner of its house. */
export interface Turn {
  /** A number for it that both walls have. */
  shop: number;
  /** Metres east and north from this corner to where the street is measured at its far end on the other wall. */
  beyond: P2;
}
/** A wall from corner to corner, in metres. It may be bent, like that of a round tower. */
export interface Wall {
  /** From one end to the other, to the right for who looks at it from outside. */
  long: number;
  /** 1 when it runs from east to west rather than from north to south. */
  way: 0 | 1;
  /** Where it stands: for each straight piece from x and y to x and y, and from where to where along the wall that is. */
  foot: number[];
  /** The stretch that one can see, and whether a shop fits in there. */
  from: number;
  to: number;
  shop: boolean;
  /** Where its windows have to end. The gable over that does not count. */
  top: number;
  /** Whether the shops at its left and right end go on around a corner. */
  corners: [left?: Turn, right?: Turn];
  /** It is the side of a passage through its house, without windows or doors. See passages.ts. */
  passage?: boolean;
}
/** A wall at the street. How high it goes counts from the ellipsoid. */
export type Front = Wall & Kind;

/** One bay: where it begins on the wall, and how wide it is. */
export interface Bay {
  at: number;
  wide: number;
  /** The number for its throws. A shop at a corner has the same one on both walls. */
  place: number;
  /** One that no other bay of the house has. */
  own: number;
  /** The corners of the house that it goes around. */
  left?: Turn;
  right?: Turn;
}
/** The numbers of the shops at corners begin here, beyond those of all walls. */
export const CORNER = 1 << 20;
/** The number of a wall for the dice. It is the same in all versions of a house, as they differ by less than a metre. */
const numberOf = ({ long, way }: Wall) => (Math.floor((inSteps(long) + 25) / 50) * 2 + way) * 256;
/** One for the shop at an end of it, see `Turn`. */
export const cornerOf = (wall: Wall, end: 0 | 1) => numberOf(wall) / 128 + end + 1;
/** Cuts the stretch of a wall that one can see into parts about so many metres wide. */
function partsOf(wall: Wall, metres: number): Bay[] {
  const [a, b, each] = [inSteps(wall.from), inSteps(wall.to), inSteps(metres)];
  const count = Math.max(1, Math.floor((b - a + (each >> 1)) / each));
  const wide = ((b - a) * STEP) / count;
  return Array.from({ length: count }, (_, i) => ({ at: a * STEP + i * wide, wide, place: numberOf(wall) + i, own: numberOf(wall) + i }));
}
export function baysOf(wall: Wall, kind: keyof typeof BAY): Bay[] {
  const bays = partsOf(wall, BAY[kind]);
  if (kind === "plain") return bays;
  const [first, last] = [bays[0], bays.at(-1)!];
  [first.left, last.right] = wall.corners;
  for (const bay of [first, last]) {
    const turn = bay.left ?? bay.right;
    if (turn) bay.place = CORNER + turn.shop;
  }
  return bays;
}

/** The strips with tall signs on a wall with shops, if its house has any. `tall` is how high the wall goes over the street, and `shops` as in `CityStyle`. */
export function stripsOf(front: Front, tall: number, shops: number): Bay[] {
  if (tall <= STRIP.from || dice(front.id, 0, Throw.Strips) >= 0.55 * shops) return [];
  return partsOf(front, STRIP.every)
    .filter(({ wide, place }) => wide > STRIP.room && dice(front.id, place, Throw.Strip) < 0.75)
    .map((part) => ({ ...part, wide: STRIP.wide }));
}

/** The number of the sign over a shop, on the sheet of signs.ts. */
export function signOf(id: number, { place }: Bay): number {
  const pick = Math.floor(dice(id, place, Throw.Shop) * 25);
  return pick === 24 ? 31 : pick;
}
/** The share of shops that are open when this one opens, or 0 for those that never close. */
export function opensAt(id: number, bay: Bay): number {
  return ALL_NIGHT.includes(signOf(id, bay)) ? 0 : dice(id, bay.place, Throw.Open);
}
/** Metres along the wall to a spot on the painted front of a shop, which runs from 0 at the left to 1. */
export function onShop({ at, wide }: Bay, u: number): number {
  return at + wide / 2 + (u - 0.5) * shownAt(wide - 0.18, SHOP_FORM);
}
/** How wide a painted front is shown where there are so many metres for it. */
export function shownAt(wide: number, [painted, least, most]: readonly number[]): number {
  return painted * Math.min(most, Math.max(least, wide / painted));
}

/** The spot so many metres along a wall, and the way that it runs there. Outside is to the right of that. */
export function spotOn({ foot }: Wall, s: number): { at: P2; turn: number } {
  let i = 0;
  while (i + 6 < foot.length && s > foot[i + 5]) i += 6;
  const [ax, ay, bx, by, from, to] = foot.slice(i, i + 6);
  const t = (s - from) / (to - from);
  return { at: [ax + (bx - ax) * t, ay + (by - ay) * t], turn: Math.atan2(by - ay, bx - ax) };
}

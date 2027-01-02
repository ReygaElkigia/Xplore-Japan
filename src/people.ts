import { FACE_ROWS, faceAt, faceWays, headAt, onPicture } from "./face";
import type { P2, P3 } from "./mesh";
import { type Random, randomFrom } from "./pen";
import { AROUND, type Bag, BAGS, type Face, type FaceKind, FACES, HAIR, HAND, type Leg, LEGS, LOCK, LOCKS, PLAIN, type Shoe, SHOES, type Skirt, SKIRTS, type Sleeve, SLEEVES, type Top, TOPS, UMBRELLA } from "./people-sheet";
import { hypot } from "./shapes";
import type { Piece, Sheet } from "./sheet";
import { cross, type Look, minus, type Shell } from "./shell";

/** What a surface is made of, as the shader knows it. */
export const Stuff = { Cloth: 0, Skin: 1, Hair: 2, Leather: 3, Screen: 4, Umbrella: 5 } as const;
/** What moves a corner. What hangs from a hand stays upright, and the last two are only there when needed. */
export const Limb = { trunk: 0, head: 1, leftLeg: 2, rightLeg: 3, leftArm: 4, rightArm: 5, leftHand: 6, rightHand: 7, umbrella: 8, phone: 9 } as const;
/** Heights of the joints in metres, on someone 1.66 m tall who stands upright and lets the arms hang. */
export const BONES = { hip: 0.88, knee: 0.475, ankle: 0.07, shoulder: 1.345, elbow: 1.075, grip: 0.745, neck: 1.42, tall: 1.66 } as const;

export type RGB = readonly [number, number, number];
type HairCut = "short" | "crop" | "neat" | "fringe" | "thin" | "bob" | "wave" | "long" | "tail" | "bun";
type Hat = "cap" | "beanie" | "sun" | "helmet";
export type Folk = "office" | "casual" | "student" | "old" | "child" | "kimono" | "tourist" | "worker";

/** Everything that makes one person look different from the next. */
export interface Person {
  folk: Folk;
  woman: boolean;
  /** Metres, and how broad compared to others. */
  tall: number;
  broad: number;
  skin: RGB;
  hair: RGB;
  cut: HairCut;
  face: Face;
  glasses?: RGB;
  top: Top;
  cloth: RGB;
  sleeve: Sleeve;
  /** Bare arms from above the elbow. */
  short: boolean;
  leg: Leg;
  legs: RGB;
  skirt?: { look: Skirt; color: RGB; hem: number };
  shoe: Shoe;
  shoes: RGB;
  /** What it is, its colour, and whether it is carried in the hand or on the back. */
  bag?: { kind: Bag; color: RGB };
  sling?: RGB;
  hat?: { kind: Hat; color: RGB };
  scarf?: RGB;
  gloves?: RGB;
  umbrella: { clear: boolean; color: RGB };
  /** Metres per second. */
  pace: number;
}

// ---- Who is on the street -------------------------------------------------------------------------

const INK: RGB = [27, 28, 32];
const COAL: RGB = [57, 59, 65];
const NAVY: RGB = [37, 41, 55];
const GREY: RGB = [126, 128, 132];
const WHITE: RGB = [234, 233, 228];
const CREAM: RGB = [234, 222, 198];
const BEIGE: RGB = [198, 178, 148];
const CAMEL: RGB = [168, 134, 98];
const BROWN: RGB = [92, 66, 48];
const OLIVE: RGB = [84, 84, 66];
const DENIM: RGB = [76, 91, 116];
const INDIGO: RGB = [43, 50, 68];
const WINE: RGB = [100, 46, 54];
const MUSTARD: RGB = [180, 146, 84];
const SKY: RGB = [158, 176, 196];
const ROSE: RGB = [204, 160, 158];
const PINE: RGB = [52, 70, 62];
const LILAC: RGB = [166, 156, 192];
const RED: RGB = [152, 52, 50];
const YELLOW: RGB = [240, 200, 40];

const SKINS: RGB[] = [[214, 172, 142], [206, 162, 131], [198, 152, 120], [220, 180, 152], [186, 140, 108]];
const HAIRS: [share: number, color: RGB][] = [[52, [24, 21, 20]], [28, [40, 30, 25]], [12, [70, 48, 34]], [5, [112, 76, 48]], [2, [168, 134, 92]], [1, [150, 106, 122]]];

const one = <T>(r: Random, list: readonly T[]): T => list[Math.floor(r() * list.length)];
function weighed<T>(r: Random, list: readonly (readonly [share: number, what: T])[]): T {
  let pick = r() * list.reduce((sum, [share]) => sum + share, 0);
  return (list.find(([share]) => (pick -= share) < 0) ?? list[0])[1];
}
const vary = (r: Random, color: RGB, much = 10): RGB => {
  const v = (r() - 0.5) * 2 * much;
  return color.map((c) => Math.max(8, Math.min(248, c + v + (r() - 0.5) * much * 0.5))) as unknown as RGB;
};

/** Makes someone up. `cold` goes from 0 in summer to 1. */
export function makeUp(r: Random, folk: Folk, cold: number): Person {
  const winter = cold > 0.6;
  const mild = !winter && cold > 0.2;
  const kimonoMan = folk === "kimono" && r() < 0.22;
  const woman = folk === "worker" ? r() < 0.08 : folk === "kimono" ? !kimonoMan : r() < (folk === "office" ? 0.44 : 0.53);
  const child = folk === "child";
  const old = folk === "old";
  const kind: FaceKind = child ? "child" : old ? (woman ? "oldWoman" : "oldMan") : woman ? "woman" : "man";
  const all: Face[] = FACES[kind];
  // Many wear a mask in winter and spring, and fewer in summer.
  const open = all.filter(({ features }) => !features.mask);
  const face = one(r, open.length < all.length && r() < 0.06 + 0.26 * cold ? all.slice(open.length) : open);
  const tall = child ? 1.12 + 0.3 * r() : (woman ? 1.585 : 1.71) + (r() + r() - 1) * 0.11 - (old ? 0.07 : 0);
  const person: Person = {
    folk,
    woman,
    tall,
    broad: child ? 0.94 : 0.93 + 0.13 * r() + (old && !woman ? 0.03 : 0),
    skin: vary(r, one(r, SKINS), 5),
    hair: old ? one(r, [[196, 194, 190], [150, 148, 146], [92, 90, 90], [44, 41, 40]] as RGB[]) : vary(r, folk === "office" || folk === "student" || child ? HAIRS[r() < 0.6 ? 0 : 1][1] : weighed(r, HAIRS), 6),
    cut: child ? (woman ? one(r, ["bob", "tail"] as const) : one(r, ["short", "fringe"] as const)) : woman ? (old ? one(r, ["wave", "bun", "bob", "wave"] as const) : one(r, ["bob", "long", "tail", "long", "wave", "wave", "bun"] as const)) : old ? one(r, ["thin", "crop", "neat", "thin"] as const) : folk === "office" ? one(r, ["neat", "short", "neat", "crop"] as const) : one(r, ["short", "short", "fringe", "crop", "neat"] as const),
    face,
    glasses: r() < (child ? 0.08 : old ? 0.42 : woman ? 0.16 : 0.27) ? one(r, [[26, 26, 30], [26, 26, 30], [92, 62, 40], [150, 152, 156]] as RGB[]) : undefined,
    top: "tee",
    cloth: INK,
    sleeve: "plain",
    short: false,
    leg: "chinos",
    legs: INK,
    shoe: "sneaker",
    shoes: one(r, [WHITE, WHITE, INK, GREY, NAVY] as RGB[]),
    umbrella: r() < 0.5 ? { clear: true, color: WHITE } : { clear: false, color: vary(r, one(r, woman ? [NAVY, ROSE, SKY, WINE, BEIGE, INK, LILAC] : [INK, INK, NAVY, COAL, PINE]), 6) },
    pace: child ? 1.15 + 0.2 * r() : old ? 0.72 + 0.25 * r() : folk === "office" ? 1.32 + 0.22 * r() : folk === "tourist" || folk === "kimono" ? 0.85 + 0.25 * r() : 1.08 + 0.3 * r(),
  };
  const p = person;
  const outer = (list: readonly (readonly [number, Top, readonly RGB[]])[]) => {
    const [, top, colors] = weighed(r, list.map((row) => [row[0], row] as const));
    p.top = top;
    p.cloth = vary(r, one(r, colors), 7);
  };

  if (folk === "kimono") {
    p.top = kimonoMan ? "yukata" : "kimono";
    p.cloth = vary(r, one(r, kimonoMan ? [NAVY, COAL, INDIGO, [72, 66, 58]] : [NAVY, WINE, [190, 208, 214], PINE, LILAC, ROSE, [226, 206, 176], INDIGO, [196, 92, 84]]), 8);
    p.leg = "bare";
    p.legs = p.skin;
    p.shoe = "sandal";
    p.shoes = WHITE;
    if (!kimonoMan) p.cut = "bun";
    if (r() < 0.5 && !kimonoMan) p.sling = one(r, [WINE, CREAM, MUSTARD]);
    return p;
  }
  if (folk === "worker") {
    p.top = "vest";
    p.cloth = one(r, [NAVY, COAL, [96, 104, 112]] as RGB[]);
    p.legs = p.cloth;
    p.shoe = "boot";
    p.shoes = BROWN;
    p.cut = "crop";
    p.hat = { kind: "helmet", color: one(r, [WHITE, YELLOW, [70, 120, 180]] as RGB[]) };
    p.gloves = WHITE;
    p.pace = 1;
    return p;
  }
  if (folk === "student") {
    const summer = cold < 0.15;
    if (woman) {
      Object.assign(p, summer ? { top: "blouse", cloth: WHITE, short: true } : { top: r() < 0.5 ? "knit" : "jacket", cloth: one(r, [NAVY, NAVY, [70, 62, 58], CREAM]), sleeve: "plain" });
      p.skirt = { look: "pleats", color: one(r, [NAVY, COAL, [72, 62, 84], [92, 74, 60]]), hem: 55 };
      p.leg = "socks";
      p.legs = p.skin;
      if (winter && r() < 0.6) outer([[1, "duffle", [NAVY, CAMEL, COAL]]]);
    } else {
      Object.assign(p, summer ? { top: "shirt", cloth: WHITE, short: true } : { top: "stand", cloth: [26, 27, 33] });
      p.leg = "suit";
      p.legs = [28, 29, 35];
    }
    p.shoe = "leather";
    p.shoes = [44, 30, 26];
    p.bag = r() < 0.6 ? { kind: "pack", color: vary(r, one(r, [INK, NAVY, COAL, RED]), 6) } : { kind: "brief", color: NAVY };
    if (winter && r() < 0.6) p.scarf = one(r, [WINE, GREY, CREAM, NAVY, PINE]);
    return p;
  }
  if (child) {
    outer(winter ? [[3, "down", [RED, NAVY, SKY, YELLOW, ROSE]], [1, "duffle", [NAVY, WINE]]] : mild ? [[2, "hoodie", [SKY, RED, GREY, MUSTARD]], [1, "stripes", [NAVY, RED]]] : [[2, "stripes", [NAVY, RED, PINE]], [2, "print", [WHITE, SKY, YELLOW]]]);
    p.sleeve = p.top === "down" ? "down" : p.top === "stripes" ? "stripes" : "plain";
    p.short = !winter && !mild;
    if (woman && r() < 0.6) {
      p.skirt = { look: "pleats", color: one(r, [NAVY, WINE, GREY]), hem: 52 };
      p.leg = "socks";
      p.legs = p.skin;
    } else [p.leg, p.legs] = ["chinos", vary(r, one(r, [NAVY, BEIGE, DENIM, COAL]), 8)];
    // The stiff bag of school children, and the yellow cap for the way to school.
    if (r() < 0.6) p.bag = { kind: "school", color: vary(r, one(r, woman ? [RED, [150, 60, 72], BROWN, LILAC] : [INK, NAVY, BROWN]), 5) };
    if (r() < 0.45) p.hat = { kind: "cap", color: YELLOW };
    return p;
  }
  if (folk === "office") {
    p.shoe = "leather";
    p.shoes = r() < 0.7 ? [24, 22, 22] : [70, 44, 30];
    if (woman) {
      outer(winter ? [[4, "wrap", [BEIGE, CAMEL, COAL, INK, NAVY]], [3, "trench", [BEIGE, [176, 160, 132], NAVY]], [1, "cardigan", [GREY, NAVY]]] : cold > 0.1 ? [[3, "jacket", [NAVY, COAL, BEIGE, INK]], [3, "cardigan", [NAVY, GREY, BEIGE, ROSE]], [1, "trench", [BEIGE]]] : [[3, "blouse", [WHITE, CREAM, SKY, ROSE]], [1, "knit", [WHITE, NAVY]]]);
      p.short = cold < 0.1 && r() < 0.6;
      if (r() < 0.55) {
        p.skirt = { look: "plain", color: vary(r, one(r, [INK, NAVY, COAL, BEIGE, GREY]), 6), hem: 46 + 6 * r() };
        p.leg = "bare";
        // Tights, from thin to thick.
        p.legs = winter || r() < 0.4 ? one(r, [[44, 40, 42], [70, 60, 58], [28, 28, 32]] as RGB[]) : (p.skin.map((v) => v * 0.94) as unknown as RGB);
      } else [p.leg, p.legs] = ["suit", vary(r, one(r, [INK, NAVY, COAL, BEIGE]), 6)];
      p.bag = r() < 0.75 ? { kind: "tote", color: vary(r, one(r, [INK, CAMEL, BEIGE, NAVY, BROWN, CREAM]), 6) } : undefined;
    } else {
      const suit = vary(r, one(r, [NAVY, COAL, INK, [48, 52, 62], [84, 86, 92]]), 5);
      p.top = r() < 0.5 ? "suit" : "suitBlue";
      p.cloth = suit;
      [p.leg, p.legs] = ["suit", suit];
      if (cold < 0.12) Object.assign(p, { top: "shirt", cloth: one(r, [WHITE, WHITE, SKY]), short: r() < 0.5 });
      else if (winter && r() < 0.62) outer([[4, "coat", [COAL, INK, NAVY, CAMEL]], [1, "trench", [BEIGE, NAVY]]]);
      p.bag = r() < 0.62 ? { kind: "brief", color: one(r, [INK, INK, BROWN, NAVY]) } : r() < 0.7 ? { kind: "pack", color: one(r, [INK, COAL, NAVY]) } : undefined;
    }
    if (winter && r() < 0.45) p.scarf = vary(r, one(r, [GREY, WINE, NAVY, CAMEL, INK, CREAM]), 8);
    if (winter && r() < 0.3) p.gloves = INK;
    return p;
  }

  // Everyone else: in town for the day.
  const trip = folk === "tourist";
  if (winter)
    outer(
      woman
        ? [[4, "wrap", [BEIGE, CAMEL, WHITE, COAL, WINE, INK, GREY]], [2, "trench", [BEIGE, OLIVE]], [3, "down", [INK, CREAM, ROSE, BEIGE, NAVY]], [2, "duffle", [NAVY, CAMEL, CREAM, WINE]], [1, "knit", [CREAM, MUSTARD]]]
        : [[4, "down", [INK, NAVY, OLIVE, COAL, BEIGE, RED]], [3, "coat", [INK, COAL, CAMEL, NAVY]], [1, "duffle", [NAVY, CAMEL]], [1, "hoodie", [GREY, INK, PINE]], [1, "trench", [BEIGE, INK]]],
    );
  else if (mild)
    outer(
      woman
        ? [[3, "knit", [CREAM, ROSE, MUSTARD, GREY, SKY, WINE]], [3, "cardigan", [BEIGE, NAVY, ROSE, PINE, LILAC]], [2, "trench", [BEIGE]], [1, "stripes", [NAVY]], [1, "hoodie", [GREY, LILAC, CREAM]]]
        : [[3, "hoodie", [GREY, INK, NAVY, PINE, WINE]], [2, "jacket", [NAVY, OLIVE, BEIGE, COAL]], [2, "knit", [NAVY, GREY, CREAM, WINE]], [2, "shirt", [SKY, WHITE, OLIVE, DENIM]]],
    );
  else
    outer(
      woman
        ? [[3, "blouse", [WHITE, CREAM, SKY, ROSE, LILAC]], [2, "tee", [WHITE, INK, MUSTARD, ROSE]], [2, "stripes", [NAVY, INK]], [1, "print", [WHITE]]]
        : [[3, "tee", [WHITE, INK, NAVY, GREY, OLIVE]], [2, "print", [WHITE, INK, NAVY]], [2, "shirt", [WHITE, SKY, OLIVE]], [1, "stripes", [NAVY, PINE]]],
    );
  p.short = !winter && !mild;
  p.sleeve = p.top === "down" ? "down" : p.top === "knit" ? "knit" : p.top === "stripes" ? "stripes" : "plain";
  if (woman && r() < (old ? 0.3 : 0.52)) {
    const long = r() < 0.55;
    p.skirt = { look: r() < 0.3 ? "flowers" : r() < 0.6 ? "pleats" : "plain", color: vary(r, one(r, [INK, NAVY, BEIGE, WINE, PINE, GREY, CAMEL, CREAM]), 8), hem: long ? 24 + 8 * r() : 50 + 8 * r() };
    p.leg = "bare";
    p.legs = winter || r() < 0.3 ? one(r, [[34, 33, 37], [52, 46, 48]] as RGB[]) : (p.skin.map((v) => v * 0.95) as unknown as RGB);
    if (winter && r() < 0.5) [p.shoe, p.shoes] = ["boot", one(r, [INK, BROWN, CAMEL])];
  } else {
    p.leg = weighed(r, [[5, "jeans"], [4, "chinos"], [1, "sport"]] as [number, Leg][]);
    p.legs = p.leg === "jeans" ? vary(r, one(r, [DENIM, INDIGO, INDIGO, [44, 46, 54], [120, 142, 172]]), 8) : p.leg === "sport" ? one(r, [INK, NAVY]) : vary(r, one(r, [BEIGE, INK, COAL, OLIVE, CREAM, BROWN]), 8);
  }
  if (old) {
    if (r() < 0.45) p.hat = { kind: r() < 0.5 ? "cap" : "sun", color: vary(r, one(r, [BEIGE, NAVY, GREY, OLIVE]), 8) };
    p.shoes = one(r, [BROWN, INK, GREY]);
  } else if (winter && r() < 0.25) p.hat = { kind: "beanie", color: vary(r, one(r, [INK, GREY, MUSTARD, WINE, NAVY, CREAM]), 8) };
  else if (!winter && r() < 0.16) p.hat = { kind: woman && !mild ? "sun" : "cap", color: vary(r, one(r, [INK, BEIGE, NAVY, WHITE]), 6) };
  if (trip || r() < 0.24) p.bag = { kind: "pack", color: vary(r, one(r, [INK, NAVY, OLIVE, GREY, RED, MUSTARD, COAL]), 8) };
  else if (r() < 0.5) p.bag = { kind: "tote", color: vary(r, one(r, [CREAM, WHITE, INK, BEIGE, SKY]), 8) };
  if (!p.bag && r() < 0.6) p.sling = vary(r, one(r, [INK, BROWN, CAMEL, WINE, CREAM]), 6);
  if (winter && r() < 0.4) p.scarf = vary(r, one(r, [WINE, GREY, CREAM, MUSTARD, NAVY, PINE, CAMEL]), 10);
  if (winter && r() < 0.3) p.gloves = one(r, [INK, BROWN, GREY]);
  return p;
}

// ---- Shapes ----------------------------------------------------------------------------------------
// All in centimetres on someone 166 cm tall. X is ahead, y to their left, z up.

/** A cut through a body: height, half its width, how deep it is to the front and to the back; where its middle is, and how square it is (2 for round). */
interface Ring {
  z: number;
  w: number;
  f: number;
  b: number;
  x?: number;
  y?: number;
  e?: number;
}
type Row = readonly [z: number, w: number, f: number, b: number];

/** Bodies without clothes. */
const MAN: Row[] = [[76, 17.0, 10.0, 11.2], [82, 17.2, 10.2, 11.8], [88, 16.8, 10.0, 11.6], [97, 15.0, 9.8, 9.8], [106, 14.6, 10.2, 8.8], [115, 16.0, 10.9, 9.9], [122, 17.0, 11.3, 10.8], [128, 17.4, 10.8, 11.2], [133, 16.6, 9.4, 10.8], [137, 13.0, 7.9, 9.9], [140.5, 8.6, 6.4, 8.2], [144, 6.6, 5.4, 6.8]];
const WOMAN: Row[] = [[76, 17.0, 9.6, 11.8], [82, 17.5, 10.0, 12.4], [88, 16.8, 9.8, 11.8], [97, 13.4, 9.0, 8.8], [106, 12.3, 9.0, 7.6], [115, 13.7, 11.2, 8.6], [121, 14.8, 12.4, 9.5], [127, 15.0, 10.8, 10.1], [133, 14.2, 8.4, 9.8], [137, 11.0, 7.0, 9.0], [140.5, 7.4, 5.7, 7.5], [144, 5.8, 4.8, 6.2]];
const DEG = Math.PI / 180;
const ways = (n: number) => Array.from({ length: n + 1 }, (_, k) => Math.PI * (1 - (2 * k) / n));

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** The row of a table for a height between two of its rows. */
function rowAt(table: readonly (readonly number[])[], z: number): number[] {
  if (z <= table[0][0]) return [...table[0]];
  const i = table.findIndex((row) => row[0] > z);
  if (i < 0) return [...table.at(-1)!];
  const t = (z - table[i - 1][0]) / (table[i][0] - table[i - 1][0]);
  return table[i].map((v, k) => mix(table[i - 1][k], v, t));
}
/** A value for a way around, from a list that goes from the front to the back in degrees. */
function byWay(list: readonly P2[], a: number): number {
  const at = Math.abs(a) / DEG;
  const i = list.findIndex(([to]) => to >= at);
  if (i <= 0) return (list[i] ?? list.at(-1)!)[1];
  const [[a0, v0], [a1, v1]] = [list[i - 1], list[i]];
  return mix(v0, v1, (at - a0) / (a1 - a0));
}
function spotOnRing({ z, w, f, b, x = 0, y = 0, e = 2 }: Ring, a: number): P3 {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const bow = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / e);
  return [x + bow(c) * (c > 0 ? f : b), y + bow(s) * w, z];
}

/** How each piece of clothing falls: height of its hem, how thick it is, how much wider it gets below the hips, and how high its collar goes. */
const FITS: Record<Top, { hem: number; thick: number; flare?: number; collar?: number; sleeve?: number }> = {
  suit: { hem: 74.5, thick: 1.5, flare: 0.1, collar: 146 },
  suitBlue: { hem: 74.5, thick: 1.5, flare: 0.1, collar: 146 },
  jacket: { hem: 76, thick: 1.5, flare: 0.1, collar: 145.5 },
  shirt: { hem: 79, thick: 0.9, collar: 146 },
  tee: { hem: 79, thick: 0.9, collar: 143.5 },
  print: { hem: 79, thick: 1.2, collar: 143.5 },
  stripes: { hem: 80, thick: 0.9, collar: 143.5 },
  hoodie: { hem: 80, thick: 2.2, collar: 146.5, sleeve: 0.9 },
  knit: { hem: 80, thick: 1.6, collar: 146, sleeve: 0.5 },
  down: { hem: 78, thick: 3, collar: 148.5, sleeve: 1.7 },
  cardigan: { hem: 73, thick: 1.5, flare: 0.08, collar: 145 },
  blouse: { hem: 87, thick: 1, collar: 144.5 },
  vest: { hem: 80, thick: 1.6, collar: 146, sleeve: 0.4 },
  stand: { hem: 75, thick: 1.4, flare: 0.05, collar: 148 },
  coat: { hem: 50, thick: 2.4, flare: 0.16, collar: 146.5, sleeve: 0.8 },
  wrap: { hem: 47, thick: 2.3, flare: 0.19, collar: 146, sleeve: 0.9 },
  trench: { hem: 48, thick: 2.3, flare: 0.2, collar: 146.5, sleeve: 0.8 },
  duffle: { hem: 58, thick: 2.8, flare: 0.14, collar: 147, sleeve: 1 },
  kimono: { hem: 7, thick: 1.6, flare: -0.03, collar: 146.5 },
  yukata: { hem: 9, thick: 1.5, flare: 0.0, collar: 146.5 },
};

/**
 * How hair is cut: heights of the lower edge from the front to the back, how thick it is there and on top, and how
 * it falls at the front: straight down, to one side, to both sides, or not at all. Loose hair ends in single locks.
 */
interface Cut {
  edge: P2[];
  thick: P2[];
  top: number;
  front: "down" | "aside" | "apart" | "back";
  loose: number;
}
const CUTS: Record<HairCut, Cut> = {
  short: { edge: [[0, 160.4], [28, 160.6], [46, 158.6], [62, 155], [78, 152.4], [92, 156], [112, 150.6], [140, 147], [180, 146]], thick: [[0, 1], [60, 0.6], [100, 0.6], [180, 0.9]], top: 1.5, front: "aside", loose: 1 },
  crop: { edge: [[0, 161.4], [28, 161.4], [46, 159], [62, 155.4], [78, 152.4], [92, 156], [112, 151.4], [140, 147.8], [180, 147]], thick: [[0, 0.4], [90, 0.25], [180, 0.35]], top: 0.8, front: "back", loose: 0 },
  neat: { edge: [[0, 161.6], [30, 161.6], [46, 159.4], [60, 156], [76, 152.4], [92, 156], [112, 151], [140, 147.4], [180, 146.6]], thick: [[0, 0.7], [60, 0.5], [100, 0.4], [180, 0.6]], top: 1.2, front: "back", loose: 0.6 },
  fringe: { edge: [[0, 158.6], [25, 158.4], [45, 157], [64, 153.4], [80, 151.4], [94, 155], [112, 150], [140, 146.4], [180, 145.4]], thick: [[0, 1.2], [60, 1], [100, 0.9], [180, 1.1]], top: 1.7, front: "down", loose: 1 },
  thin: { edge: [[0, 164.4], [30, 164], [48, 161], [66, 156.4], [82, 152.4], [94, 155.8], [114, 150.4], [140, 147], [180, 146]], thick: [[0, 0.15], [50, 0.25], [90, 0.4], [180, 0.45]], top: 0.25, front: "back", loose: 0 },
  bob: { edge: [[0, 158.4], [28, 158.2], [50, 155.4], [62, 147.8], [76, 143.8], [110, 142.8], [180, 142]], thick: [[0, 1], [60, 1.1], [100, 1.4], [180, 1.4]], top: 1.4, front: "down", loose: 1 },
  wave: { edge: [[0, 162], [26, 161.6], [44, 159], [60, 150], [72, 143], [100, 140.6], [140, 139.6], [180, 139]], thick: [[0, 0.8], [60, 1.2], [100, 1.5], [180, 1.5]], top: 1.5, front: "apart", loose: 1 },
  long: { edge: [[0, 162], [24, 161.8], [43, 159], [59, 149.4], [70, 142], [96, 138.6], [122, 130], [148, 126.6], [180, 126]], thick: [[0, 0.8], [60, 1], [100, 1.2], [180, 1.5]], top: 1.3, front: "apart", loose: 1 },
  tail: { edge: [[0, 161.4], [30, 161.2], [50, 158], [66, 154.2], [82, 152], [94, 155.8], [114, 150.6], [145, 147.4], [180, 146.8]], thick: [[0, 0.5], [90, 0.35], [180, 0.6]], top: 0.8, front: "back", loose: 0.5 },
  bun: { edge: [[0, 161.2], [30, 161], [50, 157.8], [66, 154], [82, 151.8], [94, 155.6], [114, 150.4], [145, 147], [180, 146.4]], thick: [[0, 0.8], [60, 0.6], [180, 0.8]], top: 1.2, front: "back", loose: 0.5 },
};

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

/** Builds people out of cloth, skin and hair, one after the other into the same shell. */
export class Tailor {
  /** Clear umbrellas go into `film`, as one sees what is behind them. */
  constructor(
    private readonly shell: Shell,
    private readonly film: Shell,
    private readonly sheet: Sheet,
  ) {}

  private spot(piece: Piece, x: number, y: number): P2 {
    return this.sheet.at(piece, clamp(x, piece.x + 0.5, piece.x + piece.w - 0.5), clamp(y, piece.y + 0.5, piece.y + piece.h - 0.5));
  }

  /** Lays a picture around rings, from the lowest one up. It reaches `half` to each side, from the front to the back. */
  private wrap(rings: Ring[], at: number[], piece: Piece, half: number, look: Look | ((row: number) => Look), high = (row: number) => rings[row].z): void {
    const rows = rings.map((ring) => at.map((a) => spotOnRing(ring, a)));
    this.shell.skin(rows, this.along(rows, piece, half, high), look, true);
  }
  private along(rows: P3[][], piece: Piece, half: number, high: (row: number) => number): (row: number, k: number) => P2 {
    const far = rows.map((row) => {
      let sum = 0;
      return row.map((p, k) => (sum += k ? hypot(p[0] - row[k - 1][0], p[1] - row[k - 1][1]) : 0));
    });
    return (i, k) => this.spot(piece, half * (1 - (2 * far[i][k]) / (far[i].at(-1)! || 1)), high(i));
  }
  /** Something in one colour, such as a hand or a bag. */
  private plain(rings: Ring[], n: number, look: Look | ((row: number) => Look)): void {
    this.wrap(rings, ways(n), PLAIN, 3, look, () => 4);
  }

  make(slot: number, who: Person): void {
    const { shell } = this;
    const { woman, broad } = who;
    shell.slot = this.film.slot = slot;
    const metres = ([x, y, z]: P3): P3 => [x / 100, y / 100, z / 100];
    shell.place = this.film.place = metres;
    const child = who.folk === "child";
    const table = woman && !child ? WOMAN : MAN;
    const fit = FITS[who.top];
    const long = fit.hem < 70;
    const gown = fit.hem < 20;
    /** The body with a layer of clothes on it, which gets wider below the hips. */
    const body = (z: number, thick: number, flare = 0, hips = 80): Ring => {
      const [, w, f, b] = rowAt(table, z);
      const wide = Math.max(0, hips - z) * flare;
      const over = thick * (z > 138 ? 0.5 : 1);
      return { z, w: (w + wide) * broad + over, f: (f + wide * 0.9) * broad + over, b: (b + wide * 0.7) * broad + over, e: z > 138 ? 2.1 : 2.45 };
    };
    const cloth: Look = { stuff: Stuff.Cloth, color: who.cloth };

    // ---- Trunk
    this.part(Limb.trunk, [0, 0, BONES.hip]);
    if (who.skirt && !(long && fit.hem < who.skirt.hem)) {
      const { look, color, hem } = who.skirt;
      const wide = look === "plain" ? (hem > 40 ? 0.02 : 0.1) : 0.2;
      const cuts = [hem, ...(hem < 40 ? [40, 55] : [56]), 68, 78, 86, 93, 100].filter((z, i) => !i || z > hem + 4);
      // It lies flat under what is worn over it.
      this.wrap(cuts.map((z) => body(z, z > fit.hem - 4 ? 0.3 : 0.8, wide, Math.min(80, fit.hem))), ways(16), SKIRTS[look], AROUND.body, { stuff: Stuff.Cloth, color }, (i) => (look === "plain" ? cuts[i] : mix(41, 98, i / (cuts.length - 1))));
    }
    const collar = fit.collar ?? 145;
    if (who.top === "down") {
      // Every quilt is a roll of its own.
      const rolls = Array.from({ length: 8 }, (_, i) => 72 + i * 9);
      const rows = rolls.flatMap((z) => [body(z, fit.thick - 0.6), body(z + 4.5, fit.thick + (z > 126 ? 0.9 : 1.7))]).filter(({ z }) => z >= 80 && z < 140);
      this.wrap([{ ...body(78, fit.thick - 1.6), z: 78 }, ...rows, body(141, 3.4), { ...body(144, 3.6), z: collar - 3 }, { ...body(144, 2.4), z: collar }], ways(16), TOPS.down, AROUND.body, cloth);
    } else {
      const cuts = [...(gown ? [fit.hem, 24, 42, 60] : long ? [fit.hem, (fit.hem + 74) / 2] : [fit.hem]), 76, 82, 88, 97, 106, 115, 121.5, 127.5, 133, 137, 140.5, 143].filter((z, i) => !i || z > fit.hem + 2.5);
      const rows = cuts.map((z) => body(z, fit.thick + (gown && z < 80 ? -(80 - z) * 0.025 : 0), fit.flare));
      // Belts pull it in.
      const drawn = who.top === "trench" || who.top === "wrap" ? 97 : gown ? 106 : 0;
      for (const ring of rows) if (Math.abs(ring.z - drawn) < 1) Object.assign(ring, { w: ring.w - 1, f: ring.f - 0.7, b: ring.b - 0.5 });
      rows.push({ ...body(144, fit.thick * 0.8), z: collar });
      this.wrap(rows, ways(16), TOPS[who.top], AROUND.body, cloth);
      if (gown && woman) {
        // The knot of the belt lies on the back.
        const back = body(107, fit.thick).b;
        this.wrap([92, 93, 107, 121, 122].map((z, i) => ({ z, w: i % 4 ? 13.5 : 11, f: i % 4 ? 4.4 : 1, b: i % 4 ? 4.6 : 1, x: -back - 2.4, e: 4 })), ways(12), PLAIN, 3, { stuff: Stuff.Cloth, color: [164, 48, 60] }, () => 4);
      }
    }
    if (who.scarf) {
      const look: Look = { stuff: Stuff.Cloth, color: who.scarf };
      const loop = (z: number, out: number): Ring => ({ z, w: 7.2 + out, f: 7 + out, b: 7.4 + out, x: 0.4 });
      this.wrap([loop(139, 0.6), loop(140, 3), loop(143.5, 3.8), loop(146.6, 2.9), loop(147.6, 0.8)], ways(12), SLEEVES.knit, AROUND.arm, look, (i) => 84 + i * 6);
      const lies = body(128, fit.thick);
      this.wrap([[112, 0.2], [112.6, 3.4], [126, 3.6], [140, 3.2]].map(([z, w], i) => ({ z, w, f: i ? 1.1 : 0.2, b: i ? 1.1 : 0.2, x: rowAt(table, z)[2] * broad + fit.thick + (z > 135 ? 1.4 : 0.9) + (who.top === "down" ? 1.6 : 0), y: lies.w * 0.24, e: 3 })), ways(6), SLEEVES.knit, 6, look);
    }
    this.carry(who, (z, a, lift) => spotOnRing(body(z, fit.thick + (who.top === "down" ? 1.2 : 0) + lift, fit.flare), a));

    // ---- Legs
    const apart = (woman ? 8.4 : 8.9) * broad;
    const bare = who.leg === "bare" || who.leg === "socks";
    for (const s of [1, -1]) {
      this.part(s > 0 ? Limb.leftLeg : Limb.rightLeg, [0, (s * apart) / 100, BONES.hip]);
      if (!gown || who.leg) this.leg(who, s * apart, bare, gown ? 40 : long ? Math.min(92, fit.hem + 24) : who.skirt ? Math.min(92, who.skirt.hem + 26) : 92);
      this.shoe(who, s * apart, s);
    }

    // ---- Arms
    const out = (woman && !child ? 14.7 : 16.8) * broad;
    for (const s of [1, -1]) {
      this.part(s > 0 ? Limb.leftArm : Limb.rightArm, [0, (s * out) / 100, BONES.shoulder]);
      this.arm(who, s, out, fit.thick + (fit.sleeve ?? 0), gown);
    }

    // ---- Head
    this.part(Limb.head, [0, 0, BONES.neck]);
    // Children have large heads, and tall people small ones.
    const size = (child ? 1.2 : 1) * clamp((woman ? 0.97 : 1.02) * (1.66 / who.tall) ** (child ? 0.35 : 0.8), 0.9, 1.42);
    const round = size * (1 + (broad - 1) * 0.45);
    shell.place = ([x, y, z]) => (z > 141 ? metres([x * size, y * round, 141 + (z - 141) * size]) : metres([x, y, z]));
    this.head(who, table);
    shell.place = metres;

    // ---- What is only there at times
    this.umbrella(who, s_(out, 2.2));
    this.phone(s_(out));
  }

  private part(part: number, joint: P3): void {
    this.shell.part = part;
    this.shell.joint = joint;
  }

  private leg(who: Person, y: number, bare: boolean, to: number): void {
    const k = who.broad * (who.woman ? 0.96 : 1);
    const slim = who.leg === "jeans" ? 0.9 : who.leg === "sport" ? 1.02 : 1;
    const table: [z: number, along: number, across: number, x: number][] = bare
      ? [[4, 3.5, 3.2, 0], [9, 3.1, 2.8, -0.2], [16, 3.5, 3.2, -0.8], [24, 4.8, 4.4, -1.3], [32, 5.5, 5, -1.4], [40, 4.9, 4.6, -0.8], [47.5, 5.1, 4.9, 0.1], [55, 5.6, 5.4, 0.2], [65, 6.8, 6.5, 0.2], [78, 8, 7.6, 0], [92, 8.4, 7.6, 0]]
      : [[5.6, 3.4, 3.1, 0.4], [4.6, 6.8 * slim, 5.4 * slim, 0.9], [12, 6 * slim, 5.3 * slim, 0], [24, 5.9 * slim, 5.4 * slim, -0.8], [36, 6.2 * slim, 5.8 * slim, -0.9], [47.5, 6.3 * slim, 6 * slim, 0], [58, 6.9 * slim, 6.6 * slim, 0.2], [68, 7.9 * slim, 7.4 * slim, 0.2], [79, 9.1, 8.2, 0], [92, 8.9, 7.3, -0.3]];
    const rows = table.filter(([z]) => z <= to + 4).map(([z, along, across, x]): Ring => ({ z, w: across * k, f: along * k, b: along * k, x, y, e: 2.15 }));
    this.wrap(rows, ways(10), LEGS[who.leg], AROUND.leg, { stuff: bare && who.legs === who.skin ? Stuff.Skin : Stuff.Cloth, color: who.legs });
  }

  /** Lies along x, from the heel to the toes. */
  private shoe(who: Person, y: number, side: number): void {
    const k = (who.woman ? 0.91 : 1) * (who.folk === "child" ? 1.02 : 1);
    const high = who.shoe === "boot" ? 5.5 : who.shoe === "sneaker" ? 0.8 : 0;
    const table: [x: number, half: number, low: number, high: number][] = [[-7.4, 0.4, 1.6, 4], [-6.9, 2.6, 0.1, 6.6 + high], [-4, 3.5, 0, 8.6 + high], [0, 3.7, 0, 9.4 + high], [3.6, 4, 0, 8.8 + high * 0.6], [7.4, 4.5, 0, 6.8], [11.4, 4.9, 0, 5.4], [15, 4.6, 0.1, 4.6], [17.8, 3.1, 0.5, 3.7], [19, 0.4, 1.3, 2.6]];
    const n = 8;
    const rows = table.map(([x, half, low, top]) =>
      Array.from({ length: n + 1 }, (_, i): P3 => {
        const a = (2 * Math.PI * i) / n;
        const bow = (v: number) => Math.sign(v) * Math.abs(v) ** 0.76;
        // The toes point a little outwards.
        return [x * k, y + side * x * 0.07 + bow(Math.sin(a)) * half * k * (Math.cos(a) > 0.1 ? 0.84 : 1), (low + top) / 2 + (bow(Math.cos(a)) * (top - low)) / 2];
      }),
    );
    this.shell.skin(rows, (i, j) => this.spot(SHOES[who.shoe], table[i][0], rows[i][j][2]), { stuff: who.shoe === "leather" ? Stuff.Leather : Stuff.Cloth, color: who.shoes }, true);
  }

  private arm(who: Person, s: number, out: number, thick: number, gown: boolean): void {
    const slim = (who.woman ? 0.85 : 1) * who.broad;
    const middle = (z: number) => s * (out + 0.5 + (134.5 - z) * 0.055);
    const tube = (list: [z: number, r: number, inwards?: number][], over: number): Ring[] => list.map(([z, r, inwards = 0]) => ({ z, w: r * 0.95 * slim + over, f: r * 1.05 * slim + over, b: r * 1.05 * slim + over, y: middle(z) - s * inwards }));
    const skin: Look = { stuff: Stuff.Skin, color: who.skin };
    if (gown) {
      const cut = (z: number, f: number, b: number, w: number, inwards = 0): Ring => ({ z, w, f, b, y: middle(z) - s * inwards, e: 2.6 });
      this.wrap([cut(83, 7, 15, 0.8), cut(84.5, 8.5, 16.5, 2.4), cut(100, 8.4, 15, 3.2), cut(114, 7.6, 12, 4.4), cut(126, 6.8, 8, 5.2), cut(131, 6.2, 6.4, 5.4), cut(134.8, 5.2, 5, 4.6, 0.9), cut(137.4, 3.2, 3, 2.8, 2.4), cut(138.8, 0.2, 0.2, 0.2, 4)], ways(10), SLEEVES.plain, AROUND.arm, { stuff: Stuff.Cloth, color: who.cloth });
    } else {
      const from = who.short ? 116 : 83;
      const cuts: [number, number, number?][] = [[88, 3.5], [97, 3.9], [104, 4.2], [107.5, 4.2], [111, 4.3], [119, 4.7], [126, 5.1], [131, 5.2], [134.4, 4.7, 0.6], [136.9, 3.3, 1.9], [138.2, 1.7, 3.6]];
      const rows = tube(cuts.filter(([z]) => z > from + 2), thick * 0.72);
      const cuff = who.short ? 5.4 : 3.5;
      rows.unshift(...tube([[from + 0.6, cuff - 1.1], [from, cuff]], thick * 0.6));
      rows.push(...tube([[138.8 + thick * 0.3, 0.3, 4.6]], 0));
      this.wrap(rows, ways(8), SLEEVES[who.sleeve], AROUND.arm, { stuff: Stuff.Cloth, color: who.cloth });
      if (who.short) this.plain(tube([[82.5, 2.3], [90, 3.1], [98, 3.7], [107.5, 3.6], [119, 4.3]], 0), 8, skin);
    }
    const hand: Look = who.gloves ? { stuff: Stuff.Cloth, color: who.gloves } : skin;
    const small = (who.woman ? 0.9 : 1) * (who.folk === "child" ? 0.96 : 1);
    const palm = (z: number, f: number, w: number, x: number, inwards = 0.4): Ring => ({ z: 83.5 + (z - 83.5) * small, w: w * small, f: f * small, b: f * small, x: x * small, y: middle(z) - s * inwards * small, e: 2.4 });
    const wrist = [palm(77.4, 4, 1.45, 0.4), palm(80.4, 3.2, 1.6, 0.2), palm(83.8, 2.5, 2, 0), palm(89, 2.5, 2.1, 0)];
    const holds = s > 0 && (who.bag?.kind === "brief" || who.bag?.kind === "tote");
    if (holds) this.wrap([palm(72.4, 0.3, 0.2, 0.6, 1.4), palm(72.7, 3.1, 1.5, 0.6, 1.3), palm(74, 3.9, 2.05, 0.5, 1.1), palm(75.6, 4, 1.9, 0.5, 0.8), ...wrist], ways(10), HAND, 10, hand, (i) => [64, 65, 69, 73, 77, 80, 84, 88][i]);
    else {
      this.wrap([palm(73.6, 0.4, 0.3, 0.4, 0.5), palm(73.9, 3.6, 0.9, 0.5, 0.5), palm(75, 4, 1.35, 0.5), ...wrist], ways(10), HAND, 10, hand, (i) => [73.6, 74, 75, 77, 80, 84, 88][i]);
      // Four fingers, a little bent as they hang
      for (const [x, z, long, r] of [[3.05, 74.9, 7.2, 0.8], [1.15, 74.6, 8.1, 0.84], [-0.8, 74.8, 7.6, 0.8], [-2.6, 75.4, 6.1, 0.7]] as const)
        this.plain([[1, 0.12, 2.9], [0.97, 0.55, 2.75], [0.74, 0.8, 1.75], [0.46, 0.88, 1], [0.2, 0.94, 0.65], [0, 1, 0.5]].map(([t, k, inwards]) => palm(z - long * t * (1 - 0.07 * t), r * k, r * k * 0.94, x + 0.9 * t, inwards)), 7, hand);
    }
    this.plain([palm(72.4, 0.2, 0.2, 5.3, 1.5), palm(72.9, 0.75, 0.7, 5.25, 1.45), palm(75, 1, 0.95, 4.9, 1.3), palm(78, 1.15, 1.05, 3.9, 1.1), palm(81.4, 1.4, 1.2, 2.3, 0.7)], 7, hand);
  }

  private head(who: Person, table: Row[]): void {
    const { shell } = this;
    const { face: { features, piece }, cut, skin } = who;
    /** The head at a height, seen from above. */
    const skull = (at: number): Ring => {
      const [z, w, f, b, e] = headAt(at, features.jaw);
      // Below the neck it is the chest, close under the clothes.
      return z < 137 ? { z, w: w * who.broad, f: (rowAt(table, z)[2] - 0.7) * who.broad, b, e } : { z, w, f, b, e };
    };
    const look: Look = { stuff: Stuff.Skin, color: skin };
    const heights = FACE_ROWS.filter((z) => cut === "thin" || z < 163);
    const around = heights.map(faceWays);
    const rows = heights.map((z, i) =>
      around[i].map((a): P3 => {
        const [x, y] = spotOnRing(skull(z), a);
        return [Math.abs(a) < 1.5 ? x + faceAt(features, y, z) : x, y, z];
      }),
    );
    shell.skin(rows, (i, k) => this.spot(piece, onPicture(rows[i][k][1], around[i][k]), heights[i]), { ...look, extra: 1 }, true);
    if (!["bob", "wave", "long"].includes(cut)) this.ears({ ...look, color: [skin[0], skin[1] * 0.93, skin[2] * 0.91] });
    if (who.glasses) this.glasses(who.glasses);
    this.hair(who, skull);
  }

  private ears(look: Look): void {
    // From behind the ear over its rim to its middle: how large, and how far out.
    const rings: P2[] = [[0.72, -0.9], [1, -0.25], [1.02, 0.12], [0.88, 0.2], [0.74, -0.12], [0.45, -0.5], [0.12, -0.62]];
    for (const s of [1, -1])
      this.shell.skin(
        rings.map(([k, out]) =>
          Array.from({ length: 15 }, (_, i): P3 => {
            const a = s * ((2 * Math.PI * i) / 14);
            const [p, q] = [Math.cos(a) * 1.65 * k * (1 + 0.2 * Math.sin(a)), Math.sin(a) * 3.05 * k];
            // The rear edge stands away from the head.
            return [-0.9 + p - q * 0.2, s * (7.95 + out - p * 0.34 + q * 0.06), 152.9 + q + p * 0.12];
          }),
        ),
        () => this.spot(PLAIN, 4, 4),
        look,
        true,
      );
  }

  private glasses(color: RGB): void {
    const look: Look = { stuff: Stuff.Leather, color };
    const at = () => this.spot(PLAIN, 4, 4);
    for (const s of [1, -1]) {
      const rim = (k: number, x: number) =>
        Array.from({ length: 17 }, (_, i): P3 => {
          const [c, d] = [Math.cos((-2 * Math.PI * i) / 16), Math.sin((-2 * Math.PI * i) / 16)];
          const [y, z] = [Math.sign(c) * Math.abs(c) ** 0.7 * (2.55 + k), Math.sign(d) * Math.abs(d) ** 0.7 * (1.85 + k)];
          return [x - 0.012 * (3.2 + s * y) ** 2, s * 3.2 + y, 154.3 + z];
        });
      this.shell.skin([rim(0.02, 10.25), rim(0.16, 10.3), rim(0.16, 10.55), rim(-0.08, 10.6), rim(-0.12, 10.35)], at, look, true);
      const side = [[9.95, 5.85, 155], [8.6, 7.1, 155.1], [4, 7.95, 155.2], [-0.4, 8.05, 155.1], [-2.2, 7.7, 153.6]].map(([x, y, z]): P3[] => [[x, s * y, z - 0.2], [x, s * (y + 0.12), z], [x, s * y, z + 0.2]]);
      this.shell.skin(s > 0 ? side.map((row) => row.reverse()) : side, at, look);
    }
    this.shell.skin([[154.75, 0.35], [155, 0.6], [155.2, 0.35]].map(([z, x]): P3[] => [[10.2 + x * 0.4, 0.75, z], [10.35 + x * 0.6, 0, z + 0.1], [10.2 + x * 0.4, -0.75, z]]), at, look);
  }

  /** A second skin over the head, thin where it begins, with single locks over it. */
  private hair(who: Person, skull: (z: number) => Ring): void {
    const { shell } = this;
    const { cut, hat } = who;
    const { edge, thick, top, front, loose } = CUTS[cut];
    const look: Look = { stuff: Stuff.Hair, color: who.hair };
    // A hat presses it down.
    const press = hat ? 0.35 : 1;
    const crown = 166.3 + top * press;
    const over = (z: number, a: number, lift: number): P3 => {
      // What hangs below the head falls outside of the collar.
      const low = Math.max(0, 149 - z);
      const from = clamp(z - top * press * clamp((z - 152) / 14, 0, 1), 149, 166.3);
      const [x, y] = spotOnRing(skull(from), a);
      const out = lift + low * (Math.abs(a) > 110 * DEG ? 0.17 : 0.03);
      return [x + Math.cos(a) * out, y + Math.sin(a) * out, z];
    };
    const steps = [0, 0.1, 0.22, 0.36, 0.5, 0.64, 0.76, 0.86, 0.94, 1];
    const hairWays = ways(26);
    // No two heads are the same.
    const r = randomFrom(1 + Math.floor(who.tall * 1e5 + who.broad * 1e4));
    const [one_, two] = [r() * 9, r() * 9];
    const rough = (cut === "thin" || cut === "crop" ? 0.1 : 0.24 + 0.2 * loose) * press;
    const deep = (z: number, a: number) => (byWay(thick, a) + rough * (Math.sin(a * 5 + z * 0.55 + one_) + 0.7 * Math.sin(a * 3 - z * 0.8 + two))) * (z > 154 ? press : 1);
    const round = (z: number) => (z > 162 ? mix(1, 0.4, (z - 162) / (crown - 162)) : 1);
    const strands = steps.map((t, i) =>
      hairWays.map((a): P3 => {
        if (i === steps.length - 1) return [-0.6, 0, crown];
        const low = byWay(edge, a) - 1.1 + rough * 1.6 * Math.sin(a * 4 + one_);
        // Rows lie closer together at the top, where it is round.
        const z = mix(low, crown - 0.12, 1 - (1 - t) ** 1.25);
        return over(z, a, Math.max(0.25, deep(z, a)) * (i ? 1 : 0.7) * round(z));
      }),
    );
    shell.skin(strands, (i, k) => this.spot(HAIR, (hairWays[k] / Math.PI) * AROUND.head, i ? 39 - (crown - strands[i][k][2]) * (32 / (crown - strands[0][k][2])) : 0), look, true);

    // ---- Locks, from the tip up. They are only there close by.
    shell.near = true;
    const lay = (middle: P3[], left: P3[], wide: number) => {
      const cell = (Math.floor(r() * 4) + 0.5) * LOCK.wide;
      const rows = middle.map((p, i): P3[] => {
        const d = minus(left[i], p);
        const half = (wide / 2 / (hypot(...d) || 1)) * Math.min(1, 0.25 + hypot(p[0] + 0.6, p[1]) / 6);
        return [1, 0, -1].map((side) => p.map((v, k) => v + side * d[k] * half) as P3);
      });
      shell.skin(rows, (i, k) => this.spot(LOCKS, cell + (1 - k) * (LOCK.wide / 2 - 0.25), (LOCK.long - 0.4) * (i / (rows.length - 1)) + 0.2), look);
    };
    const fall = (a0: number, a1: number, z0: number, z1: number, lift: number, wide = 3.4) => {
      const n = z1 < 146 ? 8 : 6;
      const path = Array.from({ length: n }, (_, i): [z: number, a: number, out: number] => {
        const t = 1 - i / (n - 1);
        const z = mix(z1, z0, 1 - t ** 1.3);
        const a = mix(a0, a1, t ** 0.8) * DEG;
        // It comes out of the hair below it.
        return [z, a, (Math.max(0.2, deep(z, a)) + lift * Math.sin(Math.PI * Math.min(0.95, 0.1 + t))) * round(z) + 0.12 - 0.5 * Math.max(0, 1 - t * 4)];
      });
      lay(path.map(([z, a, out]) => over(z, a, out)), path.map(([z, a, out]) => over(z, a + 0.05, out - 0.05)), wide);
    };
    const roots = hat ? 157.5 : crown - 0.3;
    if (loose) {
      // Around the sides and the back, in two layers
      for (let a = 62; a < 180; a += 15)
        for (const s of [1, -1]) {
          const at = a + (r() - 0.5) * 9;
          const z = byWay(edge, at * DEG);
          if (hat && z > 153) continue;
          fall(s * at * 0.94, s * at, roots, z - 0.7 - 1.3 * r() * loose, 0.15 + 0.3 * r());
          if (!hat && loose > 0.8) fall(s * (at + 7) * 0.9, s * (at + 7), roots, z + 2.5 + 2.5 * r(), 0.3 + 0.35 * r());
        }
    }
    const side = r() < 0.5 ? 1 : -1;
    if (!hat && front === "down") for (let a = -50; a <= 50; a += 11) fall(a * 0.55, a + (r() - 0.5) * 9, crown - 0.3, byWay(edge, a * DEG) - 0.4 - 0.9 * r(), 0.25 + 0.4 * r(), 3);
    else if (!hat && front === "aside") for (let a = -52; a <= 52; a += 10) fall(side * (30 + a * 0.25), side * (a - 16) + (r() - 0.5) * 10, crown - 0.3, byWay(edge, a * DEG) - 0.5 + 2.4 * r() - (a < 0 ? 0.8 : 0), 0.4 + 0.6 * r(), 2.8);
    else if (front === "apart")
      // From the parting to both sides, past the eyes
      for (const s of [1, -1]) for (let k = 0; k < 6; k++) fall(side * 14 + s * k * 9, s * (62 + k * 4 + 5 * r()), (hat ? 158.5 : 164.8) + 0.3 * k * (hat ? 0 : 1), byWay(edge, (64 + k * 6) * DEG) + 0.5 - 2 * r(), 0.3 + 0.3 * r(), 3.2);
    else if (!hat && cut === "neat") for (let k = 0; k < 9; k++) fall(side * 34, -side * (34 - k * 14) + 4 * r(), crown - 1 + 0.6 * r(), mix(161.4, 158, Math.abs(k - 3) / 6), 0.25 + 0.3 * r(), 3);
    shell.near = false;

    if (cut === "tail") {
      const lock = (z: number, x: number, w: number): Ring => ({ z, w, f: w * 0.8, b: w * 0.8, x });
      this.wrap([lock(133.6, -13.4, 0.2), lock(136, -13.6, 1.2), lock(143, -14, 2.1), lock(150, -13.4, 2.3), lock(155, -11.6, 1.8), lock(157.6, -10, 1.1)], ways(8), HAIR, AROUND.head, look, (i) => 4 + i * 6);
      shell.near = true;
      for (let k = 0; k < 5; k++) {
        const a = (k - 2) * 0.9;
        const at = (d: number) => [[131 + 3 * r(), -13.2, 0.8], [139, -14.2, 1.9], [147, -14.4, 2.4], [153, -12.6, 2.2], [157, -10.4, 1.2]].map(([z, x, w]): P3 => [x - Math.cos(a + d) * w * 0.8, -Math.sin(a + d) * w, z]);
        lay(at(0), at(0.1), 3);
      }
      shell.near = false;
    } else if (cut === "bun") {
      const up = who.folk === "kimono" ? 158 : 154;
      const knot = (z: number, w: number): Ring => ({ z: up + z, w, f: w * 0.85, b: w * 0.85, x: -11.2 });
      this.wrap([knot(-3.4, 0.3), knot(-2.8, 1.9), knot(-1.4, 3), knot(0, 3.4), knot(1.5, 3), knot(2.8, 2), knot(3.5, 0.3)], ways(12), HAIR, AROUND.head, look, (i) => 8 + i * 4);
      if (who.folk === "kimono") for (const [y, z, color] of [[2.8, 1.5, [214, 66, 84]], [4.2, -0.6, [246, 226, 214]], [1.2, 3.2, [236, 190, 92]]] as [number, number, RGB][]) this.plain([-1, 0, 1].map((t) => ({ z: up + z + t * 1.2, w: t ? 0.2 : 1.3, f: t ? 0.2 : 1.1, b: t ? 0.2 : 1.1, x: -8.8, y })), 6, { stuff: Stuff.Cloth, color });
    }
    if (hat) this.hat(hat, (z, a, lift) => over(Math.min(z, crown - 0.2), a, byWay(thick, a) * press + lift), crown);
  }

  /** `over` is a spot some way out of the hair. */
  private hat({ kind, color }: { kind: Hat; color: RGB }, over: (z: number, a: number, lift: number) => P3, crown: number): void {
    const { shell } = this;
    const around = ways(24);
    const felt: Look = { stuff: kind === "helmet" ? Stuff.Leather : Stuff.Cloth, color };
    const [low, lift, high] = { cap: [158, 0.9, 1.2], beanie: [156.4, 1.1, 2.4], sun: [158.4, 1.1, 1.4], helmet: [157.4, 2.2, 3] }[kind];
    const roof = crown + high;
    const knit = kind === "beanie";
    // A beanie is turned up at its edge.
    const steps: P2[] = knit ? [[0, 0.1], [0.01, 1.15], [0.2, 1.3], [0.4, 1.25], [0.42, 0.75], [0.62, 0.95], [0.8, 0.9], [0.92, 0.6], [0.98, 0.3], [1, 0]] : [[0, 0.1], [0.02, 1], [0.2, 1], [0.4, 1], [0.6, 0.95], [0.78, 0.8], [0.9, 0.55], [0.97, 0.3], [1, 0]];
    const dome = steps.map(([t, much], i): P3[] =>
      around.map((a) => {
        if (i === steps.length - 1) return [-0.4, 0, roof];
        // It has the shape of the head, but is a little higher.
        const z = mix(low + (knit ? 1.4 * Math.cos(a) : 0), crown - 0.04, 1 - (1 - t) ** 1.35);
        const [x, y] = over(z, a, lift * much);
        return [x, y, z + (high * (z - low)) / (crown - low)];
      }),
    );
    shell.skin(dome, (i, k) => (knit ? this.spot(SLEEVES.knit, ((around[k] / Math.PI) * 4 % 1) * 17, 80 + i * 4.5) : this.spot(PLAIN, 4, 4)), felt, true);
    if (knit) return;
    // A peak in front, or a brim all around.
    const whole = kind === "sun";
    const [reach, drop] = kind === "cap" ? [7, 1.4] : whole ? [8, 2.4] : [3.4, 0.8];
    const rim = whole ? around : [70, 50, 28, 0, -28, -50, -70].map((a) => a * DEG);
    const at = (far: number) => rim.map((a): P3 => {
      const [x, y] = over(low + 0.4, a, lift - 0.2);
      const out = far * (whole ? 1 : Math.cos(a * 1.18));
      return [x + Math.cos(a) * reach * out, y + Math.sin(a) * reach * out * (whole ? 1 : 0.4), low + 0.4 - drop * out * (whole ? 1 : Math.cos(a))];
    });
    shell.skin([at(1), at(0.5), at(0)], () => this.spot(PLAIN, 4, 4), felt, whole);
  }

  /** Bags, on the back, over the shoulder or in the hand. */
  private carry(who: Person, on: (z: number, a: number, lift: number) => P3): void {
    const { bag, sling } = who;
    const strap = (path: P2[], wide: number, look: Look) => {
      // Close together where it bends over the shoulder.
      const fine = path.flatMap(([z, a], i): P2[] => {
        if (!i) return [[z, a]];
        const [y, b] = path[i - 1];
        const parts = Math.max(z, y) > 130 ? 4 : 2;
        return Array.from({ length: parts }, (_, k) => [mix(y, z, (k + 1) / parts), mix(b, a, (k + 1) / parts)]);
      });
      // Collars and lapels lie below it.
      const lift = (z: number) => 0.75 + 1.1 * clamp((z - 126) / 9, 0, 1);
      const line = fine.map(([z, a]) => on(z, a * DEG, lift(z)));
      const rows = line.map((p, i): P3[] => {
        const [z, a] = fine[i];
        const way = minus(line[Math.min(line.length - 1, i + 1)], line[Math.max(0, i - 1)]);
        const away = cross(minus(on(z, a * DEG + 0.06, 0.75), on(z, a * DEG - 0.06, 0.75)), minus(on(z + 0.8, a * DEG, 0.75), on(z - 0.8, a * DEG, 0.75)));
        const side = cross(way, away);
        const l = hypot(...side) || 1;
        return [1, -1].map((s) => p.map((v, k) => v + (s * side[k] * wide) / 2 / l) as P3);
      });
      this.shell.skin(rows, () => this.spot(PLAIN, 4, 4), look);
    };
    if (sling) {
      const look: Look = { stuff: Stuff.Leather, color: sling };
      strap([[96, -78], [106, -46], [118, -16], [128, 14], [136, 42], [140.4, 74], [140.4, 104], [136, 138], [126, 166], [112, 196], [100, 232], [94, 262]], 2, look);
      const [, y] = on(90, -Math.PI / 2, 0);
      this.plain([[80.5, 0.5], [81.5, 0.95], [94, 1], [97.5, 0.8], [98, 0.2]].map(([z, k]) => ({ z, w: 3 * k, f: 9.5 * k, b: 9.5 * k, y: y - 3, x: 0.5, e: 4 })), 10, look);
    }
    if (!bag) return;
    const { kind, color } = bag;
    const look: Look = { stuff: kind === "tote" || kind === "pack" ? Stuff.Cloth : Stuff.Leather, color };
    if (kind === "pack" || kind === "school") {
      const [back] = on(120, Math.PI, 0);
      const pack = kind === "pack";
      const [low, high, wide, deep] = pack ? [94, 137, 14.6, 8] : [103, 135, 12.6, 8.4];
      const cuts: P2[] = pack ? [[0, 0.1], [0.02, 0.82], [0.12, 1], [0.5, 1.02], [0.84, 0.95], [0.96, 0.7], [1, 0.1]] : [[0, 0.1], [0.01, 0.95], [0.1, 1], [0.8, 1], [0.95, 0.94], [1, 0.8], [1.02, 0.1]];
      const rows = cuts.map(([t, k]) => ways(12).map((a) => spotOnRing({ z: mix(low, high, t), w: wide * k, f: deep * k, b: deep * k, x: back - deep + 0.4, e: pack ? 3.4 : 5 }, a)));
      this.shell.skin(rows, (i, k) => this.spot(BAGS[kind], BAGS[kind].w / 2 - rows[i][k][1], rows[i][k][2] - low), look, true);
      const dark: Look = { stuff: Stuff.Cloth, color: color.map((v) => v * 0.7) as unknown as RGB };
      for (const s of [1, -1]) strap([[104, 64], [114, 46], [124, 40], [133, 42], [138.6, 56], [140.4, 84], [139, 122], [135, 146], [128, 158]].map(([z, a]): P2 => [z, a * s]), 4, pack ? dark : look);
      return;
    }
    // In the left hand, so that the right one is free for an umbrella.
    const y = (who.woman ? 14.7 : 16.8) * who.broad + 0.5 + (134.5 - 74.5) * 0.055;
    this.part(Limb.leftHand, [0.006, y / 100, BONES.grip]);
    const brief = kind === "brief";
    const [low, high, long, wide] = brief ? [38, 66, 19, 4.6] : [30, 65, 16.5, 5.4];
    const cuts: P2[] = brief ? [[0, 0.1], [0.01, 0.94], [0.08, 1], [0.9, 1], [0.99, 0.88], [1, 0.1]] : [[0, 0.1], [0.01, 0.86], [0.1, 0.96], [0.97, 1], [1, 0.96], [0.985, 0.7]];
    // Each side has the picture the right way round.
    for (const s of [1, -1]) {
      const rows = cuts.map(([t, k], i) => {
        const ring: Ring = { z: mix(low, high, t), w: wide * (brief ? k : i > 3 ? 0.62 : k), f: long * k, b: long * k, y, x: 0.6, e: brief ? 6 : 4 };
        return Array.from({ length: 7 }, (_, j) => spotOnRing(ring, ((s > 0 ? 6 : 0) - j) * (Math.PI / 6)));
      });
      // Seen from outside, points go to the left.
      this.shell.skin(rows, (i, k) => this.spot(BAGS[kind], BAGS[kind].w / 2 - s * (rows[i][k][0] - 0.6), rows[i][k][2] - low), look);
    }
    for (const s of [1, -1]) {
      const [foot, half] = brief ? [5.5, 0.9] : [8, 1.1];
      const at = (z: number, x: number, in_: number): P3[] => [1, -1].map((e): P3 => [0.6 + x + e * half * (z > 72 ? 0.2 : 1), y + s * in_, z + (z > 72 ? e * half * 0.8 : 0)]);
      this.shell.skin([at(high - 1, foot, brief ? 0.8 : 3), at(73.2, 3, 0.7), at(74.4, 0, 0.5)], () => this.spot(PLAIN, 4, 4), look);
      this.shell.skin([at(high - 1, -foot, brief ? 0.8 : 3), at(73.2, -3, 0.7), at(74.4, 0, 0.5)], () => this.spot(PLAIN, 4, 4), look);
    }
    this.part(Limb.trunk, [0, 0, BONES.hip]);
  }

  /** Open, held up by the right hand. It leans back, so that its middle is over the head. */
  private umbrella(who: Person, grip: P3): void {
    this.part(Limb.umbrella, grip);
    const { shell } = this;
    const [hx, hy, hz] = grip.map((v) => v * 100);
    const { clear, color } = who.umbrella;
    const way: P3 = [-0.24, 0.17, 0.956];
    const at = (h: number, x = 0, y = 0): P3 => [hx + way[0] * h + x, hy + way[1] * h + y, hz + way[2] * h - x * way[0] - y * way[1]];
    const metal: Look = { stuff: Stuff.Leather, color: [198, 200, 204] };
    const rod = (from: number, to: number, r: number, look: Look) => {
      const rows = [from, to].map((h) => ways(5).map((a) => at(h, Math.cos(a) * r, Math.sin(a) * r)));
      shell.skin(rows, () => this.spot(PLAIN, 4, 4), look, true);
    };
    rod(-13, 6, 1.1, { stuff: Stuff.Leather, color: clear ? [236, 238, 240] : [58, 40, 28] });
    rod(5, 76, 0.45, metal);
    rod(53, 57, 1, { stuff: Stuff.Leather, color: [226, 228, 230] });
    const cover = clear ? this.film : shell;
    cover.part = shell.part;
    cover.joint = shell.joint;
    const radius = who.folk === "child" ? 40 : 49;
    // From the edge up to the tip. Between two ribs the cloth hangs through a little.
    const rings: [r: number, h: number, y: number][] = [[1, 56, 0], [0.8, 62.4, 13], [0.52, 68, 30], [0.24, 71.6, 46], [0, 73.4, 59.6]];
    /** A thin rod away from the stick, over points at some distance and height. */
    const rib = (a: number, path: [r: number, h: number][], look: Look) => {
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const rows = path.map(([r, h]) => [[0.24, 0], [-0.12, 0.21], [-0.12, -0.21], [0.24, 0]].map(([up, side]) => at(h + up, c * r * radius - s * side, s * r * radius + c * side)));
      shell.skin(rows, () => this.spot(PLAIN, 4, 4), look, true);
    };
    for (let k = 0; k < 8; k++) {
      const [a0, a1] = [k, k + 1].map((n) => (n * Math.PI) / 4);
      // The ribs, and what holds them up from the stick. From afar they are too thin to be seen.
      shell.near = true;
      rib(a0, [[1.03, 54.8], [0.8, 62], [0.52, 67.6], [0.01, 73]], metal);
      rib(a0, [[0.02, 55], [0.5, 67.6]], metal);
      shell.near = false;
      const rows = rings.map(([r, h]) =>
        [1, 0.5, 0].map((t): P3 => {
          const a = mix(a0, a1, t);
          const flat = r * radius * (t === 0.5 ? 0.945 : 1);
          return at(h - (t === 0.5 ? r * 0.7 : 0), Math.cos(a) * flat, Math.sin(a) * flat);
        }),
      );
      cover.skin(rows, (i, j) => (clear ? [0, rings[i][2]] : this.spot(UMBRELLA, (j - 1) * 23.4 * rings[i][0], rings[i][2])), { stuff: Stuff.Umbrella, color });
    }
  }

  /** A phone in front of the chest, with its screen to the face. */
  private phone(grip: P3): void {
    this.part(Limb.phone, grip);
    const [hx, hy, hz] = grip.map((v) => v * 100);
    const [up, out]: [P3, P3] = [[0.8, 0.12, 0.588], [-0.592, 0, 0.806]];
    const at = (u: number, v: number, w: number): P3 => [hx + 0.9 + up[0] * u + out[0] * w, hy + v + up[1] * u, hz + 3.3 + up[2] * u + out[2] * w];
    const [l, w] = [7.4, 3.6];
    const shell: Look = { stuff: Stuff.Leather, color: [30, 31, 35] };
    const grey = this.spot(PLAIN, 4, 4);
    const all: P2[] = [grey, grey, grey, grey];
    const c = (u: number, v: number, t: number) => at(u * l, v * w, t);
    this.shell.face([c(-1, -1, -0.8), c(1, -1, -0.8), c(1, 1, -0.8), c(-1, 1, -0.8)], shell, all);
    for (const [[u0, v0], [u1, v1]] of [[[-1, 1], [-1, -1]], [[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]]]) this.shell.face([c(u0, v0, -0.8), c(u1, v1, -0.8), c(u1, v1, 0), c(u0, v0, 0)], shell, all);
    this.shell.face([c(-1, 1, 0), c(-1, -1, 0), c(1, -1, 0), c(1, 1, 0)], shell, all);
    this.shell.face([c(-0.95, 0.9, 0.06), c(-0.95, -0.9, 0.06), c(0.95, -0.9, 0.06), c(0.95, 0.9, 0.06)], { stuff: Stuff.Screen }, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }
}

/** Where the right hand holds something, while the arm hangs down. */
const s_ = (out: number, inwards = 0): P3 => [0.006, -(out + 0.5 + (134.5 - 74.5) * 0.055 - inwards) / 100, BONES.grip];

/** Every picture that people need. */
export const PEOPLE_PIECES: Piece[] = [...Object.values(TOPS), ...Object.values(SKIRTS), ...Object.values(SLEEVES), ...Object.values(LEGS), ...Object.values(SHOES), ...Object.values(FACES).flat().map(({ piece }) => piece), HAIR, LOCKS, HAND, ...Object.values(BAGS), UMBRELLA, PLAIN];

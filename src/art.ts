import type { Light, Region } from "./mesh";

/**
 * Where everything is on the sheet of posters in art/posters.webp: photographs of dishes and places in Japan with
 * writing on them, and old posters and flyers as they were printed. All of them are free for everybody to use, and
 * art/README.md says where each one comes from.
 */
export interface Picture {
  region: Region;
  /** The light that it throws on the street when there are lamps in it. */
  glow: Light;
}

const SIZE = 4096;
/** From afar, a picture would take on the colours of its neighbours along so many pixels. */
const EDGE = 3;

/** Light from a short colour: red, green and blue, each from 0 to f. */
export const lightOf = (color: string): Light => [...color].map((c) => parseInt(c, 16) / 15) as unknown as Light;

/**
 * Pictures of one size in rows, by their names: each has its light, see `lightOf`. The sheet counts
 * from its top left corner, and so does the graphics chip here.
 */
function rows<Name extends string>(lights: Record<Name, string>, top: number, wide: number, high: number): Record<Name, Picture> {
  const across = Math.round(SIZE / wide);
  const place = ([name, light]: [string, string], i: number): [string, Picture] => {
    const [x, y] = [(i % across) * wide, top + Math.floor(i / across) * high];
    const region: Region = [(x + EDGE) / SIZE, (y + high - EDGE) / SIZE, (x + wide - EDGE) / SIZE, (y + EDGE) / SIZE];
    return [name, { region, glow: lightOf(light) }];
  };
  return Object.fromEntries(Object.entries<string>(lights).map(place)) as Record<Name, Picture>;
}

/** Tall posters with the shape of paper, sharp enough for shelters and walls of houses. */
export const LARGE = rows(
  {
    ramen: "f97", sushi: "fa5", tensoba: "fb7", gyudon: "f85", takoyaki: "f84", yakitori: "f74", latte: "fdb", coffee: "ffe",
    fuji: "38f", onsen: "fa8", otaru: "def", kimono: "fbf", jellyfish: "74f", fireworks: "f9a", robe: "f43", actor: "fa5",
  },
  0, 512, 724,
);
/** Smaller ones for walls and windows. Those from `nara` to `gifu`, and from `subway` to `peace`, were printed about a hundred years ago. */
export const SMALL = rows(
  {
    sweets: "fcb", okonomiyaki: "f96", soba: "fdc", blossom: "fab", maple: "f88", bamboo: "cf6", redFuji: "fec", rain: "fed", tokyo: "f9a", nara: "fc7",
    pagoda: "fc4", gifu: "faa", gates: "f22", subway: "fa7", store: "f86", fashion: "fa4", soap: "f76", card: "f81", peace: "fc8", miyajima: "77f",
  },
  1448, 409.6, 578,
);
/** Lying ones, half as wide again as they are high: flyers of shops from about 1903, an exhibition, and a menu with photographs. */
export const FLYERS = rows({ umbrellas: "fb8", harps: "fb6", cloth: "fa7", fish: "f87", cakes: "fb8", combs: "fc9", wave: "ffc", dishes: "fda" }, 2604, 512, 341);
/** Long cloths: for safe roads, a sale, against fires, and for a summer festival. */
export const CLOTHS = rows({ roads: "fef", sale: "f31", fire: "f55", summer: "89f" }, 2945, 1024, 127);
/** Large boards, twice as wide as high. Video screens show them too, see model-paint.ts. */
export const WIDE = rows({ kiyomizu: "fab", jellyfish: "56f", night: "7af", ramen: "f75", sushi: "f96", dusk: "faa", hakone: "fba", subway: "fda" }, 3072, 1024, 512);

/** How high a picture is for each metre of its width. */
export const shapeOf = ({ region: [left, bottom, right, top] }: Picture): number => (bottom - top) / (right - left);
/** A part of a picture, as shares of it from its left and its upper edge. */
export const partOf = ({ region: [left, bottom, right, top], glow }: Picture, from: readonly [x: number, y: number], to: readonly [x: number, y: number]): Picture => {
  const [wide, high] = [right - left, bottom - top];
  return { region: [left + wide * from[0], top + high * to[1], left + wide * to[0], top + high * from[1]], glow };
};

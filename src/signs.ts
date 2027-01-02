import { lightOf } from "./art";
import type { Region } from "./mesh";
import { paintStreetSheet, SHEET } from "./street-sheet";
import { GOTHIC } from "./typefaces";

/**
 * Every shop sign on one sheet, with the things for streets from street-sheet.ts below them. The signs come from
 * art/signs.webp, with real typefaces and photographs. They say in general words what a shop sells, so none claims to
 * be a real business. Other files know them by their numbers:
 *
 * Lying ones: 0 ramen, 1 tavern, 2 cafe, 3 drugstore, 4 sushi, 5 karaoke, 6 bakery, 7 barbecue, 8 beef bowls, 9 soba and
 * udon, 10 electronics, 11 games, 12 books, 13 hundred-yen shop, 14 convenience store, 15 shoes and bags, 16 glasses,
 * 17 watches, 18 estate agent, 19 mobile phones, 20 okonomiyaki, 21 takoyaki, 22 used clothes, 23 hairdresser; of wood:
 * 24 tea house, 25 sweets, 26 pickles, 27 pottery from Kyoto, 28 matcha, 29 fans, 30 kimono, 31 souvenirs.
 *
 * Tall ones: 0 udon, 1 coffee house, 2 hotel, 3 chicken on skewers, 4 dentist, 5 tempura, 6 hairdresser, 7 karaoke,
 * 8 tavern, 9 massage, 10 barbecue, 11 car park, 12 mahjong, 13 English lessons, 14 ramen, 15 pawnshop, 16 pharmacy,
 * 17 eye doctor, 18 manga cafe, 19 sushi, 20 games, 21 cram school, 22 Chinese food, 23 bar; of wood: 24 tea, 25 sweets,
 * 26 inn, 27 soba, 28 pickles, 29 pottery, 30 paper, 31 meals.
 */
const area = (x: number, y: number, w: number, h: number): Region => [(x + 2) / SHEET.width, 1 - (y + h - 2) / SHEET.height, (x + w - 2) / SHEET.width, 1 - (y + 2) / SHEET.height];
type Place = (i: number) => [x: number, y: number, w: number, h: number];
const wide: Place = (i) => [(i % 4) * 512, Math.floor(i / 4) * 128, 512, 128];
const tall: Place = (i) => [(i % 16) * 128, 1024 + Math.floor(i / 16) * 512, 128, 512];

/** The light that each of them throws on the street, as in art.ts. */
const WIDE = "f43 f95 fc9 fb5 fca f88 fc8 f74 f84 fce f93 e5f ff9 f68 ffd fca ddf fa8 ef7 f99 f86 f94 fda fed f62 fa5 f85 fb6 bf7 f21 bbf f83".split(" ");
const TALL = "baf fb7 fc9 f54 bdf fb8 f8a f97 f85 bfb f84 def df8 f87 fb4 f91 dfe cff fdf fca c8f def f51 daf cf7 f65 f72 fb6 f96 ccf fda f95".split(" ");
export const WIDE_GLOW = WIDE.map(lightOf);
export const TALL_GLOW = TALL.map(lightOf);
/** Where each sign is on the sheet. */
export const WIDE_SIGNS = WIDE.map((_, i) => area(...wide(i)));
export const TALL_SIGNS = TALL.map((_, i) => area(...tall(i)));

/** Paints the sheet. As long as the picture of the signs has not come, they are bare boards in their colours. */
export function paintSigns(signs?: ImageBitmap): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement("canvas"), { width: SHEET.width, height: SHEET.height });
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  for (const [lights, place] of [[WIDE, wide], [TALL, tall]] as const)
    lights.forEach((light, i) => {
      c.fillStyle = `#${light}`;
      c.fillRect(...place(i));
    });
  if (signs) c.drawImage(signs, 0, 0, SHEET.width, SHEET.top);
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.translate(0, SHEET.top);
  paintStreetSheet(c, GOTHIC);
  return canvas;
}

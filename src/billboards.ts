import type { Region } from "./mesh";

/**
 * Where everything is on the sheet in art/screens.webp, which shows what runs on the video screens at famous places, and
 * the boards with the names of districts. The photographs on it are free for everybody to use, art/README.md says where
 * each one comes from. The films, songs and goods are made up.
 */
const SIZE = { width: 1536, height: 2048 };
const SCREEN = { w: 512, h: 256 };
/** Pictures that a video screen shows one after the other. */
export const FRAMES = 4;
export type Program = "shibuya" | "fashion" | "akihabara" | "night" | "osaka";
const PROGRAMS: Program[] = ["shibuya", "fashion", "akihabara", "night", "osaka"];

const area = (x: number, y: number, w: number, h: number): Region => [(x + 2) / SIZE.width, 1 - (y + h - 2) / SIZE.height, (x + w - 2) / SIZE.width, 1 - (y + 2) / SIZE.height];
/** The first picture of a program. The others are right below it. */
export function program(name: Program): Region {
  const n = PROGRAMS.indexOf(name) * FRAMES;
  return area(Math.floor(n / 8) * SCREEN.w, (n % 8) * SCREEN.h, SCREEN.w, SCREEN.h);
}
export const SPECIAL = {
  kabukicho: area(1024, 1024, 512, 128),
  electric: area(1024, 1152, 512, 128),
  dotonbori: area(1024, 1280, 512, 256),
  osaka: area(1024, 1536, 512, 256),
  welcome: area(1024, 1792, 512, 128),
  sakura: area(1024, 1920, 512, 128),
};

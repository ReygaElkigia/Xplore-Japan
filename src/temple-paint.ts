import type { Region } from "./mesh";
import { release } from "./pen";

const SIZE = 2048;
const area = (x: number, y: number, w: number, h: number): Region => [x / SIZE, 1 - (y + h) / SIZE, (x + w) / SIZE, 1 - y / SIZE];

/** Where each picture is on the sheet. */
export const PICTURE = {
  kaminarimon: area(0, 0, 512, 512),
  hozomon: area(512, 0, 512, 512),
  hall: area(1024, 0, 512, 512),
  small: area(1536, 0, 512, 512),
  white: area(0, 512, 512, 512),
  sensoji: area(512, 512, 512, 256),
  kinryuzan: area(1024, 512, 512, 256),
  semui: area(1536, 512, 512, 256),
  nitenmon: area(512, 768, 176, 256),
};
/** General words for what is sold here, so no sign claims to be a real business. */
const SHOPS = ["人形焼", "雷おこし", "せんべい", "扇子", "きびだんご", "手ぬぐい", "和傘", "抹茶", "着物", "提灯", "風鈴", "まんじゅう", "お面", "お箸", "和菓子", "民芸品"];
export const SIGNS = SHOPS.map((_, i) => area((i % 2) * 1024, 1024 + Math.floor(i / 2) * 128, 1024, 128));

const FONT = '"Yu Mincho", "Hiragino Mincho ProN", "Noto Serif CJK JP", "Noto Serif JP", "MS PMincho", serif';

/** Everything with writing on it: lanterns, name boards and shop signs. */
export function paintSheet(): string {
  const canvas = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
  const c = canvas.getContext("2d")!;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineJoin = "round";
  const write = (word: string, x: number, y: number, size: number, stretch: number, ink: string, edge?: string) => {
    c.save();
    c.translate(x, y);
    c.scale(stretch, 1);
    c.font = `900 ${size}px ${FONT}`;
    // Heavier than the font comes, like the brush on the real lanterns.
    c.lineWidth = size * (edge ? 0.14 : 0.05);
    c.strokeStyle = edge ?? ink;
    c.strokeText(word, 0, 0);
    c.fillStyle = ink;
    c.fillText(word, 0, 0);
    c.restore();
  };
  const lantern = (x: number, y: number, paper: string, word: string, ink: string, edge?: string) => {
    c.fillStyle = paper;
    c.fillRect(x, y, 512, 512);
    const letters = [...word];
    const step = 440 / letters.length;
    letters.forEach((letter, i) => write(letter, x + 256, y + 262 + (i - (letters.length - 1) / 2) * step, step * 0.98, letters.length > 2 ? 1.1 : 0.95, ink, edge));
  };
  lantern(0, 0, "#cf2a1c", "雷門", "#141210", "#efe6d6");
  lantern(512, 0, "#cf2a1c", "小舟町", "#141210", "#efe6d6");
  lantern(1024, 0, "#cf2a1c", "志ん橋", "#141210", "#efe6d6");
  lantern(1536, 0, "#d2301f", "仲見世", "#fbf3e2");
  lantern(0, 512, "#f3ead6", "浅草", "#b3231a");
  const plaque = (x: number, word: string, upright = false) => {
    const [y, w] = upright ? [768, 176] : [512, 512];
    c.fillStyle = "#c79a3c";
    c.fillRect(x, y, w, 256);
    c.fillStyle = "#1c2f4d";
    c.fillRect(x + 22, y + 22, w - 44, 212);
    if (upright) [...word].forEach((letter, i) => write(letter, x + w / 2, y + 59 + i * 70, 66, 1.2, "#e8c263"));
    // Read from right to left, as on the old boards.
    else [...word].reverse().forEach((letter, i) => write(letter, x + 106 + i * 150, 644, 142, 1, "#e8c263"));
  };
  plaque(512, "浅草寺");
  plaque(1024, "金龍山");
  plaque(1536, "施無畏");
  plaque(512, "二天門", true);
  const STYLES = [
    ["#f4ecd9", "#1d1a17"],
    ["#7a4a27", "#f6ead0"],
    ["#b92a1d", "#fbf1dd"],
    ["#20406b", "#f6efe0"],
    ["#f0d9a2", "#9c2318"],
    ["#2c2622", "#eac66a"],
    ["#33604a", "#f5eedd"],
  ];
  SHOPS.forEach((word, i) => {
    const [x, y] = [(i % 2) * 1024, 1024 + Math.floor(i / 2) * 128];
    const [back, ink] = STYLES[(i * 3) % STYLES.length];
    c.fillStyle = back;
    c.fillRect(x, y, 1024, 128);
    c.strokeStyle = ink;
    c.lineWidth = 5;
    c.strokeRect(x + 12, y + 10, 1000, 108);
    const letters = [...word];
    const step = Math.min(210, 880 / letters.length);
    letters.forEach((letter, k) => write(letter, x + 512 + (k - (letters.length - 1) / 2) * step, y + 68, 92, 1.4, ink));
  });
  const picture = canvas.toDataURL("image/png");
  release(canvas);
  return picture;
}

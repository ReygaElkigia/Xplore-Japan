import type { Region } from "./mesh";
import { release } from "./pen";
import { GOTHIC, MINCHO, writeDown } from "./signs";

/**
 * Pictures for video screens, posters and special signs. All of them are our own
 * designs with general words: nothing here is the advertisement of a real company.
 */
const SIZE = 2048;
type C = CanvasRenderingContext2D;
type Draw = (c: C) => void;

const SCREEN = { w: 512, h: 256 };
const POSTER = { w: 256, h: 512 };
/** Pictures that a video screen shows one after the other. */
export const FRAMES = 4;
export type Program = "shibuya" | "fashion" | "akihabara" | "night" | "osaka";
const PROGRAMS: Program[] = ["shibuya", "fashion", "akihabara", "night", "osaka"];

const area = (x: number, y: number, w: number, h: number): Region => [(x + 2) / SIZE, 1 - (y + h - 2) / SIZE, (x + w - 2) / SIZE, 1 - (y + 2) / SIZE];
const spot = (n: number): [number, number] => [Math.floor(n / 8) * SCREEN.w, (n % 8) * SCREEN.h];
/** The first picture of a program. The others are right below it. */
export const program = (name: Program): Region => area(...spot(PROGRAMS.indexOf(name) * FRAMES), SCREEN.w, SCREEN.h);
export const POSTERS = Array.from({ length: 8 }, (_, i) => area(1536 + (i % 2) * POSTER.w, Math.floor(i / 2) * POSTER.h, POSTER.w, POSTER.h));
export const SPECIAL = {
  kabukicho: area(1024, 1024, 512, 128),
  electric: area(1024, 1152, 512, 128),
  dotonbori: area(1024, 1280, 512, 256),
  sunset: area(1024, 1536, 512, 256),
  welcome: area(1024, 1792, 512, 128),
  sakura: area(1024, 1920, 512, 128),
};

const TAU = Math.PI * 2;
const fade = (c: C, w: number, h: number, colors: string[], across = false) => {
  const g = c.createLinearGradient(0, 0, across ? w : 0, across ? 0 : h);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
};
const disc = (c: C, x: number, y: number, r: number, color: string) => {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
};
const shape = (c: C, color: string, points: number[][]) => {
  c.fillStyle = color;
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.fill();
};
const text = (c: C, word: string, x: number, y: number, size: number, color: string, { edge = "", widest = 480, font = GOTHIC, weight = 900 } = {}) => {
  c.font = `${weight} ${size}px ${font}`;
  if (edge) {
    c.lineJoin = "round";
    c.lineWidth = size * 0.16;
    c.strokeStyle = edge;
    c.strokeText(word, x, y, widest);
  }
  c.fillStyle = color;
  c.fillText(word, x, y, widest);
};
const rays = (c: C, x: number, y: number, a: string, b: string, count = 24) => {
  c.fillStyle = a;
  c.fillRect(0, 0, 600, 600);
  c.fillStyle = b;
  for (let i = 0; i < count; i += 2) {
    c.beginPath();
    c.moveTo(x, y);
    c.arc(x, y, 700, (i / count) * TAU, ((i + 1) / count) * TAU);
    c.fill();
  }
};
const petal = (c: C, x: number, y: number, r: number) => {
  for (let i = 0; i < 5; i++) disc(c, x + Math.cos((i / 5) * TAU) * r, y + Math.sin((i / 5) * TAU) * r, r * 0.72, "#ffc3d6");
  disc(c, x, y, r * 0.45, "#f0648c");
};
const bottle = (c: C, x: number, y: number, s: number, color: string, label: string) => {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x - 26 * s, y - 60 * s, 52 * s, 150 * s, 12 * s);
  c.fill();
  c.fillRect(x - 11 * s, y - 96 * s, 22 * s, 44 * s);
  c.fillStyle = "#f8f6ee";
  c.fillRect(x - 13 * s, y - 108 * s, 26 * s, 16 * s);
  c.fillRect(x - 26 * s, y - 20 * s, 52 * s, 66 * s);
  writeTo(c, label, x, y + 13 * s, 56 * s, 30 * s, color);
  c.fillStyle = "rgba(255,255,255,.35)";
  c.fillRect(x - 19 * s, y - 52 * s, 7 * s, 134 * s);
};
const writeTo = (c: C, word: string, x: number, middle: number, height: number, widest: number, color: string) => {
  c.fillStyle = color;
  c.font = `900 20px ${GOTHIC}`;
  writeDown(c, word, x, middle, height, widest);
};

/** A made-up comic hero: large eyes, and hair in a colour of their own. */
function hero(c: C, x: number, y: number, s: number, hair: string, dark: string, eyes: string, coat: string, long: boolean): void {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  if (long) for (const k of [-1, 1]) {
    c.fillStyle = dark;
    c.beginPath();
    c.ellipse(k * 62, 58, 26, 104, k * -0.16, 0, TAU);
    c.fill();
  }
  disc(c, 0, -8, 72, dark);
  // Shoulders and collar.
  shape(c, coat, [[-78, 190], [-62, 98], [-20, 74], [20, 74], [62, 98], [78, 190]]);
  shape(c, "#ffffff", [[-30, 80], [0, 126], [30, 80], [14, 70], [-14, 70]]);
  shape(c, "#e8354a", [[-14, 112], [14, 112], [22, 150], [0, 136], [-22, 150]]);
  c.fillStyle = "#ffe3d0";
  c.fillRect(-13, 48, 26, 34);
  c.beginPath();
  c.moveTo(-54, -14);
  c.quadraticCurveTo(-52, 40, 0, 64);
  c.quadraticCurveTo(52, 40, 54, -14);
  c.quadraticCurveTo(40, -64, 0, -64);
  c.quadraticCurveTo(-40, -64, -54, -14);
  c.fill();
  for (const k of [-1, 1]) {
    c.fillStyle = "#ffffff";
    c.beginPath();
    c.ellipse(k * 25, 8, 13, 18, 0, 0, TAU);
    c.fill();
    c.fillStyle = eyes;
    c.beginPath();
    c.ellipse(k * 24, 10, 10, 15, 0, 0, TAU);
    c.fill();
    disc(c, k * 24, 12, 5.5, "#1b1626");
    disc(c, k * 24 + 4, 3, 4, "#ffffff");
    c.strokeStyle = "#2a1c22";
    c.lineWidth = 4;
    c.beginPath();
    c.arc(k * 25, 12, 19, Math.PI * 1.15, Math.PI * 1.85);
    c.stroke();
    disc(c, k * 38, 32, 7, "rgba(255,120,130,.45)");
  }
  c.strokeStyle = "#a8464a";
  c.lineWidth = 3;
  c.beginPath();
  c.arc(0, 32, 9, 0.2, Math.PI - 0.2);
  c.stroke();
  // Fringe in locks.
  shape(c, hair, [[-66, 6], [-72, -40], [-40, -82], [0, -92], [40, -82], [72, -40], [66, 6], [54, -22], [40, 0], [28, -30], [12, -6], [-4, -32], [-18, -4], [-30, -30], [-44, 2], [-52, -20]]);
  c.strokeStyle = "rgba(255,255,255,.55)";
  c.lineWidth = 7;
  c.beginPath();
  c.arc(0, -22, 48, Math.PI * 1.2, Math.PI * 1.55);
  c.stroke();
  c.restore();
}

function robot(c: C, x: number, y: number, s: number, main: string, trim: string): void {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  shape(c, trim, [[-96, 40], [-60, 18], [60, 18], [96, 40], [84, 96], [-84, 96]]);
  shape(c, main, [[-54, 26], [54, 26], [40, 128], [-40, 128]]);
  disc(c, 0, 62, 17, "#7ff6ff");
  shape(c, main, [[-34, 14], [-42, -34], [-22, -60], [22, -60], [42, -34], [34, 14], [0, 28]]);
  shape(c, "#10141f", [[-32, -30], [32, -30], [24, -8], [-24, -8]]);
  shape(c, "#ffe14a", [[-27, -25], [-5, -21], [-7, -13], [-23, -15]]);
  shape(c, "#ffe14a", [[27, -25], [5, -21], [7, -13], [23, -15]]);
  shape(c, "#ffc02e", [[-4, -58], [-40, -104], [-12, -62], [0, -76], [12, -62], [40, -104], [4, -58]]);
  c.restore();
}

const bowl = (c: C, x: number, y: number, s: number) => {
  c.fillStyle = "#f4c25a";
  c.beginPath();
  c.ellipse(x, y, 92 * s, 28 * s, 0, 0, TAU);
  c.fill();
  c.strokeStyle = "#ffe9a8";
  c.lineWidth = 5 * s;
  for (let i = -3; i < 4; i++) {
    c.beginPath();
    c.ellipse(x + i * 14 * s, y, 30 * s, 13 * s, 0.3, 0, 4);
    c.stroke();
  }
  disc(c, x - 38 * s, y - 6 * s, 21 * s, "#c98a5c");
  disc(c, x + 34 * s, y - 6 * s, 18 * s, "#ffffff");
  disc(c, x + 34 * s, y - 6 * s, 9 * s, "#f79a1e");
  c.fillStyle = "#b3201c";
  c.beginPath();
  c.moveTo(x - 92 * s, y);
  c.quadraticCurveTo(x - 80 * s, y + 92 * s, x, y + 92 * s);
  c.quadraticCurveTo(x + 80 * s, y + 92 * s, x + 92 * s, y);
  c.ellipse(x, y, 92 * s, 28 * s, 0, 0, Math.PI);
  c.fill();
};

const SCREENS: Record<Program, Draw[]> = {
  shibuya: [
    (c) => { fade(c, 512, 256, ["#12062e", "#6a1fb8", "#ff3da5"]); for (let i = 0; i < 18; i++) { c.fillStyle = `rgba(20,8,40,${0.5 + (i % 3) * 0.15})`; c.fillRect(i * 30, 256 - 40 - ((i * 47) % 90), 26, 140); } text(c, "渋谷", 256, 96, 128, "#ffffff", { edge: "#ff2f92" }); text(c, "SHIBUYA SCRAMBLE", 256, 196, 40, "#7ff6ff"); },
    (c) => { fade(c, 512, 256, ["#3aa0ee", "#bfe6ff"]); disc(c, 128, 120, 62, "#ffcf2e"); for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; c.strokeStyle = "#ffcf2e"; c.lineWidth = 10; c.beginPath(); c.moveTo(128 + Math.cos(a) * 76, 120 + Math.sin(a) * 76); c.lineTo(128 + Math.cos(a) * 98, 120 + Math.sin(a) * 98); c.stroke(); } text(c, "東京 晴れ", 348, 78, 62, "#12315e", { widest: 280 }); text(c, "18° / 9°", 348, 154, 70, "#d23b2a", { widest: 280 }); c.fillStyle = "#12315e"; c.fillRect(0, 212, 512, 44); text(c, "きょうの天気  WEATHER", 256, 235, 26, "#ffffff"); },
    (c) => { fade(c, 512, 256, ["#090d24", "#1c2a78"]); for (let i = 0; i < 26; i++) { const h = 30 + ((i * 73) % 130); c.fillStyle = `hsl(${180 + i * 7} 95% 60%)`; c.fillRect(10 + i * 19, 256 - h, 13, h); } text(c, "新曲 配信中", 256, 74, 78, "#ffffff", { edge: "#2b1b86" }); text(c, "NEW SONG · OUT NOW", 256, 134, 30, "#ffe14a"); },
    (c) => { fade(c, 512, 256, ["#ffd7e4", "#fff4ef"], true); bottle(c, 116, 138, 0.98, "#d6336c", "花"); petal(c, 208, 60, 17); petal(c, 246, 204, 22); petal(c, 470, 44, 18); text(c, "春の新色", 362, 104, 68, "#b51f55", { font: MINCHO, widest: 270 }); text(c, "COSMETICS", 362, 166, 34, "#7b3b52", { widest: 250 }); },
  ],
  fashion: [
    (c) => { fade(c, 512, 256, ["#f3efe6", "#e2dccd"]); c.fillStyle = "#e4412f"; c.fillRect(0, 0, 150, 256); c.save(); c.translate(262, 150); shape(c, "#1c2b57", [[-130, 40], [-136, -6], [-112, -50], [-70, -30], [-22, -58], [32, -10], [104, 6], [118, 40]]); shape(c, "#ffffff", [[-134, 40], [120, 40], [122, 60], [-134, 62]]); for (let i = 0; i < 4; i++) shape(c, "#ffffff", [[-34 + i * 18, -48 + i * 13], [-26 + i * 18, -42 + i * 13], [-44 + i * 18, -14 + i * 9], [-52 + i * 18, -20 + i * 9]]); c.restore(); text(c, "歩こう、もっと。", 344, 46, 40, "#1c2b57", { widest: 320 }); text(c, "NEW SNEAKERS", 360, 234, 28, "#e4412f", { widest: 280 }); },
    (c) => { fade(c, 512, 256, ["#0b6b4f", "#6cc24a"]); for (let i = 0; i < 22; i++) disc(c, (i * 97) % 512, (i * 61) % 256, 4 + (i % 5) * 3, "rgba(255,255,255,.28)"); bottle(c, 420, 140, 1.02, "#c98a1e", "麦茶"); text(c, "ひんやり、", 184, 82, 66, "#ffffff", { widest: 330 }); text(c, "おいしい。", 200, 164, 66, "#ffffff", { widest: 330 }); },
    (c) => { fade(c, 512, 256, ["#0d1b3d", "#3c5fa8", "#f7b48a"]); shape(c, "#22315e", [[60, 256], [256, 66], [452, 256]]); shape(c, "#ffffff", [[206, 114], [256, 66], [306, 114], [284, 126], [262, 112], [240, 128], [222, 114]]); for (const [x, y, r] of [[40, 40, 15], [90, 86, 12], [474, 60, 17], [430, 120, 11], [30, 190, 14]]) petal(c, x, y, r); text(c, "日本を旅しよう", 256, 196, 56, "#ffffff", { edge: "#22315e" }); text(c, "TRAVEL JAPAN", 256, 238, 26, "#ffe9c9"); },
    (c) => { rays(c, 256, 128, "#ffd21f", "#ffe26a"); text(c, "大バーゲン", 256, 100, 90, "#d4141c", { edge: "#ffffff" }); text(c, "全館 最大 50% OFF", 256, 196, 46, "#1d1b1a"); },
  ],
  akihabara: [
    (c) => { rays(c, 380, 128, "#151a4a", "#23309a"); robot(c, 392, 112, 1.05, "#e9eef6", "#2b57d6"); text(c, "機動戦記", 150, 86, 62, "#ffffff", { edge: "#d4141c", widest: 270 }); text(c, "ホシゾラ", 150, 156, 58, "#ffe14a", { widest: 270 }); text(c, "毎週土曜 放送中", 150, 218, 28, "#ffffff", { widest: 270 }); },
    (c) => { fade(c, 512, 256, ["#ff8fc8", "#a86bff"], true); for (let i = 0; i < 16; i++) disc(c, (i * 83) % 512, (i * 47) % 256, 5 + (i % 4) * 3, "rgba(255,255,255,.5)"); hero(c, 118, 108, 0.98, "#58c9f0", "#2f93c4", "#e04a86", "#2c3e8c", true); text(c, "放課後ステージ", 354, 104, 52, "#ffffff", { edge: "#8a2be2", widest: 290 }); text(c, "ライブ開催決定!", 354, 174, 36, "#fff36a", { edge: "#8a2be2", widest: 280 }); },
    (c) => { fade(c, 512, 256, ["#061a12", "#0d4a33"]); c.strokeStyle = "#2ee08a"; c.lineWidth = 4; for (let i = 0; i < 9; i++) { c.beginPath(); c.moveTo(20 + i * 22, 0); c.lineTo(20 + i * 22, 60 + i * 9); c.lineTo(90, 128); c.stroke(); } c.fillStyle = "#1a1d22"; c.fillRect(40, 72, 116, 116); c.fillStyle = "#c9ced6"; c.fillRect(56, 88, 84, 84); text(c, "速", 98, 132, 54, "#1a1d22"); text(c, "自作パソコン", 338, 92, 54, "#ffffff", { widest: 310 }); text(c, "週末セール", 338, 166, 58, "#ffe14a", { widest: 310 }); },
    (c) => { c.fillStyle = "#0a0a18"; c.fillRect(0, 0, 512, 256); const ship = ["00100100", "00011000", "01111110", "11011011", "11111111", "01011010", "10000001"]; for (const [dx, dy, color] of [[36, 40, "#2ce0e6"], [150, 40, "#ff3da5"], [36, 130, "#ffe14a"], [150, 130, "#6cff6a"]] as const) ship.forEach((line, y) => [...line].forEach((on, x) => { if (on === "1") { c.fillStyle = color; c.fillRect(dx + x * 10, dy + y * 10, 9, 9); } })); text(c, "レトロゲーム", 384, 96, 42, "#ffffff", { widest: 235 }); text(c, "買取強化中", 384, 160, 42, "#ff3da5", { widest: 235 }); },
  ],
  night: [
    (c) => { fade(c, 512, 256, ["#1a0408", "#7a0d18"]); c.fillStyle = "#0d0d10"; for (const y of [0, 222]) { c.fillRect(0, y, 512, 34); c.fillStyle = "#f3efe6"; for (let i = 0; i < 16; i++) c.fillRect(8 + i * 32, y + 9, 18, 16); c.fillStyle = "#0d0d10"; } text(c, "映画 上映中", 256, 106, 82, "#ffe9a8", { edge: "#3a0208" }); text(c, "NOW SHOWING · 8F", 256, 178, 36, "#ffffff"); },
    (c) => { fade(c, 512, 256, ["#12001f", "#3c0a63"]); for (const [x, color] of [[60, "rgba(44,224,230,.35)"], [190, "rgba(255,61,165,.4)"], [330, "rgba(255,225,74,.32)"], [450, "rgba(108,255,106,.3)"]] as const) shape(c, color, [[x, 0], [x + 14, 0], [x + 96, 256], [x - 82, 256]]); text(c, "今夜ライブ", 256, 112, 92, "#ffffff", { edge: "#ff2f92" }); text(c, "OPEN 18:00  START 19:00", 256, 196, 32, "#7ff6ff"); },
    (c) => { fade(c, 512, 256, ["#200a04", "#a02a08"]); for (let i = 0; i < 12; i++) shape(c, i % 2 ? "#ff8a1e" : "#ffd23f", [[i * 46 - 20, 256], [i * 46 + 8, 176 - ((i * 37) % 50)], [i * 46 + 36, 256]]); text(c, "焼肉", 156, 104, 120, "#ffffff", { edge: "#3a0c02", widest: 270 }); text(c, "食べ放題", 384, 84, 50, "#ffe14a", { widest: 220 }); text(c, "24時間営業", 384, 140, 36, "#ffffff", { widest: 220 }); },
    (c) => { rays(c, 256, 270, "#e5007f", "#ff4fb0"); c.save(); c.translate(94, 128); c.rotate(-0.6); c.fillStyle = "#2b2b33"; c.fillRect(-13, 0, 26, 100); disc(c, 0, -14, 36, "#d5d9e0"); c.restore(); text(c, "カラオケ", 326, 96, 82, "#ffffff", { edge: "#7a0044", widest: 340 }); text(c, "歌いほうだい!", 326, 182, 46, "#ffe14a", { widest: 330 }); },
  ],
  osaka: [
    (c) => { rays(c, 370, 150, "#d4141c", "#e6392f"); for (let i = 0; i < 6; i++) { const [x, y] = [310 + (i % 3) * 64, 118 + Math.floor(i / 3) * 62]; disc(c, x, y, 34, "#8a4a16"); disc(c, x - 4, y - 5, 29, "#cf8a34"); c.strokeStyle = "#4a1f0a"; c.lineWidth = 9; c.beginPath(); c.arc(x, y - 4, 19, 3.4, 6); c.stroke(); disc(c, x - 8, y - 14, 4, "#4aa52e"); disc(c, x + 9, y - 6, 4, "#4aa52e"); } writeTo(c, "たこ焼き", 92, 128, 230, 84, "#ffffff"); text(c, "大阪名物", 200, 50, 40, "#ffe14a", { widest: 150 }); },
    (c) => { fade(c, 512, 256, ["#050a26", "#18246a"]); for (const [x, y, r, hue] of [[120, 90, 80, 50], [390, 70, 64, 330], [300, 150, 46, 180]] as const) for (let i = 0; i < 22; i++) for (let k = 1; k < 6; k++) disc(c, x + (Math.cos((i / 22) * TAU) * r * k) / 5, y + (Math.sin((i / 22) * TAU) * r * k) / 5, 2.6, `hsl(${hue + k * 8} 100% ${80 - k * 5}%)`); text(c, "夏祭り 花火大会", 256, 212, 58, "#ffffff", { edge: "#a3142a" }); },
    (c) => { fade(c, 512, 256, ["#ffc21f", "#f08a12"]); c.fillStyle = "#fff7e0"; c.beginPath(); c.roundRect(70, 60, 116, 156, 14); c.fill(); c.fillStyle = "#f7a81a"; c.fillRect(82, 92, 92, 114); c.strokeStyle = "#fff7e0"; c.lineWidth = 16; c.beginPath(); c.arc(192, 140, 36, -1.4, 1.4); c.stroke(); for (let i = 0; i < 5; i++) disc(c, 78 + i * 25, 62, 22, "#ffffff"); text(c, "生ビール", 360, 94, 72, "#7a2c05", { edge: "#fff7e0", widest: 280 }); text(c, "とりあえず、乾杯!", 360, 176, 36, "#7a2c05", { widest: 280 }); },
    (c) => { rays(c, 130, 150, "#fff0d0", "#ffd9a0"); bowl(c, 134, 128, 1.08); text(c, "らーめん", 372, 96, 70, "#b3201c", { widest: 270 }); text(c, "行列のできる一杯", 372, 170, 32, "#3a1a0a", { widest: 270 }); },
  ],
};

const POSTER_ART: Draw[] = [
  (c) => { fade(c, 256, 512, ["#58c9f0", "#d6f4ff", "#ffffff"]); for (let i = 0; i < 14; i++) disc(c, (i * 71) % 256, (i * 113) % 400, 6 + (i % 4) * 4, "rgba(255,255,255,.7)"); hero(c, 128, 216, 1.42, "#ff9ec7", "#e0689c", "#3a7de0", "#3a56b8", true); c.fillStyle = "#ff4f93"; c.fillRect(0, 414, 256, 98); text(c, "ひかりの教室", 128, 446, 40, "#ffffff", { widest: 236 }); text(c, "コミック 第5巻 発売中", 128, 488, 21, "#ffffff", { widest: 236 }); },
  (c) => { fade(c, 256, 512, ["#1a1240", "#6a2bb0", "#ff7ac0"]); rays(c, 128, 220, "#2a1a66", "#4a2aa0", 28); hero(c, 128, 220, 1.42, "#ffd84a", "#d79a1c", "#23a86b", "#b3202e", false); text(c, "剣と空の", 128, 50, 48, "#ffffff", { edge: "#1a1240", widest: 236 }); c.fillStyle = "#ffd84a"; c.fillRect(0, 432, 256, 80); text(c, "ロンド", 128, 473, 58, "#1a1240", { widest: 236 }); },
  (c) => { rays(c, 128, 250, "#b3141c", "#d8362a", 30); robot(c, 128, 236, 1.42, "#f2f4f8", "#30343f"); text(c, "鉄巨人", 128, 66, 74, "#ffffff", { edge: "#1d1b1a", widest: 236 }); c.fillStyle = "#1d1b1a"; c.fillRect(0, 436, 256, 76); text(c, "1/100 組立模型", 128, 474, 30, "#ffe14a", { widest: 236 }); },
  (c) => { fade(c, 256, 512, ["#fff3dc", "#ffd79a"]); bowl(c, 128, 300, 1.2); for (const x of [84, 128, 172]) { c.strokeStyle = "rgba(255,255,255,.9)"; c.lineWidth = 9; c.beginPath(); c.moveTo(x, 256); c.bezierCurveTo(x - 24, 226, x + 24, 200, x, 166); c.stroke(); } text(c, "濃厚", 128, 66, 92, "#b3201c", { widest: 236 }); text(c, "味噌ラーメン", 128, 136, 36, "#3a1a0a", { widest: 236 }); text(c, "850円", 128, 460, 64, "#b3201c", { edge: "#ffffff" }); },
  (c) => { fade(c, 256, 512, ["#f6e9ee", "#e9b9c8"]); bottle(c, 128, 240, 1.9, "#7a1f3d", "椿"); text(c, "うるおう、朝。", 128, 58, 34, "#7a1f3d", { font: MINCHO, widest: 236 }); petal(c, 40, 440, 24); petal(c, 212, 400, 20); text(c, "化粧水", 128, 462, 46, "#7a1f3d", { font: MINCHO }); },
  (c) => { fade(c, 256, 512, ["#0b1230", "#27408f", "#ff8a5c"]); for (const [x, hair, dark, coat] of [[60, "#c86bff", "#8a2fd0", "#ffffff"], [196, "#4fe0c0", "#1fa08a", "#ffffff"]] as const) hero(c, x, 268, 0.86, hair, dark, "#3a2c6a", coat, x > 100); hero(c, 128, 228, 1.0, "#ff6a5c", "#c23a30", "#2c6ad0", "#ffffff", true); text(c, "全国ツアー", 128, 62, 48, "#ffffff", { edge: "#0b1230", widest: 236 }); c.fillStyle = "#0b1230"; c.fillRect(0, 414, 256, 98); text(c, "ドーム公演", 128, 448, 42, "#ffe14a", { widest: 236 }); text(c, "チケット発売中", 128, 488, 24, "#ffffff", { widest: 236 }); },
  (c) => { rays(c, 128, 256, "#ffe100", "#fff06a", 26); text(c, "激安", 128, 108, 110, "#d4141c", { edge: "#ffffff", widest: 240 }); writeTo(c, "免税店", 128, 306, 270, 92, "#1d1b1a"); text(c, "TAX FREE", 128, 474, 44, "#d4141c", { widest: 236 }); },
  (c) => { fade(c, 256, 512, ["#071a3a", "#0f5a8c", "#35c0d8"]); for (let i = 0; i < 20; i++) { c.strokeStyle = "rgba(190,240,255,.35)"; c.lineWidth = 3; c.beginPath(); c.arc((i * 57) % 256, (i * 91) % 512, 5 + (i % 5) * 3, 0, TAU); c.stroke(); } c.fillStyle = "#0a2c50"; c.beginPath(); c.ellipse(132, 256, 98, 40, -0.12, 0, TAU); c.fill(); shape(c, "#0a2c50", [[46, 262], [4, 224], [14, 300]]); c.fillStyle = "#e9f6fb"; c.beginPath(); c.ellipse(140, 272, 70, 18, -0.12, 0, TAU); c.fill(); disc(c, 196, 242, 5, "#ffffff"); text(c, "水族館", 128, 74, 74, "#ffffff", { widest: 236 }); text(c, "夜もひらく。", 128, 452, 40, "#ffffff", { font: MINCHO, widest: 236 }); },
];

/** What hangs in shelters and at the ways down to the subway. */
const ADS: Draw[] = [
  POSTER_ART[3],
  // An old town in spring: a pagoda before the sun, and a branch in bloom.
  (c) => {
    fade(c, 256, 512, ["#f9d9c0", "#f3b7b0", "#c97f98"]);
    disc(c, 150, 190, 72, "#fff1d6");
    for (let i = 0; i < 5; i++) {
      const [y, w] = [214 + i * 42, 34 + i * 6];
      c.fillStyle = "#4a2138";
      c.fillRect(128 - w * 0.62, y, w * 1.24, 34);
      shape(c, "#34162a", [[128 - w * 1.9, y + 5], [128 - w * 0.9, y - 13], [128 + w * 0.9, y - 13], [128 + w * 1.9, y + 5], [128 + w * 1.3, y + 1], [128 - w * 1.3, y + 1]]);
      for (let k = -2; k < 3; k++) { c.fillStyle = "#f0a95c"; c.fillRect(124 + k * w * 0.24, y + 12, 5, 12); }
    }
    c.fillStyle = "#34162a";
    c.fillRect(126, 142, 4, 62);
    for (let i = 0; i < 6; i++) c.fillRect(120, 154 + i * 7, 16, 2.5);
    shape(c, "#2b1226", [[0, 424], [60, 404], [130, 418], [200, 400], [256, 414], [256, 512], [0, 512]]);
    c.strokeStyle = "#3a1c22";
    c.lineWidth = 7;
    c.beginPath();
    c.moveTo(256, 96);
    c.quadraticCurveTo(170, 84, 92, 128);
    c.stroke();
    for (let i = 0; i < 17; i++) petal(c, 250 - i * 10.5 + ((i * 7) % 9), 92 + ((i * 29) % 34) + Math.max(0, i - 9) * 3, 5.4 + (i % 3) * 1.6);
    text(c, "古都の春", 128, 46, 52, "#5c1a34", { font: MINCHO, widest: 232 });
    text(c, "列車で、ゆっくり。", 128, 456, 25, "#fff1e2", { font: MINCHO, widest: 232 });
    text(c, "SPRING IN THE OLD CAPITAL", 128, 488, 13, "#f3b7b0", { widest: 220, weight: 700 });
  },
  POSTER_ART[4],
  // Lemonade in a tall glass.
  (c) => {
    fade(c, 256, 512, ["#fff27a", "#ffd21f"]);
    for (let i = 0; i < 26; i++) disc(c, (i * 73) % 256, 110 + ((i * 131) % 390), 3 + (i % 4) * 2.4, "rgba(255,255,255,.55)");
    shape(c, "rgba(255,255,255,.55)", [[66, 168], [190, 168], [176, 420], [80, 420]]);
    shape(c, "#ffe96a", [[70, 206], [186, 206], [174, 412], [82, 412]]);
    const slice = (x: number, y: number, r: number) => {
      disc(c, x, y, r, "#f5b800");
      disc(c, x, y, r * 0.88, "#fffbe0");
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU;
        shape(c, "#ffd83a", [[x + Math.cos(a + 0.39) * r * 0.12, y + Math.sin(a + 0.39) * r * 0.12], [x + Math.cos(a + 0.09) * r * 0.78, y + Math.sin(a + 0.09) * r * 0.78], [x + Math.cos(a + 0.69) * r * 0.78, y + Math.sin(a + 0.69) * r * 0.78]]);
      }
    };
    slice(112, 268, 34);
    slice(150, 342, 30);
    slice(186, 164, 38);
    for (const [x, y, a] of [[94, 226, 0.3], [146, 222, -0.4], [104, 326, 0.8], [140, 288, 0.2]]) {
      c.save();
      c.translate(x, y);
      c.rotate(a);
      c.fillStyle = "rgba(255,255,255,.62)";
      c.fillRect(-15, -15, 30, 30);
      c.strokeStyle = "rgba(255,255,255,.95)";
      c.lineWidth = 2.5;
      c.strokeRect(-15, -15, 30, 30);
      c.restore();
    }
    c.strokeStyle = "#e4412f";
    c.lineWidth = 9;
    c.beginPath();
    c.moveTo(118, 220);
    c.lineTo(84, 118);
    c.stroke();
    c.fillStyle = "rgba(255,255,255,.75)";
    c.fillRect(80, 186, 7, 196);
    text(c, "はじける、", 128, 40, 46, "#0b6b4f", { widest: 232 });
    text(c, "レモン。", 144, 92, 46, "#0b6b4f", { widest: 220 });
    text(c, "塩レモンソーダ 新登場", 128, 462, 25, "#7a4a00", { widest: 232 });
  },
  // A film: the last train, under the moon.
  (c) => {
    fade(c, 256, 512, ["#050a1c", "#132a56", "#3f6f9c"]);
    disc(c, 184, 128, 40, "#f4efd6");
    disc(c, 172, 120, 9, "#ddd5b4");
    disc(c, 196, 142, 6, "#ddd5b4");
    shape(c, "#0b1730", [[0, 300], [50, 236], [104, 284], [160, 214], [214, 272], [256, 240], [256, 512], [0, 512]]);
    shape(c, "#cfdcec", [[0, 512], [0, 372], [256, 344], [256, 512]]);
    shape(c, "#5c6f8c", [[92, 512], [122, 330], [134, 330], [164, 512]]);
    for (let i = 0; i < 9; i++) { const y = 340 + i * i * 2.4; c.fillStyle = "#2a3850"; c.fillRect(128 - 7 - i * 5.4, y, 14 + i * 10.8, 2 + i * 0.7); }
    for (const s of [-1, 1]) { c.strokeStyle = "#f2f7ff"; c.lineWidth = 3; c.beginPath(); c.moveTo(128 + s * 3, 330); c.lineTo(128 + s * 26, 512); c.stroke(); }
    c.fillStyle = "#8c1f26";
    c.beginPath();
    c.roundRect(98, 258, 60, 80, 8);
    c.fill();
    c.fillStyle = "#e9dcc0";
    c.fillRect(98, 288, 60, 9);
    c.fillStyle = "#ffe9a0";
    for (const x of [104, 123, 142]) c.fillRect(x, 268, 11, 16);
    for (const x of [110, 146]) { disc(c, x, 314, 16, "rgba(255,240,180,.35)"); disc(c, x, 314, 6, "#fffbe0"); }
    for (let i = 0; i < 70; i++) disc(c, (i * 67) % 256, (i * 101) % 500, 1 + (i % 3) * 0.8, "rgba(255,255,255,.85)");
    text(c, "最終列車", 128, 54, 58, "#ffffff", { font: MINCHO, widest: 232 });
    text(c, "THE LAST TRAIN", 128, 92, 17, "#b9cfe8", { widest: 200, weight: 700 });
    c.fillStyle = "#050a1c";
    c.fillRect(0, 440, 256, 72);
    text(c, "この冬、いちばん静かな旅。", 128, 462, 18, "#ffffff", { font: MINCHO, widest: 236 });
    text(c, "1.15 全国公開", 128, 491, 25, "#f4c542", { widest: 220 });
  },
  POSTER_ART[7],
  // A telephone plan: nothing but large numbers.
  (c) => {
    rays(c, 128, 230, "#e5007f", "#f0289a", 30);
    text(c, "スマホ新プラン", 128, 48, 36, "#ffffff", { widest: 236 });
    c.save();
    c.translate(128, 222);
    c.rotate(-0.09);
    c.fillStyle = "#ffffff";
    c.beginPath();
    c.roundRect(-112, -112, 224, 214, 22);
    c.fill();
    text(c, "月額", -66, -72, 36, "#1d1b1a");
    text(c, "990", 0, 6, 124, "#e5007f", { widest: 206 });
    text(c, "円から", 48, 76, 36, "#1d1b1a");
    c.restore();
    c.fillStyle = "#1d1b1a";
    c.beginPath();
    c.roundRect(24, 352, 208, 50, 25);
    c.fill();
    text(c, "学割 6カ月 無料", 128, 379, 27, "#ffe100", { widest: 186 });
    text(c, "電話も、動画も、", 128, 432, 25, "#ffffff", { widest: 230 });
    text(c, "たっぷり 20GB", 128, 470, 36, "#ffffff", { widest: 236 });
  },
  POSTER_ART[5],
];

/** Draws one picture into its place on a sheet. */
function put(c: C, x: number, y: number, w: number, h: number, draw: Draw): void {
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.translate(x, y);
  draw(c);
  c.restore();
}
/** The advertisements beside each other on the sheet of the streets, see `SIGNS.ads`. */
export const paintAds = (c: C, y: number): void => ADS.forEach((draw, i) => put(c, i * POSTER.w, y, POSTER.w, POSTER.h, draw));

let painted: string | undefined;
/** The sheet itself, as an address of a picture. */
export const paintBillboards = (): string => (painted ??= paintSheet());

function paintSheet(): string {
  const canvas = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
  const c = canvas.getContext("2d")!;
  c.textAlign = "center";
  c.textBaseline = "middle";
  const at = (x: number, y: number, w: number, h: number, draw: Draw) => put(c, x, y, w, h, draw);
  PROGRAMS.forEach((name, p) => SCREENS[name].forEach((draw, i) => at(...spot(p * FRAMES + i), SCREEN.w, SCREEN.h, draw)));
  POSTER_ART.forEach((draw, i) => at(1536 + (i % 2) * POSTER.w, Math.floor(i / 2) * POSTER.h, POSTER.w, POSTER.h, draw));
  at(1024, 1024, 512, 128, () => { fade(c, 512, 128, ["#e4141c", "#b30a12"]); text(c, "歌舞伎町一番街", 256, 68, 70, "#ffffff", { edge: "#5a0006" }); });
  at(1024, 1152, 512, 128, () => { fade(c, 512, 128, ["#1430b8", "#0a1a70"]); text(c, "秋葉原 電気街", 256, 68, 72, "#ffffff", { edge: "#e6141c" }); });
  at(1024, 1280, 512, 256, () => { rays(c, 256, 256, "#0a2a7a", "#1a4ac0", 28); disc(c, 256, 256, 118, "#ff7a1e"); disc(c, 256, 256, 92, "#ffc02e"); text(c, "道頓堀", 256, 92, 124, "#ffffff", { edge: "#d4141c" }); text(c, "OSAKA", 256, 206, 72, "#ffffff", { edge: "#0a2a7a" }); });
  at(1024, 1536, 512, 256, () => { fade(c, 512, 256, ["#23064a", "#c22f6a", "#ff9a3c"]); disc(c, 256, 176, 88, "#ffe14a"); c.fillStyle = "#a82a5c"; for (let i = 0; i < 6; i++) c.fillRect(150, 178 + i * 15, 212, 3 + i * 1.6); shape(c, "#23064a", [[0, 256], [70, 196], [130, 232], [190, 256]]); shape(c, "#23064a", [[322, 256], [392, 214], [450, 188], [512, 228], [512, 256]]); text(c, "ようこそ大阪へ", 256, 62, 64, "#ffffff", { edge: "#23064a" }); });
  at(1024, 1920, 512, 128, () => {
    fade(c, 512, 128, ["#f7a8c4", "#e0567f"]);
    const r = (i: number) => (Math.sin(i * 91.7) * 43758.5) % 1;
    for (let i = 0; i < 26; i++) {
      const [x, y, s] = [Math.abs(r(i)) * 512, Math.abs(r(i + 40)) * 128, 7 + Math.abs(r(i + 80)) * 9];
      if (x > 74 && x < 438) continue;
      for (let k = 0; k < 5; k++) disc(c, x + Math.cos(k * 1.2566) * s * 0.62, y + Math.sin(k * 1.2566) * s * 0.62, s * 0.5, i % 3 ? "#fff3f7" : "#ffd6e4");
      disc(c, x, y, s * 0.24, "#f2b534");
    }
    text(c, "さくら通り", 256, 54, 68, "#ffffff", { edge: "#b3264f", widest: 350 });
    text(c, "SAKURA STREET", 256, 107, 25, "#ffffff", { edge: "#b3264f", widest: 340 });
  });
  at(1024, 1792, 512, 128, () => { fade(c, 512, 128, ["#ffffff", "#e9eef4"]); text(c, "ようこそ 渋谷へ", 256, 50, 56, "#1d4fa3"); text(c, "WELCOME TO SHIBUYA", 256, 100, 30, "#1d4fa3"); });
  const picture = canvas.toDataURL("image/png");
  release(canvas);
  return picture;
}

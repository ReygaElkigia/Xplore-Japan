import type { Region } from "./mesh";
import { GOTHIC, MINCHO } from "./typefaces";

/** The picture with what is printed on bottles, cans and cups. They are all made up. */
const SIZE = 1024;
const area = (x: number, y: number, w: number, h: number): [spot: [number, number, number, number], region: Region] => [[x, y, w, h], [(x + 1) / SIZE, 1 - (y + h - 1) / SIZE, (x + w - 1) / SIZE, 1 - (y + 1) / SIZE]];

const SPOTS = {
  "green-tea": area(0, 0, 256, 170),
  "barley-tea": area(256, 0, 256, 170),
  water: area(512, 0, 256, 170),
  "milk-tea": area(768, 0, 256, 170),
  mandarin: area(0, 170, 256, 170),
  "hot-lemon": area(256, 170, 256, 170),
  latte: area(512, 170, 256, 80),
  "matcha-latte": area(768, 170, 256, 80),
  "melon-soda": area(0, 340, 256, 256),
  cola: area(256, 340, 256, 256),
  coffee: area(512, 340, 256, 256),
  "corn-soup": area(768, 340, 256, 256),
  "bean-soup": area(0, 596, 256, 256),
  /** What the phone shows in pictures of it. */
  map: area(256, 596, 200, 424),
};
export type Label = keyof typeof SPOTS;
export const LABELS = Object.fromEntries(Object.entries(SPOTS).map(([name, [, region]]) => [name, region])) as Record<Label, Region>;

type Draw = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

const disc = (c: Draw, x: number, y: number, r: number, color: string) => {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
};
function leaf(c: Draw, x: number, y: number, long: number, turn: number, color: string): void {
  c.save();
  c.translate(x, y);
  c.rotate(turn);
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(0, 0);
  c.quadraticCurveTo(long * 0.4, -long * 0.34, long, 0);
  c.quadraticCurveTo(long * 0.4, long * 0.34, 0, 0);
  c.fill();
  c.strokeStyle = "rgb(255 255 255 / 0.55)";
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(long * 0.9, 0);
  c.stroke();
  c.restore();
}
function slice(c: Draw, x: number, y: number, r: number, skin: string, flesh: string): void {
  disc(c, x, y, r, skin);
  disc(c, x, y, r * 0.88, "#fff6dc");
  for (let i = 0; i < 9; i++) {
    c.fillStyle = flesh;
    c.beginPath();
    c.moveTo(x, y);
    c.arc(x, y, r * 0.8, ((i + 0.08) / 9) * TAU, ((i + 0.92) / 9) * TAU);
    c.fill();
  }
}
/** A line of writing with its middle at (x, y), no wider than `widest`. */
function write(c: Draw, text: string, x: number, y: number, size: number, color: string, font = GOTHIC, widest = 236): void {
  c.font = `900 ${size}px ${font}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = color;
  c.fillText(text, x, y, widest);
}
/** The same from top to bottom. */
const down = (c: Draw, text: string, x: number, top: number, size: number, color: string, font = MINCHO) => [...text].forEach((sign, i) => write(c, sign === "ー" ? "丨" : sign, x, top + (i + 0.5) * size * 1.04, size, color, font));
const fade = (c: Draw, w: number, h: number, ...colors: string[]) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  colors.forEach((color, i) => g.addColorStop(colors.length > 1 ? i / (colors.length - 1) : 0, color));
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
};
/** The small print that every drink has. */
const facts = (c: Draw, x: number, y: number, color: string, text = "500ml") => {
  c.fillStyle = color;
  for (let i = 0; i < 6; i++) c.fillRect(x, y + i * 7, 30 + ((i * 13) % 17), 2.4);
  write(c, text, x + 22, y + 52, 13, color);
};

const DRAW: Partial<Record<Label, (c: Draw, w: number, h: number) => void>> = {
  "green-tea": (c, w, h) => {
    fade(c, w, h, "#1f7a3c", "#0f5a2c");
    for (const [x, y, l, a] of [[18, 150, 74, -0.9], [30, 156, 82, -0.4], [240, 24, 70, 2.4], [226, 14, 60, 2.9]]) leaf(c, x, y, l, a, "#7fc04a");
    c.fillStyle = "#f6f3e4";
    c.fillRect(92, 10, 72, 150);
    down(c, "緑茶", 128, 16, 58, "#145a2c");
    write(c, "GREEN TEA", 128, 148, 12, "#145a2c");
    facts(c, 188, 88, "#e8f4dc");
  },
  "barley-tea": (c, w, h) => {
    fade(c, w, h, "#f3e2b4", "#dfae54");
    for (let i = 0; i < 7; i++) {
      const x = 14 + i * 9;
      c.strokeStyle = "#8a5516";
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x, 168);
      c.quadraticCurveTo(x + 6, 110, x + 14, 66 + (i % 3) * 14);
      c.stroke();
      for (let k = 0; k < 5; k++) leaf(c, x + 13, 72 + (i % 3) * 14 + k * 8, 12, k % 2 ? -0.6 : -2.5, "#a86a1c");
    }
    write(c, "麦茶", 148, 66, 72, "#5a2e0c", MINCHO);
    write(c, "むぎちゃ", 148, 116, 20, "#7a3e10");
    write(c, "BARLEY TEA", 148, 140, 13, "#7a3e10");
    facts(c, 204, 100, "#7a3e10");
  },
  water: (c, w, h) => {
    fade(c, w, h, "#e6f4fc", "#8cc4ea");
    for (const [x, y, s, color] of [[60, 170, 96, "#5a96c8"], [190, 170, 78, "#74aad6"], [128, 170, 122, "#2c6eae"]] as [number, number, number, string][]) {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(x - s, y);
      c.lineTo(x, y - s * 0.86);
      c.lineTo(x + s, y);
      c.fill();
      c.fillStyle = "#fff";
      c.beginPath();
      c.moveTo(x - s * 0.3, y - s * 0.6);
      c.lineTo(x, y - s * 0.86);
      c.lineTo(x + s * 0.3, y - s * 0.6);
      c.lineTo(x + s * 0.13, y - s * 0.66);
      c.lineTo(x, y - s * 0.56);
      c.lineTo(x - s * 0.14, y - s * 0.67);
      c.fill();
    }
    write(c, "天然水", 128, 38, 50, "#134a80");
    write(c, "SPRING WATER", 128, 154, 13, "#fff");
  },
  "milk-tea": (c, w, h) => {
    fade(c, w, h, "#fbf3e2", "#ecd2ae");
    c.strokeStyle = "#8f4a2a";
    c.lineWidth = 3;
    c.strokeRect(12, 12, w - 24, h - 24);
    c.strokeRect(18, 18, w - 36, h - 36);
    write(c, "ミルクティー", 128, 72, 38, "#7a3418", GOTHIC, 200);
    write(c, "Milk Tea", 128, 110, 28, "#a8623c", "Georgia, serif");
    write(c, "ほんのり甘い", 128, 136, 13, "#7a3418");
  },
  mandarin: (c, w, h) => {
    fade(c, w, h, "#ffb52e", "#f28a10");
    slice(c, 44, 128, 50, "#f07a0a", "#ffa01c");
    slice(c, 222, 34, 40, "#f07a0a", "#ffa01c");
    leaf(c, 190, 20, 38, 3.6, "#3a8a34");
    write(c, "みかん", 140, 74, 58, "#fff8e4");
    write(c, "ジュース", 156, 118, 24, "#7a2c04");
    write(c, "MANDARIN 100%", 156, 144, 13, "#7a2c04");
  },
  "hot-lemon": (c, w, h) => {
    fade(c, w, h, "#ffe45c", "#f6a828");
    slice(c, 214, 124, 48, "#e8c018", "#ffe860");
    slice(c, 34, 30, 34, "#e8c018", "#ffe860");
    write(c, "ホット", 112, 46, 36, "#c23a10");
    write(c, "レモン", 112, 96, 52, "#7a2c04");
    write(c, "はちみつ入り", 104, 140, 15, "#7a2c04");
  },
  latte: (c, w, h) => {
    fade(c, w, h, "#8a5a38");
    disc(c, 128, 40, 34, "#f4e6d0");
    write(c, "CAFÉ", 128, 40, 20, "#6a3c1e");
  },
  "matcha-latte": (c, w, h) => {
    fade(c, w, h, "#6f8f3c");
    disc(c, 128, 40, 34, "#f2f2dc");
    write(c, "抹茶", 128, 41, 26, "#4a6a22", MINCHO);
  },
  "melon-soda": (c, w, h) => {
    fade(c, w, h, "#58d07a", "#128a44");
    for (let i = 0; i < 46; i++) disc(c, (i * 97) % w, (i * 61) % h, 2 + ((i * 7) % 6), "rgb(255 255 255 / 0.28)");
    c.save();
    c.translate(128, 122);
    c.rotate(-0.12);
    c.fillStyle = "#fff";
    c.fillRect(-128, -44, 256, 88);
    write(c, "メロン", 0, -14, 44, "#0e7a3a");
    write(c, "ソーダ", 0, 24, 30, "#e0405a");
    c.restore();
    write(c, "MELON SODA", 128, 214, 18, "#fff");
  },
  cola: (c, w, h) => {
    fade(c, w, h, "#d0202a", "#8a0e18");
    c.strokeStyle = "#fff4e0";
    c.lineWidth = 7;
    for (const y of [66, 184]) {
      c.beginPath();
      c.moveTo(0, y);
      for (let x = 0; x <= w; x += 8) c.lineTo(x, y + Math.sin((x / w) * TAU) * 12);
      c.stroke();
    }
    write(c, "コーラ", 128, 126, 70, "#fff4e0");
    write(c, "つめたい", 128, 222, 20, "#fff4e0");
  },
  coffee: (c, w, h) => {
    fade(c, w, h, "#3c2416", "#1c100a");
    c.fillStyle = "#c89a4a";
    c.fillRect(0, 34, w, 5);
    c.fillRect(0, 218, w, 5);
    c.save();
    c.translate(128, 84);
    c.rotate(0.6);
    c.fillStyle = "#c89a4a";
    c.beginPath();
    c.ellipse(0, 0, 22, 33, 0, 0, TAU);
    c.fill();
    c.strokeStyle = "#1c100a";
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(0, -33);
    c.bezierCurveTo(14, -12, -14, 12, 0, 33);
    c.stroke();
    c.restore();
    write(c, "珈琲", 128, 152, 56, "#f4e2bc", MINCHO);
    write(c, "微糖", 128, 197, 22, "#c89a4a");
  },
  "corn-soup": (c, w, h) => {
    fade(c, w, h, "#ffe07a", "#f0b020");
    c.save();
    c.translate(128, 184);
    for (let i = 0; i < 9; i++) for (let k = -2; k <= 2; k++) disc(c, k * 13, -i * 12 + 30, 7.4, i % 2 ? "#ffcf2e" : "#f6b80e");
    c.restore();
    leaf(c, 128, 240, 92, -2.35, "#5a9a34");
    leaf(c, 128, 240, 92, -0.8, "#5a9a34");
    write(c, "コーン", 128, 40, 44, "#b03a10");
    write(c, "スープ", 128, 78, 28, "#7a2c04");
  },
  "bean-soup": (c, w, h) => {
    fade(c, w, h, "#8c2436", "#4c0e1c");
    disc(c, 128, 122, 84, "#f6e8d4");
    down(c, "しるこ", 128, 48, 48, "#6a1826");
    for (let i = 0; i < 9; i++) {
      c.fillStyle = "#c04a54";
      c.beginPath();
      c.ellipse(24 + i * 26, 232 + (i % 2) * 8, 10, 7, i, 0, TAU);
      c.fill();
    }
  },
};

DRAW.map = (c, w, h) => {
  fade(c, w, h, "#eef0ea");
  c.fillStyle = "#bfe0b0";
  c.fillRect(118, 60, 90, 96);
  c.strokeStyle = "#8fc4ea";
  c.lineWidth = 34;
  c.beginPath();
  c.moveTo(-10, 330);
  c.quadraticCurveTo(90, 270, 210, 340);
  c.stroke();
  for (const [wide, color] of [[21, "#c9ced2"], [16, "#fff"]] as const) {
    c.strokeStyle = color;
    c.lineWidth = wide;
    for (const [x0, y0, x1, y1] of [[96, -5, 84, 430], [-5, 172, 205, 184], [-5, 246, 205, 236], [30, -5, 22, 260], [-5, 92, 100, 86], [150, 180, 160, 430]]) {
      c.beginPath();
      c.moveTo(x0, y0);
      c.lineTo(x1, y1);
      c.stroke();
    }
  }
  disc(c, 91, 210, 30, "rgb(10 90 200 / 0.18)");
  c.fillStyle = "#0a4a9e";
  c.strokeStyle = "#fff";
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(91, 186);
  c.lineTo(108, 228);
  c.lineTo(91, 218);
  c.lineTo(74, 228);
  c.closePath();
  c.stroke();
  c.fill();
};

let painted: HTMLCanvasElement | undefined;
export function labels(): HTMLCanvasElement {
  if (painted) return painted;
  painted = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
  const c = painted.getContext("2d")!;
  for (const [name, [[x, y, w, h]]] of Object.entries(SPOTS)) {
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.translate(x, y);
    DRAW[name as Label]?.(c, w, h);
    c.restore();
  }
  return painted;
}

import { type Food, itemOf } from "./items";
import type { Region } from "./mesh";
import { standing } from "./portraits";
import { GOTHIC } from "./typefaces";

/**
 * The picture for whatever one gets something from: drinks machines with the bins beside them, and the stand with
 * the stamp of a place. The drinks are those that one can buy, with prices to match.
 */
const [WIDTH, HEIGHT] = [1152, 1024];
/** What stands in the window: first what is cold, then what is warm. For each, a strip of the picture shows it over its price and button. */
const COLD = ["green-tea", "barley-tea", "water", "milk-tea", "mandarin", "melon-soda", "cola", "coffee"];
const WARM = ["hot-lemon", "corn-soup", "bean-soup", "coffee"];
export const LINE_UP = { cold: COLD.length, warm: WARM.length, all: COLD.length + WARM.length, tall: 320 / HEIGHT, /** The share of it that is price and button. */ below: 70 / 320 };
/** Metres from one drink to the next, and from one row to the next. */
export const CELL = { wide: 0.088, tall: 0.2867 };

const area = (x: number, y: number, w: number, h: number): Region => [(x + 1) / WIDTH, 1 - (y + h - 1) / HEIGHT, (x + w - 1) / WIDTH, 1 - (y + 1) / HEIGHT];
const SPOTS = { money: [0, 320, 220, 396], flap: [220, 320, 460, 170], bin: [680, 320, 300, 195], top: [220, 492, 760, 84], stamps: [0, 768, 430, 256], paper: [430, 768, 256, 256], fortunes: [686, 768, 220, 256], stampFlag: [906, 768, 110, 256], fortuneFlag: [1020, 768, 110, 256] } as const;
export const COUNTER = {
  money: area(...SPOTS.money),
  flap: area(...SPOTS.flap),
  bin: area(...SPOTS.bin),
  top: area(...SPOTS.top),
  /** Large pictures below the window. */
  pictures: [0, 1, 2].map((i) => area(220 + i * 310, 578, 310, 190)),
  /** For the stand: the board at its front, the sheet that lies on it, the box with the fortunes, and two flags. */
  stamps: area(...SPOTS.stamps),
  paper: area(...SPOTS.paper),
  fortunes: area(...SPOTS.fortunes),
  stampFlag: area(...SPOTS.stampFlag),
  fortuneFlag: area(...SPOTS.fortuneFlag),
};

type Draw = CanvasRenderingContext2D;
type Stop = [at: number, color: string];
const TAU = Math.PI * 2;

function fade(c: Draw, x: number, y: number, w: number, h: number, stops: Stop[], across = false): void {
  const g = c.createLinearGradient(x, y, across ? x + w : x, across ? y : y + h);
  for (const [at, color] of stops) g.addColorStop(at, color);
  c.fillStyle = g;
  c.fillRect(x, y, w, h);
}
const plate = (c: Draw, x: number, y: number, w: number, h: number, r: number, color: string | CanvasGradient) => {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
};
function write(c: Draw, text: string, x: number, y: number, size: number, color: string, weight = 800, widest = 1000): void {
  c.font = `${weight} ${size}px ${GOTHIC}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = color;
  c.fillText(text, x, y, widest);
}
/** Something sunk into the front: dark, with light on its lower edge. */
function sunk(c: Draw, x: number, y: number, w: number, h: number, r: number, color: string): void {
  plate(c, x - 1, y - 1, w + 2, h + 3, r + 1, "rgb(255 255 255 / 0.75)");
  plate(c, x - 1, y - 2, w + 2, h + 2, r + 1, "rgb(0 0 0 / 0.45)");
  plate(c, x, y, w, h, r, color);
}

/** One drink over its price and its button. */
function onSale(c: Draw, { id, yen }: Food, warm: boolean): void {
  const picture = standing(itemOf(id), { wide: 96, tall: 250, metre: 96 / CELL.wide });
  c.drawImage(picture, 0, 0);
  fade(c, 0, 250, 96, 70, [[0, "#f4f6f8"], [0.08, "#c3c8cd"], [0.12, "#e4e7ea"], [0.5, "#d3d8dc"], [1, "#b4bac0"]]);
  sunk(c, 13, 258, 70, 25, 2, "#fbfbf8");
  write(c, String(yen), 41, 271.5, 23, "#16181c", 900);
  write(c, "円", 71, 273, 13, "#16181c", 700);
  fade(c, 0, 288, 96, 32, warm ? [[0, "#e2352c"], [1, "#a81616"]] : [[0, "#2f7fdc"], [1, "#0e4aa4"]]);
  write(c, warm ? "あったか〜い" : "つめた〜い", 48, 295, 11.5, "#fff", 800, 88);
  sunk(c, 21, 303, 54, 13, 5, "#e9eef2");
  plate(c, 27, 307, 42, 5, 2.5, warm ? "#ff8a6a" : "#7fd0ff");
}

/** Where the money goes in: a line of light with what is left, slots for notes and coins, and the small door for the change. */
function money(c: Draw, w: number, h: number): void {
  fade(c, 0, 0, w, h, [[0, "#dfe3e6"], [0.5, "#c8cdd2"], [1, "#b2b8be"]]);
  c.strokeStyle = "rgb(60 66 74 / 0.55)";
  c.lineWidth = 2;
  c.strokeRect(5, 5, w - 10, h - 10);
  sunk(c, 26, 22, 112, 40, 4, "#0c1014");
  c.shadowColor = "#ff3a22";
  c.shadowBlur = 8;
  write(c, "0", 118, 43, 32, "#ff5a3c", 700);
  c.shadowBlur = 0;
  write(c, "円", 160, 46, 17, "#2a3038");
  // Notes, with an arrow of green light.
  sunk(c, 24, 88, 126, 13, 5, "#07080a");
  plate(c, 24, 108, 126, 28, 4, "#1c242c");
  write(c, "千円札", 74, 122.5, 16, "#d8e4ea");
  c.fillStyle = "#54e08a";
  for (const x of [116, 128]) {
    c.beginPath();
    c.moveTo(x, 129);
    c.lineTo(x + 6, 115);
    c.lineTo(x + 12, 129);
    c.fill();
  }
  // Coins, and the lever that gives them back.
  const round = (x: number, y: number, r: number) => {
    const g = c.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
    for (const [at, color] of [[0, "#fafbfc"], [0.6, "#c0c6cc"], [0.86, "#8b929a"], [1, "#686f78"]] as Stop[]) g.addColorStop(at, color);
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
  };
  round(182, 116, 24);
  plate(c, 179, 98, 6, 36, 3, "#0a0b0d");
  round(182, 176, 19);
  plate(c, 177, 160, 10, 34, 5, "#7d858d");
  plate(c, 179, 161, 5, 30, 2.5, "#d9dee2");
  write(c, "返却", 182, 207, 14, "#2a3038");
  // The reader for cards and phones.
  sunk(c, 24, 158, 126, 92, 10, "#10151b");
  plate(c, 33, 167, 108, 74, 7, "#1668b8");
  for (const r of [12, 21, 30]) {
    c.strokeStyle = "#fff";
    c.lineWidth = 4;
    c.beginPath();
    c.arc(66, 203, r, -0.75, 0.75);
    c.stroke();
  }
  write(c, "タッチ", 116, 204, 15, "#fff", 800, 46);
  // The change.
  sunk(c, 36, 286, 148, 82, 12, "#15181c");
  const g = c.createLinearGradient(0, 292, 0, 362);
  for (const [at, color] of [[0, "#4b545e"], [0.5, "#2a3138"], [1, "#6b757f"]] as Stop[]) g.addColorStop(at, color);
  plate(c, 42, 291, 136, 66, 8, g);
  write(c, "おつり", 110, 322, 19, "#dfe6ec");
}

/** The flap over the drink that has come down. */
function flap(c: Draw, w: number, h: number): void {
  fade(c, 0, 0, w, h, [[0, "#0a0c0e"], [1, "#1b1f24"]]);
  const g = c.createLinearGradient(0, 12, 0, h - 12);
  for (const [at, color] of [[0, "#59636d"], [0.12, "#2c333a"], [0.6, "#3a434b"], [0.92, "#65717c"], [1, "#2a3036"]] as Stop[]) g.addColorStop(at, color);
  plate(c, 12, 12, w - 24, h - 24, 10, g);
  c.save();
  c.beginPath();
  c.roundRect(12, 12, w - 24, h - 24, 10);
  c.clip();
  c.globalAlpha = 0.13;
  c.fillStyle = "#fff";
  c.beginPath();
  c.moveTo(60, 0);
  c.lineTo(190, 0);
  c.lineTo(110, h);
  c.lineTo(-20, h);
  c.fill();
  c.restore();
  write(c, "取出口", w / 2, h / 2 - 12, 42, "#eef2f5");
  write(c, "PUSH", w / 2, h / 2 + 32, 22, "#c3ccd4", 700);
}

/** The front of the bin: what belongs in there. */
function bin(c: Draw, w: number, h: number): void {
  fade(c, 0, 0, w, h, [[0, "#2f79c4"], [1, "#1d5a9c"]]);
  write(c, "空き容器入れ", w / 2, 34, 36, "#fff", 900, w - 30);
  const can = (x: number) => {
    plate(c, x, 78, 40, 70, 6, "#fff");
    c.fillStyle = "#2f79c4";
    c.fillRect(x + 4, 90, 32, 5);
    c.fillRect(x + 4, 132, 32, 5);
  };
  const bottle = (x: number) => {
    plate(c, x + 13, 60, 14, 14, 2, "#fff");
    plate(c, x + 11, 72, 18, 20, 4, "#fff");
    plate(c, x, 86, 40, 62, 9, "#fff");
    c.fillStyle = "#2f79c4";
    c.fillRect(x + 4, 104, 32, 20);
  };
  can(72);
  bottle(130);
  bottle(188);
  write(c, "カン・ビン・ペットボトル", w / 2, 171, 21, "#dcebf8", 700, w - 24);
}

/** Large and cheerful, below the window: tea on a hill, a cold wave, and fruit. */
const PICTURES: ((c: Draw, w: number, h: number) => void)[] = [
  (c, w, h) => {
    fade(c, 0, 0, w, h, [[0, "#d6efc4"], [1, "#8cc86a"]]);
    c.fillStyle = "#fff8d8";
    c.beginPath();
    c.arc(246, 48, 26, 0, TAU);
    c.fill();
    for (const [y, color] of [[100, "#5fa646"], [126, "#3f8c36"], [152, "#2a6f2c"]] as const) {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, h);
      for (let x = 0; x <= w; x += 6) c.lineTo(x, y + Math.sin(x * 0.02 + y) * 13 - Math.abs(Math.sin(x * 0.11)) * 7);
      c.lineTo(w, h);
      c.fill();
    }
    write(c, "お茶でひと休み", 128, 46, 31, "#14501f", 900, 212);
    write(c, "TEA TIME", 128, 80, 16, "#2a6f2c", 800);
  },
  (c, w, h) => {
    fade(c, 0, 0, w, h, [[0, "#eaf7ff"], [1, "#9fd4f6"]]);
    for (const [y, color] of [[92, "#5fb0ea"], [118, "#2f86d2"], [146, "#0f58a8"]] as const) {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, h);
      for (let x = 0; x <= w; x += 4) c.lineTo(x, y + Math.sin(x * 0.034 + y * 0.6) * 15);
      c.lineTo(w, h);
      c.fill();
    }
    c.fillStyle = "rgb(255 255 255 / 0.85)";
    for (let i = 0; i < 40; i++) {
      c.beginPath();
      c.arc((i * 83) % w, 88 + ((i * 47) % 90), 1.5 + (i % 4), 0, TAU);
      c.fill();
    }
    write(c, "つめた〜い", w / 2, 42, 44, "#0d4a9c", 900);
    write(c, "ICE COLD", w / 2, 76, 16, "#2f79c4", 800);
  },
  (c, w, h) => {
    fade(c, 0, 0, w, h, [[0, "#fff3c0"], [1, "#ffc83c"]]);
    for (const [x, y, r, skin, flesh] of [[54, 146, 56, "#f08a10", "#ffae34"], [262, 138, 62, "#e6b414", "#ffe25a"], [160, 176, 46, "#dc4f28", "#ff8a5c"]] as const) {
      for (const [share, color] of [[1, skin], [0.9, "#fff8e2"]] as const) {
        c.fillStyle = color;
        c.beginPath();
        c.arc(x, y, r * share, 0, TAU);
        c.fill();
      }
      c.fillStyle = flesh;
      for (let i = 0; i < 10; i++) {
        c.beginPath();
        c.moveTo(x, y);
        c.arc(x, y, r * 0.82, ((i + 0.07) / 10) * TAU, ((i + 0.93) / 10) * TAU);
        c.fill();
      }
    }
    write(c, "くだもの気分", w / 2, 42, 40, "#a83a08", 900, w - 30);
    write(c, "FRESH FRUIT", w / 2, 74, 16, "#c2540c", 800);
  },
];

/** What a rubber stamp leaves on paper: a ring with a gate and a hill in it. */
function print(c: Draw, x: number, y: number, r: number, color: string, turn: number): void {
  c.save();
  c.translate(x, y);
  c.rotate(turn);
  c.scale(r / 50, r / 50);
  c.strokeStyle = c.fillStyle = color;
  c.lineWidth = 4;
  for (const at of [47, 38]) {
    c.beginPath();
    c.arc(0, 0, at, 0, TAU);
    c.stroke();
  }
  c.beginPath();
  c.arc(0, 0, 36, 0.35, Math.PI - 0.35);
  c.fill();
  c.lineWidth = 5;
  for (const [x0, y0, x1, y1] of [[-24, -16, 24, -16], [-18, -6, 18, -6], [-13, -16, -15, 14], [13, -16, 15, 14]]) {
    c.beginPath();
    c.moveTo(x0, y0);
    c.lineTo(x1, y1);
    c.stroke();
  }
  c.restore();
}
const RED = "#c4281c";
const STAND: [keyof typeof SPOTS, (c: Draw, w: number, h: number) => void][] = [
  ["stamps", (c, w, h) => {
    fade(c, 0, 0, w, h, [[0, "#fffdf6"], [1, "#f3ecdc"]]);
    c.strokeStyle = RED;
    c.lineWidth = 9;
    c.strokeRect(10, 10, w - 20, h - 20);
    print(c, 92, 130, 60, RED, -0.12);
    write(c, "記念スタンプ", 288, 86, 43, RED, 900, 240);
    write(c, "ご自由にどうぞ", 288, 140, 28, "#2a2018", 700, 230);
    write(c, "STAMP YOUR BOOK", 288, 188, 23, "#2a2018", 800, 230);
  }],
  ["paper", (c, w, h) => {
    fade(c, 0, 0, w, h, [[0, "#fbf9f2"], [1, "#efeade"]]);
    c.globalAlpha = 0.8;
    print(c, 74, 92, 52, "#2a4a9c", 0.3);
    print(c, 178, 82, 52, RED, -0.2);
    c.globalAlpha = 0.45;
    print(c, 122, 186, 52, RED, 0.7);
    c.globalAlpha = 1;
    write(c, "ためし押し", 190, 232, 22, "#6a5a48", 700);
  }],
  ["fortunes", (c, w, h) => {
    fade(c, 0, 0, w, h, [[0, "#c8281e"], [1, "#961410"]]);
    c.strokeStyle = "#f0c860";
    c.lineWidth = 6;
    c.strokeRect(9, 9, w - 18, h - 18);
    write(c, "おみくじ", w / 2, 82, 50, "#ffe9a8", 900, w - 40);
    write(c, "一回 百円", w / 2, 148, 32, "#fff6dc", 700);
    write(c, "FORTUNES ¥100", w / 2, 206, 23, "#fff6dc", 800, w - 36);
  }],
  ["stampFlag", (c, w, h) => {
    fade(c, 0, 0, w, h, [[0, "#d63426"], [1, "#b4201a"]]);
    [..."スタンプ"].forEach((sign, i) => write(c, sign, w / 2, 40 + i * 50, 52, "#fff", 900));
    c.fillStyle = "#fff";
    c.fillRect(0, h - 22, w, 6);
  }],
  ["fortuneFlag", (c, w, h) => {
    fade(c, 0, 0, w, h, [[0, "#fff8e8"], [1, "#f4e6c8"]]);
    [..."おみくじ"].forEach((sign, i) => write(c, sign, w / 2, 40 + i * 50, 52, RED, 900));
    c.fillStyle = RED;
    c.fillRect(0, h - 22, w, 6);
  }],
];

export function paintCounter(): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement("canvas"), { width: WIDTH, height: HEIGHT });
  const c = canvas.getContext("2d")!;
  const at = (x: number, y: number, w: number, h: number, draw: (c: Draw, w: number, h: number) => void) => {
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.translate(x, y);
    draw(c, w, h);
    c.restore();
  };
  [...COLD, ...WARM].forEach((id, i) => at(i * 96, 0, 96, 320, () => onSale(c, itemOf(id) as Food, i >= COLD.length)));
  at(...SPOTS.money, money);
  at(...SPOTS.flap, flap);
  at(...SPOTS.bin, bin);
  at(...SPOTS.top, (_, w, h) => {
    fade(c, 0, 0, w, h, [[0, "#ffffff"], [1, "#e6edf2"]]);
    write(c, "ドリンク", 190, h / 2 + 2, 52, "#c81e1e", 900);
    write(c, "DRINKS", 408, h / 2 + 2, 34, "#1d4fa3", 900);
    write(c, "24時間", 620, h / 2 + 2, 40, "#1c2126", 900);
  });
  PICTURES.forEach((draw, i) => at(220 + i * 310, 578, 310, 190, draw));
  for (const [name, draw] of STAND) {
    const [x, y, w, h] = SPOTS[name];
    at(x, y, w, h, draw);
  }
  return canvas;
}

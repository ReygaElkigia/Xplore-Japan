import { GLEAM, lit, Pen, plant, type Point, randomFrom, SHADE, tone } from "./pen";
import { GOTHIC, MINCHO } from "./typefaces";

/**
 * What one sees through the windows of shops: twelve rooms, each as a picture of the wall at the
 * back and a cut-out of what stands in front of it. The shader sets them behind the glass, one
 * deeper than the other. All goods are made up, with general words on them.
 */
export const ROOMS = { across: 3, down: 4, width: 460, height: 295, front: 177 };
const { width: W, height: H, front: LOW } = ROOMS;
/** Pixels for each centimetre. */
const SCALE = 832 / W;
const CELL = { w: 832, h: Math.round((H + LOW) * SCALE) };

const WORDS = ["お茶", "水", "珈琲", "牛乳", "麦茶", "塩", "味噌", "醤油", "海苔", "飴", "茶", "米", "粉", "油", "酢", "梅", "柚子", "桃", "苺", "栗"];

// ---- Goods ----------------------------------------------------------------

type Item = "bottle" | "can" | "pack" | "bag" | "cup" | "jar" | "bento" | "rice" | "sandwich" | "bread" | "cake" | "bowl" | "sake" | "tea" | "book" | "shoe" | "fold" | "plush";
/** Width and height in centimetres: least and most. */
const SIZES: Record<Item, [number, number, number, number]> = {
  bottle: [6.6, 8, 20, 26],
  can: [6.6, 7.4, 11, 15],
  pack: [8, 19, 11, 24],
  bag: [14, 20, 20, 25],
  cup: [10, 13, 10, 13],
  jar: [7, 10, 8, 13],
  bento: [19, 24, 5, 7],
  rice: [9, 10, 8.5, 9.5],
  sandwich: [11, 12, 11, 12],
  bread: [12, 20, 6, 10],
  cake: [8, 11, 7, 10],
  bowl: [13, 20, 6, 10],
  sake: [9, 10.5, 30, 38],
  tea: [8, 11, 12, 18],
  book: [1.8, 4.2, 15, 23],
  shoe: [13, 15, 9, 13],
  fold: [26, 34, 4, 5],
  plush: [16, 26, 16, 26],
};

function item(p: Pen, kind: Item, x: number, y: number, w: number, h: number, hue: number, look: number): void {
  const [full, light] = [40 + look * 36, 31 + ((look * 7) % 1) * 30];
  const own = tone(hue, full, light);
  const pale = tone(hue, 35, 88);
  const ink = tone((hue + 170) % 360, 70, 30);
  const word = (size: number, up: number, color = ink) => size > 3.2 && p.write(WORDS[Math.floor(look * 199) % WORDS.length], x + w / 2, y + h * up, size, color, { widest: w * 0.86 });
  if (kind === "bottle" || kind === "sake") {
    const drink = kind === "sake" ? (look < 0.5 ? tone(130, 35, 17) : look < 0.8 ? tone(25, 55, 16) : tone(200, 30, 60)) : look < 0.3 ? tone(75, 45, 45) : look < 0.45 ? tone(24, 60, 16) : look < 0.7 ? tone(200, 40, 82) : own;
    p.round(x + w * 0.06, y, w * 0.88, h * 0.66, w * 0.18, drink);
    p.shape(drink, [x + w * 0.06, y + h * 0.58], [x + w * 0.36, y + h * 0.84], [x + w * 0.64, y + h * 0.84], [x + w * 0.94, y + h * 0.58]);
    p.box(x + w * 0.36, y + h * 0.82, w * 0.28, h * 0.1, drink);
    p.box(x + w * 0.33, y + h * 0.9, w * 0.34, h * 0.07, look > 0.5 ? "#f2f2ee" : own);
    p.box(x + w * 0.06, y + h * 0.2, w * 0.88, h * 0.34, look > 0.4 ? own : pale);
    p.box(x + w * 0.06, y + h * 0.22, w * 0.88, h * 0.035, look > 0.4 ? pale : own);
    word(w * 0.5, 0.38, look > 0.4 ? "#ffffff" : ink);
    p.box(x + w * 0.18, y + h * 0.04, w * 0.1, h * 0.6, GLEAM);
    p.box(x + w * 0.76, y, w * 0.18, h * 0.62, SHADE);
  } else if (kind === "can") {
    p.round(x + w * 0.04, y, w * 0.92, h, w * 0.1, "#b9bdc0");
    p.box(x + w * 0.04, y + h * 0.06, w * 0.92, h * 0.86, own);
    p.oval(x + w / 2, y + h * 0.52, w * 0.3, w * 0.3, pale);
    p.box(x + w * 0.04, y + h * 0.16, w * 0.92, h * 0.06, pale);
    p.box(x + w * 0.2, y + h * 0.06, w * 0.1, h * 0.86, GLEAM);
    p.box(x + w * 0.76, y + h * 0.06, w * 0.2, h * 0.86, SHADE);
  } else if (kind === "pack" || kind === "tea") {
    p.box(x + 0.2, y, w - 0.4, h, look < 0.35 ? pale : own);
    p.box(x + 0.2, y + h * 0.56, w - 0.4, h * 0.27, look < 0.35 ? own : "#f6f4ec");
    word(Math.min(w * 0.36, h * 0.24), 0.695, look < 0.35 ? "#ffffff" : own);
    p.oval(x + w * 0.5, y + h * 0.29, Math.min(w, h) * 0.2, Math.min(w, h) * 0.17, tone((hue + 40) % 360, 75, 60));
    p.box(x + w * 0.12, y + h * 0.07, w * 0.5, h * 0.03, "rgba(255,255,255,0.7)");
    p.box(x + w * 0.88, y, w * 0.1, h, SHADE);
    p.box(x + 0.2, y + h - 0.8, w - 0.4, 0.8, GLEAM);
  } else if (kind === "bag") {
    p.shape(own, [x + w * 0.05, y], [x + w * 0.95, y], [x + w, y + h * 0.5], [x + w * 0.96, y + h], [x + w * 0.04, y + h], [x, y + h * 0.5]);
    p.box(x + w * 0.04, y + h * 0.93, w * 0.92, h * 0.05, "rgba(255,255,255,0.45)");
    p.oval(x + w * 0.5, y + h * 0.4, w * 0.36, h * 0.22, tone((hue + 35) % 360, 90, 62));
    p.write(["ポテト", "せんべい", "グミ", "豆", "チョコ", "あられ"][Math.floor(look * 97) % 6], x + w / 2, y + h * 0.75, w * 0.22, "#ffffff", { widest: w * 0.84 });
    p.shape("rgba(255,255,255,0.22)", [x + w * 0.12, y + h * 0.08], [x + w * 0.24, y + h * 0.08], [x + w * 0.3, y + h * 0.9], [x + w * 0.16, y + h * 0.9]);
    p.box(x + w * 0.82, y + h * 0.04, w * 0.13, h * 0.9, SHADE);
  } else if (kind === "cup") {
    p.shape(pale, [x + w * 0.14, y], [x + w * 0.86, y], [x + w, y + h * 0.9], [x, y + h * 0.9]);
    p.shape(own, [x + w * 0.09, y + h * 0.3], [x + w * 0.91, y + h * 0.3], [x + w * 0.97, y + h * 0.72], [x + w * 0.03, y + h * 0.72]);
    p.write(["麺", "うどん", "そば", "辛"][Math.floor(look * 89) % 4], x + w / 2, y + h * 0.5, h * 0.3, "#fff8dc", { widest: w * 0.7 });
    p.box(x - 0.2, y + h * 0.88, w + 0.4, h * 0.1, "#f2f0ea");
    p.shape(SHADE, [x + w * 0.74, y], [x + w * 0.86, y], [x + w, y + h * 0.9], [x + w * 0.8, y + h * 0.9]);
  } else if (kind === "jar") {
    p.round(x + w * 0.05, y, w * 0.9, h * 0.8, w * 0.14, own);
    p.box(x + w * 0.08, y + h * 0.78, w * 0.84, h * 0.2, look > 0.5 ? "#e9e2d2" : "#3a3633");
    p.box(x + w * 0.05, y + h * 0.2, w * 0.9, h * 0.38, "#f7f4ea");
    p.box(x + w * 0.24, y + h * 0.36, w * 0.5, h * 0.05, ink);
    p.box(x + w * 0.17, y + h * 0.05, w * 0.1, h * 0.7, GLEAM);
    p.box(x + w * 0.77, y, w * 0.18, h * 0.8, SHADE);
  } else if (kind === "bento") {
    p.box(x, y, w, h, "#1d1a19");
    p.box(x + 1, y + h * 0.3, w * 0.4, h * 0.55, "#f7f5ee");
    p.oval(x + w * 0.21, y + h * 0.6, 1.3, 1, "#c3262e");
    for (let i = 0; i < 6; i++) p.oval(x + w * (0.5 + 0.09 * i), y + h * 0.55, 1.8, h * 0.28, ["#8a4a1c", "#d98a2b", "#5f8a35", "#c8502c", "#f0c84a", "#7a3b1e"][(i + Math.floor(look * 6)) % 6]);
    p.box(x, y + h * 0.86, w, h * 0.14, "rgba(255,255,255,0.45)");
  } else if (kind === "rice") {
    p.shape("#f5f3ec", [x, y], [x + w, y], [x + w / 2, y + h]);
    p.shape("#1c211c", [x + w * 0.24, y], [x + w * 0.76, y], [x + w * 0.76, y + h * 0.46], [x + w * 0.24, y + h * 0.46]);
    p.box(x + w * 0.3, y + h * 0.16, w * 0.4, h * 0.18, own);
  } else if (kind === "sandwich") {
    p.shape("#f3e6c8", [x, y], [x + w, y], [x + w, y + h]);
    p.shape(look < 0.5 ? "#7fae4a" : "#e8b13a", [x + w * 0.2, y + h * 0.1], [x + w * 0.9, y + h * 0.1], [x + w * 0.9, y + h * 0.8]);
    p.shape("#f7efdc", [x + w * 0.36, y + h * 0.18], [x + w * 0.84, y + h * 0.18], [x + w * 0.84, y + h * 0.66]);
    p.shape("rgba(255,255,255,0.35)", [x + w * 0.5, y], [x + w * 0.62, y], [x + w, y + h * 0.7], [x + w, y + h * 0.82]);
  } else if (kind === "bread") {
    const crust = tone(26 + look * 10, 62, 40 + look * 18);
    p.oval(x + w / 2, y + h * 0.46, w * 0.49, h * 0.48, tone(24, 60, 27));
    p.oval(x + w / 2, y + h * 0.54, w * 0.46, h * 0.42, crust);
    p.oval(x + w * 0.42, y + h * 0.72, w * 0.24, h * 0.14, "rgba(255,232,180,0.55)");
    if (look > 0.4) for (let i = 0; i < 3; i++) p.line(tone(38, 70, 72), 0.8, [x + w * (0.28 + i * 0.2), y + h * 0.35], [x + w * (0.36 + i * 0.2), y + h * 0.8]);
  } else if (kind === "cake") {
    p.box(x + 0.4, y, w - 0.8, h * 0.62, look < 0.4 ? "#f6e3b4" : look < 0.7 ? "#4a2413" : "#e9c7a0");
    p.box(x + 0.4, y + h * 0.24, w - 0.8, h * 0.1, "#fffaf0");
    p.box(x + 0.4, y + h * 0.58, w - 0.8, h * 0.12, look < 0.7 ? "#fffaf0" : "#a5cf6a");
    p.oval(x + w / 2, y + h * 0.82, h * 0.15, h * 0.16, look < 0.5 ? "#cf2230" : "#3d1b3f");
  } else if (kind === "bowl") {
    p.shape(look < 0.5 ? tone(212, 45, 36) : tone(hue, 30, 60), [x, y + h], [x + w, y + h], [x + w * 0.86, y + h * 0.4], [x + w * 0.66, y + h * 0.12], [x + w * 0.66, y], [x + w * 0.34, y], [x + w * 0.34, y + h * 0.12], [x + w * 0.14, y + h * 0.4]);
    p.box(x + w * 0.04, y + h * 0.72, w * 0.92, h * 0.1, "rgba(255,255,255,0.65)");
    p.oval(x + w * 0.3, y + h * 0.5, w * 0.05, h * 0.16, GLEAM);
  } else if (kind === "book") {
    p.fade(x, y, w, h, lit(hue, full * 0.8, light + 8), true);
    p.box(x + w * 0.2, y + h * 0.36, w * 0.6, h * 0.42, "rgba(255,255,255,0.72)");
    p.box(x + w * 0.4, y + h * 0.42, w * 0.2, h * 0.3, "rgba(20,20,24,0.7)");
    p.box(x, y + h * 0.1, w, h * 0.05, pale);
  } else if (kind === "shoe") {
    const leather = look < 0.4 ? "#2a2321" : look < 0.6 ? "#ece8e0" : look < 0.8 ? "#7a4a2a" : own;
    p.shape(leather, [x, y + 1.4], [x + w * 0.98, y + 1.4], [x + w * 0.96, y + h * 0.34], [x + w * 0.62, y + h * 0.5], [x + w * 0.44, y + h * 0.95], [x + w * 0.04, y + h]);
    p.box(x, y, w, 1.6, look < 0.5 ? "#efece6" : "#1b1a19");
    p.shape(GLEAM, [x + w * 0.6, y + h * 0.36], [x + w * 0.86, y + h * 0.26], [x + w * 0.7, y + h * 0.44]);
  } else if (kind === "fold") {
    p.fade(x, y, w, h, [tone(hue, full * 0.5, light * 0.7), tone(hue, full * 0.5, light + 10)]);
    p.box(x, y + h * 0.46, w, 0.4, "rgba(0,0,0,0.3)");
  } else {
    // A soft toy: ears, face, belly.
    const [mx, s] = [x + w / 2, w / 2];
    const fur = look < 0.3 ? "#f2ead8" : look < 0.5 ? "#c98b4c" : tone(hue, 60, 68);
    for (const side of [-1, 1]) {
      p.oval(mx + side * s * 0.5, y + h * 0.93, s * 0.24, h * (look > 0.6 ? 0.22 : 0.1), fur);
      p.oval(mx + side * s * 0.62, y + h * 0.12, s * 0.3, h * 0.12, fur);
      p.oval(mx + side * s * 0.78, y + h * 0.36, s * 0.2, h * 0.1, fur);
    }
    p.oval(mx, y + h * 0.28, s * 0.66, h * 0.28, fur);
    p.oval(mx, y + h * 0.68, s * 0.84, h * 0.3, fur);
    p.oval(mx, y + h * 0.26, s * 0.4, h * 0.19, "rgba(255,255,255,0.55)");
    for (const side of [-1, 1]) p.oval(mx + side * s * 0.32, y + h * 0.7, s * 0.08, h * 0.045, "#201a18");
    p.oval(mx, y + h * 0.62, s * 0.1, h * 0.03, "#5a2e24");
    p.oval(mx + s * 0.4, y + h * 0.5, s * 0.5, h * 0.4, "rgba(0,0,0,0.07)");
  }
}

/** Goods in a row, several of each side by side. Never taller than `tall`. */
function row(p: Pen, kinds: readonly Item[], x: number, y: number, w: number, tall: number, many: [number, number] = [2, 5]): void {
  let at = x + 0.6;
  const end = x + w - 0.6;
  while (at < end) {
    const kind = p.pick(kinds);
    const [w0, w1, h0, h1] = SIZES[kind];
    const [iw, ih] = [p.between(w0, w1), Math.min(tall, p.between(h0, h1))];
    const [hue, look] = [Math.floor(p.r() * 360), p.r()];
    const count = Math.floor(p.between(many[0], many[1] + 1));
    if (at + iw > end) return;
    for (let k = 0; k < count && at + iw <= end; k++, at += iw + 0.35) {
      // A second one stands behind where there is room.
      if (kind === "book") item(p, kind, at, y, iw, Math.min(tall, ih * p.between(0.92, 1.04)), Math.floor(p.r() * 360), p.r());
      else item(p, kind, at, y, iw, ih, hue, look);
      if (kind === "fold") for (let up = ih; up + ih < tall * 0.75; up += ih) item(p, kind, at, y + up, iw, ih, (hue + up * 9) % 360, (look + up * 0.07) % 1);
    }
    if (kind === "book") continue;
    at += p.between(0.2, 1.6);
  }
}

const tag = (p: Pen, x: number, y: number, loud: boolean) => {
  p.box(x, y, 6.4, 3.6, loud ? "#ffdf2b" : "#fbfbf7");
  p.box(x + 0.7, y + 0.8, 4.6, 1.5, loud ? "#cf1f22" : "#2b2d30");
};
/** A board with goods and prices, in the shadow of the board above it. */
function shelf(p: Pen, kinds: readonly Item[], x: number, y: number, w: number, tall: number, { back = ["#cfcac0", "#8f8a81"], board = "#dcdad4", tags = true, many = [2, 5] as [number, number] } = {}): void {
  p.fade(x, y, w, tall, back);
  row(p, kinds, x, y, w, tall * 0.92, many);
  p.fade(x, y + tall * 0.6, w, tall * 0.4, ["rgba(20,14,8,0)", "rgba(20,14,8,0.42)"]);
  p.fade(x, y - 3.6, w, 3.6, [board, "#f3f2ee"]);
  if (tags) for (let at = x + p.between(2, 6); at < x + w - 7; at += p.between(9, 19)) tag(p, at, y - 3.6, p.r() < 0.28);
}
/** A card that shouts: yellow, red, a little crooked. */
function offer(p: Pen, x: number, y: number, size: number): void {
  const { c } = p;
  c.save();
  c.translate(x, -y);
  c.rotate(p.between(-0.07, 0.07));
  const loud = p.r() < 0.6;
  c.fillStyle = loud ? "#ffe22e" : "#d8201f";
  c.fillRect(-size, -size * 0.62, size * 2, size * 1.24);
  c.fillStyle = loud ? "#d8201f" : "#ffffff";
  c.fillRect(-size, -size * 0.62, size * 2, size * 0.36);
  c.fillStyle = loud ? "#ffffff" : "#d8201f";
  c.font = `900 ${size * 0.3}px ${GOTHIC}`;
  c.fillText(p.pick(["特価", "お買得", "新商品", "人気", "おすすめ"]), 0, -size * 0.43);
  c.fillStyle = loud ? "#d8201f" : "#ffe22e";
  c.font = `900 ${size * 0.72}px ${GOTHIC}`;
  c.fillText(p.pick(["98円", "198円", "298円", "100円", "半額", "2割引"]), 0, size * 0.18, size * 1.84);
  c.restore();
}

// ---- People ---------------------------------------------------------------

interface Look {
  /** Hue, fullness and light of the clothes above and below. */
  top: [number, number, number];
  legs?: [number, number, number];
  hair?: string;
  /** Turned to us. Otherwise one sees the back. */
  faces?: boolean;
  sits?: boolean;
  apron?: string;
  cap?: string;
  long?: boolean;
}
const SKIN = "#e2b48f";
/** A person whose feet, or chair, are at x and y. */
function person(p: Pen, x: number, y: number, tall: number, { top, legs = [222, 14, 20], hair = "#1d1715", faces = false, sits = false, apron, cap, long = false }: Look): void {
  const s = tall / 170;
  // Sitting, the hips are where the seat is.
  const hip = sits ? y : y + 84 * s;
  const at = (dx: number, dy: number): Point => [x + dx * s, hip + dy * s];
  if (!sits) {
    for (const side of [-1, 1]) {
      p.body(lit(...legs), at(side * 1, 4), at(side * 17, 4), at(side * 14.5, -40), at(side * 13, -80), at(side * 4, -80), at(side * 3, -40));
      p.body(["#3a3633", "#1b1918"], at(side * 2, -84), at(side * 15, -84), at(side * 13.5, -77), at(side * 4, -77));
    }
  }
  const cloth = lit(...top);
  // Arms a little away from the body, with hands.
  for (const side of [-1, 1]) {
    p.body(side < 0 ? cloth.slice(0, 2) : cloth.slice(1), at(side * 17, 50), at(side * 22, 44), at(side * 26, 22), at(side * 23.5, 0), at(side * 18, 0), at(side * 19, 22), at(side * 14, 38));
    p.oval(x + side * 21 * s, hip - 3 * s, 3 * s, 4 * s, SKIN);
  }
  p.body(cloth, at(-19, 50), at(-8, 56), at(8, 56), at(19, 50), at(17.5, 20), at(18.5, -2), at(-18.5, -2), at(-17.5, 20));
  p.line("rgba(0,0,0,0.16)", 0.8 * s, at(-9, 44), at(-12, 20), at(-9, 0));
  p.line("rgba(0,0,0,0.16)", 0.8 * s, at(8, 40), at(12, 18), at(10, 0));
  if (apron) {
    p.body([apron, apron, "rgba(0,0,0,0.25)"], at(-12, 38), at(12, 38), at(15, 14), at(16, -28), at(-16, -28), at(-15, 14));
    p.line(apron, 1.6 * s, at(-10, 38), at(-7, 55));
    p.line(apron, 1.6 * s, at(10, 38), at(7, 55));
  }
  p.body([SKIN, "#b88462"], at(-4.5, 54), at(4.5, 54), at(4.5, 62), at(-4.5, 62));
  if (long) p.oval(x, hip + 62 * s, 10.5 * s, 15 * s, hair);
  p.oval(x, hip + 71 * s, 8.4 * s, 11 * s, faces ? SKIN : hair);
  if (faces) {
    p.shape(hair, at(-9, 70), at(-9.4, 78), at(-5, 84), at(3, 85), at(9, 80), at(9, 70), at(7, 76), at(-2, 77), at(-7, 75));
    for (const side of [-1, 1]) p.oval(x + side * 3.3 * s, hip + 71 * s, 0.95 * s, 0.8 * s, "#2a201c");
    p.oval(x, hip + 64.6 * s, 1.9 * s, 0.6 * s, "#a8584a");
  } else p.oval(x, hip + 74 * s, 8.9 * s, 9.5 * s, hair);
  if (cap) p.shape(cap, at(-9.2, 77), at(9.2, 77), at(8.4, 86), at(-8.4, 86));
}

// ---- Furniture ------------------------------------------------------------

/** A round lamp on a cord. */
const pendant = (p: Pen, x: number, y: number, color: string) => {
  p.line("#1a1614", 0.7, [x, y + 14], [x, H]);
  p.shape(color, [x - 13, y], [x + 13, y], [x + 5, y + 14], [x - 5, y + 14]);
  p.oval(x, y, 9, 2.6, "#fff4d0");
  p.shine(x, y, 44, "rgba(255,226,160,0.42)");
};
const chair = (p: Pen, x: number, side: number, wood: string) => {
  p.box(x - 19, 43, 38, 4, wood);
  for (const dx of [-17, 14]) p.box(x + dx, 0, 3, 43, wood);
  p.box(x + side * 17 - 1.5, 43, 3, 40, wood);
  for (const z of [58, 68, 78]) p.box(x + side * 17 - 1.7, z, 3.4, 4, wood);
};
const table = (p: Pen, x: number, w: number, high: number, wood: readonly string[]) => {
  p.box(x + w / 2 - 3, 3, 6, high - 4, "#2a2725");
  p.box(x + w / 2 - 20, 0, 40, 3, "#2a2725");
  p.fade(x, high - 4, w, 4.5, wood);
};
const boards = (p: Pen, x: number, y: number, w: number, h: number, wide: number, [hue, full, light]: [number, number, number], across = false) => {
  for (let at = 0; at < (across ? h : w); at += wide) {
    const k = light * p.between(0.84, 1.14);
    if (across) p.fade(x, y + at, w, Math.min(wide, h - at) - 0.5, [tone(hue, full, k * 0.92), tone(hue, full, k)]);
    else p.fade(x + at, y, Math.min(wide, w - at) - 0.5, h, [tone(hue, full, k), tone(hue, full, k * 0.94), tone(hue, full, k * 1.05)]);
  }
};

// ---- The rooms ------------------------------------------------------------

interface Room {
  back(p: Pen): void;
  front(p: Pen): void;
}
const gondola = (p: Pen, x: number, w: number, tall: number, kinds: readonly Item[], rows: number) => {
  p.box(x - 3, 0, w + 6, tall, "#b7b6b0");
  p.box(x, 0, w, 10, "#6d6c68");
  const step = (tall - 12) / rows;
  for (let i = 0; i < rows; i++) shelf(p, kinds, x, 14 + i * step, w, step - 3.8);
  p.box(x - 3, tall - 1, w + 6, 3, "#efeeea");
};

const CONVENIENCE: Room = {
  back(p) {
    p.fade(0, 0, W, H, ["#cfcdc6", "#f3f2ee"]);
    const [first, wide] = [148, 62.4];
    p.box(first - 5, 0, W - first + 5, 234, "#33363b");
    p.fade(first - 5, 208, W - first + 5, 26, ["#157a73", "#24a297"]);
    ["お茶", "コーヒー", "ジュース", "お水", "ビール"].forEach((word, i) => {
      const x = first + i * wide;
      p.write(word, x + wide / 2, 221, 13, "#ffffff", { widest: wide - 8 });
      p.fade(x + 2, 9, wide - 4, 196, ["#bfd4de", "#eefaff", "#ffffff"]);
      for (let s = 0; s < 5; s++) {
        const y = 14 + s * 38;
        row(p, i === 4 ? ["can"] : i === 1 ? ["can", "bottle"] : ["bottle"], x + 2, y, wide - 4, 30, [2, 4]);
        p.box(x + 2, y - 3, wide - 4, 3, "#8e9aa1");
        for (let k = 0; k < 6; k++) p.box(x + 4 + k * 9.4, y - 2.8, 6.4, 2.5, k % 3 ? "#ffffff" : "#ffe04a");
      }
      p.shape("rgba(255,255,255,0.15)", [x + 8, 9], [x + 19, 9], [x + 46, 205], [x + 31, 205]);
      p.box(x - 0.5, 6, 3, 200, "#1d1f23");
      p.box(i % 2 ? x + 6 : x + wide - 8, 78, 2.2, 64, "#d5dadd");
    });
    p.box(0, 0, 143, 234, "#e7e6e1");
    p.fade(0, 208, 143, 26, ["#d9761d", "#f29a37"]);
    p.write("おにぎり・お弁当", 71, 221, 13.5, "#ffffff", { widest: 132 });
    for (let s = 0; s < 5; s++) {
      const y = 24 + s * 37;
      p.fade(0, y, 143, 33, ["#fffdf2", "#fffef9"]);
      row(p, s === 0 ? ["bento"] : s < 3 ? ["bento", "sandwich"] : ["rice", "sandwich"], 1, y, 141, 14, [2, 4]);
      if (s) row(p, s < 3 ? ["bento"] : ["rice"], 1, y + 12, 141, 14, [3, 6]);
      p.fade(0, y - 4, 143, 4, ["#9ca3a6", "#dfe3e4"]);
      for (let k = 0; k < 9; k++) tag(p, 3 + k * 15.6, y - 3.8, (k + s) % 4 === 0);
    }
    p.box(0, 0, 143, 19, "#8b8f91");
    for (let i = 0; i < 12; i++) p.box(4 + i * 11.6, 4, 9, 2, "#5b5f61");
    for (const [x, word] of [[92, "ＡＴＭ"], [330, "レジ"]] as const) {
      p.box(x - 32, 252, 64, 22, "#ffffff");
      p.write(word, x, 263, 14, "#157a73");
      p.line("#999", 0.6, [x - 24, 274], [x - 24, H]);
      p.line("#999", 0.6, [x + 24, 274], [x + 24, H]);
    }
  },
  front(p) {
    gondola(p, 226, 216, 134, ["bag", "cup", "pack"], 4);
    // Magazines, and somebody who reads one.
    p.box(8, 0, 140, 104, "#c3c6c8");
    for (let s = 0; s < 2; s++)
      for (let i = 0; i < 8; i++) {
        const [x, y, hue] = [10 + i * 17.2, 26 + s * 40, p.between(0, 360)];
        p.fade(x, y, 16, 25, [tone(hue, 60, 62), tone(hue + 40, 70, 78)]);
        p.oval(x + 8, y + 9, 5, 7, "#e7c0a0");
        p.oval(x + 8, y + 15, 4.6, 4, "#3a2a22");
        p.write(p.pick(["旅", "食", "車", "服", "山", "犬"]), x + 8, y + 21, 6, "#ffffff");
        p.box(x - 1, y - 3, 18, 3, "#8c9093");
      }
    person(p, 176, 0, 168, { top: [216, 40, 34], hair: "#241a16" });
  },
};

const DRUGS: Room = {
  back(p) {
    p.fade(0, 0, W, H, ["#d9d7d0", "#f7f6f2"]);
    for (let s = 0; s < 7; s++) for (let i = 0; i < 4; i++) shelf(p, s < 2 ? ["pack", "bag", "bottle"] : ["pack", "bottle", "jar", "pack"], i * 115 + 1, 15 + s * 28.5, 113, 25);
    p.fade(0, 214, W, 24, ["#f0c419", "#ffe03a"]);
    ["かぜ薬", "目薬", "シャンプー", "化粧品"].forEach((word, i) => p.write(word, 57 + i * 115, 226, 16, "#c81c20", { widest: 100 }));
    for (let i = 0; i < 17; i++) offer(p, p.between(16, W - 16), p.between(30, 206), p.between(8, 12.5));
    for (let i = 0; i < 6; i++) {
      p.box(18 + i * 74, 246, 54, 30, i % 2 ? "#d8201f" : "#1c56b4");
      p.write(p.pick(["大特価", "５倍", "毎日安い", "お得"]), 45 + i * 74, 261, 14, "#ffffff", { widest: 50 });
    }
  },
  front(p) {
    gondola(p, 14, 190, 142, ["pack", "bottle", "jar", "bag"], 4);
    // Paper by the dozen.
    for (let s = 0; s < 4; s++)
      for (let i = 0; i < 4; i++) {
        const [x, y, hue] = [262 + i * 40, 14 + s * 24, [205, 340, 130, 48][s]];
        p.fade(x, y, 38, 23, [tone(hue, 45, 70), tone(hue, 50, 88)]);
        for (let k = 0; k < 3; k++) p.oval(x + 7 + k * 12, y + 12, 5.4, 8.5, "rgba(255,255,255,0.75)");
        p.box(x + 6, y + 8, 26, 7, tone(hue, 70, 46));
      }
    p.box(258, 0, 168, 14, "#77736a");
    offer(p, 342, 126, 25);
    person(p, 232, 0, 160, { top: [340, 28, 62], legs: [30, 18, 34], hair: "#3a2419", long: true });
  },
};

const CLOTHES: Room = {
  back(p) {
    p.fade(0, 0, W, H, ["#b9ae9d", "#e9e2d5", "#d9d0c0"]);
    boards(p, 0, 0, W, 14, 46, [28, 34, 34]);
    const hang = (x0: number, x1: number, y: number, least: number, most: number) => {
      p.box(x0, y, x1 - x0, 2.2, "#2b2927");
      for (let x = x0 + 3; x < x1 - 7; ) {
        const [w, long, hue, light] = [p.between(4.5, 8), p.between(least, most), p.pick([215, 28, 0, 40, 200, 150, 345, 90]), p.between(18, 78)];
        const cloth = lit(hue, p.between(6, 42), light);
        p.line("#8b8782", 0.6, [x + w / 2, y - 3], [x + w / 2, y + 2]);
        p.body(cloth, [x, y - 7], [x + w / 2, y - 3], [x + w, y - 7], [x + w + 0.8, y - long], [x - 0.6, y - long]);
        p.line("rgba(0,0,0,0.22)", 0.5, [x + w * 0.55, y - 10], [x + w * 0.6, y - long]);
        x += w * 0.94;
      }
    };
    hang(16, 206, 188, 66, 84);
    hang(254, 444, 188, 74, 96);
    hang(16, 206, 96, 56, 74);
    shelf(p, ["fold"], 254, 20, 190, 26, { tags: false, board: "#6b4a2e", back: ["#9c8f7c", "#6d6252"] });
    shelf(p, ["shoe"], 254, 54, 190, 24, { tags: false, board: "#6b4a2e", back: ["#9c8f7c", "#6d6252"], many: [2, 2] });
    // Bags on the board above, and a long mirror between.
    p.box(14, 204, 194, 3, "#6b4a2e");
    p.box(252, 204, 194, 3, "#6b4a2e");
    for (const x0 of [22, 262])
      for (let i = 0; i < 5; i++) {
        const [x, hue] = [x0 + i * 37, p.pick([24, 0, 210, 140])];
        p.line(tone(hue, 30, 22), 1.4, [x + 6, 224], [x + 9, 236], [x + 17, 236], [x + 20, 224]);
        p.body(lit(hue, 40, p.between(22, 52)), [x, 207], [x + 26, 207], [x + 23, 227], [x + 3, 227]);
      }
    p.box(214, 14, 34, 176, "#4a3626");
    p.fade(217, 17, 28, 170, ["#a9a59c", "#dcdad4", "#f0efec"]);
    for (const x of [60, 160, 300, 400]) p.shine(x, 250, 95, "rgba(255,244,214,0.55)");
  },
  front(p) {
    const dummy = (x: number, coat: [number, number, number], shirt: [number, number, number], skirt?: [number, number, number]) => {
      p.box(x - 1.2, 0, 2.4, 80, "#30302f");
      p.oval(x, 1.5, 17, 2.4, "#30302f");
      if (skirt) p.body(lit(...skirt), [x - 14, 92], [x + 14, 92], [x + 25, 42], [x - 25, 42]);
      p.body(lit(...shirt), [x - 17, 142], [x + 17, 142], [x + 15, 84], [x - 15, 84]);
      for (const side of [-1, 1]) {
        p.body(lit(...coat), [x + side * 5, 148], [x + side * 21, 141], [x + side * 27, 90], [x + side * 20, 88], [x + side * 18, 74], [x + side * 6, 74]);
        p.line("rgba(0,0,0,0.25)", 0.8, [x + side * 17, 128], [x + side * 19, 88]);
        p.shape(tone(coat[0], coat[1], coat[2] * 0.72), [x + side * 4, 148], [x + side * 11, 142], [x + side * 5, 112]);
      }
      p.body(["#efe8db", "#c9bfae"], [x - 4.5, 146], [x + 4.5, 146], [x + 4, 157], [x - 4, 157]);
    };
    dummy(62, [30, 32, 44], [40, 18, 86], [8, 40, 32]);
    dummy(142, [218, 34, 26], [0, 0, 92]);
    dummy(404, [95, 14, 40], [28, 26, 78], [220, 20, 24]);
    // A low table.
    p.fade(206, 58, 146, 5, ["#7b5636", "#a67c52"]);
    for (const x of [210, 344]) p.box(x, 0, 4, 58, "#7b5636");
    row(p, ["fold"], 210, 63, 104, 30, [1, 1]);
    row(p, ["shoe"], 212, 20, 130, 14, [2, 2]);
    p.box(208, 17, 142, 3, "#8c6540");
    p.box(318, 63, 24, 17, "#f7f5ef");
    p.write("新作", 330, 72, 8, "#22211f");
  },
};

const RESTAURANT: Room = {
  back(p) {
    boards(p, 0, 0, W, H, 23, [24, 42, 20]);
    // The kitchen behind the counter.
    p.fade(120, 96, 330, 116, ["#8d8a80", "#d9d3c2"]);
    for (let i = 0; i < 14; i++) for (let j = 0; j < 5; j++) p.box(120 + i * 23.6, 96 + j * 23, 22.8, 22.2, tone(44, 12, p.between(72, 80)));
    p.fade(150, 176, 150, 36, ["#8f9496", "#c5cacb", "#9ba0a2"]);
    for (let i = 0; i < 7; i++) p.line("#5d6163", 1.2, [320 + i * 16, 206], [320 + i * 16, 184 - (i % 3) * 5]);
    for (let i = 0; i < 7; i++) p.oval(320 + i * 16, 181 - (i % 3) * 5, 5, 4.5, "#c0c4c6");
    for (const x of [172, 214, 258]) {
      p.body(["#d6d9da", "#9a9fa1", "#5f6466"], [x - 17, 104], [x + 17, 104], [x + 17, 132], [x - 17, 132]);
      p.oval(x, 132, 17, 3.4, "#55595b");
      p.shine(x, 146, 24, "rgba(255,255,255,0.40)");
    }
    shelf(p, ["bowl"], 326, 142, 122, 20, { tags: false, board: "#8b6a45", back: ["#b7af9c", "#8c8472"], many: [3, 5] });
    person(p, 296, 12, 172, { top: [0, 0, 92], faces: true, apron: "#22355e", cap: "#f4f3ee" });
    // Bottles, the menu on strips of paper, a cat that waves for luck.
    p.box(0, 222, W, 3.4, "#3a2414");
    row(p, ["sake"], 150, 225, 220, 38, [1, 2]);
    p.oval(400, 236, 9, 11, "#f7f3e8");
    p.oval(400, 251, 8, 7.5, "#f7f3e8");
    p.shape("#f7f3e8", [392, 254], [394, 262], [398, 257]);
    p.shape("#f7f3e8", [408, 254], [406, 262], [402, 257]);
    p.round(406, 246, 5, 17, 2.4, "#f7f3e8");
    p.box(392.5, 243, 15, 2, "#c5201f");
    p.oval(400, 235, 4, 5.4, "#e5b93a");
    for (const side of [-1, 1]) p.oval(400 + side * 3, 252, 1, 1, "#241a16");
    ["餃子", "唐揚げ", "枝豆", "冷奴", "焼き鳥", "ラーメン", "チャーハン", "生ビール"].forEach((word, i) => {
      const x = 6 + i * 13.8;
      p.fade(x, 128, 12, 84, ["#efe3c2", "#fbf4dc"]);
      p.down(word, x + 6, 209, Math.min(10, 62 / [...word].length), i % 3 === 1 ? "#b3201c" : "#241a14");
      p.write(String(280 + ((i * 130) % 600)), x + 6, 135, 5.4, "#241a14");
    });
    // The counter, with stools.
    p.fade(110, 0, 350, 100, ["#3b2415", "#5c3a20"]);
    for (let x = 118; x < W; x += 26) p.box(x, 0, 1, 96, "rgba(0,0,0,0.35)");
    p.fade(106, 98, 354, 7, ["#8a5a30", "#c98d52"]);
    for (let x = 140; x < W - 10; x += 44) row(p, ["bowl", "jar", "tea"], x, 105, 30, 12, [1, 1]);
    for (let x = 142; x < W; x += 52) {
      p.box(x - 1.6, 0, 3.2, 62, "#8d9193");
      p.oval(x, 1.6, 13, 2.2, "#6c7072");
      p.round(x - 15, 60, 30, 9, 3.5, "#b02a22");
      p.box(x - 13, 66.5, 26, 1.4, "rgba(255,255,255,0.35)");
    }
    for (const x of [70, 200, 330, 430]) pendant(p, x, 236, "#a8231c");
  },
  front(p) {
    const place = (x: number, who: Look[]) => {
      chair(p, x - 46, -1, "#6b4526");
      chair(p, x + 46, 1, "#6b4526");
      who.forEach((look, i) => {
        const side = i ? 1 : -1;
        p.body(lit(...(look.legs ?? [222, 20, 20])), [x + side * 60, 47], [x + side * 60, 60], [x + side * 24, 60], [x + side * 20, 5], [x + side * 31, 5], [x + side * 34, 47]);
        person(p, x + side * 48, 49, 168, { ...look, sits: true });
      });
      table(p, x - 36, 72, 73, ["#7a4d29", "#b98453"]);
      row(p, ["bowl", "bowl", "jar"], x - 32, 73.5, 64, 9, [1, 1]);
      p.box(x + 4, 73.5, 1, 16, "#2a2725");
      p.box(x - 3, 78, 15, 19, "#f4ecd4");
      p.write("本日", x + 4.5, 91, 5.4, "#b3201c");
      p.box(x + 0, 82, 9, 1, "#5b5148");
    };
    place(108, [{ top: [210, 24, 30], faces: false }, { top: [14, 46, 42], hair: "#4a2c1b", long: true }]);
    place(336, [{ top: [0, 0, 82], legs: [220, 26, 18] }]);
  },
};

const CAFE: Room = {
  back(p) {
    for (let j = 0; j < 30; j++) for (let i = -1; i < 24; i++) p.box(i * 20 + (j % 2) * 10, j * 10, 19.2, 9.3, tone(38, 14, p.between(82, 90)));
    p.box(0, 0, W, H, "rgba(90,60,30,0.10)");
    // Menus in chalk.
    for (let i = 0; i < 3; i++) {
      const x = 118 + i * 112;
      p.box(x, 196, 104, 62, "#5b3b22");
      p.fade(x + 3, 199, 98, 56, ["#1c2420", "#28332d"]);
      p.write(["コーヒー", "ケーキ", "サンド"][i], x + 52, 246, 11, "#f5efdc");
      for (let k = 0; k < 5; k++) {
        p.box(x + 9, 233 - k * 7.4, p.between(34, 54), 1.7, "rgba(245,239,220,0.8)");
        p.write(String(280 + 60 * ((k * 3 + i) % 7)), x + 88, 234 - k * 7.4, 6, "#f0cf6a");
      }
    }
    for (const y of [150, 176]) {
      p.box(8, y, 96, 3, "#6b4526");
      row(p, ["jar", "bowl", "tea"], 10, y + 3, 92, 17, [2, 3]);
    }
    p.box(118, 174, 330, 3, "#6b4526");
    row(p, ["jar", "bowl", "tea", "jar"], 120, 177, 326, 15, [2, 4]);
    // The machine and who works it.
    person(p, 226, 8, 164, { top: [0, 0, 16], faces: true, apron: "#6b4a30", hair: "#2c1c14", long: true });
    p.fade(130, 104, 74, 44, ["#6d7274", "#dfe3e4", "#a9aeb0"]);
    p.box(134, 118, 66, 4, "#2b2d2e");
    for (const x of [146, 167, 188]) p.box(x, 108, 5, 10, "#2b2d2e");
    row(p, ["bowl"], 134, 148, 66, 7, [3, 4]);
    p.fade(108, 0, 146, 100, ["#6a4426", "#946339"]);
    boards(p, 108, 0, 146, 98, 12, [25, 44, 32]);
    p.fade(104, 99, 154, 5, ["#d8d2c6", "#f7f4ee"]);
    // Cakes and bread behind glass.
    p.box(254, 0, 206, 132, "#4b3524");
    for (let s = 0; s < 3; s++) {
      const y = 32 + s * 32;
      p.fade(258, y, 200, 30, ["#fff3d3", "#fffaf0"]);
      row(p, s === 2 ? ["bread"] : s ? ["cake"] : ["cake", "bread"], 260, y, 196, 14, [2, 4]);
      p.box(258, y - 2, 200, 2, "#c9cfd2");
      for (let k = 0; k < 9; k++) p.box(264 + k * 21.5, y, 8, 4, "#ffffff");
    }
    p.shape("rgba(255,255,255,0.22)", [270, 30], [292, 30], [340, 128], [312, 128]);
    p.box(254, 128, 206, 4, "#d9dde0");
    for (const x of [150, 236, 322, 408]) pendant(p, x, 150 + 34, "#2a2725");
    plant(p, 52, 0, 128);
  },
  front(p) {
    for (const [x, who] of [[96, { top: [350, 24, 70], legs: [220, 30, 32], hair: "#5a3520", long: true }], [348, { top: [200, 16, 40], hair: "#1d1715" }]] as [number, Look][]) {
      chair(p, x - 44, -1, "#2f2b28");
      p.body(lit(...(who.legs ?? [222, 20, 20])), [x - 58, 47], [x - 58, 60], [x - 22, 60], [x - 18, 5], [x - 29, 5], [x - 32, 47]);
      person(p, x - 46, 49, 164, { ...who, sits: true });
      chair(p, x + 44, 1, "#2f2b28");
      table(p, x - 30, 60, 72, ["#b98a5b", "#dab384"]);
      p.body(["#ffffff", "#c9c6bf"], [x - 6, 73], [x + 4, 73], [x + 6, 81], [x - 8, 81]);
      p.shape("#a9aeb2", [x + 8, 73], [x + 27, 73], [x + 29, 88], [x + 10, 88]);
      p.shape("#dff0ff", [x + 10, 74.5], [x + 26, 74.5], [x + 27.5, 86.5], [x + 11.4, 86.5]);
    }
    plant(p, 222, 0, 116);
  },
};

const BOOKS: Room = {
  back(p) {
    p.fade(0, 0, W, H, ["#c8bda8", "#efe8da"]);
    for (let i = 0; i < 4; i++) {
      const x = i * 115;
      p.box(x, 0, 115, 226, "#7a5a3a");
      for (let s = 0; s < 7; s++) shelf(p, ["book"], x + 3, 16 + s * 29.6, 109, 26, { tags: false, board: "#a37b50", back: ["#5a4028", "#3a2817"], many: [3, 9] });
      p.fade(x + 3, 224, 109, 18, ["#17456f", "#22608f"]);
      p.write(["文庫", "漫画", "雑誌", "参考書"][i], x + 57, 233, 12, "#ffffff");
    }
    for (let i = 0; i < 5; i++) {
      p.box(20 + i * 92, 256, 58, 18, "#ffffff");
      p.write(p.pick(["新刊", "話題の本", "旅行", "料理", "児童書"]), 49 + i * 92, 265, 11, "#17456f", { widest: 52 });
    }
    person(p, 332, 0, 170, { top: [30, 20, 36], hair: "#28201c" });
  },
  front(p) {
    for (const [x, w] of [[16, 180], [262, 180]]) {
      p.fade(x, 0, w, 62, ["#7a5a3a", "#b08a5e"]);
      p.fade(x - 3, 62, w + 6, 4, ["#b08a5e", "#d3ae80"]);
      for (let i = 0; i < 10; i++) {
        // Piles, with the covers leaning on them.
        const [bx, high, hue] = [x + 2 + i * (w / 10), p.between(4, 17), p.between(0, 360)];
        for (let k = 0; k < high / 2; k++) p.box(bx, 66 + k * 2, 15, 1.8, k % 3 ? "#f4f0e6" : tone(hue, 60, 50));
        p.fade(bx + 0.4, 66 + high, 14.4, 21, [tone(hue, 62, 42), tone(hue + 24, 66, 64)]);
        p.box(bx + 2.4, 66 + high + 13, 10.4, 4.6, "rgba(255,255,255,0.88)");
        p.oval(bx + 7.6, 66 + high + 6.6, 3.6, 3.6, tone(hue + 160, 60, 70));
      }
      p.box(x + w / 2 - 17, 106, 34, 16, "#fff6c8");
      p.write("店員の推し", x + w / 2, 114, 6.6, "#b3201c", { widest: 31 });
    }
    person(p, 228, 0, 162, { top: [140, 18, 30], legs: [222, 28, 26], hair: "#33211a", long: true });
  },
};

const GLASSES: Room = {
  back(p) {
    p.fade(0, 0, W, H, ["#c9c7c1", "#fbfaf7"]);
    for (const x0 of [10, 306]) {
      p.box(x0 - 4, 40, 152, 186, "#7b5b3e");
      for (let s = 0; s < 7; s++) {
        const y = 48 + s * 25;
        p.fade(x0, y, 144, 22, ["#fff9e8", "#ffffff"]);
        p.box(x0, y - 2.4, 144, 2.4, "#c7d3d6");
        for (let i = 0; i < 8; i++) {
          const [x, hue] = [x0 + 9 + i * 18, p.pick(["#1d1b1a", "#5b3420", "#a8823c", "#29425f", "#7d2230", "#8d9193"])];
          for (const side of [-1, 1]) p.ring(hue, 1, x + side * 3.5, y + 7, 2.8);
          p.line(hue, 0.8, [x - 0.8, y + 7.4], [x + 0.8, y + 7.4]);
          p.line(hue, 0.7, [x - 6.4, y + 8], [x - 5, y + 13]);
          p.line(hue, 0.7, [x + 6.4, y + 8], [x + 5, y + 13]);
        }
      }
      p.box(x0 - 4, 0, 152, 40, "#5f452e");
    }
    // The desk, a mirror and who helps.
    p.box(176, 118, 108, 96, "#7b5b3e");
    p.fade(180, 122, 100, 88, ["#b9bdbd", "#eef1f1"]);
    person(p, 232, 8, 166, { top: [220, 26, 22], faces: true, hair: "#1d1715" });
    p.fade(166, 0, 130, 76, ["#8c6a48", "#b58d63"]);
    p.fade(162, 76, 138, 5, ["#e5e1d8", "#ffffff"]);
    for (const x of [60, 140, 230, 330, 410]) {
      p.oval(x, 268, 8, 3, "#fffbe8");
      p.shine(x, 262, 70, "rgba(255,248,224,0.55)");
    }
  },
  front(p) {
    for (const x of [20, 258]) {
      p.box(x, 0, 182, 58, "#6b4d33");
      p.fade(x + 3, 58, 176, 34, ["#fff8e4", "#ffffff"]);
      for (let i = 0; i < 11; i++) {
        // Watches on little cushions.
        const [bx, gold] = [x + 13 + i * 15.6, i % 3 ? "#b7bbbd" : "#c69a3d"];
        p.round(bx - 4, 59, 8, 15, 2.4, "#4a3326");
        p.box(bx - 1.6, 59, 3.2, 19, i % 2 ? "#2a211d" : gold);
        p.oval(bx, 69, 3.6, 3.6, gold);
        p.oval(bx, 69, 2.7, 2.7, "#fdfdfb");
        p.line("#1c1c1c", 0.5, [bx, 69], [bx, 71]);
        p.line("#1c1c1c", 0.5, [bx, 69], [bx + 1.6, 69]);
      }
      p.box(x, 92, 182, 3, "#cfd6d8");
      p.shape("rgba(255,255,255,0.25)", [x + 24, 58], [x + 40, 58], [x + 62, 92], [x + 44, 92]);
    }
  },
};

const ELECTRONICS: Room = {
  back(p) {
    p.fade(0, 0, W, H, ["#c4c8cc", "#f4f6f8"]);
    p.box(0, 100, W, 130, "#22252a");
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 4; i++) {
        // Screens with a view: mountains, sea, flowers, a city at night.
        const [x, y] = [6 + i * 113, 104 + j * 63];
        p.box(x, y, 108, 60, "#08090a");
        const which = (i + j * 3) % 4;
        p.fade(x + 1.5, y + 1.5, 105, 57, [["#2f6b3a", "#9fd0ef", "#2a78cf"], ["#0c5fa8", "#5fc6e6", "#ffe0a0"], ["#3f8a34", "#f39ac0", "#fbd7e6"], ["#0a0d24", "#2b1f55", "#0a1030"]][which]);
        p.c.save();
        p.c.beginPath();
        p.c.rect(x + 1.5, -y - 58.5, 105, 57);
        p.c.clip();
        if (which === 0) {
          p.shape("#5b6f8a", [x, y + 16], [x + 54, y + 48], [x + 108, y + 14]);
          p.shape("#f7fbff", [x + 42, y + 41], [x + 54, y + 48], [x + 67, y + 41], [x + 58, y + 38], [x + 52, y + 42]);
          p.box(x, y, 108, 16, "#3c7d3c");
        } else if (which === 1) {
          p.oval(x + 80, y + 38, 8, 8, "#fff6d0");
          for (let k = 0; k < 7; k++) p.box(x, y + 4 + k * 4, 108, 1.1, "rgba(255,255,255,0.4)");
        } else if (which === 2) for (let k = 0; k < 46; k++) p.oval(x + p.between(2, 106), y + p.between(4, 54), 3.4, 3.4, p.pick(["#ffd0e2", "#ff9fc4", "#ffffff"]));
        else for (let k = 0; k < 14; k++) {
          const high = p.between(12, 42);
          p.box(x + k * 7.8, y, 7, high, "#121735");
          for (let m = 0; m < high / 4; m++) p.box(x + k * 7.8 + 1.4, y + m * 4 + 1, 1.6, 1.8, p.pick(["#ffe9a0", "#ff9d5c", "#8fd0ff"]));
        }
        p.c.restore();
        p.box(x + 76, y + 3, 28, 12, "#ffe22e");
        p.write(`${p.pick([39, 59, 79, 98])},800`, x + 90, y + 9, 8, "#d8201f", { widest: 26 });
      }
    for (let s = 0; s < 3; s++) shelf(p, ["pack", "pack", "jar"], 2, 12 + s * 29, W - 4, 25);
    p.fade(0, 232, W, 24, ["#c4141b", "#e4262c"]);
    ["テレビ", "カメラ", "パソコン", "スマホ"].forEach((word, i) => p.write(word, 57 + i * 115, 244, 15, "#ffffff", { widest: 100 }));
    for (let i = 0; i < 6; i++) offer(p, p.between(16, W - 16), p.between(22, 90), p.between(9, 13));
  },
  front(p) {
    for (const x of [20, 250]) {
      p.fade(x, 78, 190, 5, ["#d5d8da", "#ffffff"]);
      p.box(x + 6, 0, 178, 78, "#aeb3b7");
      p.fade(x + 6, 12, 178, 60, ["#2055b4", "#3f7be0"]);
      p.write("機種変更", x + 95, 42, 24, "#ffffff", { widest: 160 });
      for (let i = 0; i < 9; i++) {
        const bx = x + 12 + i * 19.6;
        p.shape("#c9cdd0", [bx + 2, 83], [bx + 9, 83], [bx + 7, 90], [bx + 4, 90]);
        p.round(bx, 88, 9, 18, 1.3, "#111316");
        p.fade(bx + 0.7, 89.2, 7.6, 15.6, [tone(p.between(180, 330), 80, 45), tone(p.between(0, 80), 85, 70)]);
        p.box(bx + 10.6, 83, 7, 9, "#ffffff");
        p.box(bx + 11.6, 88, 5, 1.6, "#d8201f");
      }
    }
    person(p, 230, 0, 172, { top: [205, 44, 40], legs: [30, 14, 28] });
  },
};

const OLD_SHOP: Room = {
  back(p) {
    boards(p, 0, 0, W, H, 30, [26, 40, 25]);
    p.fade(0, 0, W, H, ["rgba(255,190,110,0)", "rgba(255,190,110,0.20)"]);
    for (let s = 0; s < 5; s++) shelf(p, s % 2 ? ["bowl", "tea", "jar"] : ["tea", "pack", "sake"], 12, 34 + s * 38, 158, 33, { board: "#7b5330", back: ["#5b3c22", "#2c1b0e"], tags: false, many: [2, 4] });
    for (let s = 0; s < 5; s++) shelf(p, s % 2 ? ["pack", "tea"] : ["bowl", "jar"], 292, 34 + s * 38, 158, 33, { board: "#7b5330", back: ["#5b3c22", "#2c1b0e"], tags: false, many: [2, 4] });
    // A doorway with a curtain, and the scroll of the house.
    p.fade(182, 0, 98, 204, ["#2a1a10", "#140c07"]);
    for (let i = 0; i < 3; i++) {
      p.fade(183 + i * 32.4, 122, 31.4, 80, ["#1d2f58", "#2a4173", "#223765"]);
      p.ring("#efe9da", 2.4, 199 + i * 32.4, 160, 10.5);
      p.write(["茶", "和", "福"][i], 199 + i * 32.4, 160, 13, "#efe9da", { font: MINCHO });
    }
    p.box(176, 202, 110, 5, "#7b5330");
    p.fade(172, 218, 118, 44, ["#6a4526", "#946237"]);
    p.write("創業 百年", 231, 240, 23, "#1c120b", { font: MINCHO, widest: 108 });
    for (const x of [30, 432]) {
      p.oval(x, 246, 14, 21, "#f8ead0");
      for (let k = -3; k < 4; k++) p.line("rgba(120,80,40,0.35)", 0.7, [x - 13, 246 + k * 5], [x + 13, 246 + k * 5]);
      p.box(x - 7, 265, 14, 4, "#1c120b");
      p.box(x - 7, 223, 14, 4, "#1c120b");
      p.shine(x, 246, 62, "rgba(255,214,140,0.6)");
    }
    person(p, 232, 0, 158, { top: [350, 22, 46], legs: [350, 22, 40], faces: true, apron: "#ece4d2" });
  },
  front(p) {
    for (const [x, w] of [[12, 196], [252, 196]]) {
      // A platform with trays under cloth and paper.
      boards(p, x, 0, w, 44, 24, [26, 44, 30]);
      p.fade(x - 3, 44, w + 6, 6, ["#8a5d35", "#c08a57"]);
      for (let i = 0; i < 4; i++) {
        const bx = x + 4 + i * (w / 4);
        p.fade(bx, 50, w / 4 - 6, 12, ["#4a2f1a", "#7c5330"]);
        row(p, p.pick([["pack"], ["tea"], ["bowl"], ["cake"], ["jar"]] as Item[][]), bx + 1, 61, w / 4 - 8, 13, [2, 4]);
        p.box(bx + w / 8 - 9, 51, 13, 9, "#f7eed4");
        p.write(p.pick(["五百円", "七百円", "千円"]), bx + w / 8 - 2.5, 55.5, 4, "#241a14", { font: MINCHO });
      }
    }
    p.shape("#9c2620", [222, 0], [238, 0], [238, 3], [222, 3]);
  },
};

const LOBBY: Room = {
  back(p) {
    for (let j = 0; j < 5; j++) for (let i = 0; i < 6; i++) p.fade(i * 77 + 0.5, j * 59 + 0.5, 76, 58, [tone(34, 14, p.between(56, 62)), tone(36, 15, p.between(64, 70))]);
    for (let i = 0; i < 40; i++) p.line("rgba(90,74,56,0.10)", p.between(0.5, 1.6), [p.between(0, W), p.between(0, H)], [p.between(0, W), p.between(0, H)]);
    // Two lifts.
    for (const x of [168, 300]) {
      p.box(x - 5, 0, 106, 222, "#3b3835");
      for (const side of [0, 1]) p.fade(x + side * 48.4, 0, 47.6, 214, ["#7f8486", "#c4c9ca", "#e9eded", "#a8adaf"], true);
      p.box(x + 47.6, 0, 1, 214, "#26282a");
      p.box(x + 28, 224, 40, 13, "#15171a");
      p.write(x < 200 ? "1" : "4 ▼", x + 48, 230.5, 10, "#ff9a3c", { widest: 36 });
    }
    p.box(277, 96, 12, 24, "#cfd3d5");
    for (const y of [103, 113]) p.oval(283, y, 2.4, 2.4, "#ffb35c");
    // Letter boxes and the board with the names of the firms.
    p.box(20, 92, 112, 92, "#8d9294");
    for (let j = 0; j < 6; j++)
      for (let i = 0; i < 5; i++) {
        p.fade(21.5 + i * 22, 93.5 + j * 15.1, 20.6, 13.8, ["#aab0b2", "#d6dadb"]);
        p.box(24 + i * 22, 102 + j * 15.1, 15, 1.4, "#4a4e50");
        p.box(24 + i * 22, 96 + j * 15.1, 7, 2.4, "#ffffff");
      }
    p.box(20, 194, 112, 56, "#1f2326");
    for (let i = 0; i < 6; i++) {
      p.write(`${7 - i}F`, 30, 243.5 - i * 8.4, 6.4, "#ffffff");
      p.box(40, 241.6 - i * 8.4, p.between(38, 82), 3, "#cfd3d5");
    }
    for (const x of [80, 230, 380]) {
      p.oval(x, 280, 12, 3, "#fffbe8");
      p.shine(x, 270, 110, "rgba(255,240,206,0.5)");
    }
    plant(p, 432, 0, 160);
  },
  front(p) {
    p.fade(150, 38, 170, 9, ["#2a2725", "#57524e"]);
    for (const x of [158, 306]) p.box(x, 0, 5, 38, "#8d9193");
    plant(p, 44, 0, 150);
  },
};

const SALON: Room = {
  back(p) {
    p.fade(0, 0, W, H, ["#bdb6aa", "#efebe3"]);
    boards(p, 0, 0, W, 60, 38, [30, 26, 44]);
    for (let i = 0; i < 3; i++) {
      const x = 24 + i * 148;
      p.box(x - 4, 76, 124, 146, "#2a2725");
      p.fade(x, 80, 116, 138, ["#a7a9a6", "#d6d8d5", "#eceeec"]);
      p.box(x, 80, 116, 138, "rgba(150,140,120,0.14)");
      // What the mirror shows: the lamps and the window behind us.
      p.box(x + 62, 122, 44, 74, "rgba(255,255,255,0.55)");
      for (let k = 0; k < 5; k++) p.oval(x - 1, 94 + k * 27, 3.4, 3.4, "#fff6da");
      for (let k = 0; k < 5; k++) p.oval(x + 117, 94 + k * 27, 3.4, 3.4, "#fff6da");
      p.shine(x + 58, 150, 90, "rgba(255,246,220,0.22)");
      p.fade(x - 6, 68, 128, 5, ["#8a6a48", "#c39d72"]);
      row(p, ["bottle", "jar", "tea"], x, 73, 74, 17, [1, 2]);
    }
    p.box(0, 232, W, 3, "#8a6a48");
    row(p, ["bottle", "jar"], 6, 235, 448, 22, [3, 6]);
    person(p, 236, 0, 166, { top: [0, 0, 14], legs: [0, 0, 12], hair: "#6a3f22", long: true });
  },
  front(p) {
    for (const [i, x] of [84, 232, 380].entries()) {
      p.oval(x, 3, 24, 3.4, "#b9bdbf");
      p.box(x - 3, 3, 6, 38, "#b9bdbf");
      p.round(x - 27, 40, 54, 13, 5, "#1d1b1a");
      p.round(x - 22, 50, 44, 48, 7, "#2a2725");
      p.round(x - 22, 50, 12, 48, 5, "rgba(255,255,255,0.12)");
      for (const side of [-1, 1]) p.round(x + side * 27 - 4, 58, 8, 7, 3, "#1d1b1a");
      if (i !== 1) continue;
      // A customer under a cape.
      p.body(["#ece9e4", "#cfcbc4", "#99958e"], [x - 14, 106], [x + 14, 106], [x + 33, 42], [x - 33, 42]);
      p.oval(x, 117, 8, 11, "#3a2318");
    }
  },
};

const ARCADE: Room = {
  back(p) {
    p.fade(0, 0, W, H, ["#1a1230", "#33205e", "#170f2b"]);
    for (const [y, color] of [[236, "#ff3fa4"], [246, "#35e0ff"], [256, "#ffe04a"]] as const) {
      p.box(0, y - 3, W, 9, `${color}33`);
      p.box(0, y, W, 2.6, color);
    }
    for (let i = 0; i < 5; i++) crane(p, 4 + i * 91.5, 0, 86, 206, [330, 190, 48, 275, 140][i]);
    ["景品", "ＧＡＭＥ", "大当たり"].forEach((word, i) => p.write(word, 80 + i * 150, 276, 20, ["#ff8ccb", "#8ff0ff", "#fff08a"][i]));
  },
  front(p) {
    // Machines with toys in capsules, in two rows.
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 6; i++) {
        const [x, y, hue] = [16 + i * 34, 4 + j * 62, (i * 67 + j * 140) % 360];
        p.fade(x, y, 32, 60, [tone(hue, 70, 40), tone(hue, 75, 58)]);
        p.fade(x + 2.5, y + 27, 27, 29, ["#e8eef2", "#ffffff"]);
        for (let k = 0; k < 13; k++) p.oval(x + 6 + (k % 5) * 5, y + 31 + Math.floor(k / 5) * 6.4, 2.9, 2.9, tone((k * 71 + i * 30) % 360, 80, 60));
        p.oval(x + 16, y + 17, 5.4, 5.4, "#e9ecee");
        p.box(x + 14.6, y + 12.6, 2.8, 9, "#7c8286");
        p.round(x + 9, y + 2.4, 14, 7.6, 2, "#1c1e22");
        p.box(x + 3, y + 23, 26, 3, "#fff27a");
      }
    crane(p, 350, 0, 98, 176, 200);
    person(p, 318, 0, 156, { top: [48, 60, 56], legs: [220, 36, 34], hair: "#2a1c16", long: true });
  },
};
/** A machine with a claw and soft toys. */
function crane(p: Pen, x: number, y: number, w: number, h: number, hue: number): void {
  p.fade(x, y, w, h, [tone(hue, 70, 34), tone(hue, 78, 56), tone(hue, 70, 44)]);
  p.fade(x + 5, y + h * 0.38, w - 10, h * 0.47, ["#fff1fb", "#ffffff"]);
  for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) item(p, "plush", x + 6 + i * ((w - 12) / 4.2) + p.between(0, 3), y + h * 0.385 + j * 13, 20, 21, p.between(0, 360), p.r());
  p.line("#8b8f93", 1.6, [x + w * 0.62, y + h * 0.85], [x + w * 0.62, y + h * 0.72]);
  p.line("#c9cdd0", 1.8, [x + w * 0.62 - 7, y + h * 0.63], [x + w * 0.62 - 6, y + h * 0.7], [x + w * 0.62, y + h * 0.72], [x + w * 0.62 + 6, y + h * 0.7], [x + w * 0.62 + 7, y + h * 0.63]);
  p.shape("rgba(255,255,255,0.24)", [x + 12, y + h * 0.38], [x + 22, y + h * 0.38], [x + 40, y + h * 0.85], [x + 28, y + h * 0.85]);
  p.fade(x + 4, y + h * 0.88, w - 8, h * 0.1, ["#fff6a8", "#ffffff"]);
  p.write("キャッチ", x + w / 2, y + h * 0.93, h * 0.07, tone(hue, 80, 42), { widest: w - 14 });
  p.fade(x + 3, y + h * 0.3, w - 6, h * 0.06, ["#d9dde0", "#ffffff"]);
  for (const [dx, color] of [[0.2, "#e4262c"], [0.36, "#2a6ce0"]] as const) p.oval(x + w * dx, y + h * 0.34, 3, 2.4, color);
  p.round(x + w * 0.55, y + h * 0.05, w * 0.34, h * 0.16, 3, "#17171c");
  for (const dx of [1, w - 2.6]) p.fade(x + dx, y + 4, 1.6, h - 8, ["#fff27a", "#ffffff", "#8ff0ff"]);
}

/** In the order that the shader counts them, see INSIDE in facade.ts. */
const ROOM_LIST = [CONVENIENCE, DRUGS, CLOTHES, RESTAURANT, CAFE, BOOKS, GLASSES, ELECTRONICS, OLD_SHOP, LOBBY, SALON, ARCADE];

/** Paints all rooms, a few milliseconds at a time. */
export async function paintRooms(rest: () => Promise<unknown>): Promise<HTMLCanvasElement> {
  const canvas = Object.assign(document.createElement("canvas"), { width: CELL.w * ROOMS.across, height: CELL.h * ROOMS.down });
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineCap = "round";
  for (const [i, room] of ROOM_LIST.entries()) {
    const pen = new Pen(c, randomFrom(1000 + i * 77));
    const [left, top] = [(i % ROOMS.across) * CELL.w, Math.floor(i / ROOMS.across) * CELL.h];
    for (const [draw, from, tall] of [[room.back, 0, H], [room.front, H, LOW]] as const) {
      c.save();
      c.beginPath();
      c.rect(left, top + from * SCALE, CELL.w, tall * SCALE);
      c.clip();
      // The origin is where the wall meets the floor.
      c.setTransform(SCALE, 0, 0, SCALE, left, top + (from + tall) * SCALE);
      draw(pen);
      c.restore();
    }
    await rest();
  }
  return canvas;
}

import type { Light, Region } from "./mesh";
import { paintAds } from "./billboards";
import { paintStreetSheet, SHEET } from "./street-sheet";

/**
 * Every shop sign on one sheet. They use general words for what a shop sells, in
 * the colours and layouts of real Japanese signs, so none claims to be a real business.
 */
const SIZE = 2048;
/** Word, small line below it, background, ink, accent, layout. */
type Sign = [string, string, string, string, string, Layout];
type Layout = "plain" | "badge" | "split" | "band" | "wood";

const WIDE: Sign[] = [
  ["ラーメン", "豚骨・醤油・味噌", "#d3231c", "#fff6df", "#ffd23f", "badge"],
  ["居酒屋", "生ビール 焼き鳥 刺身", "#1b1b20", "#ffd76a", "#c8281e", "split"],
  ["カフェ", "COFFEE & CAKE", "#5a3a22", "#f7ead2", "#c79a5b", "badge"],
  ["ドラッグストア", "くすり・化粧品・日用品", "#f8d90f", "#d4141c", "#1f49a8", "band"],
  ["回転寿司", "一皿 百円から", "#f4f1ea", "#1d1b1a", "#c8221b", "split"],
  ["カラオケ", "24時間営業 学割あり", "#e5007f", "#ffffff", "#ffe100", "band"],
  ["ベーカリー", "焼きたてパン", "#f3e3c3", "#6b3a1a", "#c97b2c", "badge"],
  ["焼肉", "食べ放題 飲み放題", "#1d1512", "#ff5a1f", "#ffd23f", "split"],
  ["牛丼", "並 大盛 特盛", "#f26a12", "#ffffff", "#1d1b1a", "band"],
  ["そば うどん", "手打ち 天ぷら", "#20406b", "#f8f3e6", "#d8b25a", "plain"],
  ["電器 カメラ", "パソコン・スマホ・家電", "#d4141c", "#ffffff", "#ffe100", "band"],
  ["ゲーム", "1F クレーンゲーム 2F メダル", "#2340c8", "#ffffff", "#ff3da5", "split"],
  ["本 文具", "BOOKS", "#0b6b4f", "#ffffff", "#f2d24b", "badge"],
  ["百円ショップ", "全品 100円(税別)", "#e61f7a", "#ffffff", "#ffffff", "plain"],
  ["コンビニ", "ATM 酒 たばこ 24h", "#ffffff", "#137a48", "#f0801c", "band"],
  ["靴 かばん", "SHOES & BAGS", "#f4f4f2", "#26262a", "#26262a", "plain"],
  ["めがね", "視力測定 無料", "#ffffff", "#0c6bb5", "#e3262e", "badge"],
  ["時計 宝石", "買取・修理", "#101a3a", "#e9cf8b", "#e9cf8b", "plain"],
  ["不動産", "賃貸・売買", "#1a9a4a", "#ffffff", "#ffe100", "split"],
  ["携帯ショップ", "機種変更 受付中", "#ffffff", "#e3262e", "#e3262e", "band"],
  ["お好み焼き", "本場の味", "#b4191f", "#ffffff", "#ffcf3a", "badge"],
  ["たこ焼き", "大阪名物", "#ffd21f", "#c5161d", "#1d1b1a", "band"],
  ["古着", "USED CLOTHING", "#e8dfcd", "#26352e", "#a33d25", "split"],
  ["美容室", "HAIR SALON", "#23262d", "#f1efe9", "#b9a27a", "plain"],
  ["お茶屋", "", "#7a4a26", "#f8ecd2", "#2c1a0e", "wood"],
  ["和菓子", "", "#f0e2c4", "#2a1a12", "#7a4a26", "wood"],
  ["漬物", "", "#5b3419", "#f3e2bd", "#22130a", "wood"],
  ["清水焼", "", "#efe6d2", "#20304f", "#5b3419", "wood"],
  ["抹茶", "", "#38543a", "#f4eed8", "#1f2f21", "wood"],
  ["扇子", "", "#8d2a20", "#f8ecd2", "#3d120d", "wood"],
  ["着物", "", "#2d3558", "#f3e9d4", "#171b30", "wood"],
  ["土産", "", "#946336", "#fff3d8", "#3c2410", "wood"],
];
const TALL: Sign[] = [
  ["うどん", "", "#20406b", "#ffffff", "#d8b25a", "plain"],
  ["喫茶店", "", "#5a3a22", "#f7ead2", "#f7ead2", "plain"],
  ["ホテル", "HOTEL", "#101a3a", "#ffe9a8", "#ffe9a8", "band"],
  ["焼き鳥", "", "#c5161d", "#ffffff", "#ffd23f", "plain"],
  ["歯科", "3F", "#ffffff", "#0c6bb5", "#0c6bb5", "band"],
  ["天ぷら", "", "#f3e3c3", "#6b3a1a", "#c5161d", "plain"],
  ["美容室", "2F", "#23262d", "#ffffff", "#e61f7a", "band"],
  ["カラオケ", "", "#e5007f", "#ffffff", "#ffe100", "split"],
  ["居酒屋", "B1", "#1b1b20", "#ffd76a", "#c8281e", "band"],
  ["整体院", "4F", "#1a9a4a", "#ffffff", "#ffffff", "band"],
  ["焼肉", "", "#1d1512", "#ff5a1f", "#ffd23f", "split"],
  ["駐車場", "空", "#ffffff", "#1d4fa3", "#e3262e", "band"],
  ["麻雀", "5F", "#0b6b4f", "#ffffff", "#ffe100", "band"],
  ["英会話", "6F", "#f26a12", "#ffffff", "#ffffff", "band"],
  ["ラーメン", "", "#ffd21f", "#c5161d", "#c5161d", "split"],
  ["質屋", "", "#ffe100", "#1d1b1a", "#c5161d", "plain"],
  ["薬", "", "#ffffff", "#137a48", "#137a48", "split"],
  ["眼科", "3F", "#ffffff", "#0c6bb5", "#1a9a4a", "band"],
  ["まんが喫茶", "", "#2340c8", "#ffffff", "#ffe100", "plain"],
  ["寿司", "", "#f4f1ea", "#1d1b1a", "#c8221b", "split"],
  ["ゲーム", "", "#6a1fb8", "#ffffff", "#2ce0e6", "split"],
  ["学習塾", "5F", "#1d4fa3", "#ffffff", "#ffe100", "band"],
  ["中華料理", "", "#c5161d", "#ffe100", "#ffe100", "plain"],
  ["バー", "BAR", "#17141f", "#ff7bd0", "#2ce0e6", "band"],
  ["お茶", "", "#38543a", "#f4eed8", "#1f2f21", "wood"],
  ["甘味処", "", "#8d2a20", "#f8ecd2", "#3d120d", "wood"],
  ["旅館", "", "#5b3419", "#f3e2bd", "#22130a", "wood"],
  ["そば", "", "#efe6d2", "#20304f", "#5b3419", "wood"],
  ["京漬物", "", "#7a4a26", "#f8ecd2", "#2c1a0e", "wood"],
  ["陶器", "", "#2d3558", "#f3e9d4", "#171b30", "wood"],
  ["和紙", "", "#f0e2c4", "#2a1a12", "#7a4a26", "wood"],
  ["お食事", "", "#946336", "#fff3d8", "#3c2410", "wood"],
];

const area = (x: number, y: number, w: number, h: number): Region => [(x + 2) / SIZE, 1 - (y + h - 2) / SHEET.height, (x + w - 2) / SIZE, 1 - (y + 2) / SHEET.height];
/** Where each sign is on the sheet. The first 24 are modern, the last 8 of wood. */
export const WIDE_SIGNS = WIDE.map((_, i) => area((i % 4) * 512, Math.floor(i / 4) * 128, 512, 128));
export const TALL_SIGNS = TALL.map((_, i) => area((i % 16) * 128, 1024 + Math.floor(i / 16) * 512, 128, 512));

/** The colour of the light that each sign throws on the street: that of its brightest part. */
const glowOf = ([, , back, ink, accent]: Sign): Light => {
  const parts = [back, accent, ink].map((color): Light => [1, 3, 5].map((i) => (parseInt(color.slice(i, i + 2), 16) / 255) ** 2.2) as unknown as Light);
  const best = parts.reduce((a, b) => (Math.max(...b) > Math.max(...a) * 1.6 ? b : a));
  const most = Math.max(...best);
  return [best[0] / most, best[1] / most, best[2] / most];
};
export const WIDE_GLOW = WIDE.map(glowOf);
export const TALL_GLOW = TALL.map(glowOf);

export const GOTHIC = '"Yu Gothic UI", "Hiragino Sans", "Noto Sans CJK JP", "Noto Sans JP", Meiryo, sans-serif';
export const MINCHO = '"Yu Mincho", "Hiragino Mincho ProN", "Noto Serif CJK JP", "Noto Serif JP", "MS PMincho", serif';

/** Letters below each other. In vertical writing the long-vowel mark stands upright. */
export function writeDown(c: CanvasRenderingContext2D, word: string, x: number, middle: number, height: number, widest: number): void {
  const letters = [...word];
  const step = Math.min(widest * 1.08, height / letters.length);
  const size = Math.min(widest, step * 0.98);
  c.font = c.font.replace(/[\d.]+px/, `${size}px`);
  letters.forEach((letter, k) => {
    const y = middle + (k - (letters.length - 1) / 2) * step;
    if (letter !== "ー") return c.fillText(letter, x, y);
    c.save();
    c.translate(x, y);
    c.transform(0, 1, 1, 0, 0, 0);
    c.fillText(letter, 0, 0);
    c.restore();
  });
}

/** Paints the sheet itself. */
export function paintSigns(): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement("canvas"), { width: SHEET.width, height: SHEET.height });
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.textAlign = "center";
  c.textBaseline = "middle";
  const wood = (x: number, y: number, w: number, h: number, back: string, edge: string) => {
    c.fillStyle = back;
    c.fillRect(x, y, w, h);
    c.globalAlpha = 0.16;
    c.fillStyle = edge;
    for (let i = 0; i < 9; i++) c.fillRect(w > h ? x : x + ((i * 37 + 11) % w), w > h ? y + ((i * 29 + 7) % h) : y, w > h ? w : 2, w > h ? 2 : h);
    c.globalAlpha = 1;
    c.strokeStyle = edge;
    c.lineWidth = 10;
    c.strokeRect(x + 5, y + 5, w - 10, h - 10);
  };
  WIDE.forEach(([word, small, back, ink, accent, layout], i) => {
    const [x, y, w, h] = [(i % 4) * 512, Math.floor(i / 4) * 128, 512, 128];
    c.fillStyle = back;
    c.fillRect(x, y, w, h);
    let [left, right, middle] = [x + 16, x + w - 16, y + (small ? 52 : 68)];
    if (layout === "wood") {
      wood(x, y, w, h, back, accent);
      c.fillStyle = ink;
      c.font = `900 82px ${MINCHO}`;
      const letters = [...word];
      letters.forEach((letter, k) => c.fillText(letter, x + 256 + (k - (letters.length - 1) / 2) * 128, y + 68));
      return;
    }
    if (layout === "band") {
      c.fillStyle = accent;
      c.fillRect(x, y + 92, w, 36);
    } else if (layout === "split") {
      c.fillStyle = accent;
      c.fillRect(x, y, 26, h);
      c.fillRect(x + w - 26, y, 26, h);
      left += 20;
      right -= 20;
    } else if (layout === "badge") {
      // A round mark: a bowl, a cup or just the first letter.
      c.fillStyle = accent;
      c.beginPath();
      c.arc(x + 62, y + 64, 46, 0, 7);
      c.fill();
      c.fillStyle = back;
      c.font = `900 58px ${GOTHIC}`;
      c.fillText([...word][0], x + 62, y + 68);
      left = x + 118;
    }
    c.fillStyle = ink;
    c.font = `900 ${small ? 72 : 84}px ${GOTHIC}`;
    c.fillText(word, (left + right) / 2, middle, right - left);
    if (small) {
      c.font = `700 25px ${GOTHIC}`;
      c.fillStyle = layout === "band" ? (accent === "#ffe100" || accent === "#ffffff" || accent === "#ffcf3a" ? "#1d1b1a" : "#ffffff") : ink;
      c.fillText(small, (left + right) / 2, y + 110, right - left);
    }
  });
  TALL.forEach(([word, small, back, ink, accent, layout], i) => {
    const [x, y, w, h] = [(i % 16) * 128, 1024 + Math.floor(i / 16) * 512, 128, 512];
    c.fillStyle = back;
    c.fillRect(x, y, w, h);
    let [middle, height] = [y + 258, 440];
    if (layout === "wood") wood(x, y, w, h, back, accent);
    else if (layout === "plain") {
      c.strokeStyle = accent;
      c.lineWidth = 6;
      c.strokeRect(x + 9, y + 9, w - 18, h - 18);
    } else if (layout === "split") {
      c.fillStyle = accent;
      c.fillRect(x, y, w, 30);
      c.fillRect(x, y + h - 30, w, 30);
      height = 410;
    } else {
      c.fillStyle = accent;
      c.fillRect(x, y + h - 84, w, 84);
      c.fillStyle = accent === ink || accent === "#ffffff" || accent === "#ffe9a8" ? back : back === "#ffffff" ? "#ffffff" : back;
      c.font = `900 46px ${GOTHIC}`;
      c.fillText(small, x + 64, y + h - 40, 112);
      [middle, height] = [y + 214, 390];
    }
    c.fillStyle = ink;
    c.font = `900 90px ${layout === "wood" ? MINCHO : GOTHIC}`;
    writeDown(c, word, x + 64, middle, height, 98);
  });
  c.translate(0, SHEET.top);
  paintStreetSheet(c, GOTHIC);
  paintAds(c, SHEET.height - SHEET.top - 512);
  return canvas;
}

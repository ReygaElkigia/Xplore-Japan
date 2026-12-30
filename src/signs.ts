/** General words for shops, so no sign claims to be a real business. */
const WIDE = ["ラーメン", "居酒屋", "カフェ", "薬局", "本屋", "寿司", "カラオケ", "パン工房"];
const TALL = ["うどん", "喫茶店", "ホテル", "焼き鳥", "歯科", "天ぷら", "美容室", "ゲーム"];
const COLORS = [
  ["#d8322b", "#ffffff"],
  ["#1d4fa3", "#ffffff"],
  ["#f3c321", "#25211c"],
  ["#1f8a5b", "#ffffff"],
  ["#f6f1e6", "#c22a24"],
  ["#2a2a32", "#f7d64a"],
  ["#e5672a", "#ffffff"],
  ["#f2f4f6", "#20428f"],
];
const FONT = '"Yu Gothic UI", "Hiragino Sans", "Noto Sans CJK JP", "Noto Sans JP", Meiryo, sans-serif';

/**
 * All shop signs on one sheet: eight wide ones in the upper half (two columns),
 * eight tall ones side by side in the lower half.
 */
export function paintSigns(): string {
  const canvas = Object.assign(document.createElement("canvas"), { width: 1024, height: 1024 });
  const c = canvas.getContext("2d")!;
  c.textAlign = "center";
  c.textBaseline = "middle";
  const board = (i: number, x: number, y: number, w: number, h: number) => {
    const [back, front] = COLORS[i];
    c.fillStyle = back;
    c.fillRect(x, y, w, h);
    c.strokeStyle = front;
    c.lineWidth = 5;
    c.strokeRect(x + 9, y + 9, w - 18, h - 18);
    c.fillStyle = front;
  };
  WIDE.forEach((word, i) => {
    const [x, y] = [(i % 2) * 512, Math.floor(i / 2) * 128];
    board(i, x, y, 512, 128);
    c.font = `800 78px ${FONT}`;
    c.fillText(word, x + 256, y + 68, 450);
  });
  TALL.forEach((word, i) => {
    board((i + 3) % 8, i * 128, 512, 128, 512);
    c.font = `800 88px ${FONT}`;
    const letters = [...word];
    const step = Math.min(120, 440 / letters.length);
    letters.forEach((letter, k) => {
      const y = 768 + (k - (letters.length - 1) / 2) * step;
      // In vertical writing the long-vowel mark stands upright.
      if (letter === "ー") {
        c.save();
        c.translate(i * 128 + 64, y);
        c.transform(0, 1, 1, 0, 0, 0);
        c.fillText(letter, 0, 0);
        c.restore();
      } else c.fillText(letter, i * 128 + 64, y);
    });
  });
  return canvas.toDataURL("image/png");
}

import type { Region } from "./mesh";

/** Colours and patterns of the temple models, by the numbers in `Stuff`. */
export const TEMPLE = /* glsl */ `
float line(float x, float low, float high) {
  float e = fwidth(x) * 0.75 + 0.001;
  return smoothstep(low - e, low + e, x) * (1.0 - smoothstep(high - e, high + e, x));
}
// 1 up close, 0 where a pattern of this size would only flicker.
float near(float x) { return 1.0 - smoothstep(0.25, 0.7, fwidth(x)); }

vec3 temple(FragmentInput fsInput, inout float gloss) {
  vec2 s = fsInput.attributes.texCoord_0;
  float stuff = floor(fsInput.attributes.texCoord_1.x + 0.5);
  float extra = fsInput.attributes.texCoord_1.y;
  vec3 p = fsInput.attributes.positionMC;
  vec3 c = pow(fsInput.attributes.color_0.rgb, vec3(2.2));
  vec3 worn = c * (0.90 + 0.14 * noise(p * 1.3) + 0.06 * noise(p * 9.0));

  if (stuff == 1.0) {
    // Round tiles over flat ones, running down the roof.
    vec2 q = vec2(s.x / 0.34, s.y / 0.42);
    float t = fract(q.x);
    float rounded = t < 0.44 ? 0.72 + 0.62 * sin(t / 0.44 * 3.1416) : 0.50 + 0.22 * abs(t - 0.72) / 0.28;
    float step_ = 0.80 + 0.20 * smoothstep(0.0, 0.22, fract(q.y));
    float piece = 0.93 + 0.14 * hash(floor(q.x) * 3.1 + floor(q.y) * 17.0);
    gloss = 0.12;
    return worn * mix(0.84, rounded * mix(1.0, step_ * piece, near(q.y)), near(q.x));
  }
  if (stuff == 2.0) {
    // Rafters under the eaves, with yellow ends.
    float q = s.x / 0.42;
    float bar = line(fract(q), 0.22, 0.78);
    vec3 wood = s.y < 0.14 ? vec3(0.80, 0.52, 0.07) : c;
    return mix(mix(vec3(0.42, 0.36, 0.28), c, 0.5), mix(c * 0.32, wood, bar), near(q));
  }
  if (stuff == 3.0) {
    float q = s.x / 0.17;
    float bar = line(fract(q), 0.25, 0.75);
    return mix(c * 0.62, mix(vec3(0.02, 0.022, 0.02), c, bar), near(q));
  }
  if (stuff == 4.0) return pow(texture(u_sheet, s).rgb, vec3(2.2));
  if (stuff == 5.0) {
    vec2 q = s / vec2(1.2, 0.6);
    q.x += 0.5 * mod(floor(q.y), 2.0);
    float slab = line(fract(q.x), 0.012, 0.988) * line(fract(q.y), 0.025, 0.975);
    return worn * mix(0.95, mix(0.62, 0.92 + 0.14 * hash(floor(q.x) + floor(q.y) * 31.0), slab), near(q.y));
  }
  if (stuff == 6.0) { gloss = 0.7; return worn; }
  if (stuff == 7.0) {
    // The round ends of the tiles along the edge of a roof.
    vec2 q = vec2(fract(s.x / 0.34) - 0.22, (s.y - 0.13) / 0.34);
    float e = fwidth(s.x / 0.34) + 0.01;
    float disc = 1.0 - smoothstep(0.24 - e, 0.24 + e, length(q));
    return mix(c * 0.75, mix(c * 0.45, c * 1.35, disc), near(s.x / 0.34));
  }
  if (stuff == 8.0) {
    // Boxes, bags and souvenirs on display.
    vec2 q = s / vec2(0.24, 0.19);
    vec2 at = floor(q);
    float pick = hash(at.x * 5.3 + at.y * 91.7 + floor(p.x + p.y) * 0.37);
    vec3 box = pick < 0.2 ? vec3(0.60, 0.05, 0.04) : pick < 0.38 ? vec3(0.78, 0.66, 0.42) : pick < 0.52 ? vec3(0.80, 0.36, 0.05)
             : pick < 0.64 ? vec3(0.07, 0.17, 0.36) : pick < 0.76 ? vec3(0.09, 0.26, 0.13) : pick < 0.9 ? vec3(0.82, 0.79, 0.72) : vec3(0.52, 0.16, 0.30);
    float label = line(fract(q.x), 0.28, 0.72) * line(fract(q.y), 0.30, 0.62);
    box = mix(box, pick < 0.52 ? vec3(0.85, 0.80, 0.66) : vec3(0.70, 0.12, 0.07), label * step(0.35, fract(pick * 7.0)));
    float gap = line(fract(q.x), 0.05, 0.95) * line(fract(q.y), 0.03, 0.90);
    return mix(vec3(0.38, 0.27, 0.17), mix(vec3(0.10, 0.06, 0.04), box, gap), near(q.x)) * 1.15;
  }
  if (stuff == 9.0) {
    // Paper lanterns, with a little light coming through.
    float rib = p.z * extra;
    float fold = 0.80 + 0.26 * sin(fract(rib) * 3.1416);
    return pow(texture(u_sheet, s).rgb, vec3(2.2)) * mix(0.97, fold, near(rib)) * 1.22;
  }
  if (stuff == 10.0) {
    vec2 q = s / vec2(1.05, 1.15);
    float frame = line(fract(q.x), 0.07, 0.93) * line(fract(q.y), 0.06, 0.94);
    float inner = line(fract(q.x), 0.12, 0.88) * line(fract(q.y), 0.11, 0.89);
    return worn * mix(0.88, mix(1.0, mix(0.55, 0.86, inner), frame), near(q.x));
  }
  if (stuff == 11.0) {
    float q = s.y / 0.09;
    return worn * mix(0.9, 0.72 + 0.34 * fract(q), near(q));
  }
  return worn;
}
`;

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
  const plaque = (x: number, word: string) => {
    c.fillStyle = "#c79a3c";
    c.fillRect(x, 512, 512, 256);
    c.fillStyle = "#1c2f4d";
    c.fillRect(x + 22, 534, 468, 212);
    // Read from right to left, as on the old boards.
    [...word].reverse().forEach((letter, i) => write(letter, x + 106 + i * 150, 644, 142, 1, "#e8c263"));
  };
  plaque(512, "浅草寺");
  plaque(1024, "金龍山");
  plaque(1536, "施無畏");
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
  return canvas.toDataURL("image/png");
}

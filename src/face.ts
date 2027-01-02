import { randomFrom } from "./random";
import { hypot } from "./shapes";

/**
 * Faces: how they are shaped, and how their skin, eyes and lips look. All in centimetres on someone
 * 166 cm tall, as seen from the front: `y` goes to their left, and `v` up from the chin.
 */
export const CHIN = 144;

/** What makes one face different from the next. Most are a share of what is usual. */
export interface Features {
  /** How far the eyes open in centimetres, how much higher their outer corner is, and how deep the fold of the lid is. */
  eye: number;
  slant: number;
  fold: number;
  nose: number;
  wide: number;
  lips: number;
  smile: number;
  cheeks: number;
  bones: number;
  /** How broad the jaw is. */
  jaw: number;
  /** From 0 for the young to 1. */
  age: number;
  /** How thick the eyebrows are, and how much of a beard there is. */
  brow: number;
  beard: number;
  /** What is on the lips and the lashes. */
  rouge: number;
  lashes: number;
  mask?: readonly [number, number, number];
  child?: boolean;
}

type Row = readonly [z: number, w: number, f: number, b: number, e: number];
/** A head without its face: how far it goes to the side, to the front and to the back, and how square it is. */
const HEAD: readonly Row[] = [
  [126, 8.5, 9.4, 5, 2.2], [133, 8.6, 8, 7, 2.2], [138, 6.2, 5.4, 7, 2], [141, 5.6, 4.7, 6.6, 2], [142.7, 5.6, 5.1, 6.5, 1.95], [143.6, 5.7, 6.6, 6.5, 1.85], [144.05, 5.85, 7.7, 6.6, 1.76],
  [144.7, 6.05, 8.25, 6.7, 1.74], [145.6, 6.3, 8.55, 6.9, 1.76], [147, 6.65, 8.7, 7.5, 1.84], [149, 7, 8.8, 8.4, 1.98], [151, 7.25, 8.9, 9.1, 2.1], [153, 7.4, 8.98, 9.5, 2.18], [155, 7.52, 9.1, 9.75, 2.24],
  [157, 7.6, 9.3, 9.95, 2.28], [159.4, 7.6, 9.36, 10, 2.3], [161, 7.38, 9.05, 9.8, 2.25], [162.4, 7, 8.4, 9.4, 2.2], [163.7, 6.35, 7.4, 8.6, 2.15], [164.8, 5.4, 6.1, 7.3, 2.1], [165.6, 4.2, 4.7, 5.6, 2.05], [166.1, 2.8, 3.1, 3.8, 2], [166.35, 0.2, 0.2, 0.2, 2],
];
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const ease = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** The head at a height. */
export function headAt(z: number, jaw = 1): Row {
  const i = clamp(HEAD.findIndex((row) => row[0] > z), 1, HEAD.length - 1);
  const [a, b] = z >= HEAD[HEAD.length - 1][0] ? [HEAD[HEAD.length - 1], HEAD[HEAD.length - 1]] : [HEAD[i - 1], HEAD[i]];
  const t = b[0] > a[0] ? clamp((z - a[0]) / (b[0] - a[0]), 0, 1) : 0;
  const mix = (k: number) => a[k] + (b[k] - a[k]) * t;
  return [z, mix(1) * (1 + (jaw - 1) * ease(143, 144.5, z) * ease(153, 148.5, z)), mix(2), mix(3), mix(4)];
}
const bell = (t: number) => Math.exp(-t * t);
/** A round hill around a spot, 1 at the top. */
const hill = (a: number, b: number) => Math.exp(-a * a - b * b);
/** How far away a line between two spots is. */
const away = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => {
  const [dx, dy] = [x1 - x0, y1 - y0];
  const t = clamp(((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy), 0, 1);
  return hypot(x - x0 - dx * t, y - y0 - dy * t);
};

/** Where the middle of an eye is, and how far it goes to each side. */
export const EYE = { s: 3.2, v: 10.4, half: 1.44 } as const;
/** Heights of the lids over the line between the corners of an eye, `u` centimetres outwards from its middle. */
export function lids({ eye, child }: Features, u: number): [low: number, high: number] {
  const t = Math.min(1, Math.abs(u / EYE.half));
  const much = eye * (child ? 1.12 : 1);
  return [-0.56 * much * (1 - t ** 2.1) ** 0.85 * (1 + 0.22 * (u / EYE.half)), much * (1 - t ** 2.5) ** 0.72 * (1 - 0.1 * (u / EYE.half))];
}
/** Where the lips meet. */
const mouth = ({ smile }: Features, s: number) => 3.78 + 0.05 * Math.cos(s * 2.6) + 0.045 * smile * s * s - 0.02 * s;
const lipsHalf = ({ smile, child }: Features) => (child ? 2.15 : 2.45) + 0.22 * smile;

/** How far a face stands out of the smooth head, straight to the front. */
function stands(f: Features, y: number, v: number): number {
  const s = Math.abs(y);
  const { bones, cheeks, nose, wide, lips, age } = f;
  // Cheekbones, full cheeks, temples
  let out = 0.38 * hill((s - 4.7) / 1.9, (v - 8.4) / 1.5) + 0.34 * cheeks * hill((s - 4.1) / 2.1, (v - 5.3) / 2.3) - 0.26 * hill((s - 6.6) / 1.3, (v - 13) / 2.2);
  if (v > 7.6 && v < 16) {
    // Brow, sockets, and the balls of the eyes in them
    out += 0.3 * bones * hill((s - 2.9) / 2.5, (v - 12.8) / 1.0) + 0.1 * bones * hill(s / 1.2, (v - 13) / 1.1);
    out += 0.6 * hill((s - 3.25) / 1.35, (v - 10.35) / 0.95) - 0.66 * hill((s - 3.1) / 1.75, (v - 10.8) / 1.15) - 0.42 * hill((s - 1.65) / 0.7, (v - 10.7) / 1.05);
  }
  if (v > 4.5 && v < 13 && s < 3.4) {
    // Nose: its bridge, tip, wings and openings
    const t = clamp((12.3 - v) / 5.6, 0, 1);
    out += 2 * nose * (0.1 + 0.9 * t ** 1.15) * ease(13, 11.4, v) * ease(5.3, 6.35, v) * bell(s / (wide * (0.6 + 0.5 * t * t)));
    if (v < 9) out += 0.3 * nose * hill(s / 0.8, (v - 6.75) / 0.72) + 0.62 * hill((s - 1.3 * wide) / 0.52, (v - 6.15) / 0.58) - 0.14 * hill((s - 2.05 * wide) / 0.3, (v - 6.4) / 0.8) + 0.22 * hill(s / 0.32, (v - 5.7) / 0.4) - 0.3 * hill((s - 0.74) / 0.33, (v - 5.62) / 0.2);
  }
  if (v < 9.5) {
    // Mouth: teeth lie behind it, then the groove under the nose, both lips and the line between them
    const half = lipsHalf(f);
    const m = mouth(f, s);
    out += 0.42 * hill(s / 3.1, (v - 3.9) / 2.1);
    if (s < half && v > 1.5 && v < 6.8) {
      const q = 1 - (s / half) ** 2;
      out += 0.05 * hill((s - 0.52) / 0.22, (v - 4.95) / 0.55) - 0.1 * hill(s / 0.28, (v - 5) / 0.55);
      out += lips * q ** 0.6 * (0.24 * bell((v - m - 0.34 * lips) / 0.32) + 0.32 * bell((v - m + 0.48 * lips) / 0.4)) - 0.24 * q ** 0.4 * bell((v - m) / 0.11);
    }
    out -= (0.14 + 0.08 * f.smile) * hill((s - half - 0.22) / 0.42, (v - m - 0.02) / 0.5);
    // Chin, and the fold above it
    if (v < 4.5) out += 0.42 * hill(s / 1.75, (v - 0.9) / 1.05) - 0.26 * hill(s / 2.1, (v - 2.1) / 0.5);
    // The fold from the nose to the mouth
    const fold = away(s, v, 1.95 * wide, 6.5, 3.35, 3.5);
    if (fold < 2) out += (0.05 + 0.16 * age) * ((s > 2 && s < 3.4 && v < 6.6 ? bell((fold - 0.55) / 0.5) : 0) - bell(fold / 0.26));
  }
  if (age > 0) {
    out += age * (0.13 * hill((s - 3.2) / 1.3, (v - 9.1) / 0.3) - 0.13 * hill((s - 3.1) / 1.4, (v - 8.62) / 0.2));
    for (let k = 0; k < 3; k++) out -= 0.045 * age * bell((v - 14.5 - k * 0.95 - 0.12 * Math.cos(y * 0.8 + k)) / 0.1) * ease(5.5, 3.5, s);
    for (let k = 0; k < 3; k++) out -= 0.05 * age * bell((v - 10.5 - (k - 1) * 0.45 * (s - 4.4)) / 0.07) * ease(4.7, 5, s) * ease(6.4, 5.6, s);
  }
  // Lids lie over the eye, with a fold above.
  const u = s - EYE.s;
  if (Math.abs(u) < 1.9) {
    const w = v - EYE.v - f.slant * u;
    const [low, high] = lids(f, u);
    const inside = ease(-0.05, 0.05, w - low) * ease(0.05, -0.05, w - high);
    const near = ease(1.9, 1.3, Math.abs(u));
    out -= 0.1 * inside + 0.075 * f.fold * near * bell((w - high - 0.26 - 0.1 * near) / 0.075) - 0.03 * near * bell((w - high - 0.1) / 0.09);
  }
  return out;
}

/** A mask over the mouth: how far it stands out of the head, and how sure it is that it covers this spot. */
function masked(y: number, v: number): [out: number, there: number] {
  const s = Math.abs(y);
  const [top, low, side] = [8.55 + 0.75 * bell(s / 1.5) - 0.012 * s * s, -0.55 + 0.055 * s * s * 0.6, 6.7 - 0.05 * (v - 4) ** 2 * 0.4];
  const there = ease(-0.04, 0.04, top - v) * ease(-0.04, 0.04, v - low) * ease(-0.04, 0.04, side - s);
  let out = 1.72 * hill(s / 3.4, (v - 5.9) / 3.6) + 0.55 * bell(s / 0.9) * ease(4.2, 7, v) + 0.12;
  // Pleats
  for (const at of [2.4, 4.2, 6]) out += 0.09 * ease(at + 0.55, at, v) * ease(at - 0.07, at, v) + 0.03 * bell((v - at + 0.1) / 0.1);
  return [out, there];
}

/** Where the skin is, straight in front of a spot on the smooth head. */
export function faceAt(f: Features, y: number, z: number): number {
  const v = z - CHIN;
  if (v < -3 || v > 19) return 0;
  let out = stands(f, y, v) * ease(-1.6, 0.2, v) * ease(7.4, 6, Math.abs(y));
  if (f.mask) {
    const [cloth, there] = masked(y, v);
    out = out * (1 - there) + Math.max(cloth, out + 0.08) * there;
  }
  return out;
}

/** Heights at which the shape has corners, closer together where more happens. */
export const FACE_ROWS = [126, 133, 138, 141, 142.7, 143.6, ...[0.05, 0.75, 1.5, 2.15, 2.8, 3.3, 3.78, 4.2, 4.8, 5.4, 5.9, 6.5, 7.2, 8.2, 9.2, 9.9, 10.45, 11, 11.7, 12.7, 13.9, 15.4, 17].map((v) => CHIN + v), 162.4, 163.7, 164.8, 165.6, 166.1, 166.35] as const;
/** The same on the way from the middle to the side, as a part of how wide the head is, and from there on in degrees. */
const ACROSS = [0, 0.055, 0.12, 0.19, 0.27, 0.36, 0.45, 0.54, 0.63, 0.72, 0.8] as const;
const ROUND = [70, 84, 98, 115, 138, 160, 180] as const;
/** Angles of the corners around the head, from the back over the left side and the front to the back again. */
export function faceWays(z: number): number[] {
  const e = headAt(z)[4];
  const half = [...ACROSS.map((t) => Math.asin(t ** (e / 2))), ...ROUND.map((a) => (a * Math.PI) / 180)];
  return [...half.slice(1).reverse(), ...half.map((a) => -a)];
}

// ---- The picture ----------------------------------------------------------------------------------

/** What the picture of a face shows, to each side and from below the chin to the hair. To its right is another one that says how the skin leans. */
export const SIDE = 8.6;
export const [LOW, TOP] = [-3, 19.6];
/** Centimetres from a spot in the picture to the same spot in the other one. */
export const LEANS = 2 * SIDE + 0.4;
/** A slope of this much is as steep as it gets. */
export const STEEP = 1.6;

/** Where a corner of the shape is in the picture. Beyond the cheeks all skin is the same. */
export function onPicture(y: number, a: number): number {
  const side = Math.abs(a);
  const over = ease(0.9, 1.75, side) * 1.7;
  return clamp(y + Math.sign(a) * over, -SIDE + 0.15, SIDE - 0.15);
}

/** How the shape made of corners leans at a height, which is what the picture need not say again. */
function plainly(f: Features): (z: number, s: number) => [across: number, up: number] {
  const rows = FACE_ROWS.filter((z) => z > 140 && z < 164);
  const at = rows.map((z) => {
    const [, w, front, , e] = headAt(z, f.jaw);
    return ACROSS.map((t) => {
      const y = t * w;
      return [y, front * (1 - t ** e) ** (1 / e) + faceAt(f, y, z)] as const;
    });
  });
  const last = ACROSS.length - 1;
  const lean = rows.map((_, i) =>
    ACROSS.map((_, k): [number, number] => {
      const [a, b] = [at[i][Math.max(0, k - 1)], at[i][Math.min(last, k + 1)]];
      const [c, d] = [Math.max(0, i - 1), Math.min(rows.length - 1, i + 1)];
      return [k ? (b[1] - a[1]) / (b[0] - a[0]) : 0, (at[d][k][1] - at[c][k][1]) / (rows[d] - rows[c])];
    }),
  );
  return (z, s) => {
    const i = clamp(rows.findIndex((row) => row > z) - 1, 0, rows.length - 2);
    const q = clamp((z - rows[i]) / (rows[i + 1] - rows[i]), 0, 1);
    const [low, high, wide] = [lean[i], lean[i + 1], headAt(z, f.jaw)[1]];
    const t = Math.min(0.799, s / wide);
    const k = ACROSS.findIndex((to) => to > t) - 1;
    const p = (t - ACROSS[k]) / (ACROSS[k + 1] - ACROSS[k]);
    const of = (n: 0 | 1) => (low[k][n] * (1 - p) + low[k + 1][n] * p) * (1 - q) + (high[k][n] * (1 - p) + high[k + 1][n] * p) * q;
    return [of(0), of(1)];
  };
}
/** How the smooth head leans at a height, `s` centimetres from its middle. */
function smoothly(f: Features, z: number, s: number): [across: number, up: number] {
  const [, w, front, , e] = headAt(z, f.jaw);
  const [[, , f0, , e0], [, , f1, , e1]] = [headAt(z - 0.3), headAt(z + 0.3)];
  const t = Math.min(0.97, s / w);
  return [(-front * t ** (e - 1) * (1 - t ** e) ** (1 / e - 1)) / w, (f1 * (1 - t ** e1) ** (1 / e1) - f0 * (1 - t ** e0) ** (1 / e0)) / 0.6];
}

/** Clouds of light and dark, from -1 to 1. */
function clouds(seed: number): (x: number, y: number) => number {
  const r = randomFrom(seed);
  const at = Float32Array.from({ length: 4096 }, () => r() * 2 - 1);
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y);
    const u = x - i, v = y - j;
    const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
    const [low, high, left, right] = [(j & 63) << 6, ((j + 1) & 63) << 6, i & 63, (i + 1) & 63];
    return (at[low | left] * (1 - a) + at[low | right] * a) * (1 - b) + (at[high | left] * (1 - a) + at[high | right] * a) * b;
  };
}

/** Means over a square around every dot. */
function blurred(from: Float32Array, wide: number, tall: number, r: number): Float32Array {
  let now = from;
  for (const [n, m, step, next] of [[wide, tall, 1, wide], [tall, wide, wide, 1]]) {
    const to = new Float32Array(now.length);
    for (let j = 0; j < m; j++) {
      const at = (i: number) => now[j * next + clamp(i, 0, n - 1) * step];
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < n; i++) {
        to[j * next + i * step] = sum / (2 * r + 1);
        sum += at(i + r + 1) - at(i - r);
      }
    }
    now = to;
  }
  return now;
}

/** Colours as light, 1 is all of it. */
type Glow = [number, number, number];
const toward = (k: Glow, to: readonly number[], much: number) => {
  for (let i = 0; i < 3; i++) k[i] += (to[i] - k[i]) * much;
};
const times = (k: Glow, by: readonly number[], much = 1) => {
  if (much > 0.003 || much < 0) for (let i = 0; i < 3; i++) k[i] *= 1 + (by[i] - 1) * much;
};
/** What becomes of the light of the skin at some places. */
const TONES = {
  forehead: [1.03, 1, 0.93],
  blood: [1.02, 0.74, 0.7],
  lid: [0.88, 0.72, 0.7],
  mouth: [0.9, 0.86, 0.82],
  neck: [0.8, 0.72, 0.68],
  beard: [0.62, 0.64, 0.68],
  side: [0.9, 0.86, 0.84],
  mole: [0.42, 0.33, 0.3],
  nostril: [0.09, 0.045, 0.04],
  gap: [0.24, 0.1, 0.09],
  fold: [0.6, 0.46, 0.44],
  rim: [1.02, 0.7, 0.66],
  lashes: [0.055, 0.04, 0.036],
  fewLashes: [0.42, 0.3, 0.28],
} as const;

/** Light as a number for the screen, by its square root. */
const SCREEN = Uint8ClampedArray.from({ length: 1025 }, (_, i) => 255 * (i / 1024) ** (2 / 2.2));

/** What light an eye throws back at a spot of it. */
function eyeball(u: number, w: number, inwards: number, high: number, cloud: number): Glow {
  const k: Glow = [0.56, 0.5, 0.47];
  times(k, [1, 0.8, 0.76], 0.6 * ease(0.75, 1.4, Math.abs(u)) + 0.15 * cloud);
  // The corner next to the nose
  toward(k, [0.42, 0.17, 0.14], ease(-1.12, -1.3, u));
  const r = hypot(u - inwards, w - 0.05);
  const iris = ease(0.63, 0.57, r);
  const brown: Glow = [0.04, 0.018, 0.01];
  times(brown, [2.2, 2, 1.6], ease(0.5, 0.25, r) * (0.55 - 0.7 * w));
  times(brown, [0.4, 0.4, 0.4], ease(0.4, 0.58, r));
  toward(brown, [0.004, 0.003, 0.003], ease(0.25, 0.19, r));
  toward(k, brown, iris);
  // The upper lid throws a shadow.
  times(k, [0.3, 0.28, 0.28], ease(0.36, 0.02, high - w));
  toward(k, [0.75, 0.78, 0.82], 0.85 * ease(0.1, 0.05, hypot(u - inwards + 0.17, w - 0.25)));
  return k;
}

/** Pictures of a face, dot by dot: its colours, which of them take that of the person, how the skin leans and shines, and where the eyes are. */
export interface Skin {
  wide: number;
  tall: number;
  colors: Uint8ClampedArray<ArrayBuffer>;
  marks: Uint8ClampedArray<ArrayBuffer>;
  leans: Uint8ClampedArray<ArrayBuffer>;
  eyes: Uint8ClampedArray<ArrayBuffer>;
}

/** The skin itself: redder where there is more blood, darker where there is a beard. `big` and `small` are clouds of chance. */
function tint(k: Glow, f: Features, s: number, v: number, big: number, small: number): void {
  k[0] = k[1] = k[2] = 1 + 0.05 * big + 0.055 * small;
  times(k, TONES.forehead, 0.7 * ease(12.5, 14.5, v));
  if (v < 13) {
    times(k, TONES.blood, (f.child ? 0.62 : 0.42) * hill((s - 4.4) / 2.2, (v - 7.2) / 1.7) + 0.46 * hill(s / 1.5, (v - 6.6) / 0.9) + 0.2 * hill(s / 1.6, v - 1) + 0.1 * big);
    if (v > 7) times(k, TONES.lid, 0.6 * hill((s - 3.2) / 1.6, (v - 11.1) / 0.7) + 0.35 * hill((s - 2.8) / 1.5, (v - 9.4) / 0.55));
    else {
      times(k, TONES.mouth, 0.5 * hill(s / 2.9, (v - 4) / 1.6));
      times(k, TONES.neck, ease(0.4, -1.4, v));
      times(k, TONES.nostril, ease(1.15, 0.7, hypot((s - 0.76) / 0.36, (v - 5.62 - 0.1 * (s - 0.7)) / 0.17)));
    }
    if (f.beard) times(k, TONES.beard, f.beard * (0.75 + 0.5 * small) * Math.max(hill(s / 2.6, (v - 5) / 0.65), ease(3.4, 2.2, v) * ease(-1.6, 0, v), 0.6 * ease(4, 5.6, s) * ease(7.5, 5, v)));
  }
  times(k, TONES.side, ease(6, 8, s));
}

/** Lips, and the line between them. Tells how much of the spot is lip. */
function lipsOn(k: Glow, f: Features, s: number, v: number, pink: readonly number[], cloud: number): number {
  const half = lipsHalf(f);
  if (s > half || v > 5.5 || v < 2) return 0;
  const m = mouth(f, s);
  const q = 1 - (s / half) ** 2;
  const upper = m + 0.68 * f.lips * q ** 0.8 * (1 - 0.2 * bell(s / 0.35));
  const lower = m - 0.92 * f.lips * q ** 0.75;
  const lip = ease(-0.09, 0.07, upper - v) * ease(-0.12, 0.08, v - lower) * ease(0, 0.12, q);
  times(k, pink, lip * 0.9);
  const shade = 1 + ((1 + 0.1 * cloud) * (v > m ? 0.86 : 1.06) - 1) * lip;
  for (let i = 0; i < 3; i++) k[i] *= shade;
  times(k, TONES.gap, 0.92 * ease(-0.02, 0.06, q) * bell((v - m) / (0.055 + 0.05 * ease(half - 0.5, half, s))));
  return lip;
}

/** An eye, its lids, and the line of the lashes. Tells whether the spot is the eye itself. */
function eyeOn(k: Glow, f: Features, u: number, w: number, inwards: number, cloud: number): boolean {
  const [low, high] = lids(f, u);
  const near = ease(1.62, 1.36, Math.abs(u));
  times(k, TONES.fold, 0.55 * f.fold * ease(1.8, 1.2, Math.abs(u)) * bell((w - high - 0.33) / 0.07));
  times(k, TONES.rim, 0.6 * near * bell((w - low + 0.07) / 0.07));
  const thick = 0.1 + 0.05 * f.lashes + 0.035 * ease(-1, 1.3, u);
  const line = near * ease(thick + 0.05, thick - 0.02, Math.abs(w - high - thick * 0.45));
  const open = Math.abs(u) < EYE.half && w > low && w < high;
  if (open) {
    const seen = eyeball(u, w, inwards, high, cloud);
    for (let i = 0; i < 3; i++) k[i] = seen[i];
  }
  times(k, TONES.lashes, line * (0.82 + 0.18 * f.lashes));
  times(k, TONES.fewLashes, 0.6 * near * bell((w - low + 0.02) / 0.045) * ease(-1.1, 0.4, u));
  return open && line < 0.5;
}

/** `fine` is how many dots there are for each centimetre. */
export function drawSkin(f: Features, seed: number, fine: number): Skin {
  const [wide, tall] = [Math.round(2 * SIDE * fine), Math.round((TOP - LOW) * fine)];
  const n = wide * tall;
  const [colors, marks, leans, eyes] = Array.from({ length: 4 }, () => new Uint8ClampedArray(n * 4));
  const [cloud, spots] = [clouds(seed), clouds(seed + 1)];
  const [across, height] = [(i: number) => (i + 0.5) / fine - SIDE, (j: number) => TOP - (j + 0.5) / fine];
  // Both halves have the same shape.
  const shape = new Float32Array(n);
  for (let j = 0; j < tall; j++) for (let i = 0; i < wide / 2; i++) shape[j * wide + i] = shape[(j + 1) * wide - 1 - i] = faceAt(f, across(i), CHIN + height(j));
  const [near, far] = [blurred(shape, wide, tall, Math.round(0.22 * fine)), blurred(shape, wide, tall, Math.round(0.8 * fine))];
  const plain = plainly(f);
  const r = randomFrom(seed + 2);
  const moles = Array.from({ length: f.child ? 0 : 2 }, () => [r() * 11 - 5.5, r() * 15 + 0.5, 0.03 + 0.05 * r()] as const);
  const pink = [0.86, 0.5, 0.48].map((c, i) => c + ([0.8, 0.24, 0.25][i] - c) * f.rouge);

  // How the skin leans, besides what the shape made of corners does, at some spots of a row.
  const STEP = 0.15;
  const base = new Float32Array(2 * Math.ceil(SIDE / STEP + 2));
  const steep = 127.5 / STEEP;
  const k: Glow = [1, 1, 1];
  for (let j = 0; j < tall; j++) {
    const v = height(j);
    for (let i = 0; i < base.length; i += 2) {
      const [made, round] = [plain(CHIN + v, (i / 2) * STEP), smoothly(f, CHIN + v, (i / 2) * STEP)];
      base[i] = round[0] - made[0];
      base[i + 1] = round[1] - made[1];
    }
    const above = Math.max(0, j - 1) * wide;
    const below = Math.min(tall - 1, j + 1) * wide;
    const flat = ease(-1, 0.3, v);
    for (let i = 0; i < wide; i++) {
      const at = j * wide + i;
      const y = across(i);
      const s = Math.abs(y);
      const big = cloud(y * 1.1 + 9, v * 1.1);
      const small = spots(y * 7, v * 7) * 0.6 + spots(y * 15 + 3, v * 15) * 0.4;
      let gloss = 0.2 + 0.1 * hill(s / 1.6, (v - 7.2) / 1.6) + 0.08 * hill(s / 3, (v - 15) / 1.6) + 0.04 * small;
      let own = true;

      tint(k, f, s, v, big, small);
      for (const [my, mv, mr] of moles) if (Math.abs(v - mv) < 0.2) times(k, TONES.mole, ease(mr + 0.05, mr, hypot(y - my, v - mv)));
      // Hollows get less light, and what they get has been on skin before.
      const deep = clamp(1.6 * (near[at] - shape[at]) + 0.55 * (far[at] - shape[at]), -0.12, 0.62);
      k[0] *= 1 - 0.8 * deep;
      k[1] *= 1 - 1.05 * deep;
      k[2] *= 1 - 1.15 * deep;
      gloss += (0.14 + 0.25 * f.rouge) * lipsOn(k, f, s, v, pink, big);
      const u = s - EYE.s;
      const w = v - EYE.v - f.slant * u;
      if (Math.abs(u) < 2 && Math.abs(w) < 1.5 && eyeOn(k, f, u, w, y > 0 ? -0.03 : 0.03, big)) {
        own = false;
        gloss = 0.55;
        eyes[at * 4] = 255;
      }
      if (f.mask && v < 10) {
        const strap = s > 6.4 ? Math.min(away(s, v, 6.5, 7.9, 9, 9.4), away(s, v, 6.4, 1.4, 9, 6.6)) : 1;
        if (strap < 0.17 || masked(y, v)[1] > 0.5) {
          const shade = strap < 0.17 ? 0.7 + 1.6 * (0.17 - strap) : (0.94 + 0.05 * small) * (1 - 0.5 * deep);
          for (let c = 0; c < 3; c++) k[c] = f.mask[c] * shade;
          own = false;
          gloss = 0.05;
        }
      }

      const c = at * 4;
      for (let i = 0; i < 3; i++) colors[c + i] = SCREEN[(Math.sqrt(Math.min(1, own ? k[i] / 2 : k[i])) * 1024) | 0];
      colors[c + 3] = marks[c + 3] = leans[c + 3] = eyes[c + 3] = 255;
      marks[c] = own ? 255 : 0;
      const spot = s / STEP;
      const n = (spot | 0) * 2;
      const p = spot - (spot | 0);
      const much = flat * ease(6.4, 5.2, s);
      const side = base[n] * (1 - p) + base[n + 2] * p;
      const up = base[n + 1] * (1 - p) + base[n + 3] * p;
      const [left, right] = [Math.max(0, i - 1), Math.min(wide - 1, i + 1)];
      leans[c] = 127.5 + steep * ((((shape[j * wide + right] - shape[j * wide + left]) * fine) / 2 + (y > 0 ? side : -side)) * much + small * 0.03);
      leans[c + 1] = 127.5 + steep * ((((shape[above + i] - shape[below + i]) * fine) / 2 + up) * much - small * 0.03);
      leans[c + 2] = 255 * gloss;
    }
  }
  return { wide, tall, colors, marks, leans, eyes };
}

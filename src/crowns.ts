import { hypot } from "./shapes";

/**
 * Finds trees on aerial photos: a dark and uneven green, where a lawn is lighter and smooth.
 * Some photos were taken in winter. Then many trees are only a tangle of grey twigs.
 */

/** A tree from above, in pixels of the photo. */
export interface Crown {
  x: number;
  y: number;
  radius: number;
  /** Between 0 for fresh and 1 for very dark green, as pines and camphor trees have it. */
  dark: number;
  /** A cherry tree that bloomed when the photo was taken. */
  pink: boolean;
  /** A tree without leaves. */
  bare: boolean;
}

/** Averages over a square of `reach` pixels to all sides, with the edge repeated. */
function soften(from: Float32Array, n: number, reach: number): Float32Array {
  const across = averaged(from, n, reach, 1, n);
  return averaged(across, n, reach, n, 1);
}
/** The same along each line of pixels, which are `step` apart, as the lines are `line`. */
function averaged(from: Float32Array, n: number, reach: number, step: number, line: number): Float32Array {
  const out = new Float32Array(n * n);
  const last = (n - 1) * step;
  for (let j = 0; j < n; j++) {
    const first = j * line;
    let sum = 0;
    for (let i = -reach; i <= reach; i++) sum += from[first + Math.min(last, Math.max(0, i * step))];
    for (let i = 0; i < n; i++) {
      out[first + i * step] = sum / (2 * reach + 1);
      sum += from[first + Math.min(last, (i + reach + 1) * step)] - from[first + Math.max(0, (i - reach) * step)];
    }
  }
  return out;
}
const rise = (low: number, high: number, x: number) => Math.min(1, Math.max(0, (x - low) / (high - low)));

/** How bright the air between the camera and the darkest spots of a photo is, for red, green and blue. */
export function hazeOf(data: Uint8ClampedArray): [number, number, number] {
  return [0, 1, 2].map((k) => {
    const count = new Uint32Array(256);
    for (let i = k; i < data.length; i += 4) count[data[i]]++;
    let left = data.length / 4 / 60;
    let level = 0;
    while (level < 70 && (left -= count[level]) > 0) level++;
    return level * 0.85;
  }) as [number, number, number];
}

interface Canopy {
  /** How much each pixel looks like the top of a tree, like cherry blossom, and like twigs, from 0 to 1. */
  leafy: Float32Array;
  pink: Float32Array;
  bare: Float32Array;
  light: Float32Array;
}
/** `data` is a square photo of n by n pixels. */
export function canopy(data: Uint8ClampedArray, n: number): Canopy {
  const [light, green, rose] = [new Float32Array(n * n), new Float32Array(n * n), new Float32Array(n * n)];
  const haze = hazeOf(data);
  for (let i = 0; i < n * n; i++) {
    const [r, g, b] = [data[i * 4] - haze[0], data[i * 4 + 1] - haze[1], data[i * 4 + 2] - haze[2]];
    light[i] = 0.3 * r + 0.59 * g + 0.11 * b;
    green[i] = (2 * g - r - b) / (Math.max(0, r + g + b) + 24);
    rose[i] = Math.min(r - g, b - g + 6);
  }
  const mean = soften(light, n, 2);
  const uneven = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) uneven[i] = (light[i] - mean[i]) ** 2;
  const [rough, tint, dim, blush] = [soften(uneven, n, 3), soften(green, n, 2), soften(light, n, 3), soften(rose, n, 3)];
  const [leafy, pink, bare] = [new Float32Array(n * n), new Float32Array(n * n), new Float32Array(n * n)];
  for (let i = 0; i < n * n; i++) {
    const crowns = 0.35 + 0.65 * rise(3.5, 8.5, Math.sqrt(rough[i]));
    bare[i] = rise(5, 7.5, Math.sqrt(rough[i])) * rise(20, 14, Math.sqrt(rough[i])) * rise(0.07, 0.04, tint[i]) * rise(34, 48, dim[i]) * rise(112, 96, dim[i]);
    leafy[i] = rise(0.03, 0.09, tint[i]) * rise(112, 86, dim[i]) * crowns;
    pink[i] = rise(5, 10, blush[i]) * rise(45, 65, dim[i]) * rise(6, 10, Math.sqrt(rough[i]));
  }
  return { leafy, pink, bare, light };
}

/**
 * The trees on a photo of n by n pixels, `metre` pixels to the metre. Twigs look much like the
 * roofs and streets of a city, so bare trees are only looked for when asked to, in parks.
 */
export function crownsOn(data: Uint8ClampedArray, n: number, metre: number, park = false): Crown[] {
  const { leafy, pink, bare, light } = canopy(data, n);
  const wide = Math.max(1, Math.round(1.2 * metre));
  const [cover, blossom] = [soften(leafy, n, wide), soften(pink, n, wide)];
  const twigs = park ? soften(bare, n, wide * 2) : new Float32Array(n * n);
  // The sun shines on the middle of a crown, and the gaps between two of them are dark.
  const top = soften(light, n, wide);
  const found: { x: number; y: number; worth: number }[] = [];
  const step = 2;
  for (let y = 1; y < n; y += step)
    for (let x = 1; x < n; x += step) {
      const i = y * n + x;
      const most = Math.max(cover[i], blossom[i]);
      const any = ((x * 7919 + y * 104_729) % 97) * 0.02;
      if (most > 0.42) found.push({ x, y, worth: most * 60 + top[i] + any });
      // These come after all the others, and lie anywhere in their tangle.
      else if (twigs[i] > 0.7) found.push({ x, y, worth: -100 + any * 10 });
    }
  found.sort((a, b) => b.worth - a.worth);
  const [near, cell] = [new Map<number, Crown[]>(), 10 * metre];
  const keyOf = (x: number, y: number) => Math.floor(x / cell) * 1000 + Math.floor(y / cell);
  const crowns: Crown[] = [];
  for (const { x, y } of found) {
    const i = y * n + x;
    const kind = Math.max(cover[i], blossom[i]) <= 0.42 ? bare : blossom[i] > cover[i] ? pink : leafy;
    // How far the green reaches to the sides.
    let reach = (kind === bare ? 3.4 : 1.2) * metre;
    for (; reach < 5.2 * metre; reach += 0.4 * metre) {
      let open = 0;
      for (let k = 0; k < 8; k++) {
        const [u, v] = [Math.round(x + Math.cos((k * Math.PI) / 4) * reach), Math.round(y + Math.sin((k * Math.PI) / 4) * reach)];
        if (u >= 0 && v >= 0 && u < n && v < n && kind[v * n + u] < 0.3) open++;
      }
      if (open > 2) break;
    }
    const radius = Math.min(reach, (3.1 + ((x * 31 + y * 17) % 23) * 0.09) * metre);
    let free = true;
    for (let a = -1; a <= 1 && free; a++)
      for (let b = -1; b <= 1 && free; b++)
        for (const other of near.get(keyOf(x + a * cell, y + b * cell)) ?? [])
          if (hypot(other.x - x, other.y - y) < (other.radius + radius) * (kind === bare ? 1.02 : 0.84)) {
            free = false;
            break;
          }
    if (!free) continue;
    const crown = { x, y, radius, dark: rise(75, 35, top[i]), pink: kind === pink, bare: kind === bare };
    crowns.push(crown);
    const key = keyOf(x, y);
    const list = near.get(key);
    if (list) list.push(crown);
    else near.set(key, [crown]);
  }
  return crowns;
}

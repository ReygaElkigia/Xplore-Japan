import { hypot } from "./shapes";

/**
 * A file of the city holds hundreds of houses in one long list of triangles, and the graphics chip goes through
 * all of it for the two or three that one sees. Here the triangles of each house are put next to each other,
 * so that whoever draws them can leave out the others. See houses-in-view.ts.
 */

/** The parts of a list that belong together. */
export interface Order {
  /** Four numbers each: the place of the first corner, how many corners follow, whose they are, and 1 if they lie on the ground under the house. */
  stretches: Uint32Array<ArrayBuffer>;
  /** The middle of each, and half its size, in metres east, north and up. */
  sizes: Float32Array<ArrayBuffer>;
}

/** Numbers of the box around a house: the smallest x, y and z, and the largest. */
const SIX = 6;
/** Lower houses than so many metres have no floor, and floors are not further than that from the lowest point. */
const LOWEST = 1.5;
const FLAT = 0.3;

/** Turns three numbers into one that looks random. */
export const mixed = (a: number, b: number, c: number): number => {
  let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
};

/** Puts the bits of a small number so far apart that two others fit in between. */
const spread = (n: number): number => {
  let far = 0;
  for (let i = 0; i < 8; i++) far |= ((n >> i) & 1) << (i * 3);
  return far;
};

/**
 * Sorts a list of triangles: first all houses, neighbours after each other, then the floors that nobody sees from
 * above, and at the end what is there twice, as in all houses of one part of Tokyo. Also gives how many triangles there are
 * without floors, and how many with them. Those that are `open` are roofs on posts, and have none.
 */
export function sortHouses(points: Float32Array, [x, y, z]: Float32Array[], corners: Uint32Array, whose: Uint32Array, houses: number, open?: ReadonlySet<number>): Order & { walls: number; once: number } {
  const many = Math.floor(corners.length / 3);
  const box = new Float32Array(houses * SIX);
  for (let i = 0; i < box.length; i++) box[i] = i % SIX < 3 ? Infinity : -Infinity;
  for (let i = 0; i < many * 3; i++) {
    const c = corners[i];
    const at = whose[c] * SIX;
    box[at] = Math.min(box[at], x[c]);
    box[at + 1] = Math.min(box[at + 1], y[c]);
    box[at + 2] = Math.min(box[at + 2], z[c]);
    box[at + 3] = Math.max(box[at + 3], x[c]);
    box[at + 4] = Math.max(box[at + 4], y[c]);
    box[at + 5] = Math.max(box[at + 5], z[c]);
  }

  // ---- What each triangle is
  const [WALL, FLOOR, TWICE] = [0, 1, 2];
  const what = new Uint8Array(many);
  const counts = new Uint32Array(houses * 3);
  const twice = findTwice(points, corners, whose);
  for (let t = 0; t < many; t++) {
    const [a, b, c] = [corners[t * 3], corners[t * 3 + 1], corners[t * 3 + 2]];
    const owner = whose[a];
    const low = box[owner * SIX + 2];
    if (twice[t]) what[t] = TWICE;
    else if (Math.max(z[a], z[b], z[c]) < low + FLAT && box[owner * SIX + 5] > low + LOWEST && !open?.has(owner)) {
      const [ux, uy, uz, vx, vy, vz] = [x[b] - x[a], y[b] - y[a], z[b] - z[a], x[c] - x[a], y[c] - y[a], z[c] - z[a]];
      const up = Math.abs(ux * vy - uy * vx);
      if (up > 0.95 * hypot(uy * vz - uz * vy, uz * vx - ux * vz, up)) what[t] = FLOOR;
    }
    counts[what[t] * houses + owner]++;
  }

  // ---- The order of the houses. The bits of their places take turns, so that most neighbours are neighbours in it, too.
  const least = [0, 1, 2].map((k) => box.reduce((low, value, i) => (i % SIX === k && value < low ? value : low), Infinity));
  const most = [3, 4, 5].map((k) => box.reduce((high, value, i) => (i % SIX === k && value > high ? value : high), -Infinity));
  const place = (owner: number) => [0, 1, 2].reduce((all, k) => all | (spread((((box[owner * SIX + k] + box[owner * SIX + k + 3]) / 2 - least[k]) / (most[k] - least[k] || 1)) * 255) << k), 0);
  const order = Array.from({ length: houses }, (_, owner) => [owner, box[owner * SIX] < Infinity ? place(owner) : 0])
    .sort((a, b) => a[1] - b[1])
    .map(([owner]) => owner);

  // ---- The list itself
  const stretches: number[] = [];
  const sizes: number[] = [];
  const next = new Uint32Array(houses * 3);
  const ends = [0, 0, 0];
  let at = 0;
  for (const kind of [WALL, FLOOR, TWICE]) {
    for (const owner of order) {
      const count = counts[kind * houses + owner];
      next[kind * houses + owner] = at;
      if (count && kind !== TWICE) {
        stretches.push(at * 3, count * 3, owner, kind);
        const [west, south, low, east, north, top] = box.subarray(owner * SIX, owner * SIX + SIX);
        const high = kind === FLOOR ? low + FLAT : top;
        sizes.push((west + east) / 2, (south + north) / 2, (low + high) / 2, (east - west) / 2, (north - south) / 2, (high - low) / 2);
      }
      at += count;
    }
    ends[kind] = at;
  }
  const old = corners.slice();
  for (let t = 0; t < many; t++) {
    const to = next[what[t] * houses + whose[old[t * 3]]]++;
    for (let k = 0; k < 3; k++) corners[to * 3 + k] = old[t * 3 + k];
  }
  return { stretches: Uint32Array.from(stretches), sizes: Float32Array.from(sizes), walls: ends[WALL], once: ends[FLOOR] };
}

/** Finds the triangles that a house already has. */
function findTwice(points: Float32Array, corners: Uint32Array, whose: Uint32Array): Uint8Array {
  const many = Math.floor(corners.length / 3);
  const bits = new Uint32Array(points.buffer, points.byteOffset, points.length);
  const names = new Uint32Array(points.length / 3);
  for (let i = 0; i < names.length; i++) names[i] = mixed(bits[i * 3], bits[i * 3 + 1], bits[i * 3 + 2]);
  const same = (p: number, q: number) => p === q || (bits[p * 3] === bits[q * 3] && bits[p * 3 + 1] === bits[q * 3 + 1] && bits[p * 3 + 2] === bits[q * 3 + 2]);
  let size = 16;
  while (size < many * 2) size *= 2;
  const table = new Int32Array(size).fill(-1);
  const twice = new Uint8Array(many);
  for (let t = 0; t < many; t++) {
    const [a, b, c] = [corners[t * 3], corners[t * 3 + 1], corners[t * 3 + 2]];
    const owner = whose[a];
    // Their sum does not depend on the corner that the file begins with.
    const sum = (names[a] + names[b] + names[c]) >>> 0;
    for (let at = mixed(sum, owner, 3) & (size - 1); ; at = (at + 1) & (size - 1)) {
      const s = table[at];
      if (s < 0) {
        table[at] = t;
        break;
      }
      const other = [corners[s * 3], corners[s * 3 + 1], corners[s * 3 + 2]];
      if (whose[other[0]] === owner && [0, 1, 2].some((k) => same(a, other[k]) && same(b, other[(k + 1) % 3]) && same(c, other[(k + 2) % 3]))) {
        twice[t] = 1;
        break;
      }
    }
  }
  return twice;
}

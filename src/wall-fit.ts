import { type Front, inSteps, type Kind, STEP, type Wall } from "./bays";
import { mixed, type Order, sortHouses } from "./house-order";
import type { P3 } from "./mesh";
import { type Crossing, withinHouses } from "./shapes";

/**
 * Finds out how long and high each wall of the city is, and how much of it one can see between the houses
 * next to it. The shader in facade.ts paints shops, signs and windows that fit in there. Without that, they
 * would be cut off at corners, at roofs, and where another house stands in front.
 */

/** Marks in the highest bit of a number. */
const MARK = 32_768;
/** Added to the steps along a wall that runs from east to west. A pixel at its end may lie a little beyond it, so there is room between these numbers and the others. */
export const EAST = 33_000;
/** Longer walls than so many steps end there. */
const LONGEST = 30_000;
/** How far a wall may bend and still go on, as the cosine of the angle. */
const BEND = 0.88;
/** Metres over the lowest point of a house at which one looks for its outline, and from which on a wall does not stand at the street. */
const LEVEL = 1.2;
const RAISED = 2.5;
/** A shop needs so many metres of wall. */
export const NARROWEST = 2.3;
/** Metres in front of a wall at which nothing else may stand: for windows, and for a shop. */
const CLOSE = [0.12, 0.6];
const FREE = [1.2, 2.1];
/** Metres to a side of the squares in which houses are looked up. */
const CELL = 16;
/** Metres over the lowest point around them, which is about where the ground is, up to which walls count for what stands on the street, and everything for who walks there. Of what is higher, only roofs of so many square metres count: who is below one is in a house. */
const LOW = 6;
const REACH = 16;
const ROOF = 1;
/** Metres to a side of the squares in which that lowest point is looked up. */
const SQUARE = 8;

/** The ways east, north and up where the player is, in the axes of the files. */
export interface Axes {
  east: P3;
  north: P3;
  up: P3;
}

/** A wall of a file. */
export interface Run extends Wall {
  owner: number;
  low: number;
  /** Its corners, by their place among the `members` of the part. */
  first: number;
  count: number;
  /** Whether other houses cover what is before and after the stretch that one can see. */
  before: boolean;
  after: boolean;
}

/** What is known about a piece of a city file, in metres east, north and up of its origin. */
export interface Part extends Order {
  runs: Run[];
  /** The points at the corners of all triangles, one wall after the other. */
  members: Uint32Array;
  /** For the shader: where along its wall each point is, how long that is, and from where to where one sees it. */
  along: Uint16Array<ArrayBuffer>;
  /** Also for the shader: how far it is up to the top of the building and to that of the wall, and to the middle of the front. */
  around: Int16Array<ArrayBuffer>;
  /** Everything near the ground, and the roofs above, nine numbers for each triangle. The walls right at the ground come first. */
  low: Float32Array<ArrayBuffer>;
  uprights: number;
  /** The house that each of them belongs to. */
  whose: Uint32Array<ArrayBuffer>;
  /** The smallest and largest x, y and z, in the axes of the file. */
  box: number[];
}

/** Reads the walls out of the triangles of a file, and sorts those by the houses that they belong to. */
export function measure(points: Float32Array, corners: Uint16Array | Uint32Array, owners: ArrayLike<number> | undefined, normals: ArrayLike<number> | undefined, { east, north, up }: Axes): Part {
  const count = points.length / 3;
  const [x, y, z] = [new Float32Array(count), new Float32Array(count), new Float32Array(count)];
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    const [a, b, c] = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
    x[i] = a * east[0] + b * east[1] + c * east[2];
    y[i] = a * north[0] + b * north[1] + c * north[2];
    z[i] = a * up[0] + b * up[1] + c * up[2];
    if (a < box[0]) box[0] = a;
    if (b < box[1]) box[1] = b;
    if (c < box[2]) box[2] = c;
    if (a > box[3]) box[3] = a;
    if (b > box[4]) box[4] = b;
    if (c > box[5]) box[5] = c;
  }
  // Some files have one point more than they have owners.
  const last = (owners?.length ?? 0) - 1;
  const ownerOf = (corner: number) => (last < 0 ? 0 : owners![corner < last ? corner : last]);

  // ---- The houses: their lowest point, and whether their sides face outwards. In some files they do not.
  let houses = 1;
  for (let i = 0; i <= last; i++) if (owners![i] >= houses) houses = owners![i] + 1;
  const { walls: many, once, stretches, sizes } = sortHouses(points, [x, y, z], corners, ownerOf, houses);
  const deepest = new Int32Array(houses).fill(-1);
  for (let i = 0; i < once * 3; i++) {
    const [corner, owner] = [corners[i], ownerOf(corners[i])];
    if (deepest[owner] < 0 || z[corner] < z[deepest[owner]]) deepest[owner] = corner;
  }
  const volume = new Float64Array(houses);

  // ---- The triangles that stand upright, and the way that each of them faces
  const wall = new Uint8Array(once);
  const [nx, ny] = [new Float32Array(many), new Float32Array(many)];
  const UPRIGHT = 1;
  const THIN = 2;
  for (let t = 0; t < many; t++) {
    const [a, b, c] = [corners[t * 3], corners[t * 3 + 1], corners[t * 3 + 2]];
    const [ux, uy, uz, vx, vy, vz] = [x[b] - x[a], y[b] - y[a], z[b] - z[a], x[c] - x[a], y[c] - y[a], z[c] - z[a]];
    const [px, py, pz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const owner = ownerOf(a);
    const base = deepest[owner];
    volume[owner] += (x[a] - x[base]) * px + (y[a] - y[base]) * py + (z[a] - z[base]) * pz;
    const twice = Math.hypot(px, py, pz);
    const longest = Math.sqrt(Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, (ux - vx) ** 2 + (uy - vy) ** 2 + (uz - vz) ** 2));
    if (!longest) continue;
    const thin = twice < longest * 0.06;
    let [ox, oy, oz] = [px / twice, py / twice, pz / twice];
    if (normals) {
      const [i, j, k] = [normals[a * 3], normals[a * 3 + 1], normals[a * 3 + 2]];
      const [e, n, u] = [i * east[0] + j * east[1] + k * east[2], i * north[0] + j * north[1] + k * north[2], i * up[0] + j * up[1] + k * up[2]];
      const agree = e * ox + n * oy + u * oz;
      // The way that the file gives for a whole wall is steadier than that of one small triangle.
      if (Math.abs(Math.hypot(e, n, u) - 1) < 0.1 && (thin || !(Math.abs(agree) < 0.95))) [ox, oy, oz] = agree < 0 ? [-e, -n, -u] : [e, n, u];
    }
    const flat = Math.hypot(ox, oy);
    if (!(Math.abs(oz) <= 0.5) || !flat) continue;
    wall[t] = thin ? UPRIGHT | THIN : UPRIGHT;
    nx[t] = ox / flat;
    ny[t] = oy / flat;
  }

  // ---- Which of them share an edge. Most files give each triangle points of its own.
  let size = 16;
  while (size < many * 6) size *= 2;
  const bits = new Uint32Array(points.buffer, points.byteOffset, points.length);
  const table = new Int32Array(size).fill(-1);
  /** The first point at the same spot of the same house. */
  const same = new Int32Array(count).fill(-1);
  for (let i = 0; i < many * 3; i++) {
    const p = corners[i];
    if (!wall[(i / 3) | 0] || same[p] >= 0) continue;
    const [a, b, c, owner] = [bits[p * 3], bits[p * 3 + 1], bits[p * 3 + 2], ownerOf(p)];
    let at = mixed(a, b, c + owner) & (size - 1);
    for (;;) {
      const q = table[at];
      if (q < 0) {
        table[at] = same[p] = p;
        break;
      }
      if (bits[q * 3] === a && bits[q * 3 + 1] === b && bits[q * 3 + 2] === c && ownerOf(q) === owner) {
        same[p] = q;
        break;
      }
      at = (at + 1) & (size - 1);
    }
  }
  table.fill(-1);
  /** The edge on the other side of each edge. */
  const across = new Int32Array(many * 3).fill(-1);
  const endOf = (edge: number) => same[corners[edge % 3 === 2 ? edge - 2 : edge + 1]];
  for (let i = 0; i < many * 3; i++) {
    if (!wall[(i / 3) | 0]) continue;
    const [p, q] = [same[corners[i]], endOf(i)];
    if (p === q) continue;
    let at = mixed(Math.min(p, q), Math.max(p, q), 7) & (size - 1);
    for (;;) {
      const j = table[at];
      if (j < 0) {
        table[at] = i;
        break;
      }
      const [r, s] = [same[corners[j]], endOf(j)];
      if ((r === p && s === q) || (r === q && s === p)) {
        if (across[j] < 0) [across[i], across[j]] = [j, i];
        else table[at] = i;
        break;
      }
      at = (at + 1) & (size - 1);
    }
  }

  // ---- Walls: from triangle to triangle, as long as they face about the same way
  const order = new Uint32Array(many);
  const seen = new Uint8Array(many);
  /** Metres along the wall, for each corner of each triangle. */
  const s = new Float32Array(many * 3);
  const runs: Run[] = [];
  let filled = 0;
  for (let start = 0; start < many; start++) {
    if (seen[start] || wall[start] !== UPRIGHT) continue;
    const first = filled;
    order[filled++] = start;
    seen[start] = 1;
    const origin = corners[start * 3];
    for (let k = 0; k < 3; k++) {
      const c = corners[start * 3 + k];
      s[start * 3 + k] = (x[c] - x[origin]) * -ny[start] + (y[c] - y[origin]) * nx[start];
    }
    let [least, most, low, high] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = first; i < filled; i++) {
      const t = order[i];
      for (let e = t * 3; e < t * 3 + 3; e++) {
        const c = corners[e];
        if (s[e] < least) least = s[e];
        if (s[e] > most) most = s[e];
        if (z[c] < low) low = z[c];
        if (z[c] > high) high = z[c];
        const o = across[e];
        if (o < 0) continue;
        const other = (o / 3) | 0;
        if (seen[other]) continue;
        // One that is as thin as a hair says nothing about the way it faces.
        if (wall[other] & THIN) [nx[other], ny[other]] = [nx[t], ny[t]];
        else if (nx[other] * nx[t] + ny[other] * ny[t] < BEND) continue;
        seen[other] = 1;
        order[filled++] = other;
        const next = e % 3 === 2 ? e - 2 : e + 1;
        const beyond = o % 3 === 2 ? o - 2 : o + 1;
        const third = other * 3 + ((o + 2) % 3);
        const turned = same[corners[o]] !== same[c];
        s[o] = turned ? s[next] : s[e];
        s[beyond] = turned ? s[e] : s[next];
        const [p, q] = [corners[third], corners[o]];
        s[third] = s[o] + (x[p] - x[q]) * -ny[other] + (y[p] - y[q]) * nx[other];
      }
    }
    const owner = ownerOf(origin);
    const long = most - least;
    const turned = volume[owner] < 0;
    for (let i = first; i < filled; i++) for (let e = order[i] * 3; e < order[i] * 3 + 3; e++) s[e] = turned ? most - s[e] : s[e] - least;
    const way = Math.abs(ny[start]) > Math.abs(nx[start]) ? 1 : 0;
    const run: Run = { owner, long, way, low, top: high, foot: [], first, count: filled - first, from: 0, to: long, shop: false, before: false, after: false };
    if (long > 0.8 && high - low > 2) run.top = eavesOf(run, order, corners, s, z);
    runs.push(run);
  }

  // ---- What the walls of a house have in common: how high most of it is, and where its front stands
  const tops = new Float32Array(houses);
  const largest = new Float32Array(houses);
  const front: (Run | undefined)[] = new Array(houses);
  for (const run of runs) {
    const { owner, long, low, top } = run;
    const area = long * (top - low);
    if (area > largest[owner]) [largest[owner], tops[owner]] = [area, top];
    const ground = z[deepest[owner]];
    if (low < ground + 1.5 && long > (front[owner]?.long ?? 0)) front[owner] = run;
    if (low >= ground + RAISED) continue;
    footOf(run, ground + LEVEL, order, corners, s, x, y, z);
    const { foot } = run;
    if (foot.length) run.way = Math.abs(foot.at(-4)! - foot[0]) > Math.abs(foot.at(-3)! - foot[1]) ? 1 : 0;
  }
  const along = new Uint16Array(count * 4);
  const around = new Int16Array(count * 4);
  for (const run of runs) {
    const { owner, long, way, top, first, foot } = run;
    const [ax, ay, bx, by] = front[owner]?.foot ?? foot;
    // A step out of the house, where the street should be.
    const wide = Math.hypot(bx - ax, by - ay) || 1;
    const [east_, north_] = ax === undefined ? [x[corners[order[first] * 3]], y[corners[order[first] * 3]]] : [(ax + bx) / 2 + (by - ay) / wide, (ay + by) / 2 - (bx - ax) / wide];
    for (let i = first; i < first + run.count; i++)
      for (let e = order[i] * 3; e < order[i] * 3 + 3; e++) {
        const c = corners[e];
        along[c * 4] = Math.min(LONGEST, inSteps(s[e])) + way * EAST;
        along[c * 4 + 1] = along[c * 4 + 3] = inSteps(long);
        around[c * 4] = (tops[owner] - z[c]) / STEP;
        around[c * 4 + 1] = (top - z[c]) / STEP;
        around[c * 4 + 2] = (east_ - x[c]) / STEP;
        around[c * 4 + 3] = (north_ - y[c]) / STEP;
      }
  }
  const members = new Uint32Array(filled * 3);
  for (let i = 0; i < filled; i++) for (let k = 0; k < 3; k++) members[i * 3 + k] = corners[order[i] * 3 + k];
  for (const run of runs) [run.first, run.count] = [run.first * 3, run.count * 3];
  return { runs, members, along, around, ...nearGround(x, y, z, corners, wall, ownerOf), box, stretches, sizes };
}

/** The height up to which a wall goes over nearly all of its length. Of one with steps, that of the highest part. */
function eavesOf({ long, first, count, top }: Run, order: Uint32Array, corners: ArrayLike<number>, s: Float32Array, z: Float32Array): number {
  const parts = Math.min(32, Math.ceil(long / 0.6));
  const tops = new Float64Array(parts).fill(-Infinity);
  for (let i = first; i < first + count; i++) {
    const t = order[i] * 3;
    for (let k = 0; k < 3; k++) {
      const [a, b] = [t + k, t + ((k + 1) % 3)];
      const [from, to] = s[a] < s[b] ? [a, b] : [b, a];
      const [p, q, zp, zq] = [s[from], s[to], z[corners[from]], z[corners[to]]];
      for (let n = Math.max(0, Math.ceil((p / long) * parts - 0.5)); n < parts && (n + 0.5) * (long / parts) <= q; n++) {
        const height = q > p ? zp + ((zq - zp) * ((n + 0.5) * (long / parts) - p)) / (q - p) : Math.max(zp, zq);
        if (height > tops[n]) tops[n] = height;
      }
    }
  }
  const sorted = tops.filter((h) => h > -Infinity).sort();
  if (!sorted.length) return top;
  const eaves = sorted[Math.floor(sorted.length * 0.12)];
  let [below, above] = [0, 0];
  const low = sorted[0] - 2;
  for (const h of sorted) {
    below += Math.min(h, eaves) - low;
    above += Math.max(0, h - eaves);
  }
  return above < 0.28 * below ? eaves : top;
}

/** Finds where a wall stands: the line where it goes through some height. */
function footOf(run: Run, level: number, order: Uint32Array, corners: ArrayLike<number>, s: Float32Array, x: Float32Array, y: Float32Array, z: Float32Array): void {
  const pieces: number[][] = [];
  for (let i = run.first; i < run.first + run.count; i++) {
    const t = order[i] * 3;
    const ends: number[] = [];
    for (let k = 0; k < 3 && ends.length < 6; k++) {
      const [e, f] = [t + k, t + ((k + 1) % 3)];
      const [a, b] = [corners[e], corners[f]];
      if (z[a] >= level === z[b] >= level) continue;
      const share = (level - z[a]) / (z[b] - z[a]);
      ends.push(x[a] + (x[b] - x[a]) * share, y[a] + (y[b] - y[a]) * share, s[e] + (s[f] - s[e]) * share);
    }
    if (ends.length < 6 || Math.abs(ends[5] - ends[2]) < 0.02) continue;
    pieces.push(ends[2] < ends[5] ? [ends[0], ends[1], ends[3], ends[4], ends[2], ends[5]] : [ends[3], ends[4], ends[0], ends[1], ends[5], ends[2]]);
  }
  pieces.sort((a, b) => a[4] - b[4]);
  for (const piece of pieces) {
    const { foot } = run;
    const n = foot.length;
    if (n) {
      const [ax, ay, bx, by, from, to] = foot.slice(n - 6);
      const [ux, uy, vx, vy] = [bx - ax, by - ay, piece[2] - piece[0], piece[3] - piece[1]];
      // Pieces of one straight wall become one.
      if (piece[4] < to + 0.05 && Math.abs(ux * vy - uy * vx) < 0.02 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) {
        if (piece[5] > to) foot.splice(n - 4, 4, piece[2], piece[3], from, piece[5]);
        continue;
      }
    }
    foot.push(...piece);
  }
}

/** All that is near the ground, for those who walk there and for what stands along the walls. And the roofs over their heads. */
function nearGround(x: Float32Array, y: Float32Array, z: Float32Array, corners: ArrayLike<number>, wall: Uint8Array, ownerOf: (corner: number) => number): Pick<Part, "low" | "uprights" | "whose"> {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < x.length; i++) {
    west = Math.min(west, x[i]);
    east = Math.max(east, x[i]);
    south = Math.min(south, y[i]);
    north = Math.max(north, y[i]);
  }
  const wide = Math.floor((east - west) / SQUARE) + 1;
  const lowest = new Float32Array(wide * (Math.floor((north - south) / SQUARE) + 1)).fill(Infinity);
  const square = (i: number) => Math.floor((y[i] - south) / SQUARE) * wide + Math.floor((x[i] - west) / SQUARE);
  for (let i = 0; i < x.length; i++) {
    const at = square(i);
    if (z[i] < lowest[at]) lowest[at] = z[i];
  }
  const [uprights, others]: [number[], number[]] = [[], []];
  for (let t = 0; t < wall.length; t++) {
    const [a, b, c] = [corners[t * 3], corners[t * 3 + 1], corners[t * 3 + 2]];
    const low = Math.min(z[a], z[b], z[c]);
    const over = low - lowest[square(a)];
    if (over > REACH && (wall[t] || Math.abs((x[b] - x[a]) * (y[c] - y[a]) - (y[b] - y[a]) * (x[c] - x[a])) < 2 * ROOF)) continue;
    (over <= LOW && wall[t] && Math.max(z[a], z[b], z[c]) - low >= 0.25 ? uprights : others).push(t);
  }
  const all = [...uprights, ...others];
  const low = new Float32Array(all.length * 9);
  const whose = new Uint32Array(all.length);
  all.forEach((t, i) => {
    for (let k = 0; k < 3; k++) {
      const c = corners[t * 3 + k];
      low[i * 9 + k * 3] = x[c];
      low[i * 9 + k * 3 + 1] = y[c];
      low[i * 9 + k * 3 + 2] = z[c];
    }
    whose[i] = ownerOf(corners[t * 3]);
  });
  return { low, uprights: uprights.length, whose };
}

/** A house as its neighbours see it, or a piece of it: its walls, roof and what stands on that may be separate parts of a file. */
interface House {
  name: string;
  part: Placed;
  file: number;
  kind: Kind;
  /** The higher, the better this version of it is. */
  worth: number;
  /** Its outline: from x and y to x and y, and the way out of it. */
  sides: number[];
  low: number;
  top: number;
  west: number;
  south: number;
  east: number;
  north: number;
  runs: Run[];
}
interface Placed {
  part: Part;
  /** Metres from the middle of the town to the origin of the file. */
  at: P3;
  houses: Map<string, House>;
}

/** All the houses around the player, and which of them stand in front of each other. */
export class Town {
  private readonly parts = new Map<number, Placed>();
  /** The versions of each house, the best one first, with all of their pieces. */
  private readonly versions = new Map<string, House[]>();
  /** The best version of the houses in each square. */
  private readonly cells = new Map<number, Set<House>>();
  private readonly stale = new Set<House>();

  /** Adds a part of a file. `names` has one for each house in that, an empty one for those that are never shown. The `worth` of a version is higher the finer it is. */
  add(id: number, part: Part, { file, at, names, kinds, worth }: { file: number; at: P3; names: string[]; kinds: Kind[]; worth: number }): void {
    const placed: Placed = { part, at, houses: new Map() };
    for (const run of part.runs) {
      const { foot, owner, low, top } = run;
      if (!foot.length) continue;
      const name = names[owner] ?? `${id}/${owner}`;
      if (!name) continue;
      let house = placed.houses.get(name);
      if (!house) placed.houses.set(name, (house = { name, part: placed, file, kind: kinds[owner] ?? { id: owner, use: 0, large: false, shops: true }, worth, sides: [], low: Infinity, top: -Infinity, west: Infinity, south: Infinity, east: -Infinity, north: -Infinity, runs: [] }));
      house.runs.push(run);
      house.low = Math.min(house.low, low + at[2]);
      house.top = Math.max(house.top, top + at[2]);
      for (let i = 0; i < foot.length; i += 6) {
        const [ax, ay, bx, by] = [foot[i] + at[0], foot[i + 1] + at[1], foot[i + 2] + at[0], foot[i + 3] + at[1]];
        const wide = Math.hypot(bx - ax, by - ay);
        // To the right along the wall, for who looks at it: outside is on the right hand of that way.
        house.sides.push(ax, ay, bx, by, (by - ay) / wide, (ax - bx) / wide);
        house.west = Math.min(house.west, ax, bx);
        house.east = Math.max(house.east, ax, bx);
        house.south = Math.min(house.south, ay, by);
        house.north = Math.max(house.north, ay, by);
      }
    }
    this.parts.set(id, placed);
    for (const [name, house] of placed.houses) {
      this.stale.add(house);
      this.change(name, [...(this.versions.get(name) ?? []), house].sort((a, b) => b.worth - a.worth));
      if (this.best(name).includes(house)) this.disturb(house);
    }
  }

  remove(id: number): void {
    for (const [name, house] of this.parts.get(id)?.houses ?? []) {
      this.stale.delete(house);
      this.change(name, this.versions.get(name)!.filter((one) => one !== house));
    }
    this.parts.delete(id);
  }

  /** The pieces of the best version of a house. */
  private best(name: string): House[] {
    const list = this.versions.get(name) ?? [];
    return list.filter(({ file }) => file === list[0].file);
  }
  private change(name: string, versions: House[]): void {
    const before = this.best(name);
    if (versions.length) this.versions.set(name, versions);
    else this.versions.delete(name);
    const after = this.best(name);
    for (const house of before) if (!after.includes(house)) this.index(house, false);
    for (const house of after) if (!before.includes(house)) this.index(house, true);
  }

  /** Fits the walls of all houses that got new neighbours. Gives the parts in which something changed. */
  settle(): Set<number> {
    const changed = new Set<Placed>();
    for (const house of this.stale) if (house.runs.map((run) => this.fit(house, run)).some(Boolean)) changed.add(house.part);
    this.stale.clear();
    return new Set([...this.parts].filter(([, placed]) => changed.has(placed)).map(([id]) => id));
  }

  /** The numbers for the shader, once `settle` has changed them. */
  along(id: number): Uint16Array<ArrayBuffer> {
    return this.parts.get(id)!.part.along;
  }

  /** The walls at the street within so many metres of a spot, for who has the ways east, north and up from there: `turn` leads to those. */
  fronts([x, y, z]: P3, turn: number[], metres: number): Front[] {
    const found: Front[] = [];
    for (const { name, runs, kind, part } of this.near({ west: x, south: y, east: x, north: y }, metres)) {
      const ground = Math.min(...this.best(name).map((piece) => piece.low)) - part.at[2];
      const [ox, oy, oz] = [part.at[0] - x, part.at[1] - y, part.at[2] - z];
      const turned = (px: number, py: number, pz: number) => [0, 3, 6].map((k) => turn[k] * (px + ox) + turn[k + 1] * (py + oy) + turn[k + 2] * (pz + oz));
      for (const { long, way, foot, from, to, shop, low, top } of runs) {
        if (!foot.length || to - from < 1 || low >= ground + RAISED) continue;
        const moved: number[] = [];
        for (let i = 0; i < foot.length; i += 6) moved.push(...turned(foot[i], foot[i + 1], low).slice(0, 2), ...turned(foot[i + 2], foot[i + 3], low).slice(0, 2), foot[i + 4], foot[i + 5]);
        found.push({ ...kind, long, way, foot: moved, from, to, shop, top: turned(foot[0], foot[1], top)[2] });
      }
    }
    return found;
  }

  private *near({ west, south, east, north }: Pick<House, "west" | "south" | "east" | "north">, metres: number): Generator<House> {
    const found = new Set<House>();
    for (let i = Math.floor((west - metres) / CELL); i <= Math.floor((east + metres) / CELL); i++)
      for (let j = Math.floor((south - metres) / CELL); j <= Math.floor((north + metres) / CELL); j++)
        for (const house of this.cells.get(i * 65_536 + j) ?? []) {
          if (found.has(house) || house.west > east + metres || house.east < west - metres || house.south > north + metres || house.north < south - metres) continue;
          found.add(house);
          yield house;
        }
  }
  private index(house: House, there: boolean): void {
    for (let i = Math.floor(house.west / CELL); i <= Math.floor(house.east / CELL); i++)
      for (let j = Math.floor(house.south / CELL); j <= Math.floor(house.north / CELL); j++) {
        const key = i * 65_536 + j;
        if (!there) this.cells.get(key)?.delete(house);
        else if (this.cells.has(key)) this.cells.get(key)!.add(house);
        else this.cells.set(key, new Set([house]));
      }
  }
  /** Those next to a house have to be fitted again, in all their versions. */
  private disturb(house: House): void {
    for (const other of this.near(house, FREE.at(-1)!)) {
      for (const version of this.versions.get(other.name)!) this.stale.add(version);
    }
  }

  private fit(house: House, run: Run): boolean {
    const { foot, low } = run;
    const [ox, oy, oz] = house.part.at;
    const others = [...this.near(house, FREE.at(-1)!)].filter((other) => other === house || ((other.name !== house.name || other.file === house.file) && other.low < low + oz + 4 && other.top > low + oz + 1));
    /** Where other houses are, so many metres in front of the wall. */
    const covered = (distances: number[]): [number, number][] => {
      const found: [number, number][] = [];
      for (let i = 0; i < foot.length; i += 6) {
        const [ax, ay, bx, by, from, to] = foot.slice(i, i + 6);
        const wide = Math.hypot(bx - ax, by - ay);
        const [ux, uy] = [(bx - ax) / wide, (by - ay) / wide];
        for (const out of distances) {
          const [px, py] = [ax + ox + uy * out, ay + oy - ux * out];
          const crossings: Crossing[] = [];
          others.forEach(({ sides }, k) => {
            for (let n = 0; n < sides.length; n += 6) {
              const [cx, cy, dx, dy] = [sides[n] - px, sides[n + 1] - py, sides[n + 2] - px, sides[n + 3] - py];
              const [g, h] = [cx * uy - cy * ux, dx * uy - dy * ux];
              if (g >= 0 === h >= 0) continue;
              const share = g / (g - h);
              crossings.push([(cx + (dx - cx) * share) * ux + (cy + (dy - cy) * share) * uy, sides[n + 4] * ux + sides[n + 5] * uy < 0, k]);
            }
          });
          for (const [start, end] of withinHouses(crossings, false)) {
            const [a, b] = [Math.max(from, from + start), Math.min(to, from + end)];
            if (b > a + 0.03) found.push([a, b]);
          }
        }
      }
      return found;
    };
    return fitRun(house.part.part, run, covered);
  }
}

/**
 * Finds the longest stretch of a wall that no other house covers. `covered` says where others are, so many metres
 * in front of it. Gives whether something has changed.
 */
export function fitRun({ along, members }: Part, run: Run, covered: (distances: number[]) => [from: number, to: number][]): boolean {
  const { long, low, top, first, count } = run;
  const [close, gaps] = [covered(CLOSE), gapsOf(run)];
  let [from, to] = longest([...close, ...gaps, ...covered(FREE)], long);
  const shop = to - from >= NARROWEST && top - low > 2.6;
  if (!shop) [from, to] = longest([...close, ...gaps], long);
  const share = (a: number, b: number) => close.some(([c, d]) => Math.min(b, d) - Math.max(a, c) > 0.5 * (b - a));
  const next = { from, to, shop, before: from > 0.05 && share(0, from), after: to < long - 0.05 && share(to, long) };
  const same = Math.abs(run.from - from) < STEP && Math.abs(run.to - to) < STEP && run.shop === shop && run.before === next.before && run.after === next.after;
  if (same) return false;
  Object.assign(run, next);
  const numbers = [inSteps(long) + (shop ? MARK : 0), inSteps(from) + (next.before ? MARK : 0), inSteps(to) + (next.after ? MARK : 0)];
  for (let i = first; i < first + count; i++) along.set(numbers, members[i] * 4 + 1);
  return true;
}

/** Where there is no wall at the street, because only the upper floors go on. */
function gapsOf({ foot, long }: Run): [number, number][] {
  const gaps: [number, number][] = [];
  let at = 0;
  for (let i = 0; i <= foot.length; i += 6) {
    const [from, to] = i < foot.length ? [foot[i + 4], foot[i + 5]] : [long, long];
    if (from > at + 0.3) gaps.push([at, from]);
    at = Math.max(at, to);
  }
  return gaps;
}

/** The longest part of a wall that nothing covers, or an empty one. */
function longest(covered: [number, number][], long: number): [number, number] {
  covered.sort((a, b) => a[0] - b[0]);
  let best: [number, number] = [0, 0];
  let free = 0;
  for (const [from, to] of [...covered, [long, long] as const]) {
    if (from - free > best[1] - best[0]) best = [free, from];
    free = Math.max(free, to);
  }
  return best;
}

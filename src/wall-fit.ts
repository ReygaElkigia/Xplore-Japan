import { baysOf, BEFORE, cornerOf, type Front, inSteps, type Kind, spotOn, STEP, type Wall } from "./bays";
import { mixed, type Order, sortHouses } from "./house-order";
import type { P2, P3 } from "./mesh";
import { type Crossing, hypot, withinHouse } from "./shapes";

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
const NARROWEST = 2.3;
/** Below a roof that slants along the wall, shops and doors need so many metres, and more where the wall goes higher than one floor. */
const UNDER = { roof: 2.9, steps: 4, floor: 6 };
/** A wall slants if some of it goes up over its top by so many metres. */
const UNEVEN = 0.3;
/** Two walls meet at a corner where their ends are so close. A shop goes on there if it reaches that far, and there is no corner where the walls run on nearly the same way. */
const MEET = 0.35;
const ONWARD = 0.95;
/** The shader gets `Turn.beyond` in steps of so many metres, up to 127 of them each way. */
export const AWAY = 0.1;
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
  /** From where to where it is too low for a shop or a door. */
  lows: Stretch[];
  /** Whether it goes on above its `top`, as below a gable, and whether it begins where its house does. */
  slants: boolean;
  deep: boolean;
  /** Its corners, by their place among the `members` of the part. */
  first: number;
  count: number;
  /** Whether other houses cover what is before and after the stretch that one can see. */
  before: boolean;
  after: boolean;
}

/** From where to where along a wall. */
type Stretch = [from: number, to: number];

/** What is known about a piece of a city file, in metres east, north and up of its origin. */
export interface Part extends Order {
  runs: Run[];
  /** The points at the corners of all triangles, one wall after the other. */
  members: Uint32Array;
  /** Which of them are at the foot of their wall. */
  feet: Uint8Array;
  /** For the shader: where along its wall each point is, how long that is, and from where to where one sees it. */
  along: Uint16Array<ArrayBuffer>;
  /** Also for the shader: how far it is up to the top of the building and to that of the wall, and to the middle of the front. */
  around: Int16Array<ArrayBuffer>;
  /** And its `corners`: both numbers, with a mark at the first one of a wall that slants, and how far it is beyond each of them. The second one counts twice, and one more at the points that go on into the ground. */
  turns: Uint16Array<ArrayBuffer>;
  /** Everything near the ground, and the roofs above, nine numbers for each triangle. The walls right at the ground come first. */
  low: Float32Array<ArrayBuffer>;
  uprights: number;
  /** The house that each of them belongs to. */
  whose: Uint32Array<ArrayBuffer>;
  /** Where the walls among them stand. Six numbers for each house: its first wall, how many it has, where the middle of them is, and half their extent, east and north. */
  plots: Float32Array<ArrayBuffer>;
  /** The smallest and largest x, y and z, in the axes of the file. */
  box: number[];
}

/** A file of the city, in metres east, north and up of its origin. */
interface Shape {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  corners: Uint32Array;
  /** The house that each point belongs to, and how many of them there are. */
  whose: Uint32Array;
  houses: number;
  /** The first so many triangles are neither floors nor there twice. */
  many: number;
  /** The lowest point of each house. */
  deepest: Int32Array;
}
/** Which triangles stand upright, and the way that each of them faces. */
interface Upright {
  wall: Uint8Array;
  nx: Float32Array;
  ny: Float32Array;
  /** How much space there is in each house. Less than none when its sides face inwards, as they do in some files. */
  volume: Float64Array;
}
const UPRIGHT = 1;
const THIN = 2;

/** What became of the houses of a file, see canopies.ts and passages.ts. */
export interface Changes {
  /** Those whose lower side one sees: roofs without walls, and what hangs between two other houses. */
  open?: ReadonlySet<number>;
  /** How high the ground is at those that changed. What is left of them may begin far over it. */
  grounds?: ReadonlyMap<number, number>;
}

/** Reads the walls out of the triangles of a file, and sorts those by the houses that they belong to. */
export function measure(points: Float32Array, corners: Uint16Array | Uint32Array, owners: ArrayLike<number> | undefined, normals: Float32Array | undefined, axes: Axes, { open, grounds }: Changes = {}): Part {
  const [x, y, z] = [axes.east, axes.north, axes.up].map((axis) => along(points, axis));
  // All files go through the same kinds of lists. For each other kind, the browser would make this code anew.
  const list = new Uint32Array(corners);
  const whose = ownersOf(owners, x.length);
  const houses = whose.reduce((most, owner) => (owner > most ? owner : most), 0) + 1;
  const { walls: many, once, stretches, sizes } = sortHouses(points, [x, y, z], list, whose, houses, open);
  corners.set(list);
  const shape: Shape = { x, y, z, corners: list, whose, houses, many, deepest: lowestOf(z, list, whose, houses, once) };
  const upright = uprightOf(shape, normals, axes, once);
  const walls = wallsOf(shape, upright, neighboursOf(points, shape, upright.wall), grounds);
  return { runs: walls.runs, ...numbersOf(shape, walls), ...nearGround(shape, upright.wall), box: boxAround(points), stretches, sizes };
}

/** How far all points are along an axis. */
function along(points: Float32Array, [a, b, c]: P3): Float32Array {
  const out = new Float32Array(points.length / 3);
  for (let i = 0; i < out.length; i++) out[i] = points[i * 3] * a + points[i * 3 + 1] * b + points[i * 3 + 2] * c;
  return out;
}

/** The smallest and largest x, y and z. */
function boxAround(points: Float32Array): number[] {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let k = 0; k < 3; k++) {
    let [least, most] = [Infinity, -Infinity];
    for (let i = k; i < points.length; i += 3) {
      const at = points[i];
      if (at < least) least = at;
      if (at > most) most = at;
    }
    [box[k], box[k + 3]] = [least, most];
  }
  return box;
}

/** Some files have one point more than they have owners, and some have none. */
function ownersOf(owners: ArrayLike<number> | undefined, count: number): Uint32Array {
  const out = new Uint32Array(count);
  const last = (owners?.length ?? 0) - 1;
  if (last >= 0) for (let i = 0; i < count; i++) out[i] = owners![i < last ? i : last];
  return out;
}

function lowestOf(z: Float32Array, corners: Uint32Array, whose: Uint32Array, houses: number, once: number): Int32Array {
  const deepest = new Int32Array(houses).fill(-1);
  for (let i = 0; i < once * 3; i++) {
    const corner = corners[i];
    const owner = whose[corner];
    if (deepest[owner] < 0 || z[corner] < z[deepest[owner]]) deepest[owner] = corner;
  }
  return deepest;
}

function uprightOf({ x, y, z, corners, whose, houses, many, deepest }: Shape, normals: Float32Array | undefined, { east, north, up }: Axes, once: number): Upright {
  const wall = new Uint8Array(once);
  const [nx, ny] = [new Float32Array(many), new Float32Array(many)];
  const volume = new Float64Array(houses);
  for (let t = 0; t < many; t++) {
    const [a, b, c] = [corners[t * 3], corners[t * 3 + 1], corners[t * 3 + 2]];
    const [ux, uy, uz, vx, vy, vz] = [x[b] - x[a], y[b] - y[a], z[b] - z[a], x[c] - x[a], y[c] - y[a], z[c] - z[a]];
    const [px, py, pz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const owner = whose[a];
    const base = deepest[owner];
    volume[owner] += (x[a] - x[base]) * px + (y[a] - y[base]) * py + (z[a] - z[base]) * pz;
    const twice = hypot(px, py, pz);
    const longest = Math.sqrt(Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, (ux - vx) ** 2 + (uy - vy) ** 2 + (uz - vz) ** 2));
    if (!longest) continue;
    const thin = twice < longest * 0.06;
    let [ox, oy, oz] = [px / twice, py / twice, pz / twice];
    if (normals) {
      const [i, j, k] = [normals[a * 3], normals[a * 3 + 1], normals[a * 3 + 2]];
      const [e, n, u] = [i * east[0] + j * east[1] + k * east[2], i * north[0] + j * north[1] + k * north[2], i * up[0] + j * up[1] + k * up[2]];
      const agree = e * ox + n * oy + u * oz;
      // The way that the file gives for a whole wall is steadier than that of one small triangle.
      if (Math.abs(hypot(e, n, u) - 1) < 0.1 && (thin || !(Math.abs(agree) < 0.95))) [ox, oy, oz] = agree < 0 ? [-e, -n, -u] : [e, n, u];
    }
    const flat = hypot(ox, oy);
    if (!(Math.abs(oz) <= 0.5) || !flat) continue;
    wall[t] = thin ? UPRIGHT | THIN : UPRIGHT;
    nx[t] = ox / flat;
    ny[t] = oy / flat;
  }
  return { wall, nx, ny, volume };
}

/** Which of them share an edge. Most files give each triangle points of its own. */
interface Neighbours {
  /** The first point at the same spot of the same house. */
  same: Int32Array;
  /** The edge on the other side of each edge. */
  across: Int32Array;
}
function neighboursOf(points: Float32Array, { x, corners, whose, many }: Shape, wall: Uint8Array): Neighbours {
  let size = 16;
  while (size < many * 6) size *= 2;
  const same = samePoints(new Uint32Array(points.buffer, points.byteOffset, points.length), new Int32Array(x.length).fill(-1), new Int32Array(size).fill(-1), corners, whose, wall, many);
  return { same, across: sharedEdges(same, new Int32Array(many * 3).fill(-1), new Int32Array(size).fill(-1), corners, wall) };
}
function samePoints(bits: Uint32Array, same: Int32Array, table: Int32Array, corners: Uint32Array, whose: Uint32Array, wall: Uint8Array, many: number): Int32Array {
  const last = table.length - 1;
  for (let i = 0; i < many * 3; i++) {
    const p = corners[i];
    if (!wall[(i / 3) | 0] || same[p] >= 0) continue;
    const [a, b, c, owner] = [bits[p * 3], bits[p * 3 + 1], bits[p * 3 + 2], whose[p]];
    for (let at = mixed(a, b, c + owner) & last; ; at = (at + 1) & last) {
      const q = table[at];
      if (q < 0) {
        table[at] = same[p] = p;
        break;
      }
      if (bits[q * 3] === a && bits[q * 3 + 1] === b && bits[q * 3 + 2] === c && whose[q] === owner) {
        same[p] = q;
        break;
      }
    }
  }
  return same;
}
/** The corner at the end of the edge that begins at this one. */
const after = (corner: number) => (corner % 3 === 2 ? corner - 2 : corner + 1);
function sharedEdges(same: Int32Array, across: Int32Array, table: Int32Array, corners: Uint32Array, wall: Uint8Array): Int32Array {
  const last = table.length - 1;
  for (let i = 0; i < across.length; i++) {
    if (!wall[(i / 3) | 0]) continue;
    const [p, q] = [same[corners[i]], same[corners[after(i)]]];
    if (p === q) continue;
    for (let at = mixed(Math.min(p, q), Math.max(p, q), 7) & last; ; at = (at + 1) & last) {
      const j = table[at];
      if (j < 0) {
        table[at] = i;
        break;
      }
      const [r, s] = [same[corners[j]], same[corners[after(j)]]];
      if ((r === p && s === q) || (r === q && s === p)) {
        if (across[j] < 0) [across[i], across[j]] = [j, i];
        else table[at] = i;
        break;
      }
    }
  }
  return across;
}

/** The walls of a file, and its triangles in their order. */
interface Walls {
  runs: Run[];
  order: Uint32Array;
  filled: number;
  /** Metres along the wall, for each corner of each triangle. */
  s: Float32Array;
}
/** Goes from triangle to triangle, as long as they face about the same way. */
function wallsOf(shape: Shape, { wall, nx, ny, volume }: Upright, { same, across }: Neighbours, grounds?: ReadonlyMap<number, number>): Walls {
  const { x, y, z, corners, whose, many, deepest } = shape;
  const order = new Uint32Array(many);
  const seen = new Uint8Array(many);
  const s = new Float32Array(many * 3);
  const walls: Walls = { runs: [], order, filled: 0, s };
  /** Puts a triangle next to the last one: edge `o` of it lies on edge `e` of that. */
  const lay = (o: number, e: number) => {
    const other = (o / 3) | 0;
    const third = other * 3 + ((o + 2) % 3);
    const turned = same[corners[o]] !== same[corners[e]];
    s[o] = s[turned ? after(e) : e];
    s[after(o)] = s[turned ? e : after(e)];
    const [p, q] = [corners[third], corners[o]];
    s[third] = s[o] + (x[p] - x[q]) * -ny[other] + (y[p] - y[q]) * nx[other];
  };
  /** All triangles that go on from one, which are put behind it in the order. */
  const follow = (start: number): number => {
    let filled = walls.filled;
    order[filled++] = start;
    seen[start] = 1;
    for (let i = filled - 1; i < filled; i++) {
      const t = order[i];
      for (let e = t * 3; e < t * 3 + 3; e++) {
        const o = across[e];
        if (o < 0) continue;
        const other = (o / 3) | 0;
        if (seen[other]) continue;
        // One that is as thin as a hair says nothing about the way it faces.
        if (wall[other] & THIN) [nx[other], ny[other]] = [nx[t], ny[t]];
        else if (nx[other] * nx[t] + ny[other] * ny[t] < BEND) continue;
        seen[other] = 1;
        order[filled++] = other;
        lay(o, e);
      }
    }
    return filled;
  };
  for (let start = 0; start < many; start++) {
    if (seen[start] || wall[start] !== UPRIGHT) continue;
    const first = walls.filled;
    const origin = corners[start * 3];
    for (let k = 0; k < 3; k++) {
      const c = corners[start * 3 + k];
      s[start * 3 + k] = (x[c] - x[origin]) * -ny[start] + (y[c] - y[origin]) * nx[start];
    }
    const filled = (walls.filled = follow(start));
    let [least, most, low, high] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = first; i < filled; i++)
      for (let e = order[i] * 3, end = e + 3; e < end; e++) {
        const up = z[corners[e]];
        if (s[e] < least) least = s[e];
        if (s[e] > most) most = s[e];
        if (up < low) low = up;
        if (up > high) high = up;
      }
    const owner = whose[origin];
    const long = most - least;
    const turned = volume[owner] < 0;
    for (let i = first; i < filled; i++) for (let e = order[i] * 3, end = e + 3; e < end; e++) s[e] = turned ? most - s[e] : s[e] - least;
    const way = Math.abs(ny[start]) > Math.abs(nx[start]) ? 1 : 0;
    const run: Run = { owner, long, way, low, lows: [], slants: false, deep: false, top: high, foot: [], first, count: filled - first, from: 0, to: long, shop: false, corners: [undefined, undefined], before: false, after: false };
    if (long > 0.8 && high - low > 2) Object.assign(run, eavesOf(run, walls, shape));
    // Of what is higher, nobody has to know where it stands.
    const ground = grounds?.get(owner) ?? z[deepest[owner]];
    if (low < ground + RAISED) footOf(run, ground + LEVEL, walls, shape);
    walls.runs.push(run);
  }
  return walls;
}

/** What the shader has to know: about each wall, and what the walls of a house have in common, which is how high most of it is and where its front stands. */
function numbersOf({ x, y, z, corners, houses, deepest }: Shape, { runs, order, filled, s }: Walls): Pick<Part, "members" | "feet" | "along" | "around" | "turns"> {
  const tops = new Float32Array(houses);
  const largest = new Float32Array(houses);
  const front: (Run | undefined)[] = new Array(houses);
  for (const run of runs) {
    const { owner, long, low, top } = run;
    const area = long * (top - low);
    if (area > largest[owner]) [largest[owner], tops[owner]] = [area, top];
    if (low < z[deepest[owner]] + 1.5 && long > (front[owner]?.long ?? 0)) front[owner] = run;
  }
  const along = new Uint16Array(x.length * 4);
  const around = new Int16Array(x.length * 4);
  const turns = new Uint16Array(x.length * 4);
  const members = new Uint32Array(filled * 3);
  const feet = new Uint8Array(filled * 3);
  for (const run of runs) {
    const { owner, long, way, low, top, slants, first, foot } = run;
    const [ax, ay, bx, by] = front[owner]?.foot ?? foot;
    // A step out of the house, where the street should be.
    const wide = hypot(bx - ax, by - ay) || 1;
    const [east, north] = ax === undefined ? [x[corners[order[first] * 3]], y[corners[order[first] * 3]]] : [(ax + bx) / 2 + (by - ay) / wide, (ay + by) / 2 - (bx - ax) / wide];
    const most = inSteps(long);
    for (let i = first; i < first + run.count; i++)
      for (let k = 0; k < 3; k++) {
        const e = order[i] * 3 + k;
        const c = corners[e];
        members[i * 3 + k] = c;
        if (z[c] < low + 0.1) feet[i * 3 + k] = 1;
        along[c * 4] = Math.min(LONGEST, inSteps(s[e])) + way * EAST;
        along[c * 4 + 1] = along[c * 4 + 3] = most;
        around[c * 4] = (tops[owner] - z[c]) / STEP;
        around[c * 4 + 1] = (top - z[c]) / STEP;
        around[c * 4 + 2] = (east - x[c]) / STEP;
        around[c * 4 + 3] = (north - y[c]) / STEP;
        turns[c * 4] = slants ? MARK : 0;
      }
  }
  for (const run of runs) [run.first, run.count] = [run.first * 3, run.count * 3];
  return { members, feet, along, around, turns };
}

/**
 * The height up to which a wall goes over nearly all of its length. Of one with steps, that of the highest part, and
 * under a low roof that slants along the wall, that of the lowest place where a shop or a door still fits.
 */
function eavesOf({ long, first, count, low: base, top }: Run, { order, s }: Walls, { z, corners }: Shape): Pick<Run, "top" | "lows" | "slants"> {
  const parts = Math.min(tops.length, Math.ceil(long / 0.6));
  tops.fill(-Infinity, 0, parts);
  for (let i = first; i < first + count; i++) {
    const t = order[i] * 3;
    for (let a = t; a < t + 3; a++) {
      const b = after(a);
      const [from, to] = s[a] < s[b] ? [a, b] : [b, a];
      const [p, q, zp, zq] = [s[from], s[to], z[corners[from]], z[corners[to]]];
      for (let n = Math.max(0, Math.ceil((p / long) * parts - 0.5)); n < parts && (n + 0.5) * (long / parts) <= q; n++) {
        const height = q > p ? zp + ((zq - zp) * ((n + 0.5) * (long / parts) - p)) / (q - p) : Math.max(zp, zq);
        if (height > tops[n]) tops[n] = height;
      }
    }
  }
  const places = [...tops.subarray(0, parts)];
  const known = sorted(parts);
  if (!known) return { top, lows: [], slants: false };
  const [eaves, most] = [tops[Math.floor(known * 0.12)], tops[known - 1]];
  let [below, above] = [0, 0];
  const low = tops[0] - 2;
  for (let i = 0; i < known; i++) {
    below += Math.min(tops[i], eaves) - low;
    above += Math.max(0, tops[i] - eaves);
  }
  const stepped = most > base + UNDER.floor;
  const least = base + (stepped ? UNDER.steps : UNDER.roof);
  const level = above < 0.28 * below || most < least;
  const lows: Stretch[] = [];
  let lowest = most;
  places.forEach((high, n) => {
    if (high < (level ? Math.min(least, eaves - UNEVEN) : least)) return void lows.push([(n * long) / parts, ((n + 1) * long) / parts]);
    // Halfway to the next place, the roof is about that much lower.
    for (const next of [places[n - 1], places[n + 1]]) if (next !== undefined && next > -Infinity) lowest = Math.min(lowest, high, (high + next) / 2);
  });
  if (level) return { top: eaves, lows, slants: most > eaves + UNEVEN };
  return stepped ? { top, lows, slants: false } : { top: lowest, lows, slants: most > lowest + UNEVEN };
}
/** How high a wall is at some places along it. There are a hundred thousand walls, so this list is used again for each. */
const tops = new Float64Array(32);
/** Sorts the first so many of them that are known, the lowest first, and gives how many that are. */
function sorted(parts: number): number {
  let known = 0;
  for (let i = 0; i < parts; i++) {
    const high = tops[i];
    if (high === -Infinity) continue;
    let at = known++;
    for (; at > 0 && tops[at - 1] > high; at--) tops[at] = tops[at - 1];
    tops[at] = high;
  }
  return known;
}

/** Finds where a wall stands: the line where it goes through some height. */
function footOf(run: Run, level: number, { order, s }: Walls, { x, y, z, corners }: Shape): void {
  const pieces: number[][] = [];
  for (let i = run.first; i < run.first + run.count; i++) {
    const t = order[i] * 3;
    const ends: number[] = [];
    for (let e = t; e < t + 3 && ends.length < 6; e++) {
      const f = after(e);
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
      if (piece[4] < to + 0.05 && Math.abs(ux * vy - uy * vx) < 0.02 * hypot(ux, uy) * hypot(vx, vy)) {
        if (piece[5] > to) foot.splice(n - 4, 4, piece[2], piece[3], from, piece[5]);
        continue;
      }
    }
    foot.push(...piece);
  }
  const { foot } = run;
  if (foot.length) run.way = Math.abs(foot.at(-4)! - foot[0]) > Math.abs(foot.at(-3)! - foot[1]) ? 1 : 0;
}

/** All that is near the ground, for those who walk there and for what stands along the walls. And the roofs over their heads. */
function nearGround({ x, y, z, corners, whose: owners }: Shape, wall: Uint8Array): Pick<Part, "low" | "uprights" | "whose" | "plots"> {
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
    whose[i] = owners[corners[t * 3]];
  });
  return { low, uprights: uprights.length, whose, plots: plotsOf(low, uprights.length, whose) };
}

/** See `Part.plots`. */
function plotsOf(low: Float32Array, uprights: number, whose: Uint32Array): Float32Array<ArrayBuffer> {
  const plots: number[] = [];
  for (let first = 0, end = 0; first < uprights; first = end) {
    let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
    for (; end < uprights && whose[end] === whose[first]; end++)
      for (let i = end * 9; i < (end + 1) * 9; i += 3) {
        west = Math.min(west, low[i]);
        east = Math.max(east, low[i]);
        south = Math.min(south, low[i + 1]);
        north = Math.max(north, low[i + 1]);
      }
    plots.push(first, end - first, (west + east) / 2, (south + north) / 2, (east - west) / 2, (north - south) / 2);
  }
  return new Float32Array(plots);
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
  /** The last search that came by. */
  found: number;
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
      if (!house) placed.houses.set(name, (house = { name, part: placed, file, kind: kinds[owner] ?? { id: owner, use: 0, large: false, shops: true }, worth, sides: [], low: Infinity, top: -Infinity, west: Infinity, south: Infinity, east: -Infinity, north: -Infinity, runs: [], found: 0 }));
      house.runs.push(run);
      house.low = Math.min(house.low, low + at[2]);
      house.top = Math.max(house.top, top + at[2]);
      for (let i = 0; i < foot.length; i += 6) {
        const [ax, ay, bx, by] = [foot[i] + at[0], foot[i + 1] + at[1], foot[i + 2] + at[0], foot[i + 3] + at[1]];
        const wide = hypot(bx - ax, by - ay);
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
    for (const house of this.stale) {
      const around = this.near(house, FREE.at(-1)!).filter((other) => other === house || other.name !== house.name || other.file === house.file);
      for (const run of house.runs) if (this.fit(house, run, around)) changed.add(house.part);
    }
    // Shops go on from one piece of a house to the next.
    const joined = new Set<House>();
    for (const house of this.stale) {
      if (joined.has(house)) continue;
      const pieces = this.versions.get(house.name)!.filter(({ file }) => file === house.file);
      const turned = joinCorners(pieces.flatMap(({ runs, part: { at, part } }) => runs.map((run) => ({ run, part, at }))), true);
      for (const piece of pieces) {
        joined.add(piece);
        if (turned.has(piece.part.part)) changed.add(piece.part);
      }
    }
    this.stale.clear();
    return new Set([...this.parts].filter(([, placed]) => changed.has(placed)).map(([id]) => id));
  }

  /** The numbers for the shader, once `settle` has changed them. */
  along(id: number): Uint16Array<ArrayBuffer> {
    return this.parts.get(id)!.part.along;
  }
  turns(id: number): Uint16Array<ArrayBuffer> {
    return this.parts.get(id)!.part.turns;
  }

  /** The walls at the street within so many metres of a spot, for who has the ways east, north and up from there: `turn` leads to those. */
  fronts([x, y, z]: P3, turn: number[], metres: number): Front[] {
    const found: Front[] = [];
    for (const { name, runs, kind, part } of this.near({ west: x, south: y, east: x, north: y }, metres)) {
      const ground = Math.min(...this.best(name).map((piece) => piece.low)) - part.at[2];
      const [ox, oy, oz] = [part.at[0] - x, part.at[1] - y, part.at[2] - z];
      const turned = (px: number, py: number, pz: number) => [0, 3, 6].map((k) => turn[k] * (px + ox) + turn[k + 1] * (py + oy) + turn[k + 2] * (pz + oz));
      for (const { long, way, foot, from, to, shop, corners, low, top, passage } of runs) {
        if (!foot.length || (to - from < 1 && !passage) || low >= ground + RAISED) continue;
        const moved: number[] = [];
        for (let i = 0; i < foot.length; i += 6) moved.push(...turned(foot[i], foot[i + 1], low).slice(0, 2), ...turned(foot[i + 2], foot[i + 3], low).slice(0, 2), foot[i + 4], foot[i + 5]);
        found.push({ ...kind, long, way, foot: moved, from, to, shop, corners, top: turned(foot[0], foot[1], top)[2], passage });
      }
    }
    return found;
  }

  private searches = 0;
  private near({ west, south, east, north }: Pick<House, "west" | "south" | "east" | "north">, metres: number): House[] {
    const found: House[] = [];
    const search = ++this.searches;
    for (let i = Math.floor((west - metres) / CELL); i <= Math.floor((east + metres) / CELL); i++)
      for (let j = Math.floor((south - metres) / CELL); j <= Math.floor((north + metres) / CELL); j++)
        for (const house of this.cells.get(i * 65_536 + j) ?? []) {
          // A large one is in many squares.
          if (house.found === search || house.west > east + metres || house.east < west - metres || house.south > north + metres || house.north < south - metres) continue;
          house.found = search;
          found.push(house);
        }
    return found;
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

  private fit(house: House, run: Run, around: House[]): boolean {
    const { foot, low } = run;
    const [ox, oy, oz] = house.part.at;
    const others = around.filter((other) => other === house || (other.low < low + oz + 4 && other.top > low + oz + 1));
    const pieces: Piece[] = [];
    for (let i = 0; i < foot.length; i += 6) {
      const [ax, ay, bx, by] = [foot[i], foot[i + 1], foot[i + 2], foot[i + 3]];
      const wide = hypot(bx - ax, by - ay);
      const piece = { x: ax + ox, y: ay + oy, ux: (bx - ax) / wide, uy: (by - ay) / wide, wide, from: foot[i + 4], to: foot[i + 5], facing: others };
      piece.facing = others.filter((other) => faces(piece, other));
      pieces.push(piece);
    }
    /** Where other houses are, so many metres in front of the wall. */
    const covered = (distances: number[]): Stretch[] => {
      const found: Stretch[] = [];
      for (const piece of pieces)
        for (const out of distances)
          for (const { sides } of piece.facing) {
            const crossings = crossed(piece, out, sides);
            if (!crossings.length) continue;
            for (const [start, end] of withinHouse(crossings, false)) {
              const [a, b] = [Math.max(piece.from, piece.from + start), Math.min(piece.to, piece.from + end)];
              if (b > a + 0.03) found.push([a, b]);
            }
          }
      return found;
    };
    return fitRun(house.part.part, run, covered);
  }
}

/** A straight piece of a wall at the street: where it begins, the way that it runs, and the houses that may stand in front. */
interface Piece {
  x: number;
  y: number;
  ux: number;
  uy: number;
  wide: number;
  /** Metres along the whole wall. */
  from: number;
  to: number;
  facing: House[];
}
/** Whether a house reaches into the strip in front of a wall. Most of those around do not. */
function faces({ x, y, ux, uy, wide }: Piece, { west, south, east, north }: House): boolean {
  const [mx, my] = [(west + east) / 2 - x, (south + north) / 2 - y];
  const [hx, hy] = [(east - west) / 2, (north - south) / 2];
  const [along, long] = [mx * ux + my * uy, Math.abs(ux) * hx + Math.abs(uy) * hy];
  const [out, deep] = [mx * uy - my * ux, Math.abs(uy) * hx + Math.abs(ux) * hy];
  return along + long >= 0 && along - long <= wide && out + deep >= CLOSE[0] && out - deep <= FREE.at(-1)!;
}
/** Where the sides of a house cross the line that runs so many metres in front of a wall. */
function crossed({ x, y, ux, uy }: Piece, out: number, sides: number[]): Crossing[] {
  const found: Crossing[] = [];
  const [px, py] = [x + uy * out, y - ux * out];
  for (let n = 0; n < sides.length; n += 6) {
    const [cx, cy, dx, dy] = [sides[n] - px, sides[n + 1] - py, sides[n + 2] - px, sides[n + 3] - py];
    const [g, h] = [cx * uy - cy * ux, dx * uy - dy * ux];
    if (g >= 0 === h >= 0) continue;
    const share = g / (g - h);
    found.push([(cx + (dx - cx) * share) * ux + (cy + (dy - cy) * share) * uy, sides[n + 4] * ux + sides[n + 5] * uy < 0, 0]);
  }
  return found;
}

/**
 * Finds the longest stretch of a wall that no other house covers. `covered` says where others are, so many metres
 * in front of it. Gives whether something has changed.
 */
export function fitRun({ along, members }: Part, run: Run, covered: (distances: number[]) => Stretch[]): boolean {
  const { long, low, lows, top, first, count } = run;
  const [close, gaps] = [[...covered(CLOSE), ...lows], gapsOf(run)];
  let [from, to] = longest([...close, ...gaps, ...covered(FREE)], long);
  const shop = to - from >= NARROWEST && top - low > 2.6;
  if (!shop) [from, to] = longest([...close, ...gaps], long);
  /** Whether nothing fits on a part of it: most of that is covered, or the roof comes down there. */
  const bare = (a: number, b: number) => {
    const shared = ([c, d]: Stretch) => Math.min(b, d) - Math.max(a, c);
    return b - a > 0.05 && (close.some((part) => shared(part) > 0.5 * (b - a)) || lows.some((part) => shared(part) > 0.3));
  };
  const next = { from, to, shop, before: bare(0, from), after: bare(to, long) };
  const same = Math.abs(run.from - from) < STEP && Math.abs(run.to - to) < STEP && run.shop === shop && run.before === next.before && run.after === next.after;
  if (same) return false;
  Object.assign(run, next);
  const numbers = [inSteps(long) + (shop ? MARK : 0), inSteps(from) + (next.before ? MARK : 0), inSteps(to) + (next.after ? MARK : 0)];
  for (let i = first; i < first + count; i++) along.set(numbers, members[i] * 4 + 1);
  return true;
}

/** One end of a wall: the left one is 0, and the right one 1. */
interface End {
  run: Run;
  end: 0 | 1;
  /** Where its part is, where the end is, and the way along the wall there. */
  origin: P3;
  x: number;
  y: number;
  ux: number;
  uy: number;
  /** The other end of the wall, and that of another wall at the same corner. */
  other?: End;
  meets?: End;
  /** One that the shop here goes on to, and so on, up to the one that stands for all of them. */
  next?: End;
}
const lastOf = (end: End): End => (end.next ? lastOf(end.next) : end);
function join(a: End, b: End): void {
  const [p, q] = [lastOf(a), lastOf(b)];
  if (p !== q) p.next = q;
}
/** How far it is from a corner to where the street is measured at the far end of the shop on its other side. */
function beyond({ run, end, origin, meets }: End): P2 {
  // Where the corner is cut off, that is behind the short wall there.
  let far = meets;
  for (let i = 0; far && !far.run.shop && i < 3; i++) far = far.other!.meets;
  if (!far) return [0, 0];
  const bays = baysOf(far.run, "shop");
  const { at, wide } = far.end ? bays.at(-1)! : bays[0];
  const { at: [x, y], turn } = spotOn(far.run, at + wide * (0.5 + (far.end ? -1 : 1) * BEFORE.aside));
  const { at: [u, v] } = spotOn(run, end ? run.to : run.from);
  return [x + far.origin[0] + Math.sin(turn) * BEFORE.out - u - origin[0], y + far.origin[1] - Math.cos(turn) * BEFORE.out - v - origin[1]].map((metres) => Math.round(Math.min(127, Math.max(-127, metres / AWAY))) * AWAY) as P2;
}

/**
 * Finds the shops that go on around a corner of their house, so that no corner has a book shop on one side and noodles
 * on the other. `walls` are all those of a house, with the parts that they belong to and where those are. A shop gets
 * the number of its longest wall, which is the same in all versions of the house. Those walls that stand on the ground
 * may also go on into it. Gives the parts in which something changed.
 */
export function joinCorners(walls: { run: Run; part: Pick<Part, "members" | "feet" | "turns">; at: P3 }[], deepen = false): Set<unknown> {
  const ends: End[] = [];
  /** The left ends by the square metre that they are in. */
  const starts = new Map<string, End[]>();
  for (const { run, at: origin } of walls) {
    const { foot, from, to, long, shop, low, top } = run;
    if (!foot.length) continue;
    // Around a corner that is cut off, a shop goes on as well, although the short wall has no room for it.
    const [left, right] = [from < MEET, to > long - MEET];
    const passed = !shop && left && right && long < NARROWEST && top - low > 2.6;
    if (!shop && !passed) continue;
    const pair = ([0, 1] as const).map((end): End => {
      const [ax, ay, bx, by] = end ? foot.slice(-6) : foot;
      const wide = hypot(bx - ax, by - ay) || 1;
      return { run, end, origin, x: (end ? bx : ax) + origin[0], y: (end ? by : ay) + origin[1], ux: (bx - ax) / wide, uy: (by - ay) / wide };
    });
    [pair[0].other, pair[1].other] = [pair[1], pair[0]];
    if (passed || baysOf(run, "shop").length === 1) join(pair[0], pair[1]);
    if (left) {
      const key = `${Math.floor(pair[0].x)},${Math.floor(pair[0].y)}`;
      starts.set(key, [...(starts.get(key) ?? []), pair[0]]);
      ends.push(pair[0]);
    }
    if (right) ends.push(pair[1]);
  }
  for (const a of ends) {
    if (!a.end) continue;
    for (const i of [-1, 0, 1])
      for (const j of [-1, 0, 1])
        for (const b of starts.get(`${Math.floor(a.x) + i},${Math.floor(a.y) + j}`) ?? [])
          // At a corner that sticks out, the way around the house turns to the left.
          if (b.run !== a.run && hypot(b.x - a.x, b.y - a.y) < MEET && a.ux * b.uy - a.uy * b.ux > 0 && a.ux * b.ux + a.uy * b.uy < ONWARD) {
            join(a, b);
            a.meets ??= b;
            b.meets ??= a;
          }
  }
  const numbers = new Map<End, { runs: Set<Run>; number: number }>();
  for (const end of ends) {
    if (!end.run.shop) continue;
    const group = numbers.get(lastOf(end)) ?? { runs: new Set(), number: 0 };
    group.runs.add(end.run);
    group.number = Math.max(group.number, cornerOf(end.run, end.end));
    numbers.set(lastOf(end), group);
  }
  const corners = new Map<Run, Run["corners"]>();
  for (const end of ends) {
    const group = numbers.get(lastOf(end));
    if (!end.run.shop || group!.runs.size < 2) continue;
    if (!corners.has(end.run)) corners.set(end.run, [undefined, undefined]);
    corners.get(end.run)![end.end] = { shop: group!.number, beyond: beyond(end) };
  }
  const changed = new Set<unknown>();
  const ground = Math.min(...walls.map(({ run, at }) => run.low + at[2]));
  const numbersFor = ({ corners: [left, right], slants }: Pick<Run, "corners" | "slants">) => [
    (left?.shop ?? 0) + (slants ? MARK : 0),
    (right?.shop ?? 0) * 2,
    ...[left, right].map((turn) => (turn ? turn.beyond.reduce((sum, metres, i) => sum + (Math.round(metres / AWAY) + 128) * 256 ** i, 0) : 0)),
  ];
  for (const { run, part, at } of walls) {
    const next: Pick<Run, "corners" | "slants"> = { slants: run.slants, corners: corners.get(run) ?? [undefined, undefined] };
    const deep = deepen && run.low + at[2] < ground + 0.3;
    const [old, fresh] = [numbersFor(run), numbersFor(next)];
    if (deep === run.deep && fresh.every((n, i) => n === old[i])) continue;
    Object.assign(run, { corners: next.corners, deep });
    for (let i = run.first; i < run.first + run.count; i++) {
      const point = part.members[i] * 4;
      part.turns.set(fresh, point);
      if (deep) part.turns[point + 1] += part.feet[i];
    }
    changed.add(part);
  }
  return changed;
}

/** Where there is no wall at the street, because only the upper floors go on. */
function gapsOf({ foot, long }: Run): Stretch[] {
  const gaps: Stretch[] = [];
  let at = 0;
  for (let i = 0; i <= foot.length; i += 6) {
    const [from, to] = i < foot.length ? [foot[i + 4], foot[i + 5]] : [long, long];
    if (from > at + 0.3) gaps.push([at, from]);
    at = Math.max(at, to);
  }
  return gaps;
}

/** The longest part of a wall that nothing covers, or an empty one. */
function longest(covered: Stretch[], long: number): Stretch {
  covered.sort((a, b) => a[0] - b[0]);
  let best: Stretch = [0, 0];
  let free = 0;
  for (const [from, to] of [...covered, [long, long] as const]) {
    if (from - free > best[1] - best[0]) best = [free, from];
    free = Math.max(free, to);
  }
  return best;
}

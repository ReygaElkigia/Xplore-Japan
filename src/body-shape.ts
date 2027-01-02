import { type P2, type P3, type Span, toGlb } from "./mesh";
import { hypot } from "./shapes";
import { cross, minus } from "./shell";

/** What the body is made of. The numbers are read by the shader in body-shader.ts. */
export const Fabric = { skin: 0, cloth: 1, knit: 2, denim: 3, shoe: 4, rubber: 5, lace: 6, metal: 7, strap: 8, hair: 9 } as const;

/** The bones that move it. Those of the right side come first, and the same ones of the left side follow. */
export const Bone = { pelvis: 0, chest: 1, head: 2, thigh: 3, shin: 4, foot: 5, toes: 6, upper: 7, lower: 8, wrist: 9, hand: 10, finger: 11 } as const;
/** Bones of each side. The last 15 are three for each finger, from the thumb on. */
export const SIDE = 23;
export const BONES = 3 + 2 * SIDE;

/** Where the joints of the right side are in the model: metres ahead, to the left and up, with the arms hanging down. */
export const JOINTS = {
  waist: [-0.01, 0, 1.02],
  neck: [-0.01, 0, 1.5],
  hip: [0, -0.092, 0.92],
  knee: [0, -0.092, 0.495],
  ankle: [0, -0.092, 0.088],
  ball: [0.135, -0.1, 0.02],
  shoulder: [0, -0.19, 1.43],
  elbow: [0, -0.19, 1.135],
  wrist: [0, -0.19, 0.88],
} satisfies Record<string, P3>;

interface Finger {
  /** From the knuckle to the tip, in metres towards the fingers, towards the thumb, and out of the back of the hand. */
  joints: [P3, P3, P3, P3];
  radii: [number, number, number, number];
  /** Where the nail looks. */
  up: P3;
}
const unit = ([x, y, z]: P3): P3 => {
  const l = hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
const add = (a: P3, b: P3, k = 1): P3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const soft = (from: number, to: number, x: number) => {
  const t = clamp((x - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** A straight finger with its three bones, that points `aside` radians towards the thumb. */
function finger(knuckle: P3, aside: number, bones: [number, number, number], radii: Finger["radii"]): Finger {
  const way: P3 = unit([Math.cos(aside), Math.sin(aside), -0.05]);
  const joints = [knuckle] as P3[];
  for (const long of bones) joints.push(add(joints[joints.length - 1], way, long));
  return { joints: joints as Finger["joints"], radii, up: unit(add([0, 0, 1], way, -way[2])) };
}
const THUMB: Finger["joints"] = [[0.02, 0.02, -0.008], [0.056, 0.05, -0.015], [0.086, 0.066, -0.019], [0.108, 0.0755, -0.021]];
export const FINGERS: Finger[] = [
  { joints: THUMB, radii: [0.0145, 0.0122, 0.0115, 0.0092], up: [-0.3, 0.66, 0.69] },
  finger([0.094, 0.0265, 0.001], 0.13, [0.042, 0.0245, 0.0185], [0.0112, 0.0098, 0.0086, 0.0072]),
  finger([0.097, 0.0055, 0.0025], 0.01, [0.046, 0.0285, 0.019], [0.0114, 0.01, 0.0088, 0.0074]),
  finger([0.091, -0.0145, 0.0005], -0.13, [0.042, 0.027, 0.019], [0.0108, 0.0094, 0.0083, 0.0071]),
  finger([0.081, -0.0325, -0.004], -0.29, [0.033, 0.0195, 0.0175], [0.0095, 0.0083, 0.0073, 0.0063]),
];
{
  // The thumb looks away from the palm, at right angles to its last bone.
  const [thumb] = FINGERS;
  const way = unit(minus(thumb.joints[3], thumb.joints[2]));
  thumb.up = unit(add(thumb.up, way, -dot(thumb.up, way)));
}

/** From the hand into the model, where the right arm hangs down with its thumb ahead. */
export const handToBody = ([x, y, z]: P3): P3 => [JOINTS.wrist[0] + y, JOINTS.wrist[1] - z, JOINTS.wrist[2] - x];
export const wayToBody = ([x, y, z]: P3): P3 => [y, -z, -x];

// ---- Shapes that are given by how far each spot is from their skin, and less than 0 inside
/** A rod with round ends, from `a` to `b`. */
function rod(x: number, y: number, z: number, a: P3, b: P3, ra: number, rb: number): number {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
  const t = clamp((px * ux + py * uy + pz * uz) / (ux * ux + uy * uy + uz * uz));
  return hypot(px - ux * t, py - uy * t, pz - uz * t) - (ra + (rb - ra) * t);
}
const ball = (x: number, y: number, z: number, [a, b, c]: P3, r: number) => hypot(x - a, y - b, z - c) - r;
/** Two shapes that melt into each other over `k` metres. */
const melt = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

const PALM: [from: P3, to: P3, ra: number, rb: number][] = [
  // The bones of the back of the hand
  [[0.01, 0.013, 0.001], [0.092, 0.026, 0.0005], 0.0138, 0.0118],
  [[0.01, 0.005, 0.002], [0.095, 0.0055, 0.002], 0.0145, 0.0122],
  [[0.01, -0.005, 0.001], [0.089, -0.014, 0], 0.0142, 0.0115],
  [[0.01, -0.014, -0.001], [0.079, -0.0315, -0.004], 0.0135, 0.0102],
  // Pads of the palm: below the fingers, and at the side of the little one
  [[0.083, 0.023, -0.0075], [0.072, -0.028, -0.009], 0.0102, 0.0098],
  [[0.016, -0.017, -0.009], [0.058, -0.0285, -0.01], 0.0148, 0.0122],
];
/** Tendons on the back of the hand, and the knuckles that they run to. */
const TENDONS: [from: P3, to: P3][] = FINGERS.slice(1).map(({ joints: [[x, y, z]] }) => [[0.024, y * 0.5, 0.0125], [x - 0.004, y, z + 0.0078]]);

/** The hand, up to where the finger bones begin. */
function palm(x: number, y: number, z: number): number {
  let d = 1;
  for (const [a, b, ra, rb] of PALM) d = melt(d, rod(x, y, z, a, b, ra, rb), 0.016);
  // The ball of the thumb, and the skin between the thumb and the hand
  d = melt(d, rod(x, y, z, [0.018, 0.017, -0.01], [0.052, 0.041, -0.0145], 0.0168, 0.0135), 0.016);
  d = melt(d, rod(x, y, z, [0.05, 0.035, -0.008], [0.072, 0.033, -0.004], 0.0068, 0.0062), 0.022);
  for (const [a, b] of TENDONS) d = melt(d, rod(x, y, z, a, b, 0.0014, 0.0026), 0.012);
  for (let i = 1; i < 5; i++) {
    const [[a, b, c]] = FINGERS[i].joints;
    d = melt(d, ball(x, y, z, [a - 0.001, b, c + 0.0028], 0.0092), 0.012);
  }
  // Down the arm it gets round, and as thick as the arm.
  const s = Math.max(0, -x);
  const [w, t, end] = [0.0285 + 0.06 * s, 0.0195 + 0.082 * s, 0.04];
  const [qx, qy, qz] = [Math.max(0, x) / end, y / w, z / t];
  const k = hypot(qx, qy, qz);
  const arm = (k * (k - 1)) / Math.max(1e-4, hypot(qx / end, qy / w, qz / t));
  d = melt(d, arm, 0.016);
  return melt(d, ball(x, y, z, [-0.012, -0.019, 0.0105], 0.0092), 0.014);
}

function digit(i: number, x: number, y: number, z: number): number {
  const { joints, radii, up } = FINGERS[i];
  let d = 1;
  for (let k = 0; k < 3; k++) {
    d = Math.min(d, rod(x, y, z, joints[k], joints[k + 1], radii[k] * (k ? 0.985 : 1), radii[k + 1]));
  }
  // The pad below the tip
  const pad = add(add(joints[2], minus(joints[3], joints[2]), 0.62), up, -radii[3] * 0.32);
  return melt(d, ball(x, y, z, pad, radii[3] * 0.98), 0.005);
}

function hand(x: number, y: number, z: number): number {
  let d = palm(x, y, z);
  let fingers = 1;
  for (let i = 1; i < 5; i++) fingers = melt(fingers, digit(i, x, y, z), 0.0025);
  d = melt(d, fingers, 0.0085);
  return melt(d, digit(0, x, y, z), 0.013);
}

type Field = (x: number, y: number, z: number) => number;
const EPS = 4e-4;
const steep = (field: Field, [x, y, z]: P3) =>
  [field(x + EPS, y, z) - field(x - EPS, y, z), field(x, y + EPS, z) - field(x, y - EPS, z), field(x, y, z + EPS) - field(x, y, z - EPS)].map((v) => v / (2 * EPS)) as P3;
const slope = (field: Field, p: P3) => unit(steep(field, p));

/** The skin of a shape between two corners of a box: a point in each cell that it goes through, moved right onto it. */
function skinOf(field: Field, low: P3, high: P3, cell: number): { points: P3[]; corners: number[] } {
  const [nx, ny, nz] = [0, 1, 2].map((k) => Math.ceil((high[k] - low[k]) / cell) + 1);
  const values = new Float32Array(nx * ny * nz);
  const id = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  // Far from the skin one value does for a whole block.
  const B = 4;
  for (let k = 0; k < nz; k += B)
    for (let j = 0; j < ny; j += B)
      for (let i = 0; i < nx; i += B) {
        const middle = field(low[0] + (i + 1.5) * cell, low[1] + (j + 1.5) * cell, low[2] + (k + 1.5) * cell);
        const far = Math.abs(middle) > B * cell * 1.25;
        for (let c = k; c < Math.min(nz, k + B); c++)
          for (let b = j; b < Math.min(ny, j + B); b++)
            for (let a = i; a < Math.min(nx, i + B); a++) values[id(a, b, c)] = far ? middle : field(low[0] + a * cell, low[1] + b * cell, low[2] + c * cell);
      }
  const points: P3[] = [];
  const corners: number[] = [];
  const cells = new Int32Array(nx * ny * nz).fill(-1);
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let [x, y, z, n] = [0, 0, 0, 0];
        for (let c = 0; c < 8; c++) {
          const a: P3 = [c & 1, (c >> 1) & 1, c >> 2];
          for (let axis = 0; axis < 3; axis++) {
            if (a[axis]) continue;
            const b: P3 = [...a];
            b[axis] = 1;
            const [u, v] = [values[id(i + a[0], j + a[1], k + a[2])], values[id(i + b[0], j + b[1], k + b[2])]];
            if (u < 0 === v < 0) continue;
            const t = u / (u - v);
            x += a[0] + (b[0] - a[0]) * t;
            y += a[1] + (b[1] - a[1]) * t;
            z += a[2] + (b[2] - a[2]) * t;
            n++;
          }
        }
        if (!n) continue;
        let p: P3 = [low[0] + (i + x / n) * cell, low[1] + (j + y / n) * cell, low[2] + (k + z / n) * cell];
        p = add(p, slope(field, p), -field(...p));
        cells[id(i, j, k)] = points.push(p) - 1;
      }
  const quad = (a: number, b: number, c: number, d: number) => {
    if (a >= 0 && b >= 0 && c >= 0 && d >= 0) corners.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const inside = values[id(i, j, k)] < 0;
        if (inside !== values[id(i + 1, j, k)] < 0) quad(cells[id(i, j - 1, k - 1)], cells[id(i, j, k - 1)], cells[id(i, j, k)], cells[id(i, j - 1, k)]);
        if (inside !== values[id(i, j + 1, k)] < 0) quad(cells[id(i - 1, j, k - 1)], cells[id(i, j, k - 1)], cells[id(i, j, k)], cells[id(i - 1, j, k)]);
        if (inside !== values[id(i, j, k + 1)] < 0) quad(cells[id(i - 1, j - 1, k)], cells[id(i, j - 1, k)], cells[id(i, j, k)], cells[id(i - 1, j, k)]);
      }
  return { points, corners };
}

// ---- The model
/** What moves a corner: two bones, and how much of it the second one has. The skin at the thumb also stays with the hand by some share. */
type Hold = [first: number, second: number, share: number, stays?: number];
interface Corner {
  at: P3;
  bones: Hold;
  /** Which way more of it stays with the hand, by the metre. */
  pull?: P3;
  stuff: number;
  /** Metres around and along it, for the weave. */
  spot?: P2;
  /** How much light gets there, 0 to 1. */
  open?: number;
  /** On a hand: how far along the finger, with 0, 1 and 2 at its joints and 3 at its tip, across it, and out of its back. */
  mark?: P3;
  /** Which finger, or something else for the shader. */
  extra?: number;
  normal?: P3;
}

/** The corners and triangles of all parts of the body. */
export class Figure {
  readonly points: number[] = [];
  readonly normals: number[] = [];
  readonly spots: number[] = [];
  readonly stuffs: number[] = [];
  readonly holds: number[] = [];
  readonly pulls: number[] = [];
  readonly marks: number[] = [];
  readonly corners: number[] = [];
  /** Where each part starts and ends in `corners`. Those that are there twice have the right one first. */
  readonly parts: Record<string, Span> = {};

  part(name: string, make: () => void, twice = true): void {
    const [from, start] = [this.points.length / 3, this.corners.length];
    make();
    if (twice) this.mirror(from, start);
    this.parts[name] = [start, this.corners.length - start];
  }

  add({ at, normal = [0, 0, 1], bones, pull = [0, 0, 0], stuff, spot = [0, 0], open = 1, mark = [-9, 0, 0], extra = 0 }: Corner): number {
    this.points.push(...at);
    this.normals.push(...unit(normal));
    this.spots.push(...spot, open, extra);
    this.stuffs.push(stuff);
    const [first, second, share, stays = 0] = bones;
    this.holds.push(first, second, share, stays);
    this.pulls.push(...pull);
    this.marks.push(...mark);
    return this.points.length / 3 - 1;
  }

  /** The same once more for the left side. */
  private mirror(from: number, start: number): void {
    const end = this.points.length / 3;
    const other = (bone: number) => (bone > 2 ? bone + SIDE : bone);
    for (let i = from; i < end; i++) {
      this.points.push(this.points[i * 3], -this.points[i * 3 + 1], this.points[i * 3 + 2]);
      this.normals.push(this.normals[i * 3], -this.normals[i * 3 + 1], this.normals[i * 3 + 2]);
      this.spots.push(...this.spots.slice(i * 4, i * 4 + 4));
      this.stuffs.push(this.stuffs[i]);
      this.holds.push(other(this.holds[i * 4]), other(this.holds[i * 4 + 1]), this.holds[i * 4 + 2], this.holds[i * 4 + 3]);
      this.pulls.push(this.pulls[i * 3], -this.pulls[i * 3 + 1], this.pulls[i * 3 + 2]);
      this.marks.push(...this.marks.slice(i * 3, i * 3 + 3));
    }
    const last = this.corners.length;
    for (let i = start; i < last; i++) this.corners.push(this.corners[i] + end - from);
  }

  /** Everything once more with far fewer triangles, which is enough for a shadow: all corners in a small cube that look the same way become one. `skin` and `cloth` are how large the cubes are for these. */
  coarse(name: string, skin: number, cloth: number): void {
    const { points, normals, corners, stuffs, parts } = this;
    const all = (this.finest ??= corners.length);
    const groups = new Map<string, number[]>();
    for (let i = 0; i < stuffs.length; i++) {
      const size = stuffs[i] === Fabric.skin ? skin : cloth;
      const at = [0, 1, 2].map((k) => `${Math.floor(points[i * 3 + k] / size)}${normals[i * 3 + k] < 0 ? "-" : "+"}`).join() + size;
      const group = groups.get(at);
      if (group) group.push(i);
      else groups.set(at, [i]);
    }
    const one = new Int32Array(stuffs.length);
    for (const group of groups.values()) {
      const middle = [0, 1, 2].map((k) => group.reduce((sum, i) => sum + points[i * 3 + k], 0) / group.length);
      const off = (i: number) => hypot(...(middle.map((v, k) => points[i * 3 + k] - v) as P3));
      const best = group.reduce((a, b) => (off(b) < off(a) ? b : a));
      for (const i of group) one[i] = best;
    }
    const start = corners.length;
    const seen = new Set<string>();
    for (let i = 0; i < all; i += 3) {
      const [a, b, c] = [one[corners[i]], one[corners[i + 1]], one[corners[i + 2]]];
      const key = [a, b, c].sort((p, q) => p - q).join();
      if (a === b || b === c || a === c || seen.has(key)) continue;
      seen.add(key);
      corners.push(a, b, c);
    }
    parts[name] = [start, corners.length - start];
  }
  private finest?: number;

  /** A skin over `rows` rings of `sides` corners, or over open rows. */
  loft(rows: number, sides: number, at: (row: number, side: number) => Corner, open = false): void {
    const width = open ? sides : sides + 1;
    const ring = Array.from({ length: rows }, (_, i) => Array.from({ length: width }, (_, k) => at(i, k)));
    const wrap = (k: number) => (open ? clamp(k, 0, width - 1) : (k + sides) % sides);
    const ids = ring.map((row, i) =>
      row.map((corner, k) => {
        const around = minus(row[wrap(k + 1)].at, row[wrap(k - 1)].at);
        const along = minus(ring[Math.min(rows - 1, i + 1)][k].at, ring[Math.max(0, i - 1)][k].at);
        return this.add({ normal: cross(around, along), ...corner });
      }),
    );
    for (let i = 0; i < rows - 1; i++) for (let k = 0; k < width - 1; k++) this.corners.push(ids[i][k], ids[i][k + 1], ids[i + 1][k + 1], ids[i][k], ids[i + 1][k + 1], ids[i + 1][k]);
  }

  /** The model as a glTF file. */
  toFile(): Blob {
    const reach = 2.5;
    return toGlb(
      {
        POSITION: [3, new Float32Array(this.points)],
        NORMAL: [3, new Float32Array(this.normals)],
        _LOOK: [4, new Float32Array(this.spots)],
        _STUFF: [1, new Float32Array(this.stuffs)],
        _HOLD: [4, new Float32Array(this.holds)],
        _PULL: [3, new Float32Array(this.pulls)],
        _MARK: [3, new Float32Array(this.marks)],
      },
      this.corners,
      { min: [-reach, -reach, -reach], max: [reach, reach, reach] },
    );
  }
}

/** A smooth line through points, given with rising or falling first numbers. */
function curve(points: number[][], which = 1): (x: number) => number {
  const list = points[0][0] < points[points.length - 1][0] ? points : [...points].reverse();
  const slopeAt = (i: number) => {
    const [a, b] = [list[Math.max(0, i - 1)], list[Math.min(list.length - 1, i + 1)]];
    return (b[which] - a[which]) / (b[0] - a[0]);
  };
  return (x) => {
    const i = clamp(list.findIndex(([at]) => at > x) - 1, 0, list.length - 2);
    if (x >= list[list.length - 1][0]) return list[list.length - 1][which];
    if (x <= list[0][0]) return list[0][which];
    const [a, b] = [list[i], list[i + 1]];
    const long = b[0] - a[0];
    const t = (x - a[0]) / long;
    const [t2, t3] = [t * t, t * t * t];
    return a[which] * (2 * t3 - 3 * t2 + 1) + b[which] * (3 * t2 - 2 * t3) + long * (slopeAt(i) * (t3 - 2 * t2 + t) + slopeAt(i + 1) * (t3 - t2));
  };
}

const scatter = (x: number, y: number, z: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Soft noise from 0 to 1. */
function noise(x: number, y: number, z: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [u, v, w] = [x - i, y - j, z - k].map((t) => t * t * (3 - 2 * t));
  let sum = 0;
  for (let c = 0; c < 8; c++) sum += scatter(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2)) * (c & 1 ? u : 1 - u) * (c & 2 ? v : 1 - v) * (c & 4 ? w : 1 - w);
  return sum;
}
/** Folds of cloth around a limb, from 0 in a sharp valley to 1 on a round ridge. `s` counts them along it, `a` goes around. */
function folds(s: number, a: number, seed: number): number {
  const [c, d] = [Math.cos(a), Math.sin(a)];
  // They lean to one side, wander, split and end, unlike the rings of a hose.
  const lean = 0.8 * Math.sin(a + seed * 2.1) + 1.7 * noise(c * 1.1 + seed, d * 1.1, s * 0.4);
  const valley = (often: number, wide: number) => Math.min(1, 2.6 * Math.abs(2 * noise(c * wide + often + seed, d * wide - seed, (s + lean) * often) - 1)) ** 0.65;
  const big = valley(0.62, 0.95);
  return big * (0.72 + 0.28 * valley(1.35, 1.7));
}

const TAU = Math.PI * 2;
const right = (bone: keyof typeof Bone) => Bone[bone];

/**
 * How much of a spot at the thumb stays with the hand. The skin between them goes along with both, or it would tear when
 * the thumb closes around something.
 */
const stays = (x: number, y: number, z: number): number =>
  1 - soft(0.02, 0.054, x) * soft(0, 0.02, Math.min(digit(1, x, y, z), ...PALM.slice(0, 4).map(([a, b, ra, rb]) => rod(x, y, z, a, b, ra, rb))) - digit(0, x, y, z));

/** Which finger a spot of the hand belongs to, and where on it that is. */
function onFinger(p: P3): { finger: number; bones: Hold; mark: P3 } {
  let [best, near] = [0, Infinity];
  for (let i = 0; i < 5; i++) {
    const d = digit(i, ...p);
    if (d < near) [best, near] = [i, d];
  }
  const { joints, radii, up } = FINGERS[best];
  let [bone, off, along] = [0, Infinity, 0];
  for (let k = 0; k < 3; k++) {
    const way = minus(joints[k + 1], joints[k]);
    const t = dot(minus(p, joints[k]), way) / dot(way, way);
    const spot = add(joints[k], way, clamp(t));
    const d = hypot(...minus(p, spot));
    if (d < off) [bone, off, along] = [k, d, k + (k === 2 ? Math.max(0, t) : k ? clamp(t) : Math.min(1, t))];
  }
  const way = unit(minus(joints[bone + 1], joints[bone]));
  const side = cross(up, way);
  const rel = minus(p, joints[bone]);
  const r = radii[Math.min(3, bone + 1)];
  const first = Bone.finger + best * 3;
  // The skin of the palm follows the fingers for a little.
  const bones: Hold =
    best && along < 0.22 ? [Bone.hand, first, soft(-0.22, 0.22, along)]
    : along < 1.5 ? [first, first + 1, soft(0.8, 1.2, along)]
    : [first + 1, first + 2, soft(1.76, 2.24, along)];
  if (!best) bones[3] = stays(...p);
  return { finger: best, bones, mark: [along, dot(rel, side) / r, dot(rel, up) / r] };
}

/** How much of the sky a spot sees past the shape around it. */
function openness(field: Field, p: P3, n: P3): number {
  let dark = 0;
  for (const [d, share] of [[0.004, 0.9], [0.009, 0.6], [0.018, 0.4]]) dark += (share * Math.max(0, d - field(...add(p, n, d)))) / d;
  return clamp(1 - dark * 0.62, 0.15);
}

function makeHand(figure: Figure, armTo: number): void {
  const { points, corners } = skinOf(hand, [-armTo, -0.066, -0.05], [0.198, 0.094, 0.034], 0.0029);
  const first = figure.points.length / 3;
  for (const p of points) {
    const normal = slope(hand, p);
    const { finger: i, bones, mark } = onFinger(p);
    const pull: P3 = bones[3] ? wayToBody(steep(stays, p)) : [0, 0, 0];
    // Back in the palm and the wrist, the hand and the arm take over.
    const wristy: Hold | undefined = p[0] < 0.02 ? [Bone.wrist, Bone.hand, soft(-0.024, 0.02, p[0])] : undefined;
    figure.add({ at: handToBody(p), normal: wayToBody(normal), bones: wristy ?? bones, pull, stuff: Fabric.skin, spot: [p[1], p[0]], open: openness(hand, p, normal), mark, extra: i });
  }
  figure.corners.push(...corners.map((c) => c + first));
}

/** Holds of something that hangs on an arm, at a height in the model. */
const alongArm = (z: number): Hold =>
  z > 1.33 ? [Bone.chest, right("upper"), 0.55 + 0.45 * soft(1.46, 1.36, z)] : z > 1.06 ? [right("upper"), right("lower"), soft(1.185, 1.085, z)] : [right("lower"), right("wrist"), soft(1.06, 0.9, z)];

function makeSleeve(figure: Figure): void {
  const [sx, sy] = JOINTS.shoulder;
  const radius = curve([[1.476, 0.004], [1.47, 0.028], [1.45, 0.048], [1.41, 0.061], [1.34, 0.064], [1.24, 0.06], [1.135, 0.056], [1.04, 0.053], [0.965, 0.0485], [0.948, 0.0475]]);
  const rows = 104;
  figure.loft(rows, 40, (row, side) => {
    const z = 1.476 - (1.476 - 0.944) * (row / (rows - 1)) ** 0.94;
    const a = (side / 40) * TAU;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    // It gathers in the crook of the elbow and above the cuff.
    const elbow = Math.exp(-(((z - 1.135) / 0.06) ** 2)) * (0.6 + 0.4 * c);
    const cuff = soft(1.05, 0.965, z);
    const deep = 0.0036 + 0.005 * elbow + 0.0058 * cuff * soft(0.944, 0.956, z);
    const f = folds((1.4 - z) * (27 + 16 * cuff), a, 3.1);
    const r = radius(z) + deep * (f - 0.6) + 0.009 * (noise(c * 1.3 + 5, s * 1.3, z * 8) - 0.5);
    return { at: [sx + r * c * 1.04 - 0.002, sy + 0.018 * soft(1.34, 1.47, z) + r * s * 0.97, z], bones: alongArm(z), stuff: Fabric.cloth, spot: [a * 0.052, z], open: 0.5 + 0.5 * Math.min(1, f * 1.3) };
  });
  // The cuff is knitted, and turns in at its end.
  const cuff = curve([[0, 0.043], [0.1, 0.0405], [0.3, 0.0385], [0.75, 0.0365], [0.93, 0.0355], [0.98, 0.034], [1, 0.0305]]);
  figure.loft(24, 40, (row, side) => {
    const t = row / 23;
    const a = (side / 40) * TAU;
    const z = 0.958 - 0.066 * Math.min(1, t * 1.06);
    const r = cuff(t);
    return { at: [sx + r * Math.cos(a) * 1.05, sy + r * Math.sin(a) * 0.93, z], bones: alongArm(z), stuff: Fabric.knit, spot: [a * 0.04, z], open: t > 0.97 ? 0.2 : t < 0.12 ? 0.55 : 1 };
  });
}

/** How far the jacket reaches to the side, ahead and back at a height. */
const TRUNK = [
  [0.872, 0.158, 0.112, 0.128], [0.88, 0.171, 0.123, 0.14], [0.93, 0.176, 0.128, 0.146], [0.945, 0.178, 0.131, 0.147], [0.99, 0.178, 0.134, 0.136], [1.08, 0.172, 0.13, 0.12],
  [1.2, 0.181, 0.132, 0.126], [1.3, 0.19, 0.129, 0.133], [1.38, 0.19, 0.112, 0.13], [1.43, 0.176, 0.088, 0.116], [1.465, 0.135, 0.07, 0.094], [1.495, 0.079, 0.062, 0.074], [1.53, 0.07, 0.062, 0.07],
];
const trunk = { wide: curve(TRUNK, 1), front: curve(TRUNK, 2), back: curve(TRUNK, 3) };
/** The spot on the jacket in some direction, with 0 ahead, at a height. */
function onTrunk(a: number, z: number, more = 0): P3 {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const deep = c > 0 ? trunk.front(z) : trunk.back(z);
  // Rounder than a box, and more like one than an egg.
  const k = (Math.abs(c) ** 2.5 + Math.abs(s) ** 2.5) ** (-1 / 2.5);
  return [-0.012 + (deep + more) * c * k, (trunk.wide(z) + more) * s * k, z];
}
const alongTrunk = (z: number): Hold => [Bone.pelvis, Bone.chest, soft(0.95, 1.2, z)];
/** The hem goes along with the thighs, or they would come through it. */
const alongHem = ([x, y, z]: P3): Hold => (z > 0.95 ? alongTrunk(z) : [Bone.pelvis, right("thigh") + (y > 0 ? SIDE : 0), 0.62 * soft(0.95, 0.88, z) * soft(0.015, 0.09, Math.abs(y)) * soft(-0.1, 0.05, x)]);

function makeTrunk(figure: Figure): void {
  const rows = 84;
  figure.loft(rows, 88, (row, side) => {
    const z = 0.94 + (1.53 - 0.94) * (row / (rows - 1));
    const a = (side / 88) * TAU;
    const waist = Math.exp(-(((z - 0.985) / 0.05) ** 2));
    const f = folds((1.6 - z) * 15 + 0.8 * Math.abs(Math.sin(a)), a, 8.3);
    // Along the zip it is stiff.
    const zip = 1 - 0.8 * Math.exp(-((a > Math.PI ? a - TAU : a) ** 2) / 0.02);
    const deep = (0.005 + 0.007 * waist) * zip * soft(1.5, 1.4, z);
    const at = onTrunk(a, z, deep * (f - 0.6));
    return { at, bones: alongHem(at), stuff: Fabric.cloth, spot: [a > Math.PI ? a - TAU : a, z], open: 0.55 + 0.45 * Math.min(1, f * 1.35), extra: 1 };
  });
  figure.loft(20, 88, (row, side) => {
    const t = row / 19;
    const z = 0.952 - 0.078 * Math.min(1, t * 1.05);
    const a = (side / 88) * TAU;
    const at = onTrunk(a, z, t > 0.95 ? -0.012 : 0);
    return { at, bones: alongHem(at), stuff: Fabric.knit, spot: [a * 0.15, z], open: t > 0.95 ? 0.2 : t < 0.12 ? 0.5 : 1 };
  });
  // The zip, with its slider at the top
  figure.loft(40, 5, (row, k) => {
    const z = 0.878 + (1.525 - 0.878) * (row / 39);
    const at = onTrunk((k - 2) * 0.017, z, 0.0035 - 0.0012 * Math.abs(k - 2));
    return { at, bones: alongHem(at), stuff: Fabric.metal, spot: [k - 2, z], extra: 1 };
  }, true);
}

/** Straps of a backpack, and the bag itself, which others see, and the sun. */
function makeStraps(figure: Figure): void {
  const path: [side: number, z: number][] = [[1.75, 1.478], [1.3, 1.468], [0.98, 1.43], [0.86, 1.37], [0.84, 1.29], [0.9, 1.21], [1.06, 1.14], [1.36, 1.08], [1.75, 1.05]];
  const [side, high] = [curve(path.map(([a], i) => [i, a])), curve(path.map(([, z], i) => [i, z]))];
  const rows = 40;
  figure.loft(rows, 10, (row, k) => {
    const t = (row / (rows - 1)) * (path.length - 1);
    const middle = onTrunk(-side(t), high(t), 0.012);
    const [a, b] = [onTrunk(-side(Math.max(0, t - 0.1)), high(Math.max(0, t - 0.1)), 0.012), onTrunk(-side(Math.min(8, t + 0.1)), high(Math.min(8, t + 0.1)), 0.012)];
    const way = unit(minus(b, a));
    const out = unit([middle[0] + 0.012, middle[1] * 0.45, high(t) > 1.4 ? 0.09 : 0]);
    const across = unit(cross(out, way));
    const u = (k / 10) * TAU;
    // Padded at the top, a flat band further down
    const wide = 0.026 - 0.011 * soft(5.3, 6.4, t);
    const thick = 0.0075 - 0.0052 * soft(5.3, 6.4, t);
    const flat = Math.sign(Math.cos(u)) * Math.abs(Math.cos(u)) ** 0.5;
    return { at: add(add(middle, across, flat * wide), out, Math.sin(u) * thick), bones: alongTrunk(middle[2]), stuff: Fabric.strap, spot: [flat * wide, t * 0.075], open: Math.sin(u) < -0.3 ? 0.4 : 1 };
  });
}
function makeBag(figure: Figure): void {
  figure.loft(14, 20, (row, k) => {
    // A box with round edges, a little rounder at its top
    const t = 0.5 - 0.5 * Math.cos((Math.PI * row) / 13);
    const a = (k / 20) * TAU;
    const round = (1 - Math.abs(2 * t - 1) ** (t > 0.5 ? 5 : 9)) ** 0.25;
    const shape = (Math.abs(Math.cos(a)) ** 6 + Math.abs(Math.sin(a)) ** 6) ** (-1 / 6);
    return { at: [-0.225 + 0.085 * round * Math.cos(a) * shape, 0.145 * round * Math.sin(a) * shape, 0.99 + 0.47 * t], bones: [Bone.chest, Bone.chest, 0], stuff: Fabric.strap };
  });
}

function makeLeg(figure: Figure): void {
  const [, y0] = JOINTS.hip;
  const shape = [
    [1.0, 0.076, 0.098, -0.012], [0.92, 0.083, 0.104, -0.01], [0.86, 0.09, 0.102, -0.002], [0.8, 0.09, 0.098, 0.005], [0.7, 0.08, 0.088, 0.008], [0.58, 0.069, 0.075, 0.008], [0.495, 0.064, 0.07, 0.006], [0.4, 0.062, 0.069, -0.008],
    [0.28, 0.059, 0.064, -0.012], [0.16, 0.057, 0.061, -0.004], [0.085, 0.058, 0.066, 0.004], [0.05, 0.0575, 0.067, 0.006],
  ];
  const [wide, deep, ahead] = [curve(shape, 1), curve(shape, 2), curve(shape, 3)];
  const rows = 108;
  figure.loft(rows, 36, (row, side) => {
    const t = row / (rows - 1);
    // The hem turns in.
    const z = t > 0.985 ? 0.046 : 1.0 - 0.956 * Math.min(1, t / 0.985);
    const a = (side / 36) * TAU;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const knee = Math.exp(-(((z - 0.49) / 0.075) ** 2)) * (0.75 - 0.35 * c);
    const hem = soft(0.27, 0.12, z) * soft(0.044, 0.06, z);
    const f = folds((1 - z) * (17 + 9 * hem), a, 5.7);
    const r = (0.0034 + 0.005 * knee + 0.0075 * hem) * (f - 0.6) + 0.007 * (noise(c + 3, s, z * 6) - 0.5) + (t > 0.985 ? -0.012 : 0);
    const bones: Hold = z > 0.7 ? [Bone.pelvis, right("thigh"), soft(1.0, 0.86, z + 0.03 * c)] : z > 0.3 ? [right("thigh"), right("shin"), soft(0.565, 0.425, z)] : [right("shin"), right("foot"), 0.3 * soft(0.14, 0.05, z)];
    return { at: [ahead(z) + (deep(z) + r) * c, y0 + 0.022 * soft(0.8, 0.96, z) + (wide(z) + r) * s, z], bones, stuff: Fabric.denim, spot: [a, z], open: (0.5 + 0.5 * Math.min(1, f * 1.35)) * (0.45 + 0.55 * soft(0.9, 0.72, z)) * (t > 0.985 ? 0.2 : 1) };
  });
}

/** Half the width of the sole and how far its middle is to the outside, and how high the shoe is, from the heel to the toes. */
const SHOE = [
  [-0.078, 0.004, 0, 0.066], [-0.074, 0.02, 0, 0.082], [-0.06, 0.032, 0, 0.099], [-0.03, 0.0365, 0, 0.108], [0, 0.036, 0.001, 0.112], [0.03, 0.037, 0.003, 0.104], [0.06, 0.041, 0.006, 0.089],
  [0.1, 0.047, 0.008, 0.073], [0.14, 0.0485, 0.006, 0.063], [0.17, 0.044, 0.002, 0.057], [0.19, 0.034, -0.002, 0.05], [0.203, 0.018, -0.005, 0.04], [0.207, 0.003, -0.006, 0.032],
];
const shoe = { wide: curve(SHOE, 1), aside: curve(SHOE, 2), high: curve(SHOE, 3) };
/** The toes of a shoe point up a little. */
const spring = (x: number) => 0.016 * soft(0.1, 0.21, x) ** 1.5;
const alongFoot = (x: number): Hold => [right("foot"), right("toes"), soft(0.1, 0.165, x)];
/** A spot on the upper of the shoe: `u` goes over it from -1 on the outside to 1. */
function onShoe(x: number, u: number, more = 0): P3 {
  const a = (u * Math.PI) / 2;
  const low = 0.022;
  const [s, c] = [Math.sin(a), Math.cos(a)];
  const w = shoe.wide(x) * 0.965 + more;
  const h = shoe.high(x) - low + more;
  return [x, JOINTS.ankle[1] - shoe.aside(x) + w * Math.sign(s) * Math.abs(s) ** 0.86, spring(x) + low + h * c ** (0.62 + 0.25 * soft(0.02, 0.12, x))];
}

function makeShoe(figure: Figure): void {
  const rows = 46;
  const along = (row: number, n: number) => -0.078 + 0.285 * (0.5 - 0.5 * Math.cos((Math.PI * row) / (n - 1)));
  figure.loft(rows, 29, (row, k) => {
    const x = along(row, rows);
    const u = (k / 28) * 2 - 1;
    return { at: onShoe(x, u), bones: alongFoot(x), stuff: Fabric.shoe, spot: [u, x], open: 0.55 + 0.45 * soft(1, 0.8, Math.abs(u)) };
  }, true);
  // The sole: up at the edge, out a little, and down
  const edge: [out: number, z: number][] = [[-0.006, 0.0335], [-0.0005, 0.034], [0.0035, 0.032], [0.0052, 0.026], [0.0055, 0.014], [0.0045, 0.005], [0.001, 0.0005], [-0.012, 0], [-0.03, 0]];
  figure.loft(edge.length, 72, (row, k) => {
    const t = k / 72;
    const [out, z] = edge[row];
    // Around the outline, from the heel along the outside to the toes and back
    const x = t < 0.5 ? along(t * 2 * (rows - 1), rows) : along((2 - 2 * t) * (rows - 1), rows);
    const s = t < 0.5 ? -1 : 1;
    const w = Math.max(0, shoe.wide(x) + out);
    const end = x < -0.05 ? -soft(-0.05, -0.078, x) : soft(0.16, 0.207, x);
    return { at: [x + end * out, JOINTS.ankle[1] - shoe.aside(x) + s * w, z + spring(x) * (row > 5 ? 1 : 0.9)], bones: alongFoot(x), stuff: Fabric.rubber, spot: [t, z], open: z < 0.004 ? 0.35 : 0.85 };
  });
  // Laces, from one side of the tongue to the other
  const tube = (rowsOf: number, thick: number, path: (t: number) => P3) =>
    figure.loft(rowsOf, 7, (row, k) => {
      const t = row / (rowsOf - 1);
      const [p, q] = [path(Math.max(0, t - 0.02)), path(Math.min(1, t + 0.02))];
      const way = unit(minus(q, p));
      const side = unit(cross(way, [0, 0, 1]));
      const up = cross(side, way);
      const a = (k / 7) * TAU;
      const at = add(add(path(t), side, Math.cos(a) * thick * 1.5), up, Math.sin(a) * thick * 0.8);
      return { at, bones: alongFoot(at[0]), stuff: Fabric.lace, spot: [t, a] };
    });
  for (let i = 0; i < 6; i++) {
    const x = 0.034 + i * 0.0145;
    tube(12, 0.0021, (t) => onShoe(x + 0.004 * Math.sin((t - 0.5) * 3 + i), (t * 2 - 1) * 0.37, 0.0022 + 0.0014 * Math.sin(Math.PI * t)));
  }
  for (const s of [-1, 1]) {
    tube(18, 0.0019, (t) => {
      const [x, y, z] = onShoe(0.03 + 0.006 * Math.sin(t * Math.PI), 0, 0.005);
      const a = t * TAU;
      return [x + 0.013 * (1 - Math.cos(a)) * 0.8 - 0.002, y + s * (0.004 + 0.019 * Math.sin(a / 2) + 0.006 * Math.sin(a)), z - 0.007 * Math.sin(a / 2)];
    });
    tube(10, 0.0018, (t) => {
      const [x, y, z] = onShoe(0.033 + 0.03 * t, s * 0.42 * t, 0.004 + 0.002 * Math.sin(t * 6));
      return [x, y, z];
    });
  }
}

/** Only for the shadow: nobody sees their own head. */
function makeHead(figure: Figure): void {
  figure.loft(14, 16, (row, k) => {
    const t = (row / 13) * Math.PI;
    const a = (k / 16) * TAU;
    const r = Math.sin(t);
    return { at: [0.01 + 0.1 * r * Math.cos(a), 0.082 * r * Math.sin(a), 1.665 - 0.125 * Math.cos(t)], bones: [Bone.head, Bone.head, 0], stuff: Fabric.hair };
  });
}

/** Makes the body of the player: jeans, sneakers, a jacket with a backpack over it, and the hands. */
export function makeBody(): Figure {
  const figure = new Figure();
  figure.part("hands", () => makeHand(figure, 0.075));
  figure.part("sleeves", () => makeSleeve(figure));
  figure.part("trunk", () => makeTrunk(figure), false);
  figure.part("straps", () => makeStraps(figure));
  figure.part("legs", () => makeLeg(figure));
  figure.part("shoes", () => makeShoe(figure));
  figure.part("bag", () => makeBag(figure), false);
  figure.part("head", () => makeHead(figure), false);
  figure.coarse("coarse", 0.014, 0.04);
  figure.coarse("rough", 0.03, 0.08);
  return figure;
}

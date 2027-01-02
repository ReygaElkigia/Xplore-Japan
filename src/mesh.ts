import { hypot } from "./shapes";

/** What a surface is made of. The numbers are read by the shader in model-paint.ts. */
export const Stuff = {
  Plain: 0,
  Tiles: 1,
  Rafters: 2,
  Lattice: 3,
  Sheet: 4,
  Stone: 5,
  Gold: 6,
  TileEnds: 7,
  Goods: 8,
  Paper: 9,
  Panels: 10,
  Shutter: 11,
  Boulders: 12,
  Boards: 13,
  Brick: 14,
  Slate: 15,
  Panes: 16,
  Leaves: 17,
  Glow: 18,
  Lacquer: 19,
  Screen: 20,
  Glass: 21,
  /** A picture from the sheet with light behind it. */
  LitSheet: 22,
  Wire: 23,
  /** A picture from the sheet with a clear background, on both sides, in the colour of its paint. */
  Cutout: 24,
  /** A handful of leaves. The extra number is the kind of tree, plus how early in the year they fall. */
  Leaf: 25,
  Bark: 26,
  Steel: 27,
  Concrete: 28,
  Mirror: 29,
  /** Bottles and cans behind the glass of a drinks machine: one for each metre across, and a row for each metre up. */
  Drinks: 30,
  /** Cloth that moves in the wind, with a picture from the sheet. The extra number is how much. */
  Flag: 31,
  /** A lamp of a traffic light. The extra number says which one, see signals.ts. */
  Signal: 32,
  /** A clock that shows the time in the app: digits with their middle at 0 in metres, or with 1 as the extra number a round face from -1 to 1. */
  Clock: 33,
  /**
   * A hole with stairs that lead down, as one sees it through its opening in the street: metres across from its
   * middle, and along from the first step. Red is its width as a part of 6 m, green its length as a part of 16 m.
   * With 1 as the extra number, it is the yellow floor with dots in front of it.
   */
  Stairs: 34,
  /** Painted wood, with its grain along the longer side. */
  Timber: 35,
  /** Part of the picture in counter.ts. The extra number is how much light it gives at night, or below 0 how much it moves in the wind, as cloth. */
  Counter: 36,
  /** A poster from art.ts. The extra number is the same as for `Counter`. */
  Art: 37,
} as const;

export interface Paint {
  stuff: number;
  /** Screen colour, red to blue, 0 to 255. */
  color: [number, number, number];
}
export type P3 = [number, number, number];
export type P2 = [number, number];
/** Colour of a light, 0 to 1. */
export type Light = readonly [number, number, number];
/** Left, bottom, right, top of a picture on the texture sheet, 0 to 1. */
export type Region = [number, number, number, number];
/** Some of the corners of a file: where they begin, and how many there are. */
export type Span = [start: number, count: number];
/** A part of a model that can be drawn alone, a ball around it, and the middle of the square that it is in. */
export interface Part {
  span: Span;
  ball: [x: number, y: number, z: number, radius: number];
  at: P2;
}
export interface Parted {
  file: Blob;
  parts: Part[];
}

/** Added to the power of lamps that are only on together with the lights in the trees. */
export const SEASONAL = 10;
/** Metres. */
const PART = 9;

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: P3): P3 => {
  const l = hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** A smooth curve through rows of numbers, with so many steps from each to the next. */
function smooth<Row extends number[]>(rows: Row[], steps: number): Row[] {
  const line = [rows[0]];
  for (let i = 1; i < rows.length; i++)
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const [a, b, c, d] = [rows[Math.max(0, i - 2)], rows[i - 1], rows[i], rows[Math.min(rows.length - 1, i + 1)]];
      line.push(b.map((v, j) => 0.5 * (2 * v + (c[j] - a[j]) * t + (2 * a[j] - 5 * v + 4 * c[j] - d[j]) * t * t + (3 * v - a[j] - 3 * c[j] + d[j]) * t ** 3)) as Row);
    }
  return line;
}

/** Collects shapes into one 3D model. X points right, y away from the street, z up; in metres. */
export class Mesh {
  private readonly points: number[] = [];
  private readonly normals: number[] = [];
  private readonly spots: number[] = [];
  private readonly stuffs: number[] = [];
  private readonly colors: number[] = [];
  private readonly corners: number[] = [];
  /** Eight numbers for each lamp, see `lamp`. */
  readonly lamps: number[] = [];
  /** Some numbers for each thing that one can use, see `handle`. */
  readonly handles: number[] = [];
  private frame = { x: 0, y: 0, z: 0, cos: 1, sin: 0 };
  /** For every four corners, the spot that says which part of the model they belong to. */
  private readonly homes: number[] = [];
  private home?: P3;
  /** What is drawn now is only there while more than this share of the shops is open. */
  open = 0;

  /** Everything that is drawn meanwhile stays in one part of the model, that of this spot. */
  together(x: number, y: number, draw: () => void): void {
    this.home = this.place([x, y, 0]);
    draw();
    this.home = undefined;
  }

  /** Draws with everything moved, and turned to the left by `turn` radians. */
  at(x: number, y: number, z: number, turn: number, draw: () => void): void {
    const old = this.frame;
    const [ox, oy, oz] = this.place([x, y, z]);
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    this.frame = { x: ox, y: oy, z: oz, cos: old.cos * cos - old.sin * sin, sin: old.sin * cos + old.cos * sin };
    draw();
    this.frame = old;
  }

  /** Light that falls on the street from here, as red, green and blue from 0 to 1, for `reach` metres around. */
  lamp(x: number, y: number, [r, g, b]: Light, reach: number, power = 1): void {
    const [px, py] = this.place([x, y, 0]);
    this.lamps.push(px, py, r, g, b, reach, power, this.open);
  }

  /** Here is something that one can use from the side of y < 0. What that is, and the number about it, are explained in handles.ts. */
  handle(use: number, x: number, y: number, z = 0, about = 0): void {
    this.handles.push(use, ...this.place([x, y, z]), Math.atan2(this.frame.sin, this.frame.cos), about);
  }

  /** The west, south, east and north end of what stands on the ground. */
  get foot(): [west: number, south: number, east: number, north: number] {
    const ends: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    const { points } = this;
    for (let i = 0; i < points.length; i += 3) {
      if (points[i + 2] > 3) continue;
      const [x, y] = [points[i], points[i + 1]];
      ends[0] = Math.min(ends[0], x);
      ends[1] = Math.min(ends[1], y);
      ends[2] = Math.max(ends[2], x);
      ends[3] = Math.max(ends[3], y);
    }
    return ends;
  }

  /** The lowest and the highest of all x, y and z. */
  get bounds(): [low: P3, high: P3] {
    const [low, high]: [P3, P3] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
    this.points.forEach((v, i) => {
      low[i % 3] = Math.min(low[i % 3], v);
      high[i % 3] = Math.max(high[i % 3], v);
    });
    return [low, high];
  }

  private place([x, y, z]: P3): P3 {
    const f = this.frame;
    return [f.x + x * f.cos - y * f.sin, f.y + x * f.sin + y * f.cos, f.z + z];
  }

  /** Four corners in order around. `spots` places the pattern: metres, or a spot on the sheet. */
  quad(paint: Paint, p: [P3, P3, P3, P3], spots?: [P2, P2, P2, P2], normals?: [P3, P3, P3, P3], extra = 0): void {
    const q = p.map((v) => this.place(v));
    // From the diagonals, so that it also works where two corners are the same.
    const flat = unit(cross(sub(q[2], q[0]), sub(q[3], q[1])));
    const first = this.points.length / 3;
    const { cos, sin } = this.frame;
    const { stuff, color } = paint;
    const open = this.open ? Math.round(this.open * 255) : 255;
    for (let i = 0; i < 4; i++) {
      const [at, spot, own] = [q[i], spots?.[i], normals?.[i]];
      const n = own ? unit([own[0] * cos - own[1] * sin, own[0] * sin + own[1] * cos, own[2]]) : flat;
      this.points.push(at[0], at[1], at[2]);
      this.normals.push(n[0], n[1], n[2]);
      this.spots.push(spot ? spot[0] : 0, spot ? spot[1] : 0);
      this.stuffs.push(stuff, extra);
      this.colors.push(color[0], color[1], color[2], open);
    }
    this.corners.push(first, first + 1, first + 2, first, first + 2, first + 3);
    const [x, y] = this.home ?? q[0];
    this.homes.push(x, y);
  }

  /** An upright rectangle from (x0, y0) to (x1, y1). */
  wall(paint: Paint, [x0, y0]: P2, [x1, y1]: P2, z0: number, z1: number, region?: Region, extra = 0): void {
    const l = hypot(x1 - x0, y1 - y0);
    const [a, b, c, d] = region ?? [0, 0, l, z1 - z0];
    const lying = paint.stuff === Stuff.Timber && l > z1 - z0;
    this.quad(paint, [[x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1]], lying ? [[b, a], [b, c], [d, c], [d, a]] : [[a, b], [c, b], [c, d], [a, d]], undefined, extra);
  }

  floor(paint: Paint, x0: number, y0: number, x1: number, y1: number, z: number): void {
    this.quad(paint, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
  }

  /** A block without a bottom, unless asked for. */
  box(paint: Paint, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, bottom = false): void {
    this.wall(paint, [x0, y0], [x1, y0], z0, z1);
    this.wall(paint, [x1, y0], [x1, y1], z0, z1);
    this.wall(paint, [x1, y1], [x0, y1], z0, z1);
    this.wall(paint, [x0, y1], [x0, y0], z0, z1);
    this.floor(paint, x0, y0, x1, y1, z1);
    if (bottom) this.floor(paint, x0, y0, x1, y1, z0);
  }

  /**
   * Turns an outline, given as [radius, height] from the bottom up, around an upright
   * axis. A picture from the sheet goes around twice: once in front, once at the back.
   */
  round(paint: Paint, x: number, y: number, outline: P2[], sides = 12, region?: Region, extra = 0): void {
    const [low, high] = [outline[0][1], outline[outline.length - 1][1]];
    for (let i = 1; i < outline.length; i++) {
      const [r0, z0] = outline[i - 1];
      const [r1, z1] = outline[i];
      const slope = unit([z1 - z0, r0 - r1, 0]);
      for (let k = 0; k < sides; k++) {
        const angle = (n: number) => (n / sides) * 2 * Math.PI;
        const on = (n: number, r: number, z: number): P3 => [x + Math.cos(angle(n)) * r, y + Math.sin(angle(n)) * r, z];
        const out = (n: number): P3 => [Math.cos(angle(n)) * slope[0], Math.sin(angle(n)) * slope[0], slope[1]];
        // The middle of a picture faces y = -1 or y = 1.
        const half = Math.floor((k / sides) * 2);
        const spot = (n: number, z: number): P2 => {
          if (!region) return [angle(n) * Math.max(r0, r1), z];
          const u = (n / sides) * 2 - half;
          return [region[0] + (region[2] - region[0]) * u, region[1] + ((region[3] - region[1]) * (z - low)) / (high - low)];
        };
        this.quad(
          paint,
          [on(k, r0, z0), on(k + 1, r0, z0), on(k + 1, r1, z1), on(k, r1, z1)],
          [spot(k, z0), spot(k + 1, z0), spot(k + 1, z1), spot(k, z1)],
          [out(k), out(k + 1), out(k + 1), out(k)],
          extra,
        );
      }
    }
  }

  post(paint: Paint, x: number, y: number, z0: number, z1: number, radius: number, sides = 10): void {
    this.round(paint, x, y, [[radius, z0], [radius, z1]], sides);
  }

  /** A square bar between any two points. */
  bar(paint: Paint, a: P3, b: P3, thick: number): void {
    const along = unit(sub(b, a));
    const side = unit(cross(along, Math.abs(along[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1]));
    const top = cross(side, along);
    const h = thick / 2;
    const corner = (p: P3, s: number, t: number): P3 => [p[0] + (side[0] * s + top[0] * t) * h, p[1] + (side[1] * s + top[1] * t) * h, p[2] + (side[2] * s + top[2] * t) * h];
    for (const [s, t, u, v] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]])
      this.quad(paint, [corner(a, s, t), corner(b, s, t), corner(b, u, v), corner(a, u, v)]);
  }

  /** A round and bent body along some points, such as an arm. It gets thinner or thicker evenly. */
  tube(paint: Paint, points: P3[], from: number, to: number, sides = 8, steps = 3): void {
    const line = smooth(points, steps);
    let side: P3 | undefined;
    const rings = line.map((at, i) => {
      const along = unit(sub(line[Math.min(line.length - 1, i + 1)], line[Math.max(0, i - 1)]));
      // Each ring starts where the one before did, so that nothing twists.
      const top: P3 = unit(cross(side ?? (Math.abs(along[2]) > 0.9 ? [1, 0, 0] : cross(along, [0, 0, 1])), along));
      side = unit(cross(along, top));
      const r = (from + ((to - from) * i) / (line.length - 1)) / 2;
      const ways = Array.from({ length: sides + 1 }, (_, k): P3 => {
        const [c, s] = [Math.cos((k / sides) * 2 * Math.PI), Math.sin((k / sides) * 2 * Math.PI)];
        return [side![0] * c + top[0] * s, side![1] * c + top[1] * s, side![2] * c + top[2] * s];
      });
      return { ways, spots: ways.map((w): P3 => [at[0] + w[0] * r, at[1] + w[1] * r, at[2] + w[2] * r]) };
    });
    for (let i = 1; i < rings.length; i++)
      for (let k = 0; k < sides; k++) {
        const [a, b] = [rings[i - 1], rings[i]];
        this.quad(paint, [a.spots[k], a.spots[k + 1], b.spots[k + 1], b.spots[k]], undefined, [a.ways[k], a.ways[k + 1], b.ways[k + 1], b.ways[k]]);
      }
  }

  /**
   * A smooth body, such as that of an animal, around a line of points ahead of or above each other. Each point
   * has how far the body reaches to the left and right of it, and how far to the other two sides.
   */
  loft(paint: Paint, points: [...P3, across: number, up: number][], sides = 14, steps = 3): void {
    const line = smooth(points, steps);
    const middle = (i: number) => line[Math.min(line.length - 1, Math.max(0, i))].slice(0, 3) as P3;
    const rings = line.map(([x, y, z, across, up], i) => {
      const [, ay, az] = unit(sub(middle(i + 1), middle(i - 1)));
      return Array.from({ length: sides }, (_, k): P3 => {
        const [c, s] = [Math.cos((k / sides) * 2 * Math.PI) * across, Math.sin((k / sides) * 2 * Math.PI) * up];
        return [x + c, y - az * s, z + ay * s];
      });
    });
    const on = (i: number, k: number) => rings[Math.min(rings.length - 1, Math.max(0, i))][(k + sides) % sides];
    const out = (i: number, k: number): P3 => {
      const n = cross(sub(on(i, k + 1), on(i, k - 1)), sub(on(i + 1, k), on(i - 1, k)));
      const [dx, dy, dz] = sub(on(i, k), middle(i));
      return n[0] * dx + n[1] * dy + n[2] * dz < 0 ? [-n[0], -n[1], -n[2]] : n;
    };
    for (let i = 1; i < rings.length; i++)
      for (let k = 0; k < sides; k++) this.quad(paint, [on(i - 1, k), on(i - 1, k + 1), on(i, k + 1), on(i, k)], undefined, [out(i - 1, k), out(i - 1, k + 1), out(i, k + 1), out(i, k)]);
  }

  /** A thin line between two points: two narrow strips that cross. */
  string(paint: Paint, a: P3, b: P3, thick: number): void {
    const along = unit(sub(b, a));
    const side = unit(cross(along, Math.abs(along[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1]));
    const top = cross(side, along);
    for (const way of [side, top]) {
      const [dx, dy, dz] = way.map((v) => (v * thick) / 2);
      this.quad(paint, [[a[0] - dx, a[1] - dy, a[2] - dz], [b[0] - dx, b[1] - dy, b[2] - dz], [b[0] + dx, b[1] + dy, b[2] + dz], [a[0] + dx, a[1] + dy, a[2] + dz]]);
    }
  }

  /** A beam along a line of points, which are in the middle of its bottom. */
  beam(paint: Paint, points: P3[], width: number, height: number): void {
    const sides = points.map((_, i): P3 => {
      const [dx, dy] = sub(points[Math.min(i + 1, points.length - 1)], points[Math.max(i - 1, 0)]);
      const l = hypot(dx, dy) || 1;
      return [(-dy / l) * (width / 2), (dx / l) * (width / 2), 0];
    });
    const corner = (i: number, side: number, up: number): P3 => [points[i][0] + sides[i][0] * side, points[i][1] + sides[i][1] * side, points[i][2] + up];
    const loop: [number, number][] = [[-1, 0], [1, 0], [1, height], [-1, height]];
    for (let i = 1; i < points.length; i++) {
      const long = hypot(...sub(points[i], points[i - 1]));
      for (let k = 0; k < 4; k++) {
        const [a, b] = [loop[k], loop[(k + 1) % 4]];
        const wide = k % 2 ? height : width;
        this.quad(
          paint,
          [corner(i - 1, ...a), corner(i, ...a), corner(i, ...b), corner(i - 1, ...b)],
          paint.stuff === Stuff.Timber ? [[0, 0], [0, long], [wide, long], [wide, 0]] : undefined,
        );
      }
    }
    for (const i of [0, points.length - 1]) this.quad(paint, loop.map((k) => corner(i, ...k)) as [P3, P3, P3, P3]);
  }

  get triangles(): number {
    return this.corners.length / 3;
  }

  /** The numbers of every corner, for those who draw it themselves. */
  get raw(): Record<"points" | "normals" | "spots" | "stuffs" | "colors" | "corners", readonly number[]> {
    const { points, normals, spots, stuffs, colors, corners } = this;
    return { points, normals, spots, stuffs, colors, corners };
  }

  /** The same as `toFile`, but with everything sorted by where it stands, in squares of so many metres. */
  toParts(size = PART): Parted {
    const { points, corners, homes } = this;
    const cells = new Map<string, { at: P2; own: number[] }>();
    for (let i = 0; i < corners.length; i += 6) {
      const [x, y] = [Math.floor(homes[i / 3] / size), Math.floor(homes[i / 3 + 1] / size)];
      const key = `${x},${y}`;
      let cell = cells.get(key);
      if (!cell) cells.set(key, (cell = { at: [(x + 0.5) * size, (y + 0.5) * size], own: [] }));
      for (let k = 0; k < 6; k++) cell.own.push(corners[i + k]);
    }
    let start = 0;
    const parts = [...cells.values()].map(({ at, own }): Part => {
      const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
      for (const corner of own)
        for (let k = 0; k < 3; k++) {
          low[k] = Math.min(low[k], points[corner * 3 + k]);
          high[k] = Math.max(high[k], points[corner * 3 + k]);
        }
      const span: Span = [start, own.length];
      start += own.length;
      const [x, y, z] = low.map((v, k) => (v + high[k]) / 2);
      // Leaves and flags move a little.
      return { span, ball: [x, y, z, hypot(high[0] - x, high[1] - y, high[2] - z) + 0.3], at };
    });
    return { file: this.toFile([...cells.values()].flatMap(({ own }) => own)), parts };
  }

  /** The model as a glTF file, with z up. */
  toFile(corners = this.corners): Blob {
    const { points, normals, spots, stuffs, colors } = this;
    return toGlb({ POSITION: [3, new Float32Array(points)], NORMAL: [3, new Float32Array(normals)], TEXCOORD_0: [2, new Float32Array(spots)], TEXCOORD_1: [2, new Float32Array(stuffs)], COLOR_0: [4, new Uint8Array(colors)] }, corners);
  }
}

/**
 * A glTF file with one shape: numbers per corner with how many belong together, and three corners per
 * triangle. `_FEATURE_ID_0` says which house a corner belongs to. These get a table of houses, as in the files
 * of the city, or Cesium would write another shader for them.
 */
export function toGlb(attributes: Record<string, [size: 1 | 2 | 3 | 4, data: Float32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>]>, corners: number[], reach?: { min: P3; max: P3 }): Blob {
  const names = Object.keys(attributes);
  const parts = [...Object.values(attributes).map(([size, data]) => ({ size, data })), { size: 1, data: new Uint32Array(corners) }];
  const points = attributes.POSITION[1];
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i++) {
    min[i % 3] = Math.min(min[i % 3], points[i]);
    max[i % 3] = Math.max(max[i % 3], points[i]);
  }
  let offset = 0;
  const bufferViews = parts.map(({ data }, i) => {
    const view = { buffer: 0, byteOffset: offset, byteLength: data.byteLength, target: names[i] ? 34962 : 34963 };
    offset += data.byteLength;
    return view;
  });
  const accessors = parts.map(({ size, data }, bufferView) => ({
    bufferView,
    type: ["SCALAR", "SCALAR", "VEC2", "VEC3", "VEC4"][size],
    componentType: data instanceof Uint8Array ? 5121 : data instanceof Uint32Array ? 5125 : 5126,
    ...(data instanceof Uint8Array && { normalized: true }),
    count: data.length / size,
    // Things that move need more room than their shape at rest.
    ...(names[bufferView] === "POSITION" && { min, max, ...reach }),
  }));
  const owners = attributes._FEATURE_ID_0?.[1];
  let count = 1;
  for (const owner of owners ?? []) count = Math.max(count, owner + 1);
  const json = JSON.stringify({
    asset: { version: "2.0" },
    ...(owners && { extensionsUsed: ["EXT_mesh_features", "EXT_structural_metadata"], extensions: { EXT_structural_metadata: { schema: { id: "city", classes: { house: {} } }, propertyTables: [{ class: "house", count }] } } }),
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    materials: [{ doubleSided: !owners }],
    meshes: [{ primitives: [{ attributes: Object.fromEntries(names.map((name, i) => [name, i])), indices: names.length, material: 0, ...(owners && { extensions: { EXT_mesh_features: { featureIds: [{ featureCount: count, attribute: 0, propertyTable: 0 }] } } }) }] }],
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }],
  });
  const text = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4));
  const head = (...numbers: number[]) => new Uint32Array(numbers);
  return new Blob([head(0x46546c67, 2, 28 + text.length + offset, text.length, 0x4e4f534a), text, head(offset, 0x004e4942), ...parts.map((p) => p.data)]);
}

/** x, y and z of each point, the points at the corners of each triangle, and what each point belongs to, if that is known. */
export interface Triangles {
  points: ArrayLike<number>;
  corners: ArrayLike<number>;
  owners?: ArrayLike<number>;
}
/** The triangles in a file from `toGlb`. */
export async function trianglesIn(file: Blob): Promise<Triangles> {
  const long = new Uint32Array(await file.slice(12, 16).arrayBuffer())[0];
  const { bufferViews, meshes } = JSON.parse(await file.slice(20, 20 + long).text());
  const { attributes, indices } = meshes[0].primitives[0];
  const [points, corners] = await Promise.all(
    [attributes.POSITION, indices].map((view: number) => {
      const start = 28 + long + bufferViews[view].byteOffset;
      return file.slice(start, start + bufferViews[view].byteLength).arrayBuffer();
    }),
  );
  return { points: new Float32Array(points), corners: new Uint32Array(corners) };
}

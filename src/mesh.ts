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
} as const;

export interface Paint {
  stuff: number;
  /** Screen colour, red to blue, 0 to 255. */
  color: [number, number, number];
}
export type P3 = [number, number, number];
export type P2 = [number, number];
/** Left, bottom, right, top of a picture on the texture sheet, 0 to 1. */
export type Region = [number, number, number, number];

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: P3): P3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Collects shapes into one 3D model. X points right, y away from the street, z up; in metres. */
export class Mesh {
  private readonly points: number[] = [];
  private readonly normals: number[] = [];
  private readonly spots: number[] = [];
  private readonly stuffs: number[] = [];
  private readonly colors: number[] = [];
  private readonly corners: number[] = [];
  private frame = { x: 0, y: 0, z: 0, cos: 1, sin: 0 };

  /** Draws with everything moved, and turned to the left by `turn` radians. */
  at(x: number, y: number, z: number, turn: number, draw: () => void): void {
    const old = this.frame;
    const [ox, oy, oz] = this.place([x, y, z]);
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    this.frame = { x: ox, y: oy, z: oz, cos: old.cos * cos - old.sin * sin, sin: old.sin * cos + old.cos * sin };
    draw();
    this.frame = old;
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
    for (let i = 0; i < 4; i++) {
      this.points.push(...q[i]);
      const n = normals?.[i];
      const f = this.frame;
      this.normals.push(...(n ? unit([n[0] * f.cos - n[1] * f.sin, n[0] * f.sin + n[1] * f.cos, n[2]]) : flat));
      this.spots.push(...(spots?.[i] ?? [0, 0]));
      this.stuffs.push(paint.stuff, extra);
      this.colors.push(...paint.color, 255);
    }
    this.corners.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }

  /** An upright rectangle from (x0, y0) to (x1, y1). */
  wall(paint: Paint, [x0, y0]: P2, [x1, y1]: P2, z0: number, z1: number, region?: Region): void {
    const l = Math.hypot(x1 - x0, y1 - y0);
    const [a, b, c, d] = region ?? [0, 0, l, z1 - z0];
    this.quad(paint, [[x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1]], [[a, b], [c, b], [c, d], [a, d]]);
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

  /** A beam along a line of points, which are in the middle of its bottom. */
  beam(paint: Paint, points: P3[], width: number, height: number): void {
    const sides = points.map((_, i): P3 => {
      const [dx, dy] = sub(points[Math.min(i + 1, points.length - 1)], points[Math.max(i - 1, 0)]);
      const l = Math.hypot(dx, dy) || 1;
      return [(-dy / l) * (width / 2), (dx / l) * (width / 2), 0];
    });
    const corner = (i: number, side: number, up: number): P3 => [points[i][0] + sides[i][0] * side, points[i][1] + sides[i][1] * side, points[i][2] + up];
    const loop: [number, number][] = [[-1, 0], [1, 0], [1, height], [-1, height]];
    for (let i = 1; i < points.length; i++)
      for (let k = 0; k < 4; k++) {
        const [a, b] = [loop[k], loop[(k + 1) % 4]];
        this.quad(paint, [corner(i - 1, ...a), corner(i, ...a), corner(i, ...b), corner(i - 1, ...b)]);
      }
    for (const i of [0, points.length - 1]) this.quad(paint, loop.map((k) => corner(i, ...k)) as [P3, P3, P3, P3]);
  }

  get triangles(): number {
    return this.corners.length / 3;
  }

  /** The model as a glTF file, with z up. */
  toFile(): Blob {
    const parts = [
      { data: new Float32Array(this.points), type: "VEC3", componentType: 5126, name: "POSITION" },
      { data: new Float32Array(this.normals), type: "VEC3", componentType: 5126, name: "NORMAL" },
      { data: new Float32Array(this.spots), type: "VEC2", componentType: 5126, name: "TEXCOORD_0" },
      { data: new Float32Array(this.stuffs), type: "VEC2", componentType: 5126, name: "TEXCOORD_1" },
      { data: new Uint8Array(this.colors), type: "VEC4", componentType: 5121, name: "COLOR_0", normalized: true },
      { data: new Uint32Array(this.corners), type: "SCALAR", componentType: 5125, name: "" },
    ];
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.points.length; i++) {
      min[i % 3] = Math.min(min[i % 3], Math.fround(this.points[i]));
      max[i % 3] = Math.max(max[i % 3], Math.fround(this.points[i]));
    }
    let offset = 0;
    const bufferViews = parts.map(({ data, name }) => {
      const view = { buffer: 0, byteOffset: offset, byteLength: data.byteLength, target: name ? 34962 : 34963 };
      offset += data.byteLength;
      return view;
    });
    const accessors = parts.map(({ type, componentType, normalized, name }, bufferView) => ({
      bufferView,
      type,
      componentType,
      ...(normalized && { normalized }),
      count: name ? this.points.length / 3 : this.corners.length,
      ...(name === "POSITION" && { min, max }),
    }));
    const attributes = Object.fromEntries(parts.flatMap(({ name }, i) => (name ? [[name, i]] : [])));
    const json = JSON.stringify({
      asset: { version: "2.0" },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      materials: [{ doubleSided: true }],
      meshes: [{ primitives: [{ attributes, indices: parts.length - 1, material: 0 }] }],
      accessors,
      bufferViews,
      buffers: [{ byteLength: offset }],
    });
    const text = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4));
    const head = (...numbers: number[]) => new Uint32Array(numbers);
    return new Blob([
      head(0x46546c67, 2, 28 + text.length + offset, text.length, 0x4e4f534a),
      text,
      head(offset, 0x004e4942),
      ...parts.map((p) => p.data),
    ]);
  }
}

import { type P2, type P3, type Region, type Span, toGlb } from "./mesh";
import { hypot } from "./shapes";

/** What a surface is made of, and its own colour from 0 to 255. */
export interface Look {
  stuff: number;
  color?: readonly [number, number, number];
  extra?: number;
}

const unit = ([x, y, z]: P3): P3 => {
  const l = hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
export const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const minus = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** How large the steps of each shape are, compared with the third one. The first is as fine as it was made. */
const STEPS = [0, 0.4, 1, 2.4];
/** In which of them the things are that are only there close by. */
const NEAR = 2;

const flip = (rows: number[][]): number[][] => rows[0].map((_, k) => rows.map((row) => row[k]));
/** Two triangles between every four neighbours. */
function cover(corners: number[], at: number[][]): void {
  for (let i = 0; i < at.length - 1; i++) for (let k = 0; k < at[i].length - 1; k++) corners.push(at[i][k], at[i + 1][k], at[i + 1][k + 1], at[i][k], at[i + 1][k + 1], at[i][k + 1]);
}

/**
 * Shapes of things that move, with many of them in one model: cars, people. Every corner knows
 * which of them it belongs to and what moves it, and the graphics chip puts it in its place.
 */
export class Shell {
  private readonly points: number[] = [];
  private readonly normals: number[] = [];
  private readonly spots: number[] = [];
  private readonly stuffs: number[] = [];
  private readonly colors: number[] = [];
  private readonly parts: number[] = [];
  private readonly joints: number[] = [];
  private readonly shapes = STEPS.map((): number[] => []);
  /** Which of them the next shapes belong to. */
  slot = 0;
  /** What moves the next shapes, and the point they turn about. The numbers are up to the shader. */
  part = 0;
  joint: P3 = [0, 0, 0];
  /** What is drawn next is not in the coarse shapes. */
  near = false;
  /** Gives each corner its own part and joint instead. */
  rig?: (at: P3) => { part: number; joint: P3 };
  /** Moves and turns what is drawn next. */
  place?: (at: P3) => P3;
  lean?: (normal: P3) => P3;

  /** There are also coarse shapes of everything, for shadows and from afar. The third one has no parts that are smaller than `least` metres. */
  constructor(private readonly least = 0.05) {}

  /** For each thing the corners of its shapes, from the finest on. */
  get spans(): Span[][] {
    const all = Array.from({ length: this.slot + 1 }, (): Span[] => []);
    let start = 0;
    this.shapes.forEach((shape, k) => {
      for (const own of all) own.push([0, 0]);
      shape.forEach((corner, i) => {
        const span = all[this.parts[corner * 2]][k];
        if (!span[1]++) span[0] = start + i;
      });
      start += shape.length;
    });
    return all;
  }

  corner(at: P3, normal: P3, spot: P2, { stuff, color = [255, 255, 255], extra = 0 }: Look): number {
    const { part, joint } = this.rig?.(at) ?? this;
    this.points.push(...(this.place?.(at) ?? at));
    this.normals.push(...unit(this.lean?.(normal) ?? normal));
    this.spots.push(...spot);
    this.stuffs.push(stuff, extra);
    this.colors.push(...color, 255);
    this.parts.push(this.slot, part);
    this.joints.push(...joint);
    return this.points.length / 3 - 1;
  }

  /**
   * A skin over rows of points, round everywhere inside. With `around` the last point of each row is
   * the first one again. Seen from outside, points go to the left and rows go up.
   */
  skin(rows: P3[][], spot: (row: number, k: number) => P2, look: Look | ((row: number) => Look), around = false): void {
    const [last, end] = [rows.length - 1, rows[0].length - 1];
    const at = rows.map((row, i) =>
      row.map((p, k) => {
        const [k0, k1] = around ? [k ? k - 1 : end - 1, k < end ? k + 1 : 1] : [Math.max(0, k - 1), Math.min(end, k + 1)];
        const [i0, i1] = [Math.max(0, i - 1), Math.min(last, i + 1)];
        let across = minus(row[k1], row[k0]);
        // At a tip all points of a row are the same. The next row knows the way.
        if (hypot(...across) < 1e-5) across = minus(rows[i ? i - 1 : 1][k1], rows[i ? i - 1 : 1][k0]);
        return this.corner(p, cross(minus(rows[i1][k], rows[i0][k]), across), spot(i, k), typeof look === "function" ? look(i) : look);
      }),
    );
    cover(this.shapes[0], at);
    // The same with fewer rows and columns. Thin things would be flat, and are left out.
    const wide = this.apart(flip(at), 0, end >> 1);
    const least = Math.max(this.least, Math.max(this.apart(at, 0, last), this.apart(at, 0, last >> 1), wide) * 0.13);
    // What is as thick as an arm keeps at least three sides.
    const most = around && wide > this.least ? wide * 0.7 : Infinity;
    for (let k = 1; k < (this.near ? NEAR : STEPS.length); k++) {
      const step = least * STEPS[k];
      const some = this.fewer(flip(this.fewer(at, step)), Math.min(step, most));
      if (some.length > (around ? 3 : 1)) cover(this.shapes[k], flip(some));
    }
  }
  /** Metres between two rows of corners. */
  private apart(rows: number[][], a: number, b: number): number {
    const { points } = this;
    let most = 0;
    for (let k = 0; k < rows[a].length; k++) {
      const [i, j] = [rows[a][k] * 3, rows[b][k] * 3];
      most = Math.max(most, (points[i] - points[j]) ** 2 + (points[i + 1] - points[j + 1]) ** 2 + (points[i + 2] - points[j + 2]) ** 2);
    }
    return Math.sqrt(most);
  }
  private fewer(rows: number[][], least: number): number[][] {
    const last = rows.length - 1;
    const kept = [0];
    for (let i = 1; i < last; i++) if (this.apart(rows, i, kept[kept.length - 1]) >= least && this.apart(rows, i, last) >= least / 2) kept.push(i);
    return [...kept, last].map((i) => rows[i]);
  }

  /** Four corners around, against the clock as seen from outside. */
  face(p: [P3, P3, P3, P3], look: Look, [a, b, c, d]: Region | P2[] = [0, 0, 1, 1]): void {
    const n = cross(minus(p[1], p[0]), minus(p[3], p[0]));
    const spots = (typeof a === "number" ? [[a, b], [c, b], [c, d], [a, d]] : [a, b, c, d]) as P2[];
    const at = p.map((q, i) => this.corner(q, n, spots[i], look));
    const both = [at[0], at[1], at[2], at[0], at[2], at[3]];
    const wide = Math.sqrt(hypot(...n));
    for (let k = 0; k < (this.near ? NEAR : STEPS.length); k++) if (wide > this.least * STEPS[k]) this.shapes[k].push(...both);
  }

  box([x0, y0, z0]: P3, [x1, y1, z1]: P3, look: Look, spots?: { [side in "front" | "back" | "left" | "right" | "top" | "bottom"]?: Region }): void {
    const s = spots ?? {};
    this.face([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], look, s.front);
    this.face([[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], look, s.back);
    this.face([[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], look, s.left);
    this.face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], look, s.right);
    this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], look, s.top);
    this.face([[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]], look, s.bottom);
  }

  /** Turns an outline, given as [radius, height] from below, about a line from `foot` along `axis`. */
  turned(foot: P3, axis: P3, outline: P2[], look: Look, sides = 16, spot?: (row: number, k: number, angle: number) => P2): void {
    const up = unit(axis);
    const one = unit(cross(Math.abs(up[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], up));
    const two = cross(up, one);
    const rows = outline.map(([r, h]) =>
      Array.from({ length: sides + 1 }, (_, k): P3 => {
        const a = (-2 * Math.PI * k) / sides;
        const [c, s] = [Math.cos(a) * r, Math.sin(a) * r];
        return [foot[0] + up[0] * h + one[0] * c + two[0] * s, foot[1] + up[1] * h + one[1] * c + two[1] * s, foot[2] + up[2] * h + one[2] * c + two[2] * s];
      }),
    );
    this.skin(rows, (i, k) => spot?.(i, k, (2 * Math.PI * k) / sides) ?? [k / sides, i], look, true);
  }

  /** The model as a glTF file, with z up. `reach` is how far things move away from where they are drawn. */
  toFile(reach: number, up: number): Blob {
    const { points, normals, spots, stuffs, colors, parts, joints } = this;
    return toGlb(
      {
        POSITION: [3, new Float32Array(points)],
        NORMAL: [3, new Float32Array(normals)],
        TEXCOORD_0: [2, new Float32Array(spots)],
        TEXCOORD_1: [2, new Float32Array(stuffs)],
        COLOR_0: [4, new Uint8Array(colors)],
        _PART: [2, new Float32Array(parts)],
        _JOINT: [3, new Float32Array(joints)],
      },
      this.shapes.flat(),
      { min: [-reach, -reach, -up], max: [reach, reach, up] },
    );
  }
}

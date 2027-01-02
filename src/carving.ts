import type { P2, P3 } from "./mesh";
import { type Box, hypot } from "./shapes";
import type { Axes } from "./wall-fit";

/**
 * Changes the shape of houses in the city files: takes their triangles out, and adds others. Many files come in several
 * pieces, one for each photo, and then a house may have its walls in one of them and its roof in another. See canopies.ts
 * and passages.ts.
 */

type Numbers = Float32Array | Int8Array | Uint8Array | Int16Array | Uint16Array | Uint32Array;
export interface Shape {
  points: Float32Array;
  corners: Uint16Array | Uint32Array;
  owners: Numbers;
  normals?: Float32Array;
  /** Where each point is on the photo of its house, or its colour where there is none. */
  paints?: Float32Array;
}
/** One as it comes out of a file. Some do not say whose their points are. */
export type Given = Omit<Shape, "owners"> & Partial<Pick<Shape, "owners">>;
/** Where all lists of some shapes lie in the memory, for who hands them to another thread. */
export const buffersOf = (...shapes: (object | undefined)[]): ArrayBuffer[] => shapes.flatMap((shape) => Object.values(shape ?? {}).flatMap((list: unknown) => (ArrayBuffer.isView(list) ? [list.buffer as ArrayBuffer] : [])));
/** What the parts of roofs without walls and of passages through houses are. The shader gets these numbers, see canopy-look.ts. */
export const Canopy = { Glass: 1, Metal: 2, Boards: 3, Edge: 4, Post: 5, Wall: 6 } as const;
/** So many numbers go with each new point: two lengths in metres, which of those it is, and how high that is. */
export const LOOKS = 4;
export type Look = [across: number, down: number, what: number, tall: number];
const PLAIN: Look = [0, 0, 0, 0];
export interface Carved extends Shape {
  /** From this point on, all of them are new. */
  first: number;
  /** See `LOOKS`. Those of walls that stay walls have none. */
  looks: Float32Array;
  /** What is over the heads of people, nine numbers for each triangle in metres east, north and up, and whose it is. See `Measured.covers`. */
  covers: Float32Array<ArrayBuffer>;
  whose: Uint32Array<ArrayBuffer>;
}

/** A corner of a piece, in metres east, north and up of the origin of its file. */
export interface Corner {
  at: P3;
  /** See `Shape.paints`. */
  paint?: number[];
  /** Which point of the file it is, if any. */
  from?: number;
}
export interface Triangle {
  corners: [Corner, Corner, Corner];
  /** The way it faces. */
  way: P3;
  /** The piece of the file that it is in. */
  of: Carving;
}

/** Where a house stands in its file, and its lowest point. */
export interface Plot {
  box: Box;
  low: number;
}

/** Who is so many metres over the lowest point of a house is not at its foot any more. */
export const FOOT = 0.4;
/** What is closer to a plane than so many metres is on it. */
const ON = 1e-4;

export const faceOf = ([a, b, c]: P3[]): P3 => {
  const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
};
export const spotsOf = ({ corners }: Triangle): P3[] => corners.map(({ at }) => at);
export const isUpright = ({ way }: Triangle): boolean => Math.abs(way[2]) < 0.5;
/** Seen from above, a wall is the longest of its sides. */
export function acrossOf([a, b, c]: P3[]): [P3, P3] {
  const long = ([p, q]: [P3, P3]) => hypot(p[0] - q[0], p[1] - q[1]);
  return ([[a, b], [b, c], [c, a]] as [P3, P3][]).reduce((best, one) => (long(one) > long(best) ? one : best));
}
export const lowestOf = (triangles: Triangle[]): number => triangles.reduce((least, { corners: [a, b, c] }) => Math.min(least, a.at[2], b.at[2], c.at[2]), Infinity);

/** 1, or -1 for a house whose sides face inwards, as they do in some files. */
export function turnOf(triangles: Triangle[], low: number): 1 | -1 {
  const [[ox, oy]] = spotsOf(triangles[0]);
  const volume = triangles.reduce((sum, triangle) => {
    const spots = spotsOf(triangle);
    const [[e, n, h], face] = [spots[0], faceOf(spots)];
    return sum + (e - ox) * face[0] + (n - oy) * face[1] + (h - low) * face[2];
  }, 0);
  return volume < 0 ? -1 : 1;
}

/** Cuts a piece along a plane: what lies where `side` is more than nothing, and the rest. */
export function split(piece: Corner[], side: (at: P3) => number): [beyond: Corner[], within: Corner[]] {
  const sides = piece.map(({ at }) => side(at));
  if (sides.every((d) => d < ON)) return sides.some((d) => d < -ON) ? [[], piece] : [piece, []];
  if (sides.every((d) => d > -ON)) return [piece, []];
  const [beyond, within]: [Corner[], Corner[]] = [[], []];
  piece.forEach((corner, i) => {
    const next = (i + 1) % piece.length;
    const [d, e] = [sides[i], sides[next]];
    if (d > -ON) beyond.push(corner);
    if (d < ON) within.push(corner);
    if (Math.min(d, e) > -ON || Math.max(d, e) < ON) return;
    const cut = between(corner, piece[next], d, e);
    beyond.push(cut);
    within.push(cut);
  });
  return [beyond, within];
}
function between(a: Corner, b: Corner, d: number, e: number): Corner {
  // The same from both ends. Otherwise, it would not be the same point for the triangles on both sides of this edge.
  const k = [0, 1, 2].find((i) => a.at[i] !== b.at[i]) ?? 0;
  if (a.at[k] > b.at[k]) return between(b, a, e, d);
  const share = d / (d - e);
  const mix = (from: number, to: number) => from + (to - from) * share;
  return { at: [mix(a.at[0], b.at[0]), mix(a.at[1], b.at[1]), mix(a.at[2], b.at[2])], paint: b.paint && a.paint?.map((from, i) => mix(from, b.paint![i])) };
}

/** A piece of a file. */
export class Carving {
  private readonly last: number;
  /** So many numbers each point has in `paints`. */
  private readonly deep: number;
  private readonly kept: number[] = [];
  private readonly more = { points: [] as number[], owners: [] as number[], normals: [] as number[], paints: [] as number[], looks: [] as number[] };
  /** The same triangles in metres. */
  private readonly added: P3[][] = [];
  private readonly covers: number[] = [];
  private readonly whose: number[] = [];

  constructor(readonly shape: Shape, readonly axes: Axes) {
    this.last = shape.owners.length - 1;
    this.deep = ((shape.paints?.length ?? 0) * 3) / shape.points.length;
  }

  /** Some files have one point more than they have owners. */
  ownerOf(point: number): number {
    return this.shape.owners[Math.min(point, this.last)];
  }
  spotOf(point: number): P3 {
    const { points } = this.shape;
    const [x, y, z] = [points[point * 3], points[point * 3 + 1], points[point * 3 + 2]];
    const along = ([a, b, c]: P3) => x * a + y * b + z * c;
    return [along(this.axes.east), along(this.axes.north), along(this.axes.up)];
  }

  /** Adds to where each house stands. */
  houses(houses: Map<number, Plot>): void {
    const { shape: { points }, axes: { east: [ea, eb, ec], north: [na, nb, nc], up: [ua, ub, uc] } } = this;
    for (let i = 0; i < points.length / 3; i++) {
      const [a, b, c] = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
      const [x, y, z] = [a * ea + b * eb + c * ec, a * na + b * nb + c * nc, a * ua + b * ub + c * uc];
      const owner = this.ownerOf(i);
      const plot = houses.get(owner);
      if (!plot) {
        houses.set(owner, { box: [x, y, x, y], low: z });
        continue;
      }
      const { box } = plot;
      if (x < box[0]) box[0] = x;
      if (y < box[1]) box[1] = y;
      if (x > box[2]) box[2] = x;
      if (y > box[3]) box[3] = y;
      if (z < plot.low) plot.low = z;
    }
  }

  /** Spots along the feet of the walls of some houses, every few metres, and how high the wall goes up there. */
  *feet(houses: Map<number, Plot>, every: number): Generator<{ owner: number; at: P2; top: number }> {
    const { corners } = this.shape;
    for (let t = 0; t + 2 < corners.length; t += 3) {
      const owner = this.ownerOf(corners[t]);
      const house = houses.get(owner);
      if (!house) continue;
      // Of each wall, one triangle stands on two of its corners.
      const [[ax, ay], [bx, by, second], [, , top]] = [0, 1, 2].map((k) => this.spotOf(corners[t + k])).sort((a, b) => a[2] - b[2]);
      if (second > house.low + FOOT || top < house.low + 2 * FOOT) continue;
      const parts = Math.ceil(hypot(bx - ax, by - ay) / every);
      for (let k = 0.5; k < parts; k++) yield { owner, at: [ax + ((bx - ax) * k) / parts, ay + ((by - ay) * k) / parts], top };
    }
  }
  /** Makes houses so many metres higher: all but their feet goes up. */
  raise(by: Map<number, number>, houses: Map<number, Plot>): void {
    const { shape: { points }, axes: { up } } = this;
    for (let i = 0; i < points.length / 3; i++) {
      const owner = this.ownerOf(i);
      const more = by.get(owner);
      if (more && this.spotOf(i)[2] > houses.get(owner)!.low + FOOT) up.forEach((share, k) => (points[i * 3 + k] += share * more));
    }
  }

  /** Takes some houses out of the file, to where there may be others already. What should stay of them has to be added again. */
  take(owners: { has(owner: number): boolean }, taken: Map<number, Triangle[]>): void {
    const { shape: { corners, paints }, deep } = this;
    for (let t = 0; t + 2 < corners.length; t += 3) {
      const owner = this.ownerOf(corners[t]);
      if (!owners.has(owner)) {
        this.kept.push(corners[t], corners[t + 1], corners[t + 2]);
        continue;
      }
      const three = [0, 1, 2].map((k): Corner => {
        const from = corners[t + k];
        return { at: this.spotOf(from), paint: paints && [...paints.subarray(from * deep, (from + 1) * deep)], from };
      }) as Triangle["corners"];
      const face = faceOf(three.map(({ at }) => at));
      const size = hypot(...face);
      if (!size) continue;
      const list = taken.get(owner) ?? [];
      list.push({ corners: three, way: face.map((n) => n / size) as P3, of: this });
      taken.set(owner, list);
    }
  }
  /** Puts a triangle back as it was. */
  keep({ corners }: Triangle): void {
    for (const { from } of corners) this.kept.push(from!);
  }
  /** The walls in a box as the piece is now: three spots for each. */
  *walls(box: Box): Generator<P3[]> {
    const { kept, added, shape: { points }, axes: { east: [ea, eb, ec], north: [na, nb, nc] } } = this;
    // Most of them are somewhere else.
    const isIn = (first: number) => {
      let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let k = first; k < first + 3; k++) {
        const at = kept[k] * 3;
        const [x, y] = [points[at] * ea + points[at + 1] * eb + points[at + 2] * ec, points[at] * na + points[at + 1] * nb + points[at + 2] * nc];
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      return x0 <= box[2] && x1 >= box[0] && y0 <= box[3] && y1 >= box[1];
    };
    const isWall = (spots: P3[]) => {
      const face = faceOf(spots);
      return Math.abs(face[2]) < 0.5 * hypot(...face);
    };
    for (const spots of added) if (isWall(spots)) yield spots;
    for (let i = 0; i + 2 < kept.length; i += 3) {
      if (!isIn(i)) continue;
      const spots = [0, 1, 2].map((k) => this.spotOf(kept[i + k]));
      if (isWall(spots)) yield spots;
    }
  }

  /** Adds a flat piece with three corners or more, and the way that it faces. */
  add(owner: number, piece: Corner[], way: P3, lookOf: (at: P3) => Look = () => PLAIN): void {
    const { shape: { points }, axes: { east, north, up }, more, deep } = this;
    const out = ([e, n, h]: P3) => [0, 1, 2].map((k) => e * east[k] + n * north[k] + h * up[k]);
    const normal = out(way);
    for (let i = 1; i + 1 < piece.length; i++) {
      const three = [piece[0], piece[i], piece[i + 1]];
      this.added.push(three.map(({ at }) => at));
      for (const { at, paint, from } of three) {
        more.points.push(...(from === undefined ? out(at) : points.subarray(from * 3, from * 3 + 3)));
        more.normals.push(...normal);
        more.paints.push(...(paint ?? Array<number>(deep).fill(1)));
        more.owners.push(owner);
        more.looks.push(...lookOf(at));
      }
    }
  }
  /** Says that a piece is over the heads of people. */
  cover(owner: number, piece: Corner[]): void {
    for (let i = 1; i + 1 < piece.length; i++) {
      this.covers.push(...piece[0].at, ...piece[i].at, ...piece[i + 1].at);
      this.whose.push(owner);
    }
  }

  /** The piece as it is now, or nothing if it has not changed. */
  done(): Carved | undefined {
    const { shape: { points, corners, owners, normals, paints }, more, kept, last, deep } = this;
    if (!more.owners.length && kept.length === corners.length) return;
    // Somebody has to be drawn, even if it is a triangle without a size.
    if (!more.owners.length && !kept.length) kept.push(0, 0, 0);
    const first = points.length / 3;
    const all = <T extends Numbers>(list: T, next: number[], from: number): T => {
      const out = new (list.constructor as new (length: number) => T)(from + next.length);
      out.set(list.subarray(0, from) as never);
      out.set(next, from);
      return out;
    };
    // Points without an owner belong to the last one.
    const padded = Array.from({ length: Math.max(0, first - owners.length) }, () => owners[last]);
    return {
      points: all(points, more.points, first * 3),
      corners: Uint32Array.from([...kept, ...more.owners.map((_, i) => first + i)]),
      owners: all(owners, [...padded, ...more.owners], Math.min(first, owners.length)),
      normals: normals && all(normals, more.normals, first * 3),
      paints: paints && all(paints, more.paints, first * deep),
      first,
      looks: new Float32Array(more.looks),
      covers: new Float32Array(this.covers),
      whose: new Uint32Array(this.whose),
    };
  }
}

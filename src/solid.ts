import { Cartesian3, Matrix4, type Model, ModelReader, Transforms } from "cesium";
import { lineAt } from "./shapes";
import { trianglesOf } from "./triangles";
import { fitter } from "./wall-fitter";

/** Metres around the player for which it is known what stands there, and how far one walks before that is renewed. */
const REACH = 52;
const RENEW = 14;
/** What is near is kept in squares of so many metres. */
const CELL = 2;
const SIDE = (2 * REACH) / CELL;
/** Milliseconds of each frame in which that is done. */
const SLICE = 1.5;
/** What stands between these heights over the feet is in the way. Lower things are steps. */
const LOW = 0.75;
const HIGH = 1.55;

type P3 = [x: number, y: number, z: number];

/** A model that stands in the city. Some of its buildings may be hidden. */
export interface Thing {
  model: Model;
  hidden?(owner: number): boolean;
}
/** Something in the way, seen from above: its corners as x and y one after the other, and how close the middle of a person can get. */
export interface Block {
  corners: number[];
  reach: number;
}
/** The triangles of a model, in metres east, north and up of the spot of arrival. */
interface Shape {
  points: Float32Array;
  corners: ArrayLike<number>;
  /** The building that each triangle belongs to, and all there are. */
  whose?: ArrayLike<number>;
  owners: number[];
}
/** What is near some spot, by the squares it is in: where its triangles begin in `corners`. */
interface Sorted {
  middle: [x: number, y: number];
  cells: number[][];
  corners: number[];
}
const NOTHING: Sorted = { middle: [Infinity, 0], cells: [], corners: [] };

function read(model: Model, toLocal: Matrix4): Shape[] {
  const shapes: Shape[] = [];
  const houses = fitter.within(model);
  if (houses.length && houses.every((part) => part.houses))
    // What is near the ground is known already, along the same axes, and so are the roofs.
    return houses.map(({ low, whose, origin }) => {
      const { x, y, z } = Matrix4.multiplyByPoint(toLocal, origin, new Cartesian3());
      const points = new Float32Array(low.length);
      for (let i = 0; i < low.length; i += 3) {
        points[i] = low[i] + x;
        points[i + 1] = low[i + 1] + y;
        points[i + 2] = low[i + 2] + z;
      }
      return { points, corners: Uint32Array.from({ length: low.length / 3 }, (_, i) => i), whose, owners: [...new Set(whose)] };
    });
  ModelReader.forEachPrimitive(model, {}, (_, primitive, instances) => {
    const triangles = trianglesOf(primitive, model);
    if (!triangles) return;
    const { points: raw, corners, owners } = triangles;
    // Some files have one point more than they have owners.
    const whose = owners?.length ? Uint32Array.from({ length: corners.length / 3 }, (_, i) => owners[Math.min(corners[i * 3], owners.length - 1)]) : undefined;
    for (const { transform } of instances) {
      const m = Matrix4.multiplyTransformation(toLocal, transform, new Matrix4()) as unknown as number[];
      const points = new Float32Array(raw.length);
      for (let i = 0; i < raw.length; i += 3) {
        const [x, y, z] = [raw[i], raw[i + 1], raw[i + 2]];
        for (let k = 0; k < 3; k++) points[i + k] = m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k];
      }
      shapes.push({ points, corners, whose, owners: [...new Set(whose)] });
    }
  });
  return shapes;
}

/** Leaves only the part of a shape above some height, or below it with `s` = -1. */
function cut(corners: number[], at: number, s: 1 | -1): number[] {
  const out: number[] = [];
  for (let i = 0; i < corners.length; i += 3) {
    const j = (i + 3) % corners.length;
    const [a, b] = [(corners[i + 2] - at) * s, (corners[j + 2] - at) * s];
    if (a >= 0) out.push(corners[i], corners[i + 1], corners[i + 2]);
    if (a >= 0 !== b >= 0) {
      const t = a / (a - b);
      out.push(corners[i] + (corners[j] - corners[i]) * t, corners[i + 1] + (corners[j + 1] - corners[i + 1]) * t, at);
    }
  }
  return out;
}

/** The nearest spot on the edge of a shape, and whether (x, y) lies inside of it. */
function nearest(corners: number[], x: number, y: number): [x: number, y: number, inside: boolean] {
  let [best, bx, by, turns, wide] = [Infinity, 0, 0, 0, 0];
  const n = corners.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    const [ax, ay] = [corners[i], corners[i + 1]];
    const [dx, dy] = [corners[j] - ax, corners[j + 1] - ay];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    const far = Math.hypot(x - ax - dx * t, y - ay - dy * t);
    if (far < best) [best, bx, by] = [far, ax + dx * t, ay + dy * t];
    turns += Math.sign(dx * (y - ay) - dy * (x - ax));
    wide += ax * corners[j + 1] - corners[j] * ay;
  }
  return [bx, by, n > 4 && Math.abs(wide) > 0.02 && Math.abs(turns) === n / 2];
}

/**
 * What stands around the player: walls that stop them, and floors, steps and bridges that carry them.
 * It is worked out from the shapes themselves. Asking the graphics chip instead means to wait for it
 * with every step, which halves the frames per second.
 */
export class Solid {
  private readonly home = new Matrix4();
  private readonly toLocal = new Matrix4();
  private shapes = new WeakMap<Model, Shape[]>();
  private things: Thing[] = [];
  private version = -1;
  private looked = -Infinity;
  /** How many models nearby still have to be read. */
  private unread = 0;
  private sorted = NOTHING;
  private sorting?: Generator<void, Sorted>;

  constructor(
    /** What stands within so many metres of a spot. */
    private readonly around: (at: Cartesian3, metres: number) => Thing[],
    /** Goes up whenever a building is hidden or shown. */
    private readonly changes: () => number,
  ) {}

  /** Measures everything from this spot, and forgets what stood elsewhere. */
  enter(at: Cartesian3): void {
    Transforms.eastNorthUpToFixedFrame(at, undefined, this.home);
    Matrix4.inverseTransformation(this.home, this.toLocal);
    this.leave();
  }
  leave(): void {
    this.shapes = new WeakMap();
    this.things = [];
    this.sorted = NOTHING;
    this.sorting = undefined;
    this.looked = -Infinity;
  }

  local(at: Cartesian3): P3 {
    const { x, y, z } = Matrix4.multiplyByPoint(this.toLocal, at, new Cartesian3());
    return [x, y, z];
  }
  world([x, y, z]: P3, result = new Cartesian3()): Cartesian3 {
    return Matrix4.multiplyByPoint(this.home, Cartesian3.fromElements(x, y, z, result), result);
  }

  /** To be called for every frame. With `all`, everything is there afterwards. */
  update(at: Cartesian3, all = false): void {
    if (all) this.sorting = undefined;
    if (!this.sort()) return;
    const [x, y] = this.local(at);
    const now = performance.now();
    const moved = Math.hypot(x - this.sorted.middle[0], y - this.sorted.middle[1]) > RENEW;
    if (!all && !moved && now - this.looked < 250) return;
    this.looked = now;
    const things = this.around(at, REACH + RENEW);
    const missing = things.filter(({ model }) => !this.shapes.has(model));
    for (const { model } of all ? missing : missing.slice(0, 1)) {
      this.shapes.set(model, []);
      try {
        this.shapes.set(model, read(model, this.toLocal));
      } catch (err) {
        console.warn("Could not read a shape, so nothing stops the player there", err);
      }
    }
    this.unread = all ? 0 : Math.max(0, missing.length - 1);
    if (this.unread) {
      this.looked = -Infinity;
      if (!moved) return;
    }
    const version = this.changes();
    if (!moved && !missing.length && version === this.version && things.length === this.things.length && things.every(({ model }, i) => model === this.things[i].model)) return;
    this.things = things;
    this.version = version;
    this.sorting = this.sortedAround(x, y);
    this.sort(all);
  }
  /** Goes on with the sorting, for a moment or to its end, and says whether that is reached. */
  private sort(all = false): boolean {
    for (const until = performance.now() + SLICE; this.sorting; ) {
      const { done, value } = this.sorting.next();
      if (done) [this.sorted, this.sorting] = [value, undefined];
      else if (!all && performance.now() > until) return false;
    }
    return true;
  }

  /** A hundred thousand triangles go through here, most of which are too far away. That takes longer than a frame has time. */
  private *sortedAround(x: number, y: number): Generator<void, Sorted> {
    const cells: number[][] = Array.from({ length: SIDE * SIDE }, () => []);
    const all: number[] = [];
    const [left, right, low, top] = [x - REACH, x + REACH, y - REACH, y + REACH];
    let done = 0;
    for (const { model, hidden } of this.things) {
      // Since this began, it may have been unloaded.
      if (model.isDestroyed()) continue;
      const shapes = this.shapes.get(model) ?? [];
      const gone = new Set(hidden && shapes.flatMap(({ owners }) => owners.filter(hidden)));
      for (const { points: p, corners, whose } of shapes)
        for (let i = 0; i < corners.length; i += 3) {
          if (!(++done % 1024)) yield;
          const a = corners[i] * 3;
          const b = corners[i + 1] * 3;
          const c = corners[i + 2] * 3;
          const w = Math.min(p[a], p[b], p[c]);
          if (w > right) continue;
          const e = Math.max(p[a], p[b], p[c]);
          if (e < left) continue;
          const s = Math.min(p[a + 1], p[b + 1], p[c + 1]);
          if (s > top) continue;
          const n = Math.max(p[a + 1], p[b + 1], p[c + 1]);
          if (n < low || (whose && gone.has(whose[i / 3]))) continue;
          const at = all.length;
          all.push(p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]);
          for (let u = Math.max(0, Math.floor((w - left) / CELL)); u <= Math.min(SIDE - 1, Math.floor((e - left) / CELL)); u++)
            for (let v = Math.max(0, Math.floor((s - low) / CELL)); v <= Math.min(SIDE - 1, Math.floor((n - low) / CELL)); v++) if (this.touches(all, at, left + (u + 0.5) * CELL, low + (v + 0.5) * CELL)) cells[v * SIDE + u].push(at);
        }
    }
    return { middle: [x, y], cells, corners: all };
  }
  /** Whether a triangle, seen from above, reaches into the square around a spot. */
  private touches(all: number[], at: number, x: number, y: number): boolean {
    for (let i = 0; i < 9; i += 3) {
      const j = (i + 3) % 9;
      const nx = all[at + i + 1] - all[at + j + 1];
      const ny = all[at + j] - all[at + i];
      if (!nx && !ny) continue;
      const wide = ((Math.abs(nx) + Math.abs(ny)) * CELL) / 2;
      const middle = nx * x + ny * y;
      const a = nx * all[at] + ny * all[at + 1] - middle;
      const b = nx * all[at + 3] + ny * all[at + 4] - middle;
      const c = nx * all[at + 6] + ny * all[at + 7] - middle;
      if (Math.min(a, b, c) > wide || Math.max(a, b, c) < -wide) return false;
    }
    return true;
  }

  /** The triangles within some metres of a spot, by where they are in `corners`. */
  private near(x: number, y: number, metres: number): Set<number> {
    const found = new Set<number>();
    const { middle, cells } = this.sorted;
    const [u, v] = [(x - middle[0] + REACH) / CELL, (y - middle[1] + REACH) / CELL];
    const reach = metres / CELL;
    for (let i = Math.max(0, Math.floor(u - reach)); i <= Math.min(SIDE - 1, Math.floor(u + reach)); i++)
      for (let j = Math.max(0, Math.floor(v - reach)); j <= Math.min(SIDE - 1, Math.floor(v + reach)); j++) for (const at of cells[j * SIDE + i] ?? []) found.add(at);
    return found;
  }
  /** What would be in the way of somebody whose feet are at some height, seen from above. */
  private walls(near: Iterable<number>, z: number, low = LOW, high = HIGH): number[][] {
    const { corners } = this.sorted;
    const found: number[][] = [];
    for (const at of near) {
      const [a, b, c] = [corners[at + 2] - z, corners[at + 5] - z, corners[at + 8] - z];
      if (Math.max(a, b, c) < low || Math.min(a, b, c) > high) continue;
      const part = cut(cut(corners.slice(at, at + 9), z + low, 1), z + high, -1);
      if (part.length) found.push(part.filter((_, i) => i % 3 < 2));
    }
    return found;
  }

  /**
   * Where somebody ends up who wants to stand here with their feet `z` metres up, or nothing when there is no room.
   * Whatever was too close already where they come from only moves them by `give` metres, and never throws them aside.
   */
  push(x: number, y: number, z: number, reach: number, blocks: Block[], [fromX, fromY, give]: [x: number, y: number, give: number]): [x: number, y: number] | undefined {
    const near = [...this.walls(this.near(x, y, reach + 0.6), z).map((corners): Block => ({ corners, reach })), ...blocks];
    for (const one of near) {
      const [px, py, inside] = nearest(one.corners, fromX, fromY);
      one.reach = Math.min(one.reach, Math.hypot(fromX - px, fromY - py) * (inside ? -1 : 1) + give);
    }
    for (let turn = 0; turn < 8; turn++) {
      let [deep, ux, uy] = [0.003, 0, 0];
      for (const one of near) {
        const [px, py, inside] = nearest(one.corners, x, y);
        const [dx, dy] = [x - px, y - py];
        const far = Math.hypot(dx, dy);
        const depth = inside ? one.reach + far : one.reach - far;
        if (depth <= deep || far < 1e-6) continue;
        const s = (inside ? -1 : 1) / far;
        [deep, ux, uy] = [depth, dx * s, dy * s];
      }
      if (!ux && !uy) return [x, y];
      x += ux * deep;
      y += uy * deep;
    }
    return undefined;
  }

  /** Metres east and north that somebody has to step aside so as not to touch a wall, or nothing when they do not touch one. */
  aside(x: number, y: number, z: number, reach: number): [number, number] | undefined {
    let [deep, ux, uy] = [0.01, 0, 0];
    for (const corners of this.walls(this.near(x, y, reach), z)) {
      const [px, py, inside] = nearest(corners, x, y);
      const [dx, dy] = [x - px, y - py];
      const far = Math.hypot(dx, dy);
      const depth = inside ? reach + far : reach - far;
      if (depth <= deep || far < 1e-4) continue;
      const s = (inside ? -1 : 1) / far;
      [deep, ux, uy] = [depth, dx * s, dy * s];
    }
    return ux || uy ? [ux * deep, uy * deep] : undefined;
  }

  /** Metres up to the highest floor under a spot that is not above `z`. */
  floor(x: number, y: number, z = Infinity): number | null {
    const { corners: c } = this.sorted;
    let best = -Infinity;
    for (const at of this.near(x, y, 0)) {
      const [ax, ay, bx, by, cx, cy] = [c[at] - x, c[at + 1] - y, c[at + 3] - x, c[at + 4] - y, c[at + 6] - x, c[at + 7] - y];
      const [u, v, w] = [bx * cy - cx * by, cx * ay - ax * cy, ax * by - bx * ay];
      const sum = u + v + w;
      // Walls have no width from above.
      if (Math.abs(sum) < 1e-4 || u * sum < 0 || v * sum < 0 || w * sum < 0) continue;
      const h = (c[at + 2] * u + c[at + 5] * v + c[at + 8] * w) / sum;
      if (h <= z && h > best) best = h;
    }
    return best > -Infinity ? best : null;
  }

  /** Metres to the nearest wall on any side, up to four. */
  room(x: number, y: number, z: number): number {
    return Math.min(4, ...this.walls(this.near(x, y, 4), z).map((corners) => {
      const [px, py, inside] = nearest(corners, x, y);
      return inside ? 0 : Math.hypot(x - px, y - py);
    }));
  }

  /**
   * The best way past a spot for somebody who goes in the direction (ux, uy): from how many metres to how
   * many to the left of it. `low` and `high` are as far as one may step aside, and within `room` of the
   * middle is where one belongs. Undefined when it is not known yet what stands there, and the first
   * number is the larger one when a house covers all of it.
   */
  gap([x, y, z]: P3, ux: number, uy: number, low: number, high: number, room: number): [low: number, high: number] | undefined {
    const { middle } = this.sorted;
    if (this.unread || this.sorting || Math.max(Math.abs(x - middle[0]), Math.abs(y - middle[1])) > REACH - 6) return undefined;
    const walls = this.walls(this.near(x, y, Math.max(-low, high) + 0.4), z);
    // In the middle of a large house, there are no walls either.
    if (!walls.length) return this.indoors(x, y, z, ux, uy) ? [1, -1] : [low, high];
    let [best, from]: [number, number | undefined] = [-Infinity, undefined];
    let found: [number, number] = [1, -1];
    for (let s = low; s < high + 0.39; s += 0.2) {
      const [px, py] = [x - uy * s, y + ux * s];
      const free = s <= high && walls.every((corners) => {
        const [qx, qy, inside] = nearest(corners, px, py);
        return !inside && Math.hypot(px - qx, py - qy) > 0.3;
      });
      if (free) from ??= s;
      else if (from !== undefined) {
        const to = s - 0.2;
        const value = Math.min(to, room) - Math.max(from, -room);
        // Not where two cannot pass each other, and not through a house.
        if (to - from > 0.5 && value > best && !this.indoors(x - (uy * (from + to)) / 2, y + (ux * (from + to)) / 2, z, ux, uy)) [best, found] = [value, [from, to]];
        from = undefined;
      }
    }
    return found;
  }
  /** Whether a spot lies in a house, and not just below a roof over the pavement, a bridge or a gate. (ux, uy) is the way one goes there. */
  private indoors(x: number, y: number, z: number, ux: number, uy: number): boolean {
    if ((this.floor(x, y) ?? -Infinity) < z + 2.2) return false;
    // From inside, one sees the walls from behind.
    const sides = Array.from({ length: 8 }, (_, i) => this.sideSeen(x, y, z, (i * Math.PI) / 4 + 0.1));
    if (sides.filter((side) => side < 0).length > 3) return true;
    // In some files, all of them are the wrong way round.
    const yaw = Math.atan2(ux, uy);
    return sides.every((side) => side > 0) && Math.min(this.look(x, y, z, yaw, 14), this.look(x, y, z, yaw + Math.PI, 14)) < 14;
  }
  /** From where one sees the first wall in a direction: 1 from the front, -1 from behind, and 0 when there is none. */
  private sideSeen(x: number, y: number, z: number, yaw: number): number {
    const [ux, uy] = [Math.sin(yaw), Math.cos(yaw)];
    let [far, side] = [REACH - RENEW, 0];
    for (let s = 0; s <= far; s += CELL / 2)
      for (const at of this.near(x + ux * s, y + uy * s, CELL / 2)) {
        const line = lineAt(this.sorted.corners, at, z + 1.15);
        if (!line) continue;
        const [ax, ay, dx, dy] = [line[0] - x, line[1] - y, line[2] - line[0], line[3] - line[1]];
        const across = ux * dy - uy * dx;
        if (Math.abs(across) < 1e-9) continue;
        const [there, t] = [(ax * dy - ay * dx) / across, (ax * uy - ay * ux) / across];
        if (there > 0 && there < far && t >= 0 && t <= 1) [far, side] = [there, line[4] * ux + line[5] * uy > 0 ? -1 : 1];
      }
    return side;
  }

  /** Metres to the first wall in a direction, in radians to the right of north, or `most`. Walls count from `low` to `high` above the feet. */
  look(x: number, y: number, z: number, yaw: number, most = REACH - RENEW, high = HIGH, low = LOW): number {
    const [ux, uy] = [Math.sin(yaw), Math.cos(yaw)];
    const near = new Set<number>();
    for (let s = 0; s <= most; s += CELL / 2) for (const at of this.near(x + ux * s, y + uy * s, CELL / 2)) near.add(at);
    let free = most;
    for (const corners of this.walls(near, z, low, high))
      for (let i = 0; i < corners.length; i += 2) {
        const j = (i + 2) % corners.length;
        const [ax, ay] = [corners[i] - x, corners[i + 1] - y];
        const [dx, dy] = [corners[j] - x - ax, corners[j + 1] - y - ay];
        const across = ux * dy - uy * dx;
        if (Math.abs(across) < 1e-9) continue;
        const [s, t] = [(ax * dy - ay * dx) / across, (ax * uy - ay * ux) / across];
        if (s > 0 && t >= 0 && t <= 1) free = Math.min(free, s);
      }
    return free;
  }
  /** How much of the view in a direction is taken by things close by, such as the back of a road sign: from 0 to 1. */
  crowded(x: number, y: number, z: number, yaw: number): number {
    let sum = 0;
    for (let i = -4; i <= 4; i++) sum += 1 - this.look(x, y, z, yaw + i * 0.14, 10, 3.2) / 10;
    return sum / 9;
  }
}

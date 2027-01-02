import type { P3, Triangles } from "./mesh";
import { hypot } from "./shapes";
import type { Axes } from "./wall-fit";

/** What a surface of a bridge is. Its shader needs to know, see bridge-look.ts. */
export const SURFACE = { other: 0, deck: 1, tread: 2, riser: 3, side: 4, column: 5, glass: 6, below: 7, pipe: 8, dots: 9, doors: 10, plain: 11 } as const;
type Surface = keyof typeof SURFACE;
/** So many paints there are for steel. After them comes bare concrete. */
export const PAINTS = 6;

/** A piece of deck that the city data leaves out, with railings along both sides. */
export interface Link {
  /** Left and right of where it begins, then right and left of where it ends, in metres east, north and up of the file. */
  corners: [P3, P3, P3, P3];
  /** It ends at a house, which gets doors there. */
  doors?: boolean;
}

/** A bridge as it is drawn: the corners of its triangles, each with a way that it faces, four numbers for the shader and an owner. */
export interface Rebuilt {
  points: Float32Array<ArrayBuffer>;
  normals: Float32Array<ArrayBuffer>;
  /** The number of the surface with that of its paint behind the point, and up to three lengths in metres, see bridge-look.ts. */
  looks: Float32Array<ArrayBuffer>;
  owners: Float32Array<ArrayBuffer>;
  corners: Uint32Array<ArrayBuffer>;
  /** What one walks on and bumps into: the same without steps, as people glide up stairs. */
  solid: { points: Float32Array<ArrayBuffer>; corners: Uint32Array<ArrayBuffer>; owners: Float32Array<ArrayBuffer> };
}

/** Files with more triangles than so many for each bridge have steps and railings of their own. */
const DETAILED = 3000;
/** Every surface moves out by so many metres. The pieces of a bridge often miss each other by a little, and one saw the street through the slits. */
const SWELL = 0.025;
/** Height of a step, and of the railings along new pieces of deck, in metres. */
const RISE = 0.16;
const RAILING = 1;
const THICK = 0.3;
/** What leans less than this is a deck or a ramp, for all else people need steps. These are shares of the way up that a surface faces. */
const LEVEL = 0.974;
const STEEP = 0.7;
/** Handrails along stairs: how high they are over the steps, how far from the wall, and half as thick as they are. */
const RAILS = [0.85, 0.63];
const OFF = 0.085;
const PIPE = 0.019;
/** Decks are thin plates in the data. Under those of steel go girders: how far from the edge, how wide and how high. */
const GIRDER = { from: 0.35, to: 0.65, high: 0.8, over: 3.6 };
/** Bridges at least so many metres wide carry cars or trains, and are of concrete. Of those for people, stairs are a larger share. */
const ROAD = { wide: 7.2, stairs: 0.03 };
const UP: P3 = [0, 0, 1];

const plus = (a: P3, b: P3, s = 1): P3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix = (a: P3, b: P3, t: number): P3 => plus(a, plus(b, a, -1), t);
function unit(v: P3): P3 {
  const long = hypot(...v) || 1;
  return [v[0] / long, v[1] / long, v[2] / long];
}
/** Along a wall, to the right for who looks at it. */
const alongOf = (n: P3): P3 => unit([-n[1], n[0], 0]);

type Corners = [P3, P3, P3];
interface Piece {
  p: Corners;
  n: P3;
  area: number;
  /** Corners at the same spot have the same number. */
  ids: number[];
}
interface Edge {
  a: P3;
  b: P3;
  /** On level ground, the way to the inside of its face. */
  inward: P3;
  ids: [number, number];
}
/** Pieces next to each other in the same plane. */
interface Face {
  pieces: Piece[];
  n: P3;
  area: number;
  edges: Edge[];
  /** Metres across its narrow side, more or less. */
  wide: number;
  low: number;
  high: number;
}

/** What is drawn of all bridges of a file. */
class Shape {
  readonly points: number[] = [];
  readonly normals: number[] = [];
  readonly looks: number[] = [];
  readonly owners: number[] = [];
  readonly corners: number[] = [];
  owner = 0;
  paint = 0;

  /** A flat shape without dents, its corners counter-clockwise as seen from where it faces. */
  add(surface: Surface, n: P3, corners: P3[], looks: number[][]): void {
    const first = this.owners.length;
    const what = SURFACE[surface] + this.paint / 16 + 1 / 64;
    for (let i = 0; i < corners.length; i++) {
      const [[x, y, z], [a = 0, b = 0, c = 0]] = [corners[i], looks[i]];
      this.points.push(x, y, z);
      this.normals.push(n[0], n[1], n[2]);
      this.looks.push(what, a, b, c);
      this.owners.push(this.owner);
      if (i > 1) this.corners.push(first, first + i - 1, first + i);
    }
  }

  /** An upright shape from a line on the ground to one over it, seen from the side that `n` points to. */
  upright(surface: Surface, n: P3, [a, b]: [P3, P3], high: number, looks: (s: number, over: number) => number[]): void {
    const way = alongOf(n);
    const [s, e] = dot(a, way) < dot(b, way) ? [a, b] : [b, a];
    const [from, to] = [dot(s, way), dot(e, way)];
    this.add(surface, n, [s, e, plus(e, UP, high), plus(s, UP, high)], [looks(from, 0), looks(to, 0), looks(to, high), looks(from, high)]);
  }

  /** A beam from one end to the other, so wide along `side`, and so high. */
  beam(surface: Surface, a: P3, b: P3, side: P3, wide: number, high: number): void {
    const way = unit(plus(b, a, -1));
    const top = unit(cross(way, side));
    const long = hypot(...plus(b, a, -1));
    for (const [n, across, far, half] of [
      [side, top, wide, high],
      [top, side, high, wide],
    ] as const)
      for (const s of [1, -1]) {
        const face = [n[0] * s, n[1] * s, n[2] * s] as P3;
        const right = cross(across, face);
        const t = Math.sign(dot(right, way));
        const [from, to] = t > 0 ? [a, b] : [b, a];
        const at = (p: P3, v: number) => plus(plus(p, face, far), across, v * half);
        this.add(surface, face, [at(from, -1), at(to, -1), at(to, 1), at(from, 1)], [[0, 0], [long, 0], [long, 2 * half], [0, 2 * half]]);
      }
  }
}

/** Gives corners at the same spot the same number. */
function spotsIn(min: P3): (p: P3) => number {
  const known = new Map<number, number>();
  const step = (v: number) => Math.round(v * 200) + 8;
  return (p) => {
    const key = (step(p[0] - min[0]) * 524_288 + step(p[1] - min[1])) * 32_768 + step(p[2] - min[2]);
    let id = known.get(key);
    if (id === undefined) known.set(key, (id = known.size));
    return id;
  };
}

/** Triangles with the ways that they face, each moved out a little. */
function swollen(triangles: Corners[], min: P3): Piece[] {
  const spot = spotsIn(min);
  const ways: P3[][] = [];
  const pieces: Piece[] = [];
  for (const p of triangles) {
    const m = cross(plus(p[1], p[0], -1), plus(p[2], p[0], -1));
    const twice = hypot(...m);
    if (twice < 1e-5) continue;
    const n: P3 = [m[0] / twice, m[1] / twice, m[2] / twice];
    const ids = [spot(p[0]), spot(p[1]), spot(p[2])];
    for (const id of ids) {
      const own = (ways[id] ??= []);
      if (own.every((other) => dot(other, n) < 0.97)) own.push(n);
    }
    pieces.push({ p, n, area: twice / 2, ids });
  }
  const moves = ways.map((all) => {
    let move: P3 = [0, 0, 0];
    for (let turn = 0; turn < 12; turn++) for (const n of all) move = plus(move, n, Math.max(0, SWELL - dot(n, move)));
    const far = hypot(...move);
    return far > 3 * SWELL ? plus([0, 0, 0], move, (3 * SWELL) / far) : move;
  });
  for (const piece of pieces) piece.p = piece.p.map((p, k) => plus(p, moves[piece.ids[k]])) as Corners;
  return pieces;
}

function facesOf(pieces: Piece[]): Face[] {
  const up = pieces.map((_, i) => i);
  const root = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  const key = (a: number, b: number) => a * 1e6 + b;
  // The last side between two spots, and for each side the one before it that has the same.
  const sides = new Map<number, number>();
  const before = new Int32Array(pieces.length * 3);
  pieces.forEach(({ ids, n }, i) => {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [ids[k], ids[(k + 1) % 3]];
      for (let side = sides.get(key(b, a)) ?? -1; side >= 0; side = before[side]) {
        const j = Math.floor(side / 3);
        if (dot(pieces[j].n, n) > 0.9995) up[root(i)] = root(j);
      }
      before[i * 3 + k] = sides.get(key(a, b)) ?? -1;
      sides.set(key(a, b), i * 3 + k);
    }
  });
  const groups = new Map<number, Piece[]>();
  pieces.forEach((piece, i) => {
    const group = groups.get(root(i));
    if (group) group.push(piece);
    else groups.set(root(i), [piece]);
  });
  return [...groups.values()].map((group) => {
    // Sides that no other piece has the other way round
    const open = new Map<number, number>();
    const sum: P3 = [0, 0, 0];
    let [area, low, high, rim] = [0, Infinity, -Infinity, 0];
    group.forEach((piece, i) => {
      for (let k = 0; k < 3; k++) {
        sum[k] += piece.n[k] * piece.area;
        low = Math.min(low, piece.p[k][2]);
        high = Math.max(high, piece.p[k][2]);
        const [a, b] = [piece.ids[k], piece.ids[(k + 1) % 3]];
        if (!open.delete(key(b, a))) open.set(key(a, b), i * 3 + k);
      }
      area += piece.area;
    });
    const n = unit(sum);
    const edges = [...open.values()].map((side): Edge => {
      const [{ p, ids }, k] = [group[Math.floor(side / 3)], side % 3];
      const [a, b] = [p[k], p[(k + 1) % 3]];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      rim += hypot(dx, dy, b[2] - a[2]);
      // From above, what faces down goes round the other way.
      return { a, b, inward: unit(n[2] < 0 ? [dy, -dx, 0] : [-dy, dx, 0]), ids: [ids[k], ids[(k + 1) % 3]] };
    });
    return { pieces: group, n, area, edges, wide: (2 * area) / (rim || 1), low, high };
  });
}

/** The part of a flat shape where `over` is more than nothing. */
function clipped(shape: P3[], over: (p: P3) => number): P3[] {
  const out: P3[] = [];
  shape.forEach((p, i) => {
    const q = shape[(i + 1) % shape.length];
    const [a, b] = [over(p), over(q)];
    if (a >= 0) out.push(p);
    if (a >= 0 !== b >= 0) out.push(mix(p, q, a / (a - b)));
  });
  return out;
}

/** The longest edge of a face gives the way of its tiles and beams. */
function wayOf({ edges }: Face): P3 {
  let best: P3 = [0, 0, 0];
  for (const { a, b } of edges) {
    const way: P3 = [b[0] - a[0], b[1] - a[1], 0];
    if (hypot(...way) > hypot(...best)) best = way;
  }
  return hypot(...best) ? unit(best) : [1, 0, 0];
}

function lay(shape: Shape, surface: Surface, face: Face): void {
  const way = wayOf(face);
  for (const { p } of face.pieces) shape.add(surface, face.n, p, p.map((at) => [dot(at, way), at[0] * way[1] - at[1] * way[0]]));
}

/** A triangle of a wall, with how far along that its corners are. */
interface Leaf {
  p: Corners;
  s: P3;
  from: number;
  to: number;
}
/** Where it goes through the upright plane at `s`: how high, and by which of its edges. */
function crossing({ p, s: [s0, s1, s2] }: Leaf, s: number): { low: number; top: number; under: [P3, P3]; over: [P3, P3] } {
  const all = [s0, s1, s2];
  const [one, other] = [0, 1, 2].filter((k) => all[k] >= s !== all[(k + 1) % 3] >= s).map((k) => {
    const [a, b, from, to] = [p[k], p[(k + 1) % 3], all[k], all[(k + 1) % 3]];
    return { z: a[2] + ((b[2] - a[2]) * (s - from)) / (to - from), edge: [a, b] as [P3, P3] };
  });
  return one.z < other.z ? { low: one.z, top: other.z, under: one.edge, over: other.edge } : { low: other.z, top: one.z, under: other.edge, over: one.edge };
}

/**
 * An upright face in strips from its lower edge to its upper one, so that the shader knows at every spot how far
 * it is to both of them. `surface` is told how wide the face and how high the strip is, whether stairs lead along it,
 * and the height at which it ends.
 */
function stand(shape: Shape, { pieces, n: lean }: Face, surface: (wide: number, high: number, climbs: boolean, top: number) => Surface): void {
  const way = alongOf(lean);
  const leaves = pieces.map(({ p }): Leaf => {
    const s: P3 = [dot(p[0], way), dot(p[1], way), dot(p[2], way)];
    return { p, s, from: Math.min(...s), to: Math.max(...s) };
  });
  const cuts = [...new Set(leaves.flatMap(({ s }) => s.map((v) => Math.round(v * 100))))].sort((a, b) => a - b).map((s) => s / 100);
  const wide = cuts[cuts.length - 1] - cuts[0];
  const middle = (cuts[cuts.length - 1] + cuts[0]) / 2;
  interface Strip {
    from: number;
    to: number;
    low: [P3, P3];
    top: [P3, P3];
  }
  const done: Strip[] = [];
  let open: Strip[] = [];
  for (let i = 1; i < cuts.length; i++) {
    const [from, to] = [cuts[i - 1], cuts[i]];
    const s = (from + to) / 2;
    const here = leaves.filter((leaf) => leaf.from < s && leaf.to >= s).map((leaf) => crossing(leaf, s)).sort((a, b) => a.low - b.low);
    const strips: (Strip & { high: number })[] = [];
    for (const { low, top, under, over } of here) {
      const last = strips[strips.length - 1];
      // Where something was cut off, the corners no longer meet by the centimetre.
      if (!last || low > last.high + 0.12) strips.push({ from, to, low: under, top: over, high: top });
      else if (top > last.high) Object.assign(last, { top: over, high: top });
    }
    open = strips.map((strip) => {
      const before = open.find(({ low, top }) => low[0] === strip.low[0] && low[1] === strip.low[1] && top[0] === strip.top[0] && top[1] === strip.top[1]);
      if (before) before.to = to;
      else done.push(strip);
      return before ?? strip;
    });
  }
  const on = ([a, b]: [P3, P3], s: number) => mix(a, b, Math.min(1, Math.max(0, (s - dot(a, way)) / (dot(b, way) - dot(a, way)))));
  const climbs = done.some(({ top: [a, b] }) => Math.abs(a[2] - b[2]) > 0.5);
  for (const { from, to, low, top } of done) {
    const shown = [on(low, from), on(low, to), on(top, to), on(top, from)];
    const [left, right] = [shown[3][2] - shown[0][2], shown[2][2] - shown[1][2]];
    const kind = surface(wide, Math.max(left, right), climbs, Math.max(shown[2][2], shown[3][2]));
    const at = kind === "column" ? middle : 0;
    shape.add(kind, lean, shown, [[from - at, left, 0], [to - at, right, 0], [to - at, 0, right], [from - at, 0, left]]);
  }
}

/** Whether a line goes through one of these triangles. */
function meets(pieces: Piece[], from: P3, way: P3): boolean {
  return pieces.some(({ p: [a, b, c], n }) => {
    const steep = dot(way, n);
    if (Math.abs(steep) < 1e-6) return false;
    const t = dot(plus(a, from, -1), n) / steep;
    if (t < 0 || t > 1) return false;
    const q = plus(from, way, t);
    return [[a, b], [b, c], [c, a]].every(([u, v]) => dot(cross(plus(v, u, -1), plus(q, u, -1)), n) >= -1e-4);
  });
}

/** How high a deck is at a spot that has about that height already. */
function deckAt(decks: Face[], [x, y, z]: P3): number | undefined {
  for (const { pieces, n } of decks)
    for (const { p } of pieces) {
      const at = p[0][2] - (n[0] * (x - p[0][0]) + n[1] * (y - p[0][1])) / n[2];
      if (Math.abs(at - z) > 0.12) continue;
      if (p.every((a, k) => (p[(k + 1) % 3][0] - a[0]) * (y - a[1]) - (p[(k + 1) % 3][1] - a[1]) * (x - a[0]) >= 0)) return at;
    }
}

/** Makes steps out of a slope, with handrails where a wall is beside them, and dots for the blind before and after. */
function climb(shape: Shape, { pieces, n, edges, low, high }: Face, walls: Piece[], decks: Face[]): void {
  const flat = hypot(n[0], n[1]);
  const uphill: P3 = [-n[0] / flat, -n[1] / flat, 0];
  const aside = alongOf(uphill);
  const count = Math.max(1, Math.round((high - low) / RISE));
  const rise = (high - low) / count;
  const deep = (rise * n[2]) / flat;
  // The slope goes through the middle of each step, so that feet are never far from it.
  for (const { p } of pieces) {
    const [from, to] = [Math.min(...p.map((q) => q[2])), Math.max(...p.map((q) => q[2]))];
    for (let k = Math.max(0, Math.floor((from - low) / rise + 0.5)); k <= count && low + (k - 0.5) * rise < to; k++) {
      const [start, end, z] = [low + (k - 0.5) * rise, low + (k + 0.5) * rise, low + k * rise];
      const tread = clipped(clipped(p, (q) => q[2] - start), (q) => end - q[2]);
      if (tread.length > 2) shape.add("tread", UP, tread.map(([x, y]) => [x, y, z]), tread.map((q) => [((q[2] - start) / rise) * deep, dot(q, aside), deep]));
      if (end <= from || end >= to) continue;
      const cut: P3[] = [];
      p.forEach((a, i) => {
        const b = p[(i + 1) % 3];
        if (a[2] >= end !== b[2] >= end) cut.push(mix(a, b, (end - a[2]) / (b[2] - a[2])));
      });
      if (cut.length === 2) shape.upright("riser", [-uphill[0], -uphill[1], 0], cut.map(([x, y]) => [x, y, z]) as [P3, P3], rise, (s, over) => [s, over, rise]);
    }
  }
  for (const { a, b, inward } of edges) {
    const out: P3 = [-inward[0], -inward[1], 0];
    if (Math.abs(b[2] - a[2]) > 0.05) {
      // Between the steps and the slope on which the wall beside them stands
      const drop = rise * 0.6;
      shape.upright("riser", inward, [plus(a, UP, -drop), plus(b, UP, -drop)], drop, (s, over) => [s, over, drop]);
      if (walled(walls, a, b, inward)) for (const over of RAILS) shape.beam("pipe", ...([a, b].map((p) => plus(plus(p, inward, OFF), UP, over + rise / 2)) as [P3, P3]), inward, PIPE, PIPE);
      else shape.upright("riser", out, [a, b], rise * 0.55, (s, over) => [s, over, rise]);
    } else {
      const middle = plus(mix(a, b, 0.5), out, 0.45);
      const at = deckAt(decks, middle);
      const long = hypot(...plus(b, a, -1));
      if (at === undefined || long < 0.8) continue;
      const way = unit(plus(b, a, -1));
      const corner = (p: P3, s: number, far: number): P3 => [p[0] + way[0] * s + out[0] * far, p[1] + way[1] * s + out[1] * far, at + 0.008];
      shape.add("dots", UP, [corner(a, 0.06, 0.6), corner(b, -0.06, 0.6), corner(b, -0.06, 0.3), corner(a, 0.06, 0.3)], [[0, 0], [long, 0], [long, 0.3], [0, 0.3]]);
    }
  }
}

/** Whether a wall goes up beside an edge, on the outside. */
const walled = (walls: Piece[], a: P3, b: P3, inward: P3): boolean => meets(walls, plus(plus(mix(a, b, 0.5), inward, 0.06), UP, 0.5), [-inward[0] * 0.45, -inward[1] * 0.45, 0]);

/** Goes round a face and moves each corner so far to the inside. */
function inset(edges: Edge[], far: number): { from: P3; to: P3; inward: P3 }[] {
  const starts = new Map(edges.map((edge) => [edge.ids[0], edge]));
  const ends = new Map(edges.map((edge) => [edge.ids[1], edge]));
  const moved = (p: P3, one?: Edge, other?: Edge): P3 => {
    const [u, v] = [one?.inward ?? other!.inward, other?.inward ?? one!.inward];
    const open = 1 + dot(u, v);
    // At a corner that is nearly a turn, it would be far away.
    return open < 0.3 ? plus(p, u, far) : plus(p, plus(u, v), far / open);
  };
  return edges.map((edge) => ({ from: moved(edge.a, ends.get(edge.ids[0]), edge), to: moved(edge.b, edge, starts.get(edge.ids[1])), inward: edge.inward }));
}

/** Girders under the edges of a deck. */
function carry(shape: Shape, face: Face): void {
  const [outer, inner] = [inset(face.edges, GIRDER.from), inset(face.edges, GIRDER.to)];
  face.edges.forEach(({ a, b }, i) => {
    const way = plus(b, a, -1);
    if (dot(plus(outer[i].to, outer[i].from, -1), way) <= 0 || dot(plus(inner[i].to, inner[i].from, -1), way) <= 0) return;
    const { inward } = outer[i];
    const drop = (p: P3) => plus(p, UP, -GIRDER.high);
    // Far enough below the top of a wall for what is under its railing
    const look = (s: number, over: number) => [s, 2 + GIRDER.high - over, over];
    shape.upright("side", [-inward[0], -inward[1], 0], [drop(outer[i].from), drop(outer[i].to)], GIRDER.high, look);
    shape.upright("side", inward, [drop(inner[i].from), drop(inner[i].to)], GIRDER.high, look);
    shape.add("plain", [0, 0, -1], [outer[i].from, outer[i].to, inner[i].to, inner[i].from].map(drop), [[], [], [], []]);
  });
}

/** What is left of a flat shape outside of a body without dents. Inside of it, all its sides give more than nothing. */
function outside(shape: P3[], body: ((p: P3) => number)[]): P3[][] {
  const kept: P3[][] = [];
  let rest = shape;
  for (const side of body) {
    const beyond = clipped(rest, (p) => -side(p));
    rest = clipped(rest, side);
    if (rest.length < 3) return [shape];
    if (beyond.length > 2) kept.push(beyond);
  }
  return kept;
}

const fan = (shape: P3[]): Corners[] => shape.slice(2).map((p, i) => [shape[0], shape[i + 1], p]);
/** A body from its four corners at the bottom, counter-clockwise from above, and those over them. */
function body(low: P3[], top: P3[]): Corners[] {
  const round = low.map((p, i) => [p, low[(i + 1) % 4], top[(i + 1) % 4], top[i]]);
  return [[...low].reverse(), top, ...round].flatMap(fan);
}

/** Takes away from a bridge what stands on a new piece of deck or closes the way to it. */
function cleared(triangles: Corners[], { corners: [a, b, c, d] }: Link): Corners[] {
  const rim = [a, d, c, b]; // Clockwise from above, as left is on the left
  const sides = rim.map((p, i) => {
    const q = rim[(i + 1) % 4];
    const inward = unit([q[1] - p[1], p[0] - q[0], 0]);
    // Railings stand right at both ends.
    return (at: P3) => dot(plus(at, p, -1), inward) + (i % 2) * 0.05;
  });
  const top = unit(cross(plus(b, a, -1), plus(d, a, -1)));
  const over = (at: P3) => dot(plus(at, a, -1), top);
  return triangles.flatMap((p) => outside(p, [...sides, (at) => over(at) - 0.015, (at) => 1.7 - over(at)]).flatMap(fan));
}
/** A piece of deck between two railings. */
function joint({ corners: [a, b, c, d] }: Link): Corners[] {
  const down = (p: P3) => plus(p, UP, -THICK);
  const beside = (from: P3, to: P3, s: number): Corners[] => {
    const way = unit([to[0] - from[0], to[1] - from[1], 0]);
    const aside = (p: P3, far: number): P3 => plus(p, [-way[1], way[0], 0], s * far);
    // A little over the edge, so that it hides the railings that the other bridge has there.
    const low = [aside(from, -0.01), aside(from, THICK), aside(to, THICK), aside(to, -0.01)].map(down);
    if (s > 0) low.reverse();
    return body(low, low.map((p) => plus(p, UP, THICK + RAILING)));
  };
  return [...body([a, b, c, d].map(down), [a, b, c, d]), ...beside(a, d, 1), ...beside(b, c, -1)];
}
/** The ends of a shape to the west, south and below, and the opposite ones. */
function boxOf(triangles: Corners[]): [least: P3, most: P3] {
  const [least, most]: P3[] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (const triangle of triangles)
    for (const p of triangle)
      for (let k = 0; k < 3; k++) {
        least[k] = Math.min(least[k], p[k]);
        most[k] = Math.max(most[k], p[k]);
      }
  return [least, most];
}

/** Doors at the end of a piece of deck, seen by who walks there. */
function enter(shape: Shape, { corners: [, , right, left] }: Link): void {
  const way = unit([right[0] - left[0], right[1] - left[1], 0]);
  const back: P3 = [way[1], -way[0], 0];
  const wide = hypot(right[0] - left[0], right[1] - left[1]);
  const at = (p: P3) => plus(p, back, 0.03);
  const first = dot(at(left), alongOf(back));
  shape.upright("doors", back, [at(left), at(right)], 2.6, (s, over) => [Math.abs(s - first), over, wide]);
}

/** Paints of steel that can be told by the size of a bridge, as the same one comes in several files. */
function paintOf(size: P3): number {
  const [e, n, u] = size.map((v) => Math.round(v * 2));
  return [0, 5, 0, 1, 5, 2, 0, 3, 5, 4][(e * 7 + n * 3 + u) % 10];
}

/** Gives the corners of a file in metres east, north and up. */
const metresIn =
  (points: ArrayLike<number>, { east, north, up }: Axes) =>
  (c: number): P3 => {
    const [x, y, z] = [points[c * 3], points[c * 3 + 1], points[c * 3 + 2]];
    return [x * east[0] + y * east[1] + z * east[2], x * north[0] + y * north[1] + z * north[2], x * up[0] + y * up[1] + z * up[2]];
  };

/**
 * The city data shows bridges as plain bodies: stairs are slopes, railings are blocks, and between the pieces are
 * slits. This builds them anew with steps, handrails and girders, and tells the shader what each surface is.
 * Nothing comes back for files that have all of that already.
 */
export function rebuild(points: ArrayLike<number>, corners: ArrayLike<number>, owners: ArrayLike<number> | undefined, { east, north, up }: Axes, links: Link[]): Rebuilt | undefined {
  const last = (owners?.length ?? 0) - 1;
  const bridges = new Map<number, Corners[]>();
  const metres = metresIn(points, { east, north, up });
  const many = Math.floor(corners.length / 3);
  const named = new Set<number>();
  for (let t = 0; t < many; t++) named.add(last < 0 ? 0 : owners![Math.min(corners[t * 3], last)]);
  if (many > DETAILED * named.size) return;
  for (let t = 0; t < many; t++) {
    const owner = last < 0 ? 0 : owners![Math.min(corners[t * 3], last)];
    const triangle: Corners = [metres(corners[t * 3]), metres(corners[t * 3 + 1]), metres(corners[t * 3 + 2])];
    const own = bridges.get(owner);
    if (own) own.push(triangle);
    else bridges.set(owner, [triangle]);
  }
  const shape = new Shape();
  const solid = { points: [] as number[], owners: [] as number[] };
  for (const [owner, plain] of bridges) {
    const box = boxOf(plain);
    const near = links.filter(({ corners: [[x, y]] }) => x > box[0][0] - 9 && x < box[1][0] + 9 && y > box[0][1] - 9 && y < box[1][1] + 9);
    // Those that go on from this one. They begin at its edge.
    const here = near.filter(({ corners: [a, b, c, d] }) => {
      const back = unit(plus(mix(a, b, 0.5), mix(c, d, 0.5), -1));
      const [x, y, z] = plus(mix(a, b, 0.5), back, 0.5);
      return plain.some((p) => Math.abs(p[0][2] - z) < 0.3 && p.every((q, k) => (p[(k + 1) % 3][0] - q[0]) * (y - q[1]) - (p[(k + 1) % 3][1] - q[1]) * (x - q[0]) >= 0));
    });
    const triangles = [...near.reduce(cleared, plain), ...here.flatMap(joint)];
    const [least, most] = near.length ? boxOf(triangles) : box;
    const pieces = swollen(triangles, least);
    for (const { p } of pieces)
      for (const [x, y, z] of p) {
        solid.points.push(x, y, z);
        solid.owners.push(owner);
      }
    const faces = facesOf(pieces);
    const walls = pieces.filter(({ n }) => Math.abs(n[2]) <= 0.3);
    const decks = faces.filter(({ n, wide }) => n[2] > LEVEL && wide > 0.5);
    const stairs = new Set(faces.filter(({ n, wide, low, high, edges }) => n[2] <= LEVEL && n[2] > STEEP && wide > 0.5 && high - low > 0.3 && edges.some(({ a, b, inward }) => Math.abs(b[2] - a[2]) > 0.05 && walled(walls, a, b, inward))));
    const areaOf = (some: Iterable<Face>) => [...some].reduce((sum, { area }) => sum + area, 0);
    const main = decks.reduce<Face | undefined>((best, face) => (best && best.area > face.area ? best : face), undefined);
    // Roads and railways are wide, and nobody climbs up to them.
    const steel = !main || main.wide < ROAD.wide || areaOf(stairs) > ROAD.stairs * areaOf(decks);
    // Lifts and halls reach higher than the deck, columns end below it.
    const upright = (wide: number, high: number, climbs: boolean, top: number): Surface => (!steel || climbs || high < 3.6 ? "side" : wide < 2.2 || top < (main?.low ?? 0) ? "column" : "glass");
    shape.owner = owner;
    shape.paint = steel ? paintOf(plus(most, least, -1)) : PAINTS;
    for (const face of faces) {
      const { n } = face;
      if (stairs.has(face)) climb(shape, face, walls, decks);
      else if (Math.abs(n[2]) <= 0.3) stand(shape, face, upright);
      else if (n[2] < 0) {
        lay(shape, "below", face);
        if (steel && n[2] < -0.99 && face.wide > 1 && face.low - least[2] > GIRDER.over) carry(shape, face);
      } else lay(shape, n[2] > LEVEL && face.wide > 0.5 ? "deck" : "plain", face);
    }
    for (const link of here) if (link.doors) enter(shape, link);
  }
  const inFile = (all: number[]): Float32Array<ArrayBuffer> => {
    const out = new Float32Array(all.length);
    for (let i = 0; i < all.length; i += 3) for (let k = 0; k < 3; k++) out[i + k] = all[i] * east[k] + all[i + 1] * north[k] + all[i + 2] * up[k];
    return out;
  };
  return {
    points: inFile(shape.points),
    normals: inFile(shape.normals),
    looks: new Float32Array(shape.looks),
    owners: new Float32Array(shape.owners),
    corners: new Uint32Array(shape.corners),
    solid: { points: inFile(solid.points), owners: new Float32Array(solid.owners), corners: Uint32Array.from({ length: solid.owners.length }, (_, i) => i) },
  };
}

/** The triangles of bridges over each spot, so that no tree grows through them: nine numbers for each, in metres east, north and up. */
export function coversOf({ points, corners }: Triangles, { east, north, up }: Axes): Float32Array<ArrayBuffer> {
  const out: number[] = [];
  const at = metresIn(points, { east, north, up });
  for (let t = 0; t + 2 < corners.length; t += 3) {
    const [a, b, c] = [at(corners[t]), at(corners[t + 1]), at(corners[t + 2])];
    // What faces down covers all there is.
    if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < -0.02) out.push(...a, ...b, ...c);
  }
  return new Float32Array(out);
}

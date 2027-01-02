import { type Mesh, type P2, type P3, type Paint, type Region, Stuff } from "./mesh";
import { hypot } from "./shapes";
import { FLOWERS, FROND, GINKGO, LEAF, MAPLE, NEEDLES, TWIGS } from "./street-sheet";

/** Trees, bushes, hedges and pots, built from cards with leaves on them. Sizes in metres. */

type Random = () => number;
type Color = readonly [number, number, number];
const paint = (stuff: number, r: number, g: number, b: number): Paint => ({ stuff, color: [r, g, b] });
const pick = <T>(list: readonly T[], r: Random): T => list[Math.floor(r() * list.length)];
const around = ([a, b, c, d]: Region): [P2, P2, P2, P2] => [[a, b], [c, b], [c, d], [a, d]];
const shaded = (color: Color, light: number) => color.map((k) => Math.min(255, k * light)) as [number, number, number];

/** What the leaves do through the year. The numbers are read by the shader. */
const Kind = { evergreen: 0, cherry: 1, ginkgo: 2, zelkova: 3, maple: 4, camellia: 5, azalea: 6, hydrangea: 7, conifer: 8 } as const;
const picture = (kind: number) => (kind === Kind.ginkgo ? GINKGO : kind === Kind.maple ? MAPLE : kind === Kind.conifer ? NEEDLES : kind > Kind.maple ? FLOWERS : LEAF);

/** The middle of a whole crown, how wide it is and how tall. */
interface Whole {
  middle: P3;
  wide: number;
  tall: number;
}

/**
 * Leaf cards on the surface of a round crown or a part of one, and some dark ones inside, so that one does not see through it.
 * With `across`, every other card stands crosswise, so that a few of them close the crown from all sides.
 */
function foliage(m: Mesh, r: Random, kind: number, color: Color, [x, y, z]: P3, [wide, , tall]: P3, size: number, count: number, core = 0, whole?: Whole, across = false): void {
  for (let i = -core; i < count; i++) {
    const inside = i < 0;
    const [a, up] = [i * 2.399963 + r() * 0.7, inside ? (r() - 0.5) * 1.5 : 1 - (2 * (i + 0.5)) / count];
    const out = inside ? 0.12 + 0.3 * r() : 0.52 + 0.48 * Math.sqrt(r());
    const flat = Math.sqrt(1 - up * up);
    const way: P3 = [Math.cos(a) * flat, Math.sin(a) * flat, up];
    const [cx, cy, cz] = [x + way[0] * wide * out, y + way[1] * wide * out, z + way[2] * tall * out];
    // Each card looks roughly outwards, so that few are seen from the edge.
    const loose = across ? 0.45 : 1;
    const [ta, tb] = [a + (across && i % 2 ? Math.PI / 2 : 0) + (r() - 0.5) * 1.5 * loose, (Math.asin(up) + (r() - 0.5) * 1.3) * loose];
    const [sx, sy]: P2 = [-Math.sin(ta), Math.cos(ta)];
    const u: P3 = [sx, sy, 0];
    const v: P3 = [-Math.cos(ta) * Math.sin(tb), -Math.sin(ta) * Math.sin(tb), Math.cos(tb)];
    const s = (size * (inside ? 1.5 : 0.8 + r() * 0.45)) / 2;
    const at = (p: number, q: number): P3 => [cx + (u[0] * p + v[0] * q) * s, cy + (u[1] * p + v[1] * q) * s, cz + (u[2] * p + v[2] * q) * s];
    // Dark inside and below, light on top, where the sky is.
    let light = inside ? 0.42 : (0.60 + 0.24 * (up + 1) * 0.5 + 0.34 * (out - 0.52)) * (0.9 + r() * 0.2);
    let [ox, oy, oz] = way;
    if (whole) {
      // The same for the crown that this is a part of: little light gets to its middle, or below it.
      const d: P3 = [(cx - whole.middle[0]) / whole.wide, (cy - whole.middle[1]) / whole.wide, (cz - whole.middle[2]) / whole.tall];
      const far = hypot(...d);
      light *= 0.42 + 0.68 * Math.min(1, Math.max(0, 0.75 * far + 0.42 * d[2] - 0.08));
      [ox, oy, oz] = [ox * 0.7 + d[0] * 0.4, oy * 0.7 + d[1] * 0.4, oz * 0.7 + d[2] * 0.4];
    }
    const n = (p: number, q: number): P3 => [ox * 0.9 + (u[0] * p + v[0] * q) * 0.45, oy * 0.9 + (u[1] * p + v[1] * q) * 0.45, oz * 0.9 + 0.25 + (u[2] * p + v[2] * q) * 0.45];
    const turn = Math.floor(r() * 4);
    const spots = around(picture(kind));
    m.quad(
      { stuff: Stuff.Leaf, color: shaded(color, light) },
      [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)],
      [0, 1, 2, 3].map((k) => spots[(k + turn) % 4]) as [P2, P2, P2, P2],
      [n(-1, -1), n(1, -1), n(1, 1), n(-1, 1)],
      kind + Math.min(0.98, r()),
    );
  }
}

/** A crown of several tufts at the ends of its branches, with gaps between them. */
function tufts(m: Mesh, r: Random, kind: number, color: Color, middle: P3, wide: number, tall: number, size: number, count: number): void {
  const parts = Math.max(5, Math.round(count / 7));
  const whole = { middle, wide, tall };
  for (let i = 0; i < parts; i++) {
    const [a, up] = [i * 2.399963 + r() * 0.8, 0.94 - (1.72 * (i + 0.5 * r())) / parts];
    const [flat, out, big] = [Math.sqrt(1 - up * up), 0.56 + r() * 0.16, 0.40 + r() * 0.16];
    foliage(m, r, kind, color, [middle[0] + Math.cos(a) * flat * wide * out, middle[1] + Math.sin(a) * flat * wide * out, middle[2] + up * tall * out], [wide * big, 0, tall * big * 0.86], size * (0.85 + r() * 0.3), 6 + Math.floor(r() * 3), 1, whole);
  }
}

// ---- Trees ----------------------------------------------------------------

export type Tree = "cherry" | "ginkgo" | "zelkova" | "camphor" | "oak" | "maple" | "pine" | "cedar" | "fir" | "palm";
interface Looks {
  kind: number;
  color: Color;
  bark: Color;
  /** Metres to the first branches, to the top, and from the trunk to the ends of the branches. */
  clear: number;
  tall: number;
  wide: number;
  /** Branches that one sees when the leaves are gone. */
  twigs: number;
}
export const TREES: Record<Tree, Looks> = {
  cherry: { kind: Kind.cherry, color: [84, 110, 56], bark: [74, 58, 52], clear: 1.9, tall: 6.0, wide: 2.5, twigs: 7 },
  ginkgo: { kind: Kind.ginkgo, color: [106, 130, 60], bark: [112, 100, 86], clear: 2.6, tall: 9.5, wide: 1.7, twigs: 7 },
  zelkova: { kind: Kind.zelkova, color: [84, 110, 55], bark: [122, 114, 104], clear: 2.7, tall: 9.0, wide: 2.3, twigs: 8 },
  maple: { kind: Kind.maple, color: [98, 124, 56], bark: [112, 102, 90], clear: 1.5, tall: 5.2, wide: 2.4, twigs: 6 },
  camphor: { kind: Kind.evergreen, color: [66, 92, 45], bark: [96, 82, 66], clear: 2.5, tall: 7.6, wide: 2.1, twigs: 3 },
  oak: { kind: Kind.evergreen, color: [60, 80, 43], bark: [98, 92, 82], clear: 1.8, tall: 7.4, wide: 2.0, twigs: 3 },
  pine: { kind: Kind.conifer, color: [54, 74, 43], bark: [100, 70, 54], clear: 1.4, tall: 4.6, wide: 1.9, twigs: 3 },
  cedar: { kind: Kind.conifer, color: [60, 74, 42], bark: [112, 78, 58], clear: 2.4, tall: 12.5, wide: 2.1, twigs: 0 },
  fir: { kind: Kind.conifer, color: [54, 68, 46], bark: [104, 92, 80], clear: 0.7, tall: 7.5, wide: 1.6, twigs: 0 },
  palm: { kind: Kind.evergreen, color: [86, 124, 52], bark: [134, 122, 104], clear: 6.4, tall: 7.4, wide: 2.5, twigs: 0 },
};

export interface Growth {
  /** Times the size of a tree along a street. */
  size?: number;
  /** Metres to the sides that are free. */
  room?: number;
  /** In few large pieces, for somewhere far away. */
  far?: boolean;
  /** With small lamps in the evenings of winter. */
  lit?: boolean;
}

/** A tree. The same random numbers give the same shape, near or far. */
export function tree(m: Mesh, name: Tree, r: Random, { size = 1, room = 9, far = false, lit = false }: Growth = {}): void {
  const { kind, color, bark, clear, tall, wide, twigs } = TREES[name];
  const s = (0.86 + r() * 0.26) * size;
  const lean: P2 = [(r() - 0.5) * 0.3, (r() - 0.5) * 0.3];
  // A tree twice as wide is not twice as high.
  const up = s ** 0.8;
  const [low, top, reach] = [clear * up ** 0.6, tall * up, Math.min(wide * s, room)];
  const high = top - low;
  const wood = paint(Stuff.Bark, ...bark);
  // Larger crowns have more leaves, and only slightly larger ones.
  const [more, larger] = [size ** 1.3, size ** 0.45];

  if (far) m.bar(wood, [0, 0, lit ? low * 0.8 : -0.3], [lean[0], lean[1], low + high * (name === "palm" ? 0.9 : 0.5)], (lit ? 0.18 : 0.27) * up);
  if (far && lit) m.round(wood, 0, 0, [[0.2 * up, -0.3], [0.15 * up, 0.7], [0.13 * up, low]], 6, undefined, 1);
  if (!far) m.round(wood, 0, 0, [[0.27 * up, -0.4], [0.24 * up, 0], [0.17 * up, 0.25 * up], [0.14 * up, low * 0.6], [0.125 * up, low]], 9, undefined, lit ? 1 : 0);

  if (name === "palm") return palm(m, r, color, [lean[0], lean[1], low], reach, wood, up, far);
  if (name === "cedar" || name === "fir") {
    // Wide below and pointed above, one layer over the other.
    const spread = (t: number) => reach * (1 - t) ** 0.8 + 0.1;
    if (far) return cone(m, r, color, lean, low * 0.8, top, spread);
    m.bar(wood, [0, 0, low * 0.95], [lean[0], lean[1], top * 0.95], 0.13 * up);
    const layers = 9;
    for (let i = 0; i < layers; i++) {
      const t = (i + 0.35) / layers;
      const w = spread(t);
      foliage(m, r, kind, color, [lean[0] * t, lean[1] * t, low + high * t], [w, 0, (high / layers) * 0.85], Math.min(1.5, 0.5 + w * 0.75) * larger, 5 + Math.round(8 * (1 - t) * more), 2);
    }
    return;
  }

  // Main branches with twigs at their ends.
  const shown = far ? Math.min(twigs, kind === Kind.evergreen || kind === Kind.conifer ? 0 : 4) : twigs;
  for (let i = 0; i < shown; i++) {
    const a = i * 2.4 + r() * 0.8;
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    const from = low + high * (0.05 + 0.42 * (i / shown));
    const [bx, by]: P2 = [lean[0] * 0.5, lean[1] * 0.5];
    if (!far) m.bar(wood, [bx * 0.5, by * 0.5, Math.max(low * 0.86, from - high * 0.12)], [bx + dx * reach * 0.42, by + dy * reach * 0.42, from + high * 0.22], 0.075 * up);
    const [w, h] = [reach * (far ? 1.35 : 0.95), high * (far ? 0.75 : 0.62)];
    const foot: P3 = [bx + dx * reach * 0.2, by + dy * reach * 0.2, from + high * 0.02];
    // The card stands along the branch, and leans outwards with it.
    const [ox, oy] = [dx * reach * 0.34, dy * reach * 0.34];
    m.quad(
      { stuff: Stuff.Cutout, color: bark.map((k) => k * 0.55 + 66) as [number, number, number] },
      [[foot[0] - dx * w * 0.5, foot[1] - dy * w * 0.5, foot[2]], [foot[0] + dx * w * 0.5, foot[1] + dy * w * 0.5, foot[2]], [foot[0] + dx * w * 0.5 + ox, foot[1] + dy * w * 0.5 + oy, foot[2] + h], [foot[0] - dx * w * 0.5 + ox, foot[1] - dy * w * 0.5 + oy, foot[2] + h]],
      around(TWIGS),
      [[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1]],
      // For the lamps, the shader has to know how wide the card is.
      lit ? 1 + Math.min(0.95, w / 16) : -1 - kind,
    );
  }
  if (!far) m.bar(wood, [0, 0, low * 0.95], [lean[0], lean[1], top * 0.86], 0.09 * up);
  if (name === "pine") {
    // Flat clouds of needles, as gardeners shape them.
    const clouds = 5;
    for (let i = 0; i < clouds; i++) {
      const [a, z] = [i * 2.4 + r(), low + (high * (i + 0.6)) / clouds];
      const out = reach * (0.6 - 0.1 * i);
      foliage(m, r, kind, color, [Math.cos(a) * out, Math.sin(a) * out, z], [reach * 0.52, 0, 0.32 * up], far ? reach * 0.85 : 0.85 * larger, far ? 3 : Math.round(13 * more), 0);
    }
    return;
  }
  const crown = (z: number, w: number, h: number, count: number) =>
    far
      ? foliage(m, r, kind, color, [lean[0] * 0.6, lean[1] * 0.6, z], [w * 0.8, 0, h * 0.8], (w + h) * 0.56, Math.round(count * 0.36), 1, undefined, true)
      : tufts(m, r, kind, color, [lean[0] * 0.6, lean[1] * 0.6, z], w, h, 1.3 * larger, Math.round(count * more));
  if (name === "ginkgo") {
    crown(low + high * 0.32, reach * 0.94, high * 0.30, 28);
    crown(low + high * 0.68, reach * 0.62, high * 0.30, 22);
  } else crown(low + high * 0.5 + (name === "zelkova" ? 0.35 : 0), reach * 0.94, high * 0.50, name === "cherry" || name === "maple" ? 48 : 56);
}

/** A pointed tree from far away: planes through the trunk, in pieces that get narrower. */
function cone(m: Mesh, r: Random, color: Color, lean: P2, low: number, top: number, spread: (t: number) => number): void {
  const pieces = 6;
  const [left, bottom, right, high] = NEEDLES;
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3 + r();
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    for (let i = 0; i < pieces; i++) {
      const [t0, t1] = [(i - 0.25 * r()) / pieces, (i + 1.3 + 0.3 * r()) / pieces];
      const at = (t: number, s: number): P3 => [lean[0] * t + dx * s, lean[1] * t + dy * s, low + (top - low) * Math.min(1, t)];
      const [w0, w1] = [spread(Math.max(0, t0)) * (1.0 + 0.45 * r()), i === pieces - 1 ? 0.05 : spread(Math.min(1, t1)) * 0.8];
      const n = (s: number): P3 => [dx * s * 0.9, dy * s * 0.9, 0.55];
      m.quad({ stuff: Stuff.Leaf, color: shaded(color, 0.72 + 0.36 * t0 + r() * 0.16) }, [at(t0, -w0), at(t0, w0), at(t1, w1), at(t1, -w1)], [[left, bottom], [right, bottom], [right, high], [left, high]], [n(-1), n(1), n(1), n(-1)], 0.5);
    }
  }
}

/** The head of a palm: leaves that rise from the top of the trunk and bend down. */
function palm(m: Mesh, r: Random, color: Color, [x, y, z]: P3, reach: number, wood: Paint, up: number, far: boolean): void {
  if (!far) m.round(wood, x, y, [[0.13 * up, z - 0.5], [0.2 * up, z - 0.1], [0.1 * up, z + 0.35]], 8);
  const [left, low, right, high] = FROND;
  const count = far ? 8 : 17;
  for (let i = 0; i < count; i++) {
    const [a, rises] = [i * 2.399963 + r() * 0.3, 1.25 - (1.75 * i) / count + r() * 0.2];
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    const wide = 0.42 * up;
    const parts = far ? 2 : 4;
    let [out, over, steep] = [0.06, z + 0.1, rises];
    const light = 0.62 + 0.4 * (rises / 1.45);
    for (let k = 0; k < parts; k++) {
      const long = (reach * 1.15) / parts;
      const [next, above] = [out + Math.cos(steep) * long, over + Math.sin(steep) * long];
      const [u0, u1] = [left + ((right - left) * k) / parts, left + ((right - left) * (k + 1)) / parts];
      const edge = (o: number, h: number, s: number): P3 => [x + dx * o - dy * wide * s, y + dy * o + dx * wide * s, h - 0.1 * Math.abs(s)];
      const n: P3 = [-dx * Math.sin(steep) * 0.4, -dy * Math.sin(steep) * 0.4, 1];
      m.quad({ stuff: Stuff.Leaf, color: shaded(color, light) }, [edge(out, over, 1), edge(next, above, 1), edge(next, above, -1), edge(out, over, -1)], [[u0, high], [u1, high], [u1, low], [u0, low]], [n, n, n, n], 0.5);
      [out, over, steep] = [next, above, steep - (far ? 0.95 : 0.52)];
    }
  }
}

// ---- Smaller plants -------------------------------------------------------

/** A clipped or wild bush, `wide` metres from its middle to the side. */
export function bush(m: Mesh, r: Random, wide: number, far = false): void {
  const high = Math.min(1.5, 0.42 + wide * (0.45 + 0.3 * r()));
  const color: Color = pick<Color>([[62, 98, 46], [74, 108, 50], [54, 86, 44], [84, 112, 54]], r);
  const kind = r() < 0.5 ? Kind.evergreen : pick([Kind.azalea, Kind.azalea, Kind.camellia, Kind.hydrangea], r);
  foliage(m, r, kind, color, [0, 0, high * 0.48], [wide * 0.82, 0, high * 0.5], far ? wide * 1.5 : 0.5 + wide * 0.36, far ? 5 : Math.round(8 + 12 * wide), far ? 0 : 2);
}

/** The square of earth around a trunk, with low bushes or a grate. */
export function treePit(m: Mesh, r: Random): void {
  const edge = paint(Stuff.Concrete, 172, 168, 160);
  for (const s of [-1, 1]) {
    m.box(edge, -0.62, s * 0.56 - 0.05, 0, 0.62, s * 0.56 + 0.05, 0.13);
    m.box(edge, s * 0.57 - 0.05, -0.51, 0, s * 0.57 + 0.05, 0.51, 0.13);
  }
  m.floor(paint(Stuff.Bark, 92, 70, 50), -0.52, -0.51, 0.52, 0.51, 0.085);
  if (r() < 0.6) foliage(m, r, r() < 0.7 ? Kind.azalea : Kind.evergreen, [70, 104, 50], [0, 0, 0.22], [0.48, 0, 0.2], 0.52, 12);
}

/** A box with a clipped hedge along the kerb, mostly of azaleas. It grows out of the ground where that is `open`. */
export function hedge(m: Mesh, length: number, r: Random, open = false): void {
  const edge = paint(Stuff.Concrete, 176, 172, 164);
  if (!open) m.box(edge, 0, -0.32, 0, length, 0.32, 0.18);
  const kind = r() < 0.75 ? Kind.azalea : Kind.camellia;
  for (let x = 0.35; x < length - 0.1; x += 0.52) foliage(m, r, kind, [64 + r() * 14, 100 + r() * 14, 48], [x, 0, 0.44], [0.34, 0, 0.26], 0.62, 9);
}

/** A trough of stone with flowers that the quarter looks after. */
export function trough(m: Mesh, r: Random): void {
  const stone = paint(Stuff.Concrete, 168, 158, 142);
  m.box(stone, -0.86, -0.3, 0, 0.86, 0.3, 0.44);
  m.box(stone, -0.9, -0.34, 0.38, 0.9, 0.34, 0.46, true);
  m.floor(paint(Stuff.Bark, 80, 60, 44), -0.82, -0.26, 0.82, 0.26, 0.465);
  for (let x = -0.62; x < 0.7; x += 0.31) foliage(m, r, r() < 0.3 ? Kind.azalea : Kind.evergreen, [72 + r() * 16, 112, 52], [x, 0, 0.56], [0.2, 0, 0.13], 0.42, 7);
  const petals = pick<[Color, Color]>([[[236, 200, 60], [130, 70, 160]], [[214, 60, 90], [240, 236, 240]], [[226, 110, 50], [236, 200, 60]], [[236, 170, 196], [214, 60, 90]]], r);
  for (let k = 0; k < 26; k++) {
    const x = -0.76 + r() * 1.52;
    m.at(x, (r() - 0.5) * 0.44, 0.62 + r() * 0.1, r() * 6, () => m.box(paint(Stuff.Plain, ...petals[Math.floor(x * 2 + 9) % 2]), -0.03, -0.03, 0, 0.03, 0.03, 0.03));
  }
}

/** Pots in front of a door, as everywhere in old quarters. */
export function pots(m: Mesh, r: Random, count: number): void {
  for (let i = 0; i < count; i++) {
    const [x, y, s] = [i * 0.42 + r() * 0.1, -0.1 - r() * 0.16, 0.7 + r() * 0.6];
    const clay = pick([paint(Stuff.Concrete, 172, 96, 62), paint(Stuff.Lacquer, 42, 58, 88), paint(Stuff.Concrete, 190, 186, 176), paint(Stuff.Plain, 60, 62, 64), paint(Stuff.Concrete, 148, 82, 54)], r);
    m.round(clay, x, y, [[0.10 * s, 0], [0.15 * s, 0.24 * s], [0.165 * s, 0.24 * s], [0.165 * s, 0.28 * s]], 10);
    m.round(paint(Stuff.Bark, 80, 60, 44), x, y, [[0.15 * s, 0.25 * s], [0, 0.255 * s]], 8);
    if (r() < 0.3) {
      // A small tree: a trunk with a ball on top.
      m.post(paint(Stuff.Bark, 100, 78, 56), x, y, 0.2, 0.95 * s, 0.018, 5);
      foliage(m, r, Kind.evergreen, [58, 98, 44], [x, y, 1.05 * s], [0.22 * s, 0, 0.24 * s], 0.44, 10);
    } else {
      const flower = r();
      foliage(m, r, Kind.evergreen, [70, 112, 52], [x, y, 0.42 * s], [0.17 * s, 0, 0.17 * s], 0.36, 8);
      if (flower < 0.5) {
        const petals = pick<Color>([[214, 60, 90], [236, 200, 60], [240, 236, 240], [150, 84, 170], [226, 110, 50]], r);
        for (let k = 0; k < 7; k++) m.at(x + (r() - 0.5) * 0.26 * s, y + (r() - 0.5) * 0.22 * s, (0.5 + r() * 0.14) * s, r() * 6, () => m.box(paint(Stuff.Plain, ...petals), -0.022, -0.022, 0, 0.022, 0.022, 0.03));
      }
    }
  }
}

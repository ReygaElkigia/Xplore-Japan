import { LABELS, type Label } from "./labels";
import { Mesh, type P2, type P3, type Paint } from "./mesh";
import { hypot } from "./shapes";
import { cross, minus } from "./shell";

/** What the things in the hand are made of. The numbers are read by the shader in held-shader.ts. */
export const Skin = { plain: 0, gloss: 1, metal: 2, rubber: 3, label: 4, rice: 5, seaweed: 6, crust: 7, cream: 8, screen: 9, lens: 10, dough: 11, paper: 12, sauce: 13, film: 14, bottle: 15, drip: 16 } as const;

/**
 * Something for the right hand. It stands upright in the closed hand, whose middle is at the origin: x points away
 * from the player, y to the left, and z up, along the thumb. In metres.
 */
export interface Held {
  solid: Mesh;
  /** The parts that one sees through. */
  clear?: Mesh;
}

const paint = (stuff: number, r: number, g: number, b: number): Paint => ({ stuff, color: [r, g, b] });
/** Such as #2f7d3a. */
const dye = (stuff: number, hex: string): Paint => ({ stuff, color: [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as P3 });
const TAU = Math.PI * 2;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const between = (a: P3, b: P3, t: number): P3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/** A smooth surface over rows of spots. Seen from outside, each row goes from left to right, and the next one is above it. */
function skin(m: Mesh, color: Paint, rows: P3[][], { closed = false, spot, extra = 0 }: { closed?: boolean; spot?: (row: number, k: number) => P2; extra?: number } = {}): void {
  const wide = rows[0].length;
  const at = (i: number, k: number) => rows[Math.min(rows.length - 1, Math.max(0, i))][closed ? (k + wide) % wide : Math.min(wide - 1, Math.max(0, k))];
  const out = (i: number, k: number): P3 => {
    const n = cross(minus(at(i, k + 1), at(i, k - 1)), minus(at(i + 1, k), at(i - 1, k)));
    // At a tip, all spots of the row are the same one.
    return hypot(...n) > 1e-12 ? n : cross(minus(at(i ? i - 1 : 1, k + 1), at(i ? i - 1 : 1, k - 1)), minus(at(i + 1, k), at(i - 1, k)));
  };
  for (let i = 1; i < rows.length; i++)
    for (let k = 0; k < wide - (closed ? 0 : 1); k++)
      m.quad(
        color,
        [at(i - 1, k), at(i - 1, k + 1), at(i, k + 1), at(i, k)],
        spot && [spot(i - 1, k), spot(i - 1, k + 1), spot(i, k + 1), spot(i, k)],
        [out(i - 1, k), out(i - 1, k + 1), out(i, k + 1), out(i, k)],
        extra,
      );
}
/** An outline of radius and height, from the bottom up, turned around the upright axis at (x, y). Unlike with `Mesh.round`, all of it is smooth. */
function lathe(m: Mesh, color: Paint, outline: P2[], { sides = 24, x = 0, y = 0, extra = 0 } = {}): void {
  const rows = outline.map(([r, z]) => Array.from({ length: sides }, (_, k): P3 => [x + Math.cos((k / sides) * TAU) * r, y + Math.sin((k / sides) * TAU) * r, z]));
  skin(m, color, rows, { closed: true, extra, spot: (i, k) => [(k / sides) * TAU * Math.max(...outline.map(([r]) => r)), outline[i][1]] });
}
/** A flat round cover that looks up, or down with `s` = -1. */
function lid(m: Mesh, color: Paint, r: number, z: number, s: 1 | -1 = 1, sides = 24, extra = 0): void {
  const on = (k: number): P2 => [Math.cos((k / sides) * TAU) * r, Math.sin((k / sides) * TAU) * r * s];
  for (let k = 0; k < sides; k += 2) m.quad(color, [[0, 0, z], [...on(k), z], [...on(k + 1), z], [...on(k + 2), z]], [[0, 0], on(k), on(k + 1), on(k + 2)], undefined, extra);
}
const arc = (steps: number, make: (t: number) => P2): P2[] => Array.from({ length: steps + 1 }, (_, i) => make(i / steps));
/** A ball, or an egg. */
const ball = (m: Mesh, color: Paint, [x, y, z]: P3, r: number, high = r, sides = 18) => lathe(m, color, arc(10, (t) => [Math.sin(t * Math.PI) * r, z - Math.cos(t * Math.PI) * high]), { sides, x, y });

/**
 * A cake or a rice ball that lies in the y-z plane: its outline seen from the player, `thick` along x. The edge is
 * round. `bulge` is how much of the thickness its middle has more than its rim.
 */
function cake(m: Mesh, color: Paint, outline: P2[], thick: number, { bulge = 0.35, x = 0, extra = 0 } = {}): void {
  const middle: P2 = [0, 1].map((k) => outline.reduce((sum, p) => sum + p[k], 0) / outline.length) as P2;
  // From the back over the rim to the front: how far out, and how far ahead.
  const steps: P2[] = [[0, -1], [0.45, -0.97], [0.78, -1 + bulge * 0.45], [0.93, -1 + bulge], [1, -0.32], [1, 0.32], [0.93, 1 - bulge], [0.78, 1 - bulge * 0.45], [0.45, 0.97], [0, 1]];
  const rows = steps.map(([out, ahead]) => outline.map(([y, z]): P3 => [x - (ahead * thick) / 2, mix(middle[0], y, out), mix(middle[1], z, out)]));
  skin(m, color, rows, { closed: true, extra, spot: (i, k) => rows[i][k % outline.length].slice(1) as P2 });
}
/** A closed outline with round corners, seen from the player: against the clock. */
function rounded(corners: P2[], r: number, steps = 5): P2[] {
  return corners.flatMap((at, i) => {
    const [a, b] = [corners.at(i - 1)!, corners[(i + 1) % corners.length]];
    const way = ([x, y]: P2): P2 => {
      const l = hypot(x - at[0], y - at[1]);
      return [(x - at[0]) / l, (y - at[1]) / l];
    };
    const [u, v] = [way(a), way(b)];
    // How far from the corner the curve begins.
    const half = Math.acos(Math.min(1, Math.max(-1, u[0] * v[0] + u[1] * v[1]))) / 2;
    const far = r / Math.tan(half);
    return Array.from({ length: steps + 1 }, (_, k): P2 => {
      const t = k / steps;
      const [p, q, s] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
      return [0, 1].map((n) => p * (at[n] + u[n] * far) + q * at[n] + s * (at[n] + v[n] * far)) as P2;
    });
  });
}
/** What is left of an outline after somebody has bitten off what is above `z`, with the marks of their teeth. */
function bitten(outline: P2[], z: number): P2[] {
  const cut: P2[] = [];
  outline.forEach((b, i) => {
    const a = outline.at(i - 1)!;
    if (a[1] < z !== b[1] < z) {
      const t = (z - a[1]) / (b[1] - a[1]);
      cut.push([mix(a[0], b[0], t), z]);
    }
    if (b[1] < z) cut.push(b);
  });
  // Along the bite, which is the one edge that lies level.
  return cut.flatMap((a, i) => {
    const b = cut[(i + 1) % cut.length];
    if (a[1] !== z || b[1] !== z) return [a];
    return Array.from({ length: 12 }, (_, k): P2 => {
      const t = k / 12;
      return [mix(a[0], b[0], t), z - Math.sin(t * Math.PI) * 0.007 - Math.abs(Math.sin(t * Math.PI * 4)) * 0.0022];
    });
  });
}

// ---- Tools ----------------------------------------------------------------

/** The open umbrella: metres from the stick to its edge, from the hand up to that edge and to the top, and how many ribs it has. */
export const CANOPY = { radius: 0.5, rim: 0.56, top: 0.735, ribs: 8 };
const BEND = 2 * Math.atan((CANOPY.top - CANOPY.rim) / CANOPY.radius);
const ROUND = CANOPY.radius / Math.sin(BEND);
/** Metres along a rib from the top to its end. */
export const RIB = ROUND * BEND;
/** The spot on the cover so many metres along a rib from the top. */
function onCover(s: number, a: number, below = 0): P3 {
  const r = (ROUND - below) * Math.sin(s / ROUND);
  return [Math.cos(a) * r, Math.sin(a) * r, CANOPY.top - below - (ROUND - below) * (1 - Math.cos(s / ROUND))];
}

/**
 * The second number of each spot is where it lies when the umbrella is closed: metres down from the top, along the
 * stick. With 1 as the extra number, a part folds up like that.
 */
function umbrella(): Held {
  const [m, clear] = [new Mesh(), new Mesh()];
  const white = paint(Skin.gloss, 236, 238, 240);
  const steel = paint(Skin.metal, 200, 203, 208);
  const { ribs, top } = CANOPY;
  // The handle is a hook of white plastic.
  m.tube(white, [[0, 0, 0.06], [0, 0, 0], [0, 0, -0.085], [0.006, 0, -0.112], [0.03, 0, -0.13], [0.056, 0, -0.118], [0.064, 0, -0.092]], 0.0225, 0.0205, 14, 5);
  lathe(m, white, [[0.0113, 0.055], [0.0118, 0.068], [0.0085, 0.076], [0.005, 0.078]], { sides: 14 });
  lathe(m, steel, [[0.0042, 0.07], [0.0042, top - 0.02]], { sides: 10 });
  // The small button that keeps it open, the ring that slides on the stick, and the tip.
  m.box(steel, -0.0015, -0.0066, 0.505, 0.0015, -0.003, 0.518, true);
  lathe(m, white, [[0.0045, 0.52], [0.0085, 0.522], [0.0085, 0.535], [0.0118, 0.538], [0.0118, 0.546], [0.0045, 0.548]], { sides: 14, extra: 0 });
  lathe(m, white, [[0.004, top - 0.028], [0.0125, top - 0.02], [0.013, top - 0.008], [0.006, top - 0.004]], { sides: 14 });
  lathe(m, white, [[0.013, top + 0.001], [0.012, top + 0.006], [0.0062, top + 0.01], [0.0052, top + 0.034], [0.003, top + 0.04], [0, top + 0.041]], { sides: 14 });

  /** A thin rod over spots of the open umbrella, with where each of them is in the closed one. */
  const rod = (spots: [at: P3, down: number][], a: number, wide: number, color: Paint) => {
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const h = wide / 2;
    const rows = spots.map(([[x, y, z]]) => [[-h, h], [-h, -h], [h, -h], [h, h]].map(([side, up]): P3 => [x - s * side, y + c * side, z + up]));
    // One row lies further in or up than the one before, so that all sides are seen from outside.
    skin(m, color, rows, { closed: true, extra: 1, spot: (i) => [0, spots[i][1]] });
  };
  for (let k = 0; k < ribs; k++) {
    const a = (k / ribs) * TAU;
    rod([RIB + 0.006, 0.44, 0.35, 0.26, 0.17, 0.08, 0.012].map((s) => [onCover(s, a, 0.003), s]), a, 0.0022, steel);
    // What holds the rib up from the ring.
    const joint = onCover(0.27, a, 0.005);
    rod([[joint, 0.27], [between(joint, [Math.cos(a) * 0.011, Math.sin(a) * 0.011, 0.542], 0.5), 0.37], [[Math.cos(a) * 0.011, Math.sin(a) * 0.011, 0.542], 0.47]], a, 0.0024, steel);
    const [x, y, z] = onCover(RIB + 0.004, a);
    ball(m, white, [x, y, z], 0.0034, 0.0034, 8);
    // A drop that falls from here now and then. The first number says when.
    const drop = paint(Skin.drip, 255, 255, 255);
    for (const [i, turn] of [0, Math.PI / 2].entries()) {
      const [u, v] = [Math.cos(a + turn) * 0.0022, Math.sin(a + turn) * 0.0022];
      clear.quad(drop, [[x - u, y - v, z - 0.014], [x + u, y + v, z - 0.014], [x + u, y + v, z - 0.002], [x - u, y - v, z - 0.002]], [[k * 0.37, 0], [k * 0.37, 0], [k * 0.37, 1], [k * 0.37, 1]], undefined, i);
    }

    // The clear cover. Between two ribs it hangs like a tight cloth, with its edge cut in a curve.
    const [first, last] = [a, a + TAU / ribs];
    const [rows, spots]: [P3[][], P2[][]] = [[], []];
    for (let i = 0; i <= 9; i++) {
      const row = Array.from({ length: 7 }, (_, n) => {
        const t = n / 6;
        const s = Math.max(0.004, RIB * (1 - i / 9) * (1 - 0.055 * 4 * t * (1 - t) * (1 - i / 9)));
        return { at: between(onCover(s, first), onCover(s, last), t), spot: [t * (TAU / ribs), s] as P2 };
      });
      rows.push(row.map(({ at }) => at));
      spots.push(row.map(({ spot }) => spot));
    }
    skin(clear, paint(Skin.film, 226, 238, 246), rows, { spot: (i, n) => spots[i][n], extra: 1 + k / 10 });
  }
  return { solid: m, clear };
}

/** It points along the thumb. */
function torch(): Held {
  const m = new Mesh();
  const [body, dark, bright] = [paint(Skin.rubber, 44, 46, 50), paint(Skin.metal, 60, 62, 66), paint(Skin.metal, 172, 176, 182)];
  lid(m, dark, 0.0118, -0.078, -1);
  lathe(m, dark, [[0.0118, -0.078], [0.0132, -0.075], [0.0132, -0.062], [0.0122, -0.06]]);
  lathe(m, body, [[0.0128, -0.06], [0.0131, -0.058], [0.0131, 0.044], [0.0128, 0.046]], { sides: 32 });
  lathe(m, dark, [[0.0122, 0.046], [0.0136, 0.049], [0.0138, 0.058], [0.0205, 0.082], [0.0212, 0.086], [0.0212, 0.108]], { sides: 32 });
  lathe(m, bright, [[0.0213, 0.108], [0.0216, 0.110], [0.0212, 0.114], [0.0192, 0.115]], { sides: 32 });
  lathe(m, dark, [[0.0192, 0.115], [0.0188, 0.110]], { sides: 32 });
  lid(m, paint(Skin.lens, 246, 240, 220), 0.0189, 0.1105, 1, 32);
  // The switch below the thumb
  m.box(paint(Skin.rubber, 200, 60, 40), -0.0165, -0.005, 0.052, -0.012, 0.005, 0.066, true);
  return { solid: m };
}

/** Its screen faces the player. */
export const SCREEN = { wide: 0.0676, tall: 0.1436 };
function phone(): Held {
  const m = new Mesh();
  const [w, h, t] = [0.0358, 0.0739, 0.0041];
  const frame = paint(Skin.metal, 70, 74, 82);
  const outline = (by: number) => rounded([[w - by, -h + by], [w - by, h - by], [-w + by, h - by], [-w + by, -h + by]], 0.0115 - by);
  const ring = (by: number, x: number) => outline(by).map(([y, z]): P3 => [x, y, z]);
  // Its back, the frame around it, and the glass.
  skin(m, paint(Skin.gloss, 38, 46, 58), [ring(0.034, t), ring(0.0022, t), ring(0.0007, t - 0.0007)], { closed: true });
  skin(m, frame, [ring(0.0007, t - 0.0007), ring(0, t - 0.0018), ring(0, -t + 0.0018), ring(0.0007, -t + 0.0007)], { closed: true });
  skin(m, paint(Skin.gloss, 10, 11, 13), [ring(0.0007, -t + 0.0007), ring(0.0016, -t), ring(0.034, -t)], { closed: true });
  const [sw, sh] = [SCREEN.wide / 2, SCREEN.tall / 2];
  m.quad(paint(Skin.screen, 255, 255, 255), [[-t - 0.0002, sw, -sh], [-t - 0.0002, -sw, -sh], [-t - 0.0002, -sw, sh], [-t - 0.0002, sw, sh]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  for (const [y, z] of [[-0.02, 0.055], [-0.02, 0.034]] as const) m.at(t, y, z, 0, () => m.box(paint(Skin.gloss, 16, 18, 22), 0, -0.008, -0.008, 0.0016, 0.008, 0.008, true));
  for (const [low, high] of [[0.02, 0.044]]) m.box(frame, -0.0012, -w - 0.0006, low, 0.0012, -w, high, true);
  return { solid: m };
}

/** Only for its picture in the bag: one looks through it, not at it. The lens looks at the player here. */
function camera(): Held {
  const m = new Mesh();
  const [black, dark, silver] = [paint(Skin.rubber, 40, 41, 44), paint(Skin.gloss, 26, 27, 30), paint(Skin.metal, 186, 188, 190)];
  const plate = (x0: number, x1: number, corners: P2[], r: number, color: Paint) => {
    const line = rounded(corners, r);
    const ring = (x: number, by: number) => line.map(([y, z]): P3 => [x, y * by, z * by]);
    skin(m, color, [ring(x1, 0.001), ring(x1, 0.985), ring(x1 - 0.002, 1), ring(x0 + 0.002, 1), ring(x0, 0.985), ring(x0, 0.001)], { closed: true });
  };
  const box = (w: number, z0: number, z1: number): P2[] => [[w, z0], [w, z1], [-w, z1], [-w, z0]];
  plate(-0.018, 0.018, box(0.064, -0.036, 0.02), 0.008, black);
  plate(-0.0175, 0.0175, box(0.064, 0.017, 0.031), 0.006, silver);
  plate(-0.012, 0.014, [[0.02, 0.026], [0.012, 0.047], [-0.012, 0.047], [-0.02, 0.026]], 0.004, silver);
  // The lens, its rings and its glass
  const turned = (outline: P2[], color: Paint) => skin(m, color, outline.map(([r, far]) => Array.from({ length: 36 }, (_, k): P3 => [-0.018 - far, -Math.cos((k / 36) * TAU) * r, -0.004 + Math.sin((k / 36) * TAU) * r])), { closed: true });
  turned([[0.029, -0.002], [0.029, 0.008]], silver);
  turned([[0.0275, 0.008], [0.0275, 0.024]], black);
  turned([[0.0265, 0.024], [0.0265, 0.03]], silver);
  turned([[0.0262, 0.03], [0.0262, 0.045], [0.0245, 0.0465], [0.0215, 0.046]], dark);
  turned([[0.0215, 0.046], [0.019, 0.036], [0.0165, 0.034]], dark);
  turned([[0.0165, 0.034], [0.011, 0.038], [0.005, 0.0395], [0, 0.04]], paint(Skin.lens, 60, 84, 128));
  for (const [y, r, high] of [[0.046, 0.0085, 0.009], [-0.05, 0.007, 0.006], [-0.034, 0.0045, 0.005]]) lathe(m, silver, [[r, 0.029], [r, 0.031 + high - 0.001], [r - 0.001, 0.031 + high], [0, 0.031 + high]], { y });
  m.box(paint(Skin.gloss, 200, 206, 214), -0.0185, 0.042, 0.02, -0.017, 0.056, 0.028, true);
  return { solid: m };
}

// ---- To drink ---------------------------------------------------------------

/** What is printed around it, with its middle towards the player. */
const label = (m: Mesh, name: string, r: number, low: number, high: number) => {
  const region = LABELS[name as Label];
  if (region) m.at(0, 0, 0, Math.PI / 2, () => m.round(paint(Skin.label, 255, 255, 255), 0, 0, [[r, low], [r, high]], 32, region));
};

/** `left` is how much is still in it, from 1 to 0. */
function bottle(id: string, [inside, cap]: [string, string], left: number): Held {
  const [m, clear] = [new Mesh(), new Mesh()];
  const [low, high, r] = [-0.1, 0.078, 0.0325];
  // Clear plastic with five feet, a waist and a shoulder. The extra number is how high the drink stands in it.
  const level = mix(low + 0.006, high - 0.004, left);
  const wall: P2[] = [[0, low + 0.006], [0.014, low + 0.003], [0.024, low], [0.0305, low + 0.004], [r, low + 0.012], [r, -0.062], [r - 0.0015, -0.058], [r, -0.054], [r, 0.02], [0.0315, 0.034], [0.028, 0.049], [0.021, 0.063], [0.0148, 0.074], [0.0124, high], [0.0124, high + 0.012]];
  lathe(clear, dye(Skin.bottle, inside), wall, { sides: 32, extra: level });
  lathe(clear, paint(Skin.bottle, 240, 244, 248), [[0.0128, high + 0.002], [0.0162, high + 0.003], [0.0162, high + 0.005], [0.0128, high + 0.006]], { sides: 24, extra: -9 });
  label(m, id, r + 0.0004, -0.046, 0.022);
  // The lid is off as soon as one drinks.
  if (left > 0.99) {
    lathe(m, dye(Skin.gloss, cap), [[0.0143, high + 0.006], [0.0148, high + 0.008], [0.0148, high + 0.02], [0.0135, high + 0.0222], [0, high + 0.0225]], { sides: 28 });
  }
  return { solid: m, clear };
}

function can(id: string, [body, top]: [string, string], left: number): Held {
  const m = new Mesh();
  const [low, high, r] = [-0.062, 0.058, 0.0298];
  const metal = dye(Skin.metal, top);
  lid(m, metal, 0.021, low + 0.004, -1);
  lathe(m, metal, [[0.021, low + 0.004], [0.0225, low], [0.0265, low + 0.004], [r, low + 0.012]], { sides: 32 });
  if (id in LABELS) label(m, id, r, low + 0.012, high - 0.012);
  else lathe(m, dye(Skin.gloss, body), [[r, low + 0.012], [r, high - 0.012]], { sides: 32 });
  lathe(m, metal, [[r, high - 0.012], [0.0272, high - 0.004], [0.0262, high], [0.0252, high - 0.0005], [0.0246, high - 0.004]], { sides: 32 });
  lid(m, metal, 0.0247, high - 0.004, 1, 32);
  // The opening, dark once it was pulled open, and the ring that does it.
  const hole = left > 0.99 ? dye(Skin.metal, top) : paint(Skin.plain, 14, 12, 12);
  m.at(-0.0125, 0, high - 0.0036, 0, () => lid(m, hole, 0.0085, 0, 1, 16));
  m.at(0.004, 0, high - 0.003, 0, () => {
    m.box(metal, -0.006, -0.0045, 0, 0.0125, 0.0045, 0.0009, true);
    lid(m, paint(Skin.plain, 60, 60, 62), 0.0028, 0.001, 1, 12);
  });
  return { solid: m };
}

/** Coffee in a paper cup, with its lid. */
function cup(id: string, [sleeve]: [string, string]): Held {
  const m = new Mesh();
  const white = paint(Skin.paper, 240, 238, 232);
  lid(m, white, 0.0285, -0.056, -1);
  lathe(m, white, [[0.0285, -0.056], [0.0295, -0.056], [0.0405, 0.052]], { sides: 36 });
  lathe(m, dye(Skin.paper, sleeve), [[0.0332, -0.03], [0.0338, -0.0302], [0.0393, 0.026], [0.0387, 0.0262]], { sides: 36 });
  label(m, id, 0.0385, -0.018, 0.02);
  const plastic = paint(Skin.gloss, 34, 30, 28);
  lathe(m, plastic, [[0.0405, 0.05], [0.0425, 0.052], [0.0425, 0.0565], [0.0405, 0.059], [0.0385, 0.066], [0.0365, 0.0665], [0.035, 0.063], [0, 0.0628]], { sides: 36 });
  m.box(paint(Skin.plain, 8, 7, 7), -0.031, -0.0045, 0.0625, -0.0285, 0.0045, 0.0637, true);
  return { solid: m };
}

// ---- To eat -------------------------------------------------------------------

function riceball(left: number): Held {
  const m = new Mesh();
  const corners: P2[] = [[-0.044, -0.034], [0.044, -0.034], [0, 0.046]];
  const whole = rounded(corners, 0.0145, 7);
  const [low, high] = [-0.034, 0.041];
  const rice = left > 0.99 ? whole : bitten(whole, mix(low + 0.012, high, left));
  cake(m, paint(Skin.rice, 240, 240, 234), rice, 0.032, { bulge: 0.3 });
  // A sheet of seaweed goes around its lower half.
  const strip = rounded([[-0.0195, -0.0352], [0.0195, -0.0352], [0.0195, Math.min(0.004, mix(low + 0.006, high, left) - 0.006)], [-0.0195, Math.min(0.004, mix(low + 0.006, high, left) - 0.006)]], 0.001, 1);
  if (strip.some(([, z]) => z > -0.03)) cake(m, paint(Skin.seaweed, 28, 40, 30), strip, 0.0338, { bulge: 0.04 });
  return { solid: m };
}

/** Round buns: melon bread with its sugar crust, sweet bean bread, and white steamed ones. */
function bun(id: string, [top, inside]: [string, string], left: number): Held {
  const m = new Mesh();
  const steamed = id === "steamed-bun";
  const r = steamed ? 0.043 : 0.049;
  const circle = arc(40, (t) => [Math.cos(t * TAU) * r, Math.sin(t * TAU) * r + 0.004]).slice(0, 40);
  const cut = mix(-r + 0.016, r + 0.002, left);
  cake(m, dye(steamed ? Skin.dough : Skin.crust, top), left > 0.99 ? circle : bitten(circle, cut), 0.04, { bulge: 0.55, extra: id === "melon-bread" ? 1 : 0 });
  // What one sees where it was bitten: white dough around the filling.
  if (left < 0.99) {
    const half = Math.sqrt(Math.max(1e-6, r * r - (cut - 0.004) ** 2));
    m.at(0, 0, 0, 0, () => ball(m, dye(Skin.dough, inside), [0, 0, cut - 0.0105], Math.min(0.0155, half * 0.5), 0.005, 14));
  }
  // A paper bag around the lower half, which one rolls down for the last bites.
  paperBag(m, 0.05, 0.026, -0.058, Math.min(-0.004, cut - 0.02));
  return { solid: m };
}
/** What one holds warm food with: a flat paper bag, open at the top. */
function paperBag(m: Mesh, wide: number, thick: number, low: number, high: number): void {
  const color = paint(Skin.paper, 236, 232, 222);
  const row = (z: number, by: number) => arc(28, (t) => [Math.cos(t * TAU), Math.sin(t * TAU)]).slice(0, 28).map(([c, s], k): P3 => [Math.sign(c) * Math.abs(c) ** 0.8 * thick * mix(0.25, 1, by), Math.sign(s) * Math.abs(s) ** 0.6 * wide, z + (z === high ? (k % 2) * 0.0024 : 0)]);
  skin(m, color, [row(low, 0), row(mix(low, high, 0.35), 0.75), row(mix(low, high, 0.7), 1), row(high, 1)], { closed: true, spot: (i, k) => [k * 0.01, i * 0.02] });
}

/** A cake in the shape of a sea bream, from its tail up. */
function fish(left: number): Held {
  const m = new Mesh();
  const half: P2[] = [[0.013, -0.04], [0.031, -0.058], [0.027, -0.034], [0.022, -0.022], [0.031, -0.004], [0.036, 0.016], [0.034, 0.036], [0.026, 0.053], [0.013, 0.064], [0, 0.067]];
  // The fin on its back makes one side wider than the other.
  const outline: P2[] = [...half.map(([y, z]): P2 => [y + (z > -0.01 && z < 0.045 ? 0.005 : 0), z]), ...half.slice(0, -1).reverse().map(([y, z]): P2 => [-y, z])];
  const smooth = outline.flatMap((p, i) => {
    const n = outline.length;
    const [a, b, c] = [outline[(i + n - 1) % n], outline[(i + 1) % n], outline[(i + 2) % n]];
    return [p, [0, 1].map((k) => (-a[k] + 9 * p[k] + 9 * b[k] - c[k]) / 16) as P2];
  });
  const cut = mix(-0.03, 0.068, left);
  cake(m, paint(Skin.crust, 206, 142, 72), left > 0.99 ? smooth : bitten(smooth, cut), 0.031, { bulge: 0.5, extra: 2 });
  if (left < 0.99) ball(m, paint(Skin.sauce, 62, 26, 24), [0, 0, cut - 0.0095], 0.0125, 0.0045, 14);
  paperBag(m, 0.036, 0.021, -0.07, -0.022);
  return { solid: m };
}

/** Three small balls on a stick: pink, white and green. The upper ones go first. */
function skewer(left: number): Held {
  const m = new Mesh();
  lathe(m, paint(Skin.paper, 214, 184, 134), [[0.0016, -0.07], [0.0018, 0.1], [0.0002, 0.106]], { sides: 8 });
  const colors: P3[] = [[132, 168, 84], [246, 244, 236], [242, 158, 172]];
  const count = Math.ceil(left * 3 - 0.01);
  colors.slice(0, count).forEach((color, i) => ball(m, { stuff: Skin.dough, color }, [0, 0, 0.03 + i * 0.0265], 0.0148, 0.0138, 22));
  return { solid: m };
}

/** Six balls of dough with octopus in a paper boat, which lies on the flat hand. */
function boat(left: number): Held {
  const m = new Mesh();
  const card = paint(Skin.paper, 232, 206, 152);
  const [x1, y1, x2, y2, high] = [0.052, 0.036, 0.074, 0.05, 0.026];
  m.floor(card, -x1, -y1, x1, y1, 0.0015);
  const [a, b]: [P3[], P3[]] = [[[-x1, -y1, 0], [x1, -y1, 0], [x1, y1, 0], [-x1, y1, 0]], [[-x2, -y2, high], [x2, -y2, high], [x2, y2, high], [-x2, y2, high]]];
  for (let k = 0; k < 4; k++) m.quad(card, [a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]], [[0, 0], [0.1, 0], [0.1, 0.03], [0, 0.03]]);
  const count = Math.ceil(left * 6 - 0.01);
  for (let i = 0; i < count; i++) {
    const [x, y] = [((i % 3) - 1) * -0.036, i < 3 ? 0.0185 : -0.0185];
    ball(m, paint(Skin.crust, 196, 128, 62), [x, y, 0.0195], 0.0182, 0.0172, 18);
    // Brown sauce runs over it, with white lines and green powder.
    lathe(m, paint(Skin.sauce, 74, 34, 18), arc(6, (t) => [Math.sin(t * 0.95) * 0.0191, 0.0195 + Math.cos(t * 0.95) * 0.0181]).reverse(), { sides: 14, x, y, extra: 1 });
  }
  for (const s of count ? [-1, 1] : []) m.string(paint(Skin.paper, 222, 196, 150), [-0.036 * s, 0.0185 * s, 0.03], [-0.042 * s, 0.0185 * s + 0.004, 0.082], 0.0022);
  return { solid: m };
}

/** Soft ice cream, wound up on a wafer cone. */
function cone([cream]: [string, string], left: number): Held {
  const m = new Mesh();
  lathe(m, paint(Skin.crust, 214, 158, 88), [[0.004, -0.085], [0.0075, -0.083], [0.0225, 0.022], [0.0262, 0.0235], [0.0268, 0.04], [0.0245, 0.0405], [0.0235, 0.034]], { sides: 28, extra: 3 });
  lid(m, dye(Skin.cream, cream), 0.0237, 0.036, 1, 28);
  if (left > 0.12) {
    // A roll of cream that goes round and round, and gets smaller.
    const [turns, steps, sides] = [3.2 * Math.min(1, left + 0.1), 18, 10];
    const rows = Array.from({ length: Math.round(turns * steps) + 1 }, (_, i) => {
      const t = i / steps;
      const done = Math.min(1, t / 3.2);
      const [far, r, z] = [0.0172 * (1 - done) ** 0.8, 0.0128 * (1 - done) ** 0.55 + 0.0012, 0.043 + done * 0.062];
      return Array.from({ length: sides }, (_, k): P3 => {
        const [c, s] = [Math.cos((k / sides) * TAU), Math.sin((k / sides) * TAU)];
        return [Math.cos(t * TAU) * (far + c * r), Math.sin(t * TAU) * (far + c * r), z + s * r];
      });
    });
    skin(m, dye(Skin.cream, cream), rows.reverse(), { closed: true });
  }
  return { solid: m };
}

/** Bread without a crust, with egg between two slices, cut into triangles. */
function sandwich(left: number): Held {
  const m = new Mesh();
  const whole = rounded([[-0.05, -0.03], [0.05, -0.03], [0.05, 0.062]], 0.004, 3);
  const cut = mix(-0.018, 0.063, left);
  const outline = left > 0.99 ? whole : bitten(whole, cut);
  for (const [x, thick, color] of [[-0.0105, 0.0105, [246, 242, 230]], [0, 0.0115, [246, 206, 88]], [0.0105, 0.0105, [246, 242, 230]]] as [number, number, P3][])
    cake(m, { stuff: Skin.dough, color }, color[1] < 210 ? outline.map(([y, z]): P2 => [y * 0.985, z * 0.985]) : outline, thick, { bulge: 0.12, x, extra: 1 });
  return { solid: m };
}

const FOOD: Record<string, (id: string, colors: [string, string], left: number) => Held> = {
  bottle,
  can,
  cup: (id, colors) => cup(id, colors),
  riceball: (_, __, left) => riceball(left),
  bun,
  fish: (_, __, left) => fish(left),
  skewer: (_, __, left) => skewer(left),
  boat: (_, __, left) => boat(left),
  cone: (_, colors, left) => cone(colors, left),
  sandwich: (_, __, left) => sandwich(left),
};
export type FoodShape = "bottle" | "can" | "cup" | "riceball" | "bun" | "fish" | "skewer" | "boat" | "cone" | "sandwich";
const TOOL: Record<string, () => Held> = { umbrella, torch, phone, camera };

/** Something as it lies in the hand, with so much of it left. */
export const shapeOf = ({ id, shape, colors }: { id: string; shape?: FoodShape; colors?: [string, string] }, left = 1): Held => (shape ? FOOD[shape](id, colors!, left) : TOOL[id]());

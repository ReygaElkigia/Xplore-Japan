import { LARGE, type Picture, shapeOf } from "./art";
import { FRAMES, type Program, program, SPECIAL } from "./billboards";
import type { Site } from "./landmarks";
import { Mesh, type P2, type P3, type Region, Stuff } from "./mesh";
import { paint, roof, SIDES, spread } from "./temple";

/** Large signs, gates and statues at the places people know them from. Fronts are at y < 0. */

const DARK = paint(Stuff.Plain, 40, 42, 46);
const STEEL = paint(Stuff.Plain, 128, 132, 136);
const RED = paint(Stuff.Plain, 214, 44, 30);
const SHELL = paint(Stuff.Lacquer, 206, 44, 26);
const PALE = paint(Stuff.Lacquer, 246, 224, 196);
const WHITE = paint(Stuff.Plain, 240, 238, 232);
const LIT = paint(Stuff.LitSheet, 255, 255, 255);
const PRINT = paint(Stuff.Art, 255, 255, 255);
const BRONZE = paint(Stuff.Lacquer, 92, 82, 60);
const GRANITE = paint(Stuff.Stone, 176, 174, 170);

/** A video screen on a wall that shows the pictures of a program one after the other. */
function screen(name: Program, z: number, w: number, h = w / 2): () => Mesh {
  return () => {
    const m = new Mesh();
    m.box(DARK, -w / 2 - 0.35, -0.55, z - 0.35, w / 2 + 0.35, 0.6, z + h + 0.35, true);
    const [a, b, c, d] = program(name);
    m.quad(paint(Stuff.Screen, 255, 255, 255), [[-w / 2, -0.58, z], [w / 2, -0.58, z], [w / 2, -0.58, z + h], [-w / 2, -0.58, z + h]], [[a, b], [c, b], [c, d], [a, d]], undefined, FRAMES);
    return m;
  };
}

/** Lit pictures side by side in one frame. */
function board(pictures: Region[], z: number, w: number, h: number, color = LIT): () => Mesh {
  return () => {
    const m = new Mesh();
    const all = pictures.length * w;
    m.box(DARK, -all / 2 - 0.2, -0.4, z - 0.2, all / 2 + 0.2, 0.6, z + h + 0.2, true);
    pictures.forEach((picture, i) => m.wall(color, [-all / 2 + i * w + 0.06, -0.43], [-all / 2 + (i + 1) * w - 0.06, -0.43], z, z + h, picture, color === PRINT ? 1 : 0));
    // Lamps on arms above.
    for (let x = -all / 2 + 1; x < all / 2; x += 2.4) m.bar(STEEL, [x, -0.3, z + h + 0.25], [x, -1.3, z + h + 0.55], 0.07);
    return m;
  };
}

/** The same with posters from art.ts, each so many metres wide. */
const photos = (pictures: Picture[], z: number, w: number) => board(pictures.map(({ region }) => region), z, w, w * shapeOf(pictures[0]), PRINT);

/** A round body from rings along a line, for animals. */
function blob(m: Mesh, color: ReturnType<typeof paint>, x: number, y: number, z: number, w: number, h: number, sides = 14): void {
  m.round(color, x, y, spread(-1, 1, 8).map((t): P2 => [Math.sqrt(Math.max(0, 1 - t * t)) * w, z + t * h]), sides);
}
const limb = (m: Mesh, color: ReturnType<typeof paint>, points: P3[], from: number, to: number) => m.tube(color, points, from, to);

/** A giant crab above the door of a seafood restaurant. */
function crab(): Mesh {
  const m = new Mesh();
  m.box(WHITE, -4.6, -0.3, 4.4, 4.6, 0.5, 9.8, true);
  // The shell, seen from above and hung flat on the wall.
  const edge = spread(0, 2 * Math.PI, 20).map((a): P2 => [Math.cos(a) * 1.9, Math.sin(a) * 1.35 + 7.1 + (Math.sin(a) > 0 ? 0.1 : 0)]);
  for (let i = 1; i < edge.length; i++) {
    const [[x0, z0], [x1, z1]] = [edge[i - 1], edge[i]];
    const inner = (x: number, z: number): P3 => [x * 0.55, -1.35, 7.1 + (z - 7.1) * 0.55];
    m.quad(SHELL, [[x0, -0.5, z0], [x1, -0.5, z1], inner(x1, z1), inner(x0, z0)]);
    m.quad(SHELL, [[0, -1.5, 7.1], [0, -1.5, 7.1], inner(x1, z1), inner(x0, z0)]);
  }
  for (const s of SIDES) {
    for (const [i, up] of [0.9, 0.3, -0.35, -1].entries()) limb(m, SHELL, [[s * 1.5, -0.7, 7 + up * 0.7], [s * 3, -1.2, 7.5 + up * 1.2], [s * (4.3 - i * 0.1), -0.8, 6.6 + up * 1.5]], 0.42, 0.2);
    limb(m, SHELL, [[s * 1.3, -0.8, 7.9], [s * 2.5, -1.3, 8.5], [s * 2.2, -1.4, 9.4]], 0.5, 0.5);
    // Claws.
    limb(m, SHELL, [[s * 2.2, -1.4, 9.3], [s * 2.6, -1.4, 10.1], [s * 2.1, -1.4, 10.9]], 0.75, 0.3);
    limb(m, PALE, [[s * 2.1, -1.4, 9.5], [s * 1.6, -1.4, 10.1], [s * 1.85, -1.4, 10.7]], 0.5, 0.2);
    limb(m, SHELL, [[s * 0.45, -1.1, 8.3], [s * 0.5, -1.3, 8.85]], 0.18, 0.16);
    blob(m, DARK, s * 0.5, -1.3, 9, 0.2, 0.2, 8);
  }
  // Below it are the signs of the shops.
  m.box(RED, -4.6, -0.5, 3.95, 4.6, 0.4, 4.4, true);
  return m;
}

/** An octopus with a headband, over a stall for fried octopus balls. */
function octopus(): Mesh {
  const m = new Mesh();
  const skin = paint(Stuff.Lacquer, 226, 70, 48);
  blob(m, skin, 0, -1.2, 7.4, 1.75, 1.75, 18);
  m.round(WHITE, 0, -1.2, [[1.72, 7.7], [1.76, 8.15]], 18);
  for (const s of SIDES) {
    blob(m, WHITE, s * 0.6, -2.72, 7.15, 0.36, 0.42, 10);
    blob(m, DARK, s * 0.56, -3.0, 7.15, 0.17, 0.22, 8);
    limb(m, WHITE, [[s * 1.6, -1.1, 7.95], [s * 2.2, -1.1, 8.5]], 0.28, 0.18);
  }
  m.round(paint(Stuff.Lacquer, 240, 150, 110), 0, -2.9, [[0.16, 6.35], [0.3, 6.6], [0.3, 6.75], [0.12, 6.9]], 10);
  // Arms that curl up at their ends, with suckers below.
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 2 * Math.PI + 0.2;
    const line = [0.8, 1.55, 2.4, 3.05, 3.3, 3.05, 2.7, 2.72].map((r, i): P3 => [Math.cos(a) * r, -1.2 + Math.sin(a) * r * 0.55, [6.35, 5.65, 5.3, 5.4, 5.95, 6.4, 6.25, 5.95][i]]);
    limb(m, skin, line, 0.95, 0.16);
    for (const [r, z, size] of [[1.9, 5.13, 0.17], [2.4, 4.98, 0.15], [2.8, 5.02, 0.12]]) blob(m, PALE, Math.cos(a) * r, -1.2 + Math.sin(a) * r * 0.55, z, size, 0.07, 8);
  }
  // A dish with six of them.
  for (let i = 0; i < 6; i++) blob(m, paint(Stuff.Lacquer, 190, 116, 44), -2.6 + i * 1.04, -0.9, 4.6, 0.5, 0.48, 10);
  m.box(paint(Stuff.Boards, 214, 168, 104), -3.4, -1.6, 3.95, 3.4, 0.4, 4.2, true);
  return m;
}

/** A pufferfish lantern that hangs over the street. */
function pufferfish(): Mesh {
  const m = new Mesh();
  const [back, belly] = [paint(Stuff.Glow, 98, 92, 74), paint(Stuff.Glow, 236, 228, 206)];
  const ring = (t: number) => Math.sqrt(Math.max(0, 1 - t * t));
  const cuts = spread(-1, 1, 10);
  // The body lies along y, away from the wall.
  for (let i = 1; i < cuts.length; i++)
    for (let k = 0; k < 16; k++) {
      const on = (t: number, n: number): P3 => { const a = (n / 16) * 2 * Math.PI; return [Math.cos(a) * ring(t) * 1.35, -2.7 + t * 1.9, 6.4 + Math.sin(a) * ring(t) * 1.45]; };
      m.quad(k < 8 ? back : belly, [on(cuts[i - 1], k), on(cuts[i - 1], k + 1), on(cuts[i], k + 1), on(cuts[i], k)]);
    }
  for (const s of SIDES) {
    blob(m, WHITE, s * 0.95, -3.7, 6.95, 0.3, 0.34, 10);
    blob(m, DARK, s * 1.12, -3.78, 6.95, 0.18, 0.22, 8);
    m.quad(back, [[s * 1.25, -2.9, 6.3], [s * 2.1, -2.3, 6.8], [s * 2.1, -2.0, 5.9], [s * 1.25, -2.3, 6]]);
  }
  m.quad(back, [[0, -0.95, 6.3], [0, -0.1, 7.1], [0, -0.1, 5.6], [0, -0.95, 6.3]]);
  blob(m, paint(Stuff.Glow, 224, 150, 130), 0, -4.62, 6.3, 0.26, 0.16, 8);
  for (const y of [-3.6, -1.8]) m.bar(DARK, [0, y, 7.6], [0, y, 9], 0.05);
  m.bar(STEEL, [0, 0.3, 9], [0, -4.4, 9], 0.14);
  return m;
}

/** A gate of steel and light across a street. */
function streetGate(picture: Region, wide: number, high: number): () => Mesh {
  return () => {
    const m = new Mesh();
    const half = wide / 2;
    for (const s of SIDES) {
      m.box(RED, s * half - 0.35, -0.35, -0.5, s * half + 0.35, 0.35, high + 2.6);
      for (let z = 0.8; z < high; z += 0.55) for (const y of [-0.38, 0.38]) m.box(paint(Stuff.Glow, 255, 226, 150), s * half - 0.09, y - 0.04, z, s * half + 0.09, y + 0.04, z + 0.18);
    }
    m.box(RED, -half - 0.6, -0.5, high, half + 0.6, 0.5, high + 2.3, true);
    m.wall(LIT, [-half + 0.1, -0.54], [half - 0.1, -0.54], high + 0.2, high + 2.1, picture);
    m.wall(LIT, [half - 0.1, 0.54], [-half + 0.1, 0.54], high + 0.2, high + 2.1, picture);
    // Bulbs around the letters, and an arch on top.
    for (const y of [-0.56, 0.56]) for (const x of spread(-half, half, Math.round(wide * 2.5))) for (const z of [high + 0.08, high + 2.2]) m.box(paint(Stuff.Glow, 255, 236, 170), x - 0.07, y - 0.05, z - 0.07, x + 0.07, y + 0.05, z + 0.07);
    const arch = spread(-1, 1, 14).map((t): P3 => [t * half, 0, high + 2.3 + (1 - t * t) * 1.5]);
    for (let i = 1; i < arch.length; i++) {
      m.bar(paint(Stuff.Glow, 255, 90, 70), arch[i - 1], arch[i], 0.22);
      m.bar(RED, arch[i], [arch[i][0], 0, high + 2.3], 0.1);
    }
    return m;
  };
}

/** The loyal dog in front of Shibuya Station, sitting on its plinth and looking ahead. */
function dog(): Mesh {
  const m = new Mesh();
  m.box(GRANITE, -0.95, -0.9, -0.4, 0.95, 0.9, 0.2);
  m.box(GRANITE, -0.66, -0.6, 0.2, 0.66, 0.6, 1.42);
  m.box(GRANITE, -0.72, -0.66, 1.42, 0.72, 0.66, 1.52, true);
  m.box(BRONZE, -0.42, -0.625, 0.75, 0.42, -0.59, 1.1);
  m.at(0, 0.04, 1.52, 0, () => {
    // From the rump up the back to the neck, and from there to the nose.
    m.loft(BRONZE, [[0, 0.36, 0.08, 0.03, 0.03], [0, 0.31, 0.15, 0.15, 0.13], [0, 0.21, 0.27, 0.185, 0.17], [0, 0.09, 0.43, 0.175, 0.18], [0, -0.01, 0.57, 0.165, 0.18], [0, -0.06, 0.69, 0.135, 0.155], [0, -0.07, 0.8, 0.11, 0.125], [0, -0.07, 0.88, 0.05, 0.05]], 18, 4);
    m.loft(BRONZE, [[0, 0.06, 0.88, 0.02, 0.02], [0, 0.03, 0.885, 0.085, 0.085], [0, -0.05, 0.895, 0.128, 0.118], [0, -0.14, 0.88, 0.118, 0.103], [0, -0.205, 0.85, 0.08, 0.075], [0, -0.27, 0.832, 0.06, 0.056], [0, -0.335, 0.828, 0.05, 0.046], [0, -0.36, 0.828, 0.01, 0.01]], 16, 4);
    // The thick fur of the chest.
    m.loft(BRONZE, [[0, -0.12, 0.74, 0.02, 0.02], [0, -0.14, 0.66, 0.1, 0.06], [0, -0.13, 0.54, 0.12, 0.08], [0, -0.09, 0.42, 0.09, 0.06], [0, -0.06, 0.36, 0.02, 0.02]], 14, 3);
    const eye = paint(Stuff.Lacquer, 34, 30, 24);
    m.loft(eye, [[0, -0.345, 0.856, 0.006, 0.006], [0, -0.358, 0.85, 0.022, 0.016], [0, -0.37, 0.842, 0.006, 0.006]], 8, 2);
    m.bar(eye, [-0.034, -0.334, 0.806], [0.034, -0.334, 0.806], 0.006);
    limb(m, BRONZE, [[0.02, 0.33, 0.12], [0.09, 0.42, 0.17], [0.11, 0.41, 0.3], [0.05, 0.32, 0.35], [0, 0.29, 0.29]], 0.11, 0.06);
    // A collar.
    for (let i = 0; i < 16; i++) {
      const on = (k: number): P3 => [Math.cos((k / 8) * Math.PI) * 0.135, -0.065 + Math.sin((k / 8) * Math.PI) * 0.155, 0.74 + Math.sin((k / 8) * Math.PI) * 0.05];
      m.bar(eye, on(i), on(i + 1), 0.022);
    }
    for (const s of SIDES) {
      m.loft(eye, [[s * 0.066, -0.184, 0.912, 0.004, 0.004], [s * 0.069, -0.196, 0.904, 0.015, 0.011], [s * 0.066, -0.208, 0.896, 0.004, 0.004]], 8, 2);
      // One ear stands up, the other one hangs a little.
      const tip: P3 = s < 0 ? [s * 0.09, -0.07, 1.075] : [s * 0.15, -0.115, 1.01];
      const base: P3[] = [[s * 0.022, -0.085, 0.985], [s * 0.124, -0.07, 0.94], [s * 0.112, 0, 0.945], [s * 0.03, 0, 0.985]];
      base.forEach((from, i) => m.quad(BRONZE, [from, base[(i + 1) % 4], tip, tip]));
      limb(m, BRONZE, [[s * 0.1, -0.06, 0.5], [s * 0.1, -0.08, 0.3], [s * 0.085, -0.14, 0.05]], 0.13, 0.075);
      m.loft(BRONZE, [[s * 0.085, -0.09, 0.03, 0.02, 0.02], [s * 0.085, -0.13, 0.035, 0.045, 0.036], [s * 0.085, -0.19, 0.03, 0.05, 0.034], [s * 0.085, -0.235, 0.022, 0.02, 0.018]], 10, 2);
      // The hind leg is folded, with its foot flat on the stone.
      m.loft(BRONZE, [[s * 0.15, 0.33, 0.14, 0.02, 0.03], [s * 0.165, 0.25, 0.17, 0.065, 0.13], [s * 0.17, 0.13, 0.19, 0.07, 0.155], [s * 0.165, 0.02, 0.17, 0.05, 0.1], [s * 0.16, -0.04, 0.15, 0.015, 0.03]], 12, 3);
      m.loft(BRONZE, [[s * 0.17, 0.2, 0.03, 0.02, 0.02], [s * 0.17, 0.12, 0.035, 0.045, 0.036], [s * 0.17, -0.02, 0.032, 0.05, 0.034], [s * 0.17, -0.09, 0.022, 0.02, 0.018]], 10, 2);
    }
  });
  return m;
}

/** A shrine gate of two posts and two beams. */
function torii(wide: number, high: number): () => Mesh {
  return () => {
    const m = new Mesh();
    const half = wide / 2;
    const r = wide * 0.045;
    for (const s of SIDES) {
      m.round(RED, s * half, 0, [[r * 1.12, 0.6], [r, high * 0.86]], 16);
      m.round(DARK, s * half, 0, [[r * 1.4, -0.6], [r * 1.4, 0.7], [0, 0.75]], 16);
    }
    m.box(RED, -half * 1.2, -r * 0.6, high * 0.66, half * 1.2, r * 0.6, high * 0.66 + r * 2, true);
    m.box(RED, -r * 0.8, -r * 0.5, high * 0.66 + r * 2, r * 0.8, r * 0.5, high * 0.86);
    // The top beam curves up at both ends.
    const line = spread(-1, 1, 12).map((t): P3 => [t * half * 1.42, 0, high * 0.86 + t * t * r * 1.6]);
    m.beam(RED, line, r * 2, r * 1.9);
    m.beam(DARK, line.map(([x, y, z]): P3 => [x * 1.02, y, z + r * 1.9]), r * 2.6, r * 0.9);
    return m;
  };
}

/** One of the two lions of stone that guard a gate. The right one opens its mouth, the left one keeps it shut. */
function guardian(side: number): Mesh {
  const m = new Mesh();
  const stone = paint(Stuff.Stone, 158, 155, 146);
  m.box(GRANITE, -1.05, -1.25, -0.4, 1.05, 1.25, 0.2);
  m.box(GRANITE, -0.84, -1.04, 0.2, 0.84, 1.04, 0.42);
  m.box(GRANITE, -0.6, -0.8, 0.42, 0.6, 0.8, 1.36);
  m.box(GRANITE, -0.7, -0.9, 1.36, 0.7, 0.9, 1.54, true);
  // They sit, and turn a little to each other.
  m.at(0, 0.06, 1.54, side * -0.35, () => {
    limb(m, stone, [[0, 0.36, 0.26], [0, 0.12, 0.52], [0, -0.1, 0.84]], 0.62, 0.46);
    for (const s of SIDES) {
      blob(m, stone, s * 0.2, 0.24, 0.24, 0.23, 0.27);
      blob(m, stone, s * 0.25, -0.06, 0.08, 0.13, 0.09);
      limb(m, stone, [[s * 0.15, -0.14, 0.74], [s * 0.19, -0.25, 0.4], [s * 0.17, -0.27, 0.06]], 0.24, 0.17);
      blob(m, stone, s * 0.17, -0.34, 0.07, 0.115, 0.085);
      // Ears that hang down, and brows over deep eyes.
      limb(m, stone, [[s * 0.15, -0.14, 1.27], [s * 0.27, -0.16, 1.2], [s * 0.29, -0.2, 1.06]], 0.13, 0.05);
      limb(m, stone, [[s * 0.03, -0.43, 1.13], [s * 0.11, -0.43, 1.18], [s * 0.19, -0.35, 1.14]], 0.07, 0.05);
      blob(m, paint(Stuff.Stone, 60, 58, 54), s * 0.095, -0.425, 1.09, 0.035, 0.032, 8);
    }
    blob(m, stone, 0, -0.2, 1.07, 0.26, 0.24);
    // The muzzle, with a broad nose, and a jaw below it.
    const open = side > 0 ? 0.1 : 0.035;
    blob(m, stone, 0, -0.41, 1.02, 0.15, 0.075);
    blob(m, stone, 0, -0.54, 1.05, 0.06, 0.045, 10);
    blob(m, stone, 0, -0.38, 1.0 - open, 0.13, 0.06);
    if (side > 0) m.box(paint(Stuff.Stone, 52, 44, 40), -0.1, -0.46, 0.93, 0.1, -0.3, 0.98, true);
    // Curls all around the head and down the chest.
    for (let row = 0; row < 3; row++)
      for (let k = 0; k <= 8; k++) {
        const a = (k / 8 - 0.5) * (3.9 - row * 0.5);
        blob(m, stone, Math.sin(a) * (0.25 + row * 0.03), -0.12 + Math.cos(a) * (0.17 + row * 0.03), 1.2 - row * 0.15, 0.075, 0.08, 7);
      }
    for (const [x, z] of [[0, 0.82], [0.12, 0.8], [-0.12, 0.8], [0.06, 0.7], [-0.06, 0.7]]) blob(m, stone, x, -0.33, z, 0.07, 0.075, 7);
    // The tail stands up like a flame.
    limb(m, stone, [[0, 0.5, 0.2], [0, 0.6, 0.55], [0, 0.46, 1.0]], 0.24, 0.05);
    for (const s of SIDES) limb(m, stone, [[0, 0.52, 0.3], [s * 0.17, 0.58, 0.5], [s * 0.15, 0.5, 0.78]], 0.17, 0.04);
  });
  return m;
}

/** A red gate of two floors, as in front of Yasaka Shrine. */
function shrineGate(): Mesh {
  const m = new Mesh();
  const [vermilion, plaster, green] = [paint(Stuff.Plain, 206, 62, 34), paint(Stuff.Plain, 240, 236, 224), paint(Stuff.Lattice, 52, 104, 72)];
  // Broad steps up from the street.
  for (let i = 0; i < 12; i++) m.box(GRANITE, -7.5, -10 + i * 0.42, -3.4, 7.5, -4.6, -2.0 + i * 0.17);
  m.box(GRANITE, -6.6, -4.6, -4, 6.6, 4.6, 0.1);
  const xs = [-5, -1.9, 1.9, 5];
  for (const x of xs) for (const y of [-2.6, 0, 2.6]) m.post(vermilion, x, y, 0.1, 4.6, 0.26, 12);
  for (const s of SIDES) {
    m.box(plaster, Math.min(s * 1.9, s * 5), -2.5, 0.1, Math.max(s * 1.9, s * 5), 2.5, 4.4);
    for (const y of [-2.54, 2.54]) m.wall(green, y < 0 ? [s * 3.45 - 1.1, y] : [s * 3.45 + 1.1, y], y < 0 ? [s * 3.45 + 1.1, y] : [s * 3.45 - 1.1, y], 1, 3.6);
    for (const y of [-2.56, 2.56]) for (const z of [0.6, 3.8]) m.box(vermilion, s * 3.45 - 1.6, y - 0.05, z, s * 3.45 + 1.6, y + 0.05, z + 0.3);
  }
  const trim = { edge: vermilion, under: paint(Stuff.Rafters, 206, 62, 34), timber: vermilion, board: vermilion, gable: plaster, ridge: paint(Stuff.Plain, 78, 82, 90), ornament: paint(Stuff.Gold, 226, 182, 84) };
  m.box(vermilion, -5.8, -3.4, 4.5, 5.8, 3.4, 5.1, true);
  for (const y of [-3.5, 3.5]) {
    m.bar(vermilion, [-5.8, y, 5.9], [5.8, y, 5.9], 0.12);
    for (const x of spread(-5.8, 5.8, 10)) m.box(vermilion, x - 0.06, y - 0.06, 5.1, x + 0.06, y + 0.06, 6);
  }
  for (const x of xs) for (const y of [-2.3, 2.3]) m.post(vermilion, x * 0.92, y, 5.1, 7.7, 0.2, 10);
  m.box(plaster, -4.6, -2.2, 5.1, 4.6, 2.2, 7.7);
  for (const y of [-2.24, 2.24]) for (const x of [-3.1, 0, 3.1]) m.wall(green, y < 0 ? [x - 0.9, y] : [x + 0.9, y], y < 0 ? [x + 0.9, y] : [x - 0.9, y], 5.5, 7.2);
  roof(m, { w: 15.4, d: 10.4, z: 7.9, rise: 4.4, hip: 2.6, lift: 0.8, walls: [9.4, 4.6], scale: 0.85, trim });
  return m;
}

/** Four clock faces around the turret on the corner of Ginza 4-chome. They look exactly to the north, east, south and west. */
function clockTurret(): Mesh {
  const m = new Mesh();
  const stone = paint(Stuff.Plain, 214, 204, 182);
  m.box(stone, -3.1, -3.1, 27, 3.1, 3.1, 37.8);
  for (let k = 0; k < 4; k++) m.at(0, 0, 0, (k * Math.PI) / 2, () => {
    for (const x of [-2.7, 2.7]) m.box(stone, x - 0.4, -3.25, 26, x + 0.4, -3.1, 37.8);
    m.wall(paint(Stuff.Clock, 255, 255, 255), [-1.6, -3.16], [1.6, -3.16], 32.2, 35.4, [-1, -1, 1, 1], 1);
    m.wall(paint(Stuff.Panes, 236, 230, 214), [-1.6, -3.16], [1.6, -3.16], 27, 30.4, [0, 0, 3, 3]);
  });
  m.box(stone, -3.6, -3.6, 37.8, 3.6, 3.6, 38.6, true);
  m.round(paint(Stuff.Plain, 104, 134, 120), 0, 0, [[3.1, 38.6], [2.5, 40.2], [1.1, 41.2], [0.5, 43.2], [0, 43.8]], 8);
  return m;
}

/** Everything stands flat on a wall of a building that is really there. */
export const ATTRACTIONS: Site[] = [
  {
    lat: 35.6595,
    lon: 139.70055,
    sheet: "screens",
    buildings: [
      { east: -11.6, north: 29.1, turn: 7, make: screen("shibuya", 13, 15) },
      { east: 25.4, north: 14.6, turn: -44, make: screen("fashion", 9, 7.4) },
      { east: 25.4, north: 14.6, turn: -44, make: photos([LARGE.coffee], 14.6, 7.6) },
      { east: 23.6, north: 31, turn: -102, make: screen("night", 12, 13) },
      { east: 27.6, north: 51, turn: -102, make: photos([LARGE.jellyfish, LARGE.ramen], 9, 6.8) },
      { east: -44.7, north: -31, turn: 79, make: screen("akihabara", 15, 14) },
      { east: -47.4, north: -15.6, turn: 130, make: screen("fashion", 10, 9) },
      { east: -47.4, north: -15.6, turn: 130, make: photos([LARGE.fuji], 16, 9.4) },
      { east: -40, north: 27, turn: 85, make: photos([LARGE.actor], 9, 7.2) },
      { east: -14, north: -67.7, turn: 187, make: board([SPECIAL.welcome], 11, 14, 3.5) },
      { east: 12, north: -27, turn: 160, make: dog },
    ],
  },
  {
    lat: 34.66865,
    lon: 135.5023,
    sheet: "screens",
    buildings: [
      { east: 3.5, north: 13.8, make: crab },
      { east: -18, north: 14, make: octopus },
      { east: -9.6, north: -10, turn: 92, make: pufferfish },
      { east: 34.8, north: -10.5, turn: -89, make: board([SPECIAL.dotonbori], 9, 16, 8) },
      { east: 13, north: 13.7, make: screen("osaka", 9, 8) },
    ],
  },
  {
    // The bridge over the canal, with the walls of light along the water.
    lat: 34.66908,
    lon: 135.50128,
    sheet: "screens",
    buildings: [
      { east: -24, north: -16.6, turn: 182, make: screen("osaka", 9, 12) },
      { east: -11.6, north: -16.3, turn: 182, make: board([SPECIAL.osaka], 10, 13, 6.5) },
      { east: 20, north: -19.4, turn: 181, make: board([SPECIAL.dotonbori], 9, 18, 9) },
      { east: 36, north: -17.7, turn: 180, make: photos([LARGE.takoyaki, LARGE.fireworks], 8, 6) },
      { east: 13.2, north: 22, turn: -90, make: photos([LARGE.kimono, LARGE.gyudon], 9, 6) },
      { east: -15, north: 13.8, make: screen("night", 9, 13) },
      { east: 24, north: 14.6, make: photos([LARGE.sushi, LARGE.jellyfish, LARGE.ramen], 8, 6.4) },
    ],
  },
  {
    lat: 35.694,
    lon: 139.7012,
    sheet: "screens",
    // Two streets of the quarter begin at a gate.
    buildings: [
      { east: -15.5, north: -14.6, turn: -16.4, make: streetGate(SPECIAL.kabukicho, 8.6, 5.4) },
      { east: 104.5, north: -46.6, turn: -18, make: streetGate(SPECIAL.sakura, 6.4, 4.4) },
    ],
  },
  {
    lat: 35.69385,
    lon: 139.70153,
    sheet: "screens",
    buildings: [
      { east: 24.9, north: -3, turn: -107, make: screen("night", 11, 15) },
      { east: 27.8, north: 6.6, turn: -107, make: photos([LARGE.yakitori], 6, 4.8) },
    ],
  },
  {
    lat: 35.6997,
    lon: 139.7712,
    sheet: "screens",
    buildings: [
      { east: -27, north: 15.1, turn: -5, make: screen("akihabara", 11, 16) },
      { east: -9.3, north: 26, turn: 85, make: photos([LARGE.ramen, LARGE.latte, LARGE.fireworks], 12, 6.5) },
      { east: -8.4, north: 36, turn: 85, make: screen("akihabara", 26, 10) },
      { east: 36.4, north: 18, turn: -96, make: photos([LARGE.gyudon, LARGE.jellyfish, LARGE.tensoba], 10, 5.6) },
      { east: 32.7, north: -28, turn: -95, make: screen("fashion", 10, 9) },
      { east: 36.4, north: 18, turn: -96, make: board([SPECIAL.electric], 22, 15, 3.75) },
    ],
  },
  { lat: 35.003699, lon: 135.77793, flood: [0.8, 0.52, 0.3], buildings: [{ id: "bldg_93acca46-75ff-48d5-aaa5-c140c78ea8af", east: 0, north: 0, turn: -90, make: shrineGate }] },
  {
    // Wakamiya Avenue in Kamakura, with the second and third gate on the way to the shrine.
    lat: 35.3225,
    lon: 139.5535,
    axis: 26.94,
    buildings: [
      { east: 136.6, north: 143.3, make: torii(9.1, 10.4) },
      { east: -81.2, north: -291.6, make: torii(8, 9.2) },
      ...SIDES.map((s) => ({ east: -80 + s * 3.2 * 0.8915, north: -289 - s * 3.2 * 0.4531, make: () => guardian(s) })),
    ],
  },
  { lat: 35.67166, lon: 139.76503, buildings: [{ east: 1.9, north: -14.1, turn: 3, make: clockTurret }] },
];

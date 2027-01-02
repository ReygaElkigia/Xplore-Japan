import { type Band, bumper, grille, headLamp, metal, panes, plateBed, reflector, tailLamp, trim, seam } from "./car-paint";
import type { P2, P3 } from "./mesh";
import type { Pen, Point } from "./pen";
import { hypot } from "./shapes";
import type { Look, Shell } from "./shell";
import { Mark, type Piece, type Sheet } from "./sheet";
import type { CarSize } from "./traffic";

/** Surfaces of cars, by the numbers that the shader in car-shader.ts knows. */
export const CarStuff = {
  /** From the sheet: paint, glass and lamps. */
  Skin: 0,
  /** Paint of the car without a picture. */
  Coat: 1,
  /** Rubber, plastic and what is dark underneath. */
  Plain: 2,
  /** The outer side of a wheel, which blurs when it turns fast. */
  Rim: 3,
  /** A picture that is always lit, such as where a bus goes. */
  Sign: 5,
  /** Own colour, but smooth and shiny. */
  Shiny: 6,
} as const;
/** What moves a corner of a car. */
export const CarPart = { body: 0, wheel: 1, frontWheel: 2 } as const;

/** Heights along the car, as pairs of metres from its middle and metres over the road, from the front to the back. */
type Line = readonly P2[];

/** An outline seen from above, in metres. */
interface Outline {
  front: number;
  back: number;
  half: number;
  /** How round the corners are, and how far the middle stands out. */
  nose: number;
  tail: number;
  bowFront: number;
  bowBack: number;
}

/** What the inside looks like through the windows, see `cabin` in car-shader.ts. */
export interface Cabin {
  front: number;
  back: number;
  half: number;
  roof: number;
  belt: number;
  /** Where the driver sits, on the right. */
  seat: number;
  /** 1 for a bus full of seats, 2 for a truck with only one row. */
  kind?: 1 | 2;
  /** How much light the windows behind the driver let through. */
  dark?: number;
}

export interface CarKind extends CarSize {
  /** How many of a hundred cars are of this kind on small streets, and on large ones. */
  share: P2;
  wheel: { r: number; wide: number; front: number; back: number; aside: number; rim: number };
  low: number;
  belt: Line;
  metal: Outline;
  /** For each row: share of the height, and how far it stands back at the front, the side and the back. */
  rows: [share: number, front: number, side: number, back: number][];
  crown: number;
  glass?: { base: Outline; top: Outline; roof: Line; dome: number };
  cabin: Cabin;
  colors: [share: number, r: number, g: number, b: number][];
  paint: {
    metal(p: Pen, band: Band): void;
    glass?(p: Pen, band: Band): void;
    top?(p: Pen): void;
  };
  /** Mirrors, lamps on the roof, loads. */
  extras?(shell: Shell, sheet: Sheet, seed: number): void;
  plates?: [front: P2, back: P2];
  /** Carries people or goods for money, which shows on its plates. */
  business?: boolean;
}

/** A soft line through points that are sorted from the front to the back. */
function soft(line: Line): (x: number) => number {
  const slope = line.map((_, i) => {
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
    return (b[1] - a[1]) / (b[0] - a[0]);
  });
  return (x) => {
    if (x >= line[0][0]) return line[0][1];
    for (let i = 1; i < line.length; i++) {
      const [[x0, y0], [x1, y1]] = [line[i - 1], line[i]];
      if (x < x1) continue;
      const [w, t] = [x1 - x0, (x - x0) / (x1 - x0)];
      const [t2, t3] = [t * t, t * t * t];
      return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * w * slope[i - 1] + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * w * slope[i];
    }
    return line[line.length - 1][1];
  };
}

const [FACE, BEND, FLANK] = [5, 5, 8];
/** Half of an outline, from the middle of the front over one side to the middle of the back. */
function halfway({ front, back, half, nose, tail, bowFront, bowBack }: Outline): P2[] {
  const out: P2[] = [];
  const end = (at: number, way: number, corner: number, bow: number) => {
    const flat = half - corner;
    const x = (y: number) => at - way * bow * (y / half) ** 2;
    const face = Array.from({ length: FACE }, (_, i): P2 => [x((flat * i) / (FACE - 1)), (flat * i) / (FACE - 1)]);
    const deep = Math.min(corner * 1.15, corner + 0.1);
    const bend = Array.from({ length: BEND }, (_, i): P2 => {
      const a = ((i + 1) / BEND) * (Math.PI / 2);
      return [x(flat) - way * deep * (1 - Math.cos(a)), flat + corner * Math.sin(a)];
    });
    return [...face, ...bend];
  };
  const first = end(front, 1, nose, bowFront);
  const last = end(back, -1, tail, bowBack).reverse();
  const [a, b] = [first[first.length - 1][0], last[0][0]];
  out.push(...first);
  for (let i = 1; i < FLANK; i++) {
    const t = i / FLANK;
    out.push([a + (b - a) * t, half + 0.02 * Math.sin(Math.PI * t) * (half > 0.8 ? 1 : 0.5)]);
  }
  out.push(...last);
  return out;
}

const narrower = (o: Outline, front: number, side: number, back: number): Outline => ({
  ...o,
  front: o.front - front,
  back: o.back + back,
  half: o.half - side,
  nose: Math.max(0.03, o.nose - side * 0.5),
  tail: Math.max(0.03, o.tail - side * 0.5),
});

/** The way along an outline in centimetres, for the painter. `now` gives the outline at a height where it is another one. */
function bandOf(line: P2[], now?: (z: number) => P2[]): Band & { along: number[] } {
  const along = [0];
  for (let i = 1; i < line.length; i++) along.push(along[i - 1] + 100 * hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const [first, last] = [FACE + BEND - 1, line.length - FACE - BEND];
  return {
    along,
    end: along[along.length - 1],
    corners: [along[FACE + 1] * 0.5 + along[FACE + 2] * 0.5, along[line.length - FACE - 2] * 0.5 + along[line.length - FACE - 3] * 0.5],
    at(x, z) {
      const here = now && z !== undefined ? now(z) : line;
      if (x >= here[first][0]) return along[first] - (x - here[first][0]) * 100;
      for (let i = first + 1; i <= last; i++) if (x >= here[i][0]) return along[i] + ((x - here[i][0]) / (here[i - 1][0] - here[i][0])) * (along[i - 1] - along[i]);
      return along[last] + (here[last][0] - x) * 100;
    },
  };
}

/** The pictures of one kind of car. */
export interface CarPictures {
  metal: Piece;
  glass?: Piece;
  top?: Piece;
}

/** Pixels for each centimetre on the sheet, and how many centimetres fit side by side. */
export const FINE = 2.4;
const WIDEST = 2036 / FINE;

export function picturesOf(kind: CarKind): CarPictures {
  const { belt, metal: outline, glass, paint, low } = kind;
  const widest = bandOf(halfway(outline));
  const highest = Math.max(...belt.map(([, z]) => z)) * 100;
  const y = low * 100 - 3;
  // A bus is too long for the sheet at full size.
  const fine = (w: number) => Math.min(1, WIDEST / w);
  const pictures: CarPictures = { metal: { x: -2, y, w: widest.end + 4, h: highest - y + 5, fine: fine(widest.end + 4), paint: (p) => paint.metal(p, widest) } };
  if (glass && paint.glass) {
    const { base, top, roof } = glass;
    const [foot, head] = [halfway(base), halfway(top)];
    const [low_, high_] = [soft(belt)(0) * 100, soft(roof)(-0.5) * 100];
    const band = bandOf(middleOf(base, top), (z) => {
      const t = Math.max(0, Math.min(1, (z - low_) / (high_ - low_)));
      return foot.map(([x, y], i): P2 => [x + (head[i][0] - x) * t, y + (head[i][1] - y) * t]);
    });
    const lowest = Math.min(...belt.filter(([x]) => x <= base.front && x >= base.back).map(([, z]) => z), soft(belt)(base.front)) * 100;
    const high = Math.max(...roof.map(([, z]) => z)) * 100;
    pictures.glass = { x: -2, y: lowest - 3, w: band.end + 4, h: high - lowest + 8, fine: fine(band.end + 4), paint: (p) => paint.glass!(p, band) };
  }
  if (paint.top) pictures.top = { x: outline.back * 100 - 3, y: -2, w: (outline.front - outline.back) * 100 + 6, h: outline.half * 100 + 6, fine: 0.7, paint: (p) => paint.top!(p) };
  return pictures;
}
const middleOf = (base: Outline, top: Outline): P2[] => {
  const [a, b] = [halfway(base), halfway(top)];
  return a.map(([x, y], i): P2 => [(x + b[i][0]) / 2, (y + b[i][1]) / 2]);
};

/** All around: the right side is the mirror image of the left one. */
const around = <T>(half: T[], mirror: (v: T) => T): T[] => [...half.map(mirror), ...half.slice(0, -1).reverse()];
const other = ([x, y, z]: P3): P3 => [x, -y, z];

/** Builds one car. The middle between its bumpers is at 0, with x to the front and y to the left. */
export function buildCar(shell: Shell, sheet: Sheet, kind: CarKind, pictures: CarPictures, color: [number, number, number], seed: number): void {
  const { metal: outline, belt, rows, low, crown, glass, wheel } = kind;
  const skin: Look = { stuff: CarStuff.Skin, color };
  const beltAt = soft(belt);
  shell.part = CarPart.body;
  shell.joint = [0, 0, 0];

  const band = bandOf(halfway(outline)).along;
  const along = (list: number[], k: number) => list[k < list.length ? k : 2 * list.length - 2 - k];
  const net = rows.map(([share, front, side, back]) => halfway(narrower(outline, front, side, back)).map(([x, y]): P3 => [x, y, low + (beltAt(x) - low) * share]));
  shell.skin(net.map((row) => around(row, other)), (i, k) => sheet.at(pictures.metal, along(band, k), around(net[i], other)[k][2] * 100), skin, true);

  const above = ([x, y]: P3 | P2): P2 => (pictures.top ? sheet.at(pictures.top, x * 100, Math.abs(y) * 100) : [0, 0]);
  const cover: Look = pictures.top ? skin : { stuff: CarStuff.Coat, color };
  /** Closes the space between two rings, or a ring and the line in the middle. */
  const lid = (from: P3[], to: P3[], shares: number[], bulge: number) => {
    const parts = shares.map((t) =>
      from.map(([x, y, z], k): P3 => {
        const [u, v, w] = to[k];
        const far = hypot(u - x, v - y);
        return [x + (u - x) * t, y + (v - y) * t, z + (w - z) * t + bulge * Math.min(1, far * 1.6) * Math.sin((Math.PI / 2) * Math.min(1, t * 1.9)) * (t < 1 || bulge < 0.001 ? 1 : 0)];
      }),
    );
    const all = parts.map((row) => around(row, other));
    shell.skin(all, (i, k) => above(all[i][k]), cover, true);
  };
  const shoulder = net[net.length - 1];
  if (glass) {
    const roofAt = soft(glass.roof);
    const base = halfway(glass.base).map(([x, y]): P3 => [x, y, beltAt(x) + 0.012]);
    const top = halfway(glass.top).map(([x, y]): P3 => [x, y, roofAt(x)]);
    lid(shoulder, base, [0, 0.12, 0.4, 0.72, 1], crown);
    const strip = bandOf(middleOf(glass.base, glass.top)).along;
    // Side windows are a little round.
    const walls = [0, 0.34, 0.68, 0.93, 1].map((t) =>
      base.map(([x, y, z], k): P3 => {
        const [u, v, w] = top[k];
        const out = 0.022 * Math.sin(Math.PI * t) - (t === 1 ? 0 : 0);
        const l = hypot(y, 0.4) || 1;
        return [x + (u - x) * t + (Math.abs(y) < glass.base.half * 0.8 ? out * Math.sign(x - (glass.base.front + glass.base.back) / 2) : 0), y + (v - y) * t + (out * y) / l, z + (w - z) * t];
      }),
    );
    shell.skin(walls.map((row) => around(row, other)), (i, k) => sheet.at(pictures.glass!, along(strip, k), around(walls[i], other)[k][2] * 100), skin, true);
    const spine = top.map(([x, , z]): P3 => [Math.max(glass.top.back + 0.3, Math.min(glass.top.front - 0.3, x)), 0, Math.max(z, roofAt(Math.max(glass.top.back + 0.3, Math.min(glass.top.front - 0.3, x)))) + glass.dome]);
    lid(top, spine, [0, 0.06, 0.2, 0.55, 1], 0.004);
  } else {
    const spine = shoulder.map(([x, , z]): P3 => [x * 0.9, 0, z + crown]);
    lid(shoulder, spine, [0, 0.05, 0.4, 1], 0);
  }

  // What one sees through the wheel openings.
  const black: Look = { stuff: CarStuff.Plain, color: [14, 14, 15] };
  const { r, wide, aside } = wheel;
  for (const x of [wheel.front, wheel.back]) shell.box([x - r - 0.09, -aside + wide + 0.05, low], [x + r + 0.09, aside - wide - 0.05, r * 2 + 0.12], black);
  shell.face([[outline.front - 0.25, -outline.half + 0.12, low + 0.01], [outline.front - 0.25, outline.half - 0.12, low + 0.01], [outline.back + 0.25, outline.half - 0.12, low + 0.01], [outline.back + 0.25, -outline.half + 0.12, low + 0.01]], black);

  for (const x of [wheel.front, wheel.back])
    for (const side of [1, -1]) {
      shell.part = x === wheel.front ? CarPart.frontWheel : CarPart.wheel;
      shell.joint = [x, side * (aside - wide / 2), r];
      wheelAt(shell, sheet, [x, side * aside, r], side, r, wide, RIMS[wheel.rim]);
    }
  shell.part = CarPart.body;
  shell.joint = [0, 0, 0];
  if (kind.plates) {
    const [[fx, fz], [bx, bz]] = kind.plates;
    // Business cars have a green one, small cars a yellow one.
    const sort = kind.width < 1.5 ? 1 : kind.business ? 2 : 0;
    const region = sheet.region(PLATES[sort][seed % PLATES[sort].length]);
    const plate: Look = { stuff: CarStuff.Skin };
    const [f, b] = [standOut(kind, fx, fz, true), standOut(kind, bx, bz, false)];
    shell.face([[f[0], -0.165, fz], [f[0], 0.165, fz], [f[1], 0.165, fz + 0.165], [f[1], -0.165, fz + 0.165]], plate, region);
    shell.face([[b[0], 0.165, bz], [b[0], -0.165, bz], [b[1], -0.165, bz + 0.165], [b[1], 0.165, bz + 0.165]], plate, region);
  }
  kind.extras?.(shell, sheet, seed);
}

/** Where a number plate goes, at its lower and upper edge: just in front of the metal, however that leans. */
function standOut({ metal: { front, back }, belt, rows, low }: CarKind, x: number, z: number, ahead: boolean): P2 {
  const end = ahead ? front : back;
  // On trucks it hangs on the frame, away from the cabin.
  if (Math.abs(x - end) > 0.3) return [x, x];
  const top = soft(belt)(end);
  const at = (height: number) => {
    const share = Math.max(0, Math.min(1, (height - low) / (top - low)));
    const i = Math.max(1, rows.findIndex(([s]) => s >= share));
    const t = (share - rows[i - 1][0]) / (rows[i][0] - rows[i - 1][0]);
    const inset = (n: number) => rows[n][ahead ? 1 : 3];
    return inset(i - 1) + (inset(i) - inset(i - 1)) * t;
  };
  const [a, b] = [at(z) - 0.014, at(z + 0.165) - 0.014];
  // Straight, so that no part of it sinks into the metal.
  const half = Math.min(at(z + 0.08) - 0.014 - (a + b) / 2, 0);
  return ahead ? [end - a - half, end - b - half] : [end + a + half, end + b + half];
}

function wheelAt(shell: Shell, sheet: Sheet, at: P3, side: number, r: number, wide: number, rim: Piece): void {
  const rubber: Look = { stuff: CarStuff.Plain, color: [24, 24, 25] };
  const inner = r * 0.69;
  shell.turned(at, [0, side, 0], [[r - 0.05, -wide], [r - 0.006, -wide + 0.02], [r, -wide + 0.045], [r, -0.045], [r - 0.008, -0.018], [r - 0.045, 0.002], [inner, -0.004]], rubber, 20);
  // The shader needs to know what to turn the picture about.
  const [u, v] = sheet.at(rim, 0, 0).map((n) => Math.round(n * 1024));
  shell.turned(at, [0, side, 0], [[inner, -0.004], [inner - 0.012, -0.02], [inner * 0.6, -0.026], [0.03, -0.018], [0, -0.018]], { stuff: CarStuff.Rim, extra: u + v * 1024 }, 20, (i, _, angle) => {
    const far = [inner, inner - 0.012, inner * 0.6, 0.03, 0][i] / inner;
    return sheet.at(rim, Math.cos(angle) * far * 32, Math.sin(angle) * far * 32);
  });
}

/** A rounded box, such as a mirror or a lamp on the roof. */
export function pod(shell: Shell, [x, y, z]: P3, [w, d, h]: P3, look: Look, square = 0.45): void {
  const rows = [-1, -0.92, -0.55, 0, 0.55, 0.92, 1].map((t) => {
    const r = (1 - Math.abs(t) ** (2 / square)) ** (square / 2);
    return Array.from({ length: 13 }, (_, k): P3 => {
      const a = (-2 * Math.PI * k) / 12;
      const bent = (v: number) => Math.sign(v) * Math.abs(v) ** square;
      return [x + (w / 2) * r * bent(Math.cos(a)), y + (d / 2) * r * bent(Math.sin(a)), z + (h / 2) * t];
    });
  });
  shell.skin(rows, () => [0, 0], look, true);
}

// ---- The kinds ------------------------------------------------------------

const WHITE = [236, 238, 238] as const;
const COLORS: CarKind["colors"] = [
  [34, ...WHITE], [22, 14, 15, 17], [12, 166, 170, 174], [9, 74, 79, 84], [7, 24, 45, 92], [5, 132, 18, 24], [4, 52, 74, 60], [4, 122, 104, 82], [3, 40, 92, 138],
];
const PASTEL: CarKind["colors"] = [[32, ...WHITE], [14, 20, 21, 23], [10, 172, 176, 178], [10, 222, 210, 180], [9, 142, 186, 190], [8, 186, 150, 128], [7, 132, 24, 34], [6, 96, 118, 92], [4, 214, 168, 176]];

/** Mirrors at the front doors. */
const mirrors = (shell: Shell, x: number, y: number, z: number, big = 1) => {
  for (const side of [1, -1]) {
    pod(shell, [x, side * (y + 0.1), z], [0.11 * big, 0.2 * big, 0.14 * big], { stuff: CarStuff.Coat, color: own });
    shell.box([x - 0.02, side > 0 ? y - 0.03 : -y - 0.02, z - 0.07], [x + 0.02, side > 0 ? y + 0.02 : -y + 0.03, z - 0.02], { stuff: CarStuff.Plain, color: [18, 19, 20] });
    shell.face(side > 0 ? [[x - 0.057 * big, y + 0.18, z - 0.055], [x - 0.057 * big, y + 0.02, z - 0.055], [x - 0.057 * big, y + 0.02, z + 0.055], [x - 0.057 * big, y + 0.18, z + 0.055]] : [[x - 0.057 * big, -y - 0.02, z - 0.055], [x - 0.057 * big, -y - 0.18, z - 0.055], [x - 0.057 * big, -y - 0.18, z + 0.055], [x - 0.057 * big, -y - 0.02, z + 0.055]], { stuff: CarStuff.Shiny, color: [118, 128, 138] });
  }
};
const grips = (shell: Shell, spots: P3[], chrome = false) => {
  for (const [x, y, z] of spots) for (const side of [1, -1]) shell.box([x - 0.09, side > 0 ? y - 0.01 : -y - 0.026, z - 0.012], [x + 0.09, side > 0 ? y + 0.026 : -y + 0.01, z + 0.014], chrome ? { stuff: CarStuff.Shiny, color: [205, 210, 214] } : { stuff: CarStuff.Coat, color: own });
};
/** Paint of the car that is being built, for its extras. */
let own: [number, number, number] = [255, 255, 255];
export const paintOf = (color: [number, number, number]) => (own = color);

/** Lines on the bonnet, the black strip under the windscreen, and the folds of the roof. */
const fromAbove = (bonnet: [front: number, back: number], half: number, roof: [front: number, back: number, half: number], boot?: number) => (p: Pen) => {
  p.mark = Mark.tint;
  p.box(-800, -10, 1600, 300, "rgb(186 186 186)");
  const [a, b] = bonnet.map((x) => x * 100);
  seam(p, [b, half - 6], [a - 12, half - 13], [a, half * 0.6], [a + 1, -5]);
  p.mark = Mark.bare;
  p.box(b - 9, -5, 8, half - 8, "#0f1113");
  p.over(() => {
    for (const y of [half * 0.3, half * 0.62]) p.fade(b + 4, y - 1.5, a - b - 14, 3, ["rgba(0,0,0,0.0)", "rgba(0,0,0,0.12)", "rgba(255,255,255,0.12)"]);
    p.box(b + 2, half * 0.35, 2.4, 3.4, "rgba(0,0,0,0.8)");
  });
  const [c, d, w] = roof.map((x) => x * 100);
  p.mark = Mark.tint;
  p.over(() => p.line("rgba(0,0,0,0.55)", 1.4, [c, w - 5], [d, w - 5]));
  if (boot !== undefined) seam(p, [boot * 100, -5], [boot * 100, half - 14], [-900, half - 14]);
};

/** A slab with writing or a picture on both sides, a little in front of the metal. */
const decal = (shell: Shell, sheet: Sheet, piece: Piece, x0: number, x1: number, y: number, z0: number, z1: number, stuff: number = CarStuff.Skin) => {
  const region = sheet.region(piece);
  const look: Look = { stuff, color: own };
  shell.face([[x1, y, z0], [x0, y, z0], [x0, y, z1], [x1, y, z1]], look, region);
  shell.face([[x0, -y, z0], [x1, -y, z0], [x1, -y, z1], [x0, -y, z1]], look, region);
};

// ---- Pictures for signs and wheels ------------------------------------------

export const RIMS: Piece[] = [
  // Five double spokes.
  { x: -33, y: -33, w: 66, h: 66, fine: 1.2, paint: (p) => rim(p, 5, true) },
  // Ten thin ones.
  { x: -33, y: -33, w: 66, h: 66, fine: 1.2, paint: (p) => rim(p, 10, false) },
  // A steel wheel with holes, of trucks and buses, and one with a cover.
  { x: -33, y: -33, w: 66, h: 66, fine: 1.2, paint: (p) => steel(p) },
  { x: -33, y: -33, w: 66, h: 66, fine: 1.2, paint: (p) => rim(p, 7, false, "#b9bfc3") },
];
function rim(p: Pen, spokes: number, double: boolean, metal = "#c3c8cc"): void {
  p.mark = Mark.bare;
  p.oval(0, 0, 33, 33, "#0c0d0e");
  p.ring("#7c8287", 1.6, 0, 0, 20);
  p.oval(0, 0, 17, 17, "#1b1d1f");
  for (let i = 0; i < spokes; i++) {
    const turn = (i / spokes) * 2 * Math.PI + 0.3;
    for (const off of double ? [-0.12, 0.12] : [0]) {
      const at = (r: number, a: number): Point => [Math.cos(turn + off + a) * r, Math.sin(turn + off + a) * r];
      const w = double ? 0.075 : 0.7 / spokes;
      p.shape(metal, at(6, -w * 3), at(30, -w), at(30, w), at(6, w * 3));
      p.over(() => p.shape("rgba(0,0,0,0.32)", at(6, w * 1), at(30, w * 0.3), at(30, w), at(6, w * 3)));
    }
  }
  p.ring(metal, 3.2, 0, 0, 30.6);
  p.ring("#70767b", 0.8, 0, 0, 28.8);
  p.oval(0, 0, 7.4, 7.4, metal);
  p.oval(0, 0, 4.2, 4.2, "#8e959a");
  for (let i = 0; i < 5; i++) p.oval(Math.cos(i * 1.2566) * 5.8, Math.sin(i * 1.2566) * 5.8, 0.9, 0.9, "#24272a");
}
function steel(p: Pen): void {
  p.mark = Mark.bare;
  p.oval(0, 0, 33, 33, "#878d92");
  p.ring("#d3d7da", 2.6, 0, 0, 31);
  p.oval(0, 0, 25, 25, "#b8bdc1");
  for (let i = 0; i < 8; i++) p.oval(Math.cos(i * 0.7854) * 20, Math.sin(i * 0.7854) * 20, 3.6, 3.6, "#141618");
  p.oval(0, 0, 12, 12, "#8b9196");
  p.oval(0, 0, 8, 8, "#c4c9cc");
  for (let i = 0; i < 6; i++) p.oval(Math.cos(i * 1.0472) * 10.2, Math.sin(i * 1.0472) * 10.2, 1.3, 1.3, "#33373a");
}

/** Number plates: private cars, small cars, and those that carry people or goods for money. All made up. */
const plate = (ground: string, ink: string, top: string, kana: string, number: string): Piece => ({
  x: 0, y: 0, w: 33, h: 16.5, fine: 2,
  paint: (p) => {
    p.mark = Mark.bare;
    p.box(-1, -1, 35, 19, ground);
    p.over(() => {
      p.line("rgba(0,0,0,0.28)", 0.35, [0.9, 0.9], [32.1, 0.9], [32.1, 15.6], [0.9, 15.6], [0.9, 0.9]);
      p.line("rgba(0,0,0,0.35)", 0.5, [0, 0.1], [33, 0.1]);
      for (const x of [8.5, 24.5]) p.oval(x, 14.2, 0.8, 0.8, "rgba(120,124,128,0.9)");
    });
    p.write(top, 16.5, 12.6, 4.2, ink, { weight: 700, widest: 14 });
    p.write(kana, 3.8, 5.8, 3.9, ink, { weight: 700 });
    p.write(number, 19.2, 5.9, 9.6, ink, { weight: 800, widest: 24 });
  },
});
const numbers = (seed: number, n: number) =>
  Array.from({ length: n }, (_, i) => {
    const v = (seed * (i + 3) * 7919 + i * 4421) % 9999;
    const text = String(v).padStart(4, "・");
    return v < 1000 ? `${text.slice(0, 2)} ${text.slice(2)}` : `${text.slice(0, 2)}-${text.slice(2)}`;
  });
const KANA = "さすせそたちつてとなにぬねのはひふ";
export const PLATES = [
  numbers(37, 14).map((text, i) => plate("#f3f3ee", "#14603c", `日本 ${[330, 501, 302, 532, 345, 512][i % 6]}`, KANA[i], text)),
  numbers(53, 8).map((text, i) => plate("#f1c61c", "#17181a", `日本 ${[580, 583, 480, 581][i % 4]}`, KANA[i + 5], text)),
  numbers(71, 8).map((text, i) => plate("#12663b", "#f3f3ee", `日本 ${[500, 100, 230, 130][i % 4]}`, "あいうえかきくけ"[i], text)),
];

/** Amber letters made of dots. */
const goes = (w: number, h: number, words: [text: string, x: number, size: number][]): Piece => ({
  x: 0, y: 0, w, h, fine: 1.4,
  paint: (p) => {
    p.mark = Mark.bare;
    p.box(-2, -2, w + 4, h + 4, "#08090a");
    p.mark = Mark.lamp;
    for (const [text, x, size] of words) p.write(text, x, h / 2, size, "#ffb02e", { weight: 700 });
    p.mark = Mark.bare;
    p.over(() => {
      for (let x = 0; x < w; x += 1.6) p.box(x, 0, 0.42, h, "#08090a");
      for (let y = 0; y < h; y += 1.6) p.box(0, y, w, 0.42, "#08090a");
    });
  },
});
const BUS_FRONT = goes(150, 28, [["市01", 24, 21], ["中央駅", 92, 23]]);
const BUS_SIDE = goes(100, 26, [["市01", 17, 14], ["中央駅 ゆき", 66, 13]]);
const TAXI_LAMP: Piece = {
  x: 0, y: 0, w: 40, h: 14, fine: 1.6,
  paint: (p) => {
    p.mark = Mark.lamp;
    p.box(-1, -1, 42, 16, "#fff3cf");
    p.mark = Mark.bare;
    p.write("TAXI", 20, 7.4, 11, "#1a2a55", { weight: 900 });
  },
};
const TAXI_DOOR: Piece = {
  x: 0, y: 0, w: 62, h: 18, fine: 1.4,
  paint: (p) => {
    p.mark = Mark.tint;
    p.box(-1, -1, 64, 20, "rgb(186 186 186)");
    p.mark = Mark.bare;
    p.write("中央交通", 31, 9, 13, "#e9e4d2", { weight: 700 });
  },
};
const FREE: Piece = goes(24, 8, []);
FREE.paint = (p) => {
  p.mark = Mark.bare;
  p.box(-1, -1, 26, 10, "#0a0808");
  p.mark = Mark.lamp;
  p.write("空車", 12, 4.2, 7.6, "#ff3a24", { weight: 800 });
};
const PARCEL: Piece = {
  x: 0, y: 0, w: 380, h: 200, fine: 0.8,
  paint: (p) => {
    p.mark = Mark.tint;
    p.box(-2, -2, 384, 204, "rgb(186 186 186)");
    p.over(() => {
      for (let x = 0; x <= 380; x += 47.5) p.fade(x - 1, 0, 2, 200, ["rgba(0,0,0,0.3)", "rgba(0,0,0,0.18)"]);
      p.fade(0, 0, 380, 60, ["rgba(80,70,55,0.28)", "rgba(80,70,55,0)"]);
    });
    p.mark = Mark.bare;
    p.shape("#0f7a5a", [0, 24], [380, 24], [380, 52], [150, 52], [120, 66], [0, 66]);
    p.write("まちの宅配便", 226, 128, 50, "#0f6b50", { weight: 900, widest: 280 });
    p.write("あさから よるまで 毎日おとどけ", 226, 86, 17, "#3a3f42", { weight: 700, widest: 280 });
    // A parcel on a small bow of a road.
    p.box(26, 92, 48, 42, "#c89055");
    p.shape("#dcae76", [26, 134], [74, 134], [84, 144], [36, 144]);
    p.shape("#a8743e", [74, 92], [84, 102], [84, 144], [74, 134]);
    p.box(46, 92, 8, 42, "#e8d4b0");
    p.line("#0f6b50", 5, [18, 84], [92, 84]);
  },
};
const DOORS_BACK: Piece = {
  x: -98, y: 70, w: 196, h: 225, fine: 0.8,
  paint: (p) => {
    p.mark = Mark.tint;
    p.box(-100, 60, 200, 240, "rgb(186 186 186)");
    p.over(() => p.fade(-100, 60, 200, 70, ["rgba(80,70,55,0.4)", "rgba(80,70,55,0)"]));
    seam(p, [0, 74], [0, 290]);
    seam(p, [-92, 76], [-92, 288], [92, 288], [92, 76], [-92, 76]);
    p.mark = Mark.bare;
    for (const x of [-26, 26]) {
      p.line("#9da3a7", 2.6, [x, 76], [x, 286]);
      p.box(x - 6, 116, 12, 7, "#80878c");
    }
    for (const x of [-93, 93]) for (const y of [96, 180, 262]) p.box(x - 4, y, 8, 5, "#8e9499");
    p.write("まちの宅配便", 0, 214, 26, "#0f6b50", { weight: 900, widest: 150 });
  },
};
export const EXTRA_PIECES: Piece[] = [BUS_FRONT, BUS_SIDE, TAXI_LAMP, TAXI_DOOR, FREE, PARCEL, DOORS_BACK, ...RIMS, ...PLATES.flat()];

// ---- Private cars ------------------------------------------------------------

/** Rows of points over the metal: under the bumper, its widest place, the waist and the shoulder. */
const ROWS: CarKind["rows"] = [[0, 0.09, 0.1, 0.1], [0.05, 0.02, 0.03, 0.03], [0.28, 0, 0, 0], [0.55, 0.025, 0.002, 0.02], [0.8, 0.07, 0.008, 0.04], [0.94, 0.13, 0.024, 0.07], [1, 0.2, 0.06, 0.11]];
const UPRIGHT: CarKind["rows"] = [[0, 0.07, 0.09, 0.08], [0.05, 0.015, 0.028, 0.02], [0.28, 0, 0, 0], [0.55, 0.012, 0, 0.008], [0.8, 0.035, 0.006, 0.015], [0.94, 0.07, 0.02, 0.03], [1, 0.12, 0.045, 0.05]];

const sedan: CarKind = {
  length: 4.65, width: 1.79, nose: 0.93, base: 2.74, pace: 1, needs: 1.7, share: [14, 26],
  wheel: { r: 0.325, wide: 0.22, front: 1.395, back: -1.345, aside: 0.88, rim: 0 },
  low: 0.19, crown: 0.045,
  belt: [[2.33, 0.68], [2.0, 0.79], [1.5, 0.885], [1.0, 0.945], [0, 0.965], [-1.0, 0.985], [-1.7, 1.03], [-2.33, 1.01]],
  metal: { front: 2.325, back: -2.325, half: 0.895, nose: 0.46, tail: 0.34, bowFront: 0.13, bowBack: 0.08 },
  rows: ROWS,
  glass: {
    base: { front: 1.02, back: -1.78, half: 0.815, nose: 0.3, tail: 0.24, bowFront: 0.2, bowBack: 0.12 },
    top: { front: 0.16, back: -0.98, half: 0.6, nose: 0.16, tail: 0.16, bowFront: 0.08, bowBack: 0.06 },
    roof: [[0.16, 1.35], [-0.2, 1.39], [-0.6, 1.392], [-0.98, 1.355]], dome: 0.035,
  },
  cabin: { front: 0.75, back: -1.25, half: 0.7, roof: 1.36, belt: 0.95, seat: 0.12 },
  colors: COLORS,
  plates: [[2.332, 0.42], [-2.262, 0.76]],
  paint: {
    metal(p, band) {
      const { end } = band;
      metal(p, band, { wheels: [1.395, -1.345], arch: 0.372, hub: 0.325, low: 19, high: soft(sedan.belt), doors: [0.98, -0.1, -1.12], handles: [0.14, -0.86], folds: [[79, 86], [40, 42]] });
      grille(p, -6, 51, 54, 17, { bars: 5, chrome: true, round: 5 });
      headLamp(p, { shape: [[54, 59], [56, 70], [98, 77], [136, 79], [112, 66], [84, 60]], lenses: [[66, 65.5, 4.6], [81, 67, 4.6]], line: [[58, 69], [96, 75], [130, 77.6]], blink: [[104, 68], [106, 73], [128, 77], [118, 70]] });
      grille(p, -6, 24, 64, 13, { mesh: true });
      trim(p, [80, 24], [76, 42], [108, 45], [112, 30]);
      headLamp(p, { shape: [[86, 31], [86, 38], [101, 39], [101, 32]], lenses: [[93.5, 35, 2.6]] });
      bumper(p, 48, 112, 57);
      tailLamp(p, { shape: [[end - 44, 79], [end - 44, 90], [end - 98, 97], [end - 128, 96], [end - 118, 86], [end - 86, 79]], lines: [[[end - 46, 87], [end - 98, 93.6], [end - 122, 93.4]], [[end - 46, 82], [end - 86, 82.6]]], blink: [[end - 88, 84], [end - 88, 90], [end - 112, 92], [end - 110, 86.6]], back: [[end - 48, 83.4], [end - 48, 86], [end - 64, 87.4], [end - 64, 84.4]] });
      p.mark = Mark.tint;
      plateBed(p, end, 73, 25, 24);
      seam(p, [end - 74, 101], [end - 76, 79], [end - 70, 68], [end + 5, 66]);
      bumper(p, end - 118, end - 72, 72);
      reflector(p, end - 92, 38, 18, 4);
      trim(p, [end - 74, 15], [end - 66, 30], [end + 5, 30], [end + 5, 15]);
    },
    glass: (p, band) =>
      panes(p, band, {
        low: (x) => soft(sedan.belt)(x) * 100 + 4, high: (x) => (x < -0.8 ? 131 : 132.5), front: [98, 133],
        sides: [[0.66, 0.1, -0.2, -0.13], [-0.2, -0.27, -0.72, -1.02], [-1.09, -0.79, -0.94, -1.3]], posts: [-0.2], rearLow: 106, rearHigh: 133,
      }),
    top: fromAbove([1.98, 1.02], 89, [0.16, -0.98, 0.6], -1.86),
  },
  extras(shell) {
    mirrors(shell, 0.68, 0.84, 1.04);
    grips(shell, [[0.14, 0.905, 0.845], [-0.86, 0.905, 0.855]], true);
    pod(shell, [-0.86, 0, 1.455], [0.2, 0.05, 0.09], { stuff: CarStuff.Coat, color: own }, 0.8);
  },
};

const hatch: CarKind = {
  length: 3.95, width: 1.695, nose: 0.8, base: 2.55, pace: 1, needs: 1.7, share: [20, 16],
  wheel: { r: 0.305, wide: 0.2, front: 1.175, back: -1.375, aside: 0.832, rim: 1 },
  low: 0.18, crown: 0.05,
  belt: [[1.98, 0.74], [1.65, 0.86], [1.2, 0.945], [0.6, 0.985], [0, 0.995], [-1.0, 1.02], [-1.98, 1.06]],
  metal: { front: 1.975, back: -1.975, half: 0.8475, nose: 0.44, tail: 0.3, bowFront: 0.12, bowBack: 0.05 },
  rows: ROWS.map(([a, b, c, d]) => [a, b, c, d * 0.6]),
  glass: {
    base: { front: 1.16, back: -1.86, half: 0.775, nose: 0.3, tail: 0.2, bowFront: 0.2, bowBack: 0.07 },
    top: { front: 0.3, back: -1.56, half: 0.6, nose: 0.16, tail: 0.14, bowFront: 0.08, bowBack: 0.04 },
    roof: [[0.3, 1.42], [0, 1.465], [-0.5, 1.475], [-1.1, 1.455], [-1.56, 1.405]], dome: 0.03,
  },
  cabin: { front: 0.85, back: -1.6, half: 0.68, roof: 1.43, belt: 1.0, seat: 0.18 },
  colors: COLORS,
  plates: [[1.982, 0.4], [-1.985, 0.6]],
  paint: {
    metal(p, band) {
      const { end } = band;
      metal(p, band, { wheels: [1.175, -1.375], arch: 0.35, hub: 0.305, low: 18, high: soft(hatch.belt), doors: [0.86, -0.18, -1.12], handles: [0.06, -0.9], folds: [[84, 92]] });
      headLamp(p, { shape: [[44, 60], [42, 68], [70, 80], [112, 90], [122, 88], [104, 72], [78, 61]], lenses: [[64, 67, 5.4], [84, 73, 5]], line: [[46, 62], [78, 63.6], [102, 73.6]], blink: [[96, 78], [98, 84], [114, 88], [108, 80]] });
      grille(p, -6, 62, 46, 5, { bars: 1 });
      p.shape("#0d0e10", [-6, 22], [-6, 47], [52, 47], [66, 38], [60, 22]);
      grille(p, -6, 24, 58, 20, { mesh: true });
      trim(p, [78, 25], [80, 40], [100, 43], [104, 32]);
      headLamp(p, { shape: [[84, 30], [84, 37], [97, 38], [97, 31]], lenses: [[90.5, 34, 2.6]] });
      bumper(p, 42, 106, 58);
      tailLamp(p, { shape: [[end - 62, 78], [end - 60, 104], [end - 82, 106], [end - 108, 96], [end - 94, 80]], lines: [[[end - 66, 101], [end - 82, 102], [end - 98, 95]], [[end - 66, 84], [end - 88, 84.6]]], blink: [[end - 66, 88], [end - 66, 93], [end - 92, 92], [end - 90, 88]], back: [[end - 65, 79.6], [end - 65, 82], [end - 88, 82], [end - 86, 79.6]] });
      p.mark = Mark.tint;
      plateBed(p, end, 57, 25, 23);
      seam(p, [end - 58, 110], [end - 58, 78], [end - 64, 56], [end + 5, 53]);
      bumper(p, end - 104, end - 64, 70);
      reflector(p, end - 84, 34, 16, 4);
      trim(p, [end - 66, 14], [end - 60, 30], [end + 5, 30], [end + 5, 14]);
      as(p, () => p.line("#c4cacf", 2, [end - 34, 85], [end + 4, 85]));
    },
    glass: (p, band) =>
      panes(p, band, {
        low: (x) => soft(hatch.belt)(x) * 100 + 4, high: (x) => (x < -1.2 ? 135 : 140), front: [101, 140],
        sides: [[0.92, 0.72, 0.68, 0.74], [0.66, 0.22, -0.16, -0.1], [-0.17, -0.23, -0.98, -1.08], [-1.15, -1.05, -1.18, -1.36]], posts: [-0.16], rearLow: 110, rearHigh: 136, wiper: true,
      }),
    top: fromAbove([1.7, 1.16], 84, [0.3, -1.56, 0.6]),
  },
  extras(shell) {
    mirrors(shell, 0.78, 0.81, 1.06);
    grips(shell, [[0.06, 0.86, 0.865], [-0.9, 0.858, 0.885]]);
    pod(shell, [-1.62, 0, 1.42], [0.16, 1.02, 0.045], { stuff: CarStuff.Coat, color: own }, 0.5);
  },
};

const kei: CarKind = {
  length: 3.395, width: 1.475, nose: 0.52, base: 2.46, pace: 0.96, needs: 1.7, share: [28, 14],
  wheel: { r: 0.275, wide: 0.165, front: 1.175, back: -1.285, aside: 0.722, rim: 1 },
  low: 0.17, crown: 0.04,
  belt: [[1.7, 0.86], [1.5, 0.95], [1.25, 1.0], [0.8, 1.03], [0, 1.04], [-1.7, 1.055]],
  metal: { front: 1.6975, back: -1.6975, half: 0.7375, nose: 0.3, tail: 0.17, bowFront: 0.08, bowBack: 0.025 },
  rows: UPRIGHT,
  glass: {
    base: { front: 1.36, back: -1.64, half: 0.692, nose: 0.2, tail: 0.13, bowFront: 0.12, bowBack: 0.03 },
    top: { front: 0.74, back: -1.555, half: 0.606, nose: 0.12, tail: 0.1, bowFront: 0.06, bowBack: 0.02 },
    roof: [[0.74, 1.68], [0.4, 1.735], [-0.4, 1.755], [-1.1, 1.745], [-1.555, 1.7]], dome: 0.022,
  },
  cabin: { front: 1.05, back: -1.5, half: 0.62, roof: 1.7, belt: 1.04, seat: 0.3, dark: 0.3 },
  colors: PASTEL,
  plates: [[1.702, 0.37], [-1.703, 0.74]],
  paint: {
    metal(p, band) {
      const { end } = band;
      metal(p, band, { wheels: [1.175, -1.285], arch: 0.318, hub: 0.275, low: 17, high: soft(kei.belt), doors: [0.98, 0.02, -0.94], handles: [0.12, -0.06], folds: [[86, 90], [46, 46]], slides: true });
      headLamp(p, { shape: [[36, 66], [35, 84], [62, 87], [78, 84], [76, 70], [60, 66]], lenses: [[49, 75.5, 6.4]], line: [[39, 69], [38, 81.4], [62, 84], [74, 81.6]], blink: [[62, 70], [62, 80], [74, 79], [73, 72]] });
      grille(p, -6, 69, 40, 10, { bars: 2, chrome: true, round: 2 });
      grille(p, -6, 21, 50, 13, { bars: 3 });
      trim(p, [55, 24], [55, 38], [72, 39], [74, 27]);
      headLamp(p, { shape: [[58, 28], [58, 34.6], [70, 35], [70, 28.6]], lenses: [[64, 31.6, 2.4]] });
      bumper(p, 34, 84, 62);
      tailLamp(p, { shape: [[end - 57, 70], [end - 56, 108], [end - 70, 108], [end - 78, 104], [end - 76, 70]], lines: [[[end - 60, 105], [end - 72, 104], [end - 71, 90], [end - 60, 90]]], blink: [[end - 60, 80], [end - 60, 87], [end - 74, 87], [end - 74, 80]], back: [[end - 60, 72], [end - 60, 77], [end - 73, 77], [end - 73, 72]] });
      p.mark = Mark.tint;
      plateBed(p, end, 71, 24, 23);
      seam(p, [end - 53, 110], [end - 53, 54], [end + 5, 52]);
      as(p, () => p.line("#c4cacf", 2.4, [end - 30, 97], [end + 4, 97]));
      reflector(p, end - 68, 32, 14, 4);
    },
    glass: (p, band) =>
      panes(p, band, {
        low: (x) => soft(kei.belt)(x) * 100 + 4, high: () => 164, front: [106, 166],
        sides: [[1.18, 0.94, 0.88, 0.98], [0.86, 0.72, 0.06, 0.06], [0.0, 0.0, -0.9, -0.92], [-0.99, -0.98, -1.4, -1.48]], posts: [0.03, -0.95], rearLow: 110, rearHigh: 164, wiper: true,
      }),
    top: fromAbove([1.52, 1.36], 73, [0.74, -1.555, 0.606]),
  },
  extras(shell) {
    mirrors(shell, 1.0, 0.7, 1.12, 1.05);
    grips(shell, [[0.12, 0.745, 0.905], [-0.06, 0.745, 0.905]]);
  },
};

const van: CarKind = {
  length: 4.7, width: 1.73, nose: 0.9, base: 2.85, pace: 0.98, needs: 1.7, share: [12, 14],
  wheel: { r: 0.32, wide: 0.205, front: 1.45, back: -1.4, aside: 0.85, rim: 0 },
  low: 0.18, crown: 0.045,
  belt: [[2.35, 0.84], [2.05, 0.95], [1.7, 1.01], [1.1, 1.05], [0, 1.06], [-2.35, 1.08]],
  metal: { front: 2.35, back: -2.35, half: 0.865, nose: 0.4, tail: 0.2, bowFront: 0.1, bowBack: 0.03 },
  rows: UPRIGHT,
  glass: {
    base: { front: 1.84, back: -2.285, half: 0.81, nose: 0.26, tail: 0.16, bowFront: 0.17, bowBack: 0.04 },
    top: { front: 0.96, back: -2.13, half: 0.668, nose: 0.15, tail: 0.12, bowFront: 0.08, bowBack: 0.03 },
    roof: [[0.96, 1.72], [0.5, 1.785], [-0.4, 1.805], [-1.4, 1.8], [-2.13, 1.755]], dome: 0.026,
  },
  cabin: { front: 1.45, back: -2.0, half: 0.74, roof: 1.75, belt: 1.06, seat: 0.62, dark: 0.22 },
  colors: [[30, ...WHITE], [36, 13, 13, 15], [14, 168, 172, 176], [8, 74, 60, 52], [6, 26, 40, 74], [6, 96, 100, 104]],
  plates: [[2.356, 0.4], [-2.356, 0.8]],
  paint: {
    metal(p, band) {
      const { end } = band;
      metal(p, band, { wheels: [1.45, -1.4], arch: 0.365, hub: 0.32, low: 18, high: soft(van.belt), doors: [1.18, 0.12, -0.92], handles: [0.24, 0.02], folds: [[88, 94], [44, 44]], slides: true });
      grille(p, -6, 47, 52, 36, { bars: 7, chrome: true, round: 5 });
      headLamp(p, { shape: [[51, 68], [50, 82], [84, 88], [116, 92], [106, 78], [80, 70]], lenses: [[61, 75.4, 4.6], [76, 78, 4.6]], line: [[53, 71], [80, 72.6], [104, 80]], blink: [[90, 80], [92, 86], [110, 89.6], [104, 82]], chrome: true });
      grille(p, -6, 22, 60, 15, { mesh: true });
      trim(p, [74, 26], [76, 50], [92, 54], [96, 30]);
      headLamp(p, { shape: [[78, 34], [79, 42], [90, 43.4], [90, 35]], lenses: [[84.5, 38.6, 2.8]] });
      bumper(p, 46, 100, 64);
      tailLamp(p, { shape: [[end - 63, 78], [end - 62, 112], [end - 78, 112], [end - 94, 108], [end - 88, 78]], lines: [[[end - 66, 108], [end - 90, 105]], [[end - 66, 99], [end - 88, 97.6]], [[end - 66, 81], [end - 85, 81]]], blink: [[end - 66, 85], [end - 66, 94], [end - 86, 93], [end - 85, 85]] });
      p.mark = Mark.tint;
      plateBed(p, end, 77, 25, 23);
      as(p, () => p.box(end - 58, 100, 64, 5, "#c3c9cd"));
      seam(p, [end - 60, 114], [end - 60, 58], [end + 5, 56]);
      reflector(p, end - 80, 34, 18, 4);
      bumper(p, end - 100, end - 60, 72);
    },
    glass: (p, band) =>
      panes(p, band, {
        low: (x) => soft(van.belt)(x) * 100 + 4, high: () => 169, front: [108, 171],
        sides: [[1.62, 1.24, 1.16, 1.28], [1.12, 0.92, 0.16, 0.16], [0.09, 0.09, -0.88, -0.9], [-0.98, -0.97, -1.94, -2.08]], posts: [0.125, -0.94], rearLow: 112, rearHigh: 168, wiper: true,
      }),
    top: fromAbove([2.1, 1.84], 86, [0.96, -2.13, 0.668]),
  },
  extras(shell) {
    mirrors(shell, 1.32, 0.83, 1.15, 1.1);
    grips(shell, [[0.24, 0.873, 0.925], [0.02, 0.873, 0.925]], true);
  },
};

const suv: CarKind = {
  length: 4.5, width: 1.83, nose: 0.89, base: 2.67, pace: 1.02, needs: 1.8, share: [8, 14],
  wheel: { r: 0.36, wide: 0.235, front: 1.36, back: -1.31, aside: 0.905, rim: 0 },
  low: 0.24, crown: 0.045,
  belt: [[2.25, 0.88], [1.95, 0.99], [1.5, 1.055], [1.0, 1.085], [0, 1.1], [-1.2, 1.135], [-2.25, 1.17]],
  metal: { front: 2.25, back: -2.25, half: 0.915, nose: 0.44, tail: 0.34, bowFront: 0.11, bowBack: 0.06 },
  rows: ROWS.map(([a, b, c, d]) => [a, b * 0.8, c, d * 0.7]),
  glass: {
    base: { front: 1.2, back: -2.08, half: 0.835, nose: 0.3, tail: 0.24, bowFront: 0.2, bowBack: 0.08 },
    top: { front: 0.38, back: -1.62, half: 0.64, nose: 0.16, tail: 0.16, bowFront: 0.08, bowBack: 0.05 },
    roof: [[0.38, 1.565], [0, 1.61], [-0.6, 1.615], [-1.2, 1.585], [-1.62, 1.53]], dome: 0.03,
  },
  cabin: { front: 0.9, back: -1.75, half: 0.74, roof: 1.57, belt: 1.11, seat: 0.22, dark: 0.35 },
  colors: [[30, ...WHITE], [20, 15, 16, 18], [12, 92, 96, 100], [12, 74, 84, 70], [9, 128, 16, 24], [9, 30, 58, 96], [8, 176, 152, 112]],
  plates: [[2.256, 0.46], [-2.245, 0.86]],
  paint: {
    metal(p, band) {
      const { end } = band;
      metal(p, band, { wheels: [1.36, -1.31], arch: 0.412, hub: 0.36, low: 24, high: soft(suv.belt), doors: [0.96, -0.12, -1.04], handles: [0.12, -0.82], folds: [[96, 102]], rough: true, sill: 16 });
      grille(p, -6, 66, 56, 18, { mesh: true, round: 5 });
      headLamp(p, { shape: [[56, 72], [56, 84], [94, 92], [130, 95], [114, 83], [84, 74]], lenses: [[67, 78.4, 4.6], [82, 81, 4.6]], line: [[58, 74], [84, 76], [112, 84]], blink: [[100, 85], [102, 90], [122, 93], [113, 86]] });
      trim(p, [-6, 24], [-6, 44], [74, 46], [100, 52], [108, 30]);
      grille(p, -6, 30, 60, 12, { mesh: true });
      headLamp(p, { shape: [[84, 37], [84, 45], [98, 46.6], [98, 38.4]], lenses: [[91, 41.8, 3]] });
      bumper(p, 50, 112, 66);
      tailLamp(p, { shape: [[end - 36, 92], [end - 38, 103], [end - 90, 110], [end - 124, 110], [end - 112, 98], [end - 78, 92]], lines: [[[end - 40, 99.6], [end - 92, 106], [end - 118, 106]]], blink: [[end - 80, 95], [end - 80, 100], [end - 108, 102], [end - 104, 97]], back: [[end - 42, 94], [end - 42, 97], [end - 62, 97.6], [end - 62, 94]] });
      p.mark = Mark.tint;
      plateBed(p, end, 83, 25, 23);
      seam(p, [end - 72, 118], [end - 74, 92], [end - 66, 70], [end + 5, 67]);
      trim(p, [end - 112, 24], [end - 104, 50], [end + 5, 50], [end + 5, 24]);
      reflector(p, end - 92, 53, 18, 4);
    },
    glass: (p, band) =>
      panes(p, band, {
        low: (x) => soft(suv.belt)(x) * 100 + 4, high: (x) => (x < -1 ? 149 : 153), front: [112, 154],
        sides: [[0.82, 0.3, -0.08, -0.02], [-0.09, -0.15, -0.9, -1.0], [-1.07, -0.97, -1.28, -1.52]], posts: [-0.08], rearLow: 121, rearHigh: 149, wiper: true,
      }),
    top: fromAbove([1.95, 1.2], 91, [0.38, -1.62, 0.64]),
  },
  extras(shell) {
    mirrors(shell, 0.82, 0.86, 1.18, 1.1);
    grips(shell, [[0.12, 0.925, 0.965], [-0.82, 0.924, 0.985]]);
    for (const side of [1, -1]) shell.box([-1.35, side * 0.56 - 0.018, 1.615], [0.12, side * 0.56 + 0.018, 1.665], { stuff: CarStuff.Shiny, color: [150, 155, 160] });
  },
};

const taxi: CarKind = {
  length: 4.4, width: 1.695, nose: 0.84, base: 2.75, pace: 1, needs: 1.7, share: [10, 24],
  wheel: { r: 0.315, wide: 0.195, front: 1.36, back: -1.39, aside: 0.832, rim: 3 },
  low: 0.18, crown: 0.045,
  belt: [[2.2, 0.78], [1.9, 0.89], [1.5, 0.96], [0.9, 1.0], [0, 1.01], [-2.2, 1.04]],
  metal: { front: 2.2, back: -2.2, half: 0.8475, nose: 0.42, tail: 0.24, bowFront: 0.11, bowBack: 0.04 },
  rows: UPRIGHT,
  glass: {
    base: { front: 1.5, back: -2.11, half: 0.79, nose: 0.28, tail: 0.18, bowFront: 0.18, bowBack: 0.05 },
    top: { front: 0.6, back: -1.87, half: 0.645, nose: 0.15, tail: 0.13, bowFront: 0.08, bowBack: 0.03 },
    roof: [[0.6, 1.62], [0.2, 1.685], [-0.5, 1.705], [-1.3, 1.69], [-1.87, 1.63]], dome: 0.028,
  },
  cabin: { front: 1.15, back: -1.7, half: 0.7, roof: 1.65, belt: 1.02, seat: 0.4 },
  colors: [[70, 20, 26, 56], [18, 15, 16, 18], [7, 196, 164, 28], [5, 26, 84, 56]],
  plates: [[2.206, 0.4], [-2.207, 0.78]], business: true,
  paint: {
    metal(p, band) {
      const { end } = band;
      metal(p, band, { wheels: [1.36, -1.39], arch: 0.36, hub: 0.315, low: 18, high: soft(taxi.belt), doors: [1.02, 0.02, -0.98], handles: [0.14, -0.08], folds: [[84, 90]], slides: true });
      grille(p, -6, 54, 48, 20, { bars: 5, chrome: true, round: 4 });
      headLamp(p, { shape: [[46, 64], [46, 80], [80, 85], [104, 86], [98, 72], [76, 65]], lenses: [[58, 72, 5], [75, 74.6, 5]], line: [[49, 66.4], [76, 67.4], [96, 74]], blink: [[84, 74], [85, 81], [100, 83], [96, 76]], chrome: true });
      grille(p, -6, 22, 58, 14, { bars: 3 });
      bumper(p, 46, 96, 58);
      tailLamp(p, { shape: [[end - 61, 74], [end - 60, 104], [end - 76, 106], [end - 90, 100], [end - 86, 74]], lines: [[[end - 64, 100], [end - 85, 98]], [[end - 64, 77.6], [end - 83, 77.6]]], blink: [[end - 64, 82], [end - 64, 89], [end - 84, 89], [end - 83, 82]] });
      p.mark = Mark.tint;
      plateBed(p, end, 75, 25, 23);
      as(p, () => p.box(end - 32, 99, 38, 3.4, "#c3c9cd"));
      seam(p, [end - 58, 110], [end - 58, 56], [end + 5, 54]);
      reflector(p, end - 78, 34, 18, 4);
    },
    glass: (p, band) =>
      panes(p, band, {
        low: (x) => soft(taxi.belt)(x) * 100 + 4, high: () => 159, front: [104, 161],
        sides: [[1.26, 0.92, 0.86, 0.98], [0.82, 0.58, 0.06, 0.06], [-0.01, -0.01, -0.94, -0.96], [-1.04, -1.03, -1.62, -1.78]], posts: [0.025, -1.0], rearLow: 108, rearHigh: 158, wiper: true,
      }),
    top: fromAbove([1.92, 1.5], 84, [0.6, -1.87, 0.645]),
  },
  extras(shell, sheet) {
    grips(shell, [[0.14, 0.855, 0.875], [-0.08, 0.855, 0.875]], true);
    // Taxis have their mirrors far in front.
    for (const side of [1, -1]) {
      shell.box([1.62, side * 0.72 - 0.012, 0.93], [1.645, side * 0.72 + 0.012, 1.09], { stuff: CarStuff.Plain, color: [16, 17, 18] });
      pod(shell, [1.63, side * 0.73, 1.13], [0.09, 0.17, 0.12], { stuff: CarStuff.Coat, color: own });
    }
    const [x, z] = [0.12, 1.715];
    pod(shell, [x, 0, z + 0.075], [0.19, 0.46, 0.17], { stuff: CarStuff.Coat, color: [240, 236, 220] }, 0.35);
    const lamp = sheet.region(TAXI_LAMP);
    const look: Look = { stuff: CarStuff.Sign };
    shell.face([[x + 0.098, -0.19, z + 0.015], [x + 0.098, 0.19, z + 0.015], [x + 0.092, 0.19, z + 0.14], [x + 0.092, -0.19, z + 0.14]], look, lamp);
    shell.face([[x - 0.098, 0.19, z + 0.015], [x - 0.098, -0.19, z + 0.015], [x - 0.092, -0.19, z + 0.14], [x - 0.092, 0.19, z + 0.14]], look, lamp);
    decal(shell, sheet, TAXI_DOOR, -0.92, -0.3, 0.862, 0.62, 0.8);
    const free = sheet.region(FREE);
    shell.face([[1.395, 0.26, 1.075], [1.36, 0.5, 1.075], [1.32, 0.5, 1.155], [1.355, 0.26, 1.155]], look, free);
  },
};
const as = (p: Pen, draw: () => void) => {
  p.mark = Mark.bare;
  draw();
  p.mark = Mark.tint;
};

// ---- Working cars -------------------------------------------------------------

const TRUCK_WHITE: CarKind["colors"] = [[84, 238, 240, 240], [8, 188, 192, 196], [8, 42, 66, 116]];
const steelGrey: Look = { stuff: CarStuff.Plain, color: [52, 55, 58] };

/** The small truck of farmers, builders and fish shops. */
const keiTruck: CarKind = {
  length: 3.395, width: 1.475, nose: 0.62, base: 1.9, pace: 0.9, needs: 1.7, share: [8, 4],
  wheel: { r: 0.265, wide: 0.15, front: 1.0775, back: -0.8225, aside: 0.71, rim: 2 },
  low: 0.2, crown: 0.03,
  belt: [[1.7, 0.98], [1.5, 1.03], [1.2, 1.05], [0.3, 1.05]],
  metal: { front: 1.6975, back: 0.36, half: 0.7375, nose: 0.24, tail: 0.05, bowFront: 0.07, bowBack: 0 },
  rows: UPRIGHT.map(([a, b, c]) => [a, b, c, 0]),
  glass: {
    base: { front: 1.5, back: 0.38, half: 0.7, nose: 0.18, tail: 0.05, bowFront: 0.1, bowBack: 0 },
    top: { front: 1.0, back: 0.44, half: 0.6, nose: 0.1, tail: 0.05, bowFront: 0.05, bowBack: 0 },
    roof: [[1.0, 1.68], [0.75, 1.74], [0.44, 1.73]], dome: 0.025,
  },
  cabin: { front: 1.25, back: 0.42, half: 0.62, roof: 1.7, belt: 1.05, seat: 0.72, kind: 2 },
  colors: TRUCK_WHITE,
  plates: [[1.702, 0.36], [-1.71, 0.4]],
  paint: {
    metal(p, band) {
      metal(p, band, { wheels: [1.0775, -3], arch: 0.31, hub: 0.265, low: 20, high: soft(keiTruck.belt), doors: [1.34, 0.44], handles: [0.56] });
      headLamp(p, { shape: [[40, 64], [40, 80], [64, 82], [70, 76], [66, 65]], lenses: [[52, 72.6, 6.4]], blink: [[60.6, 68], [60.6, 78], [67, 77], [65, 68]], chrome: true });
      p.over(() => p.box(-6, 82, 48, 1.4, "rgba(0,0,0,0.5)"));
      grille(p, -6, 24, 44, 9, { bars: 2 });
      trim(p, [-6, 20], [-6, 40], [72, 40], [80, 28], [80, 20]);
      seam(p, [-6, 44], [78, 44]);
    },
    glass: (p, band) =>
      panes(p, band, { low: () => 109, high: () => 164, front: [108, 166], sides: [[1.36, 1.04, 0.5, 0.5]], posts: [], rearLow: 114, rearHigh: 158, heated: false }),
    top: fromAbove([1.62, 1.5], 73, [1.0, 0.44, 0.6]),
  },
  extras(shell, _, seed) {
    mirrors(shell, 1.2, 0.72, 1.18, 1.2);
    const coat: Look = { stuff: CarStuff.Coat, color: own };
    // The bed with its low sides.
    shell.box([-1.69, -0.72, 0.6], [0.32, 0.72, 0.66], coat);
    for (const side of [1, -1]) {
      shell.box([-1.69, side > 0 ? 0.69 : -0.73, 0.64], [0.32, side > 0 ? 0.73 : -0.69, 0.94], coat);
      for (const x of [-1.2, -0.6, 0.0]) shell.box([x - 0.02, side > 0 ? 0.728 : -0.745, 0.66], [x + 0.02, side > 0 ? 0.745 : -0.728, 0.92], coat);
    }
    shell.box([-1.7, -0.73, 0.64], [-1.66, 0.73, 0.94], coat);
    shell.box([0.28, -0.7, 0.64], [0.32, 0.7, 1.5], { stuff: CarStuff.Plain, color: [70, 74, 78] });
    shell.box([-1.6, -0.35, 0.3], [0.3, 0.35, 0.6], { stuff: CarStuff.Plain, color: [20, 21, 22] });
    shell.box([-1.72, -0.66, 0.42], [-1.66, 0.66, 0.6], steelGrey);
    lampsBehind(shell, -1.725, 0.56, 0.51);
    // What it carries: crates, boxes and sacks.
    const loads: [number, number, number][] = [[214, 170, 32], [156, 116, 72], [182, 52, 40], [66, 104, 74], [168, 128, 82]];
    const random = (n: number) => (((seed * 131 + n * 7919) % 101) + 101) % 101 / 101;
    for (let i = 0; i < 3 + (seed % 4); i++) {
      const [x, y] = [-1.5 + (i % 3) * 0.58, i % 2 ? -0.62 : 0.06];
      const [w, d, h] = [0.42 + random(i) * 0.1, 0.5, 0.26 + random(i + 9) * 0.24];
      shell.box([x, y, 0.66], [x + w, y + d, 0.66 + h], { stuff: CarStuff.Plain, color: loads[Math.floor(random(i + 5) * loads.length)] });
    }
  },
};

/** Red and amber lamps on a bar. */
function lampsBehind(shell: Shell, x: number, y: number, z: number): void {
  for (const side of [1, -1]) {
    shell.face([[x, side * y + 0.1, z - 0.045], [x, side * y - 0.1, z - 0.045], [x, side * y - 0.1, z + 0.045], [x, side * y + 0.1, z + 0.045]], { stuff: CarStuff.Skin, color: [255, 255, 255] }, TAILS && [TAILS[0], TAILS[1], TAILS[2], TAILS[3]]);
  }
}
/** The picture of plain lamps, once the sheet is laid out. */
let TAILS: [number, number, number, number] | undefined;
const TAIL_PIECE: Piece = {
  x: 0, y: 0, w: 20, h: 9, fine: 1.4,
  paint: (p) => {
    p.mark = Mark.glass;
    p.box(-1, -1, 22, 11, "#7c0a12");
    p.mark = Mark.lamp;
    p.box(1, 1, 8, 7, "#e8121e");
    p.box(11, 1, 5, 7, "#ff8a14");
    p.mark = Mark.bare;
    p.box(17, 1, 3, 7, "#e6e9ec");
  },
};
EXTRA_PIECES.push(TAIL_PIECE);
export const layPictures = (sheet: Sheet) => (TAILS = sheet.region(TAIL_PIECE));

const truck: CarKind = {
  length: 6.0, width: 1.98, nose: 0.9, base: 3.35, pace: 0.88, needs: 2.2, share: [8, 12],
  wheel: { r: 0.38, wide: 0.24, front: 2.1, back: -1.25, aside: 0.94, rim: 2 },
  low: 0.32, crown: 0.03,
  belt: [[3.0, 1.22], [2.8, 1.28], [2.4, 1.3], [1.3, 1.3]],
  metal: { front: 3.0, back: 1.42, half: 0.95, nose: 0.26, tail: 0.05, bowFront: 0.08, bowBack: 0 },
  rows: UPRIGHT.map(([a, b, c]) => [a, b, c, 0]),
  glass: {
    base: { front: 2.86, back: 1.44, half: 0.9, nose: 0.2, tail: 0.05, bowFront: 0.1, bowBack: 0 },
    top: { front: 2.42, back: 1.48, half: 0.79, nose: 0.12, tail: 0.05, bowFront: 0.06, bowBack: 0 },
    roof: [[2.42, 2.06], [2.1, 2.14], [1.48, 2.14]], dome: 0.03,
  },
  cabin: { front: 2.6, back: 1.5, half: 0.8, roof: 2.08, belt: 1.32, seat: 1.98, kind: 2 },
  colors: TRUCK_WHITE,
  plates: [[3.006, 0.52], [-3.03, 0.6]], business: true,
  paint: {
    metal(p, band) {
      metal(p, band, { wheels: [2.1, -9], arch: 0.43, hub: 0.38, low: 32, high: soft(truck.belt), doors: [2.62, 1.52], handles: [1.66], folds: [[104, 104]] });
      headLamp(p, { shape: [[58, 66], [58, 84], [90, 86], [98, 80], [94, 67]], lenses: [[72, 75.6, 7]], blink: [[84, 70], [84, 82], [94, 81], [91, 70]], chrome: true });
      grille(p, -6, 90, 62, 13, { bars: 3 });
      trim(p, [-6, 30], [-6, 60], [94, 60], [106, 46], [106, 30]);
      grille(p, -6, 38, 48, 10, { bars: 2 });
      seam(p, [-6, 64], [98, 64]);
    },
    glass: (p, band) => panes(p, band, { low: () => 135, high: () => 201, front: [134, 203], sides: [[2.7, 2.38, 1.6, 1.6]], posts: [], rearLow: 140, rearHigh: 190, heated: false }),
    top: fromAbove([2.9, 2.86], 95, [2.42, 1.48, 0.79]),
  },
  extras(shell, sheet) {
    const coat: Look = { stuff: CarStuff.Coat, color: own };
    for (const side of [1, -1]) {
      shell.box([2.66, side * 1.02 - 0.015, 1.34], [2.69, side * 1.02 + 0.015, 1.8], { stuff: CarStuff.Plain, color: [16, 17, 18] });
      pod(shell, [2.67, side * 1.05, 1.62], [0.09, 0.19, 0.36], { stuff: CarStuff.Plain, color: [20, 21, 23] });
    }
    // The box, on its frame.
    const [x0, x1, y, z0, z1] = [-2.98, 1.3, 0.985, 0.86, 2.92];
    shell.box([x0, -y, z0], [x1, y, z1], coat);
    decal(shell, sheet, PARCEL, x0 + 0.2, x1 - 0.2, y + 0.004, z0 + 0.03, z1 - 0.03);
    const doors = sheet.region(DOORS_BACK);
    shell.face([[x0 - 0.004, y, z0], [x0 - 0.004, -y, z0], [x0 - 0.004, -y, z1], [x0 - 0.004, y, z1]], { stuff: CarStuff.Skin, color: own }, doors);
    for (const z of [z0, z1 - 0.05]) for (const side of [1, -1]) shell.box([x0, side > 0 ? y : -y - 0.02, z], [x1, side > 0 ? y + 0.02 : -y, z + 0.05], { stuff: CarStuff.Shiny, color: [176, 181, 185] });
    shell.box([-2.9, -0.42, 0.46], [2.2, 0.42, 0.86], { stuff: CarStuff.Plain, color: [22, 23, 24] });
    for (const side of [1, -1]) {
      shell.box([-0.2, side > 0 ? 0.55 : -0.93, 0.44], [0.75, side > 0 ? 0.93 : -0.55, 0.78], steelGrey);
      shell.box([-2.0, side > 0 ? 0.62 : -0.96, 0.8], [-0.5, side > 0 ? 0.96 : -0.62, 0.86], { stuff: CarStuff.Plain, color: [16, 17, 18] });
    }
    shell.box([-3.02, -0.92, 0.5], [-2.94, 0.92, 0.66], steelGrey);
    lampsBehind(shell, -3.026, 0.72, 0.72);
    // The second pair of wheels at the back.
    shell.part = CarPart.wheel;
    for (const side of [1, -1]) {
      shell.joint = [-1.25, side * 0.6, 0.38];
      shell.turned([-1.25, side * 0.66, 0.38], [0, side, 0], [[0.33, -0.24], [0.38, -0.2], [0.38, -0.04], [0.33, 0]], { stuff: CarStuff.Plain, color: [24, 24, 25] }, 16);
    }
    shell.part = CarPart.body;
  },
};

const BUS_HIGH = 2.52;
const bus: CarKind = {
  length: 10.4, width: 2.49, nose: 2.3, base: 5.2, pace: 0.85, needs: 5, share: [0, 8],
  wheel: { r: 0.48, wide: 0.28, front: 2.9, back: -2.3, aside: 1.2, rim: 2 },
  low: 0.26, crown: 0,
  belt: [[5.2, 1.0], [4.9, 1.06], [4.4, 1.22], [0, 1.24], [-5.2, 1.24]],
  metal: { front: 5.2, back: -5.2, half: 1.245, nose: 0.32, tail: 0.2, bowFront: 0.12, bowBack: 0.03 },
  rows: [[0, 0.05, 0.06, 0.05], [0.05, 0.01, 0.01, 0.01], [0.3, 0, 0, 0], [0.7, 0, 0, 0], [1, 0.012, 0.004, 0.004]],
  glass: {
    base: { front: 5.186, back: -5.194, half: 1.24, nose: 0.31, tail: 0.2, bowFront: 0.12, bowBack: 0.03 },
    top: { front: 5.05, back: -5.12, half: 1.17, nose: 0.28, tail: 0.18, bowFront: 0.12, bowBack: 0.03 },
    roof: [[5.05, 2.9], [4.0, 2.93], [-5.12, 2.93]], dome: 0.07,
  },
  cabin: { front: 4.7, back: -5.0, half: 1.15, roof: 2.6, belt: 1.24, seat: 4.1, kind: 1 },
  colors: [[34, 238, 238, 232], [22, 214, 226, 232], [22, 232, 224, 200], [22, 206, 222, 206]],
  plates: [[5.206, 0.42], [-5.207, 0.62]], business: true,
  paint: {
    metal(p, band) {
      const { at, end } = band;
      metal(p, band, { wheels: [2.9, -2.3], arch: 0.56, hub: 0.48, low: 26, high: () => 1.24, doors: [4.5, 3.6], handles: [], sill: 6 });
      // The stripes of the bus company.
      p.over(() => p.box(0, 0, 0, 0, "#000"));
      p.mark = Mark.bare;
      const [green, pale] = ["#1c7a52", "#8fc7a4"];
      for (const [z, h, color] of [[82, 26, green], [76, 4, pale]] as const) {
        p.box(-4, z, at(3.52) + 4, h, color);
        p.box(at(2.28), z, at(-1.68) - at(2.28), h, color);
        p.box(at(-2.92), z, end - at(-2.92) + 6, h, color);
      }
      p.mark = Mark.tint;
      // Two doors with glass down to the floor.
      for (const [a, b] of [[4.5, 3.6], [0.5, -0.6]]) {
        p.mark = Mark.bare;
        p.box(at(a), 34, at(b) - at(a), 96, "#15181b");
        p.mark = Mark.glass;
        const half = (at(a) + at(b)) / 2;
        p.box(at(a) + 4, 40, half - at(a) - 6, 90, "#0b0f13");
        p.box(half + 2, 40, at(b) - half - 6, 90, "#0b0f13");
        p.mark = Mark.bare;
        p.line("#c8cdd1", 1.4, [half - 5, 60], [half - 5, 118]);
        p.line("#c8cdd1", 1.4, [half + 5, 60], [half + 5, 118]);
      }
      p.mark = Mark.tint;
      for (const x of [1.4, -1.2, -3.6, -4.4]) seam(p, [at(x), 34], [at(x), 74]);
      headLamp(p, { shape: [[74, 58], [74, 74], [106, 75], [116, 70], [112, 58]], lenses: [[85, 66.4, 5.6], [99, 66.6, 5.6]], blink: [[106.5, 62], [106.5, 71], [113, 70], [111, 62]], chrome: true });
      trim(p, [-6, 24], [-6, 38], [120, 38], [126, 24]);
      seam(p, [-6, 54], [128, 54]);
      const z = 74;
      p.mark = Mark.glass;
      for (const [i, color] of ["#e8121e", "#ff8a14", "#e3e7ea"].entries()) {
        p.oval(end - 104, z + 20 - i * 12, 5.6, 5.6, "#17191b");
        p.mark = i < 2 ? Mark.lamp : Mark.bare;
        p.oval(end - 104, z + 20 - i * 12, 4.4, 4.4, color);
        p.mark = Mark.glass;
      }
      p.mark = Mark.bare;
      for (let i = 0; i < 9; i++) p.fade(end - 70, 44 + i * 4, 76, 2.4, ["#16181a", "#4a4f53"]);
      reflector(p, end - 112, 36, 14, 4);
    },
    glass(p, band) {
      const { at, end } = band;
      p.mark = Mark.tint;
      p.box(-4, 0, end + 8, 400, "rgb(186 186 186)");
      const pane = (a: number, b: number, low: number, high: number) => {
        p.mark = Mark.bare;
        p.round(a - 2, low - 2, b - a + 4, high - low + 4, 4, "#0c0e10");
        p.mark = Mark.glass;
        p.round(a, low, b - a, high - low, 3, "#0a0d11");
      };
      // Windscreen in two parts, with the sign over it.
      p.mark = Mark.bare;
      p.box(-4, 96, 126, 190, "#0c0e10");
      p.mark = Mark.glass;
      p.round(-6, 104, 118, 146, 6, "#0a0d11");
      p.mark = Mark.bare;
      p.line("#08090a", 2, [4, 106], [88, 124]);
      const windows: [number, number, number][] = [[4.42, 3.66, 128], [3.5, 2.5, 146], [2.4, 1.5, 146], [1.4, 0.56, 146], [0.44, -0.54, 128], [-0.7, -1.7, 158], [-1.8, -2.8, 158], [-2.9, -3.8, 158], [-3.9, -4.75, 158]];
      for (const [a, b, low] of windows) {
        pane(at(a), at(b), low, BUS_HIGH * 100 - 8);
        p.mark = Mark.bare;
        if (low > 130) p.box(at(a), 214, at(b) - at(a), 2.4, "#101214");
      }
      pane(end - 92, end + 5, 158, 236);
      p.mark = Mark.tint;
      p.over(() => p.fade(-4, 262, end + 8, 4, ["rgba(0,0,0,0.3)", "rgba(0,0,0,0)"]));
    },
  },
  extras(shell, sheet) {
    const dark: Look = { stuff: CarStuff.Plain, color: [17, 18, 20] };
    for (const side of [1, -1]) {
      shell.box([5.02, side * 1.3 - 0.02, 2.0], [5.36, side * 1.3 + 0.02, 2.04], dark);
      pod(shell, [5.34, side * 1.32, 1.76], [0.1, 0.2, 0.42], dark);
    }
    const look: Look = { stuff: CarStuff.Sign };
    const front = sheet.region(BUS_FRONT);
    shell.face([[5.082, -0.76, 2.56], [5.082, 0.76, 2.56], [5.07, 0.76, 2.84], [5.07, -0.76, 2.84]], look, front);
    shell.face([[-5.136, 0.5, 2.58], [-5.136, -0.5, 2.58], [-5.13, -0.5, 2.82], [-5.13, 0.5, 2.82]], look, sheet.region(BUS_SIDE));
    shell.face([[3.5, 1.215, 2.24], [2.5, 1.215, 2.24], [2.5, 1.205, 2.46], [3.5, 1.205, 2.46]], look, sheet.region(BUS_SIDE));
    shell.box([-3.4, -0.7, 2.96], [-1.2, 0.7, 3.12], { stuff: CarStuff.Coat, color: own });
  },
};

export const CAR_KINDS: Record<string, CarKind> = { sedan, hatch, kei, van, suv, taxi, keiTruck, truck, bus };

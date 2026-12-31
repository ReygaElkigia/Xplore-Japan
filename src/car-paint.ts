import type { P2 } from "./mesh";
import type { Pen, Point } from "./pen";
import { Mark } from "./sheet";

/**
 * What is painted on cars: lamps, grilles, windows, doors and their seams. All in centimetres.
 *
 * Two bands go around a car, a low one of metal and a high one of glass. They start in the middle of
 * the front and end in the middle of the back, and the other side of the car has the same picture
 * turned around. A third picture shows the car from above.
 */
export interface Band {
  /**
   * Centimetres along the band for a spot on the side, x metres in front of the middle of the car. The
   * glass leans in from all sides, so there it also depends on the height z in centimetres.
   */
  at(x: number, z?: number): number;
  /** The whole length. */
  end: number;
  /** Where it goes around the corners at the front and at the back. */
  corners: P2;
}

const as = (p: Pen, mark: string, draw: () => void) => {
  const old = p.mark;
  p.mark = mark;
  draw();
  p.mark = old;
};
/** Grey that makes the paint of the car this many times as bright. */
const coat = (k: number) => {
  const v = Math.round(255 * (k / 2) ** (1 / 2.2));
  return `rgb(${v} ${v} ${v})`;
};
const dark = (a: number) => `rgba(6,7,9,${a})`;
const light = (a: number) => `rgba(255,255,255,${a})`;
const BLACK = "#121417";
const SEAL = "#0a0b0c";

// ---- Parts ----------------------------------------------------------------

/** The gap between two sheets of metal. */
export function seam(p: Pen, ...points: Point[]): void {
  p.over(() => {
    p.line(light(0.22), 0.7, ...points.map(([x, y]): Point => [x + 0.7, y - 0.4]));
    p.line(dark(0.82), 0.85, ...points);
  });
}
/** A fold in the metal: light above, shade below. */
export function fold(p: Pen, much: number, ...points: Point[]): void {
  p.over(() => {
    for (const [i, a] of [0.5, 0.34, 0.2, 0.1].entries()) {
      p.line(light(a * much), 1.4, ...points.map(([x, y]): Point => [x, y + 0.9 + i * 1.3]));
      p.line(dark(a * much), 1.4, ...points.map(([x, y]): Point => [x, y - 0.9 - i * 1.3]));
    }
  });
}
const middle = (points: readonly Point[]): Point => [points.reduce((s, q) => s + q[0], 0) / points.length, points.reduce((s, q) => s + q[1], 0) / points.length];
/** The same shape, smaller by a share. */
const within = (points: readonly Point[], share: number): Point[] => {
  const [x, y] = middle(points);
  return points.map(([u, v]): Point => [x + (u - x) * share, y + (v - y) * share]);
};

interface HeadLamp {
  shape: Point[];
  /** Middle and radius of the lenses. */
  lenses: [s: number, z: number, r: number][];
  /** A line of light, on when the lamps are. */
  line?: Point[];
  /** Where it blinks. */
  blink?: Point[];
  chrome?: boolean;
}
export function headLamp(p: Pen, { shape, lenses, line, blink, chrome = false }: HeadLamp): void {
  as(p, Mark.glass, () => {
    p.shape(SEAL, ...within(shape, 1.05));
    p.body(chrome ? ["#eef2f5", "#9aa3aa", "#dfe5e9", "#7e878e", "#cfd6db"] : ["#3c4248", "#1b1f23", "#4b525a", "#22262a"], ...shape);
    p.over(() => {
      p.line(light(0.35), 0.8, ...shape, shape[0]);
      p.line(dark(0.5), 1.2, ...within(shape, 0.9), within(shape, 0.9)[0]);
    });
    if (blink) as(p, Mark.lamp, () => p.shape("#ff8a14", ...blink));
    for (const [s, z, r] of lenses) {
      p.oval(s, z, r * 1.34, r * 1.34, "#0d0f11");
      p.ring("#d6dce1", r * 0.16, s, z, r * 1.2);
      p.oval(s, z, r, r, "#6d777f");
      as(p, Mark.lamp, () => p.oval(s, z, r * 0.86, r * 0.86, "#eaf1f8"));
      p.over(() => {
        p.oval(s, z - r * 0.28, r * 0.72, r * 0.42, dark(0.26));
        p.oval(s - r * 0.28, z + r * 0.34, r * 0.3, r * 0.2, light(0.75));
      });
    }
    if (line) as(p, Mark.lamp, () => p.line("#f4f8ff", 1.7, ...line));
    p.over(() => p.shape(light(0.10), shape[0], shape[1], middle(shape)));
  });
}

interface TailLamp {
  shape: Point[];
  /** Lines of light, brighter when the car brakes. */
  lines: Point[][];
  blink?: Point[];
  back?: Point[];
}
export function tailLamp(p: Pen, { shape, lines, blink, back }: TailLamp): void {
  as(p, Mark.glass, () => {
    p.shape(SEAL, ...within(shape, 1.05));
    p.body(["#5e070d", "#9c0f18", "#c21a22", "#7c0a12"], ...shape);
    p.over(() => {
      const [x, y] = middle(shape);
      p.c.save();
      p.c.beginPath();
      for (const [u, v] of shape) p.c.lineTo(u, -v);
      p.c.clip();
      for (let i = -9; i <= 9; i++) p.line(dark(0.16), 0.5, [x - 60, y + i * 2.1], [x + 60, y + i * 2.1]);
      p.c.restore();
      p.line(light(0.32), 0.7, ...shape, shape[0]);
    });
    if (back) p.shape("#e3e7ea", ...back);
    as(p, Mark.lamp, () => {
      if (blink) p.shape("#ff8a14", ...blink);
      for (const points of lines) p.line("#e8121e", 2.4, ...points);
    });
  });
}

/** An opening with bars across. */
export function grille(p: Pen, x: number, y: number, w: number, h: number, { bars = 5, chrome = false, round = 3, mesh = false } = {}): void {
  as(p, Mark.bare, () => {
    p.round(x - 1.4, y - 1.4, w + 2.8, h + 2.8, round + 1, chrome ? "#c9d0d5" : "#0b0c0e");
    p.round(x, y, w, h, round, "#0c0d0f");
    if (mesh) {
      for (let i = 0; i < w / 2.6; i++) for (let k = 0; k < h / 2.4; k++) p.oval(x + 1.6 + i * 2.6 + (k % 2) * 1.3, y + 1.4 + k * 2.4, 0.95, 0.8, "#23272b");
    } else
      for (let i = 0; i < bars; i++) {
        const z = y + ((i + 0.5) * h) / bars;
        p.fade(x + 0.6, z - 1, w - 1.2, 2, chrome ? ["#5f686f", "#dfe5e9", "#aab2b8"] : ["#17191c", "#3b4147", "#23272b"]);
      }
    p.over(() => p.fade(x, y + h - 3, w, 3, [dark(0), dark(0.6)]));
  });
}

/** Black plastic. */
export function trim(p: Pen, ...points: Point[]): void {
  as(p, Mark.bare, () => p.shape(BLACK, ...points));
  p.over(() => p.line(light(0.12), 0.6, ...points));
}

const handle = (p: Pen, s: number, z: number) =>
  p.over(() => {
    p.oval(s, z, 9.5, 3.4, dark(0.35));
    p.oval(s, z - 0.8, 8.5, 2.4, dark(0.2));
  });

interface Side {
  /** Middle of the wheels in metres from the middle of the car, and the radius of the openings. */
  wheels: P2;
  arch: number;
  hub: number;
  /** From the ground to where the metal starts, and to the windows. */
  low: number;
  high: (x: number) => number;
  /** Where doors begin and end, in metres, from the front to the back. */
  doors: number[];
  handles: number[];
  /** Folds along the side: height at the front and at the back. */
  folds?: P2[];
  sill?: number;
  /** Dark plastic around the wheels. */
  rough?: boolean;
  slides?: boolean;
}

/** The metal of the whole band with wheel openings, doors and folds. Lamps come on top. */
export function metal(p: Pen, band: Band, { wheels, arch, hub, low, high, doors, handles, folds = [], sill = 12, rough = false, slides = false }: Side): void {
  const { at, end } = band;
  p.mark = Mark.tint;
  p.box(-4, 0, end + 8, 260, coat(1));
  const [first, last] = [at(wheels[0]), at(wheels[1])];
  p.over(() => {
    // Dust and shade towards the ground.
    p.fade(-4, low, end + 8, 34, ["rgba(70,62,50,0.34)", "rgba(70,62,50,0)"]);
    p.fade(-4, low, end + 8, 13, [dark(0.42), dark(0)]);
  });
  for (const [a, b] of folds) fold(p, 0.42, [at(wheels[0]) - 62, a], [at(0), (a + b) / 2 + 0.6], [at(wheels[1]) + 58, b]);
  const wide = arch * 100;
  if (rough)
    for (const s of [first, last]) {
      as(p, Mark.bare, () => p.oval(s, hub * 100, wide + 7, wide + 7, "#1a1c1f"));
      p.over(() => p.ring(light(0.10), 0.8, s, hub * 100, wide + 6.6));
    }
  trim(p, [first + wide, low - 6], [first + wide - 1, low + sill], [last - wide + 1, low + sill], [last - wide, low - 6]);
  if (rough) trim(p, [-4, low - 4], [-4, low + 9], [end + 4, low + 9], [end + 4, low - 4]);
  // Doors: straight down at the front, around the wheel at the back.
  const foot = low + sill + 1;
  doors.forEach((x, i) => {
    const s = at(x);
    const top = high(x) * 100;
    if (i === doors.length - 1 && Math.abs(s - last) < wide + 12) {
      const curve: Point[] = [];
      for (let a = 0; a <= 5; a++) {
        const turn = Math.PI - (a / 5) * 1.05;
        curve.push([last + Math.cos(turn) * (wide + 5), hub * 100 + Math.sin(turn) * (wide + 5)]);
      }
      seam(p, [last - wide - 5, foot], ...curve, [s, Math.max(curve[5][1] + 6, top * 0.82)], [s + 1, top + 4]);
    } else seam(p, [s, foot], [s, top - 14], [s - 1.4, top + 4]);
  });
  seam(p, [at(doors[0]), foot], [doors.length > 2 || Math.abs(at(doors[doors.length - 1]) - last) > wide + 12 ? at(doors[doors.length - 1]) : last - wide - 5, foot]);
  if (slides) {
    // The rail of a sliding door.
    const [s, z] = [at(doors[doors.length - 1]), high(doors[doors.length - 1]) * 100 - 9];
    p.over(() => p.fade(s, z - 1.3, end * 0.1, 2.6, [dark(0.8), dark(0.5)]));
  }
  for (const x of handles) handle(p, at(x), high(x) * 100 - 13);
  // The tank lid.
  p.over(() => {
    const s = at(wheels[1]) + 8;
    p.c.strokeStyle = dark(0.6);
    p.c.lineWidth = 0.6;
    p.c.beginPath();
    p.c.roundRect(s, -(high(wheels[1]) * 100 - 12), 15, 15, 4);
    p.c.stroke();
  });
  for (const s of [first, last]) {
    p.over(() => {
      p.ring(dark(0.45), 1.6, s, hub * 100, wide + 0.8);
      p.ring(light(0.16), 0.8, s, hub * 100, wide + 2.4);
    });
    cut(p, s, hub * 100, wide);
  }
}

/** Takes a round piece away, for a wheel. */
function cut(p: Pen, x: number, y: number, r: number): void {
  p.c.save();
  p.c.globalCompositeOperation = "destination-out";
  p.c.fillStyle = "#000";
  p.c.beginPath();
  p.c.arc(x, -y, r, 0, 7);
  p.c.fill();
  p.c.restore();
}

/** Bumper: the seam above it, and what is let into it. */
export function bumper(p: Pen, from: number, to: number, top: number): void {
  seam(p, [from, top], [to, top]);
}

export function reflector(p: Pen, x: number, y: number, w: number, h: number): void {
  as(p, Mark.glass, () => p.round(x, y, w, h, 1, "#a80f18"));
}

/** A shallow place for the number plate, in the middle. */
export function plateBed(p: Pen, x: number, y: number, half: number, h: number): void {
  p.over(() => {
    p.round(x - half, y, half * 2, h, 3, dark(0.34));
    p.fade(x - half, y + h - 5, half * 2, 5, [dark(0), dark(0.5)]);
  });
}

// ---- Glass ----------------------------------------------------------------

interface Panes {
  /** Height of the lower and upper edge of the glass, in centimetres. */
  low: (x: number) => number;
  high: (x: number) => number;
  /** Side windows as [front low, front high, back high, back low] in metres. */
  sides: [number, number, number, number][];
  /** Posts between windows that are black. */
  posts: number[];
  /** Centimetres of metal between the corner at the back and the rear window. */
  post?: number;
  rearLow: number;
  rearHigh: number;
  front: P2;
  visors?: boolean;
  heated?: boolean;
  wiper?: boolean;
}

const PANE = ["#10151a", "#0a0d11", "#07090c"];

export function panes(p: Pen, { at, end, corners }: Band, { low, high, sides, posts, post = 3, rearLow, rearHigh, front: [bottom, top], visors = true, heated = true, wiper = false }: Panes): void {
  const screen = corners[0] - 2;
  p.mark = Mark.tint;
  p.box(-4, 0, end + 8, 400, coat(1));
  const glass = (...points: Point[]) => {
    as(p, Mark.bare, () => p.shape(SEAL, ...points.map(([x, y]): Point => [x, y])));
    as(p, Mark.bare, () => p.line(SEAL, 3.4, ...points, points[0]));
    as(p, Mark.glass, () => {
      const ys = points.map(([, y]) => y);
      const [a, b] = [Math.min(...ys), Math.max(...ys)];
      p.c.save();
      p.c.beginPath();
      points.forEach(([x, y], i) => (i ? p.c.lineTo(x, -y) : p.c.moveTo(x, -y)));
      p.c.clip();
      const xs = points.map(([x]) => x);
      p.c.restore();
      p.shape(PANE[1], ...points);
      p.over(() => p.shape(light(0.02), [Math.min(...xs), a], [Math.max(...xs), a], [Math.max(...xs), b], [Math.min(...xs), b]));
    });
  };
  // The windscreen, with a black edge, the mirror, the stickers of the inspection, and wipers.
  glass([-5, bottom], [screen, bottom + 3], [screen - 3, top - 1], [-5, top]);
  as(p, Mark.bare, () => {
    p.fade(-5, bottom - 1, screen + 4, 7, [SEAL, SEAL, "rgba(10,11,12,0)"]);
    p.box(-5, top - 3.4, screen + 1, 4, SEAL);
    p.line(SEAL, 4.4, [screen, bottom], [screen - 3, top]);
    p.round(-13, top - 13, 26, 6.4, 2.5, "#15181b");
    p.box(-1.4, top - 9, 2.8, 8, "#15181b");
    p.box(-1.9, top - 19, 3.8, 3.8, "#1d6db3");
    p.line("#08090a", 1.5, [4, bottom + 2.5], [screen - 12, bottom + 7]);
    p.line("#08090a", 1.5, [-4, bottom + 1.5], [26, bottom + 5]);
    p.line("#2b3035", 0.6, [6, bottom + 3.6], [screen - 14, bottom + 8]);
  });
  // Side windows.
  for (const [a, b, c, d] of sides) {
    const points: Point[] = [[at(a, low(a)), low(a)], [at(b, high(b)), high(b)], [at(c, high(c)), high(c)], [at(d, low(d)), low(d)]];
    glass(...points);
    if (visors) as(p, Mark.glass, () => p.line("rgba(24,22,20,0.94)", 5.5, [points[1][0] - 1, high(b) - 3], [points[2][0] + 1, high(c) - 3]));
  }
  as(p, Mark.bare, () => {
    for (const x of posts) {
      const [foot, head] = [at(x, low(x)), at(x, high(x))];
      p.shape("#0e1012", [foot - 4, low(x) - 1.5], [head - 3, high(x) + 1.5], [head + 4, high(x) + 1.5], [foot + 4, low(x) - 1.5]);
    }
    // Rubber along the lower edge.
    const [a, b] = [sides[0][0], sides[sides.length - 1][3]];
    p.line("#1b1e21", 1.8, ...[0, 0.25, 0.5, 0.75, 1].map((t): Point => [at(a + (b - a) * t, low(a)), low(a + (b - a) * t) - 1.4]));
  });
  // The rear window.
  const from = corners[1] + post;
  glass([from + 2, rearLow], [from + 5, rearHigh], [end + 5, rearHigh], [end + 5, rearLow]);
  if (heated) as(p, Mark.glass, () => p.over(() => {
    for (let z = rearLow + 5; z < rearHigh - 4; z += 3.2) p.line("rgba(150,96,60,0.34)", 0.45, [from + 9, z], [end + 5, z]);
  }));
  as(p, Mark.bare, () => {
    p.round(end - 14, rearHigh - 1, 20, 2.6, 1, "#111315");
    if (wiper) p.line("#0a0b0c", 1.6, [end + 2, rearLow + 1.5], [end - 34, rearLow + 5]);
  });
  as(p, Mark.lamp, () => p.round(end - 11, rearHigh - 4.4, 16, 1.7, 0.8, "#e8121e"));
}

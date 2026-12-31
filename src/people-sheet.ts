import type { Features } from "./face";
import { facePiece } from "./face-paint";
import type { Pen, Point } from "./pen";
import { Mark, type Piece } from "./sheet";

/**
 * What is painted on people. All in centimetres on someone 166 cm tall, with heights from the ground
 * and x along the way around: 0 is the middle of the front, plus is their left side, and both ends
 * meet at the back. Grey parts take the colour of the cloth, the skin or the hair.
 */
export const AROUND = { body: 50, arm: 18, leg: 26, head: 28 } as const;

/** Grey that makes the own colour this many times as bright. */
const tint = (k: number, warm = 0) => {
  const v = (m: number) => Math.round(255 * Math.min(1, (k * m) / 2) ** (1 / 2.2));
  return `rgb(${v(1 + warm)} ${v(1 - warm * 0.35)} ${v(1 - warm * 0.5)})`;
};
const dark = (a: number) => `rgba(8,8,12,${a})`;
const light = (a: number) => `rgba(255,255,255,${a})`;

const cloth = (p: Pen, x: number, y: number, w: number, h: number, k = 1) => {
  p.mark = Mark.tint;
  p.box(x, y, w, h, tint(k));
};
const bare = (p: Pen, draw: () => void) => {
  const old = p.mark;
  p.mark = Mark.bare;
  draw();
  p.mark = old;
};
/** Soft lines where cloth folds. */
function folds(p: Pen, n: number, x0: number, y0: number, x1: number, y1: number, tilt: number, long: number, much = 1): void {
  p.over(() => {
    p.c.save();
    p.c.lineCap = "round";
    for (let i = 0; i < n; i++) {
      const [x, y] = [p.between(x0, x1), p.between(y0, y1)];
      const l = long * p.between(0.5, 1.2);
      const lean = tilt * p.between(0.4, 1.3) * (p.r() < 0.5 ? -1 : 1);
      const at = (t: number, off: number): Point => [x + Math.cos(lean) * l * t - Math.sin(lean) * (off + Math.sin(t * 3) * l * 0.08), y + Math.sin(lean) * l * t + Math.cos(lean) * off];
      for (const [wide, a, end] of [[6.5, 0.022, 0.62], [5, 0.028, 0.58], [3.6, 0.034, 0.54], [2.2, 0.04, 0.48], [1.1, 0.045, 0.4]]) {
        p.line(dark(a * much), wide, at(-end, 0), at(-0.2, 0), at(0.2, 0), at(end, 0));
        p.line(light(a * 0.6 * much), wide * 0.8, at(-end, 3.4), at(-0.2, 3.4), at(0.2, 3.4), at(end, 3.4));
      }
    }
    p.c.restore();
  });
}
const seam = (p: Pen, ...points: Point[]) =>
  p.over(() => {
    p.line(dark(0.09), 1.5, ...points);
    p.line(dark(0.24), 0.5, ...points);
    p.line(light(0.1), 0.5, ...points.map(([x, y]): Point => [x + 0.6, y]));
  });
const button = (p: Pen, x: number, y: number, color = "#1d1b1a", r = 0.75) => {
  bare(p, () => p.oval(x, y, r, r, color));
  p.over(() => p.oval(x - r * 0.25, y + r * 0.3, r * 0.4, r * 0.3, light(0.45)));
};

// ---- Upper body: from the hips to the neck, or down to the knees for coats --------------------------

type Draw = (p: Pen) => void;
const top = (draw: Draw, low = 72): Piece => ({ x: -51, y: low - 1, w: 102, h: 148 - low, fine: 1.6, paint: (p) => {
  cloth(p, -52, low - 2, 104, 150 - low);
  draw(p);
  // The sides lie in the shade of the arms.
  p.over(() => {
    for (const x of [-25, 25]) p.fade(x - 9, low, 18, 138 - low, ["rgba(0,0,0,0.0)", "rgba(0,0,0,0.16)", "rgba(0,0,0,0.0)"], true);
  });
} });

const lapels = (p: Pen, deep: number, wide: number, inside: () => void) => {
  // What shows between the lapels.
  p.within([[-wide * 0.72, 148], [0, deep], [wide * 0.72, 148]], inside);
  p.mark = Mark.tint;
  for (const s of [-1, 1]) {
    p.shape(tint(1.12), [s * wide * 0.6, 147], [s * wide, 141], [s * (wide + 2.4), 131], [s * (wide * 0.98), 130], [s * (wide + 0.6), 127.5], [0, deep], [s * 0.6, deep + 2]);
    seam(p, [s * wide, 141], [s * (wide + 2.4), 131], [s * (wide * 0.98), 130], [s * (wide + 0.6), 127.5], [0, deep]);
    p.over(() => p.line(dark(0.2), 1.2, [s * (wide * 0.62), 146], [s * 2.2, deep + 9]));
  }
};
const shirtIn = (p: Pen, color: string, tie?: string) => () => {
  p.mark = Mark.bare;
  p.box(-14, 90, 28, 60, color);
  p.over(() => p.fade(-14, 100, 28, 44, ["rgba(20,30,60,0.26)", "rgba(20,30,60,0.02)"]));
  if (tie) {
    p.shape(tie, [-1.5, 141], [1.5, 141], [3, 112], [0, 106], [-3, 112]);
    p.shape(tie, [-2, 143.5], [2, 143.5], [1.4, 140], [-1.4, 140]);
    p.over(() => {
      for (let y = 108; y < 141; y += 3.4) p.line(light(0.2), 0.7, [-3, y], [3, y + 3]);
      p.line(dark(0.4), 0.5, [-1.5, 140.2], [1.5, 140.2]);
    });
  } else for (let y = 108; y < 140; y += 7) p.oval(0, y, 0.55, 0.55, "#c9ccd2");
  for (const s of [-1, 1]) p.shape(color, [s * 0.4, 142.6], [s * 6, 147], [s * 7, 140.5], [s * 3.6, 137.4]);
  p.over(() => { for (const s of [-1, 1]) p.line(dark(0.28), 0.4, [s * 0.4, 142.6], [s * 3.6, 137.4], [s * 7, 140.5]); });
};
/** A neckline. What one sees in it is the skin below. */
const neck = (p: Pen, deep: number, wide: number) => p.cut([-wide, 150], [-wide * 0.8, 142.5], [-wide * 0.42, 142.5 - deep * 0.72], [0, 142.5 - deep], [wide * 0.42, 142.5 - deep * 0.72], [wide * 0.8, 142.5], [wide, 150]);
const pockets = (p: Pen, y: number, flap = true) => {
  for (const s of [-1, 1]) {
    seam(p, [s * 9, y], [s * 20, y + 0.8]);
    if (flap) seam(p, [s * 9, y], [s * 9.2, y - 4.4], [s * 20, y - 3.8], [s * 20, y + 0.8]);
  }
};

export const TOPS = {
  suit: top((p) => {
    folds(p, 12, -20, 82, 20, 104, 0.5, 11);
    folds(p, 14, -48, 84, 48, 128, 0.9, 12);
    lapels(p, 103, 9.5, shirtIn(p, "#eef1f5", "#7a1f2c"));
    seam(p, [0, 103], [1, 72]);
    button(p, -1.4, 101); button(p, -1.4, 91.5);
    pockets(p, 88);
    seam(p, [13, 121], [20.5, 122.4]);
    seam(p, [50, 72], [50, 140]); seam(p, [-50, 72], [-50, 140]);
  }),
  suitBlue: top((p) => {
    folds(p, 14, -48, 84, 48, 128, 0.9, 12);
    lapels(p, 104, 9, shirtIn(p, "#cfdcf0", "#1f3360"));
    seam(p, [0, 104], [1, 72]);
    button(p, -1.4, 101); button(p, -1.4, 91.5);
    pockets(p, 88);
    seam(p, [13, 121], [20.5, 122.4]);
  }),
  jacket: top((p) => {
    folds(p, 16, -48, 80, 48, 128, 0.9, 12);
    lapels(p, 100, 8.6, () => {
      p.mark = Mark.bare;
      p.box(-14, 90, 28, 60, "#f2efe8");
      p.over(() => p.fade(-14, 96, 28, 44, ["rgba(60,40,20,0.22)", "rgba(60,40,20,0)"]));
      neck(p, 7, 7);
    });
    seam(p, [0, 100], [1, 72]);
    button(p, -1.6, 98, "#4a3b2c");
    pockets(p, 87);
  }),
  shirt: top((p) => {
    folds(p, 26, -48, 74, 48, 132, 1.1, 14);
    seam(p, [2, 72], [2, 141]); seam(p, [-2, 72], [-2, 141]);
    for (let y = 80; y < 140; y += 9) button(p, 0, y, "#e9e7e0", 0.6);
    neck(p, 5, 6);
    p.mark = Mark.tint;
    for (const s of [-1, 1]) {
      p.shape(tint(1.12), [s * 0.4, 139], [s * 7, 147], [s * 8.6, 142], [s * 5, 135]);
      seam(p, [s * 0.4, 139], [s * 5, 135], [s * 8.6, 142]);
    }
    seam(p, [9, 118], [9, 129], [18, 129], [18, 118], [13.5, 116.4], [9, 118]);
    seam(p, [-50, 131], [-30, 134]); seam(p, [50, 131], [30, 134]);
  }),
  tee: top((p) => {
    folds(p, 24, -48, 74, 48, 128, 1.0, 15);
    neck(p, 3.4, 8.6);
    p.over(() => p.line(dark(0.22), 1.6, [-8.4, 146], [-7, 141.6], [0, 138], [7, 141.6], [8.4, 146]));
  }),
  print: top((p) => {
    folds(p, 24, -48, 74, 48, 116, 1.0, 15);
    neck(p, 3.4, 8.6);
    p.over(() => p.line(dark(0.22), 1.6, [-8.4, 146], [-7, 141.6], [0, 138], [7, 141.6], [8.4, 146]));
    bare(p, () => {
      p.oval(0, 119, 8.6, 8.6, "#e8472c");
      p.shape("#f4efe2", [-13, 111], [-4, 124], [0, 119.6], [3.4, 122.6], [13, 111]);
      p.write("TOKYO DAYS", 0, 106.6, 3.6, "#f4efe2", { weight: 900, widest: 24 });
    });
  }),
  stripes: top((p) => {
    bare(p, () => { for (let y = 74; y < 137; y += 5) p.box(-52, y, 104, 2.3, "#f0ece2"); });
    p.mark = Mark.tint;
    folds(p, 22, -48, 74, 48, 128, 1.0, 14, 1.2);
    neck(p, 3, 9.6);
  }),
  hoodie: top((p) => {
    folds(p, 26, -48, 76, 48, 130, 1.0, 15, 1.3);
    p.over(() => { p.fade(-52, 72, 104, 6, ["rgba(0,0,0,0.26)", "rgba(0,0,0,0.12)"]); for (let x = -50; x < 50; x += 1.5) p.line(dark(0.12), 0.4, [x, 72], [x, 78]); });
    seam(p, [-13, 79], [-13, 86], [-8, 96], [8, 96], [13, 86], [13, 79]);
    neck(p, 5, 6);
    p.mark = Mark.tint;
    for (const s of [-1, 1]) p.shape(tint(0.82), [s * 5, 148], [s * 12, 147], [s * 12.5, 139], [s * 5, 132], [0, 135], [s * 1, 138]);
    bare(p, () => { for (const s of [-1, 1]) { p.line("#e9e6de", 0.6, [s * 3, 135], [s * 3.6, 120]); p.oval(s * 3.6, 119.4, 0.5, 1.1, "#c9c6be"); } });
    p.mark = Mark.tint;
    // The hood lies on the back.
    for (const s of [-1, 1]) { p.shape(tint(1.08), [s * 52, 147], [s * 32, 146], [s * 35, 128], [s * 44, 121], [s * 52, 120]); seam(p, [s * 32, 146], [s * 35, 128], [s * 44, 121], [s * 52, 120]); }
  }),
  knit: top((p) => {
    p.over(() => {
      for (let x = -50; x < 50; x += 2.1) p.line(dark(0.10), 0.5, [x, 72], [x, 143]);
      for (let y = 73; y < 143; y += 1.7) p.line(light(0.05), 0.4, [-51, y], [51, y]);
      p.fade(-52, 72, 104, 6, ["rgba(0,0,0,0.24)", "rgba(0,0,0,0.10)"]);
    });
    folds(p, 14, -48, 78, 48, 128, 0.9, 13);
    bare(p, () => { for (const s of [-1, 1]) p.shape("#eef0f3", [s * 0.4, 139], [s * 7, 147], [s * 8, 142.5], [s * 4.4, 136.4]); });
    neck(p, 3, 5.4);
  }),
  down: top((p) => {
    for (let y = 72; y < 141; y += 9) {
      p.mark = Mark.tint;
      p.fade(-52, y, 104, 9, [tint(0.52), tint(1.05), tint(1.38), tint(0.82), tint(0.5)]);
      p.over(() => { for (let x = -50; x < 51; x += p.between(3, 7)) p.line(dark(0.16), 0.7, [x, y + 0.4], [x + p.between(-1.6, 1.6), y + 3.4]); });
    }
    seam(p, [0, 72], [0, 145]); seam(p, [1.4, 72], [1.4, 145]);
    p.mark = Mark.tint;
    p.fade(-52, 139, 104, 10, [tint(0.6), tint(1.2), tint(1)]);
    seam(p, [0, 139], [0, 148]);
    for (const s of [-1, 1]) seam(p, [s * 12, 84], [s * 17, 98]);
  }),
  cardigan: top((p) => {
    folds(p, 16, -48, 76, 48, 128, 0.9, 13);
    bare(p, () => {
      p.shape("#f6f1ea", [-7, 148], [-9, 141], [-5, 71], [5, 71], [9, 141], [7, 148]);
      p.over(() => { for (const x of [-4, -1.4, 1.6, 4]) p.line("rgba(90,70,60,0.14)", 1.1, [x, 72], [x * 1.3, 134]); });
    });
    neck(p, 5, 7.6);
    for (const s of [-1, 1]) { seam(p, [s * 5, 71], [s * 9, 141], [s * 7, 148]); p.over(() => p.line(light(0.13), 1.6, [s * 6.4, 71], [s * 10.4, 141])); }
    for (let y = 82; y < 122; y += 9) button(p, 7.2, y, "#efe7da", 0.7);
  }),
  blouse: top((p) => {
    folds(p, 30, -48, 74, 48, 136, 1.35, 14);
    neck(p, 8, 7);
    p.over(() => p.line(dark(0.2), 0.8, [-7, 146], [-5.6, 142], [0, 134.4], [5.6, 142], [7, 146]));
    p.mark = Mark.tint;
    // A bow.
    for (const s of [-1, 1]) { p.shape(tint(1.2), [0, 134], [s * 7, 137.6], [s * 7.6, 131.4]); p.shape(tint(1.1), [0, 133.4], [s * 3.6, 120], [s * 1.2, 120.6]); seam(p, [0, 134], [s * 7, 137.6], [s * 7.6, 131.4], [0, 134]); }
    p.oval(0, 134, 1.4, 1.5, tint(0.9));
  }),
  vest: top((p) => {
    // A guard at a building site, with a vest that shines.
    folds(p, 16, -48, 76, 48, 128, 0.9, 13);
    bare(p, () => {
      p.shape("#f0e63a", [-52, 80], [-52, 141], [-30, 143], [-24, 118], [-24, 80]);
      p.shape("#f0e63a", [52, 80], [52, 141], [30, 143], [24, 118], [24, 80]);
      p.shape("#f0e63a", [-24, 80], [-22, 118], [-9, 143], [-2, 124], [-1, 80]);
      p.shape("#f0e63a", [24, 80], [22, 118], [9, 143], [2, 124], [1, 80]);
      for (const y of [88, 101]) { p.box(-52, y, 104, 5.4, "#d9dde0"); p.over(() => p.fade(-52, y, 104, 5.4, ["rgba(0,0,0,0.12)", "rgba(255,255,255,0.4)", "rgba(0,0,0,0.12)"])); }
      for (const x of [-14.5, 11, -41, 38]) p.box(x, 106, 4, 34, "#d9dde0");
    });
    neck(p, 3, 6);
  }),
  stand: top((p) => {
    // A dark jacket with a stiff collar and brass buttons.
    folds(p, 14, -48, 76, 48, 126, 0.9, 12);
    seam(p, [1.6, 72], [1.6, 143]);
    for (let y = 82; y < 138; y += 12) button(p, 0, y, "#d8ab3e", 0.95);
    p.mark = Mark.tint;
    p.box(-52, 141, 104, 7, tint(1.2));
    seam(p, [-52, 141.4], [52, 141.4]);
    bare(p, () => p.box(-12, 146.6, 24, 1.4, "#f2f2ee"));
    seam(p, [10, 122], [19, 122.6]);
  }),
  coat: top((p) => {
    folds(p, 18, -48, 50, 48, 126, 1.4, 20);
    lapels(p, 106, 10.5, shirtIn(p, "#eceef2", "#2b2f3a"));
    seam(p, [0, 106], [1.4, 42]);
    for (const y of [104, 91, 78]) button(p, -1.8, y, "#221e1c", 1.1);
    pockets(p, 84);
    seam(p, [50, 42], [50, 96]); seam(p, [-50, 42], [-50, 96]);
  }, 42),
  /** A soft coat with a wide collar and a belt of the same cloth. */
  wrap: top((p) => {
    folds(p, 20, -48, 50, 48, 126, 1.6, 22);
    lapels(p, 104, 13, () => {
      p.mark = Mark.bare;
      p.box(-14, 90, 28, 60, "#e9e2d2");
      p.over(() => { for (let x = -14; x < 14; x += 0.7) p.line("rgba(90,70,50,0.20)", 0.26, [x, 90], [x, 150]); p.fade(-14, 100, 28, 44, ["rgba(50,30,20,0.34)", "rgba(50,30,20,0.04)"]); });
    });
    seam(p, [0, 104], [2.4, 42]);
    p.mark = Mark.tint;
    p.fade(-52, 94, 104, 6, [tint(0.72), tint(1.08), tint(0.86)]);
    seam(p, [-52, 94], [52, 94]); seam(p, [-52, 100], [52, 100]);
    p.round(-1.4, 93, 5, 8, 1.4, tint(1.1));
    p.shape(tint(1.04), [0, 94], [4, 94], [6, 70], [1.6, 69]);
    seam(p, [0, 94], [1.6, 69], [6, 70], [4, 94]);
    pockets(p, 82);
  }, 42),
  trench: top((p) => {
    folds(p, 20, -48, 50, 48, 126, 1.4, 20);
    lapels(p, 112, 11, () => { p.mark = Mark.bare; p.box(-14, 90, 28, 60, "#2a2c33"); neck(p, 2, 6); });
    seam(p, [7, 112], [8, 42]);
    for (const y of [109, 97, 84]) for (const x of [-7, 7]) button(p, x, y, "#3a2c1e", 1.1);
    p.mark = Mark.tint;
    p.fade(-52, 95, 104, 5, [tint(0.78), tint(1.12), tint(0.9)]);
    seam(p, [-52, 95], [52, 95]); seam(p, [-52, 100], [52, 100]);
    bare(p, () => { p.c.lineWidth = 0.8; p.round(-3.6, 94.4, 7.2, 6.2, 1, "#54402a"); });
    p.mark = Mark.tint;
    p.box(-2.4, 95.8, 4.8, 3.4, tint(1));
    seam(p, [-50, 126], [-28, 124]); seam(p, [50, 126], [28, 124]);
  }, 42),
  duffle: top((p) => {
    folds(p, 16, -48, 50, 48, 126, 1.3, 18);
    seam(p, [3, 42], [3, 141]);
    for (const y of [122, 108, 94]) bare(p, () => { p.line("#5a3b20", 0.8, [-8, y], [7, y]); p.round(-3.6, y - 0.9, 7.2, 1.8, 0.9, "#d9b98a"); });
    pockets(p, 82);
    p.mark = Mark.tint;
    for (const s of [-1, 1]) { p.shape(tint(1.1), [s * 52, 147], [s * 30, 146], [s * 34, 128], [s * 44, 122], [s * 52, 121]); seam(p, [s * 30, 146], [s * 34, 128], [s * 44, 122], [s * 52, 121]); }
    neck(p, 3, 6);
  }, 42),
  /** From the neck to the feet, with the wide belt. */
  kimono: top((p) => {
    flowers(p, -50, 6, 100, 60, 90);
    flowers(p, -50, 112, 100, 28, 20);
    folds(p, 14, -48, 14, 48, 80, 1.5, 24);
    seam(p, [14, 6], [11, 92]);
    p.over(() => p.fade(14, 6, 5, 86, [dark(0.16), dark(0)], true));
    crossed(p, 132.5, 1.7);
    bare(p, () => {
      p.fade(-52, 95, 104, 24, ["#7c2230", "#b23a43", "#9c2c39", "#6d1c29"]);
      for (let x = -48; x < 52; x += 9) for (const y of [101, 113]) { p.oval(x + (y > 105 ? 4.5 : 0), y, 2.7, 2.7, "#e2b964"); p.oval(x + (y > 105 ? 4.5 : 0), y, 1.3, 1.3, "#9c2c39"); }
      p.box(-52, 105.6, 104, 1.7, "#f3e2b6");
      // The knot on the back.
      for (const s of [-1, 1]) { p.box(s > 0 ? 37 : -52, 93, 15, 28, "#a93140"); p.box(s > 0 ? 37 : -52, 105, 15, 2, "#f3e2b6"); }
    });
  }, 4),
  yukata: top((p) => {
    // Quieter, for men: stripes and a narrow belt.
    p.over(() => { for (let x = -50; x < 51; x += 3.2) p.line(light(0.12), 0.5, [x, 4], [x, 142]); });
    folds(p, 14, -48, 14, 48, 80, 1.5, 24);
    seam(p, [14, 6], [11, 92]);
    crossed(p, 129.5, 0.9);
    bare(p, () => { p.fade(-52, 89, 104, 8, ["#1b1d24", "#3b3f4b", "#1b1d24"]); for (let x = -50; x < 51; x += 4) p.shape("#a8a18d", [x, 92], [x + 1.4, 93.2], [x, 94.4], [x - 1.4, 93.2]); });
  }, 4),
} satisfies Record<string, Piece>;
export type Top = keyof typeof TOPS;

/** The neckline of a kimono, down to `deep`. Its left side lies over the right one, and `under` centimetres of the white one below show. */
function crossed(p: Pen, deep: number, under: number): void {
  p.cut([-7, 150], [-5.4, 143.5], [0, deep], [5.4, 143.5], [7, 150]);
  for (const s of [-1, 1]) {
    bare(p, () => p.line("#f4f1ea", under * 2, [s * 7, 150], [s * 5.4, 143.5], [-s * 1.2, deep - 2.6]));
    const [out, wide] = [under + 2.1, 4.2];
    const path = (k: number): Point[] => [[s * (7 + k), 150], [s * (5.4 + k), 143.5], [s * k * 0.75, deep - k * 0.9], [-s * 9, deep - 14 - k]];
    p.mark = Mark.tint;
    p.line(tint(s > 0 ? 1.18 : 1.05), wide, ...path(out));
    seam(p, ...path(out - wide / 2));
    seam(p, ...path(out + wide / 2));
  }
}

function flowers(p: Pen, x: number, y: number, w: number, h: number, n: number): void {
  bare(p, () => {
    for (let i = 0; i < n; i++) {
      const [u, v, r] = [p.between(x + 4, x + w - 4), y + h * p.r() ** 1.3, p.between(0.9, 2.1)];
      const color = p.pick(["#e6cfd2", "#d3a3aa", "#ece4da", "#b9686c", "#d9bd86"]);
      for (let k = 0; k < 5; k++) p.oval(u + Math.cos(k * 1.257) * r * 0.62, v + Math.sin(k * 1.257) * r * 0.62, r * 0.5, r * 0.5, color);
      p.oval(u, v, r * 0.28, r * 0.28, "#e0a53a");
      if (p.r() < 0.6) p.oval(u + r * 1.5, v - r * 0.9, r * 0.75, r * 0.34, "#74866a");
    }
  });
}

// ---- Skirts, sleeves, legs ---------------------------------------------------------------------------

const skirt = (draw: Draw): Piece => ({ x: -51, y: 39, w: 102, h: 62, fine: 1.4, paint: (p) => { cloth(p, -52, 38, 104, 64); draw(p); } });
export const SKIRTS = {
  pleats: skirt((p) => {
    for (let x = -51; x < 51; x += 5.1) { p.mark = Mark.tint; p.fade(x, 38, 5.1, 58, [tint(0.6), tint(1.05), tint(1.24)], true); seam(p, [x, 38], [x + 0.6, 94]); }
  }),
  plain: skirt((p) => { folds(p, 26, -48, 42, 48, 84, 1.7, 22, 1.3); seam(p, [-52, 96], [52, 96]); }),
  flowers: skirt((p) => { flowers(p, -50, 41, 100, 56, 150); folds(p, 22, -48, 42, 48, 84, 1.7, 22, 1.2); }),
} satisfies Record<string, Piece>;
export type Skirt = keyof typeof SKIRTS;

const sleeve = (draw: Draw): Piece => ({ x: -19, y: 76, w: 38, h: 64, fine: 1.4, paint: (p) => { cloth(p, -20, 74, 40, 68); draw(p); } });
export const SLEEVES = {
  plain: sleeve((p) => { folds(p, 20, -17, 80, 17, 128, 0.55, 12, 1.2); seam(p, [-20, 82], [20, 82]); }),
  down: sleeve((p) => { for (let y = 74; y < 140; y += 8) { p.mark = Mark.tint; p.fade(-20, y, 40, 8, [tint(0.52), tint(1.05), tint(1.38), tint(0.82), tint(0.5)]); } }),
  knit: sleeve((p) => { p.over(() => { for (let x = -19; x < 20; x += 2) p.line(dark(0.10), 0.5, [x, 74], [x, 140]); p.fade(-20, 76, 40, 6, ["rgba(0,0,0,0.2)", "rgba(0,0,0,0.08)"]); }); folds(p, 14, -17, 82, 17, 126, 0.55, 11); }),
  stripes: sleeve((p) => { bare(p, () => { for (let y = 74; y < 140; y += 5) p.box(-20, y, 40, 2.3, "#f0ece2"); }); folds(p, 14, -17, 82, 17, 126, 0.55, 11); }),
} satisfies Record<string, Piece>;
export type Sleeve = keyof typeof SLEEVES;

const leg = (draw: Draw): Piece => ({ x: -27, y: 2, w: 54, h: 90, fine: 1.3, paint: (p) => { cloth(p, -28, 0, 56, 94); draw(p); } });
export const LEGS = {
  suit: leg((p) => {
    folds(p, 12, -24, 40, 24, 56, 0.5, 13); folds(p, 8, -24, 6, 24, 16, 0.4, 12);
    p.over(() => { for (const x of [0, 26, -26]) { p.line(light(0.2), 0.7, [x, 2], [x, 84]); p.line(dark(0.2), 0.7, [x + 0.8, 2], [x + 0.8, 84]); } });
  }),
  jeans: leg((p) => {
    p.over(() => {
      p.fade(-12, 46, 24, 36, ["rgba(255,255,255,0)", "rgba(230,240,255,0.22)", "rgba(255,255,255,0)"]);
      for (let i = 0; i < 260; i++) { const [x, y] = [p.between(-27, 27), p.between(2, 92)]; p.line(light(0.07), 0.3, [x, y], [x, y + p.between(1, 5)]); }
      for (const x of [-13, 13]) { p.line("rgba(196,140,70,0.55)", 0.28, [x + 0.7, 4], [x + 0.7, 92]); p.line(dark(0.3), 0.5, [x, 4], [x, 92]); }
      p.fade(-28, 2, 56, 3, [dark(0.25), dark(0.05)]);
    });
    folds(p, 16, -24, 40, 24, 58, 0.5, 13, 1.3); folds(p, 16, -24, 5, 24, 17, 0.4, 12, 1.4);
  }),
  chinos: leg((p) => { folds(p, 18, -24, 38, 24, 60, 0.5, 13); folds(p, 14, -24, 5, 24, 17, 0.4, 12); seam(p, [13, 2], [13, 92]); seam(p, [-13, 2], [-13, 92]); }),
  sport: leg((p) => { folds(p, 18, -24, 30, 24, 60, 0.6, 13); bare(p, () => { for (const x of [11, 13.6]) p.box(x, 2, 1.4, 90, "#eceeef"); }); }),
  /** Bare skin or tights. */
  bare: leg((p) => p.over(() => { p.oval(0, 49, 5, 3.4, light(0.12)); p.oval(0, 45, 4.4, 1.4, dark(0.08)); p.fade(17, 2, 10, 90, [dark(0), dark(0.12)], true); p.fade(-27, 2, 10, 90, [dark(0.12), dark(0)], true); })),
  /** Bare skin with socks. */
  socks: leg((p) => {
    p.over(() => { p.oval(0, 49, 5, 3.4, light(0.12)); p.oval(0, 45, 4.4, 1.4, dark(0.08)); });
    bare(p, () => p.box(-28, 0, 56, 24, "#24262e"));
    p.over(() => { for (let x = -27; x < 28; x += 1.6) p.line(light(0.08), 0.4, [x, 0], [x, 24]); });
  }),
} satisfies Record<string, Piece>;
export type Leg = keyof typeof LEGS;

/** Seen from the side, x from the heel to the toes and y up over the arch. */
const shoe = (draw: Draw): Piece => ({ x: -10, y: -1, w: 32, h: 15, fine: 1.2, paint: (p) => { cloth(p, -11, -2, 34, 18); draw(p); } });
export const SHOES = {
  sneaker: shoe((p) => {
    bare(p, () => { p.box(-11, -2, 34, 5, "#f2f1ec"); p.over(() => p.line(dark(0.35), 0.35, [-11, 3], [23, 3])); p.over(() => p.line(dark(0.2), 0.3, [-11, 1.2], [23, 1.2])); for (let i = 0; i < 5; i++) p.line("#f4f3ee", 0.7, [6 + i * 1.7, 11.4 - i * 0.7], [8.6 + i * 1.7, 9.2 - i * 0.7]); });
    seam(p, [-6, 3], [-3, 8.6], [4, 9.4]); seam(p, [14, 3], [15, 7.4]);
  }),
  leather: shoe((p) => {
    bare(p, () => p.box(-11, -2, 34, 3.6, "#1a1513"));
    p.over(() => { p.box(-11, 1.6, 34, 0.5, light(0.12)); p.oval(16, 6.6, 3.4, 1.3, light(0.34)); p.oval(-5, 7, 1.6, 2, light(0.16)); });
    seam(p, [12.4, 1.6], [13.6, 8]); seam(p, [2, 10], [7, 5.4], [11, 9.2]);
  }),
  /** White socks in sandals. */
  sandal: shoe((p) => { bare(p, () => { p.box(-11, -2, 34, 18, "#f3f1ec"); p.box(-11, -2, 34, 4, "#b28a4e"); p.line("#8e1f2c", 1.3, [2, 3], [11, 8.4], [15, 7]); }); }),
  boot: shoe((p) => { bare(p, () => p.box(-11, -2, 34, 3.8, "#1c1715")); folds(p, 5, -2, 6, 8, 12, 0.5, 6); }),
} satisfies Record<string, Piece>;
export type Shoe = keyof typeof SHOES;

// ---- Heads -------------------------------------------------------------------------------------------

/** A face: its shape, and the picture of its skin. */
export interface Face {
  features: Features;
  piece: Piece;
}
const usual: Features = { eye: 0.46, slant: 0.08, fold: 0.6, nose: 1, wide: 1, lips: 1, smile: 0.15, cheeks: 0, bones: 1, jaw: 1, age: 0, brow: 1, beard: 0.25, rouge: 0, lashes: 0 };
const hers: Features = { ...usual, eye: 0.54, slant: 0.09, fold: 0.9, nose: 0.84, wide: 0.86, lips: 1.1, cheeks: 0.25, bones: 0.45, jaw: 0.93, brow: 0.62, beard: 0, rouge: 0.55, lashes: 0.9 };
const small: Features = { ...usual, child: true, eye: 0.56, nose: 0.6, wide: 0.85, cheeks: 1.2, bones: 0.15, jaw: 0.95, fold: 0.5, brow: 0.45, beard: 0, smile: 0.4 };
const aged: Features = { ...usual, eye: 0.36, slant: -0.05, fold: 0.7, nose: 1.05, wide: 1.12, lips: 0.75, cheeks: -0.5, age: 1, brow: 0.8, beard: 0.3, smile: 0.3 };
let seed = 40;
const faces = (own: Features, ...all: Partial<Features>[]): Face[] =>
  all.map((other) => {
    const features = { ...own, ...other };
    return { features, piece: facePiece(features, (seed += 7)) };
  });
const [WHITE, BLACK, PINK] = [[0.74, 0.76, 0.78], [0.026, 0.027, 0.032], [0.72, 0.58, 0.56]] as const;
/** Faces of men, women, older people and children. Those with a mask come last. */
export const FACES = {
  man: faces(usual, {}, { eye: 0.42, slant: 0.11, fold: 0.1, nose: 1.06, wide: 0.95, bones: 1.3, brow: 1.2, beard: 0.45, jaw: 1.02, cheeks: -0.4 }, { eye: 0.5, slant: 0.04, fold: 1, nose: 0.95, wide: 1.06, lips: 1.15, smile: 0.6, cheeks: 0.4, beard: 0.15, brow: 0.9 }, { eye: 0.4, slant: 0.14, fold: 0, wide: 1.1, nose: 0.9, cheeks: 0.7, jaw: 1.05, brow: 1.1, beard: 0.5, lips: 0.9 }, { age: 0.45, fold: 0.8, beard: 0.4, cheeks: 0.2, nose: 1.05, bones: 1.15 }, { mask: WHITE, brow: 1.1 }, { mask: BLACK, eye: 0.43, slant: 0.12, fold: 0.2 }),
  woman: faces(hers, {}, { eye: 0.5, fold: 0.2, slant: 0.13, rouge: 0.8, smile: 0.4, jaw: 0.9 }, { eye: 0.58, fold: 1.1, slant: 0.05, lips: 1.2, rouge: 0.35, smile: 0.6, cheeks: 0.5, brow: 0.7 }, { age: 0.4, rouge: 0.6, eye: 0.48, jaw: 0.95 }, { eye: 0.52, rouge: 0.15, lashes: 0.5, cheeks: 0.6, wide: 0.95, jaw: 0.96 }, { mask: WHITE }, { mask: PINK, eye: 0.5, fold: 0.3, slant: 0.12 }),
  oldMan: faces(aged, {}, { eye: 0.4, cheeks: 0.2, nose: 0.98, beard: 0.15, smile: 0.7 }, { mask: WHITE }),
  oldWoman: faces(aged, { jaw: 0.94, nose: 0.88, wide: 1, rouge: 0.3, brow: 0.45, beard: 0, bones: 0.5 }, { jaw: 0.95, nose: 0.85, wide: 1, rouge: 0.15, brow: 0.4, beard: 0, bones: 0.5, cheeks: 0.3, smile: 0.8 }),
  child: faces(small, {}, { eye: 0.5, slant: 0.12, fold: 0.1, smile: 0.7 }, { eye: 0.6, fold: 0.9, cheeks: 0.9 }),
} satisfies Record<string, Face[]>;
export type FaceKind = keyof typeof FACES;

/** Strands from the crown down. The way around is that of the head. */
export const HAIR: Piece = {
  x: -28.5, y: 0, w: 57, h: 40, fine: 1.6,
  paint: (p) => {
    p.mark = Mark.tint;
    p.box(-30, -1, 60, 42, tint(0.9));
    p.over(() => {
      for (let i = 0; i < 1100; i++) {
        const [x, y, l] = [p.between(-29, 29), p.between(-2, 40), p.between(5, 18)];
        p.line(p.r() < 0.55 ? dark(p.between(0.1, 0.34)) : light(p.between(0.05, 0.2)), p.between(0.12, 0.34), [x, y], [x + p.between(-0.5, 0.5), y + l * 0.5], [x + p.between(-1, 1), y + l]);
      }
      // A ring of light around the head.
      p.fade(-30, 24, 60, 7, ["rgba(255,255,255,0)", "rgba(255,250,240,0.20)", "rgba(255,255,255,0)"]);
    });
    // It ends in locks: small gaps between fine strands, and larger ones between locks.
    for (let x = -29; x < 29; x += p.between(0.5, 1.5)) {
      const [wide, high, bent] = [p.between(0.12, 0.5), p.between(0.8, 3.2) * (p.r() < 0.3 ? 1.5 : 1), p.between(-0.7, 0.7)];
      p.cut([x - wide, -1], [x + wide, -1], [x + bent + 0.04, high], [x + bent - 0.04, high]);
    }
    p.cut([-30, -1], [30, -1], [30, 0.35], [-30, 0.35]);
  },
};

/** Four single locks beside each other, from the tip at y = 0 up to where they grow. */
export const LOCK = { wide: 4.6, long: 26 } as const;
export const LOCKS: Piece = {
  x: 0, y: 0, w: 4 * LOCK.wide, h: LOCK.long, fine: 2.8,
  paint: (p) => {
    p.mark = Mark.tint;
    p.c.lineCap = "round";
    for (let k = 0; k < 4; k++) {
      const mid = (k + 0.5) * LOCK.wide;
      for (let i = 0; i < 130; i++) {
        // Strands run together at the tip, and each ends where it likes.
        const x = p.between(-1, 1);
        const end = 0.4 + 7 * p.r() ** 2 + 5 * Math.abs(x) ** 3;
        const [bent, k0] = [p.between(-0.25, 0.25), p.between(0.62, 1.25) * (i < 60 ? 0.8 : 1)];
        const at = (y: number): Point => [mid + x * (0.55 + 1.5 * Math.min(1, y / 12)) + bent * Math.sin(y * 0.3 + k), y];
        for (const [from, to, dim] of [[end, 11, 1.08], [11, 19, 0.95], [19, LOCK.long + 1, 0.72]] as const) if (to > from) p.line(tint(k0 * dim), p.between(0.1, 0.3) * (from === end ? 0.75 : 1.2), at(from), at((from + to) / 2), at(to + 0.1));
      }
    }
    p.c.lineCap = "butt";
  },
};

// ---- Things that people carry ----------------------------------------------------------------------

export const BAGS = {
  brief: { x: 0, y: 0, w: 38, h: 28, fine: 0.9, paint: (p: Pen) => { cloth(p, -1, -1, 40, 30); p.over(() => { p.fade(0, 0, 38, 28, [dark(0.3), dark(0), light(0.12)]); }); seam(p, [0, 17], [38, 17]); seam(p, [2, 2], [36, 2], [36, 15], [2, 15], [2, 2]); bare(p, () => { p.box(17, 15.4, 4, 3, "#c9ccd0"); }); } },
  tote: { x: 0, y: 0, w: 34, h: 36, fine: 0.9, paint: (p: Pen) => { cloth(p, -1, -1, 36, 38); folds(p, 10, 3, 4, 31, 30, 1.2, 10); bare(p, () => { p.oval(17, 19, 7, 7, "#3c6e5a"); p.write("市場", 17, 19, 6.4, "#f3efe4", { weight: 900 }); }); } },
  pack: { x: 0, y: 0, w: 30, h: 44, fine: 0.9, paint: (p: Pen) => { cloth(p, -1, -1, 32, 46); p.over(() => p.fade(0, 0, 30, 44, [dark(0.36), dark(0.04), light(0.1)])); seam(p, [3, 3], [3, 20], [27, 20], [27, 3], [3, 3]); seam(p, [2, 26], [2, 38], [15, 42.6], [28, 38], [28, 26]); bare(p, () => { p.line("#b8bcc0", 0.5, [5, 18.6], [25, 18.6]); p.box(23.6, 16, 0.9, 3, "#d8dbde"); }); } },
  /** The stiff leather bag of school children. */
  school: { x: 0, y: 0, w: 26, h: 32, fine: 0.9, paint: (p: Pen) => { cloth(p, -1, -1, 28, 34); p.over(() => { p.fade(0, 4, 26, 28, [dark(0.18), light(0.12), light(0.26)]); }); seam(p, [1.4, 6], [1.4, 31], [24.6, 31], [24.6, 6], [1.4, 6]); bare(p, () => { p.line("#d9dcde", 0.5, [13, 2], [13, 6]); p.oval(13, 5, 1.4, 1.4, "#d9dcde"); }); } },
} satisfies Record<string, Piece>;
export type Bag = keyof typeof BAGS;

/** One of eight pieces of an umbrella: the tip at the top, the edge at y = 0. */
export const UMBRELLA: Piece = { x: -24, y: 0, w: 48, h: 60, fine: 0.7, paint: (p) => { cloth(p, -25, -1, 50, 62); p.over(() => { p.fade(-24, 0, 48, 60, [light(0.08), dark(0.1)]); for (const s of [-1, 1]) p.line(dark(0.5), 0.6, [0, 60], [s * 23.6, 0]); }); } };

/** A hand that hangs down: the front is the side of the thumb. Lines part the fingers. */
export const HAND: Piece = {
  x: -11, y: 63, w: 22, h: 26,
  paint: (p) => {
    cloth(p, -12, 62, 24, 28);
    p.over(() => {
      for (const s of [-1, 1]) for (const x of [2.7, 5, 7.3]) for (const [wide, a] of [[0.9, 0.12], [0.4, 0.3]]) p.line(`rgba(96,40,20,${a})`, wide, [s * x, 62], [s * x, 73.4]);
      p.fade(-12, 73, 24, 3, ["rgba(96,40,20,0)", "rgba(96,40,20,0.12)", "rgba(96,40,20,0)"]);
    });
  },
};

/** For plain parts: bags from the side, straps, hats. */
export const PLAIN: Piece = { x: 0, y: 0, w: 8, h: 8, paint: (p) => cloth(p, -2, -2, 12, 12) };

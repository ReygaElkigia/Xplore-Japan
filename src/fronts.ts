import { lit, Pen, plant, type Point, randomFrom, release, tone } from "./pen";
import { MINCHO } from "./signs";

/**
 * Pieces of house fronts, painted once and laid side by side over the walls of the city by the
 * shader in facade.ts: windows, balconies, entrances, and the lattices and blinds of old towns.
 *
 * A piece can have openings, through which one sees the piece that lies deeper, and then the room.
 * What is `tinted` takes the colour and the cladding of its building; its grey says how bright.
 */
type Piece = (p: Pen) => void;

/** Grey that makes a tinted part this many times as bright as the wall. */
const wall = (k: number) => {
  const v = Math.round(255 * (k / 2) ** (1 / 2.2));
  return `rgb(${v} ${v} ${v})`;
};
const dark = (a: number) => `rgba(22,18,14,${a})`;
const light = (a: number) => `rgba(255,252,244,${a})`;

const tinted = (p: Pen, draw: () => void) => {
  p.tinted = true;
  draw();
  p.tinted = false;
};
/** Shadow under an edge at height y, `deep` centimetres long. */
const under = (p: Pen, x: number, y: number, w: number, deep: number, much = 0.34) => p.over(() => p.fade(x, y - deep, w, deep, [dark(0), dark(much)]));
/** What the rain washed down. */
const streaks = (p: Pen, x: number, y: number, w: number, long: number, count: number, much = 0.2) =>
  p.over(() => {
    for (let i = 0; i < count; i++) {
      const l = long * p.between(0.3, 1);
      p.fade(x + p.r() * w, y - l, p.between(1.5, 7), l, [dark(0), dark(much * p.between(0.4, 1))]);
    }
  });

// ---- Parts ----------------------------------------------------------------

const ALUMINIUM = ["#8d9193", "#c9cdcf", "#a6aaac"];
const BRONZE = ["#1d1a18", "#4a4440", "#2b2724"];

/** An opening with a raised frame. */
function surround(p: Pen, x: number, y: number, w: number, h: number, t: number): void {
  tinted(p, () => p.box(x - t, y - t, w + 2 * t, h + 2 * t, wall(1.17)));
  p.over(() => {
    p.box(x - t, y + h + t - 1.1, w + 2 * t, 1.1, light(0.4));
    p.box(x - t, y - t, 1, h + 2 * t, light(0.28));
    p.box(x + w + t - 1, y - t, 1, h + 2 * t, dark(0.3));
    p.fade(x + w + t, y - t - 5, 5, h + 2 * t, [dark(0.26), dark(0)], true);
  });
  under(p, x - t + 3, y - t, w + 2 * t, 9);
  p.hole(x, y, w, h);
}
function sill(p: Pen, x: number, y: number, w: number): void {
  streaks(p, x - 2, y - 2, 12, 74, 5, 0.3);
  streaks(p, x + w - 12, y - 2, 12, 74, 5, 0.3);
  streaks(p, x, y - 2, w, 40, 9, 0.16);
  under(p, x + 2, y, w, 8, 0.42);
  p.fade(x, y, w, 5, ["#8f8d86", "#c9c7bf", "#dcdad3"]);
}
/** Window frames with `count` panes. The glass is open. */
function sashes(p: Pen, x: number, y: number, w: number, h: number, count: number, metal: readonly string[], t = 4.2, lock = true): void {
  p.box(x, y, w, h, "#141516");
  p.fade(x + 0.8, y + 0.8, w - 1.6, h - 1.6, metal);
  const wide = (w - 5) / count;
  for (let i = 0; i < count; i++) {
    const px = x + 2.5 + i * wide;
    // Every second pane runs in front of the others.
    const front = i % 2 === 0;
    p.box(px, y + 2.5, wide, h - 5, "#121314");
    p.fade(px + 0.4, y + 2.9, wide - 0.8, h - 5.8, front ? metal : [...metal].map((c) => c), true);
    if (!front) p.over(() => p.box(px + 0.4, y + 2.9, wide - 0.8, h - 5.8, dark(0.22)));
    p.box(px + t - 0.7, y + 2.5 + t - 0.7, wide - 2 * t + 1.4, h - 5 - 2 * t + 1.4, "#0f1011");
    p.hole(px + t, y + 2.5 + t, wide - 2 * t, h - 5 - 2 * t);
    p.over(() => p.fade(px + t, y + h - 2.5 - t - 9, wide - 2 * t, 9, [dark(0), dark(0.5)]));
  }
  if (lock && count > 1) p.round(x + w / 2 - 1.4, y + h * 0.46, 2.8, 7, 1.2, "#d7dadb");
}
/** The outdoor part of an air conditioner, 80 centimetres wide. */
function cooler(p: Pen, x: number, y: number, s = 1): void {
  const at = (dx: number, dy: number): Point => [x + dx * s, y + dy * s];
  p.over(() => p.box(x + 3, y - 3 * s, 80 * s, 56 * s, dark(0.35)));
  p.round(x, y, 80 * s, 56 * s, 2 * s, "#8f8d85");
  p.fade(x + 0.7, y + 0.7, 80 * s - 1.4, 56 * s - 1.4, ["#bcb9ae", "#dedcd3", "#e9e7df"]);
  const [cx, cy] = at(30, 28);
  p.oval(cx, cy, 24 * s, 24 * s, "#2b2d2e");
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * 6.283;
    p.shape("#4b4e50", [cx, cy], [cx + Math.cos(a) * 21 * s, cy + Math.sin(a) * 21 * s], [cx + Math.cos(a + 0.75) * 21 * s, cy + Math.sin(a + 0.75) * 21 * s]);
  }
  for (let k = 3; k < 25; k += 2.6) p.ring("#c6c4ba", 0.55 * s, cx, cy, k * s);
  p.line("#c6c4ba", 0.9 * s, at(6, 28), at(54, 28));
  p.line("#c6c4ba", 0.9 * s, at(30, 4), at(30, 52));
  p.oval(cx, cy, 4 * s, 4 * s, "#d8d6cd");
  p.box(...at(59, 5), 0.6 * s, 46 * s, "#a5a399");
  p.box(...at(63, 38), 13 * s, 7 * s, "#cfcdc3");
  for (let k = 0; k < 6; k++) p.box(...at(63, 8 + k * 3.4), 13 * s, 1.3 * s, "#a5a399");
}
const pipe = (p: Pen, x: number, y0: number, y1: number, wide: number, colors: readonly string[]) => {
  p.over(() => p.box(x + wide * 0.6, y0, wide * 0.8, y1 - y0, dark(0.22)));
  p.fade(x - wide / 2, y0, wide, y1 - y0, colors, true);
  for (let y = y0 + 22; y < y1; y += 110) {
    p.box(x - wide * 0.72, y, wide * 1.44, 2.6, "#7d7b74");
    p.over(() => p.box(x - wide * 0.72, y - 1, wide * 1.44, 1, dark(0.4)));
  }
};
/** A round cap over the end of an air duct, and what drips from it. */
const vent = (p: Pen, x: number, y: number, r = 8) => {
  streaks(p, x - r * 0.7, y - r * 0.6, r * 1.2, 80, 4, 0.34);
  p.over(() => p.oval(x + 2, y - 3, r, r, dark(0.34)));
  p.oval(x, y, r, r, "#75787a");
  p.oval(x, y + 0.8, r * 0.93, r * 0.9, "#c9ccce");
  p.shape("#33363a", [x - r * 0.78, y - r * 0.2], [x + r * 0.78, y - r * 0.2], [x + r * 0.5, y - r * 0.76], [x - r * 0.5, y - r * 0.76]);
  for (let k = 1; k < 4; k++) p.line("#8f9395", 0.6, [x - r * 0.7, y - r * (0.2 + k * 0.13)], [x + r * 0.7, y - r * (0.2 + k * 0.13)]);
};
/** Cloth on hangers and pegs below a pole at height y. */
function washing(p: Pen, x: number, y: number, w: number): void {
  p.line("#dfe2e3", 2, [x - 12, y], [x + w + 12, y]);
  let at = x;
  while (at < x + w - 20) {
    const [what, hue, soft] = [p.r(), p.pick([210, 0, 40, 350, 190, 130, 45]), p.between(5, 58)];
    const cloth = lit(hue, soft, p.between(36, 88));
    if (what < 0.42) {
      const s = p.between(0.86, 1.08);
      const q = (dx: number, dy: number): Point => [at + 20 + dx * s, y - 7 + dy * s];
      p.line("#9fa3a5", 0.8, [at + 20, y + 1], [at + 20, y - 6]);
      p.body(cloth, q(-7, 0), q(7, 0), q(23, -13), q(18, -25), q(13, -20), q(13, -64), q(-13, -64), q(-13, -20), q(-18, -25), q(-23, -13));
      p.over(() => p.line(dark(0.25), 0.9, q(-4, -18), q(-6, -62)));
      p.over(() => p.line(dark(0.2), 0.9, q(6, -14), q(5, -62)));
      at += 46 * s;
    } else if (what < 0.75) {
      const [l, wide] = [p.between(48, 74), p.between(26, 40)];
      p.body(cloth, [at, y], [at + wide, y], [at + wide, y - l], [at, y - l]);
      p.box(at, y - l + 6, wide, 3, "rgba(255,255,255,0.7)");
      for (const dx of [2, wide - 4]) p.box(at + dx, y - 2, 2, 5, p.pick(["#e2574c", "#3f86d6", "#f0c33c"]));
      at += wide + 4;
    } else {
      p.body(cloth, [at, y], [at + 24, y], [at + 25, y - 72], [at + 14, y - 72], [at + 12, y - 26], [at + 10, y - 72], [at - 1, y - 72]);
      at += 30;
    }
  }
}

// ---- Offices --------------------------------------------------------------

const [W, H] = [360, 330];
const plain = (p: Pen) => {
  tinted(p, () => p.box(0, 0, W, H, wall(1)));
  p.over(() => {
    p.box(0, 0, W, 1.4, dark(0.34));
    p.box(0, 1.4, W, 1, light(0.18));
  });
};

const officeWide: Piece = (p) => {
  plain(p);
  surround(p, 42, 96, 276, 182, 9);
  sill(p, 29, 83, 302);
};
const officeTwo: Piece = (p) => {
  plain(p);
  for (const x of [30, 198]) {
    surround(p, x, 92, 132, 190, 6);
    sill(p, x - 9, 82, 150);
  }
  vent(p, 180, 306, 6);
};
const officeFins: Piece = (p) => {
  plain(p);
  tinted(p, () => {
    p.box(0, 100, W, 5, wall(1.3));
    p.box(0, 300, W, 30, wall(1.12));
  });
  under(p, 0, 300, W, 0);
  // Slits for fresh air below the glass.
  p.box(16, 62, 328, 26, "#3a3c3e");
  for (let k = 0; k < 7; k++) p.fade(17, 63 + k * 3.6, 326, 2.5, ["#6f7375", "#b3b7b9"]);
  p.hole(0, 105, W, 195);
  for (const x of [0, 176, 348]) {
    p.over(() => p.fade(x + 12, 0, 16, H, [dark(0.4), dark(0)], true));
    p.fade(x, 0, x === 176 ? 8 : 12, H, ["#e4e6e6", "#b5b9bb", "#74787a"], true);
  }
};
const officeTall: Piece = (p) => {
  plain(p);
  for (const x of [22, 137, 252]) {
    p.over(() => {
      p.box(x - 1.4, 40, 1.4, 250, dark(0.4));
      p.box(x - 1, 288, 88, 2, dark(0.5));
    });
    p.hole(x, 42, 86, 248);
    p.fade(x, 38, 86, 4, ["#9b9992", "#cfcdc5"]);
    streaks(p, x, 38, 86, 34, 7, 0.24);
  }
};

const behindWide: Piece = (p) => {
  // The sides of the opening, and the window at its end.
  tinted(p, () => p.fade(0, 0, W, H, [wall(0.86), wall(0.62), wall(0.34)]));
  sashes(p, 44, 98, 272, 178, 2, ALUMINIUM, 5);
};
const behindTwo: Piece = (p) => {
  tinted(p, () => p.fade(0, 0, W, H, [wall(0.86), wall(0.62), wall(0.34)]));
  for (const x of [32, 200]) {
    sashes(p, x, 134, 128, 146, 1, BRONZE, 4.6, false);
    // The lower part tilts.
    sashes(p, x, 94, 128, 42, 1, BRONZE, 4.6, false);
    p.round(x + 58, 97, 12, 2.6, 1, "#c9ccce");
  }
};
const behindBand: Piece = (p) => {
  p.fade(0, 0, W, H, ["#4a4c4e", "#1b1c1d"]);
  sashes(p, -2, 42, 364, 256, 4, ALUMINIUM, 4);
  p.fade(0, 100, W, 4.4, ALUMINIUM);
  p.over(() => p.box(0, 98.6, W, 1.4, dark(0.5)));
};

const bandPlain: Piece = (p) => {
  plain(p);
  tinted(p, () => p.fade(0, 282, W, 48, [wall(0.98), wall(1.08)]));
  p.hole(0, 94, W, 188);
  sill(p, 0, 89, W);
};
const bandPanels: Piece = (p) => {
  plain(p);
  tinted(p, () => {
    for (let i = 0; i < 4; i++) {
      p.fade(i * 90 + 0.6, 0, 88.8, 92, [wall(0.92), wall(1.12)]);
      p.fade(i * 90 + 0.6, 286, 88.8, 44, [wall(0.96), wall(1.14)]);
    }
  });
  p.over(() => {
    for (let i = 0; i < 5; i++) {
      p.box(i * 90 - 0.6, 0, 1.2, 92, dark(0.6));
      p.box(i * 90 - 0.6, 286, 1.2, 44, dark(0.6));
      for (const y of [7, 83, 293, 322]) for (const dx of [5, 84]) p.oval(i * 90 + dx, y, 0.9, 0.9, dark(0.45));
    }
  });
  p.hole(0, 94, W, 192);
  p.fade(0, 91, W, 4, ["#6f7375", "#c9cdcf"]);
  streaks(p, 0, 90, W, 60, 16, 0.2);
};

const glassWall: Piece = (p) => {
  // Dark glass hides the floors, and the rest is open between the bars.
  p.fade(0, 0, W, 96, ["#1b2529", "#2f3d42", "#242f33"]);
  p.over(() => p.shape("rgba(200,220,230,0.10)", [60, 0], [150, 0], [230, 96], [140, 96]));
  p.hole(0, 96, W, H - 96);
  const bar = (x: number, y: number, w: number, h: number, across: boolean) => {
    p.fade(x, y, w, h, across ? ["#5a5f62", "#c3c8ca", "#8d9295"] : ["#d5d9da", "#9a9fa1", "#55595c"], !across);
  };
  for (const x of [-3, 87, 177, 267, 357]) bar(x, 0, 6, H, false);
  for (const y of [-3, 94, 327]) bar(0, y, W, 5, true);
};

// ---- Flats ----------------------------------------------------------------

/** What all balconies have: the slab, the wall to the neighbours, a pipe for the rain. */
const balcony = (p: Pen) => {
  plain(p);
  tinted(p, () => {
    p.fade(0, 302, W, 28, [wall(1.02), wall(1.22)]);
    p.fade(0, 0, W, 20, [wall(1.02), wall(1.22)]);
  });
  p.hole(0, 20, W, 282);
  tinted(p, () => {
    p.fade(0, 20, 7, 282, [wall(1.2), wall(0.98)], true);
    p.fade(353, 20, 7, 282, [wall(1.2), wall(0.98)], true);
  });
  p.over(() => {
    p.fade(7, 20, 14, 282, [dark(0.5), dark(0)], true);
    p.fade(7, 262, 346, 40, [dark(0), dark(0.45)]);
  });
};
const rail = (p: Pen, y: number) => {
  under(p, 0, y, W, 4, 0.5);
  p.fade(0, y, W, 5.4, ["#6e7274", "#d3d7d8", "#a9adaf"]);
};
const bars = (p: Pen) => {
  for (let x = 4; x < W; x += 11) p.fade(x, 28, 2.1, 86, ["#dadedf", "#9b9fa1", "#63676a"], true);
  for (let x = 0; x <= W; x += 90) p.fade(x - 2.4, 20, 4.8, 96, ["#dfe3e4", "#a3a7a9", "#5f6366"], true);
  p.fade(0, 26, W, 3.6, ["#6e7274", "#c5c9ca"]);
  rail(p, 112);
};
const drain = (p: Pen, x: number) => pipe(p, x, 0, H, 7.5, ["#e6e4dc", "#c6c3b8", "#8b887d"]);

const flatBars: Piece = (p) => {
  balcony(p);
  bars(p);
  drain(p, 344);
  streaks(p, 0, 20, W, 20, 16, 0.3);
};
const flatSolid: Piece = (p) => {
  balcony(p);
  tinted(p, () => p.fade(0, 0, W, 112, [wall(0.94), wall(1.08)]));
  p.over(() => {
    p.box(0, 20, W, 1.2, dark(0.35));
    for (const x of [120, 240]) p.box(x, 21, 0.9, 91, dark(0.3));
    // Holes for the water, with black trails.
    for (const x of [58, 298]) p.oval(x, 30, 3.4, 3.4, dark(0.9));
  });
  for (const x of [55, 295]) streaks(p, x, 28, 4, 28, 3, 0.6);
  streaks(p, 0, 111, W, 74, 22, 0.24);
  rail(p, 112);
  drain(p, 344);
};
const flatGlass: Piece = (p) => {
  balcony(p);
  for (let i = 0; i < 4; i++) {
    const x = i * 90;
    p.fade(x + 3, 30, 84, 78, ["#8ea09f", "#a9b9b7", "#c2cfcc"]);
    p.over(() => {
      p.shape(light(0.2), [x + 14, 30], [x + 32, 30], [x + 62, 108], [x + 44, 108]);
      // Shapes of the things behind it.
      p.fade(x + p.between(6, 40), 30, p.between(18, 40), p.between(24, 58), [dark(0.22), dark(0.08)]);
      for (const y of [30, 107]) p.box(x + 3, y, 84, 1, dark(0.35));
    });
    p.fade(x - 2.4, 20, 4.8, 96, ["#dfe3e4", "#a3a7a9", "#5f6366"], true);
  }
  rail(p, 112);
  drain(p, 16);
};
const flatBedding: Piece = (p) => {
  balcony(p);
  bars(p);
  // Bedding in the sun, pots on the rail.
  p.over(() => p.box(76, 34, 104, 84, dark(0.4)));
  for (const [x, w, hue] of [[74, 100, 340], [214, 58, 205]] as const) {
    p.fade(x, 40, w, 80, [tone(hue, 24, 74), tone(hue, 30, 88), tone(hue, 20, 95)]);
    for (let k = 1; k < 4; k++) p.over(() => p.fade(x + (w * k) / 4 - 3, 40, 6, 80, [dark(0), dark(0.2), dark(0)], true));
    p.over(() => {
      for (let i = 0; i < 24; i++) p.oval(x + p.r() * w, 44 + p.r() * 70, 2.4, 2.4, tone(hue + 30, 60, 62));
    });
    for (const dx of [9, w - 14]) p.box(x + dx, 112, 5, 10, "#3f86d6");
  }
  drain(p, 344);
  streaks(p, 0, 20, W, 20, 16, 0.3);
};

/** The wall at the back of a balcony, with sliding doors to the room. */
const recess = (p: Pen) => {
  tinted(p, () => p.fade(0, 0, W, H, [wall(0.62), wall(0.52), wall(0.34)]));
  // The ceiling, with a lamp.
  p.fade(0, 286, W, 44, ["#6f6d66", "#908e86"]);
  p.over(() => p.fade(0, 262, W, 24, [dark(0), dark(0.5)]));
  p.oval(180, 300, 13, 5, "#e8e5da");
  sashes(p, 58, 10, 244, 206, 2, BRONZE, 5.4);
  vent(p, 332, 236, 7);
};
const flatCooler: Piece = (p) => {
  recess(p);
  cooler(p, 268, 226, 0.92);
  for (const y of [236, 266]) p.line("#c9cdcf", 2.4, [20, y], [250, y]);
  p.line("#d9d6cc", 5, [336, 226], [336, 20]);
};
const flatWashing: Piece = (p) => {
  recess(p);
  p.over(() => p.box(26, 158, 300, 84, dark(0.16)));
  washing(p, 30, 246, 290);
};
const flatThings: Piece = (p) => {
  recess(p);
  cooler(p, 262, 22);
  // The board that neighbours may break in an emergency.
  p.fade(8, 14, 40, 210, ["#b9b6aa", "#dcd9ce"]);
  p.box(12, 110, 32, 44, "#f4f2ea");
  p.write("非常の際は", 28, 146, 5.6, "#c4201c", { widest: 28 });
  p.write("ここを破って", 28, 138, 5, "#c4201c", { widest: 28 });
  p.write("避難できます", 28, 130, 5, "#c4201c", { widest: 28 });
  p.box(16, 116, 24, 8, "#c4201c");
  plant(p, 74, 8, 74);
  plant(p, 116, 8, 48);
  p.fade(148, 8, 66, 40, ["#3f6ea8", "#5b8cc8"]);
  p.box(146, 48, 70, 5, "#cfd8e0");
  p.line("#c9cdcf", 2.4, [20, 256], [330, 256]);
  for (let k = 0; k < 9; k++) {
    // Socks on a round hanger.
    const x = 232 + k * 9;
    p.line("#9fa3a5", 0.6, [272, 256], [x, 238]);
    p.box(x - 2.6, 214, 5.2, 24, p.pick(["#3a3f4a", "#e9e7e0", "#8d3b46", "#5f7f9c"]));
  }
};

// ---- Houses ---------------------------------------------------------------

const houseWide: Piece = (p) => {
  plain(p);
  streaks(p, 84, 90, 192, 66, 12, 0.24);
  p.hole(95, 95, 170, 133);
  // The box for the shutters, with its rails.
  p.over(() => p.box(90, 80, 184, 180, dark(0.0)));
  under(p, 90, 226, 184, 7, 0.6);
  p.fade(86, 226, 188, 30, ["#8f8d86", "#d7d5cd", "#e6e4dd"]);
  p.over(() => p.box(86, 240, 188, 0.8, dark(0.4)));
  for (const x of [88, 265]) p.fade(x, 92, 7, 136, ["#e6e4dd", "#aeaca4"], true);
  p.fade(84, 88, 192, 7, ["#8f8d86", "#dedcd4"]);
  under(p, 88, 88, 188, 7);
  // Pipes of the cooler inside a cover that runs down the wall.
  p.over(() => p.box(316, 0, 6, 262, dark(0.24)));
  p.fade(306, 0, 11, 262, ["#f0eee7", "#d5d3ca", "#a3a198"], true);
  p.round(303, 256, 17, 12, 2, "#e4e2da");
  for (const y of [70, 150]) p.box(305, y, 13, 1, "#9a988f");
};
const houseGrille: Piece = (p) => {
  plain(p);
  streaks(p, 132, 134, 96, 60, 8, 0.28);
  p.hole(139, 140, 82, 90);
  for (let x = 134; x < 228; x += 9.2) p.fade(x, 136, 2.2, 98, ["#dfe3e4", "#7d8183"], true);
  for (const y of [138, 184, 230]) p.fade(131, y, 98, 3, ["#7d8183", "#dfe3e4"]);
  vent(p, 292, 246, 10);
  vent(p, 52, 210, 7);
  // A heater for the bath, with its exhaust.
  p.over(() => p.box(268, 86, 46, 66, dark(0.3)));
  p.fade(262, 90, 46, 64, ["#c9c6ba", "#e8e6dd"]);
  p.box(272, 134, 26, 10, "#3b3d3e");
  for (let k = 0; k < 4; k++) p.box(272, 135 + k * 2.4, 26, 1, "#a7a59b");
  p.box(268, 98, 12, 9, "#b3b0a4");
  for (const x of [272, 282, 294]) p.fade(x, 0, 3.4, 90, ["#efece2", "#a8a598"], true);
};
const houseSlim: Piece = (p) => {
  plain(p);
  for (const x of [100, 214]) {
    streaks(p, x - 4, 92, 54, 60, 7, 0.26);
    p.fade(x - 5, 88, 56, 5, ["#8f8d86", "#dedcd4"]);
    p.over(() => p.box(x - 1, 214, 48, 2, dark(0.5)));
    p.hole(x, 95, 46, 120);
    // A narrow roof over each.
    under(p, x - 10, 224, 66, 12, 0.46);
    p.fade(x - 12, 224, 70, 6, ["#5c5a56", "#a3a19a"]);
  }
  vent(p, 180, 262, 7);
  drain(p, 22);
};
const houseBalcony: Piece = (p) => {
  plain(p);
  p.hole(95, 95, 170, 133);
  p.fade(88, 226, 184, 6, ["#8f8d86", "#dedcd4"]);
  // It hangs on the wall, and a shadow lies under it.
  p.over(() => p.fade(20, -4, 320, 26, [dark(0), dark(0.5)]));
  p.fade(16, 14, 328, 14, ["#8f9395", "#dfe2e3"]);
  for (let x = 20; x < 342; x += 10.6) p.fade(x, 28, 2.4, 82, ["#f0f1f0", "#a9adaf"], true);
  for (const x of [16, 126, 236, 340]) p.fade(x, 14, 5, 100, ["#f4f5f4", "#9fa3a5"], true);
  p.over(() => p.box(16, 106, 328, 3, dark(0.3)));
  p.fade(14, 108, 332, 7, ["#9fa3a5", "#f4f5f4"]);
  washing(p, 34, 104, 78);
};
const houseBlank: Piece = (p) => {
  plain(p);
  drain(p, 40);
  vent(p, 120, 250, 8);
  vent(p, 158, 250, 8);
  // Where the electricity comes in: a box, a meter and a loop of cable.
  p.line("#2b2c2e", 2.2, [250, 330], [250, 214], [262, 200]);
  p.over(() => p.box(244, 150, 40, 52, dark(0.3)));
  p.fade(240, 154, 40, 52, ["#c3c0b4", "#e4e2d8"]);
  p.oval(260, 184, 13, 13, "#2f3234");
  p.oval(260, 184, 11.6, 11.6, "#dfe5e6");
  p.box(252, 184, 16, 5, "#1d1f20");
  p.write("4 0 7 1", 260, 186.4, 4, "#f2f2ee", { widest: 14 });
  p.line("#c9c6ba", 3.4, [260, 154], [260, 0]);
  // A crack that somebody filled.
  p.over(() => p.line(dark(0.22), 1.2, [196, 0], [201, 40], [192, 74], [204, 118], [199, 150]));
  p.over(() => p.line(light(0.2), 3.4, [196, 0], [201, 40], [192, 74], [204, 118], [199, 150]));
};
const behindHouse: Piece = (p) => {
  tinted(p, () => p.box(0, 0, W, H, wall(0.5)));
  sashes(p, 94, 94, 172, 135, 2, BRONZE, 4.4);
};
const behindSmall: Piece = (p) => {
  tinted(p, () => p.box(0, 0, W, H, wall(0.5)));
  sashes(p, 138, 139, 84, 92, 2, ALUMINIUM, 4);
  for (const x of [99, 213]) sashes(p, x, 94, 48, 122, 1, ALUMINIUM, 4, false);
};

// ---- Old towns ------------------------------------------------------------

type Wood = [hue: number, full: number, light: number];
const CEDAR: Wood = [23, 40, 13];
const PALE: Wood = [27, 38, 23];
/** A piece of timber with its grain along the longer side. */
function wood(p: Pen, x: number, y: number, w: number, h: number, [hue, full, l]: Wood = CEDAR): void {
  const k = l * p.between(0.86, 1.16);
  const across = w > h;
  p.fade(x, y, w, h, across ? [tone(hue, full, k * 0.62), tone(hue, full, k), tone(hue, full, k * 1.22)] : [tone(hue, full, k * 1.2), tone(hue, full, k), tone(hue, full, k * 0.66)], !across);
  p.over(() => {
    const count = Math.min(26, Math.round((across ? h : w) * 0.9));
    for (let i = 0; i < count; i++) {
      const [from, long] = [p.r() * 0.7, p.between(0.2, 0.9)];
      const color = p.r() < 0.65 ? dark(p.between(0.1, 0.34)) : `rgba(214,160,104,${p.between(0.05, 0.16)})`;
      if (across) p.box(x + w * from, y + p.r() * h, w * Math.min(long, 1 - from), 0.45, color);
      else p.box(x + p.r() * w, y + h * from, 0.45, h * Math.min(long, 1 - from), color);
    }
  });
}
const plaster = (p: Pen, x: number, y: number, w: number, h: number) => {
  tinted(p, () => p.box(x, y, w, h, wall(1)));
  p.over(() => {
    for (let i = 0; i < 10; i++) {
      const s = p.between(20, 70);
      p.shine(x + p.r() * w, y + p.r() * h, s, p.r() < 0.5 ? dark(0.07) : light(0.08));
    }
  });
};
/** The posts and beams that every house here has around its front. */
const frame = (p: Pen, tall: number, beams: readonly [number, number][]) => {
  for (const [y, h] of beams) {
    wood(p, 0, y, 364, h);
    under(p, 0, y, 364, 5, 0.5);
  }
  for (const x of [0, 357]) {
    p.over(() => p.fade(x + 7, 0, 6, tall, [dark(0.4), dark(0)], true));
    wood(p, x, 0, 7, tall);
  }
};
/** Upright bars before an opening. */
function lattice(p: Pen, x: number, y: number, w: number, h: number, pitch: number, bar: number, rows: readonly number[], kind: Wood = CEDAR): void {
  p.hole(x, y, w, h);
  p.over(() => p.fade(x, y + h - 26, w, 26, [dark(0), dark(0.6)]));
  for (const r of rows) wood(p, x, y + h * r, w, 2.6, kind);
  for (let at = x + (w % pitch) / 2; at < x + w - bar; at += pitch) {
    p.over(() => p.box(at + bar, y, bar * 0.55, h, dark(0.34)));
    p.fade(at, y, bar, h, [tone(kind[0], kind[1], kind[2] * 1.7), tone(kind[0], kind[1], kind[2] * 1.1), tone(kind[0], kind[1], kind[2] * 0.6)], true);
  }
  wood(p, x - 3, y - 4, w + 6, 4.4, kind);
  wood(p, x - 3, y + h, w + 6, 4.4, kind);
}
const boards = (p: Pen, x: number, y: number, w: number, h: number, wide: number, kind: Wood = CEDAR) => {
  for (let at = x; at < x + w; at += wide) wood(p, at, y, Math.min(wide, x + w - at) - 0.6, h, kind);
  p.over(() => p.fade(x, y, w, Math.min(h, 46), [dark(0.42), dark(0)]));
};
/** A blind of thin bamboo, held by threads. */
function blind(p: Pen, x: number, top: number, w: number, h: number): void {
  p.over(() => p.box(x + 3, top - h - 5, w, h, dark(0.34)));
  for (let y = top - h; y < top; y += 1.25) p.box(x, y, w, 1.05, tone(p.between(34, 42), p.between(34, 46), p.between(30, 50)));
  p.over(() => p.box(x, top - h, w, h, dark(0.05)));
  for (let at = x + 12; at < x + w; at += (w - 24) / 5) p.over(() => p.box(at, top - h, 0.9, h, dark(0.4)));
  p.box(x - 1, top - h - 1.6, w + 2, 2.6, "#5b4526");
  p.box(x - 1, top - 1, w + 2, 3, "#5b4526");
}
/** A short curtain with slits, in the colour of the house, with its crest. */
function curtain(p: Pen, x: number, top: number, w: number, h: number, parts: number, dye: Wood, crest: string): void {
  p.line("#3b2414", 2.4, [x - 5, top], [x + w + 5, top]);
  p.over(() => p.box(x + 3, top - h - 4, w, h, dark(0.3)));
  const one = w / parts;
  const paper = dye[2] > 50 ? "#5b2a1c" : "#efe8d6";
  for (let i = 0; i < parts; i++) {
    const at = x + i * one;
    p.shape(tone(...dye), [at + 0.6, top], [at + one - 0.6, top], [at + one - 1.4, top - h + p.between(-1.5, 1.5)], [at + 1.4, top - h + p.between(-1.5, 1.5)]);
    p.over(() => {
      for (let k = 0; k < 3; k++) p.fade(at + one * (0.12 + k * 0.32), top - h, one * 0.2, h, [dark(0), dark(0.26), dark(0)], true);
      p.fade(at + 1, top - 7, one - 2, 7, [dark(0), dark(0.3)]);
    });
    if (crest.length > 1) p.write(crest[i % crest.length], at + one / 2, top - h * 0.5, Math.min(one, h) * 0.56, paper, { font: MINCHO });
    else {
      p.ring(paper, 1.6, at + one / 2, top - h * 0.5, Math.min(one, h) * 0.3);
      p.write(crest, at + one / 2, top - h * 0.5, Math.min(one, h) * 0.36, paper, { font: MINCHO });
    }
  }
}
/** Bent bamboo along the foot of a wall. */
function fence(p: Pen, x: number, w: number, h: number): void {
  for (let at = x; at < x + w - 3; at += 4.6) {
    const l = p.between(24, 38);
    p.body([tone(40, 42, l + 20), tone(38, 40, l + 6), tone(32, 42, l * 0.5)], [at, 0], [at + 4.3, 0], [at + 4.3, h], [at, h]);
    p.box(at, h * p.between(0.2, 0.8), 4.3, 0.9, tone(34, 40, l * 0.6));
  }
  p.over(() => p.fade(x, 0, w, h, [dark(0.5), dark(0.1), light(0.18)]));
  for (const y of [h * 0.42, h * 0.9]) wood(p, x - 1, y, w + 2, 3, PALE);
}
const lantern = (p: Pen, x: number, y: number, word: string, r = 13, tall = 21) => {
  p.over(() => p.oval(x + 4, y - 3, r, tall, dark(0.3)));
  p.line("#1c120b", 1.2, [x, y + tall], [x, y + tall + 14]);
  p.oval(x, y, r, tall, "#efe2c4");
  p.over(() => {
    for (let k = -4; k < 5; k++) p.line(dark(0.18), 0.6, [x - r * 0.96, y + (k * tall) / 5], [x + r * 0.96, y + (k * tall) / 5]);
    p.fade(x + r * 0.3, y - tall * 0.8, r * 0.7, tall * 1.6, [dark(0), dark(0.22)], true);
  });
  p.box(x - r * 0.52, y + tall * 0.9, r * 1.04, 3.4, "#1c120b");
  p.box(x - r * 0.52, y - tall * 0.9 - 3.4, r * 1.04, 3.4, "#1c120b");
  p.down(word, x, y + word.length * r * 0.55, r * 1.04, "#8d2018");
};

const slits: Piece = (p) => {
  plaster(p, 0, 0, 364, 270);
  tinted(p, () => {
    p.round(52, 74, 260, 88, 16, wall(0.8));
    p.round(56, 76, 252, 82, 14, wall(1.02));
  });
  p.over(() => p.round(56, 76, 252, 82, 14, dark(0.24)));
  for (let x = 66; x < 296; x += 12.4) {
    p.hole(x, 82, 5.6, 70);
    p.over(() => p.fade(x, 82, 5.6, 70, [dark(0.5), dark(0.8)]));
  }
  streaks(p, 40, 74, 280, 60, 10, 0.12);
  frame(p, 270, [[252, 18]]);
};
const openLattice: Piece = (p) => {
  plaster(p, 0, 0, 364, 270);
  lattice(p, 30, 56, 304, 152, 7.8, 3.2, [0.5]);
  for (const x of [106, 182, 258]) wood(p, x - 2.4, 56, 4.8, 152);
  frame(p, 270, [[252, 18]]);
};
const halfBlind: Piece = (p) => {
  openLattice(p);
  blind(p, 24, 224, 150, 92);
  blind(p, 190, 224, 150, 62);
};
const fullBlind: Piece = (p) => {
  plaster(p, 0, 0, 364, 270);
  wood(p, 22, 40, 320, 190, PALE);
  blind(p, 24, 230, 102, 186);
  blind(p, 131, 230, 102, 186);
  blind(p, 238, 230, 102, 186);
  frame(p, 270, [[252, 18]]);
};
const paperWindows: Piece = (p) => {
  plaster(p, 0, 0, 364, 270);
  p.hole(26, 50, 312, 162);
  for (let i = 0; i < 4; i++) {
    const x = 26 + i * 78;
    for (let k = 1; k < 4; k++) p.box(x + k * 19.5 - 0.8, 50, 1.6, 162, "#6b4a2e");
    for (let k = 1; k < 6; k++) p.box(x, 50 + k * 27 - 0.8, 78, 1.6, "#6b4a2e");
    for (const dx of [0, 73.4]) wood(p, x + dx, 50, 4.6, 162, PALE);
  }
  wood(p, 22, 44, 320, 7, PALE);
  wood(p, 22, 211, 320, 7, PALE);
  p.over(() => p.fade(26, 186, 312, 26, [dark(0), dark(0.45)]));
  // A balustrade before them.
  p.over(() => p.box(14, 30, 338, 4, dark(0.4)));
  for (let x = 14; x < 350; x += 30) wood(p, x, 34, 3.4, 62);
  for (const y of [34, 62, 92]) wood(p, 8, y, 348, 5);
  frame(p, 270, [[252, 18]]);
};
const smallLattices: Piece = (p) => {
  plaster(p, 0, 0, 364, 270);
  for (const x of [62, 214]) {
    lattice(p, x, 86, 88, 96, 8.8, 4, [0.5]);
    under(p, x - 10, 200, 108, 12, 0.5);
    wood(p, x - 12, 198, 112, 6);
  }
  streaks(p, 0, 252, 364, 60, 12, 0.12);
  frame(p, 270, [[252, 18], [26, 9]]);
};
const boardedUp: Piece = (p) => {
  boards(p, 0, 0, 364, 270, 18.2, [24, 26, 12]);
  for (const y of [20, 130, 236]) wood(p, 0, y, 364, 5);
  lattice(p, 122, 92, 120, 92, 9.4, 4, [0.5]);
  under(p, 108, 208, 148, 14, 0.5);
  p.fade(106, 206, 152, 7, ["#3a4045", "#6c757b"]);
  frame(p, 270, [[252, 18]]);
};
const shutters: Piece = (p) => {
  plaster(p, 0, 0, 364, 270);
  for (let i = 0; i < 4; i++) boards(p, 28 + i * 77, 48, 76, 164, 12.6, PALE);
  for (let i = 0; i < 4; i++) for (const y of [48, 126, 207]) wood(p, 28 + i * 77, y, 76, 5);
  wood(p, 22, 42, 320, 7);
  wood(p, 22, 211, 320, 7);
  frame(p, 270, [[252, 18]]);
};

const stoneFoot = (p: Pen) => {
  for (let x = 0; x < 364; x += 72.8) p.fade(x + 0.5, 0, 71.8, 9, [tone(38, 8, 40), tone(40, 9, p.between(54, 62))]);
  p.over(() => p.box(0, 9, 364, 1, dark(0.4)));
};
const curtainDoor: Piece = (p) => {
  plaster(p, 0, 0, 364, 355);
  boards(p, 7, 9, 108, 58, 15.4);
  lattice(p, 14, 72, 94, 158, 6.4, 3, [0.33, 0.66]);
  // Sliding doors: bars above, a board below.
  wood(p, 116, 9, 8, 230);
  wood(p, 300, 9, 8, 230);
  for (const x of [124, 212]) {
    boards(p, x + 1, 10, 86, 34, 14.4, PALE);
    lattice(p, x + 5, 46, 78, 184, 9.8, 2.8, [0.25, 0.5, 0.75], PALE);
    wood(p, x + 0.5, 10, 5, 222, PALE);
    wood(p, x + 82, 10, 5, 222, PALE);
  }
  p.oval(207, 116, 2, 5, "#1c120b");
  p.oval(217, 116, 2, 5, "#1c120b");
  boards(p, 308, 9, 49, 230, 12.2);
  curtain(p, 128, 226, 168, 66, 4, [222, 48, 19], "御料理処");
  lantern(p, 332, 176, "酒処");
  // A board with the name, cut into the wood.
  wood(p, 126, 264, 172, 42, PALE);
  p.write("旬菜 松の家", 212, 285, 27, "#e9dcc0", { font: MINCHO, widest: 158 });
  stoneFoot(p);
  frame(p, 355, [[236, 20], [322, 33]]);
};
const fineLattice: Piece = (p) => {
  plaster(p, 0, 0, 364, 355);
  boards(p, 7, 9, 350, 62, 15.2);
  lattice(p, 14, 76, 164, 154, 5.8, 2.7, [0.33, 0.66]);
  lattice(p, 186, 76, 164, 154, 5.8, 2.7, [0.33, 0.66]);
  wood(p, 178, 9, 8, 230);
  fence(p, 14, 336, 90);
  // A roofed lamp for the night.
  p.over(() => p.box(176, 262, 18, 40, dark(0.3)));
  p.shape("#1c120b", [166, 304], [198, 304], [190, 312], [174, 312]);
  p.fade(171, 270, 22, 34, ["#e6d6b0", "#fbf1d6"]);
  for (const x of [170, 181, 192]) p.box(x, 268, 1.6, 36, "#1c120b");
  stoneFoot(p);
  frame(p, 355, [[236, 20], [322, 33]]);
};
const oldShop: Piece = (p) => {
  plaster(p, 0, 0, 364, 355);
  p.hole(18, 9, 328, 228);
  p.over(() => p.fade(18, 200, 328, 37, [dark(0), dark(0.5)]));
  for (const x of [14, 122, 236, 344]) wood(p, x, 9, 7, 230);
  // A bench with goods in boxes, and cloth over its front.
  p.fade(24, 9, 96, 44, [tone(8, 46, 17), tone(8, 50, 24)]);
  p.over(() => {
    for (let x = 28; x < 118; x += 9) p.fade(x, 9, 4, 44, [dark(0), dark(0.28), dark(0)], true);
  });
  p.write("名物", 72, 32, 22, "#efe2c4", { font: MINCHO });
  wood(p, 20, 53, 104, 5, PALE);
  for (let i = 0; i < 5; i++) {
    p.fade(24 + i * 19.6, 58, 18, 11, ["#6d4726", "#a87a48"]);
    for (let k = 0; k < 6; k++) p.oval(27 + i * 19.6 + (k % 3) * 6, 70 + Math.floor(k / 3) * 4, 3, 2.6, p.pick(["#e7c98a", "#8d3a22", "#7f9a4a", "#f1e6d0", "#c9762c"]));
  }
  // Flags and a stand with the menu.
  p.box(286, 9, 44, 78, "#3b2414");
  p.box(290, 14, 36, 68, "#f2e8cf");
  p.down("甘酒", 300, 78, 11, "#8d2018");
  p.down("団子", 317, 78, 11, "#241a14");
  curtain(p, 24, 236, 316, 40, 7, [8, 62, 27], "寿");
  wood(p, 58, 262, 248, 48, PALE);
  p.box(61, 265, 242, 1.4, "#c9a35c");
  p.box(61, 305, 242, 1.4, "#c9a35c");
  p.write("創業 明治元年", 182, 286, 28, "#e8c983", { font: MINCHO, widest: 226 });
  stoneFoot(p);
  frame(p, 355, [[236, 20], [322, 33]]);
};
const quietDoor: Piece = (p) => {
  plaster(p, 0, 0, 364, 355);
  boards(p, 7, 9, 112, 226, 14, [24, 26, 12]);
  wood(p, 119, 9, 8, 230);
  wood(p, 303, 9, 8, 230);
  for (const x of [127, 215]) {
    lattice(p, x + 5, 60, 78, 170, 13, 2.6, [0.17, 0.34, 0.5, 0.67, 0.84], PALE);
    boards(p, x + 1, 10, 86, 48, 43, PALE);
    wood(p, x + 0.5, 10, 5, 222, PALE);
    wood(p, x + 82, 10, 5, 222, PALE);
  }
  p.oval(210, 112, 2, 5, "#1c120b");
  p.oval(220, 112, 2, 5, "#1c120b");
  // Name plate, letter slot, bell, umbrellas and pots.
  p.fade(322, 142, 14, 34, ["#b99a6b", "#dcc296"]);
  p.down("山本", 329, 173, 11, "#241a14");
  p.box(318, 112, 24, 8, "#8d9193");
  p.box(320, 115, 20, 1.6, "#1c1d1e");
  p.box(325, 126, 8, 11, "#d5d2c8");
  p.oval(329, 131, 2, 2, "#5b5d5f");
  lantern(p, 62, 196, "御宿", 14, 23);
  plant(p, 34, 9, 88);
  plant(p, 86, 9, 62);
  p.fade(118, 0, 196, 9, ["#8b8880", "#c3c0b7"]);
  stoneFoot(p);
  p.fade(124, 0, 184, 11, ["#9b988f", "#cfccc3"]);
  frame(p, 355, [[236, 20], [322, 33]]);
};

// ---- Ground floors without a shop -----------------------------------------

const [EW, EH] = [460, 305];
const foot = (p: Pen) => {
  tinted(p, () => p.box(0, 0, EW, EH, wall(1)));
  p.over(() => {
    p.fade(0, 0, EW, 34, [dark(0.42), dark(0)]);
    p.box(0, 301, EW, 1.4, dark(0.5));
  });
};
const lobby: Piece = (p) => {
  foot(p);
  // A portal of polished stone.
  for (const [x, y, w, h] of [[86, 0, 288, 268]] as const) {
    p.over(() => p.box(x + 4, y, w + 3, h - 2, dark(0.3)));
    p.fade(x, y, w, h, ["#4a4642", "#6a645e", "#59544f"]);
    p.over(() => {
      for (let i = 0; i < 260; i++) p.oval(x + p.r() * w, y + p.r() * h, p.between(0.3, 1.1), p.between(0.3, 1.1), p.r() < 0.5 ? light(0.2) : dark(0.3));
      for (const jy of [60, 120, 180, 240]) p.box(x, jy, w, 0.7, dark(0.5));
    });
  }
  p.hole(112, 4, 236, 232);
  p.over(() => p.fade(112, 204, 236, 32, [dark(0), dark(0.4)]));
  // Automatic doors with panes beside them.
  for (const x of [112, 170, 229, 287]) {
    p.fade(x, 4, 4, 232, ["#dfe3e4", "#7d8183"], true);
    p.fade(x + 57, 4, 4, 232, ["#dfe3e4", "#7d8183"], true);
  }
  p.fade(112, 200, 236, 9, ["#7d8183", "#dfe3e4", "#a9adaf"]);
  p.fade(112, 4, 236, 6, ["#5f6366", "#c9cdcf"]);
  p.box(215, 201.4, 30, 6, "#1b1d1f");
  p.oval(230, 204.4, 1.6, 1.6, "#d23a2e");
  for (const x of [202, 258]) {
    p.oval(x, 126, 8.4, 8.4, "#f4f4f0");
    p.oval(x, 126, 7.4, 7.4, "#2a62b8");
    p.write("自動", x, 128.6, 5.6, "#ffffff");
    p.write("ドア", x, 122.6, 5, "#ffffff");
  }
  p.write("メゾン本町", 230, 252, 15, "#e9e2d2", { font: MINCHO, widest: 160 });
  // The panel for guests, and boxes with green.
  p.over(() => p.box(44, 92, 30, 62, dark(0.3)));
  p.fade(40, 96, 30, 62, ["#8f9395", "#d6dadb"]);
  p.oval(55, 146, 4, 4, "#17191b");
  for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) p.box(46 + i * 6.6, 122 - j * 5, 4.8, 3.6, "#f2f3f1");
  p.box(45, 131, 20, 6, "#26302a");
  for (const x of [8, 392]) {
    p.fade(x, 0, 62, 34, ["#6f6a63", "#a29c93"]);
    for (let i = 0; i < 90; i++) p.oval(x + p.between(3, 59), 34 + p.r() * 24, p.between(2, 4.6), p.between(1.6, 3.4), tone(p.between(88, 126), 36, p.between(15, 38)));
  }
  for (const x of [98, 361]) {
    p.box(x - 4, 176, 8, 22, "#2b2826");
    p.fade(x - 2.8, 178, 5.6, 18, ["#fff0c8", "#fffaf0"]);
    p.over(() => p.shine(x, 187, 40, "rgba(255,226,170,0.35)"));
  }
};
const garage: Piece = (p) => {
  foot(p);
  // A shutter with its housing, its lock and scratches from bumpers.
  p.over(() => p.box(12, 0, 322, 262, dark(0.34)));
  for (let y = 4; y < 248; y += 7.5) p.fade(18, y, 306, 7.4, ["#77797a", "#b9bbbb", "#c6c8c7", "#8f9192"]);
  p.over(() => {
    p.fade(18, 200, 306, 48, [dark(0), dark(0.4)]);
    p.fade(18, 0, 306, 30, [dark(0.3), dark(0)]);
    for (let i = 0; i < 14; i++) p.box(18 + p.r() * 280, 30 + p.r() * 60, p.between(8, 40), 0.8, dark(0.3));
  });
  p.fade(12, 246, 318, 34, ["#8b8d8d", "#cfd1d0", "#dadcdb"]);
  under(p, 14, 246, 314, 10, 0.5);
  for (const x of [12, 322]) p.fade(x, 0, 8, 248, ["#d6d8d7", "#8b8d8d"], true);
  for (let i = 0; i < 20; i++) p.shape(i % 2 ? "#1b1c1d" : "#eab826", [18 + i * 15.3, 0], [18 + (i + 1) * 15.3, 0], [22 + (i + 1) * 15.3, 6], [22 + i * 15.3, 6]);
  p.box(130, 104, 84, 54, "#f4f2ea");
  p.box(130, 142, 84, 16, "#c4201c");
  p.write("駐車禁止", 172, 150.4, 13, "#ffffff", { widest: 78 });
  p.write("シャッター前", 172, 130, 10, "#26282a", { widest: 76 });
  p.write("車の出入りあり", 172, 115, 9, "#26282a", { widest: 76 });
  p.box(330, 96, 0.1, 0.1, "#000000");
  // The door beside it.
  p.over(() => p.box(346, 0, 92, 218, dark(0.3)));
  p.fade(342, 2, 90, 214, ["#6b6f71", "#8d9193"]);
  p.fade(347, 4, 80, 206, ["#7e7a6e", "#a7a294", "#b1ac9e"]);
  p.over(() => p.box(347, 4, 80, 26, dark(0.16)));
  p.box(372, 140, 30, 46, "#2b2e30");
  for (let y = 143; y < 184; y += 5) p.line("#6e7274", 0.6, [373, y], [401, y + 6]);
  p.box(416, 94, 6, 22, "#c9cdcf");
  p.oval(419, 108, 3, 3, "#e9ebeb");
  p.box(368, 74, 38, 6, "#c9cdcf");
  p.box(370, 76, 34, 1.4, "#26282a");
  p.box(376, 226, 24, 14, "#f2f1ec");
  p.write("202", 388, 233, 10, "#26282a");
  p.line("#c9c6ba", 3, [442, 0], [442, 305]);
};
const service: Piece = (p) => {
  foot(p);
  // Pipes, meters, coolers: the side that nobody looks at.
  for (const [x, colors] of [[22, ["#e6e4dc", "#c6c3b8", "#8b887d"]], [44, ["#c9c6ba", "#a8a598", "#6f6c61"]], [440, ["#e6e4dc", "#c6c3b8", "#8b887d"]]] as const) pipe(p, x, 0, 305, 9, colors);
  for (let i = 0; i < 4; i++) {
    const x = 72 + i * 34;
    p.over(() => p.box(x + 3, 178, 27, 40, dark(0.3)));
    p.fade(x, 182, 27, 40, ["#b9b6aa", "#e2dfd4"]);
    p.oval(x + 13.5, 206, 9.6, 9.6, "#2f3234");
    p.oval(x + 13.5, 206, 8.6, 8.6, "#dfe5e6");
    p.box(x + 7.5, 206, 12, 4, "#1d1f20");
    p.line("#8b887d", 2, [x + 13.5, 222], [x + 13.5, 305]);
    p.box(x + 6, 186, 15, 5, "#f4f2ea");
  }
  p.line("#8b887d", 3.4, [66, 176], [210, 176]);
  for (const x of [66, 150]) {
    p.fade(x, 74, 34, 30, ["#c3c0b4", "#efede4"]);
    p.box(x + 7, 88, 20, 8, "#26282a");
    p.line("#e6e2d4", 3.4, [x + 9, 104], [x + 9, 132], [x - 6, 132]);
    p.line("#e6e2d4", 3.4, [x + 26, 104], [x + 26, 120], [x + 44, 120], [x + 44, 0]);
  }
  cooler(p, 232, 12);
  cooler(p, 232, 74);
  p.box(230, 68, 84, 5, "#6e7274");
  p.line("#dedbd0", 5, [318, 30], [326, 30], [326, 150], [318, 160]);
  p.line("#dedbd0", 5, [318, 92], [322, 92], [322, 160]);
  // Crates, a bucket, a red box with the extinguisher.
  for (let k = 0; k < 4; k++) {
    p.fade(338, 2 + k * 30, 46, 28, [["#a8281e", "#d2443a"], ["#c98d1c", "#f0b53a"]][k % 2]);
    for (let i = 0; i < 4; i++) p.box(341 + i * 10.6, 8 + k * 30, 8, 13, "#2a1a14");
  }
  p.body(["#7fa3c4", "#4f7fae", "#2f5a86"], [392, 0], [418, 0], [422, 28], [388, 28]);
  p.fade(396, 126, 26, 50, ["#a3150f", "#d8281f"]);
  p.box(399, 146, 20, 10, "#ffffff");
  p.write("消火器", 409, 151, 6.4, "#c4201c", { widest: 18 });
  // The hood of a kitchen, and its grease.
  streaks(p, 236, 214, 76, 60, 12, 0.5);
  p.fade(238, 214, 72, 34, ["#6f7375", "#c9cdcf"]);
  for (let k = 0; k < 6; k++) p.box(242, 218 + k * 4.4, 64, 1.8, "#3b3d3e");
  p.box(338, 200, 86, 26, "#f4f2ea");
  p.write("関係者以外", 381, 219, 9.6, "#c4201c", { widest: 80 });
  p.write("立入禁止", 381, 207.6, 10.6, "#c4201c", { widest: 80 });
};
const bikes: Piece = (p) => {
  foot(p);
  // Frosted windows behind bars.
  for (const x of [34, 268]) {
    streaks(p, x, 146, 156, 60, 12, 0.24);
    p.fade(x - 4, 146, 164, 92, ["#6e7274", "#b9bdbf"]);
    p.fade(x, 150, 76, 84, ["#8fa0a4", "#b7c4c6"]);
    p.fade(x + 80, 150, 76, 84, ["#93a4a8", "#bccacb"]);
    p.over(() => {
      for (let i = 0; i < 40; i++) p.box(x + i * 3.9, 150, 1.1, 84, light(0.1));
      p.fade(x, 210, 156, 24, [dark(0), dark(0.35)]);
    });
    for (let k = 0; k < 14; k++) p.fade(x + 3 + k * 11.6, 142, 2.4, 100, ["#e4e7e7", "#7d8183"], true);
    for (const y of [142, 191, 240]) p.fade(x - 6, y, 168, 3.4, ["#7d8183", "#e4e7e7"]);
  }
  // A board with notices.
  p.over(() => p.box(202, 132, 56, 74, dark(0.3)));
  p.fade(198, 136, 56, 74, ["#6e7274", "#c9cdcf"]);
  p.box(201, 139, 50, 68, "#4f7a5a");
  for (const [x, y, w, h, c] of [[204, 176, 20, 28, "#f7f5ee"], [227, 180, 21, 24, "#ffe98a"], [204, 143, 26, 28, "#ffffff"], [233, 144, 15, 30, "#f6c9d2"]] as const) {
    p.box(x, y, w, h, c);
    for (let k = 0; k < 4; k++) p.box(x + 2, y + h - 7 - k * 4.6, w - 4, 1.2, "#4a4d50");
    p.oval(x + w / 2, y + h - 1.6, 1, 1, "#c4201c");
  }
  // Bicycles, one after the other.
  p.fade(20, 0, 420, 5, ["#8d9193", "#c9cdcf"]);
  for (let i = 0; i < 6; i++) {
    const [x, paint] = [30 + i * 66 + p.between(-6, 6), p.pick(["#c4362c", "#e7e5de", "#2f5f9c", "#1f2224", "#5b8a5e", "#d9b13a"])];
    p.over(() => p.box(x - 4, 0, 118, 60, dark(0.12)));
    for (const dx of [18, 88]) {
      p.ring("#17181a", 3.4, x + dx, 24, 21);
      p.ring("#a9adaf", 1, x + dx, 24, 18.6);
      p.over(() => {
        for (let k = 0; k < 9; k++) p.line("rgba(190,194,196,0.6)", 0.5, [x + dx, 24], [x + dx + Math.cos(k * 0.7) * 18, 24 + Math.sin(k * 0.7) * 18]);
      });
    }
    p.line(paint, 3, [x + 18, 24], [x + 40, 56], [x + 48, 26], [x + 18, 24]);
    p.line(paint, 3, [x + 48, 26], [x + 76, 58]);
    p.line(paint, 2.6, [x + 88, 24], [x + 76, 62], [x + 73, 74]);
    p.line("#2a2c30", 3.4, [x + 73, 74], [x + 60, 77]);
    p.box(x + 30, 62, 20, 5, "#1c1d1f");
    p.line("#1c1d1f", 2, [x + 40, 56], [x + 40, 63]);
    p.box(x + 80, 48, 26, 18, "#8d9193");
    p.over(() => {
      for (let k = 0; k < 5; k++) p.box(x + 82 + k * 5, 50, 2.6, 14, dark(0.5));
    });
  }
  vent(p, 230, 262, 8);
};

// ---- Shops ----------------------------------------------------------------

const SH = 290;
/** Pillars at both sides and the box of the shutter above. The rest is up to the shop. */
const shopWall = (p: Pen, box: readonly string[] = ["#55585a", "#8f9395", "#a9adaf"]) => {
  tinted(p, () => p.box(0, 0, EW, SH, wall(1)));
  p.over(() => p.fade(0, 0, EW, 30, [dark(0.4), dark(0)]));
  p.over(() => p.box(12, 262, 440, 28, dark(0.3)));
  p.fade(14, 264, 432, 26, box);
  p.over(() => p.box(14, 266, 432, 0.8, dark(0.4)));
};
/** What lies under the box of the shutter is darker. */
const shopShade = (p: Pen, x: number, w: number) => p.over(() => p.fade(x, 236, w, 28, [dark(0), dark(0.55)]));
/** A sheet with a heading and some lines. */
function notice(p: Pen, x: number, y: number, w: number, h: number, title: string, head = "#c4201c", paper = "#fbf8ee", lines = 4): void {
  p.over(() => p.box(x + 0.8, y - 0.9, w, h, dark(0.3)));
  p.box(x, y, w, h, paper);
  p.box(x, y + h * 0.74, w, h * 0.26, head);
  p.write(title, x + w / 2, y + h * 0.87, Math.min(h * 0.19, (w * 1.5) / title.length), paper, { widest: w * 0.92 });
  for (let i = 0; i < lines; i++) p.box(x + w * 0.1, y + h * (0.62 - (i * 0.56) / lines), w * p.between(0.46, 0.8), h * 0.05, i % 3 ? "#4a4d50" : head);
}
/** A round or square mark on the glass. */
const mark = (p: Pen, x: number, y: number, r: number, color: string, word: string, ink = "#ffffff") => {
  p.oval(x, y, r, r, "#f6f6f2");
  p.oval(x, y, r * 0.88, r * 0.88, color);
  p.write(word, x, y, (r * 1.7) / Math.max(1.5, word.length), ink, { widest: r * 1.6 });
};
/** Cloth over the window. It ends in small waves. */
function awning(p: Pen, x: number, y: number, w: number, tall: number, colors: readonly string[], words = ""): void {
  p.over(() => p.fade(x + 4, y - 26, w - 6, 30, [dark(0), dark(0.6)]));
  const count = Math.round(w / 22);
  const one = w / count;
  for (let i = 0; i < count; i++) {
    const at = x + i * one;
    const color = colors[i % colors.length];
    p.box(at, y, one + 0.3, tall, color);
    p.oval(at + one / 2, y, one / 2, 7, color);
  }
  p.over(() => {
    p.fade(x, y, w, tall, [dark(0.34), dark(0.06), light(0.18)]);
    for (let i = 0; i < 40; i++) p.fade(x + p.r() * w, y, p.between(3, 12), tall, [dark(0.1), dark(0)]);
    p.box(x, y + 5, w, 1, dark(0.34));
  });
  if (words) p.write(words, x + w / 2, y + tall * 0.42, tall * 0.42, "#fbf6e6", { font: MINCHO, widest: w * 0.6 });
}
/** Long red paper lanterns under the eaves. */
const redLantern = (p: Pen, x: number, y: number, word: string, r = 13, tall = 19) => {
  p.over(() => p.oval(x + 5, y - 4, r, tall, dark(0.4)));
  p.line("#1c120b", 1, [x, y + tall], [x, y + tall + 12]);
  p.oval(x, y, r, tall, "#c8261a");
  p.over(() => {
    p.shine(x - r * 0.2, y, r * 1.1, "rgba(255,170,90,0.75)");
    for (let k = -5; k < 6; k++) p.line(dark(0.2), 0.55, [x - r * 0.97, y + (k * tall) / 6], [x + r * 0.97, y + (k * tall) / 6]);
  });
  for (const s of [1, -1]) p.box(x - r * 0.55, y + s * tall * 0.92 - 1.6, r * 1.1, 3.2, "#17100b");
  p.down(word, x, y + word.length * r * 0.56, r * 1.06, "#17100b");
};
/** A board on legs with chalk writing. */
function easel(p: Pen, x: number, w: number, h: number, title: string): void {
  p.over(() => p.box(x + 4, 0, w, h, dark(0.35)));
  for (const dx of [2, w - 6]) wood(p, x + dx, 0, 4, h, PALE);
  p.box(x, h * 0.2, w, h * 0.78, "#7a5430");
  p.box(x + 2.4, h * 0.2 + 2.4, w - 4.8, h * 0.78 - 4.8, "#1f2a26");
  p.write(title, x + w / 2, h * 0.86, w * 0.2, "#f5e9a8", { widest: w * 0.8 });
  for (let i = 0; i < 5; i++) {
    const y = h * (0.72 - i * 0.095);
    p.box(x + 7, y, w * p.between(0.3, 0.46), 1.7, p.pick(["#f3f1e8", "#f7c6d0", "#bfe3f0"]));
    p.box(x + w - 16, y, 9, 1.7, "#f5e9a8");
  }
}

const shopAuto: Piece = (p) => {
  shopWall(p);
  // Panes in aluminium, the two in the middle slide open.
  sashes(p, 18, 8, 424, 256, 4, ALUMINIUM, 4.2, false);
  p.fade(18, 212, 424, 6, ALUMINIUM);
  shopShade(p, 18, 424);
  p.box(196, 213, 68, 5, "#1b1d1f");
  p.oval(230, 215.5, 1.7, 1.7, "#e03a2c");
  p.fade(18, 0, 424, 8, ["#8b8880", "#bdb9b0"]);
  for (const x of [176, 284]) mark(p, x, 128, 9, "#2462b8", "自動");
  // A stripe on the glass, so that nobody runs into it.
  for (let x = 24; x < 436; x += 9) p.box(x, 108, 5, 3.4, "rgba(255,255,255,0.8)");
  notice(p, 30, 128, 44, 62, "新生活", "#d8322a", "#fff3b8", 5);
  notice(p, 78, 134, 38, 54, "ポイント5倍", "#1f7f4a");
  notice(p, 352, 120, 58, 78, "大感謝祭", "#e0561e", "#fff9e2", 6);
  notice(p, 30, 60, 34, 44, "営業時間", "#2b3a55");
  p.box(136, 176, 26, 15, "#f6f6f2");
  p.write("防犯カメラ", 149, 186, 4.6, "#20242c", { widest: 24 });
  p.write("作動中", 149, 180, 5.4, "#c4201c", { widest: 24 });
  mark(p, 300, 184, 8, "#c4201c", "禁煙");
  mark(p, 318, 184, 8, "#1f7f4a", "免税");
  p.box(296, 160, 30, 12, "#2462b8");
  p.write("Wi-Fi", 311, 166, 8, "#ffffff");
  // A mat, a stand for umbrellas, baskets.
  p.fade(150, 0, 160, 3, ["#1f3b2c", "#2f5a42"]);
  p.box(388, 6, 30, 46, "#6e7274");
  p.hole(391, 12, 24, 30);
  for (const [dx, c] of [[4, "#26324a"], [10, "#e8e8e2"], [16, "#8d2430"], [22, "#2f5f4a"]] as const) p.line(c, 2.6, [391 + dx, 12], [390 + dx, 62]);
  for (let k = 0; k < 5; k++) p.fade(36, 8 + k * 8, 46, 7, ["#9f1f18", "#d5382c"]);
};
const shopDark: Piece = (p) => {
  const steel = ["#0e0f10", "#34373a", "#1b1d1f"];
  shopWall(p, ["#0f1011", "#26292b", "#323639"]);
  p.fade(14, 0, 432, 264, steel);
  // A door at the left, one large pane at the right.
  p.hole(24, 8, 92, 246);
  p.hole(124, 26, 314, 228);
  shopShade(p, 24, 92);
  shopShade(p, 124, 314);
  p.fade(280, 26, 3, 228, steel, true);
  p.fade(100, 86, 4.4, 104, ["#f1f2f2", "#a9adaf", "#6e7274"], true);
  for (const y of [94, 180]) p.box(98, y, 8, 3, "#8d9193");
  p.box(20, 262, 420, 1, "#4a4e51");
  p.write("Atelier 12", 360, 214, 24, "rgba(248,246,238,0.94)", { font: MINCHO, widest: 130 });
  p.write("OPEN 11:00 - 20:00", 360, 194, 8.6, "rgba(248,246,238,0.9)", { widest: 120, weight: 600 });
  p.write("PUSH", 70, 148, 8, "rgba(248,246,238,0.9)");
  p.write("本日も営業しております", 242, 232, 8, "rgba(248,246,238,0.85)", { widest: 130, weight: 600 });
  mark(p, 40, 210, 7, "#1f7f4a", "免税");
  mark(p, 58, 210, 7, "#c4201c", "禁煙");
  // Low plants along the pane, and lamps above it.
  p.fade(300, 0, 132, 30, ["#38342f", "#69635a"]);
  for (let i = 0; i < 170; i++) p.oval(304 + p.r() * 124, 30 + p.r() * p.between(8, 34), p.between(2, 5), p.between(1.4, 3), tone(p.between(84, 130), 34, p.between(16, 40)));
  for (const x of [180, 260, 340, 420]) {
    p.box(x - 1, 252, 2, 12, "#0e0f10");
    p.shape("#17191a", [x - 6, 246], [x + 6, 246], [x + 3.4, 256], [x - 3.4, 256]);
    p.oval(x, 246, 5, 1.7, "#fff4d8");
  }
  easel(p, 134, 50, 84, "NEW");
  p.fade(20, 0, 100, 4, ["#1c1d1f", "#3a3c3f"]);
};
const shopCafe: Piece = (p) => {
  shopWall(p, ["#3b2414", "#5b3b20", "#6d4a2a"]);
  boards(p, 16, 0, 428, 264, 14.4, [27, 40, 24]);
  // A window with bars over boxes of flowers.
  p.hole(34, 92, 232, 142);
  shopShade(p, 34, 232);
  for (const [x, w] of [[30, 6], [146, 6], [262, 6]] as const) wood(p, x, 88, w, 150, [27, 42, 30]);
  for (const [y, h] of [[86, 7], [186, 4], [233, 7]] as const) wood(p, 28, y, 242, h, [27, 42, 30]);
  p.write("Coffee & Bread", 92, 140, 15, "rgba(255,250,236,0.95)", { font: MINCHO, widest: 96 });
  p.write("自家焙煎珈琲", 206, 116, 13, "rgba(255,250,236,0.95)", { font: MINCHO, widest: 96 });
  p.over(() => p.box(36, 56, 232, 24, dark(0.4)));
  wood(p, 32, 62, 236, 22, [27, 42, 27]);
  for (let i = 0; i < 260; i++) p.oval(36 + p.r() * 228, 80 + p.r() * 22, p.between(1.6, 3.8), p.between(1.4, 3), i % 4 ? tone(p.between(86, 126), 38, p.between(18, 42)) : p.pick(["#e2574c", "#f3c7d2", "#f6e27a", "#ffffff", "#b56bc4"]));
  // A door with panes, its bell and its plate.
  wood(p, 296, 4, 104, 232, [350, 42, 17]);
  p.hole(312, 96, 72, 122);
  shopShade(p, 312, 72);
  p.box(346.6, 96, 2.8, 122, "#4a1418");
  p.box(312, 156, 72, 2.8, "#4a1418");
  p.over(() => {
    p.box(312, 22, 72, 58, dark(0.28));
    p.box(315, 25, 66, 52, light(0.09));
  });
  p.oval(306, 112, 3.4, 3.4, "#d9b458");
  p.box(332, 168, 32, 18, "#f4ecd8");
  p.write("OPEN", 348, 178, 10, "#4a1418", { widest: 28 });
  p.line("#c9a35c", 0.8, [338, 186], [348, 196], [358, 186]);
  p.fade(290, 0, 116, 5, ["#8b8880", "#c3c0b7"]);
  easel(p, 408, 38, 96, "本日");
  plant(p, 278, 0, 92);
  awning(p, 20, 238, 420, 44, ["#1f5a3f", "#efe9d8"], "");
  p.box(150, 250, 160, 24, "#efe9d8");
  p.write("喫茶 こもれび", 230, 263, 18, "#1f5a3f", { font: MINCHO, widest: 150 });
};
const shopTavern: Piece = (p) => {
  shopWall(p, ["#1c120b", "#33200f", "#452d17"]);
  boards(p, 16, 0, 428, 264, 16.6);
  lattice(p, 34, 70, 146, 150, 8.4, 3.4, [0.5]);
  // Doors with paper between the bars.
  wood(p, 194, 4, 7, 232);
  wood(p, 372, 4, 7, 232);
  for (const x of [201, 287]) {
    boards(p, x + 1, 5, 84, 34, 14, PALE);
    lattice(p, x + 5, 42, 76, 178, 12.6, 2.6, [0.25, 0.5, 0.75], PALE);
    for (const dx of [0.5, 80]) wood(p, x + dx, 5, 5, 230, PALE);
  }
  curtain(p, 204, 228, 164, 58, 4, [222, 50, 18], "御食事処");
  // Menus on strips of paper beside the door.
  for (let i = 0; i < 7; i++) {
    const [x, h] = [390 + (i % 4) * 13, p.between(50, 62)];
    const y = i < 4 ? 150 : 84;
    p.box(x, y, 10.6, h, p.pick(["#f6edd2", "#fff8e6", "#f3dfae"]));
    p.down(["やきとり", "おでん", "刺身", "枝豆", "冷奴", "焼酎", "地酒"][i], x + 5.3, y + h - 3, 9, i % 3 ? "#241a14" : "#a3201a");
  }
  // Barrels wrapped in straw, and crates of bottles.
  for (const [x, y] of [[62, 0], [112, 0], [87, 44]] as const) {
    p.body(["#d8c49a", "#efe4c6", "#a78f62"], [x - 24, y], [x + 24, y], [x + 25, y + 43], [x - 25, y + 43]);
    p.over(() => {
      for (let k = 0; k < 22; k++) p.box(x - 24 + p.r() * 48, y, 0.6, 43, dark(0.14));
    });
    for (const dy of [5, 36]) p.box(x - 25, y + dy, 50, 3, "#7a5a2c");
    p.oval(x, y + 22, 14, 13, "#fbf6e6");
    p.write(p.pick(["寿", "鶴", "福", "松"]), x, y + 22, 17, "#a3201a", { font: MINCHO });
  }
  for (let k = 0; k < 3; k++) {
    p.fade(146, k * 29, 44, 27, k % 2 ? ["#a8281e", "#d2443a"] : ["#c98d1c", "#f0b53a"]);
    for (let i = 0; i < 4; i++) p.box(149 + i * 10, 6 + k * 29, 7.6, 12, "#2a1a14");
  }
  for (const [i, word] of [["酒"], ["処"], ["や"], ["き"], ["と"], ["り"], ["酒"], ["処"]].entries()) redLantern(p, 44 + i * 53, 240, word[0], 12, 17);
  p.box(384, 36, 34, 14, "#f6edd2");
  p.write("営業中", 401, 43.4, 9.6, "#a3201a", { widest: 32 });
};
const shopNoodles: Piece = (p) => {
  shopWall(p, ["#6f1d14", "#98281b", "#b2382a"]);
  tinted(p, () => p.box(14, 0, 432, 264, wall(1.05)));
  p.over(() => p.fade(14, 0, 432, 40, [dark(0.36), dark(0)]));
  // A window with plastic dishes on shelves.
  p.over(() => p.box(26, 82, 146, 132, dark(0.4)));
  p.fade(24, 84, 144, 132, ["#6e7274", "#c9cdcf"]);
  p.fade(29, 89, 134, 122, ["#d9c9a2", "#fbf3dc", "#fffdf4"]);
  for (let row = 0; row < 3; row++) {
    const y = 92 + row * 39;
    p.box(29, y - 3, 134, 3, "#8a6a42");
    for (let i = 0; i < 4; i++) {
      const x = 46 + i * 33;
      const bowl = p.pick(["#b3261c", "#26324a", "#f4efe2", "#2f5a4a"]);
      p.body([bowl, bowl, "#1c120b"], [x - 13, y + 11], [x + 13, y + 11], [x + 7, y + 1], [x - 7, y + 1]);
      p.oval(x, y + 11, 13, 3.6, p.pick(["#c9762c", "#8d5a2a", "#e2b45a"]));
      for (let k = 0; k < 7; k++) p.oval(x + p.between(-9, 9), y + 12 + p.r() * 2.4, p.between(1.6, 4), p.between(1, 2), p.pick(["#f4efe2", "#5f8a3a", "#e2574c", "#f0c33c", "#7a4424"]));
      p.box(x - 10, y - 2.6, 20, 5, "#fffdf4");
      p.write(p.pick(["780円", "850円", "920円", "680円"]), x, y - 0.1, 4.4, "#c4201c", { widest: 18 });
    }
  }
  p.over(() => p.shape(light(0.24), [60, 89], [84, 89], [130, 211], [106, 211]));
  // Photos of the dishes with their prices.
  p.box(24, 18, 146, 58, "#17191a");
  for (let i = 0; i < 6; i++) {
    const [x, y] = [28 + (i % 3) * 47, 48 - Math.floor(i / 3) * 27];
    p.box(x, y, 44, 24, p.pick(["#7a2a1c", "#26324a", "#4a3a1c"]));
    p.oval(x + 17, y + 13, 14, 8, "#f4efe2");
    p.oval(x + 17, y + 13, 11, 6, p.pick(["#c9762c", "#8d5a2a", "#e2b45a"]));
    p.oval(x + 20, y + 14, 4, 2.4, "#5f8a3a");
    p.write(p.pick(["750", "880", "990"]), x + 36, y + 6, 7, "#ffe27a", { widest: 15 });
  }
  // Sliding doors with cloudy glass below.
  for (const x of [186, 184 + 102]) {
    p.fade(x, 2, 102, 236, ["#6e4a2a", "#a07444", "#7d5631"], true);
    p.hole(x + 8, 92, 86, 134);
    shopShade(p, x + 8, 86);
    p.fade(x + 8, 28, 86, 58, ["#9fb0b2", "#c3cfcf"]);
    p.box(x + 8, 156, 86, 3, "#8a623a");
    p.box(x + 49.6, 92, 2.8, 134, "#8a623a");
    p.over(() => p.box(x + 101, 2, 1.4, 236, dark(0.6)));
  }
  for (const x of [280, 296]) p.box(x, 108, 3, 18, "#2b1a0f");
  curtain(p, 188, 236, 200, 62, 5, [36, 30, 88], "名代めん処");
  p.box(300, 134, 40, 18, "#a3201a");
  p.write("営業中", 320, 143.6, 13, "#fffaf0", { widest: 37 });
  // A tall flag of cloth, a stool, salt at the door.
  p.line("#e8e8e2", 2, [430, 0], [430, 240]);
  p.fade(396, 92, 33, 146, ["#8f1710", "#c4281c", "#d63a2a"]);
  p.down("味自慢の店", 412.5, 232, 24, "#fff4d8");
  p.body(["#fdfdfb", "#e8e6df", "#a9a69c"], [182, 3], [192, 3], [187, 13]);
  p.box(180, 1, 14, 2.6, "#c9c4b6");
  redLantern(p, 180, 226, "麺", 14, 21);
};
const shopStall: Piece = (p) => {
  shopWall(p);
  // Open to the street, with boxes on a slope.
  p.hole(18, 0, 424, 264);
  shopShade(p, 18, 424);
  for (const x of [16, 226, 438]) p.fade(x, 0, 6, 264, ["#d3d7d8", "#8d9193"], true);
  p.over(() => p.fade(20, 0, 420, 40, [dark(0.75), dark(0.1)]));
  const display = (x: number, w: number, base: string) => {
    p.box(x, 4, w, 44, base);
    p.over(() => p.fade(x, 4, w, 44, [dark(0.5), dark(0)]));
    for (let row = 0; row < 3; row++) {
      const y = 36 + row * 24;
      for (let i = 0; i < Math.floor(w / 34); i++) {
        const at = x + 1 + i * (w / Math.floor(w / 34));
        const wide = w / Math.floor(w / 34) - 2;
        p.fade(at, y, wide, 12, ["#8a6236", "#c79a5e"]);
        const [hue, full, l] = p.pick([[6, 72, 46], [32, 88, 54], [52, 84, 56], [96, 46, 38], [118, 38, 30], [286, 34, 34], [350, 62, 42], [40, 46, 80], [24, 54, 40]] as const);
        const r = p.between(3, 4.6);
        for (let k = 0; k < 14; k++) {
          const [ox, oy] = [at + 3 + (k % 7) * ((wide - 6) / 6), y + 12 + Math.floor(k / 7) * r * 1.2 + (k % 2) * 0.8];
          p.oval(ox, oy, r, r, tone(hue, full, l * 0.6));
          p.oval(ox - 0.4, oy + 0.4, r * 0.86, r * 0.86, tone(hue, full, l * p.between(0.86, 1.14)));
          p.over(() => p.oval(ox - r * 0.3, oy + r * 0.34, r * 0.24, r * 0.2, light(0.55)));
        }
        p.line("#c9cdcf", 0.6, [at + wide / 2, y + 8], [at + wide / 2, y + 22]);
        p.box(at + wide / 2 - 8, y + 17, 16, 9, p.pick(["#fff3a8", "#ffffff", "#ffd9d2"]));
        p.write(p.pick(["198", "298", "98", "398", "150"]), at + wide / 2, y + 21.4, 6.6, "#c4201c", { widest: 14 });
      }
    }
  };
  display(26, 150, "#2f6a46");
  display(284, 150, "#8d2418");
  // Lamps and boards that hang from above.
  for (const x of [70, 134, 322, 386]) {
    p.line("#1b1c1d", 0.9, [x, 264], [x, 214]);
    p.oval(x, 206, 8, 9.6, "#fff2cc");
    p.over(() => p.shine(x, 206, 30, "rgba(255,226,160,0.5)"));
  }
  for (const [x, w, word, c] of [[178, 44, "特売", "#d8322a"], [234, 46, "産地直送", "#1f7f4a"]] as const) {
    p.box(x, 186, w, 24, c);
    p.write(word, x + w / 2, 198.6, w / word.length * 0.94, "#fffbe8", { widest: w * 0.92 });
  }
  awning(p, 16, 232, 428, 52, ["#c4281c", "#f3efe4"], "");
  p.box(150, 248, 160, 26, "#f3efe4");
  p.write("青果・土産", 230, 262, 20, "#c4281c", { widest: 150 });
};
const slats = (p: Pen, x: number, w: number, top: number, colors: readonly string[]) => {
  for (let y = 6; y < top; y += 7.6) p.fade(x, y, w, 7.5, colors);
  p.over(() => {
    p.fade(x, top - 40, w, 40, [dark(0), dark(0.45)]);
    for (let i = 0; i < 40; i++) p.fade(x + p.r() * w, 0, p.between(4, 16), p.between(30, 180), [dark(p.between(0.04, 0.2)), dark(0)]);
    for (let i = 0; i < 9; i++) p.fade(x + p.r() * w, 0, p.between(1, 3), p.between(20, 70), ["rgba(122,62,24,0.5)", "rgba(122,62,24,0)"]);
  });
  p.fade(x, 0, w, 7, ["#3b3d3f", "#8d9193"]);
};
const shutterGrey: Piece = (p) => {
  shopWall(p);
  slats(p, 18, 424, 264, ["#717375", "#b3b5b5", "#c3c5c4", "#898b8c"]);
  for (const x of [156, 298]) p.fade(x, 0, 6, 264, ["#d6d8d7", "#8b8d8d"], true);
  p.box(222, 60, 16, 5, "#55585a");
  p.box(214, 96, 32, 7, "#2a2c2e");
  notice(p, 60, 128, 40, 54, "定休日", "#2b3a55", "#f4f2ea", 5);
  p.box(334, 118, 58, 34, "#f4f2ea");
  p.write("テナント募集", 363, 142, 9, "#c4201c", { widest: 54 });
  p.write("お問合せ 本町不動産", 363, 128, 6, "#26282a", { widest: 54 });
};
const shutterColor: Piece = (p) => {
  shopWall(p, ["#2b3a55", "#4a5f86", "#5a7099"]);
  slats(p, 18, 300, 264, ["#3f5c4c", "#6d8f7c", "#7da08c", "#4d6d5b"]);
  p.write("魚", 104, 150, 92, "rgba(240,238,226,0.8)", { font: MINCHO });
  p.write("寅", 226, 150, 92, "rgba(240,238,226,0.8)", { font: MINCHO });
  p.over(() => {
    for (let y = 6; y < 264; y += 7.6) p.box(18, y, 300, 1.2, dark(0.3));
  });
  // The door to the stairs, with letter boxes and names of the floors.
  p.fade(326, 0, 116, 264, ["#3a3d40", "#54585b"]);
  p.hole(334, 4, 74, 220);
  p.over(() => p.fade(334, 4, 74, 220, [dark(0.2), dark(0.55)]));
  for (let k = 0; k < 7; k++) {
    // Steps go up behind it.
    p.fade(336, 4 + k * 17, 70, 6, ["#8b8880", "#b9b5ab"]);
    p.box(336, 10 + k * 17, 70, 11, tone(40, 6, 26 - k * 2.4));
  }
  for (let k = 0; k < 5; k++) {
    p.fade(413, 96 + k * 14, 26, 12, ["#8f9395", "#d6dadb"]);
    p.box(416, 103 + k * 14, 20, 1.6, "#1c1d1e");
  }
  for (const [k, word] of ["5F 学習塾", "4F 歯科", "3F 美容室", "2F 居酒屋", "1F 魚寅"].entries()) {
    p.box(336, 246 - k * 0.1, 70, 0.1, "#000000");
    p.box(413, 172 + (4 - k) * 14, 26, 12, ["#f6f6f2", "#dff0f6", "#fbe4ea", "#3a2414", "#f6edd2"][k]);
    p.write(word, 426, 178 + (4 - k) * 14, 6, k === 3 ? "#f6edd2" : "#26282a", { widest: 24 });
  }
  p.box(334, 228, 74, 18, "#2b3a55");
  p.write("第二本町ビル", 371, 237.4, 10.6, "#f6f6f2", { widest: 70 });
};

// ---- Temples ---------------------------------------------------------------

const templeBay: Piece = (p) => {
  const RED: Wood = [9, 74, 31];
  tinted(p, () => p.box(0, 0, 198, 355, wall(1)));
  // Stone, boards, a window of green bars, plaster, and brackets that carry the eaves.
  p.fade(0, 0, 198, 14, [tone(38, 8, 44), tone(40, 9, 60)]);
  boards(p, 0, 14, 198, 62, 24, RED);
  p.box(34, 96, 130, 112, "#0f1c14");
  for (let x = 37; x < 160; x += 10.4) p.fade(x, 98, 6, 108, ["#5a9a6c", "#2f6a46", "#1b4229"], true);
  for (const x of [28, 162]) wood(p, x, 88, 8, 128, RED);
  for (const [y, h] of [[76, 13], [208, 12], [262, 13]] as const) {
    wood(p, 0, y, 198, h, RED);
    under(p, 0, y, 198, 6, 0.4);
  }
  for (const x of [24, 99, 174]) {
    // A bracket: an arm with three blocks.
    p.box(x - 3, 275, 6, 14, tone(9, 70, 27));
    p.body([tone(9, 74, 38), tone(9, 74, 30), tone(9, 70, 20)], [x - 26, 296], [x + 26, 296], [x + 20, 286], [x - 20, 286]);
    for (const dx of [-21, 0, 21]) p.body([tone(9, 74, 42), tone(9, 74, 33), tone(9, 70, 22)], [x + dx - 7, 306], [x + dx + 7, 306], [x + dx + 5, 296], [x + dx - 5, 296]);
    for (const dx of [-21, 0, 21]) p.box(x + dx - 5.4, 301, 10.8, 2, "#e8c983");
  }
  wood(p, 0, 306, 198, 14, RED);
  for (let x = 4; x < 198; x += 18) {
    p.box(x, 324, 9, 11, tone(9, 72, 30));
    p.box(x + 1.4, 325.6, 6.2, 7.6, "#e9d9a4");
  }
  p.over(() => p.fade(0, 316, 198, 39, [dark(0), dark(0.62)]));
  for (const x of [-11, 187]) {
    p.over(() => p.fade(x + 22, 0, 7, 340, [dark(0.4), dark(0)], true));
    p.fade(x, 14, 22, 292, [tone(9, 72, 40), tone(9, 76, 34), tone(9, 72, 18)], true);
    for (const y of [214, 268]) p.box(x, y, 22, 3, "#d9b458");
  }
};

// ---- Department stores, hotels, schools and sheds --------------------------

/** Large plates of stone over a whole floor. */
const storeWall: Piece = (p) => {
  plain(p);
  tinted(p, () => {
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) {
        const k = p.between(0.95, 1.06);
        p.fade(i * 120 + 0.7, j * 110 + 0.7, 118.6, 108.6, [wall(k * 0.96), wall(k * 1.03)]);
      }
  });
  p.over(() => {
    for (let i = 0; i <= 3; i++) {
      p.box(i * 120 - 0.8, 0, 1.6, H, dark(0.5));
      p.box(i * 120 + 0.8, 0, 0.8, H, light(0.16));
      p.box(0, i * 110 - 0.8, W, 1.6, dark(0.5));
      p.box(0, i * 110 - 1.8, W, 1, light(0.2));
    }
  });
  streaks(p, 0, H, W, 160, 9, 0.12);
};
/** A strip of glass that runs up the house from floor to floor. */
const storeSlit: Piece = (p) => {
  storeWall(p);
  p.over(() => p.fade(236, 0, 18, H, [dark(0.36), dark(0)], true));
  p.fade(122, 0, 116, H, ["#d5d9da", "#9a9fa1", "#6a6f72"], true);
  p.hole(129, 14, 102, H - 14);
  for (const x of [129, 178, 227]) p.fade(x, 0, 4.5, H, ["#d5d9da", "#9a9fa1", "#55595c"], true);
  for (const y of [0, 164]) p.fade(129, y, 102, y ? 4 : 14, ["#5a5f62", "#c3c8ca", "#8d9295"]);
};
/** Cloth with news of a sale, as department stores hang them out. */
const storeBanner: Piece = (p) => {
  storeWall(p);
  p.over(() => p.box(140, 10, 96, 306, dark(0.34)));
  for (const y of [14, 312]) p.box(130, y, 100, 2.4, "#8d9193");
  p.fade(132, 16, 96, 297, ["#e9e6df", "#fbfaf6", "#f1eee7", "#fdfcf9"], true);
  p.box(132, 280, 96, 33, "#c1272d");
  p.write("開催中", 180, 296, 25, "#fff7e8", { widest: 84 });
  p.down("大感謝祭", 180, 272, 56, "#c1272d", MINCHO);
  p.over(() => {
    for (const x of [146, 176, 206]) p.fade(x, 16, 12, 297, [dark(0), dark(0.1), dark(0)], true);
  });
};
/** Blades of metal, close together, in front of a car park or of machines. */
const storeLouvres: Piece = (p) => {
  plain(p);
  p.box(0, 12, W, H - 24, "#191b1c");
  for (let x = 3; x < W; x += 15) p.fade(x, 12, 9.5, H - 24, ["#e2e6e7", "#a9afb1", "#5e6467"], true);
  for (const y of [110, 220]) p.over(() => p.fade(0, y, W, 9, [dark(0.45), dark(0.1)]));
  p.fade(0, 0, W, 13, ["#6e7274", "#c5c9ca"]);
  p.fade(0, H - 13, W, 13, ["#8d9193", "#d3d7d8"]);
};
/** Glass from wall to wall, for restaurants and for show. */
const storeGlass: Piece = (p) => {
  plain(p);
  tinted(p, () => {
    p.fade(0, 288, W, 42, [wall(0.96), wall(1.12)]);
    p.fade(0, 0, W, 30, [wall(0.94), wall(1.08)]);
  });
  under(p, 0, 288, W, 0);
  p.fade(6, 26, 348, 264, BRONZE);
  for (const x of [11, 126, 241]) {
    p.box(x - 0.8, 30.2, 109.6, 255.6, "#0f1011");
    p.hole(x, 31, 108, 254);
  }
  streaks(p, 0, 26, W, 24, 10, 0.2);
};
/** The room of a hotel: glass down to the floor behind a low railing, and slits for the air beside it. */
const hotelTall: Piece = (p) => {
  plain(p);
  tinted(p, () => p.fade(0, 296, W, 34, [wall(1.0), wall(1.14)]));
  for (const x of [26, 206]) {
    p.over(() => p.box(x + 4, 26, 132, 262, dark(0.4)));
    sashes(p, x, 30, 128, 262, 2, BRONZE, 4.4, false);
    p.fade(x - 3, 92, 134, 4, ["#6e7274", "#d3d7d8", "#a9adaf"]);
    p.fade(x - 3, 62, 134, 2, ["#6e7274", "#c5c9ca"]);
    p.fade(x - 5, 24, 138, 6, ["#8f8d86", "#d4d2ca"]);
    streaks(p, x, 24, 128, 24, 5, 0.22);
  }
  for (let k = 0; k < 9; k++) p.box(172, 40 + k * 5, 16, 2.6, "#4a4d50");
};
/** The strip of glass below the roof of a hall, with rust under its frame. */
const shedGlass: Piece = (p) => {
  plain(p);
  p.over(() => p.box(0, 188, W, 4, dark(0.5)));
  p.fade(0, 192, W, 100, ["#5d6163", "#a6aaac", "#8d9193"]);
  for (let i = 0; i < 4; i++) {
    const x = i * 90 + 4;
    p.fade(x, 197, 82, 90, ["#5f6e6d", "#8a9997", "#a7b4b1"]);
    p.over(() => {
      // Glass with wires in it.
      for (let k = 6; k < 82; k += 6) p.box(x + k, 197, 0.6, 90, dark(0.16));
      for (let k = 6; k < 90; k += 6) p.box(x, 197 + k, 82, 0.6, dark(0.16));
      p.shape(light(0.16), [x + 8, 197], [x + 26, 197], [x + 60, 287], [x + 42, 287]);
      p.box(x + 40, 197, 2, 90, dark(0.35));
    });
  }
  streaks(p, 0, 190, W, 150, 14, 0.22);
};
/** A row of sliding windows with small ones over them, between the pillars of a school or a town hall. */
const schoolWide: Piece = (p) => {
  plain(p);
  tinted(p, () => {
    p.fade(0, 0, 30, H, [wall(1.12), wall(0.98)], true);
    p.fade(0, 296, W, 34, [wall(1.02), wall(1.16)]);
  });
  p.over(() => {
    p.fade(30, 0, 14, 296, [dark(0.34), dark(0)], true);
    p.fade(30, 276, 330, 20, [dark(0), dark(0.4)]);
  });
  sashes(p, 40, 88, 312, 142, 4, ALUMINIUM, 4);
  sashes(p, 40, 230, 312, 52, 4, ALUMINIUM, 4, false);
  p.fade(34, 81, 324, 7, ["#8f8d86", "#c9c7bf", "#dcdad3"]);
  under(p, 34, 81, 324, 9, 0.42);
  streaks(p, 34, 80, 324, 60, 14, 0.2);
};

// ---- The sheet ------------------------------------------------------------

interface Row {
  /** Size of its pieces in centimetres, and pixels for each. */
  width: number;
  height: number;
  scale: number;
  pieces: Piece[];
  /** Right of the row before, not below it. */
  beside?: boolean;
}
const ROWS: Row[] = [
  { width: W, height: H, scale: 1.25, pieces: [officeWide, officeTwo, officeFins, officeTall, flatBars, flatSolid, flatGlass, flatBedding] },
  { width: W, height: H, scale: 1.25, pieces: [bandPlain, bandPanels, glassWall, houseWide, houseGrille, houseSlim, houseBalcony, houseBlank] },
  { width: W, height: H, scale: 1.25, pieces: [behindWide, behindTwo, behindBand, flatCooler, flatWashing, flatThings, behindHouse, behindSmall] },
  { width: W, height: H, scale: 1.25, pieces: [storeWall, storeSlit, storeBanner, storeLouvres, storeGlass, hotelTall, shedGlass, schoolWide] },
  { width: 364, height: 270, scale: 1.25, pieces: [slits, openLattice, halfBlind, fullBlind, paperWindows, smallLattices, boardedUp, shutters] },
  { width: 364, height: 355, scale: 2.2, pieces: [curtainDoor, fineLattice, oldShop, quietDoor] },
  { width: 198, height: 355, scale: 2.2, pieces: [templeBay], beside: true },
  { width: EW, height: EH, scale: 1.95, pieces: [lobby, garage, service, bikes] },
  { width: EW, height: SH, scale: 1.95, pieces: [shopAuto, shopDark, shopCafe, shopTavern] },
  { width: EW, height: SH, scale: 1.95, pieces: [shopNoodles, shopStall, shutterGrey, shutterColor] },
];
/** Where each piece lies, in pixels from the top left corner. */
const SPOTS: { x: number; y: number; w: number; h: number; row: Row; piece: Piece }[] = [];
let below = 0;
for (const row of ROWS) {
  const [w, h] = [Math.floor(row.width * row.scale), Math.floor(row.height * row.scale)];
  const last = SPOTS[SPOTS.length - 1];
  const [left, top] = row.beside ? [last.x + last.w, last.y] : [0, below];
  row.pieces.forEach((piece, i) => SPOTS.push({ x: left + i * w, y: top, w, h, row, piece }));
  below = Math.max(below, top + h);
}
const SHEET = { width: Math.max(...SPOTS.map(({ x, w }) => x + w)), height: below };
const share = (n: number) => n.toFixed(6);

/** GLSL for where the pieces of a row are: left, bottom, width and height as shares of the sheet. */
const placeInRow = (row: Row): string => {
  const first = SPOTS.findIndex((s) => s.row === row);
  const { x, y, w, h } = SPOTS[first];
  const wide = share(w / SHEET.width);
  const last = first + row.pieces.length;
  return `${last < SPOTS.length ? `i < ${last} ? ` : ""}vec4(${share(x / SHEET.width)} + float(i - ${first}) * ${wide}, ${share(1 - (y + h) / SHEET.height)}, ${wide}, ${share(h / SHEET.height)})`;
};

/** The numbers of the pieces by their names, and where they are, for the shader. */
export const FRONT_PIECES = /* glsl */ `
vec4 placeOf(int i) {
  return ${ROWS.map(placeInRow).join("\n    : ")};
}
const vec2 PIECE_EDGE = vec2(${share(1.5 / SHEET.width)}, ${share(1.5 / SHEET.height)});
${Object.entries({ officeWide, flatBars, bandPlain, glassWall, houseWide, houseGrille, behindWide, behindBand, flatCooler, behindHouse, behindSmall, storeWall, storeGlass, hotelTall, shedGlass, schoolWide, slits, curtainDoor, oldShop, templeBay, lobby, shopAuto, shopTavern, shutterGrey })
  .map(([name, piece]) => `const int ${name.replace(/[A-Z]/g, (l) => `_${l}`).toUpperCase()} = ${SPOTS.findIndex((s) => s.piece === piece)};`)
  .join("\n")}
`;

/**
 * Paints all pieces. The picture has its colours weakened by its openings, and in the fourth
 * channel 0 for an opening, 0.5 for things with a colour of their own and 1 for the wall.
 */
export async function paintFronts(rest: () => Promise<unknown>): Promise<{ width: number; height: number; pixels: Uint8Array<ArrayBuffer> }> {
  const { width, height } = SHEET;
  const pixels = new Uint8Array(width * height * 4);
  const heights = [...new Set(SPOTS.map(({ y }) => y))];
  for (const done of heights) {
    const spots = SPOTS.filter(({ y }) => y === done);
    const tall = Math.max(...spots.map(({ h }) => h));
    const [c, mask] = [0, 1].map(() => {
      const canvas = Object.assign(document.createElement("canvas"), { width, height: tall });
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.textAlign = "center";
      context.textBaseline = "middle";
      return context;
    });
    for (const [i, spot] of spots.entries()) {
      const { scale } = spot.row;
      for (const context of [c, mask]) {
        context.save();
        context.beginPath();
        context.rect(spot.x, 0, spot.w, spot.h);
        context.clip();
        context.setTransform(scale, 0, 0, scale, spot.x, spot.h);
      }
      spot.piece(new Pen(c, randomFrom(4000 + done * 7 + i * 131), mask));
      for (const context of [c, mask]) context.restore();
    }
    const [colors, tints] = [c, mask].map((context) => context.getImageData(0, 0, width, tall).data);
    // The graphics chip counts its rows from the bottom.
    for (let y = 0; y < tall; y++) {
      let to = (height - 1 - done - y) * width * 4;
      for (let from = y * width * 4, end = from + width * 4; from < end; from += 4, to += 4) {
        const cover = colors[from + 3];
        if (!cover) continue;
        const k = cover / 255;
        pixels[to] = colors[from] * k;
        pixels[to + 1] = colors[from + 1] * k;
        pixels[to + 2] = colors[from + 2] * k;
        pixels[to + 3] = k * (127.5 + tints[from] * 0.5);
      }
    }
    release(c.canvas, mask.canvas);
    await rest();
  }
  return { width, height, pixels };
}



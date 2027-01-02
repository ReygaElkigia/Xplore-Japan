import type { Region } from "./mesh";
import { MINCHO } from "./typefaces";

/**
 * The lower part of the sheet in signs.ts: road signs, plates, leaves, twigs and other things
 * that are cut out of the picture, so its background is clear. Signs show the shapes and colours
 * of official Japanese ones; words are general, so no plate or advertisement belongs to anyone.
 */
export const SHEET = { width: 2048, height: 3648, top: 2048 };

/** Part of this lower part, in pixels from its top left corner. */
const area = (x: number, y: number, w: number, h: number): Region => [(x + 1) / SHEET.width, 1 - (SHEET.top + y + h - 1) / SHEET.height, (x + w - 1) / SHEET.width, 1 - (SHEET.top + y + 1) / SHEET.height];

export const SIGNS = {
  stop: area(0, 0, 256, 256),
  thirty: area(256, 0, 256, 256),
  forty: area(512, 0, 256, 256),
  noEntry: area(768, 0, 256, 256),
  noParking: area(1024, 0, 256, 256),
  crossing: area(1280, 0, 256, 256),
  oneWay: area(1536, 64, 256, 128),
  walkers: area(1792, 0, 256, 256),
  /** The men on the lights for people, in white: one waits, one goes. */
  manStops: area(1536, 0, 64, 64),
  manGoes: area(1600, 0, 64, 64),
  /** For the ways down to the subway: the board over the stairs, which exit it is, and what marks a lift. */
  subway: area(1536, 192, 256, 60),
  exits: [0, 1, 2].map((i) => area(1664 + i * 32, 0, 32, 32)),
  lift: area(1760, 0, 32, 32),
  phone: area(1664, 32, 64, 32),
  meter: area(1728, 32, 64, 32),
  hydrant: area(0, 256, 256, 256),
  busStop: area(256, 256, 256, 256),
  timetable: area(512, 256, 256, 256),
  address: area(1280, 256, 128, 256),
  number: area(1408, 256, 128, 256),
  poleAds: [0, 1, 2, 3].map((i) => area(1536 + i * 128, 256, 128, 256)),
  notices: [0, 1, 2].map((i) => area(1664 + i * 128, 832, 128, 192)),
  bicycle: area(1536, 512, 512, 320),
} as const;
/** Boards of wood over the doors of places to eat in old towns, four times as wide as high. What they serve is common, and their names are made up. */
const NAMES = ["旬菜 松の家", "手打そば 竹の庵", "うなぎ 川風", "豆腐料理 花水木", "天ぷら 月見草", "鮨 青海波", "小料理 ほたる", "酒と肴 雪あかり"];
export const NAME_BOARDS = NAMES.map((_, i) => area(i * 256, 1536, 256, 64));
/** Handfuls of leaves. In spring, the shader shows the blossom beside the leaves instead. */
export const LEAF = area(0, 512, 512, 512);
export const TWIGS = area(1024, 512, 512, 512);
export const NEEDLES = area(0, 1024, 512, 512);
/** For the shaders: how many of its leaves a tree has now, and which twigs one sees between them. The kinds are those in plants.ts. */
export const IN_LEAF = /* glsl */ `
float leavesOn(float kind) { return kind < 1.0 || kind >= 5.0 ? 1.0 : max(czm_xSeason.x, kind < 2.0 ? czm_xSeason.z : 0.0); }
// Leaves hide all twigs but those inside of the crown. extra is -1 less the kind of tree, and more than 1 for trees with lamps.
bool twigHidden(float extra, vec2 s) {
  if (abs(extra) < 0.5) return false;
  vec2 q = (s - vec2(${TWIGS[0]}, ${TWIGS[1]})) / vec2(${TWIGS[2] - TWIGS[0]}, ${TWIGS[3] - TWIGS[1]});
  return max(q.y, 1.5 * abs(q.x - 0.5)) + 0.08 * sin(q.x * 40.0) > 0.45 / max(leavesOn(extra > 0.0 ? 3.0 : -1.0 - extra), 0.01);
}
`;
export const MAPLE = area(512, 1024, 512, 512);
export const GINKGO = area(1024, 1024, 512, 512);
/** Leaves with flowers among them. Flowers are red here, and get their colour from the shader when they are in season. */
export const FLOWERS = area(1536, 1024, 512, 512);
/** The leaf of a palm, from its stem on the left to its tip. */
export const FROND = area(768, 256, 512, 128);
/** Boards of the rest houses on Mount Fuji. */
export const BOARDS = { station: area(768, 384, 256, 128), rest: area(1024, 384, 256, 64), trail: area(1024, 448, 128, 64), shops: area(1152, 448, 128, 64) };

type Draw = CanvasRenderingContext2D;
const TAU = 2 * Math.PI;

function random(seed: number): () => number {
  return () => {
    seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return seed / 4_294_967_296;
  };
}
const shape = (c: Draw, points: readonly (readonly [number, number])[]) => {
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
};
const disc = (c: Draw, x: number, y: number, r: number, color: string) => {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
};

/** A person on a sign, `s` pixels tall, walking to the left. */
function walker(c: Draw, x: number, y: number, s: number): void {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  c.lineCap = c.lineJoin = "round";
  c.beginPath();
  c.arc(-0.02, -0.9, 0.095, 0, TAU);
  c.fill();
  const stroke = (wide: number, ...points: [number, number][]) => {
    c.lineWidth = wide;
    c.beginPath();
    points.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py)));
    c.stroke();
  };
  stroke(0.17, [0.0, -0.7], [0.03, -0.44]);
  stroke(0.085, [-0.03, -0.72], [-0.2, -0.56], [-0.24, -0.42]);
  stroke(0.085, [0.06, -0.7], [0.18, -0.54], [0.16, -0.4]);
  stroke(0.1, [0.0, -0.42], [-0.12, -0.22], [-0.22, -0.02]);
  stroke(0.1, [0.05, -0.42], [0.12, -0.2], [0.26, -0.04]);
  c.restore();
}

/** Draws everything, with the origin at the top left corner of this part of the sheet. */
export function paintStreetSheet(c: Draw, gothic: string): void {
  const at = (x: number, y: number, draw: () => void) => {
    c.save();
    c.translate(x, y);
    draw();
    c.restore();
  };
  const write = (text: string, x: number, y: number, size: number, color: string, widest = 1000, weight = 900) => {
    c.fillStyle = color;
    c.font = `${weight} ${size}px ${gothic}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(text, x, y, widest);
  };
  const [RED, BLUE, WHITE] = ["#c3191f", "#1b4fa0", "#f3f3ef"];
  const back = (draw: () => void) => {
    c.fillStyle = WHITE;
    draw();
  };

  // ---- Road signs
  at(0, 0, () => {
    const corner = (inset: number): [number, number][] => [[6 + inset * 1.73, 20 + inset], [250 - inset * 1.73, 20 + inset], [128, 238 - inset * 2]];
    c.lineJoin = "round";
    for (const [inset, color] of [[0, WHITE], [6, RED], [13, WHITE], [18, RED]] as const) {
      shape(c, corner(inset));
      c.fillStyle = color;
      c.fill();
    }
    write("止まれ", 128, 82, 52, WHITE);
    write("STOP", 128, 128, 27, WHITE, 90, 700);
  });
  for (const [i, text] of ["30", "40"].entries())
    at(256 + i * 256, 0, () => {
      disc(c, 128, 128, 122, WHITE);
      disc(c, 128, 128, 117, RED);
      disc(c, 128, 128, 89, WHITE);
      write(text, 128, 136, 122, BLUE, 140);
    });
  at(768, 0, () => {
    disc(c, 128, 128, 122, WHITE);
    disc(c, 128, 128, 116, RED);
    c.fillStyle = WHITE;
    c.fillRect(48, 106, 160, 44);
  });
  at(1024, 0, () => {
    disc(c, 128, 128, 122, WHITE);
    disc(c, 128, 128, 117, RED);
    disc(c, 128, 128, 91, BLUE);
    c.strokeStyle = RED;
    c.lineWidth = 27;
    c.beginPath();
    c.moveTo(62, 62);
    c.lineTo(194, 194);
    c.stroke();
  });
  at(1280, 0, () => {
    const house = (i: number): [number, number][] => [[128, 8 + i * 1.4], [248 - i, 96 + i * 0.4], [248 - i, 248 - i], [8 + i, 248 - i], [8 + i, 96 + i * 0.4]];
    back(() => {
      shape(c, house(0));
      c.fill();
    });
    shape(c, house(6));
    c.fillStyle = BLUE;
    c.fill();
    shape(c, [[128, 48], [222, 222], [34, 222]]);
    c.fillStyle = WHITE;
    c.fill();
    c.fillStyle = c.strokeStyle = "#16181c";
    walker(c, 128, 204, 118);
    for (let i = 0; i < 6; i++) c.fillRect(60 + i * 25, 208, 13, 10);
  });
  at(1536, 64, () => {
    back(() => c.fillRect(0, 0, 256, 128));
    c.fillStyle = BLUE;
    c.fillRect(5, 5, 246, 118);
    shape(c, [[24, 64], [84, 20], [84, 46], [232, 46], [232, 82], [84, 82], [84, 108]]);
    c.fillStyle = WHITE;
    c.fill();
  });
  at(1792, 0, () => {
    disc(c, 128, 128, 122, WHITE);
    disc(c, 128, 128, 116, BLUE);
    c.fillStyle = c.strokeStyle = WHITE;
    walker(c, 106, 214, 172);
    walker(c, 176, 214, 116);
  });

  // ---- Subway, phone box and parking meter
  at(1536, 192, () => {
    c.fillStyle = BLUE;
    c.fillRect(0, 0, 256, 60);
    // Stairs, and an arrow that goes down them.
    c.fillStyle = WHITE;
    shape(c, [[8, 14], [19, 14], [19, 25], [30, 25], [30, 36], [41, 36], [41, 47], [52, 47], [52, 53], [8, 53]]);
    c.fill();
    c.save();
    c.translate(42, 18);
    c.rotate(Math.PI / 4);
    c.fillRect(-11, -2.5, 15, 5);
    shape(c, [[3, -8], [13, 0], [3, 8]]);
    c.fill();
    c.restore();
    write("地下鉄入口", 156, 22, 35, WHITE, 188);
    write("SUBWAY ENTRANCE", 156, 48, 14.5, WHITE, 186, 700);
  });
  ["A1", "B2", "A5"].forEach((text, i) =>
    at(1664 + i * 32, 0, () => {
      c.fillStyle = "#f6c81a";
      c.fillRect(0, 0, 32, 32);
      write(text, 16, 17.5, 22, "#17181a", 26);
    }),
  );
  at(1760, 0, () => {
    // Two people in a cage, with a way up and a way down over it.
    c.fillStyle = BLUE;
    c.fillRect(0, 0, 32, 32);
    c.strokeStyle = WHITE;
    c.lineWidth = 1.6;
    c.strokeRect(5.5, 11, 21, 18);
    c.fillStyle = WHITE;
    for (const x of [11.5, 20.5]) {
      c.beginPath();
      c.arc(x, 15.5, 1.9, 0, Math.PI * 2);
      c.fill();
      c.fillRect(x - 2.4, 18, 4.8, 5.4);
      c.fillRect(x - 1.7, 23, 1.5, 5);
      c.fillRect(x + 0.2, 23, 1.5, 5);
    }
    shape(c, [[7.5, 8.5], [15, 8.5], [11.2, 2.5]]);
    c.fill();
    shape(c, [[17, 2.5], [24.5, 2.5], [20.8, 8.5]]);
    c.fill();
  });
  at(1664, 32, () => {
    c.fillStyle = "#1f8a55";
    c.fillRect(0, 0, 64, 32);
    write("電話", 32, 12.5, 18, WHITE);
    write("TELEPHONE", 32, 26, 8, WHITE, 58, 800);
  });
  at(1728, 32, () => {
    c.fillStyle = BLUE;
    c.fillRect(0, 0, 64, 32);
    write("P", 15, 17.5, 25, WHITE);
    write("60分", 43, 17, 16, WHITE, 36);
  });

  // ---- Fire hydrant, bus stop, timetable
  at(0, 256, () => {
    disc(c, 128, 128, 124, WHITE);
    disc(c, 128, 128, 117, RED);
    write("消火栓", 128, 112, 72, WHITE, 204);
    write("FIRE HYDRANT", 128, 172, 25, WHITE, 170, 700);
  });
  at(256, 256, () => {
    disc(c, 128, 128, 124, "#20262c");
    disc(c, 128, 128, 118, WHITE);
    c.save();
    c.beginPath();
    c.arc(128, 128, 118, 0, TAU);
    c.clip();
    c.fillStyle = "#1a7f52";
    c.fillRect(0, 0, 256, 88);
    c.fillStyle = "#e0702a";
    c.fillRect(0, 196, 256, 60);
    c.restore();
    write("バス停", 128, 58, 46, WHITE);
    write("BUS STOP", 128, 146, 42, "#20262c", 200, 800);
  });
  at(512, 256, () => {
    back(() => c.fillRect(0, 0, 256, 256));
    c.fillStyle = "#1a7f52";
    c.fillRect(0, 0, 256, 34);
    write("時刻表", 128, 18, 24, WHITE);
    const r = random(5);
    for (let row = 0; row < 14; row++) {
      const y = 48 + row * 14.4;
      c.fillStyle = row % 2 ? "#e4ebe6" : "#f7f7f3";
      c.fillRect(8, y - 7, 240, 14);
      write(String(6 + row), 22, y, 12, "#1a7f52", 40, 800);
      const n = 4 + Math.floor(r() * 6);
      for (let k = 0; k < n; k++) write(String(Math.floor(((k + r() * 0.6) * 60) / n)).padStart(2, "0"), 48 + k * 20, y, 11, "#2a2d31", 40, 500);
    }
  });

  // ---- Plates on poles and walls
  const down = (text: string, x: number, y: number, step: number, size: number, color: string) => [...text].forEach((letter, i) => write(letter, x, y + i * step, size, color));
  at(1280, 256, () => {
    c.fillStyle = "#1c57a5";
    c.fillRect(20, 2, 88, 252);
    c.strokeStyle = WHITE;
    c.lineWidth = 3;
    c.strokeRect(26, 8, 76, 240);
    down("本町三丁目", 64, 34, 34, 31, WHITE);
    write("5", 64, 222, 40, WHITE);
  });
  at(1408, 256, () => {
    c.fillStyle = "#e9e9e2";
    c.fillRect(24, 40, 80, 176);
    down("本町", 64, 66, 32, 28, "#26282c");
    write("27", 64, 142, 34, "#26282c");
    write("E 3", 64, 184, 30, "#26282c");
  });
  ([["歯科医院", "この先 100m", "#1d74bd", WHITE], ["学習塾", "生徒募集中", "#f2c81c", "#1d1f22"], ["質 買取", "駅前", "#c3191f", WHITE], ["不動産", "空室あり", "#1a7f52", WHITE]] as const).forEach(([word, small, ground, ink], i) =>
    at(1536 + i * 128, 256, () => {
      c.fillStyle = ground;
      c.fillRect(0, 0, 128, 256);
      c.fillStyle = ink;
      c.fillRect(0, 214, 128, 42);
      const letters = word.replace(" ", "");
      down(letters, 64, 20 + 92 / letters.length, 184 / letters.length, Math.min(76, 178 / letters.length), ink);
      write(small, 64, 236, 21, ground, 118, 800);
    }),
  );
  ([["売地", "お問い合わせ", "#f3f3ef", "#c3191f"], ["駐車禁止", "ご協力ください", "#ffd21f", "#1d1b1a"], ["防犯カメラ", "作動中", "#c3191f", "#f3f3ef"]] as const).forEach(([word, small, ground, ink], i) =>
    at(1664 + i * 128, 832, () => {
      c.fillStyle = ground;
      c.fillRect(3, 3, 122, 186);
      write(word, 64, 74, 118 / Math.max(3, word.length), ink, 116);
      write(small, 64, 142, 17, ink, 112, 700);
    }),
  );

  // ---- Leaves and flowers: many small ones, those in front lighter
  const grey = (tone: number) => `rgb(${tone} ${tone} ${tone})`;
  const scatter = (x: number, y: number, seed: number, count: number, reach: number, draw: (r: () => number, share: number, way: number) => void) =>
    at(x, y, () => {
      const r = random(seed);
      for (let i = 0; i < count; i++) {
        const [way, far] = [r() * TAU, Math.sqrt(r()) * reach];
        c.save();
        c.translate(256 + Math.cos(way) * far, 256 + Math.sin(way) * far);
        draw(r, i / count, way);
        c.restore();
      }
    });
  /** The same along twigs that fan out, so that the edge is ragged and some sky shows between them. */
  const sprays = (x: number, y: number, seed: number, count: number, draw: (r: () => number, share: number, way: number) => void) =>
    at(x, y, () => {
      const r = random(seed);
      const twigs = Array.from({ length: 15 }, (_, i) => ({ way: i * 2.39996 + r() * 0.4, bend: (r() - 0.5) * 1.1, long: 168 + r() * 66, from: r() * 50 }));
      for (let i = 0; i < count; i++) {
        const { way, bend, long, from } = twigs[Math.floor(r() * twigs.length)];
        const along = Math.sqrt(r());
        // Those behind, which are dark, fill some of the gaps.
        const spread = (i < count * 0.4 ? 78 : 44) * (1 - 0.6 * along);
        const [turn, far, off] = [way + bend * along * along, from * (1 - along) + long * along, (r() - r()) * spread];
        c.save();
        c.translate(256 + Math.cos(turn) * far - Math.sin(turn) * off, 256 + Math.sin(turn) * far + Math.cos(turn) * off);
        draw(r, i / count, turn);
        c.restore();
      }
    });
  const line = (color: string, wide: number, ...points: [number, number][]) => {
    c.strokeStyle = color;
    c.lineWidth = wide;
    c.beginPath();
    points.forEach(([px, py], i) => (i % 2 ? c.lineTo(px, py) : c.moveTo(px, py)));
    c.stroke();
  };
  const leaf = (r: () => number, share: number, way: number) => {
    const [size, tone] = [9.5 + r() * 7.5, Math.floor(62 + share * 128 + r() * 62)];
    c.rotate(way + (r() - 0.5) * 2.4);
    c.scale(1, 0.6 + r() * 0.55);
    c.fillStyle = grey(tone);
    c.beginPath();
    c.moveTo(-size, 0);
    c.quadraticCurveTo(0, -size * 0.75, size, 0);
    c.quadraticCurveTo(0, size * 0.75, -size, 0);
    c.fill();
    line(grey(tone * 0.76), 1.2, [-size, 0], [size * 0.8, 0]);
  };
  const petals = (size: number) => {
    for (let k = 0; k < 5; k++) {
      c.beginPath();
      c.ellipse(Math.cos((k * TAU) / 5) * size * 0.56, Math.sin((k * TAU) / 5) * size * 0.56, size * 0.52, size * 0.36, (k * TAU) / 5, 0, TAU);
      c.fill();
    }
  };
  sprays(0, 512, 11, 1700, leaf);
  sprays(512, 512, 23, 1150, (r, share) => {
    const [size, tone] = [8 + r() * 6, Math.floor(82 + share * 132 + r() * 41)];
    c.rotate(r() * TAU);
    c.scale(1, 0.55 + r() * 0.45);
    c.fillStyle = grey(tone);
    petals(size);
    disc(c, 0, 0, size * 0.24, grey(tone * 0.72));
  });
  // Twigs of a fir or a pine, with needles on both sides.
  c.lineCap = "round";
  scatter(0, 1024, 41, 150, 178, (r, share, way) => {
    const [long, tone] = [36 + r() * 24, Math.floor(56 + share * 120 + r() * 44)];
    c.rotate(way + (r() - 0.5) * 2.2);
    const needles: [number, number][] = [];
    for (let x = -long; x < long; x += 5.5) {
      const reach = 21 - 9 * Math.max(0, x / long);
      for (const side of [-1, 1]) needles.push([x, 0], [x + reach * (0.7 + r() * 0.3), side * reach * (0.6 + r() * 0.3)]);
    }
    line(grey(tone), share < 0.4 ? 5 : 2.6, ...needles);
    line(grey(tone * 0.62), 3, [-long, 0], [long, 0]);
  });
  // Japanese maple: seven pointed lobes.
  sprays(512, 1024, 43, 820, (r, share) => {
    const [size, tone] = [17 + r() * 10, Math.floor(70 + share * 126 + r() * 56)];
    c.rotate(r() * TAU);
    c.scale(1, 0.65 + r() * 0.35);
    const lobes = [0.42, 0.74, 0.95, 1, 0.95, 0.74, 0.42].map((long, k) => ({ long: long * size, way: (k - 3) * 0.66 }));
    c.fillStyle = grey(tone);
    shape(c, lobes.flatMap(({ long, way }, k) => [[Math.cos(way) * long, Math.sin(way) * long] as const, ...(k < 6 ? [[Math.cos(way + 0.33) * size * 0.35, Math.sin(way + 0.33) * size * 0.35] as const] : [])]));
    c.fill();
    line(grey(tone * 0.76), 1.3, ...lobes.flatMap(({ long, way }): [number, number][] => [[0, 0], [Math.cos(way) * long * 0.8, Math.sin(way) * long * 0.8]]), [0, 0], [-size * 0.7, 0]);
  });
  // Ginkgo: a fan with a notch, on a long stem.
  sprays(1024, 1024, 47, 820, (r, share) => {
    const [size, tone] = [13 + r() * 8, Math.floor(74 + share * 126 + r() * 52)];
    c.rotate(r() * TAU);
    c.scale(size, size * (0.6 + r() * 0.4));
    c.fillStyle = grey(tone);
    c.beginPath();
    c.moveTo(-0.55, 0);
    c.quadraticCurveTo(-0.1, 0.3, 0.2, 0.98);
    c.quadraticCurveTo(0.86, 0.72, 0.72, 0.08);
    c.lineTo(0.24, 0);
    c.lineTo(0.72, -0.08);
    c.quadraticCurveTo(0.86, -0.72, 0.2, -0.98);
    c.quadraticCurveTo(-0.1, -0.3, -0.55, 0);
    c.fill();
    line(grey(tone * 0.82), 1.1 / size, [-1.25, 0], [-0.5, 0], [-0.5, 0], [0.42, 0.62], [-0.5, 0], [0.5, 0.3], [-0.5, 0], [0.5, -0.3], [-0.5, 0], [0.42, -0.62]);
  });
  // Flowers of a bush. Their green says how light the leaf is that takes their place out of season.
  sprays(1536, 1024, 53, 1700, leaf);
  scatter(1536, 1024, 59, 84, 206, (r, share) => {
    c.rotate(r() * TAU);
    c.scale(1, 0.6 + r() * 0.4);
    const size = 19 + r() * 9;
    c.fillStyle = `rgb(${Math.floor(150 + share * 50 + r() * 38)} ${Math.floor(74 + share * 80 + r() * 60)} 0)`;
    petals(size);
    disc(c, 0, 0, size * 0.2, "rgb(255 110 0)");
  });
  // ---- The men on the lights at crossings
  at(1536, 0, () => {
    c.fillStyle = c.strokeStyle = "#fff";
    c.lineCap = c.lineJoin = "round";
    disc(c, 32, 11, 6, "#fff");
    const stroke = (wide: number, ...points: [number, number][]) => {
      c.lineWidth = wide;
      c.beginPath();
      points.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py)));
      c.stroke();
    };
    stroke(11, [32, 24], [32, 36]);
    for (const s of [-1, 1]) {
      stroke(4.5, [32 + s * 9, 22], [32 + s * 10, 39]);
      stroke(6, [32 + s * 3.2, 38], [32 + s * 3.4, 59]);
    }
  });
  at(1600, 0, () => {
    c.fillStyle = c.strokeStyle = "#fff";
    walker(c, 32, 60, 58);
  });
  // ---- A palm leaf: narrow blades on both sides of a rib
  at(768, 256, () => {
    const r = random(31);
    c.lineCap = "round";
    for (let i = 0; i < 62; i++) {
      const t = i / 61;
      const x = 14 + t * 470;
      const long = 60 * Math.sin(Math.PI * (0.16 + 0.8 * t)) ** 0.7;
      for (const s of [-1, 1]) {
        const tone = 120 + Math.floor(r() * 110);
        c.fillStyle = `rgb(${tone} ${tone} ${tone})`;
        const [tx, ty] = [x + 26 + r() * 10, 64 + s * long * (0.9 + r() * 0.1)];
        c.beginPath();
        c.moveTo(x, 64);
        c.quadraticCurveTo(x + 6, 64 + s * long * 0.6, tx, ty);
        c.quadraticCurveTo(x + 18, 64 + s * long * 0.4, x + 9, 64);
        c.fill();
      }
    }
    c.strokeStyle = "rgb(200 200 200)";
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(4, 64);
    c.lineTo(490, 64);
    c.stroke();
  });
  // ---- Wooden boards with white letters
  const woods = [["#3a2416", "#6b4a2c", "#eadcc0"], ["#241a15", "#7d5a33", "#dcb765"], ["#b08a5c", "#7a5934", "#241811"], ["#57321b", "#8c6239", "#f0e4c8"]] as const;
  const named = NAMES.map((_, i) => [i * 256, 1536, 256, 64, woods[i % 4][0], woods[i % 4][1]] as const);
  for (const [x, y, w, h, back, edge] of [[768, 384, 256, 128, "#4a2d1c", "#8a6238"], [1024, 384, 256, 64, "#5b3419", "#c79a5b"], [1024, 448, 128, 64, "#33463a", "#b9a27a"], [1152, 448, 128, 64, "#5b3419", "#c79a5b"], ...named] as const)
    at(x, y, () => {
      c.fillStyle = back;
      c.fillRect(0, 0, w, h);
      const r = random(x + y);
      for (let i = 0; i < 46; i++) {
        c.fillStyle = i % 2 ? "rgba(0,0,0,.13)" : "rgba(255,220,170,.06)";
        c.fillRect(0, r() * h, w, 0.6 + r() * 1.6);
      }
      c.strokeStyle = edge;
      c.lineWidth = 4;
      c.strokeRect(6, 6, w - 12, h - 12);
    });
  NAMES.forEach((name, i) =>
    at(i * 256, 1536, () => {
      // A shadow in the letters, as they are cut into the wood.
      for (const [down, color] of [[-1.4, "rgba(0,0,0,.5)"], [0, woods[i % 4][2]]] as const) {
        c.fillStyle = color;
        c.font = `700 ${Math.min(40, 268 / name.length)}px ${MINCHO}`;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(name, 128, 34 + down, 232);
      }
    }),
  );
  at(896, 384, () => {
    write("富士山 五合目", 0, 42, 38, "#f6ecd6", 226);
    write("標高 二三〇五米", 0, 77, 20, "#f2cf7a", 200);
    write("MT. FUJI 5TH STATION  2,305 m", 0, 103, 13.5, "#f6ecd6", 220, 700);
  });
  at(1152, 384, () => {
    write("お土産・お食事", 0, 33, 30, "#fbeecb", 220);
    write("登山道", -64, 97, 31, "#f6ecd6", 104);
    write("売店", 64, 97, 34, "#f6ecd6", 104);
  });
  // ---- Bare twigs that spread from the lower edge
  at(1024, 512, () => {
    const r = random(7);
    c.lineCap = "round";
    const grow = (x: number, y: number, way: number, long: number, wide: number, depth: number): void => {
      const parts = 4;
      for (let i = 0; i < parts; i++) {
        way += (r() - 0.5) * 0.34;
        const [nx, ny] = [x + Math.cos(way) * (long / parts), y + Math.sin(way) * (long / parts)];
        if (nx < 6 || nx > 506 || ny < 6) return;
        const tone = 150 + Math.floor(r() * 60);
        c.strokeStyle = `rgb(${tone} ${tone} ${tone})`;
        c.lineWidth = Math.max(1.3, wide * (1 - i * 0.09));
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(nx, ny);
        c.stroke();
        [x, y] = [nx, ny];
        if (depth > 0 && i > 0 && r() < 0.62) grow(x, y, way + (r() < 0.5 ? -1 : 1) * (0.35 + r() * 0.55), long * (0.5 + r() * 0.25), wide * 0.58, depth - 1);
      }
      if (depth > 0) for (const side of [-1, 1]) grow(x, y, way + side * (0.2 + r() * 0.4), long * 0.68, wide * 0.66, depth - 1);
    };
    for (const way of [-2.0, -1.62, -1.22]) grow(256, 508, way, 186, 12, 4);
  });
  // ---- A bicycle from the side, white where it takes the colour of its paint
  at(1536, 512, () => {
    const [rear, front, y, r] = [102, 408, 220, 90];
    c.lineCap = c.lineJoin = "round";
    const line = (color: string, wide: number, ...points: [number, number][]) => {
      c.strokeStyle = color;
      c.lineWidth = wide;
      c.beginPath();
      points.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py)));
      c.stroke();
    };
    for (const x of [rear, front]) {
      c.strokeStyle = "#8d9196";
      c.lineWidth = 2.2;
      for (let k = 0; k < 18; k++) {
        c.beginPath();
        c.moveTo(x + Math.cos(k * 0.349) * 8, y + Math.sin(k * 0.349) * 8);
        c.lineTo(x + Math.cos(k * 0.349 + 0.3) * (r - 8), y + Math.sin(k * 0.349 + 0.3) * (r - 8));
        c.stroke();
      }
      for (const [radius, wide, color] of [[r - 4, 10, "#17181a"], [r - 11, 5, "#b9bdc1"]] as const) {
        c.strokeStyle = color;
        c.lineWidth = wide;
        c.beginPath();
        c.arc(x, y, radius, 0, TAU);
        c.stroke();
      }
      disc(c, x, y, 8, "#9a9ea3");
      // Mudguards.
      c.strokeStyle = "#c9ccd0";
      c.lineWidth = 6;
      c.beginPath();
      c.arc(x, y, r + 5, x === rear ? 2.9 : 3.5, x === rear ? 5.4 : 5.6);
      c.stroke();
    }
    // Low frame for getting on easily, chain guard, stand and rack.
    line("#ffffff", 11, [238, 222], [212, 96]);
    line("#ffffff", 13, [242, 214], [300, 176], [366, 84]);
    line("#ffffff", 7, [rear, y], [240, 222]);
    line("#ffffff", 6, [rear, y], [222, 128]);
    line("#ffffff", 8, [360, 66], [376, 112], [front, y]);
    line("#d3d6d9", 15, [128, 214], [246, 218]);
    line("#3a3d41", 5, [240, 222], [256, 254], [272, 254]);
    line("#8d9196", 5, [rear, y], [92, 308], [70, 310]);
    line("#8d9196", 6, [58, 116], [196, 116]);
    line("#8d9196", 4, [rear, y], [70, 118]);
    line("#2a2c30", 7, [210, 92], [206, 74]);
    line("#8d9196", 7, [360, 66], [352, 36], [316, 24]);
  });
}

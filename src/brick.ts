import { Mesh, type P2, Stuff } from "./mesh";
import { hypot } from "./shapes";
import { paint, SIDES, spread } from "./temple";

/** Two brick buildings from the 1910s: Tokyo Station, and the dome in Hiroshima. */

const BRICK = paint(Stuff.Brick, 160, 84, 64);
const TRIM = paint(Stuff.Plain, 236, 232, 220);
const SLATE = paint(Stuff.Slate, 92, 98, 106);
const COPPER = paint(Stuff.Plain, 96, 122, 112);
const PANES = paint(Stuff.Panes, 240, 238, 230);
const DARK = paint(Stuff.Plain, 58, 54, 52);

/** A wall of brick with white bands and rows of tall windows. It runs along x, seen from y < 0. */
function facade(m: Mesh, x0: number, x1: number, y: number, floors: number, floor: number, bay: number): void {
  const height = floors * floor;
  m.wall(BRICK, [x0, y], [x1, y], 0, height, [x0, 0, x1, height]);
  m.box(paint(Stuff.Stone, 206, 202, 192), x0, y - 0.25, 0, x1, y, 1.1);
  for (let f = 0; f < floors; f++) {
    const z = f * floor;
    for (const [h, t] of [[1.2, 0.2], [floor * 0.42, 0.12], [floor * 0.68, 0.12]]) m.wall(TRIM, [x0, y - 0.03], [x1, y - 0.03], z + h, z + h + t);
    m.box(TRIM, x0, y - 0.35, z + floor - 0.35, x1, y, z + floor, true);
  }
  const count = Math.max(1, Math.round((x1 - x0) / bay));
  for (let i = 0; i < count; i++) {
    const x = x0 + ((i + 0.5) * (x1 - x0)) / count;
    for (let f = 0; f < floors; f++) {
      const [low, tall] = [f * floor + 1.5, floor * 0.56];
      m.box(TRIM, x - 1.05, y - 0.14, low - 0.2, x + 1.05, y, low + tall + 0.25);
      m.wall(PANES, [x - 0.8, y - 0.16], [x + 0.8, y - 0.16], low, low + tall, [0, 0, 2, 3]);
    }
    if (i % 4) continue;
    const edge = x0 + (i * (x1 - x0)) / count;
    m.box(TRIM, edge - 0.22, y - 0.22, 0, edge + 0.22, y, height);
  }
}

/** A steep roof of slate around a rectangle, with windows in white frames. */
function mansard(m: Mesh, x0: number, y0: number, x1: number, y1: number, z: number, height: number, lean: number, dormers: number): void {
  const spot = (x: number, y: number, up: boolean): [number, number, number] => [x, y, z + (up ? height : 0)];
  const [a, b, c, d] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as P2[];
  const [e, f, g, h] = [[x0 + lean, y0 + lean], [x1 - lean, y0 + lean], [x1 - lean, y1 - lean], [x0 + lean, y1 - lean]] as P2[];
  for (const [p, q, r, s] of [[a, b, f, e], [b, c, g, f], [c, d, h, g], [d, a, e, h]]) {
    const l = hypot(q[0] - p[0], q[1] - p[1]);
    m.quad(SLATE, [spot(...p, false), spot(...q, false), spot(...r, true), spot(...s, true)], [[0, 0], [l, 0], [l - lean, height], [lean, height]]);
  }
  m.floor(COPPER, x0 + lean, y0 + lean, x1 - lean, y1 - lean, z + height);
  for (let i = 0; i < dormers; i++) {
    const x = x0 + ((i + 0.5) * (x1 - x0)) / dormers;
    m.box(TRIM, x - 0.9, y0 + lean * 0.2, z + 0.5, x + 0.9, y0 + lean + 1, z + height * 0.68);
    m.wall(PANES, [x - 0.6, y0 + lean * 0.2 - 0.03], [x + 0.6, y0 + lean * 0.2 - 0.03], z + 0.8, z + height * 0.58, [0, 0, 2, 2]);
    m.quad(COPPER, [[x - 1.1, y0 + lean * 0.1, z + height * 0.68], [x + 1.1, y0 + lean * 0.1, z + height * 0.68], [x + 0.2, y0 + lean + 1, z + height * 0.95], [x - 0.2, y0 + lean + 1, z + height * 0.95]]);
  }
}

/** Slender corner tower with a pointed copper roof. */
function turret(m: Mesh, x: number, y: number, height: number, r: number): void {
  m.round(BRICK, x, y, [[r, 0], [r, height]], 8);
  for (const z of [5, 10.5, 16, height - 0.6]) m.round(TRIM, x, y, [[r + 0.15, z], [r + 0.15, z + 0.5]], 8);
  m.round(COPPER, x, y, [[r + 0.5, height], [r * 0.9, height + 2.2], [r * 0.25, height + 5], [0, height + 7]], 8);
}

/** 335 metres along x; the side with the square in front is at y < 0. */
export function tokyoStation(): Mesh {
  const m = new Mesh();
  const [half, deep, floor] = [160, 10, 5.6];
  const eaves = floor * 3;
  const both = (draw: () => void) => { draw(); m.at(0, 0, 0, Math.PI, draw); };
  // The long wings between the domes, the middle and the two ends.
  const parts: [number, number, number, number][] = [[-half, -124, 2, 13], [-88, -20, 0, 26], [20, 88, 0, 26], [124, half, 2, 13]];
  for (const [x0, x1, less, dormers] of parts) {
    const front = -deep + less;
    facade(m, x0, x1, front, 3, floor, 4.4);
    m.at(0, 0, 0, Math.PI, () => facade(m, -x1, -x0, front, 3, floor, 8.8));
    mansard(m, x0, front, x1, -front, eaves, 5.6, 2.8, Math.round(dormers / 2));
  }
  for (const s of SIDES) m.at(s * half, 0, 0, (s * Math.PI) / 2, () => facade(m, -8, 8, 0, 3, floor, 4));
  // Halls with a dome at each end, with eight sides.
  for (const s of SIDES)
    m.at(s * 106, 0, 0, 0, () => {
      const w = 18;
      both(() => facade(m, -w, w, -deep - 4, 3, floor, 5.1));
      for (const e of SIDES) m.at(e * w, 0, 0, (e * Math.PI) / 2, () => facade(m, -deep - 4, deep + 4, 0, 3, floor, 5));
      mansard(m, -w, -deep - 4, w, deep + 4, eaves, 4.6, 3.4, 0);
      m.round(BRICK, 0, 0, [[13.2, eaves + 3], [13.2, eaves + 8]], 8);
      m.round(TRIM, 0, 0, [[13.9, eaves + 7.6], [13.9, eaves + 8.4]], 8);
      for (let k = 0; k < 8; k++) m.at(0, 0, 0, ((k + 0.5) * Math.PI) / 4, () => { m.wall(TRIM, [-1.9, -12.3], [1.9, -12.3], eaves + 4.6, eaves + 7.4); m.wall(PANES, [-1.6, -12.35], [1.6, -12.35], eaves + 4.8, eaves + 7.2, [0, 0, 4, 2]); });
      m.round(SLATE, 0, 0, [[13.6, eaves + 8.4], [12.6, eaves + 11], [10, eaves + 14], [6, eaves + 16.6], [2.6, eaves + 17.6]], 8);
      for (let k = 0; k < 8; k++) m.at(0, 0, 0, (k * Math.PI) / 4, () => m.beam(COPPER, [[0, -13.6, eaves + 8.4], [0, -12.6, eaves + 11], [0, -10, eaves + 14], [0, -6, eaves + 16.6], [0, -2.6, eaves + 17.6]], 0.5, 0.35));
      m.round(TRIM, 0, 0, [[2.4, eaves + 17.4], [2.4, eaves + 19.6]], 8);
      m.round(COPPER, 0, 0, [[2.9, eaves + 19.6], [1.6, eaves + 21], [0.2, eaves + 22.4], [0, eaves + 25]], 8);
      for (const x of SIDES) for (const y of SIDES) turret(m, x * w, y * (deep + 4), eaves + 5, 2.3);
      // The way in.
      for (const x of [-5, 0, 5]) { m.box(TRIM, x - 2, -deep - 4.6, 0, x + 2, -deep - 4, 5, true); m.wall(DARK, [x - 1.6, -deep - 4.65], [x + 1.6, -deep - 4.65], 0, 4.4); }
      m.box(COPPER, -9, -deep - 8, 5, 9, -deep - 4, 5.5, true);
      for (const x of [-8.4, -2.8, 2.8, 8.4]) m.post(DARK, x, -deep - 7.6, 0, 5, 0.2, 8);
    });
  // The middle, once kept for the emperor.
  both(() => facade(m, -20, 20, -deep - 3, 3, floor, 5));
  for (const e of SIDES) m.at(e * 20, 0, 0, (e * Math.PI) / 2, () => facade(m, -deep - 3, deep + 3, 0, 3, floor, 5));
  mansard(m, -20, -deep - 3, 20, deep + 3, eaves, 7.4, 4, 4);
  for (const x of SIDES) turret(m, x * 20, -deep - 3, eaves + 5, 2);
  m.box(TRIM, -6, -deep - 4, eaves - 0.2, 6, -deep - 2, eaves + 5);
  m.wall(PANES, [-2.2, -deep - 4.05], [2.2, -deep - 4.05], eaves + 1, eaves + 4, [0, 0, 4, 2]);
  m.round(COPPER, 0, -deep - 3, [[0, eaves + 5], [5.6, eaves + 5.1], [3, eaves + 7.4], [0, eaves + 8.4]], 12);
  m.box(TRIM, -4, -deep - 9, 5, 4, -deep - 3, 5.6, true);
  for (const x of SIDES) m.box(TRIM, x * 3.4 - 0.5, -deep - 8.8, 0, x * 3.4 + 0.5, -deep - 7.8, 5);
  m.wall(DARK, [-2.4, -deep - 3.1], [2.4, -deep - 3.1], 0, 4.6);
  return m;
}

/** The ruin as it is kept today: outer walls of uneven height, and the bare frame of the dome. */
export function hiroshimaDome(): Mesh {
  const m = new Mesh();
  const plaster = paint(Stuff.Brick, 172, 150, 130);
  const steel = paint(Stuff.Plain, 98, 84, 76);
  const rubble = paint(Stuff.Boulders, 158, 146, 132);
  // Corners of the walls, metres east and north of the middle, from the official map.
  const walls: P2[] = [[11, 23], [15, -1], [19, -18], [-6, -25], [-10, -21], [-10, -12], [-10, -7], [-14, -7], [-16, 1], [-13, 6], [-15, 10], [-17, 16], [-15, 21], [-1, 22]];
  const jag = (n: number) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };
  walls.forEach((a, i) => {
    const b = walls[(i + 1) % walls.length];
    const length = hypot(b[0] - a[0], b[1] - a[1]);
    const near = hypot((a[0] + b[0]) / 2 + 4, (a[1] + b[1]) / 2 + 1) < 14;
    m.at(a[0], a[1], 0, Math.atan2(b[1] - a[1], b[0] - a[0]), () => {
      const bays = Math.max(1, Math.round(length / 3));
      for (let k = 0; k < bays; k++) {
        const [x0, x1] = [(k * length) / bays, ((k + 1) * length) / bays];
        const top = (near ? 11 : 4.5) + jag(i * 7 + k) * (near ? 3.4 : 4);
        const w = (x1 - x0) * 0.28;
        for (const y of [0, 0.7]) {
          m.wall(plaster, [x0, y], [x0 + w, y], 0, top, [x0, 0, x0 + w, top]);
          m.wall(plaster, [x1 - w, y], [x1, y], 0, top * 0.94, [x1 - w, 0, x1, top]);
          // Empty windows between the piers.
          for (let z = 0; z < top - 1.2; z += 3.9) m.wall(plaster, [x0 + w, y], [x1 - w, y], z, Math.min(top - 0.6, z + 1.5), [x0 + w, z, x1 - w, z + 1.5]);
        }
        for (const [p, q, t] of [[x0, x0 + w, top], [x1 - w, x1, top * 0.94]]) { m.floor(rubble, p, 0, q, 0.7, t); m.wall(plaster, [q, 0], [q, 0.7], 0, t); m.wall(plaster, [p, 0], [p, 0.7], 0, t); }
      }
    });
  });
  for (let i = 0; i < 26; i++) { const [x, y, s] = [-8 + jag(i) * 20, -18 + jag(i + 40) * 34, 0.3 + jag(i + 80) * 0.7]; m.box(rubble, x - s, y - s, 0, x + s, y + s, s * 0.8); }
  // The drum with its oval ring, and the ribs of the dome.
  m.at(-4, -1, 0, 0, () => {
    m.round(plaster, 0, 0, [[5.6, 0], [5.6, 16.4]], 20);
    m.round(TRIM, 0, 0, [[5.9, 16], [5.9, 16.8]], 20);
    for (let k = 0; k < 10; k++) for (const z of [2, 6.6, 11.4]) m.at(0, 0, 0, (k * Math.PI) / 5, () => m.wall(DARK, [-0.7, -5.66], [0.7, -5.66], z, z + 2.8));
    const rib = spread(0, 1, 7).map((t): P2 => [Math.cos((t * Math.PI) / 2) * 5.6, 16.8 + Math.sin((t * Math.PI) / 2) * 6.6]);
    for (let k = 0; k < 18; k++) {
      const at = (n: number, [r, z]: P2): [number, number, number] => [Math.cos((n * Math.PI) / 9) * r, Math.sin((n * Math.PI) / 9) * r, z];
      for (let i = 1; i < rib.length; i++) { m.bar(steel, at(k, rib[i - 1]), at(k, rib[i]), 0.17); m.bar(steel, at(k, rib[i]), at(k + 1, rib[i]), 0.12); }
    }
    m.round(steel, 0, 0, [[0.9, 23.2], [0.9, 24.6], [0, 25]], 8);
  });
  return m;
}


import { Cartographic, Math as CesiumMath, type Model, type Scene } from "cesium";
import { COUNTER } from "./counter";
import { Use } from "./handles";
import type { Lamps } from "./lamps";
import type { Life } from "./life";
import { Mesh, type P2, type P3, type Paint, type Region, Stuff } from "./mesh";
import type { Nearby } from "./nearby";
import { type Place, PLACES } from "./places";
import type { Solid } from "./solid";
import { stand } from "./squares";
import { thingShader } from "./street";
import type { Walker } from "./walker";
import { isWet } from "./waters";

const paint = (stuff: number, r: number, g: number, b: number): Paint => ({ stuff, color: [r, g, b] });
const [WOOD, PALE, DARK] = [paint(Stuff.Timber, 104, 66, 42), paint(Stuff.Timber, 196, 150, 100), paint(Stuff.Timber, 58, 36, 24)];
const [ROOF, RED, WHITE] = [paint(Stuff.Timber, 78, 44, 32), paint(Stuff.Lacquer, 176, 34, 26), paint(Stuff.Plain, 240, 238, 230)];
const PRINTED = paint(Stuff.Counter, 255, 255, 255);

/** Half as deep as it is, and how far it is from a wall behind it. */
const DEEP = 0.27;
const BEHIND = 0.52;
/** From how many metres away a wall draws it close. */
const NEAR = 2.2;
/** Metres of the street net, where it faces in radians to the right of north, and whether there is a wall behind it. */
type Spot = [x: number, y: number, z: number, faces: number, wall: boolean];
/** Half as wide as the table: with a box of fortunes next to the stamp, it is longer. */
const halfOf = (fortunes: boolean) => (fortunes ? 0.74 : 0.5);

const corners = ([a, b, c, d]: Region): [P2, P2, P2, P2] => [[a, b], [c, b], [c, d], [a, d]];

/** A tall flag on a pole, which moves in the wind. */
function flag(m: Mesh, x: number, region: Region): void {
  m.round(DARK, x, 0, [[0.17, 0], [0.17, 0.07], [0.05, 0.12]], 10);
  m.post(WHITE, x, 0, 0.1, 2.42, 0.013, 6);
  m.bar(WHITE, [x, 0, 2.38], [x + 0.45, 0, 2.38], 0.016);
  const [a, b, c, d] = region;
  const at = (i: number): [z: number, v: number, y: number] => [1.34 + 1.02 * (i / 4), b + (d - b) * (i / 4), -0.05 * (1 - i / 4) ** 2];
  for (let i = 0; i < 4; i++) {
    const [[z0, v0, y0], [z1, v1, y1]] = [at(i), at(i + 1)];
    // Thin cloth: from behind, one sees the same writing the wrong way round.
    const [near, far] = [x + 0.02, x + 0.45];
    m.quad(PRINTED, [[near, y0, z0], [far, y0 * 2, z0], [far, y1 * 2, z1], [near, y1, z1]], [[a, v0], [c, v0], [c, v1], [a, v1]], undefined, -0.022);
    m.quad(PRINTED, [[far, y0 * 2 + 0.004, z0], [near, y0 + 0.004, z0], [near, y1 + 0.004, z1], [far, y1 * 2 + 0.004, z1]], [[c, v0], [a, v0], [a, v1], [c, v1]], undefined, -0.022);
  }
}

/** The stamp with its handle, the tin with its ink, and paper to try it. */
function stampAndInk(m: Mesh, x: number, z: number): void {
  m.quad(PRINTED, [[x - 0.26, -0.21, z + 0.002], [x - 0.02, -0.2, z + 0.002], [x - 0.03, 0.04, z + 0.002], [x - 0.27, 0.03, z + 0.002]], corners(COUNTER.paper));
  m.box(paint(Stuff.Steel, 190, 192, 194), x + 0.03, -0.2, z, x + 0.17, -0.09, z + 0.016);
  m.box(RED, x + 0.042, -0.188, z + 0.01, x + 0.158, -0.102, z + 0.018);
  // Its lid leans behind it.
  m.quad(paint(Stuff.Steel, 176, 178, 182), [[x + 0.03, -0.085, z], [x + 0.17, -0.085, z], [x + 0.17, -0.045, z + 0.1], [x + 0.03, -0.045, z + 0.1]]);
  const [sx, sy] = [x + 0.21, 0.02];
  m.round(paint(Stuff.Plain, 120, 30, 26), sx, sy, [[0.041, z], [0.041, z + 0.007]], 16);
  m.round(PALE, sx, sy, [[0.043, z + 0.007], [0.043, z + 0.03], [0.036, z + 0.036], [0.017, z + 0.044], [0.013, z + 0.06], [0.019, z + 0.082], [0.023, z + 0.096], [0.019, z + 0.108], [0.008, z + 0.114], [0, z + 0.115]], 16);
  // Nobody can take it along.
  const cord = paint(Stuff.Wire, 150, 40, 32);
  const line: P3[] = [[sx, sy, z + 0.114], [sx + 0.03, 0.08, z + 0.15], [sx + 0.04, 0.15, z + 0.13], [sx + 0.04, 0.2, z + 0.2]];
  for (let i = 1; i < line.length; i++) m.string(cord, line[i - 1], line[i], 0.006);
}

/** A box for the coins with folded slips behind it, and strings to which people have tied those with bad luck. */
function fortuneBox(m: Mesh, x: number, z: number): void {
  m.box(RED, x - 0.12, -0.16, z, x + 0.12, 0.06, z + 0.28);
  m.wall(PRINTED, [x - 0.108, -0.162], [x + 0.108, -0.162], z + 0.014, z + 0.266, COUNTER.fortunes);
  m.box(DARK, x - 0.045, -0.075, z + 0.28, x + 0.045, -0.065, z + 0.282);
  // The six-sided box that one shakes until a stick with a number comes out.
  m.round(PALE, x + 0.2, -0.06, [[0.045, z], [0.045, z + 0.23], [0.006, z + 0.232]], 6);
  m.round(DARK, x + 0.2, -0.06, [[0.047, z + 0.02], [0.047, z + 0.034]], 6);
  m.round(DARK, x + 0.2, -0.06, [[0.047, z + 0.196], [0.047, z + 0.21]], 6);
}
function tiedSlips(m: Mesh, x0: number, x1: number): void {
  const cord = paint(Stuff.Wire, 190, 176, 150);
  for (let row = 0; row < 4; row++) {
    const z = 1.2 + row * 0.16;
    m.string(cord, [x0, 0.235, z], [x1, 0.235, z], 0.006);
    const many = Math.floor((x1 - x0) / 0.045);
    for (let i = 0; i < many; i++) {
      // Thin paper, tied once around the string: two ends that hang down.
      const n = Math.abs(Math.sin(i * 12.9 + row * 78.2) * 43758.5) % 1;
      if (n < 0.16) continue;
      const [x, lean, long] = [x0 + ((i + 0.5) * (x1 - x0)) / many, (n - 0.5) * 0.03, 0.055 + n * 0.04];
      m.box(WHITE, x - 0.011, 0.222, z - 0.012, x + 0.011, 0.248, z + 0.012, true);
      m.quad(WHITE, [[x - 0.012 + lean, 0.212, z - long], [x + 0.008 + lean, 0.214, z - long], [x + 0.009, 0.228, z - 0.01], [x - 0.009, 0.228, z - 0.01]]);
    }
  }
}

/**
 * A small stand with a roof, as at stations and sights all over the country: with the stamp of the place, and at temples
 * with fortunes on slips of paper. Its front is at y < 0. `place` is the number of the place in PLACES.
 */
export function stampStand(m: Mesh, place: number, fortunes: boolean): void {
  const [half, top] = [halfOf(fortunes), 0.86];
  const middle = fortunes ? -half + 0.46 : 0;
  // A little of it is in the ground, should that slope.
  for (const x of [-half + 0.035, half - 0.035]) for (const y of [-DEEP + 0.035, DEEP - 0.035]) m.box(WOOD, x - 0.032, y - 0.032, -0.25, x + 0.032, y + 0.032, y < 0 ? 2.02 : 2.05);
  m.box(PALE, -half - 0.02, -DEEP - 0.025, top - 0.035, half + 0.02, DEEP, top, true);
  for (const y of [-DEEP + 0.02, DEEP - 0.05]) m.box(WOOD, -half + 0.06, y, top - 0.15, half - 0.06, y + 0.026, top - 0.035, true);
  m.box(PALE, -half + 0.04, -DEEP + 0.06, 0.24, half - 0.04, DEEP - 0.06, 0.265, true);
  // The board behind the table says what one can do here.
  const wide = 0.42;
  const [x0, x1] = [middle - wide - 0.03, middle + wide + 0.03];
  for (let i = 0; i < 5; i++) m.box(WOOD, x0, DEEP - 0.05, top + i * 0.156, x1, DEEP - 0.028, top + i * 0.156 + 0.15, true);
  m.wall(PRINTED, [middle - wide + 0.02, DEEP - 0.054], [middle + wide - 0.02, DEEP - 0.054], top + 0.2, top + 0.2 + (wide - 0.02) * 2 * (256 / 430), COUNTER.stamps, 0.35);
  stampAndInk(m, middle, top);
  if (fortunes) {
    fortuneBox(m, half - 0.32, top);
    tiedSlips(m, x1 + 0.01, half - 0.06);
  }
  // Roof: two slopes of planks, with a ridge along them.
  const [eaves, ridge, over] = [1.98, 2.3, half + 0.16];
  for (const s of [-1, 1]) {
    const edge = s * (DEEP + 0.2);
    for (const [dz, up] of [[0.028, true], [0, false]] as const) {
      const p: [P3, P3, P3, P3] = [[-over, edge, eaves + dz], [over, edge, eaves + dz], [over, 0, ridge + dz], [-over, 0, ridge + dz]];
      const long: [P2, P2, P2, P2] = [[0, 0], [0, over * 2], [0.6, over * 2], [0.6, 0]];
      // Above it one looks at it from outside, below from inside.
      if ((s < 0) === up) m.quad(ROOF, p, long);
      else m.quad(ROOF, [p[1], p[0], p[3], p[2]], long);
    }
    m.box(DARK, -over, Math.min(edge, edge - s * 0.02), eaves - 0.03, over, Math.max(edge, edge - s * 0.02), eaves + 0.036, true);
    for (const x of [-over, over - 0.022]) {
      const ends: [P3, P3] = [[x + 0.011, edge, eaves + 0.004], [x + 0.011, 0, ridge + 0.004]];
      m.bar(DARK, ends[0], ends[1], 0.05);
    }
  }
  m.box(DARK, -over - 0.03, -0.04, ridge - 0.01, over + 0.03, 0.04, ridge + 0.07, true);
  for (const y of [-DEEP + 0.035, DEEP - 0.035]) m.box(WOOD, -half - 0.05, y - 0.03, 1.96, half + 0.05, y + 0.03, 2.03, true);
  // A paper lamp hangs from the ridge.
  m.string(paint(Stuff.Wire, 30, 30, 30), [middle, -0.02, ridge], [middle, -0.02, 2.06], 0.008);
  m.round(paint(Stuff.Glow, 255, 226, 172), middle, -0.02, [[0.05, 1.83], [0.095, 1.87], [0.115, 1.95], [0.095, 2.03], [0.05, 2.07]], 12);
  for (const z of [1.815, 2.055]) m.round(DARK, middle, -0.02, [[0.055, z], [0.055, z + 0.022]], 10);
  m.lamp(middle, -0.55, [1, 0.74, 0.42], 4, 0.6);

  flag(m, -half - 0.62, COUNTER.stampFlag);
  m.handle(Use.stamp, middle, -DEEP, 0, place);
  if (fortunes) {
    m.at(half + 0.2, 0, 0, 0, () => flag(m, 0, COUNTER.fortuneFlag));
    m.handle(Use.fortune, half - 0.28, -DEEP, 0, place);
  }
}

/** Puts that stand up close to where somebody arrives, where it is in nobody's way. */
export class StampStand {
  private model?: Model;
  private visit = 0;
  private busy = false;

  constructor(
    private readonly scene: Scene,
    private readonly solid: Solid,
    private readonly life: Life,
    private readonly lamps: Lamps,
    private readonly uses: Nearby,
  ) {}

  /** True once it can be seen, or when there is none. */
  get ready(): boolean {
    return !this.busy && (!this.model || this.model.ready);
  }

  clear(): void {
    this.visit++;
    this.busy = false;
    if (this.model) this.scene.primitives.remove(this.model);
    this.model = undefined;
  }

  async enter(walker: Walker, place: Place): Promise<void> {
    this.clear();
    const { visit } = this;
    const gone = () => visit !== this.visit;
    this.busy = true;
    try {
      const fortunes = place.category === "Temples & shrines";
      const at = await this.find(walker, halfOf(fortunes) + (fortunes ? 0.7 : 0.45));
      if (!at || gone()) return;
      const [x, y, z, faces] = at;
      const mesh = new Mesh();
      const turn = Math.PI - faces;
      mesh.at(0, 0, 0, turn, () => stampStand(mesh, PLACES.indexOf(place), fortunes));
      const [lon, lat, height] = this.onMap([x, y, z]);
      const model = await stand(this.scene, { file: mesh.toFile(), lon, lat, height }, { customShader: thingShader(), allowPicking: false }, gone);
      if (!model) return;
      this.model = model;
      this.lamps.set("stand", lon, lat, mesh.lamps);
      this.uses.set("stand", { lon, lat, height, handles: mesh.handles });
      const [c, s, half] = [Math.cos(turn), Math.sin(turn), halfOf(fortunes)];
      const pole = (px: number) => [px * c, px * s, 0.17, 0];
      this.life.stands("stand", { lon, lat, solids: [...pole(-half - 0.62), ...pole(-half / 2), ...pole(half / 2), ...(fortunes ? pole(half + 0.2) : [])], bars: [-half * c, -half * s, half * c, half * s, DEEP] });
    } catch (err) {
      // The place is worth a visit without it, too.
      console.warn("Could not put up the stand with the stamp", err);
    } finally {
      if (!gone()) this.busy = false;
    }
  }

  private onMap(at: P3): [lon: number, lat: number, height: number] {
    const { longitude, latitude, height } = Cartographic.fromCartesian(this.solid.world(at));
    return [CesiumMath.toDegrees(longitude), CesiumMath.toDegrees(latitude), height];
  }

  /** The best spot for something so wide to both sides, or nothing when there is no room. */
  private async find(walker: Walker, half: number): Promise<Spot | undefined> {
    const [yaw, start] = [CesiumMath.toRadians(walker.heading), walker.going];
    const things = this.life.standing(walker.lon, walker.lat);
    // First look where it would be best: beside the view on arrival, a few steps ahead.
    const ways: { far: number; side: number; cost: number }[] = [];
    for (let far = 3.8; far < 15; far += 0.8) for (let side = -3.1; side < 3.15; side += 0.1) ways.push({ far, side, cost: Math.abs(far - 8.5) * 0.3 + Math.abs(Math.abs(side) - 0.42) * 2 });
    ways.sort((a, b) => a.cost - b.cost);
    const found: { spot: Spot; cost: number }[] = [];
    for (const { far, side, cost } of ways) {
      const spot = this.fit(walker, start, yaw + side, far, half, things);
      if (!spot) continue;
      const aside = Math.abs(CesiumMath.negativePiToPi(Math.atan2(spot[0] - start.x, spot[1] - start.y) - yaw));
      found.push({ spot, cost: cost + (aside < 0.24 ? 5 : 0) + (spot[4] ? 0 : 1.2) });
      if (found.length > 14) break;
    }
    for (const { spot } of found.sort((a, b) => a.cost - b.cost)) {
      const [lon, lat] = this.onMap([spot[0], spot[1], spot[2]]);
      if (!(await isWet(lon, lat).catch(() => false))) return spot;
    }
  }

  /** Where exactly it could stand in one direction from the player, if there is room for it and nothing hides it. */
  private fit(walker: Walker, { x: x0, y: y0, z: z0 }: Walker["going"], way: number, far: number, half: number, things: [x: number, y: number, r: number][]): Spot | undefined {
    const { solid } = this;
    let [x, y] = [x0 + Math.sin(way) * far, y0 + Math.cos(way) * far];
    const z = walker.level(x, y);
    if (z === null || Math.abs(z - z0) > 1.5) return;
    // With its back to a wall when there is one, and else towards those who arrive.
    let faces = way + Math.PI;
    const off = solid.aside(x, y, z, NEAR);
    if (off) {
      const deep = Math.hypot(...off);
      faces = Math.atan2(off[0], off[1]);
      const move = (deep - NEAR + BEHIND) / deep;
      [x, y] = [x + off[0] * move, y + off[1] * move];
    }
    const [ux, uy] = [Math.sin(faces), Math.cos(faces)];
    const [dx, dy] = [x0 - x, y0 - y];
    const away = Math.hypot(dx, dy);
    if (away < 3.4 || (dx * ux + dy * uy) / away < 0.3) return;
    // Not on the road, and not in front of a door or a drinks machine.
    const [middle, ...ends] = [0, -1, 1].map((k) => this.onMap([x - uy * half * k, y + ux * half * k, z]));
    if ([middle, ...ends].some(([lon, lat]) => this.life.busy(lon, lat)) || this.uses.around(middle[0], middle[1], 2).length) return;
    // Room for it, and for somebody in front of it.
    const spots = [-1, -0.5, 0, 0.5, 1].flatMap((k) => [0, 0.9].map((front): P2 => [x - uy * half * k + ux * front, y + ux * half * k + uy * front]));
    if (things.some(([u, v, r]) => spots.some(([p, q]) => Math.hypot(u + x0 - p, v + y0 - q) < r + 0.45))) return;
    const open = spots.every(([u, v]) => {
      const h = walker.level(u, v);
      return h !== null && Math.abs(h - z) < 0.16 && (solid.floor(u, v) ?? h) < h + 0.2 && solid.room(u, v, z) > BEHIND - 0.16;
    });
    if (open && solid.look(x0, y0, z0, Math.atan2(-dx, -dy), away) >= away - 0.7) return [x, y, z, faces, !!off];
  }
}

import { type Front, hasShops, spotOn } from "./bays";
import { type Mesh, type P2, type P3, Stuff, toGlb } from "./mesh";
import { areaOf, hypot } from "./shapes";
import type { Random } from "./street-things";
import { paint, roof, type Trim } from "./temple";
import { fitRun, joinCorners, measure } from "./wall-fit";

/**
 * Houses that stand on the map, but are missing in the 3D data, where signs and eaves would float over an
 * empty lot. We build them from their outline: the walls are measured and painted like all others in the city, see
 * wall-fit.ts and facade.ts, and old houses get a roof of tiles.
 */

/** Metres that walls reach into the ground, which may slope. */
const DEEP = 2.5;
const OVERHANG = 0.65;

const TIMBER = paint(Stuff.Timber, 62, 44, 34);
const TRIM: Trim = {
  edge: TIMBER,
  under: paint(Stuff.Rafters, 84, 60, 44),
  timber: TIMBER,
  board: paint(Stuff.Plain, 50, 38, 32),
  gable: paint(Stuff.Plain, 214, 204, 184),
  ridge: paint(Stuff.Plain, 92, 96, 102),
  ornament: paint(Stuff.Plain, 74, 78, 84),
};

/** The smallest box around an outline that is turned like its longest wall, with its longer side as `w`. */
function boxAround(ring: P2[]): { at: P2; turn: number; w: number; d: number } {
  let [long, turn] = [0, 0];
  ring.forEach(([x, y], i) => {
    const [u, v] = ring[(i + 1) % ring.length];
    const l = hypot(u - x, v - y);
    if (l > long) [long, turn] = [l, Math.atan2(v - y, u - x)];
  });
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const [us, vs] = [ring.map(([x, y]) => x * c + y * s), ring.map(([x, y]) => y * c - x * s)];
  const [a, b, e, f] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
  const [u, v] = [(a + b) / 2, (e + f) / 2];
  const at: P2 = [u * c - v * s, u * s + v * c];
  return b - a >= f - e ? { at, turn, w: b - a, d: f - e } : { at, turn: turn + Math.PI / 2, w: f - e, d: b - a };
}

const cross = ([ax, ay]: P2, [bx, by]: P2, [cx, cy]: P2) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
/** Cuts an outline that runs against the clock into triangles, given by the numbers of its corners. */
function triangles(ring: P2[]): number[] {
  const left = ring.map((_, i) => i);
  const found: number[] = [];
  while (left.length > 2) {
    const n = left.length;
    const ear = left.findIndex((_, k) => {
      const [a, b, c] = [left[(k + n - 1) % n], left[k], left[(k + 1) % n]].map((i) => ring[i]);
      return cross(a, b, c) > 1e-6 && !left.some((i) => ring[i] !== a && ring[i] !== b && ring[i] !== c && cross(a, b, ring[i]) >= 0 && cross(b, c, ring[i]) >= 0 && cross(c, a, ring[i]) >= 0);
    });
    // What has no ears is a line.
    const k = Math.max(0, ear);
    if (ear >= 0) found.push(left[(k + n - 1) % n], left[k], left[(k + 1) % n]);
    left.splice(k, 1);
  }
  return found;
}

/** A house that will stand there: its walls at the street, whose height counts from the ground, and what builds it on ground of some height. */
export interface Planned {
  fronts: Front[];
  build(z: number): void;
}
/** Metres between the spots at which one looks whether another house stands in front of a wall. */
const LOOK = 0.25;
const UPRIGHT = { east: [1, 0, 0], north: [0, 1, 0], up: [0, 0, 1] } satisfies Record<string, P3>;

export class Houses {
  private readonly points: number[] = [];
  private readonly normals: number[] = [];
  /** The house that each point belongs to, and what the shader has to know about its wall. */
  private readonly owners: number[] = [];
  private readonly along: number[] = [];
  private readonly around: number[] = [];
  private readonly turns: number[] = [];
  private readonly corners: number[] = [];

  /**
   * Works out a house. `ring` runs against the clock, `size` is as on the map, `shops` as in `CityStyle`, and
   * `taken` says where other houses are. Roofs of tiles go into `m`.
   */
  plan(ring: P2[], size: 0 | 1 | 2, old: boolean, shops: number, m: Mesh, r: Random, taken: (x: number, y: number) => boolean): Planned {
    const area = areaOf(ring);
    const id = 1 + Math.floor(r() * 1000);
    const box = boxAround(ring);
    const tiled = old && size === 0 && area > box.w * box.d * 0.7;
    // As high as the floors in facade.ts, with a low wall around a flat roof.
    const floors = size === 2 ? 8 + Math.floor(r() * 4) : size === 1 ? 2 + Math.floor(Math.min(7, area / 90) + r() * 2) : area < 45 ? 0 : 1 + Math.floor(r() * 1.4);
    const top = old && size === 0 ? (area < 45 ? 3.9 : 6.95) : 3.95 + floors * 3.05;
    const [gabled, shade] = [r() < 0.8, 84 + r() * 34];

    const [points, normals, corners]: [number[], number[], number[]] = [[], [], []];
    const face = (spots: P3[], normal: P3, own: number[]) => {
      corners.push(...own.map((i) => points.length / 3 + i));
      for (const spot of spots) {
        points.push(...spot);
        normals.push(...normal);
      }
    };
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const long = hypot(b[0] - a[0], b[1] - a[1]);
      if (long < 0.05) return;
      const high = top + (tiled ? 0 : 0.45);
      face([[...a, -DEEP], [...b, -DEEP], [...b, high], [...a, high]], [(b[1] - a[1]) / long, (a[0] - b[0]) / long, 0], [0, 1, 2, 0, 2, 3]);
    });
    if (!tiled) face(ring.map(([x, y]): P3 => [x, y, top]), [0, 0, 1], triangles(ring));

    const part = measure(new Float32Array(points), new Uint32Array(corners), undefined, new Float32Array(normals), UPRIGHT);
    for (const run of part.runs)
      fitRun(part, run, (distances) => {
        const found: [number, number][] = [];
        for (let s = 0; s < run.long; s += LOOK) {
          const { at: [x, y], turn } = spotOn(run, s + LOOK / 2);
          if (distances.some((out) => taken(x + Math.sin(turn) * out, y - Math.cos(turn) * out))) found.push([s, s + LOOK]);
        }
        return found;
      });
    joinCorners(part.runs.map((run) => ({ run, part, at: [0, 0, 0] })));
    const fronts = part.runs.map((run): Front => ({ ...run, id, use: 0, large: false, shops: !old && hasShops(id, 0, shops) }));

    return {
      fronts,
      build: (z) => {
        const first = this.points.length / 3;
        points.forEach((v, i) => this.points.push(i % 3 === 2 ? v + z : v));
        this.normals.push(...normals);
        this.owners.push(...Array<number>(points.length / 3).fill(id));
        this.along.push(...part.along);
        this.around.push(...part.around);
        this.turns.push(...part.turns);
        this.corners.push(...corners.map((i) => first + i));
        if (!tiled) return;
        const [w, d] = [box.w + 2 * OVERHANG, box.d + 2 * OVERHANG];
        const tiles = paint(Stuff.Tiles, shade, shade + 2, shade + 6);
        m.at(...box.at, 0, box.turn, () => roof(m, { w, d, z: z + top - 0.12, rise: d * 0.23, hip: gabled ? 0 : d / 2, lift: 0, walls: [box.w, box.d], scale: 0.42, tiles, trim: TRIM }));
      },
    };
  }

  /** The walls and flat roofs as a glTF file, with z up, or nothing without any. */
  toFile(): Blob | undefined {
    if (!this.corners.length) return undefined;
    return toGlb({ POSITION: [3, new Float32Array(this.points)], NORMAL: [3, new Float32Array(this.normals)], _FEATURE_ID_0: [1, new Float32Array(this.owners)], _FIT_A: [4, new Float32Array(this.along)], _FIT_B: [4, new Float32Array(this.around)], _FIT_C: [4, new Float32Array(this.turns)] }, this.corners);
  }
}

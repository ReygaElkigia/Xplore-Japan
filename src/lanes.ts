import { COVER, PER_WALL } from "./footprints";
import { type Crossing, hypot, lineAt, withinHouses } from "./shapes";
import type { Signal } from "./signals";

/** How a street is joined to others at one of its ends. */
export interface End {
  /** Which of the nodes. */
  node: number;
  /** Metres from the node to where the street begins. Between lies the junction. */
  trim: number;
  /** Metres from where the street begins to the line at which cars stop, or -1 when they need not. */
  stop: number;
  /** The same to the middle of the crossing for people, or -1 when there is none. */
  zebra: number;
  signal?: Signal;
}
/** Numbers for each spot along a street: x, y and z, and the way to the left. */
export const PER_SPOT = 5;
/** The middle line of a street, with what cars and people have to know. In metres, x east and y north. */
export interface Lane {
  spots: Float32Array;
  length: number;
  /** From the middle to the kerb. */
  half: number;
  /** Half of the width of a walk that lies between both directions, or 0. */
  middle: number;
  /** Where a walk that lies higher than the road starts or ends to climb, in metres from the start. */
  kinks?: number[];
  /** Width of the pavements. */
  pavement: number;
  cars: boolean;
  /** Leads over water, and nothing on it gets in the way of what goes on below. */
  bridge: boolean;
  ends: [End, End];
  /** Where cars drive from its start to its end, and back. The first of each is next to the middle. */
  columns: [Column[], Column[]];
}
/** Cars that drive one behind the other. */
export interface Column {
  /** Metres to the left of the middle of the street, for who drives there. */
  offset: number;
  /** Metres that are free of houses to both sides of the column, up to `ROOMY`. */
  room: number;
}
const ROOMY = 2;
/** What a usual car needs of that, and a truck or a bus. */
export const NEEDS = { usual: 1, big: 1.36 };
/** Half of the narrowest street for buses. */
export const BIG = 5;

type Road = Pick<Lane, "half" | "middle">;
/** Metres from the middle of a street to where its lanes begin, as in road-paint.ts. */
const firstOf = ({ middle }: Road) => (middle ? middle + 0.3 : 0);
/** How many lanes a street has in each direction, how wide they are, and whether two cars can pass at all. */
export function lanesOf(road: Road): { count: number; wide: number; both: boolean } {
  const { half, middle } = road;
  const usable = half - firstOf(road) - (half >= 2.2 ? 0.7 : 0.3);
  const count = Math.max(1, Math.floor((half - middle) / 3.1));
  return { count, wide: usable / count, both: half >= 2.75 };
}
/** Metres to the left of the middle where a column of cars belongs. */
function offsetOf(road: Road, column: number): number {
  const { wide, both } = lanesOf(road);
  return both ? firstOf(road) + (column + 0.5) * wide : 0;
}
/** Metres from the middle of a street to the outside of the cars on it. Nothing may stand there. */
export const carsReach = (road: Road) => offsetOf(road, lanesOf(road).count - 1) + (road.half >= BIG ? 1.35 : 1);

/** Metres between the spots at which a street is looked at. */
const STEP = 1.2;
/** Metres over the road at which a wall is in the way of cars. */
const HIGH = 0.9;
/** Metres to a side of the squares in which walls are looked up. */
const CELL = 6;

/** The walls of the 3D city, to be looked up by where they are. */
export class WallGrid {
  private readonly cells = new Map<number, number[]>();
  constructor(
    /** See `CityStreamer.wallsAround`. */
    readonly corners: Float32Array,
  ) {
    for (let i = 0; i < corners.length; i += PER_WALL) {
      if (corners[i + 9] === COVER) continue;
      const [a, b, c, d, e, f] = [corners[i], corners[i + 3], corners[i + 6], corners[i + 1], corners[i + 4], corners[i + 7]];
      const [u0, u1, v0, v1] = [Math.min(a, b, c), Math.max(a, b, c), Math.min(d, e, f), Math.max(d, e, f)].map((v) => Math.floor(v / CELL));
      for (let u = u0; u <= u1; u++)
        for (let v = v0; v <= v1; v++) {
          const cell = this.cells.get(u * 4096 + v);
          if (cell) cell.push(i);
          else this.cells.set(u * 4096 + v, [i]);
        }
    }
  }
  near(x: number, y: number, metres: number): Set<number> {
    const found = new Set<number>();
    for (let u = Math.floor((x - metres) / CELL); u <= Math.floor((x + metres) / CELL); u++)
      for (let v = Math.floor((y - metres) / CELL); v <= Math.floor((y + metres) / CELL); v++) for (const i of this.cells.get(u * 4096 + v) ?? []) found.add(i);
    return found;
  }
}

/**
 * Which parts of the width of a street houses take, as metres to the left of its middle. In the 3D city some
 * stand on the road, because it was measured another year than the map, or because the road leads through them.
 */
function takenOn({ spots, length, half, ends }: Lane, walls: WallGrid, height: number): [from: number, to: number][] {
  const most = half + 0.4;
  const taken: [number, number][] = [];
  const { corners } = walls;
  let gone = 0;
  let next = Math.max(0, ends[0].trim - 1);
  const last = length - Math.max(0, ends[1].trim - 1);
  for (let k = PER_SPOT; k < spots.length; k += PER_SPOT) {
    const j = k - PER_SPOT;
    const step = hypot(spots[k] - spots[j], spots[k + 1] - spots[j + 1]);
    for (; next < gone + step && next < last; next += STEP) {
      const t = (next - gone) / step;
      const [x, y, z, lx, ly] = [0, 1, 2, 3, 4].map((n) => spots[j + n] + (spots[k + n] - spots[j + n]) * t);
      const crossed: Crossing[] = [];
      for (const i of walls.near(x, y, most + 0.8)) {
        const line = lineAt(corners, i, z + height + HIGH);
        if (!line) continue;
        const [ax, ay, bx, by, nx, ny] = [line[0] - x, line[1] - y, line[2] - x, line[3] - y, line[4], line[5]];
        // Metres ahead and to the left.
        const [ta, sa, tb, sb] = [ax * ly - ay * lx, ax * lx + ay * ly, bx * ly - by * lx, bx * lx + by * ly];
        if (ta >= 0 !== tb >= 0) crossed.push([sa + ((sb - sa) * ta) / (ta - tb), nx * lx + ny * ly < 0, corners[i + 9]]);
        // The piece of the wall that is about here.
        const reach = STEP * 0.6;
        const [f, g] = tb === ta ? [Math.abs(ta) < reach ? 0 : 1, Math.abs(ta) < reach ? 1 : 0] : [(-reach - ta) / (tb - ta), (reach - ta) / (tb - ta)];
        const [from, to] = [Math.max(0, Math.min(f, g)), Math.min(1, Math.max(f, g))];
        if (from > to) continue;
        const [s0, s1] = [sa + (sb - sa) * from, sa + (sb - sa) * to];
        if (Math.min(s0, s1) < most && Math.max(s0, s1) > -most) taken.push([Math.min(s0, s1), Math.max(s0, s1)]);
      }
      for (const [from, to] of withinHouses(crossed, true)) if (from < most && to > -most) taken.push([from, to]);
    }
    gone += step;
  }
  return taken;
}

/** Works out where cars can drive on a street. `height` is that of the spot from which its own heights count. */
export function columnsOf(lane: Lane, walls?: WallGrid, height = 0): Lane["columns"] {
  const { half } = lane;
  const { count, both } = lanesOf(lane);
  const taken = lane.cars && walls ? takenOn(lane, walls, height) : [];
  const roomAt = (at: number) => taken.reduce((room, [from, to]) => Math.min(room, at < from ? from - at : at > to ? at - to : 0), ROOMY);
  const need = half >= BIG ? NEEDS.big : NEEDS.usual;
  return ([1, -1] as const).map((way) =>
    Array.from({ length: count }, (_, i): Column => {
      const usual = offsetOf(lane, i);
      // A little to the side there may be room.
      const [low, high] = both ? [firstOf(lane) + 0.95, half - 0.95] : [0.9 - half, half - 0.9];
      let best: Column = { offset: usual, room: roomAt(way * usual) };
      for (const aside of [-0.2, 0.2, -0.4, 0.4, -0.6, 0.6, -0.8]) {
        if (best.room >= need) break;
        const offset = Math.min(high, Math.max(low, usual + aside));
        const room = roomAt(way * offset);
        if (room > best.room + 0.02) best = { offset, room };
      }
      return best;
    }),
  ) as Lane["columns"];
}

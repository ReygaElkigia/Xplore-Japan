import { DEEPER } from "./bays";
import { hypot, ramp } from "./shapes";

/**
 * Nobody leaves a heap of earth in front of a shop. But the official terrain is full of them: its points are far
 * apart and some are wrong, and where a hill climbs from one street to the next, it does so right through the yards.
 * It also runs up or down to houses that stand lower or higher on their other side, and where somebody was building
 * when it was measured, there is a pit. Here the open land of a town is about as high as the street that leads there,
 * and the land at a house and below it as high as what lies in front of it. What is left of the climb hides in the
 * middle of the houses.
 */
export interface Plots {
  /** How many nodes there are in a row, and metres from one to the next to the east and north. */
  wide: number;
  cellX: number;
  cellY: number;
  /** Heights of the streets, NaN where there is none. */
  streets: Float32Array;
  /** Numbers of the houses, 0 for open land. */
  houses: Uint16Array;
  /** Whether the house with such a number has three floors or more. */
  tall: boolean[];
  /** From 0 to 1, how much the land around each node is that of a town. */
  town: Float32Array;
  /** The same for how much it may change at all, as what lies at water or a railway does not. */
  free: Float32Array;
}

/** A way through a house counts that many times as long. */
const THROUGH = 4;
/** Metres along the ground up to which land follows a street in full, and from which on not at all. */
const FOLLOWS = 8;
const LEAVES = 20;
/** The land below a house follows what lies in front of it up to a fourth of this. */
const BELOW = 56;
/** By how much land may differ from what it follows: right beside it, and for each metre further away. */
const KERB = 0.06;
const LEAN = 0.07;
/** A low house may stand so much lower than the street at most, or one would only see its roof. */
const SUNK = 2.5;
/** Distances are sorted in steps of so many metres. */
const STEP = 0.5;
/** In a block, land may be so many metres lower or higher than the streets around it, and more by so many times what those differ among each other. */
const PIT = 0.4;
const DIFFER = 3;
/** Streets count as around a node up to so many nodes away. */
const AROUND = 24;

/** Brings the land of a town to the heights of its streets. */
export function levelPlots(land: Float32Array, { wide, cellX, cellY, streets, houses, tall, town, free }: Plots): void {
  const rows = land.length / wide;
  /** In the 3D data, the walls of a house begin where the land below it is lowest. */
  const feet = new Float32Array(tall.length).fill(Infinity);
  houses.forEach((house, at) => house && land[at] < feet[house] && (feet[house] = land[at]));
  /** For the nodes at houses, from where to where the land may be: no wall may hang in the air, and no low house sink. */
  const [least, most] = [new Float32Array(land.length).fill(-Infinity), new Float32Array(land.length).fill(Infinity)];
  const beside = new Uint8Array(land.length);
  for (let j = 2; j < rows - 2; j++)
    for (let i = 2; i < wide - 2; i++) {
      const house = houses[j * wide + i];
      if (!house) continue;
      for (let b = -2; b <= 2; b++)
        for (let a = -2; a <= 2; a++) {
          const at = (j + b) * wide + i + a;
          beside[at] = 1;
          if (Math.max(Math.abs(a), Math.abs(b)) < 2) least[at] = Math.max(least[at], feet[house] - DEEPER);
          if (!tall[house]) most[at] = Math.min(most[at], feet[house] + SUNK);
        }
    }

  const { mean, off, share: paved } = heightsAround(streets, wide);
  const built = around(Float32Array.from(houses, Math.sign), wide);
  for (let at = 0; at < land.length; at++) {
    // Blocks are where streets are near, and houses on some of the land between them. A small square in the middle of streets is like one.
    const much = free[at] * ramp(0.002, 0.018, paved[at]) * Math.max(ramp(0.1, 0.25, built[at] / (1 - paved[at])), ramp(0.22, 0.34, paved[at]));
    if (!much) continue;
    const may = PIT + DIFFER * off[at];
    land[at] += (Math.min(Math.max(mean[at] + may, least[at]), Math.max(Math.min(mean[at] - may, most[at]), land[at])) - land[at]) * much;
  }

  const follow = (of: Float32Array, reach: number, share: (at: number, far: number) => number) => {
    const { far, from } = nearest(of, reach, houses, wide, cellX, cellY);
    for (let at = 0; at < land.length; at++) {
      const first = from[at];
      if (first < 0 || !town[at]) continue;
      const off = KERB + LEAN * hypot(((at % wide) - (first % wide)) * cellX, (Math.floor(at / wide) - Math.floor(first / wide)) * cellY);
      const [low, high] = [Math.min(of[first] - off, most[at]), Math.max(of[first] + off, least[at])];
      land[at] += (Math.min(high, Math.max(low, land[at])) - land[at]) * town[at] * share(at, far[at]);
    }
  };
  follow(streets, LEAVES, (_, far) => 1 - ramp(FOLLOWS, LEAVES, far));
  follow(land.map((height, at) => (beside[at] || !town[at] ? streets[at] : height)), BELOW, (at) => beside[at]);
}

/** What the heights around each node are on average, by how much they differ from that, and the share of nodes with one. The nearer ones count more. */
function heightsAround(heights: Float32Array, wide: number): { mean: Float32Array; off: Float32Array; share: Float32Array } {
  const some = heights.find((height) => !Number.isNaN(height)) ?? 0;
  const over = heights.map((height) => (Number.isNaN(height) ? 0 : height - some));
  const share = around(heights.map((height) => (Number.isNaN(height) ? 0 : 1)), wide);
  const [mean, squares] = [around(over, wide), around(over.map((height) => height * height), wide)];
  const off = squares.map((square, at) => Math.sqrt(Math.max(0, square / share[at] - (mean[at] / share[at]) ** 2)));
  return { mean: mean.map((sum, at) => some + sum / share[at]), off, share };
}

/** The average of what lies up to `AROUND` nodes around each one. The nearer ones count more, as it is taken twice, each time over half of that way. */
function around(values: Float32Array, wide: number): Float32Array {
  const reach = AROUND / 2;
  const line = new Float64Array(Math.max(wide, values.length / wide) + 1);
  for (let twice = 0; twice < 2; twice++)
    for (const [step, next, many] of [[1, wide, wide], [wide, 1, values.length / wide]]) {
      const out = new Float32Array(values.length);
      for (let first = 0; first < values.length / many; first++) {
        for (let i = 0; i < many; i++) line[i + 1] = line[i] + values[first * next + i * step];
        for (let i = 0; i < many; i++) out[first * next + i * step] = (line[Math.min(many, i + reach + 1)] - line[Math.max(0, i - reach)]) / (2 * reach + 1);
      }
      values = out;
    }
  return values;
}

/** For each node how far it is along the ground to the nearest one with a height, up to some metres, and which one that is. */
function nearest(heights: Float32Array, reach: number, houses: Uint16Array, wide: number, cellX: number, cellY: number): { far: Float32Array; from: Int32Array } {
  const far = new Float32Array(heights.length).fill(Infinity);
  const from = new Int32Array(heights.length).fill(-1);
  const lists: number[][] = Array.from({ length: reach / STEP + 1 }, () => []);
  for (let at = 0; at < heights.length; at++) {
    if (Number.isNaN(heights[at])) continue;
    far[at] = 0;
    from[at] = at;
    lists[0].push(at);
  }
  const across = hypot(cellX, cellY);
  const [steps, metres] = [[1, -1, wide, -wide, wide + 1, wide - 1, 1 - wide, -wide - 1], [cellX, cellX, cellY, cellY, across, across, across, across]];
  for (const list of lists)
    for (const at of list) {
      const column = at % wide;
      if (!column || column === wide - 1 || at < wide || at >= heights.length - wide) continue;
      for (let k = 0; k < 8; k++) {
        const to = at + steps[k];
        const way = far[at] + metres[k] * (houses[to] ? THROUGH : 1);
        if (way >= far[to] || way > reach) continue;
        far[to] = way;
        from[to] = from[at];
        lists[Math.floor(way / STEP)].push(to);
      }
    }
  return { far, from };
}

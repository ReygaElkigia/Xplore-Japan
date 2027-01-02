import type { Carving, Plot } from "./carving";
import type { P2 } from "./mesh";
import { type Box, hypot } from "./shapes";
import { NEAR } from "./ways";

/**
 * Houses on a slope. In the 3D data, walls begin where the land below a house is lowest. Behind some of them it climbs
 * up to the roof, and where a street was made level, see plots.ts, it may lie even higher. One would see nothing but a
 * roof on the ground. Such houses get higher walls here, while their feet stay where they are.
 */

/** So many metres of each wall should show. The walls of sheds and steps are lower by themselves, and do not count. */
const SHOWN = 2.8;
const LEAST = 2.4;
/** The land has to climb so many metres over the foot of a house before somebody looks closer, and lie so many over it at a wall. */
const CLIMBS = 0.9;
const DEEP = 0.8;
/** A wall lacks something from so many metres on, and so much of all walls have to. */
const LACKS = 0.4;
const SHARE = 0.15;
/** Metres around a house in which the land may climb, and from one spot along a wall to the next. */
const AROUND = 12;
const EVERY = 3;

/** The corners of a house and the middles of its sides, and the same some metres further out. */
const ringOf = ([west, south, east, north]: Box): P2[] =>
  [0, AROUND].flatMap((far) => [-1, 0, 1].flatMap((x) => [-1, 0, 1].filter((y) => x || y).map((y): P2 => [(west + east + x * (east - west)) / 2 + x * far, (south + north + y * (north - south)) / 2 + y * far])));
const RING = ringOf([0, 0, 0, 0]).length;

/** Finds such houses in a file, and how many metres each of them has to grow. `land` tells how high some spots are, as measured or as `made` for the game. */
export async function sunkAmong(houses: Map<number, Plot>, pieces: Carving[], [x, y]: P2, land: (spots: P2[], made: boolean) => Promise<number[]>): Promise<Map<number, number>> {
  const all = [...houses];
  const measured = await land(all.flatMap(([, { box }]) => ringOf(box)), false);
  // Most places are level, and that is it.
  const climbs = all.filter(([, { low }], i) => Math.max(...measured.slice(i * RING, (i + 1) * RING)) > low + CLIMBS);
  // All houses of a file wait for the land, so further away it will do as it was measured.
  const isNear = ([, { box: [west, south, east, north] }]: [number, Plot]) => hypot((west + east) / 2 - x, (south + north) / 2 - y) < NEAR;
  const grow = new Map<number, number>();
  for (const made of [true, false]) {
    const some = new Map(climbs.filter((house) => isNear(house) === made));
    const feet = some.size ? pieces.flatMap((piece) => [...piece.feet(some, EVERY)]) : [];
    const heights = feet.length ? await land(feet.map(({ at }) => at), made) : [];
    const lacking = new Map<number, number[]>();
    feet.forEach(({ owner, top }, i) => {
      const { low } = some.get(owner)!;
      const list = lacking.get(owner) ?? [];
      list.push(top - low > LEAST && heights[i] - low > DEEP ? Math.min(heights[i] - low, heights[i] + SHOWN - top) : 0);
      lacking.set(owner, list);
    });
    for (const [owner, list] of lacking) if (list.filter((metres) => metres > LACKS).length > SHARE * list.length) grow.set(owner, Math.max(...list));
  }
  return grow;
}

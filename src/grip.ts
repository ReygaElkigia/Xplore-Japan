import { FINGERS } from "./body-shape";
import type { FoodShape } from "./held-shapes";
import type { P2, P3 } from "./mesh";
import { type Pose, unit } from "./pose";
import { hypot } from "./shapes";
import { minus } from "./shell";

/** How the right hand holds something. */
export interface Hold {
  /** Where the origin of the thing is in the hand: metres towards the fingers, towards the thumb, and out of the back of the hand. */
  at: P3;
  /** Where fingers and thumb point, with the axes of the thing. */
  fingers: P3;
  thumb: P3;
  /** How far the four fingers are bent at their joints. */
  bends: P3[];
  /** Where the three bones of the thumb point in the hand, and its nail. */
  ways: [P3, P3, P3];
  nail: P3;
}

/** Where the bones of the hand are, half as thick as it is there. */
const PALM = 0.0125;
const TURN = Math.PI * 2;

/** From a spot beside a circle along its edge, on the side of the fingers or on that of the thumb: how steep that goes down. */
function along([x, z]: P2, [cx, cz]: P2, r: number, side: 1 | -1, before: number): number {
  const [dx, dz] = [cx - x, cz - z];
  const way = Math.atan2(-dz, dx) - side * Math.asin(Math.min(1, r / hypot(dx, dz)));
  // Always goes on around, and not back.
  return way + Math.round((before + 0.7 - way) / TURN) * TURN;
}

/**
 * Closes the hand around a pole along the thumb with this radius. `x` is how far from the wrist it lies in the palm,
 * `lean` how far from straight across it, and `yaw` how far the hand goes around the pole to the left, in radians.
 */
export function around(r: number, x: number, lean = 0, yaw = 0.5, upsideDown = false): Hold {
  const middle: P2 = [x, -(PALM + r)];
  const bends = FINGERS.slice(1).map(({ joints, radii }): P3 => {
    let at: P2 = [joints[0][0], joints[0][2]];
    let before = 0;
    return [0, 1, 2].map((k) => {
      const long = hypot(joints[k + 1][0] - joints[k][0], joints[k + 1][1] - joints[k][1]);
      const way = Math.max(before, along(at, middle, r + radii[k + 1] + 0.0004, 1, before));
      at = [at[0] + Math.cos(way) * long, at[1] - Math.sin(way) * long];
      const bend = Math.min([1.6, 1.9, 1.3][k], way - before);
      before += bend;
      return bend;
    }) as P3;
  });
  const [{ joints, radii }] = FINGERS;
  let at: P2 = [joints[0][0], joints[0][2]];
  let before = 0.4;
  // It also goes a little up along the pole.
  const ways = [0.5, 0.3, 0.16].map((up, k): P3 => {
    const long = hypot(...minus(joints[k + 1], joints[k])) * Math.cos(up);
    const way = along(at, middle, r + radii[k + 1] + 0.0004, -1, before);
    at = [at[0] + Math.cos(way) * long, at[1] - Math.sin(way) * long];
    before = way - 0.7;
    return [Math.cos(way) * Math.cos(up), Math.sin(up), -Math.sin(way) * Math.cos(up)];
  }) as Hold["ways"];
  const [c, s, top] = [Math.cos(yaw), Math.sin(yaw), upsideDown ? -1 : 1];
  const [far, high] = [Math.cos(lean), Math.sin(lean)];
  return { at: [middle[0], 0, middle[1]], fingers: [c * far, s * far, high * top], thumb: [-c * high, -s * high, far * top], bends, ways, nail: [-0.7, 0.3, -0.65] };
}

const every = (bend: P3): P3[] => [bend, bend, bend, bend];
/** Something flat stands between the thumb and the fingers, `thick` metres, with its middle so far from the palm and up from the hand. */
const pinched = (thick: number, far: number, up = 0.03): Hold => {
  const x = 0.094 - thick / 2;
  return {
    at: [x, up, -far],
    fingers: [0.92, 0.39, 0],
    thumb: [0, 0, 1],
    bends: [[1.32, 0.2, 0.12], [1.36, 0.2, 0.12], [1.34, 0.24, 0.16], [1.26, 0.32, 0.24]],
    ways: [unit([(x - thick / 2 - 0.0125 - 0.02) / 0.047, 0.1, -0.95]), unit([0.02, 0, -1]), unit([0.12, 0, -1])],
    nail: [-1, 0.1, 0],
  };
};

const HOLDS: Record<string, Hold> = {
  umbrella: around(0.0113, 0.072, 0.12),
  // Its light comes out below the hand.
  torch: around(0.0131, 0.074, 0.15, -0.35, true),
  // It leans on the fingers behind it, which hold its left edge. The thumb is at the right one.
  phone: {
    at: [0.096, 0.012, -PALM - 0.0052],
    fingers: [0, 1, 0],
    thumb: [0, 0, 1],
    bends: [[0.02, 1.3, 1.0], [0, 1.2, 1.05], [0.02, 1.3, 1.0], [0.3, 0.9, 0.8]],
    ways: [unit([0.68, 0.56, -0.42]), unit([0.42, 0.9, -0.16]), unit([0.3, 0.95, 0.06])],
    nail: [-0.4, 0.2, -0.9],
  },
  bottle: around(0.0328, 0.062, 0.06),
  can: around(0.03, 0.063, 0.06),
  cup: around(0.0372, 0.06, 0.06),
  cone: around(0.0185, 0.07, 0.1),
  skewer: around(0.003, 0.08, 0.15),
  riceball: pinched(0.034, 0.072),
  sandwich: pinched(0.032, 0.078, 0.02),
  bun: pinched(0.044, 0.07, 0.04),
  fish: pinched(0.036, 0.055, 0.05),
  // On the flat hand.
  boat: { at: [0.085, 0.002, -PALM - 0.002], fingers: [0.94, 0.34, 0], thumb: [0.34, -0.94, 0], bends: every([0.12, 0.2, 0.16]), ways: [unit([0.62, 0.74, -0.25]), unit([0.75, 0.64, -0.15]), unit([0.85, 0.52, -0.05])], nail: [-0.4, 0.5, 0.76] },
};
export const holdOf = (id: string, shape?: FoodShape) => HOLDS[shape ?? id];

/** What a grip asks of the arm in a moment. */
export interface Grip {
  hold: Hold;
  /** Where the thing is, seen from the eyes: x ahead, y to the left and z up. */
  thing: Pose;
  /** 0 for an arm that hangs down or swings, 1 for one that holds the thing there. */
  share: number;
}

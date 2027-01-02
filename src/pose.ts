import type { P3 } from "./mesh";
import { hypot } from "./shapes";
import { cross, minus } from "./shell";

/** A turn and a shift: three rows of four numbers. */
export type Pose = number[];
export const X: P3 = [1, 0, 0];
export const Y: P3 = [0, 1, 0];
export const Z: P3 = [0, 0, 1];
export const REST: Pose = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

export const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const unit = ([x, y, z]: P3): P3 => {
  const l = hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
export const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const plus = (a: P3, b: P3, k = 1): P3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const between = (a: P3, b: P3, t: number): P3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
/** What is left of a way when one takes away the part that goes along `other`. */
export const beside = (way: P3, other: P3): P3 => unit(plus(way, other, -dot(way, other)));

export const moved = (m: Pose, [x, y, z]: P3): P3 => [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]];
export const column = (m: Pose, i: number): P3 => [m[i], m[4 + i], m[8 + i]];
/** The same turn, but `to` is where the origin goes. */
export const put = (m: Pose, [x, y, z]: P3): Pose => [m[0], m[1], m[2], x, m[4], m[5], m[6], y, m[8], m[9], m[10], z];

/** First `b`, then `a`. */
export function both(a: Pose, b: Pose): Pose {
  const m: Pose = [];
  for (let r = 0; r < 12; r += 4) for (let c = 0; c < 4; c++) m.push(a[r] * b[c] + a[r + 1] * b[c + 4] + a[r + 2] * b[c + 8] + (c === 3 ? a[r + 3] : 0));
  return m;
}
export function back(m: Pose): Pose {
  const at = column(m, 3);
  return [0, 1, 2].flatMap((i) => [...column(m, i), -dot(column(m, i), at)]);
}
/** What hangs on `parent`, turned around a joint of the model. */
export function turn(parent: Pose, joint: P3, [x, y, z]: P3, angle: number): Pose {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const d = 1 - c;
  const m: Pose = [d * x * x + c, d * x * y - s * z, d * x * z + s * y, 0, d * x * y + s * z, d * y * y + c, d * y * z - s * x, 0, d * x * z - s * y, d * y * z + s * x, d * z * z + c, 0];
  for (let r = 0; r < 3; r++) m[r * 4 + 3] = joint[r] - (m[r * 4] * joint[0] + m[r * 4 + 1] * joint[1] + m[r * 4 + 2] * joint[2]);
  return both(parent, m);
}
/** The same for the other side of the body. */
export const mirrored = (m: Pose): Pose => [m[0], -m[1], m[2], m[3], -m[4], m[5], -m[6], -m[7], m[8], -m[9], m[10], m[11]];
/** Takes what is at `from` in the model to `to`, with these ways ahead, to the left and up. */
export function placed(from: P3, to: P3, ahead: P3, left: P3, up: P3): Pose {
  const m: Pose = [];
  for (let r = 0; r < 3; r++) m.push(ahead[r], left[r], up[r], to[r] - (ahead[r] * from[0] + left[r] * from[1] + up[r] * from[2]));
  return m;
}
/** A bone that hangs down from `from` in the model, now from `a` to `b` with its front to `front`. */
export function hung(from: P3, a: P3, b: P3, front: P3): Pose {
  const up = unit(minus(a, b));
  const ahead = beside(front, up);
  return placed(from, a, ahead, cross(up, ahead), up);
}
/** A bone from `from` in the model that points along `way` with its top to `up`, now at `to` with these ways. */
export function aimed(from: P3, way: P3, up: P3, to: P3, wayNow: P3, upNow: P3): Pose {
  const [u, v] = [beside(up, way), beside(upNow, wayNow)];
  const turned = both(placed([0, 0, 0], [0, 0, 0], wayNow, v, cross(wayNow, v)), back(placed([0, 0, 0], [0, 0, 0], way, u, cross(way, u))));
  return put(turned, minus(to, moved(turned, from)));
}
/** Somewhere between two poses that are not too far from each other. */
export function blend(a: Pose, b: Pose, t: number): Pose {
  const x = unit(between(column(a, 0), column(b, 0), t));
  const y = beside(between(column(a, 1), column(b, 1), t), x);
  return put(placed([0, 0, 0], [0, 0, 0], x, y, cross(x, y)), between(column(a, 3), column(b, 3), t));
}

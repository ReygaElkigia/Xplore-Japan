/**
 * Traffic lights. Every junction runs through the same steps, each with a start of its own: first
 * one direction has green, then the other. At a scramble all cars wait after that, and people cross
 * in all directions at once. The lamps are drawn by a shader (see `SIGNAL`), and cars and people ask
 * here, so all of them have to agree.
 */

/** All in seconds. */
interface Plan {
  cycle: number;
  /** For the cars of each direction. */
  green: number;
  /** When the other direction gets its green. */
  other: number;
  /** When people get theirs, to walk over the road of the first direction and over that of the other. */
  people: [number, number];
  /** From then on, people may start to cross up to the first, and should be over by the second. The cars go again at the third. */
  walk: number;
  blink: number;
  clear: number;
}
const YELLOW = 3;
const USUAL: Plan = { cycle: 50, green: 19, other: 25, people: [25, 0], walk: 11, blink: 18, clear: 23 };
const SCRAMBLE: Plan = { cycle: 90, green: 20, other: 25, people: [54, 54], walk: 19, blink: 28, clear: 34 };
export const { cycle: CYCLE } = USUAL;

/** Lamps by number, as the shader knows them. */
export const Lamp = { green: 0, yellow: 1, red: 2, walk: 3, stop: 4 } as const;

export interface Signal {
  /** 0 for the main road and 1 for the one across. */
  group: 0 | 1;
  /** When the steps begin here, as a share of the whole. */
  offset: number;
  /** People cross in all directions at once. */
  scramble?: boolean;
}
const planOf = ({ scramble }: Signal) => (scramble ? SCRAMBLE : USUAL);

/** What to give a lamp as its extra number. */
export const lampCode = (lamp: number, { group, offset, scramble }: Signal) => lamp + 8 * group + (scramble ? 16 : 0) + Math.min(0.99, offset);

/** Seconds since a step of the plan began here. */
const since = (signal: Signal, start: number, time: number): number => {
  const { cycle } = planOf(signal);
  return ((((time - start) / cycle - signal.offset) % 1) + 1) % 1 * cycle;
};

export function carsSee(signal: Signal, time: number): "green" | "yellow" | "red" {
  const { green, other } = planOf(signal);
  const t = since(signal, other * signal.group, time);
  return t < green ? "green" : t < green + YELLOW ? "yellow" : "red";
}

/** Seconds since people got their green to walk over the road with this signal. */
export const walksSince = (signal: Signal, time: number): number => since(signal, planOf(signal).people[signal.group], time);
/** Seconds that are left to do so, 0 while its cars go. */
export function walkTime(signal: Signal, time: number): number {
  const { walk, blink } = planOf(signal);
  const t = walksSince(signal, time);
  return t < walk ? blink - t : 0;
}
/** Seconds that are left before the cars go again. */
export const clearIn = (signal: Signal, time: number): number => planOf(signal).clear - walksSince(signal, time);

const both = (pick: (plan: Plan) => number) => `(all_ ? ${[SCRAMBLE, USUAL].map((plan) => pick(plan).toFixed(1)).join(" : ")})`;
export const SIGNAL = /* glsl */ `
// 1 when the lamp with this number is on. See signals.ts.
float lampOn(float code) {
  float whole = floor(code), which = mod(whole, 8.0);
  bool second = mod(whole, 16.0) > 7.5, all_ = whole > 15.5;
  float cycle = ${both((p) => p.cycle)}, green = ${both((p) => p.green)}, walk = ${both((p) => p.walk)}, blink = ${both((p) => p.blink)};
  float start = which < 2.5 ? (second ? ${both((p) => p.other)} : 0.0) : second ? ${both((p) => p.people[1])} : ${both((p) => p.people[0])};
  float t = fract((czm_xTime - start) / cycle - fract(code)) * cycle;
  if (which < 0.5) return step(t, green);
  if (which < 1.5) return step(green, t) * step(t, green + ${YELLOW}.0);
  if (which < 2.5) return step(green + ${YELLOW}.0, t);
  if (which < 3.5) return step(t, walk) + step(walk, t) * step(t, blink) * step(0.5, fract(t * 1.6));
  return step(blink, t);
}
`;

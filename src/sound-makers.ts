/**
 * Sounds that are worked out number by number: the wind, a few animals, and signals. All others are recordings, see
 * recordings.ts. Each is made once, in sound.worker.ts.
 */
/** Numbers for each second. */
export const RATE = 24_000;
const TAU = Math.PI * 2;
type P2 = readonly [number, number];

let seed = 1;
/** From 0 to 1, and always the same row of them. */
const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
const noise = () => random() * 2 - 1;
const between = (a: number, b: number) => a + (b - a) * random();
const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
/** Fades away, by about two thirds within so many seconds. */
const fades = (t: number, seconds: number) => Math.exp(-t / seconds);
/** Swells up and down again, between 0 and `long`. */
const swell = (t: number, long: number) => (t > 0 && t < long ? Math.sin((Math.PI * t) / long) : 0);

// ---- Filters
type Filter = (x: number) => number;
function filter(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): Filter {
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    return y;
  };
}
const angles = (f: number, q: number): P2 => [Math.cos((TAU * f) / RATE), Math.sin((TAU * f) / RATE) / (2 * q)];
/** Only what is below or around so many Hz. */
function low(f: number, q = 0.7): Filter {
  const [c, a] = angles(f, q);
  return filter((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + a, -2 * c, 1 - a);
}
function band(f: number, q = 1): Filter {
  const [c, a] = angles(f, q);
  return filter(a, 0, -a, 1 + a, -2 * c, 1 - a);
}
/** Noise that has as much of the low as of the high, as in nature. */
function pink(): () => number {
  const [a, b, c] = [low(180), low(1_100), low(5_200)];
  return () => {
    const x = noise();
    return 2.2 * a(x) + 1.0 * b(x) + 0.45 * c(x) + 0.16 * x;
  };
}

// ---- Building blocks
const silence = (seconds: number) => new Float32Array(Math.round(seconds * RATE));
/** Adds a short sound at a moment. What goes over the end comes in again at the start. */
function put(out: Float32Array<ArrayBuffer>, at: number, long: number, sound: (t: number) => number): void {
  const [from, many] = [Math.round(at * RATE), Math.round(long * RATE)];
  for (let i = 0; i < many; i++) out[(from + i) % out.length] += sound(i / RATE);
}
/** A sound that goes round: its end fades over into its start. */
function round(seconds: number, sound: (t: number) => number): Float32Array<ArrayBuffer> {
  const [many, fade] = [Math.round(seconds * RATE), Math.round(0.4 * RATE)];
  const all = Float32Array.from({ length: many + fade }, (_, i) => sound(i / RATE));
  for (let i = 0; i < fade; i++) all[i] = all[i] * Math.sqrt(i / fade) + all[many + i] * Math.sqrt(1 - i / fade);
  return all.slice(0, many);
}
/** A tone whose height follows a line of points: seconds and Hz. */
function glide(points: P2[]): (t: number) => number {
  let phase = 0;
  return (t) => {
    const i = Math.max(1, points.findIndex(([at]) => at >= t));
    const [[a, f], [b, g]] = [points[i - 1], points[i]];
    phase += (TAU * (f + (g - f) * clamp((t - a) / (b - a)))) / RATE;
    return Math.sin(phase);
  };
}

/** The same sound with its loudest moment at `peak`. */
function level(out: Float32Array<ArrayBuffer>, peak: number): Float32Array<ArrayBuffer> {
  const most = out.reduce((a, v) => Math.max(a, Math.abs(v)), 1e-6);
  return out.map((v) => (v * peak) / most);
}
/** Of what is heard once, the last moment always fades to nothing. */
function done(out: Float32Array<ArrayBuffer>, peak: number): Float32Array<ArrayBuffer> {
  const fade = Math.min(out.length, 0.02 * RATE);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  return level(out, peak);
}

// ---- What goes on all the time
const air = () => level(round(7, pink()), 0.8);

/** Two kinds of cicadas in the trees: one that sizzles without an end, and one that calls min-min-min. */
function cicadas(): Float32Array<ArrayBuffer> {
  const [sizzle, sharp] = [band(5_100, 2.2), band(6_900, 3)];
  const out = round(12, (t) => {
    const beat = 0.62 + 0.38 * Math.sin(TAU * 118 * t);
    const x = noise();
    return (0.5 * sizzle(x) + 0.25 * sharp(x)) * beat * (0.75 + 0.25 * Math.sin((TAU * 2 * t) / 12));
  });
  for (const [from, loud, height] of [[0.6, 0.34, 3_650], [6.4, 0.22, 3_420]]) {
    for (let n = 0; n < 11; n++) {
      const last = n === 10;
      const long = last ? 1.1 : 0.29;
      put(out, from + n * 0.33, long, (t) => {
        const buzz = 0.55 + 0.45 * Math.sin(TAU * 172 * t);
        const f = height * (last ? 1 - 0.05 * t : 1 + 0.012 * Math.sin((TAU * t) / 0.29));
        return loud * buzz * swell(t, long) ** 0.6 * (Math.sin(TAU * f * t) + 0.4 * Math.sin(TAU * f * 1.047 * t) + 0.3 * Math.sin(TAU * f * 0.95 * t)) * 0.6;
      });
    }
  }
  return level(out, 0.7);
}

// ---- What is heard once
/** Pedestrian lights sing like birds while they are green: over one road it is a chick, over the other a cuckoo. */
function chick(): Float32Array<ArrayBuffer> {
  const out = silence(0.42);
  for (const at of [0, 0.17]) {
    const tone = glide([[0, 2_050], [0.05, 3_250], [0.12, 2_250]]);
    put(out, at, 0.12, (t) => tone(t) * swell(t, 0.12));
  }
  return done(out, 0.5);
}
function cuckoo(): Float32Array<ArrayBuffer> {
  const out = silence(0.75);
  for (const [at, f, long] of [[0, 1_109, 0.17], [0.27, 880, 0.34]]) put(out, at, long, (t) => (Math.sin(TAU * f * t) + 0.12 * Math.sin(TAU * 2 * f * t)) * clamp(t / 0.02) * clamp((long - t) / 0.09));
  return done(out, 0.5);
}
/** Sparrows, a few short calls. */
function sparrow(): Float32Array<ArrayBuffer> {
  const out = silence(1.1);
  let at = 0;
  for (let n = Math.round(between(2, 5)); n > 0; n--) {
    const [f, long] = [between(3_700, 5_000), between(0.05, 0.09)];
    const tone = glide([[0, f * 0.85], [long * 0.35, f * 1.18], [long, f * 0.72]]);
    put(out, at, long, (t) => tone(t) * swell(t, long));
    at += long + between(0.05, 0.16);
  }
  return done(out, 0.4);
}
/** Evening cicadas, at dusk in summer: kanakanakana. */
function dusk(): Float32Array<ArrayBuffer> {
  const out = silence(4.2);
  let at = 0;
  for (let n = 0; n < 34; n++) {
    const k = n / 33;
    const f = 4_150 - 520 * k;
    put(out, at, 0.085, (t) => (1 - 0.7 * k) * clamp((n + 2) / 9) * swell(t, 0.085) * (Math.sin(TAU * f * t) + 0.25 * Math.sin(TAU * f * 1.5 * t)));
    at += 0.094 + 0.05 * k;
  }
  return done(out, 0.4);
}
/** Two soft bells at the end of a trip. */
function arrives(): Float32Array<ArrayBuffer> {
  const out = silence(3.6);
  for (const [at, f, loud] of [[0, 659.3, 0.8], [0.36, 880, 1]])
    for (const [times, own, long] of [[1, 1, 0.9], [2.76, 0.16, 0.28], [5.4, 0.06, 0.12]]) put(out, at, 3.2, (t) => loud * own * Math.sin(TAU * f * times * t) * fades(t, long) * clamp(t / 0.004));
  return done(out, 0.5);
}

const ALL = { air, cicadas, chick, cuckoo, sparrow, dusk, arrives };
export type MadeName = keyof typeof ALL;
/** How many there are of what is heard often, so that no two sound the same. */
const MANY: Partial<Record<MadeName, number>> = { sparrow: 5 };

/** Makes one sound by its name. */
export function make(name: MadeName): Float32Array<ArrayBuffer>[] {
  // The same numbers every time, whatever was made before.
  seed = [...name].reduce((n, sign) => (n * 31 + sign.charCodeAt(0)) % 2_147_483_646, 7) + 1;
  return Array.from({ length: MANY[name] ?? 1 }, ALL[name]);
}

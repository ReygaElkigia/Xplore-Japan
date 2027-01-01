/**
 * All sounds, worked out number by number: none of them is a recording. Each is made once, in sound.worker.ts.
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
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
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
/** Only what is below, above or around so many Hz. */
function low(f: number, q = 0.7): Filter {
  const [c, a] = angles(f, q);
  return filter((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + a, -2 * c, 1 - a);
}
function high(f: number, q = 0.7): Filter {
  const [c, a] = angles(f, q);
  return filter((1 + c) / 2, -1 - c, (1 + c) / 2, 1 + a, -2 * c, 1 - a);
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
function glide(points: P2[], shape: (phase: number) => number = Math.sin): (t: number) => number {
  let phase = 0;
  return (t) => {
    const i = Math.max(1, points.findIndex(([at]) => at >= t));
    const [[a, f], [b, g]] = [points[i - 1], points[i]];
    phase += (TAU * (f + (g - f) * clamp((t - a) / (b - a)))) / RATE;
    return shape(phase);
  };
}
/** Something hard that is struck: a few tones that fade, the high ones first. */
function struck(tones: number[], long: number): (t: number) => number {
  const parts = tones.map((f, i) => ({ f: TAU * f * between(0.985, 1.015), loud: between(0.6, 1) / (1 + i * 0.45), long: long / (1 + i * 0.6), from: random() * TAU }));
  return (t) => parts.reduce((sum, p) => sum + p.loud * Math.sin(p.f * t + p.from) * fades(t, p.long), 0) * clamp(t / 0.0004);
}
/** Noise of a certain height that fades. */
function puff(f: number, q: number, long: number): (t: number) => number {
  const own = band(f, q);
  return (t) => own(noise()) * fades(t, long) * clamp(t / 0.0006);
}

/** The same sound with its loudest moment at `peak`. */
function level(out: Float32Array<ArrayBuffer>, peak: number): Float32Array<ArrayBuffer> {
  const most = out.reduce((a, v) => Math.max(a, Math.abs(v)), 1e-6);
  return out.map((v) => (v * peak) / most);
}
/** Of effects, the last moment always fades to nothing. */
function done(out: Float32Array<ArrayBuffer>, peak = 0.9): Float32Array<ArrayBuffer> {
  const fade = Math.min(out.length, 0.02 * RATE);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  return level(out, peak);
}

// ---- What goes on all the time -----------------------------------------------------------------

/** Many people who talk at some distance: none of them can be understood. */
function voices(): Float32Array<ArrayBuffer> {
  const out = silence(9);
  /** The tones that make a, i, u, e and o. */
  const VOWELS = [[750, 1_200, 2_600], [310, 2_250, 3_000], [340, 1_250, 2_300], [480, 1_900, 2_550], [480, 860, 2_450]];
  for (let one = 0; one < 15; one++) {
    const man = one % 2 === 0;
    const [height, size, loud] = [man ? between(100, 138) : between(185, 245), man ? 1 : 1.16, between(0.35, 1)];
    const far = low(between(1_300, 3_400));
    let at = random() * 3;
    while (at < 9) {
      // One sentence, whose tone falls towards its end.
      const syllables = Math.round(between(4, 13));
      for (let n = 0; n < syllables; n++) {
        const long = between(0.1, 0.19) * (n === syllables - 1 ? 1.7 : 1);
        const [a, b, c] = pick(VOWELS).map((f, i) => band(f * size, [5, 8, 9][i]));
        const f0 = height * (1.16 - (0.3 * n) / syllables) * between(0.95, 1.06);
        const hiss = random() < 0.5 ? band(between(2_400, 5_200), 1.2) : undefined;
        let phase = random();
        put(out, at, long + 0.03, (t) => {
          phase = (phase + f0 / RATE) % 1;
          const cords = (phase < 0.42 ? Math.sin((Math.PI * phase) / 0.42) : 0) - 0.27;
          const sung = (a(cords) + 0.62 * b(cords) + 0.32 * c(cords)) * swell(t - 0.012, long) ** 0.7;
          return loud * far(sung + (hiss ? 0.09 * hiss(noise()) * swell(t, 0.055) : 0));
        });
        at += long * 0.92;
      }
      at += between(0.25, 2.2);
    }
  }
  return level(out, 0.8);
}

function rain(): Float32Array<ArrayBuffer> {
  const [wash, air] = [high(1_300), pink()];
  const out = round(6, () => 0.16 * wash(air()));
  // Drops on stone, most of them far away.
  for (let i = 0; i < 5_200; i++) put(out, random() * 6, 0.012, ((loud, drop) => (t: number) => loud * drop(t))(0.9 * random() ** 7 + 0.05, puff(between(2_000, 7_500), 1.6, between(0.001, 0.004))));
  // Some fall into water.
  for (let i = 0; i < 260; i++) {
    const [f, loud] = [between(700, 1_900), 0.09 * random() ** 3 + 0.006];
    put(out, random() * 6, 0.05, (t) => loud * Math.sin(TAU * f * t * (1 + 6 * t)) * fades(t, 0.011) * clamp(t / 0.001));
  }
  return level(out, 0.8);
}
/** Drops on the film of an umbrella, right over one's head. */
function patter(): Float32Array<ArrayBuffer> {
  const out = silence(5);
  for (let i = 0; i < 1_500; i++) {
    const [f, loud] = [between(260, 780), random() ** 4 + 0.06];
    const [hit, long] = [puff(between(1_400, 4_200), 1.1, 0.0035), between(0.006, 0.016)];
    put(out, random() * 5, 0.07, (t) => loud * (0.62 * Math.sin(TAU * f * t * (1 - 1.8 * t)) * fades(t, long) + 0.9 * hit(t)));
  }
  return level(out, 0.85);
}

/** Traffic that one does not see: a deep rumble with a little hiss. */
function hum(): Float32Array<ArrayBuffer> {
  const [air, deep, hollow, rush] = [pink(), low(130), band(210, 0.8), band(780, 0.6)];
  return level(round(9, (t) => {
    const x = air();
    // It swells and sinks, in waves that fit into the loop.
    const wave = 0.8 + 0.13 * Math.sin((TAU * t) / 9 + 1) + 0.07 * Math.sin((TAU * 3 * t) / 9);
    return wave * (1.5 * deep(x) + 0.5 * hollow(x) + 0.11 * rush(x));
  }), 0.8);
}
/** For wind and cars, which live from what filters do to it. */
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
/** Crickets on autumn nights: a bell cricket, rin-rin, and others that chirp in between. */
function crickets(): Float32Array<ArrayBuffer> {
  const out = silence(10);
  for (const [height, loud, from, every] of [[4_250, 0.6, 0.2, 1.62], [4_050, 0.3, 0.9, 1.9], [3_760, 0.4, 0.5, 0.71], [3_300, 0.16, 0.1, 0.53]]) {
    const bell = every > 1;
    const many = Math.floor(10 / every);
    for (let n = 0; n < many; n++) {
      const long = bell ? 1.15 : 0.26;
      const own = loud * between(0.7, 1);
      put(out, from + (n * 10) / many, long, (t) => {
        const beat = bell ? 0.5 - 0.5 * Math.cos(TAU * 27 * t) : clamp(Math.sin(TAU * 15.4 * t) * 3);
        return own * beat * swell(t, long) ** 0.7 * (Math.sin(TAU * height * t) + 0.12 * Math.sin(TAU * height * 2.01 * t));
      });
    }
  }
  return level(out, 0.6);
}

const LOOPS = { hum, air, voices, rain, patter, cicadas, crickets };

// ---- What is heard once ------------------------------------------------------------------------

/** The heel comes down, and then the sole. */
function step(wet = 0): Float32Array<ArrayBuffer> {
  const out = silence(wet ? 0.36 : 0.24);
  const [deep, soft, click] = [between(78, 104), puff(between(330, 520), 0.9, 0.02), puff(between(1_700, 2_600), 1.2, 0.005)];
  put(out, 0, 0.12, (t) => 0.42 * Math.sin(TAU * deep * t) * fades(t, 0.02) + 1.5 * soft(t) + 0.55 * click(t));
  const [sole, scuff] = [puff(between(650, 1_000), 0.8, 0.026), band(between(2_600, 3_600), 0.8)];
  put(out, between(0.07, 0.095), 0.13, (t) => 0.62 * sole(t) + 0.1 * scuff(noise()) * swell(t, 0.075));
  if (wet) {
    const splash = band(between(2_400, 3_400), 0.55);
    put(out, 0.012, 0.32, (t) => 0.62 * wet * splash(noise()) * fades(t, 0.055) * clamp(t / 0.012));
    for (let i = 0; i < 7; i++) {
      const f = between(800, 2_200);
      put(out, between(0.03, 0.2), 0.05, (t) => 0.16 * wet * Math.sin(TAU * f * t * (1 + 5 * t)) * fades(t, 0.01));
    }
  }
  return done(out, 0.8);
}
/** Snow gives way with many small cracks. */
function crunch(): Float32Array<ArrayBuffer> {
  const out = silence(0.34);
  for (let i = 0; i < 46; i++) {
    const at = 0.22 * random() ** 1.4;
    const crack = puff(between(900, 4_300), 1.5, between(0.002, 0.008));
    const loud = between(0.25, 1) * (1 - at * 2.6);
    put(out, at, 0.05, (t) => loud * crack(t));
  }
  const press = band(520, 0.8);
  put(out, 0, 0.28, (t) => 0.4 * press(noise()) * swell(t, 0.26));
  return done(out, 0.8);
}

/** Coins that fall into a machine one after the other. */
function coins(): Float32Array<ArrayBuffer> {
  const out = silence(1);
  for (const [at, loud] of [[0, 1], [0.21, 0.85], [0.39, 0.9]]) {
    const metal = [between(3_900, 4_500), between(6_300, 7_000), between(8_600, 9_600), between(2_500, 2_900)];
    // Down the slot, with a few hits on its way.
    for (let n = 0; n < 4; n++) put(out, at + n * between(0.034, 0.05) + n * n * 0.004, 0.3, ((hit, own) => (t: number) => own * hit(t))(struck(metal, n === 3 ? 0.05 : 0.018), loud * [1, 0.5, 0.42, 0.72][n]));
  }
  return done(out, 0.7);
}
/** A button is pressed, something hums, and a bottle comes down: ga-kon. */
function machine(): Float32Array<ArrayBuffer> {
  const out = silence(1.5);
  put(out, 0, 0.09, (t) => 0.2 * Math.sin(TAU * 1_980 * t) * clamp(t / 0.004) * clamp((0.09 - t) / 0.01));
  const motor = band(240, 2);
  put(out, 0.16, 0.5, (t) => (0.16 * Math.sin(TAU * 118 * t) + 0.3 * motor(noise())) * swell(t, 0.5) ** 0.4);
  for (const [at, loud] of [[0.68, 0.6], [0.84, 1], [0.95, 0.35]]) {
    const [box, can, rattle] = [struck([74, 121, 186], 0.055), struck([640, 1_270, 2_150, 3_300], 0.03), puff(900, 0.6, 0.03)];
    put(out, at, 0.4, (t) => loud * (0.9 * box(t) + 0.28 * can(t) + 1.1 * rattle(t)));
  }
  return done(out);
}
/** A can opens. */
function canOpens(): Float32Array<ArrayBuffer> {
  const out = silence(0.8);
  const [ring, tear, gas] = [struck([2_900, 4_700, 6_900], 0.012), puff(3_300, 0.7, 0.02), high(3_200)];
  put(out, 0, 0.1, (t) => ring(t) + 1.2 * tear(t));
  put(out, 0.035, 0.6, (t) => 0.6 * gas(noise()) * fades(t, 0.1) * clamp(t / 0.004));
  put(out, 0.2, 0.1, ((hit) => (t: number) => 0.45 * hit(t))(struck([1_900, 3_600], 0.012)));
  return done(out, 0.7);
}
/** The ring under the cap of a bottle breaks. */
function capOpens(): Float32Array<ArrayBuffer> {
  const out = silence(0.6);
  for (let i = 0; i < 7; i++) put(out, 0.02 + i * between(0.018, 0.027), 0.05, ((crack, loud) => (t: number) => loud * crack(t))(puff(between(1_900, 3_800), 1.8, 0.005), between(0.5, 1)));
  const turn = band(1_500, 1.2);
  put(out, 0.22, 0.25, (t) => 0.16 * turn(noise()) * swell(t, 0.25));
  return done(out, 0.6);
}
function sip(): Float32Array<ArrayBuffer> {
  const out = silence(1.1);
  const [draw, wet] = [band(1_250, 1.3), band(2_700, 2)];
  put(out, 0, 0.4, (t) => (0.5 * draw(noise()) + 0.35 * wet(noise())) * swell(t, 0.4) * (0.6 + 0.4 * Math.sin(TAU * (19 + 24 * t) * t)));
  // Two gulps.
  for (const [at, f] of [[0.52, 165], [0.84, 150]]) {
    const gulp = glide([[0, f], [0.05, f * 0.8], [0.12, f * 1.9]]);
    put(out, at, 0.12, (t) => 0.75 * gulp(t) * swell(t, 0.12));
    put(out, at + 0.07, 0.03, ((hit) => (t: number) => 0.35 * hit(t))(puff(900, 1.4, 0.006)));
  }
  return done(out, 0.55);
}
function bite(): Float32Array<ArrayBuffer> {
  const out = silence(1.3);
  for (const [from, many, long, loud] of [[0, 30, 0.13, 1], [0.42, 12, 0.1, 0.4], [0.72, 10, 0.1, 0.32], [1.0, 8, 0.1, 0.25]])
    for (let i = 0; i < many; i++) put(out, from + long * random(), 0.04, ((crack, own) => (t: number) => own * crack(t))(puff(between(700, 3_800), 1.2, between(0.002, 0.007)), loud * between(0.3, 1)));
  return done(out, 0.55);
}
/** A rubber stamp comes down on a book. */
function stamp(): Float32Array<ArrayBuffer> {
  const out = silence(0.55);
  const [table, wood, paper] = [struck([92, 148, 231], 0.05), struck([780, 1_310], 0.014), puff(1_700, 0.6, 0.02)];
  put(out, 0, 0.4, (t) => 1.2 * table(t) + 0.5 * wood(t) + 0.8 * paper(t));
  // It comes off with a soft smack.
  const off = band(2_100, 0.9);
  put(out, 0.3, 0.09, (t) => 0.22 * off(noise()) * swell(t, 0.07));
  return done(out);
}
function paper(): Float32Array<ArrayBuffer> {
  const out = silence(0.8);
  const [thin, crisp] = [high(1_900), band(4_600, 0.8)];
  let loud = 0;
  put(out, 0, 0.75, (t) => {
    if (random() < 0.004) loud = random() ** 2;
    loud *= 0.9988;
    const x = noise();
    return (0.6 * thin(x) + 0.6 * crisp(x)) * loud * swell(t, 0.75) ** 0.5;
  });
  return done(out, 0.5);
}
/** Sticks in a wooden box, which is shaken until one comes out. */
function shaken(): Float32Array<ArrayBuffer> {
  const out = silence(1.5);
  for (let turn = 0; turn < 5; turn++)
    for (let i = 0; i < 11; i++) put(out, turn * 0.21 + 0.13 * random(), 0.08, ((knock, loud) => (t: number) => loud * knock(t))(struck([between(900, 1_500), between(1_900, 2_800)], 0.009), between(0.2, 0.9)));
  put(out, 1.24, 0.12, struck([1_250, 2_400], 0.016));
  return done(out, 0.65);
}
function shutter(): Float32Array<ArrayBuffer> {
  const out = silence(0.24);
  for (const [at, f, loud] of [[0, 2_900, 1], [0.07, 1_700, 0.8], [0.1, 3_400, 0.4]]) put(out, at, 0.09, ((hit, body) => (t: number) => loud * (hit(t) + 0.4 * body(t)))(puff(f, 1, 0.008), struck([f * 0.62, f * 1.38], 0.01)));
  return done(out, 0.6);
}
/** Cloth or film that spreads and snaps tight, and the same the other way round. */
function umbrella(opens: boolean): Float32Array<ArrayBuffer> {
  const out = silence(0.5);
  const [film, flutter] = [band(620, 0.6), band(2_300, 0.7)];
  const long = opens ? 0.3 : 0.24;
  put(out, opens ? 0.02 : 0.06, long, (t) => {
    const k = opens ? (t / long) ** 2 : 1 - t / long;
    const x = noise();
    return (0.9 * film(x) + 0.5 * flutter(x)) * k * clamp((long - t) / 0.02) * (0.7 + 0.3 * Math.sin(TAU * 31 * t));
  });
  const [snap, frame] = [puff(opens ? 1_100 : 2_400, 0.7, 0.014), struck([1_800, 3_100], 0.02)];
  put(out, opens ? 0.31 : 0, 0.15, (t) => (opens ? 1.3 : 0.6) * snap(t) + 0.2 * frame(t));
  return done(out, 0.7);
}
function click(): Float32Array<ArrayBuffer> {
  const out = silence(0.07);
  put(out, 0, 0.06, ((hit, ring) => (t: number) => hit(t) + 0.4 * ring(t))(puff(2_300, 1, 0.004), struck([1_500, 3_900], 0.006)));
  return done(out, 0.4);
}
function zip(): Float32Array<ArrayBuffer> {
  const out = silence(0.42);
  const [teeth, cloth] = [band(3_700, 1.1), band(1_400, 0.7)];
  let turn = 0;
  put(out, 0, 0.36, (t) => {
    turn += (TAU * (70 + 190 * t)) / RATE;
    const x = noise();
    return (teeth(x) * (0.35 + 0.65 * clamp(Math.sin(turn) * 2)) + 0.3 * cloth(x)) * swell(t, 0.36) ** 0.6;
  });
  return done(out, 0.4);
}
/** An empty bottle falls onto others. */
function clank(): Float32Array<ArrayBuffer> {
  const out = silence(0.7);
  for (const [at, loud] of [[0, 1], [0.12, 0.6], [0.2, 0.42], [0.31, 0.22]]) {
    const [hollow, tin, hit] = [struck([between(330, 420), between(690, 800)], 0.03), struck([between(1_600, 2_100), between(3_100, 3_900)], 0.022), puff(1_400, 0.7, 0.007)];
    put(out, at, 0.2, (t) => loud * (hollow(t) + 0.35 * tin(t) + 0.9 * hit(t)));
  }
  return done(out, 0.6);
}
/** The two tones over the door of a shop. */
function door(): Float32Array<ArrayBuffer> {
  const out = silence(2);
  for (const [at, f] of [[0, 1_318.5], [0.42, 1_046.5]]) put(out, at, 1.5, (t) => (Math.sin(TAU * f * t) + 0.22 * Math.sin(TAU * 2 * f * t) + 0.08 * Math.sin(TAU * 3.01 * f * t)) * fades(t, 0.36) * clamp(t / 0.004));
  return done(out, 0.45);
}

/** The large bell of a temple, struck with a beam. Two tones that nearly agree make it swell and sink. */
function bell(): Float32Array<ArrayBuffer> {
  const out = silence(9);
  const parts: [f: number, loud: number, long: number][] = [[99, 1, 4.2], [100.1, 0.85, 4.2], [171, 0.5, 2.4], [245, 0.55, 1.9], [247.4, 0.4, 1.9], [361, 0.3, 1.1], [478, 0.22, 0.8], [640, 0.12, 0.45], [905, 0.07, 0.25]];
  const hit = puff(260, 0.6, 0.05);
  put(out, 0, 8.9, (t) => parts.reduce((sum, [f, loud, long]) => sum + loud * Math.sin(TAU * f * t) * fades(t, long), 0) * clamp(t / 0.012) + 0.9 * hit(t));
  return done(out, 0.8);
}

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

/** A crow: kaa. Rough, and lower towards its end. */
function crow(): Float32Array<ArrayBuffer> {
  const out = silence(1.6);
  for (const at of [0, 0.72]) {
    const long = between(0.38, 0.46);
    const throat = glide([[0, 470], [0.09, 590], [long, 455]], (p) => 0.5 - ((p / TAU) % 1));
    const [a, b, breath] = [band(1_150, 2.6), band(1_750, 3.4), band(1_500, 0.9)];
    put(out, at, long, (t) => {
      const x = throat(t) * (0.72 + 0.28 * Math.sin(TAU * 63 * t));
      return (a(x) + 0.7 * b(x) + 0.3 * breath(noise())) * swell(t, long) ** 0.45;
    });
  }
  return done(out, 0.6);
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
/** The bush warbler of early spring: hoo, hokekyo. */
function warbler(): Float32Array<ArrayBuffer> {
  const out = silence(2);
  const [hoo, song] = [glide([[0, 1_720], [0.95, 1_760]]), glide([[0, 2_300], [0.07, 3_500], [0.12, 2_500], [0.19, 4_100], [0.25, 2_800], [0.42, 2_250]])];
  put(out, 0, 0.95, (t) => 0.75 * hoo(t) * (t / 0.95) ** 1.3 * clamp((0.95 - t) / 0.05));
  put(out, 1.0, 0.42, (t) => song(t) * clamp(t / 0.01) * clamp((0.42 - t) / 0.12) * (0.75 + 0.25 * Math.sin(TAU * 13 * t)));
  return done(out, 0.45);
}
/** A black kite that circles high up by the sea: pii, hyorororo. */
function kite(): Float32Array<ArrayBuffer> {
  const out = silence(2.8);
  const tone = glide([[0, 2_700], [0.12, 3_350], [0.7, 3_250], [2.6, 2_350]]);
  put(out, 0, 2.6, (t) => tone(t) * clamp(t / 0.06) * clamp((2.6 - t) / 0.5) * (t < 0.75 ? 1 : 0.55 + 0.45 * Math.sin(TAU * 9.5 * (t - 0.75) + Math.PI / 2)));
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

function thunder(): Float32Array<ArrayBuffer> {
  const [rumble, roll, crack] = [low(95), low(210), band(700, 0.5)];
  const claps = Array.from({ length: 7 }, (_, i) => [i === 0 ? 0 : between(0.2, 4.4), between(0.35, 1), between(0.4, 1.4)]);
  const out = silence(7.5);
  put(out, 0, 7.4, (t) => {
    const x = noise();
    const loud = claps.reduce((sum, [at, own, long]) => sum + (t > at ? own * fades(t - at, long) * clamp((t - at) / 0.06) : 0), 0);
    return loud * (3.2 * rumble(x) + 1.1 * roll(x) + 0.1 * crack(x) * fades(t, 0.5));
  });
  return done(out);
}

const splash = () => step(1);
const opens = () => umbrella(true);
const closes = () => umbrella(false);
const ALL = { ...LOOPS, step: () => step(), splash, crunch, sparrow, crow, thunder, sip, bite, coins, machine, canOpens, capOpens, stamp, paper, shaken, shutter, click, zip, clank, door, bell, chick, cuckoo, warbler, kite, dusk, opens, closes };
export type SoundName = keyof typeof ALL;
/** How many there are of what is heard often, so that no two sound the same. */
const MANY: Partial<Record<SoundName, number>> = { step: 6, splash: 5, crunch: 5, sparrow: 5, crow: 2, thunder: 2, sip: 2, bite: 3 };

/** Makes one sound by its name. */
export function make(name: SoundName): Float32Array<ArrayBuffer>[] {
  // The same numbers every time, whatever was made before.
  seed = [...name].reduce((n, sign) => (n * 31 + sign.charCodeAt(0)) % 2_147_483_646, 7) + 1;
  return Array.from({ length: MANY[name] ?? 1 }, ALL[name]);
}

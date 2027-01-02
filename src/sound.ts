import type { Climate } from "./climate";
import type { Gait } from "./gait";
import type { Place } from "./places";
import { isRecorded, Recordings, type Round, type Take } from "./recordings";
import { hypot } from "./shapes";
import { shared } from "./shared";
import { Desk, fainter, Loop, type Part, Spot } from "./sound-desk";
import type { MadeName } from "./sound-makers";
import type { MadeSound } from "./sound.worker";

export type SoundName = Take | MadeName;

/** Metres east and north of the player. */
export interface Near {
  x: number;
  y: number;
}
/** The voice of somebody, and how high it is: times that of whoever was recorded. */
export interface Voice {
  woman: boolean;
  high: number;
}
/** What moves on the streets. */
export interface Noise {
  /** Cars with their numbers, metres per second, and the way they go, in radians to the left of east. The player can stand in the way of one. */
  cars: (Near & { id: number; speed: number; heading: number; big: boolean; blocked: boolean })[];
  /** People with their numbers, and whether they have somebody to talk to. */
  people: (Near & Voice & { id: number; talks: boolean })[];
  /** Where somebody put their foot down, and how many seconds ago. */
  steps: (Near & { ago: number })[];
  /** A light that sings for those who cross, and over which of the two roads. */
  sings?: Near & { group: 0 | 1 };
  /** 0 for a lonely path at night, 1 for the middle of a large city at noon. */
  busy: number;
}
/** What else decides what one hears. */
export interface Now {
  /** Where the player looks, in degrees. */
  heading: number;
  /** 1 below an open umbrella. */
  covered: number;
  /** They walk on gravel. */
  gravel: boolean;
  /** The nearest water, and about how many metres it is wide. */
  water?: Near & { wide: number };
  /** Shops that are open. */
  shops: () => Near[];
  /** Days since the first of January. */
  day: number;
  climate: Climate;
}
/** How something is heard once. */
interface How {
  loud?: number;
  /** Where it comes from, and after how many metres half of it is left. Without it, it is right at the player, on a side from -1 to 1. */
  near?: Near;
  half?: number;
  side?: number;
  /** Seconds until then. */
  after?: number;
  part?: Part;
  /** Times its speed, which also makes it higher. Without it, no two sound quite the same. */
  rate?: number;
  /** The number of the person it comes from, who walks on meanwhile. */
  who?: number;
}

const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const between = (v: number, from: number, to: number) => v > from && v < to;
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
const awayOf = ({ x, y }: Near) => hypot(x, y);
/** Somewhere around the player. */
const somewhere = (from: number, to: number): Near => {
  const [way, far] = [2 * Math.PI * Math.random(), from + (to - from) * Math.random()];
  return { x: far * Math.cos(way), y: far * Math.sin(way) };
};

/** What decides how likely a call is. */
interface Outside extends Pick<Now, "day" | "climate"> {
  hour: number;
  place?: Place;
  /** There are trees around, and not just houses. */
  green: boolean;
}
/** The last night of the year, when temples strike their bells 108 times. */
const lastNight = ({ day, hour }: Outside) => (day === 364 && hour > 23) || (day === 0 && hour < 1);
/** What is heard now and then, how loud it is, and how likely each is. In the rain, birds are quiet. */
const CALLS: [name: SoundName, loud: number, often: (out: Outside) => number][] = [
  ["sparrow", 0.18, ({ hour }) => (between(hour, 5, 18.3) ? 2.4 : 0)],
  ["bulbul", 0.3, ({ hour, green }) => (between(hour, 5, 18) ? (green ? 2 : 0.7) : 0)],
  ["crow", 0.4, ({ hour }) => (between(hour, 4.8, 8.5) || between(hour, 15.5, 18.8) ? 1.8 : between(hour, 8, 16) ? 0.5 : 0)],
  ["warbler", 0.3, ({ hour, day, climate, green }) => (green && between(day - climate.spring, 45, 160) && between(hour, 5, 17) ? 2 : 0)],
  ["kite", 0.3, ({ hour, place }) => (place?.hears?.includes("kites") && between(hour, 7, 17) ? 2 : 0)],
  ["dusk", 0.24, ({ hour, day, green }) => (green && between(day, 185, 250) && (between(hour, 17.6, 19.3) || between(hour, 4, 5.3)) ? 9 : 0)],
];

/** What a crowd sounds like where such people go. */
const CROWDS: Record<NonNullable<Place["folks"]> | "usual", "busy" | "arcade" | "crowd"> = { offices: "busy", young: "busy", shoppers: "arcade", usual: "arcade", sights: "crowd", "old town": "crowd" };
/** All around the player, and what each is heard as part of. */
const AROUND = {
  busy: "crowds", arcade: "crowds", crowd: "crowds", market: "crowds", alley: "crowds",
  city: "streets", night: "streets", avenue: "streets", park: "streets", rain: "streets", "late-cicadas": "streets", crickets: "streets", umbrella: "own",
} as const satisfies Partial<Record<Round, Part>>;
/** So many cars can be told apart. The others are one noise. */
const CARS = 4;

/** A car that one can follow with one's ears. */
class Passing {
  car = -1;
  private since = 0;
  private readonly spot: Spot;
  private readonly tyres: Loop;
  private readonly hiss: Loop;
  private readonly engine: Loop;

  constructor(
    private readonly context: AudioContext,
    to: AudioNode,
    round: (name: Round) => () => Promise<AudioBuffer>,
  ) {
    this.spot = new Spot(context, to);
    [this.tyres, this.hiss, this.engine] = (["tyres", "hiss", "engine"] as const).map((name) => new Loop(context, round(name), this.spot.in));
  }

  /** The car that was heard here has faded away. */
  get free(): boolean {
    return this.car < 0 && this.context.currentTime > this.since;
  }
  leave(): void {
    if (this.car < 0) return;
    this.car = -1;
    this.since = this.context.currentTime + 0.4;
    for (const loop of [this.tyres, this.hiss, this.engine]) loop.set(0, { soon: 0.08 });
  }
  follow({ id, x, y, speed, heading, big }: Noise["cars"][number], [right, ahead]: [number, number]): void {
    this.car = id;
    const away = Math.max(1, hypot(x, y));
    this.spot.put(right, ahead, fainter(away, 5.5));
    // What comes closer sounds higher than what drives away.
    const shift = 343 / (343 + ((x * Math.cos(heading) + y * Math.sin(heading)) / away) * speed);
    const rolls = (0.04 + 0.95 * clamp(speed / 12) ** 1.4) * (big ? 1.5 : 1);
    const rate = (0.78 + 0.03 * speed) * (big ? 0.8 : 1) * shift;
    this.tyres.set(rolls * (1 - 0.5 * shared.wet), { rate });
    this.hiss.set(rolls * shared.wet, { rate });
    this.engine.set((big ? 0.62 : 0.3) * (0.5 + 0.5 * clamp(speed / 5)), { rate: (big ? 0.7 : 1) * (0.95 + 0.8 * (1 - Math.exp(-speed / 4.5))) * shift });
  }
}

/** All that runs once there is somebody who listens. */
interface Running {
  desk: Desk;
  around: Record<keyof typeof AROUND, Loop>;
  cicadas: Loop;
  wind: Loop;
  /** What the air sounds like in the wind. */
  gusts: BiquadFilterNode;
  /** Water, where it is nearest. */
  shore: Spot;
  sea: Loop;
  stream: Loop;
  cars: Passing[];
  /** What one hears on the way to a place. */
  ride: Loop;
}

/** Everything one hears: the streets and the sky around the player, their steps, and what their hands do. */
export class Sound {
  private runs?: Running;
  private readonly recordings = new Recordings();
  private readonly made = new Map<MadeName, Promise<AudioBuffer[]>>();
  private readonly waiting = new Map<MadeName, (made: MadeSound) => void>();
  private worker?: Worker;
  private loud = 0;
  private parts: Record<Part, number> = { streets: 1, crowds: 1, own: 1 };
  private now: "travel" | "show" | "pause" | "walk" = "travel";
  private place?: Place;
  /** Where the player looks, in radians. */
  private turn = 0;
  private gravel = false;
  /** How fast they walk. */
  private speed = 0;
  /** Which feet are on the ground. */
  private readonly stands = [true, true];
  /** Seconds until each of these is heard again. */
  private readonly until = { calls: 4, sings: 0, strikes: 20, talks: 2, vendors: 5, trains: 20, garden: 12, horn: 2.5, sorry: 0 };
  private flashed = 0;
  private last = 0;
  /** People who talk as they walk, and until when. */
  private talkers: { who: number; spot: Spot; loud: number; half: number; ends: number }[] = [];
  /** How fast large cars were a moment ago. */
  private readonly drove = new Map<number, number>();

  constructor() {
    // Browsers only let a page be heard after the first click or key.
    const wake = () => {
      this.wake();
      if (!this.runs?.desk.runs) return;
      for (const what of ["click", "keydown"]) removeEventListener(what, wake, true);
    };
    for (const what of ["click", "keydown"]) addEventListener(what, wake, true);
    document.addEventListener("visibilitychange", () => this.rest());
  }

  /** How loud everything and each part is, from 0 to 1. */
  set(loud: number, parts: Record<Part, number>): void {
    [this.loud, this.parts] = [loud, parts];
    this.level();
    this.rest();
  }
  /** What the world does, see `Doing` in stage.ts. */
  set doing(doing: "travel" | "show" | "pause" | "walk") {
    // The bells are only for those who were on their way.
    if (this.now === "travel" && doing === "walk") this.play("arrives", { loud: 0.3, after: 0.15 });
    this.now = doing;
    this.level();
    if (doing === "travel") this.hush();
  }
  /** The player gets to a place. What it sounds like is loaded before they can look around. */
  enter(place?: Place): void {
    this.place = place;
    Object.assign(this.until, { calls: 4, strikes: 15 + 25 * Math.random(), trains: 15 + 30 * Math.random(), garden: 10 + 20 * Math.random() });
    this.recordings.forget();
    if (!this.runs || !this.loud) return;
    for (const round of [CROWDS[place?.folks ?? "usual"], "avenue", "tyres", "engine", this.daytime ? "city" : "night"] as const) this.recordings.round(round).catch(() => {});
    for (const take of ["step", "coins", "morningW"] as const) this.recordings.takes(take).catch(() => {});
  }
  private get daytime(): boolean {
    return between(shared.hour, 5.3, 18.6);
  }

  private wake(): void {
    if (this.runs || !this.loud) return this.rest();
    const desk = new Desk();
    const { context, parts } = desk;
    const round = (name: Round) => () => this.recordings.round(name);
    const madeLoop = (name: MadeName, to: AudioNode) => new Loop(context, async () => (await this.sounds(name))[0], to, true);
    const around = Object.fromEntries(Object.entries(AROUND).map(([name, part]) => [name, new Loop(context, round(name as Round), parts[part], true)])) as Running["around"];
    const gusts = new BiquadFilterNode(context, { type: "lowpass", frequency: 400 });
    gusts.connect(parts.streets);
    const shore = new Spot(context, parts.streets);
    this.runs = {
      desk, around, gusts, shore,
      cicadas: madeLoop("cicadas", parts.streets),
      wind: madeLoop("air", gusts),
      sea: new Loop(context, round("sea"), shore.in),
      stream: new Loop(context, round("stream"), shore.in),
      cars: Array.from({ length: CARS }, () => new Passing(context, parts.streets, round)),
      ride: new Loop(context, round("ride"), parts.own, true),
    };
    this.level();
    // What is needed at once is asked for at once.
    for (const name of ["click", "arrives"] as const) this.sounds(name).catch(() => {});
  }
  private rest(): void {
    this.runs?.desk.rest(document.hidden || !this.loud);
  }
  private level(): void {
    if (!this.runs) return;
    this.runs.desk.level(this.loud, this.parts, { travel: 0, show: 0.35, pause: 0.4, walk: 1 }[this.now]);
    this.runs.ride.set(this.now === "travel" ? 0.3 : 0, { soon: this.now === "travel" ? 0.9 : 0.5 });
  }
  /** On the way, nobody hears the place that one left. */
  private hush(): void {
    if (!this.runs) return;
    const { around, cicadas, wind, sea, stream, cars } = this.runs;
    for (const loop of [...Object.values(around), cicadas, wind, sea, stream]) loop.set(0, { soon: 0.3 });
    for (const car of cars) car.leave();
    this.talkers = [];
  }

  /** The numbers of a sound, which are loaded, or worked out by another thread, when they are first needed. */
  private sounds(name: SoundName): Promise<AudioBuffer[]> {
    if (isRecorded(name)) return this.recordings.takes(name);
    let made = this.made.get(name);
    if (!made) {
      if (!this.worker) {
        this.worker = new Worker(new URL("./sound.worker.ts", import.meta.url), { type: "module" });
        this.worker.onmessage = ({ data }: MessageEvent<MadeSound>) => this.waiting.get(data.name)?.(data);
      }
      made = new Promise<MadeSound>((done) => this.waiting.set(name, done)).then(({ takes, rate }) => {
        this.waiting.delete(name);
        return takes.map((numbers) => {
          const buffer = new AudioBuffer({ length: numbers.length, sampleRate: rate });
          buffer.copyToChannel(numbers, 0);
          return buffer;
        });
      });
      this.made.set(name, made);
      this.worker.postMessage(name);
    }
    return made;
  }

  /** How many metres to the right of the player something is, and how many ahead. */
  private seen({ x, y }: Near): [right: number, ahead: number] {
    const [c, s] = [Math.cos(this.turn), Math.sin(this.turn)];
    return [x * c - y * s, x * s + y * c];
  }

  /** Lets something be heard once. */
  play(name: SoundName, { loud = 0.5, near, half = 10, side = 0, after = 0, part = "own", rate, who }: How = {}): void {
    const desk = this.runs?.desk;
    if (!desk?.runs) return;
    const { context, parts } = desk;
    const at = context.currentTime + Math.max(0, after);
    this.sounds(name).then(
      (takes) => {
        // What comes too late is worse than nothing.
        if (context.currentTime > at + 0.4) return;
        const buffer = pick(takes);
        const source = new AudioBufferSourceNode(context, { buffer, playbackRate: rate ?? (takes.length > 1 ? 0.95 + 0.1 * Math.random() : 1) });
        if (near) {
          const spot = new Spot(context, parts[part]);
          spot.put(...this.seen(near), loud * fainter(awayOf(near), half), 0);
          source.connect(spot.in);
          if (who !== undefined) this.talkers.push({ who, spot, loud, half, ends: at + buffer.duration });
        } else source.connect(new GainNode(context, { gain: loud })).connect(new StereoPannerNode(context, { pan: clamp(side, -1, 1) })).connect(parts[part]);
        source.start(Math.max(at, context.currentTime));
      },
      (err: unknown) => console.warn("Could not load a sound", err),
    );
  }

  /** What a foot sounds like on the ground that is there now. */
  private get ground(): SoundName {
    const { snow, wet } = shared;
    return snow > 0.4 ? "crunch" : this.gravel ? "gravel" : wet > 0.35 ? "splash" : "step";
  }
  /** The steps of the player, for every frame. */
  step({ feet, speed, runs }: Gait): void {
    this.speed = speed;
    feet.forEach((foot, i) => {
      const down = foot.step === undefined;
      if (down && !this.stands[i]) this.play(this.ground, { loud: 0.1 + 0.05 * Math.min(speed, 3) + 0.14 * runs, side: -0.2 * foot.side });
      this.stands[i] = down;
    });
  }

  /** What the streets and the sky sound like now, about ten times a second. */
  listen(noise: Noise, now: Now): void {
    const { runs, until } = this;
    if (!runs?.desk.runs) return;
    const time = runs.desk.context.currentTime;
    const dt = Math.min(1, time - this.last);
    this.last = time;
    this.turn = (now.heading * Math.PI) / 180;
    this.gravel = now.gravel;
    for (const name of Object.keys(until) as (keyof typeof until)[]) until[name] -= dt;
    this.drive(runs, noise);
    this.gather(runs, noise, now, time);
    this.blow(runs, now, time);
    this.grow(runs, noise.busy, now);
  }

  /** Cars: those that are near one by one, and all others together. */
  private drive({ around, cars }: Running, noise: Noise): void {
    const loud = noise.cars.map((car) => ({ car, own: (0.1 + clamp(car.speed / 12) ** 1.4) * (car.big ? 1.6 : 1) * fainter(awayOf(car), 5.5) })).sort((a, b) => b.own - a.own);
    const near = loud.slice(0, cars.length);
    for (const one of cars) if (!near.some(({ car }) => car.id === one.car)) one.leave();
    let rest = 0;
    for (const { car, own } of loud) {
      const one = near.some((other) => other.car === car) ? (cars.find((other) => other.car === car.id) ?? cars.find((other) => other.free)) : undefined;
      if (one) one.follow(car, this.seen(car));
      else rest += own;
    }
    around.avenue.set(0.5 * Math.tanh(1.4 * rest) + 0.13 * noise.busy, { soon: 0.4 });
    const day = this.daytime;
    around.city.set(day ? 0.05 + 0.2 * noise.busy : 0, { soon: 1.5 });
    around.night.set(day ? 0 : 0.1 + 0.24 * noise.busy, { soon: 1.5 });

    // ---- What they do besides
    const { until, drove } = this;
    for (const car of noise.cars) {
      if (car.big && car.speed < 0.25 && (drove.get(car.id) ?? 0) >= 0.25) this.play("brake", { loud: 0.5, near: car, half: 8, part: "streets" });
      if (car.big) drove.set(car.id, car.speed);
    }
    const blocked = noise.cars.find((car) => car.blocked);
    if (!blocked) until.horn = Math.max(until.horn, 2.5);
    else if (until.horn < 0) {
      until.horn = 5 + 6 * Math.random();
      this.play("horn", { loud: 0.55, near: blocked, half: 9, part: "streets", rate: 0.94 + 0.14 * (blocked.id % 5) * 0.25 });
    }
  }

  /** People: the crowd, those who talk next to one, their steps, and what they call out. */
  private gather({ around }: Running, { people, steps, sings }: Noise, { shops }: Now, time: number): void {
    const { place, until } = this;
    const { hour } = shared;
    const much = Math.tanh(0.55 * people.reduce((sum, one) => sum + 1 / (4 + (awayOf(one) / 3) ** 2), 0));
    const own = CROWDS[place?.folks ?? "usual"];
    for (const name of ["busy", "arcade", "crowd"] as const) around[name].set(name === own ? 0.5 * much : 0, { soon: 0.5 });
    // Where there is food, one hears how it is made and eaten.
    const sells = place && (place.category === "Food & nightlife" || (place.shops ?? 1) > 1) ? shared.shops * (0.25 + 0.75 * much) : 0;
    const late = !between(hour, 5, 17.3);
    around.market.set(late ? 0 : 0.26 * sells, { soon: 1 });
    around.alley.set(late ? 0.3 * sells : 0, { soon: 1 });

    for (const { x, y, ago } of steps) this.play(this.ground, { loud: 0.3, near: { x, y }, half: 2, part: "crowds", after: 0.12 - ago });
    this.talkers = this.talkers.filter(({ who, spot, loud, half, ends }) => {
      const one = people.find(({ id }) => id === who);
      if (one) spot.put(...this.seen(one), loud * fainter(awayOf(one), half));
      return time < ends;
    });
    if (until.talks < 0) {
      const near = people.filter((one) => one.talks && awayOf(one) < 10 && !this.talkers.some(({ who }) => who === one.id));
      until.talks = near.length ? 1.5 + 5 * Math.random() : 0.7;
      if (near.length) {
        const one = pick(near);
        this.play("talk", { loud: 0.5, near: one, half: 3.2, part: "crowds", who: one.id });
      }
    }
    if (sells && until.vendors < 0) {
      until.vendors = 3.5 + 9 * Math.random();
      const near = between(hour, 9.5, 21) ? shops().filter((shop) => between(awayOf(shop), 4, 30)) : [];
      if (near.length) this.play("call", { loud: 0.5, near: pick(near), half: 9, part: "crowds" });
    }
    const bumped = this.speed > 1 && until.sorry < 0 && people.find((one) => awayOf(one) < 0.62);
    if (bumped) {
      until.sorry = 7;
      this.play(bumped.woman ? "sorryW" : "sorryM", { loud: 0.5, near: bumped, half: 5, part: "crowds", rate: bumped.high, who: bumped.id });
    }
    if (sings && until.sings < 0) {
      until.sings = sings.group ? 1.05 : 1.5;
      this.play(sings.group ? "chick" : "cuckoo", { loud: 0.22, near: sings, half: 13, part: "streets" });
    }
  }

  /** Wind, rain and thunder. */
  private blow({ around, wind, gusts, desk }: Running, { covered }: Now, now: number): void {
    const { rain, roofed, wind: blows, storm, flash, bolt, time } = shared;
    const gust = 0.6 + 0.25 * Math.sin(time * 0.43) + 0.15 * Math.sin(time * 1.13 + 2);
    wind.set((0.01 + 0.2 * blows ** 1.6) * gust);
    gusts.frequency.setTargetAtTime(170 + 620 * blows * gust, desk.context.currentTime, 0.3);
    around.rain.set(0.6 * rain ** 0.7 * (1 - Math.max(0.35 * covered, 0.45 * roofed)));
    around.umbrella.set(0.55 * rain ** 0.8 * covered * (1 - roofed));
    if (flash > 0.35 && now - this.flashed > 1.2) {
      this.flashed = now;
      // The light is there first.
      const far = Math.random();
      this.play("thunder", { loud: storm * (1 - 0.6 * far), side: 0.6 * Math.cos(bolt + this.turn), after: 0.4 + 3 * far, part: "streets" });
    }
  }

  /** Water, what lives in the trees, and what a place is known for. */
  private grow({ around, cicadas, shore, sea, stream }: Running, busy: number, { day, climate, water }: Now): void {
    const { rain, flakes, hour } = shared;
    const { place, until } = this;
    if (water) shore.put(...this.seen(water), fainter(awayOf(water), water.wide > 90 ? 22 : 9), 0.3);
    sea.set(water && water.wide > 90 ? 0.55 : 0, { soon: 0.8 });
    // Brooks run through the old quarters. The canals of large cities hardly move, and moats are still.
    stream.set(water && water.wide <= 90 && !place?.castle ? (place?.timber && water.wide < 20 ? 0.24 : 0.05) : 0, { soon: 0.8 });

    const out: Outside = { hour, day, climate, place, green: !!place && place.category !== "City life" && place.category !== "Food & nightlife" };
    const dry = 1 - clamp(4 * Math.max(rain, flakes));
    const warmth = climate.warmth(day);
    around.park.set(out.green && this.daytime ? 0.22 * (1 - 0.6 * busy) * dry : 0, { soon: 1.5 });
    const sing = between(hour, 5, 18.6) ? dry * clamp((warmth - 22) / 3) * (out.green ? 1 : 0.4) : 0;
    cicadas.set(between(day, 180, 245) ? 0.34 * sing : 0, { soon: 0.6 });
    around["late-cicadas"].set(between(day, 225, 268) ? 0.3 * sing : 0, { soon: 0.6 });
    around.crickets.set(!between(hour, 5, 18.4) && between(day, 222, 312) ? 0.24 * dry * clamp((warmth - 9) / 5) * (out.green ? 1 : 0.4) : 0, { soon: 0.6 });
    if (until.calls < 0) {
      until.calls = 3 + 9 * Math.random();
      const chances = CALLS.map(([, , often]) => dry * often(out));
      // Some of the time there is nothing.
      let n = Math.random() * Math.max(5, chances.reduce((a, b) => a + b, 0));
      const call = CALLS[chances.findIndex((chance) => (n -= chance) < 0)];
      if (call) this.play(call[0], { loud: call[1] * (0.4 + 0.6 * Math.random()), near: somewhere(8, 30), half: 25, part: "streets" });
    }
    const hears = (what: NonNullable<Place["hears"]>[number]) => !!place?.hears?.includes(what);
    if (until.strikes < 0) {
      const late = lastNight(out);
      until.strikes = late ? 22 : 90 + 120 * Math.random();
      if (hears("bell") && (late || between(hour, 6, 18.2))) this.play("bell", { loud: 0.5, near: { x: 30, y: 45 }, half: 55, part: "streets" });
    }
    if (until.trains < 0) {
      until.trains = 45 + 60 * Math.random();
      // The last ones go around midnight.
      if (hears("trains") && !between(hour, 0.6, 4.8)) this.play("train", { loud: 0.4, near: somewhere(30, 50), half: 45, part: "streets" });
    }
    if (until.garden < 0) {
      until.garden = 22 + 20 * Math.random();
      if (hears("garden") && dry) this.play("knock", { loud: 0.3, near: { x: -9, y: 12 }, half: 14, part: "streets" });
    }
  }
}

import type { Climate } from "./climate";
import type { Gait } from "./gait";
import type { Place } from "./places";
import { shared } from "./shared";
import type { SoundName } from "./sound-makers";
import type { MadeSound } from "./sound.worker";

/** What there is to hear on the streets. Spots are metres east and north of the player. */
export interface Noise {
  /** Cars that drive, with their metres per second. */
  cars: { x: number; y: number; speed: number; big: boolean }[];
  /** Metres to the people around. */
  people: number[];
  /** A light that sings for those who cross, and over which of the two roads. */
  sings?: { x: number; y: number; group: 0 | 1 };
  /** 0 for a lonely path at night, 1 for the middle of a large city at noon. */
  busy: number;
}
/** What else decides what one hears. */
export interface Now {
  /** Where the player looks, in degrees. */
  heading: number;
  /** 1 below an open umbrella. */
  covered: number;
  /** Days since the first of January. */
  day: number;
  climate: Climate;
}

const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const between = (v: number, from: number, to: number) => v > from && v < to;
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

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
  ["sparrow", 0.2, ({ hour }) => (between(hour, 5, 18.3) ? 3 : 0)],
  ["crow", 0.22, ({ hour }) => (between(hour, 4.8, 8.5) || between(hour, 15.5, 18.8) ? 1.8 : between(hour, 8, 16) ? 0.5 : 0)],
  ["warbler", 0.22, ({ hour, day, climate, green }) => (green && between(day - climate.spring, 45, 160) && between(hour, 5, 17) ? 2 : 0)],
  ["kite", 0.2, ({ hour, place }) => (place?.hears?.includes("kites") && between(hour, 7, 17) ? 2 : 0)],
  ["dusk", 0.24, ({ hour, day, green }) => (green && between(day, 185, 250) && (between(hour, 17.6, 19.3) || between(hour, 4, 5.3)) ? 9 : 0)],
];

/** Something that goes on without an end. It only runs while one can hear it. */
class Loop {
  readonly gain: GainNode;
  private source?: AudioBufferSourceNode;
  private waits = false;
  private heard = 0;

  constructor(
    private readonly context: AudioContext,
    private readonly made: () => Promise<AudioBuffer[]>,
    to: AudioNode,
  ) {
    this.gain = new GainNode(context, { gain: 0 });
    this.gain.connect(to);
  }

  /** From now on it is as loud as this. */
  set(loud: number): void {
    const { context, gain, source } = this;
    const now = context.currentTime;
    gain.gain.setTargetAtTime(loud > 0.001 ? loud : 0, now, 0.12);
    if (loud > 0.001) {
      this.heard = now;
      if (!source && !this.waits) void this.start();
    } else if (source && now - this.heard > 2) {
      source.stop();
      this.source = undefined;
    }
  }
  private async start(): Promise<void> {
    this.waits = true;
    try {
      const [buffer] = await this.made();
      const source = (this.source = new AudioBufferSourceNode(this.context, { buffer, loop: true }));
      source.connect(this.gain);
      // Two that run at once should not sound like one.
      source.start(0, Math.random() * buffer.duration);
    } finally {
      this.waits = false;
    }
  }
}

/** Where all sounds come together. */
interface Desk {
  context: AudioContext;
  /** The streets, what the player does, and both together. */
  world: GainNode;
  hands: GainNode;
  all: GainNode;
  loops: Record<"hum" | "voices" | "rain" | "patter" | "cicadas" | "crickets" | "wind" | "left" | "right", Loop>;
  /** What the air sounds like in the wind, and what cars sound like. */
  gusts: BiquadFilterNode;
  tyres: BiquadFilterNode[];
}

/** Everything one hears: the streets and the sky around the player, their steps, and what their hands do. */
export class Sound {
  private desk?: Desk;
  private readonly made = new Map<SoundName, Promise<AudioBuffer[]>>();
  private readonly waiting = new Map<SoundName, (made: MadeSound) => void>();
  private worker?: Worker;
  private loud = 0;
  /** Share of the streets that one hears: less behind a menu, and nothing on the way. */
  private open = 0;
  private place?: Place;
  /** Which feet are on the ground. */
  private readonly stands = [true, true];
  /** Seconds until something calls again, and until the light sings once more. */
  private calls = 4;
  private sings = 0;
  private strikes = 20;
  private flashed = 0;
  private last = 0;

  constructor() {
    // Browsers only let a page be heard after the first click or key.
    const wake = () => {
      this.wake();
      if (this.desk?.context.state !== "running") return;
      for (const what of ["click", "keydown"]) removeEventListener(what, wake, true);
    };
    for (const what of ["click", "keydown"]) addEventListener(what, wake, true);
    document.addEventListener("visibilitychange", () => this.rest());
  }

  /** From 0 to 1. */
  set volume(loud: number) {
    this.loud = loud;
    this.level();
    this.rest();
  }
  /** What the world does, see `Doing` in stage.ts. */
  set doing(doing: "travel" | "show" | "pause" | "walk") {
    this.open = { travel: 0, show: 0.35, pause: 0.4, walk: 1 }[doing];
    this.level();
  }
  enter(place?: Place): void {
    this.place = place;
    this.calls = 4;
    this.strikes = 15 + 25 * Math.random();
  }

  private wake(): void {
    if (this.desk || !this.loud) return this.rest();
    const context = new AudioContext();
    const [world, hands, all] = [new GainNode(context, { gain: 0 }), new GainNode(context), new GainNode(context, { gain: 0 })];
    // A clap of thunder right next to a bus is still not too loud.
    const limit = new DynamicsCompressorNode(context, { threshold: -12, knee: 8, ratio: 8, attack: 0.004, release: 0.2 });
    world.connect(all);
    hands.connect(all);
    all.connect(limit).connect(context.destination);

    const gusts = new BiquadFilterNode(context, { type: "lowpass", frequency: 400 });
    gusts.connect(world);
    // What drives on the left is heard on the left.
    const sides = new ChannelMergerNode(context, { numberOfInputs: 2 });
    sides.connect(world);
    const tyres = [0, 1].map((side) => {
      const filter = new BiquadFilterNode(context, { type: "lowpass", frequency: 900, Q: 0.4 });
      filter.connect(sides, 0, side);
      return filter;
    });
    const loop = (name: SoundName, to: AudioNode = world) => new Loop(context, () => this.sounds(name), to);
    const loops = { hum: loop("hum"), voices: loop("voices"), rain: loop("rain"), patter: loop("patter"), cicadas: loop("cicadas"), crickets: loop("crickets"), wind: loop("air", gusts), left: loop("air", tyres[0]), right: loop("air", tyres[1]) };
    this.desk = { context, world, hands, all, loops, gusts, tyres };
    this.level();
    // What is needed at once is made at once, and the rest when it is asked for.
    for (const name of ["step", "zip", "click"] as const) void this.sounds(name);
  }
  /** Without anybody who hears it, nothing has to be worked out. */
  private rest(): void {
    const { context } = this.desk ?? {};
    if (!context) return;
    void (document.hidden || !this.loud ? context.suspend() : context.resume()).catch(() => {});
  }
  private level(): void {
    if (!this.desk) return;
    const { context, world, all } = this.desk;
    // Ears notice a change of what is quiet more than of what is loud.
    all.gain.setTargetAtTime(this.loud ** 2 * 1.6, context.currentTime, 0.03);
    world.gain.setTargetAtTime(this.open, context.currentTime, 0.25);
  }

  /** The numbers of a sound, which another thread works out when it is first needed. */
  private sounds(name: SoundName): Promise<AudioBuffer[]> {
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

  /** Lets something be heard once. `side` goes from -1 on the left to 1 on the right. */
  play(name: SoundName, { loud = 0.5, side = 0, after = 0, outside = false } = {}): void {
    const { desk } = this;
    if (desk?.context.state !== "running") return;
    const { context, world, hands } = desk;
    const at = context.currentTime + after;
    void this.sounds(name).then((takes) => {
      // What comes too late is worse than nothing.
      if (context.currentTime > at + 0.4) return;
      const source = new AudioBufferSourceNode(context, { buffer: pick(takes), playbackRate: takes.length > 1 ? 0.94 + 0.12 * Math.random() : 1 });
      source.connect(new GainNode(context, { gain: loud })).connect(new StereoPannerNode(context, { pan: clamp(side, -1, 1) })).connect(outside ? world : hands);
      source.start(Math.max(at, context.currentTime));
    });
  }

  /** The steps of the player, for every frame. */
  step({ feet, speed, runs }: Gait): void {
    feet.forEach((foot, i) => {
      const down = foot.step === undefined;
      if (down && !this.stands[i]) {
        const { snow, wet } = shared;
        const name = snow > 0.4 ? "crunch" : wet > 0.35 ? "splash" : "step";
        this.play(name, { loud: (0.07 + 0.05 * Math.min(speed, 3) + 0.12 * runs) * (name === "splash" ? 0.7 : 1), side: -0.2 * foot.side });
      }
      this.stands[i] = down;
    });
  }

  /** What the streets and the sky sound like now, about ten times a second. */
  listen({ cars, people, sings, busy }: Noise, { heading, covered, day, climate }: Now): void {
    if (this.desk?.context.state !== "running") return;
    const { loops, gusts, tyres, context } = this.desk;
    const now = context.currentTime;
    const dt = Math.min(1, now - this.last);
    this.last = now;
    const { rain, flakes, wind, storm, hour, flash, bolt, time } = shared;
    const { place } = this;
    const turn = (heading * Math.PI) / 180;
    /** How far to the right something is, from -1 to 1. */
    const side = (x: number, y: number) => (x * Math.cos(turn) - y * Math.sin(turn)) / Math.max(1, Math.hypot(x, y));

    // ---- Cars: noise from their tyres, higher the faster and the closer they are
    let [left, right, sharp, all] = [0, 0, 0, 1e-6];
    for (const { x, y, speed, big } of cars) {
      const away = Math.hypot(x, y);
      const own = ((0.06 + 0.75 * clamp(speed / 12) ** 1.4) * (big ? 1.6 : 1)) / (1 + (away / 5) ** 1.7);
      const s = side(x, y);
      left += own * (1 - 0.85 * Math.max(0, s));
      right += own * (1 + 0.85 * Math.min(0, s));
      sharp += own * (420 + 110 * speed) * (1.25 - clamp(away / 60));
      all += own;
    }
    loops.left.set(0.75 * Math.tanh(left));
    loops.right.set(0.75 * Math.tanh(right));
    // A wet road hisses.
    for (const filter of tyres) filter.frequency.setTargetAtTime((sharp / all) * (1 + 1.4 * shared.wet) + 200, now, 0.15);
    loops.hum.set(0.2 * busy);

    // ---- People
    loops.voices.set(0.34 * Math.tanh(people.reduce((sum, away) => sum + 1 / (4 + (away / 3) ** 2), 0) * 0.55));
    this.sings -= dt;
    if (sings && this.sings < 0) {
      const away = Math.hypot(sings.x, sings.y);
      this.play(sings.group ? "chick" : "cuckoo", { loud: 0.2 / (1 + (away / 14) ** 2), side: 0.8 * side(sings.x, sings.y), outside: true });
      this.sings = sings.group ? 1.05 : 1.5;
    }

    // ---- The sky
    const gust = 0.6 + 0.25 * Math.sin(time * 0.43) + 0.15 * Math.sin(time * 1.13 + 2);
    loops.wind.set((0.02 + 0.5 * wind ** 1.6) * gust);
    gusts.frequency.setTargetAtTime(170 + 620 * wind * gust, now, 0.3);
    loops.rain.set(0.62 * rain ** 0.7 * (1 - 0.35 * covered));
    loops.patter.set(0.6 * rain ** 0.8 * covered);
    if (flash > 0.35 && now - this.flashed > 1.2) {
      this.flashed = now;
      // The light is there first.
      const far = Math.random();
      this.play("thunder", { loud: storm * (1 - 0.65 * far), side: 0.6 * side(Math.cos(bolt), Math.sin(bolt)), after: 0.4 + 3 * far, outside: true });
    }

    // ---- What lives in the trees
    const out: Outside = { hour, day, climate, place, green: !!place && place.category !== "City life" && place.category !== "Food & nightlife" };
    const dry = 1 - clamp(4 * Math.max(rain, flakes));
    const warmth = climate.warmth(day);
    loops.cicadas.set(between(hour, 5, 18.6) && between(day, 180, 262) ? dry * clamp((warmth - 22) / 3) * (out.green ? 0.4 : 0.16) : 0);
    loops.crickets.set(!between(hour, 5, 18.4) && between(day, 222, 312) ? dry * clamp((warmth - 9) / 5) * (out.green ? 0.3 : 0.12) : 0);
    this.calls -= dt;
    if (this.calls < 0) {
      this.calls = 3 + 9 * Math.random();
      const chances = CALLS.map(([, , often]) => dry * often(out));
      // Some of the time there is nothing.
      let n = Math.random() * Math.max(4, chances.reduce((a, b) => a + b, 0));
      const call = CALLS[chances.findIndex((chance) => (n -= chance) < 0)];
      if (call) this.play(call[0], { loud: call[1] * (0.35 + 0.65 * Math.random()), side: 1.6 * Math.random() - 0.8, outside: true });
    }
    this.strikes -= dt;
    if (this.strikes < 0) {
      const late = lastNight(out);
      this.strikes = late ? 22 : 90 + 120 * Math.random();
      if (place?.hears?.includes("bell") && (late || between(hour, 6, 18.2))) this.play("bell", { loud: 0.4, side: 0.3, outside: true });
    }
  }
}

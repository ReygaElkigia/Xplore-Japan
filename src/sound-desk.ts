import { hypot } from "./shapes";

/** What one can set apart: the streets and the sky, the people on them, and what the player does. */
export type Part = "streets" | "crowds" | "own";
const PARTS: Part[] = ["streets", "crowds", "own"];
export const isPart = (name: string): name is Part => PARTS.some((part) => part === name);

/** How much is left of a sound after so many metres, if half of it is left after `half`. */
export const fainter = (away: number, half: number) => 1 / (1 + (away / half) ** 1.7);

/** Where all sounds come together. */
export class Desk {
  readonly context = new AudioContext();
  readonly parts: Record<Part, GainNode>;
  private readonly all = new GainNode(this.context, { gain: 0 });
  /** All but what the player does, which is less behind a menu. */
  private readonly world = new GainNode(this.context, { gain: 0 });

  constructor() {
    const { context, all, world } = this;
    // A clap of thunder right next to a bus is still not too loud.
    const limit = new DynamicsCompressorNode(context, { threshold: -10, knee: 8, ratio: 9, attack: 0.004, release: 0.22 });
    world.connect(all).connect(limit).connect(context.destination);
    const part = (to: AudioNode) => {
      const gain = new GainNode(context);
      gain.connect(to);
      return gain;
    };
    this.parts = { streets: part(world), crowds: part(world), own: part(all) };
  }

  get runs(): boolean {
    return this.context.state === "running";
  }
  /** Without anybody who hears it, nothing has to be worked out. */
  rest(quiet: boolean): void {
    void (quiet ? this.context.suspend() : this.context.resume()).catch(() => {});
  }
  /** How loud everything and each part is, from 0 to 1, and how much of the world one hears. */
  level(all: number, parts: Record<Part, number>, open: number): void {
    const now = this.context.currentTime;
    // Ears notice a change of what is quiet more than of what is loud.
    this.all.gain.setTargetAtTime(all ** 2 * 2.7, now, 0.03);
    for (const part of PARTS) this.parts[part].gain.setTargetAtTime(parts[part] ** 2, now, 0.03);
    this.world.gain.setTargetAtTime(open, now, 0.25);
  }
}

/** Something that goes on without an end. It only runs while one can hear it. */
export class Loop {
  private readonly gain: GainNode;
  private readonly into: AudioNode[];
  private sources: AudioBufferSourceNode[] = [];
  private on = false;
  private waits = false;
  private rate = 1;

  /** What is all around, such as rain, is played twice at once: another moment of it on the left than on the right. */
  constructor(
    private readonly context: AudioContext,
    private readonly load: () => Promise<AudioBuffer>,
    to: AudioNode,
    around = false,
  ) {
    this.gain = new GainNode(context, { gain: 0 });
    this.gain.connect(to);
    this.into = around ? [-0.8, 0.8].map((pan) => new StereoPannerNode(context, { pan })) : [this.gain];
    if (around) for (const side of this.into) side.connect(this.gain);
  }

  /** From now on it is as loud as this, and goes at so many times its speed. */
  set(loud: number, { rate = 1, soon = 0.12 } = {}): void {
    const { context, gain, sources } = this;
    const now = context.currentTime;
    this.on = loud > 0.0015;
    gain.gain.setTargetAtTime(this.on ? loud : 0, now, soon);
    if (rate !== this.rate) for (const { playbackRate } of sources) playbackRate.setTargetAtTime(rate, now, 0.12);
    this.rate = rate;
    if (this.on && !sources.length && !this.waits) void this.start();
    else if (!this.on && sources.length) {
      // By then, it has faded away.
      for (const source of sources) source.stop(now + 8 * soon);
      this.sources = [];
    }
  }
  private async start(): Promise<void> {
    this.waits = true;
    try {
      const buffer = await this.load();
      this.waits = false;
      if (!this.on) return;
      const from = Math.random() * buffer.duration;
      this.sources = this.into.map((to, i) => {
        const source = new AudioBufferSourceNode(this.context, { buffer, loop: true, playbackRate: this.rate });
        source.connect(to);
        source.start(0, (from + (i * buffer.duration) / 2) % buffer.duration);
        return source;
      });
    } catch (err) {
      // The streets are worth a walk without it, too. In a while, it is tried once more.
      console.warn("Could not load a sound", err);
      setTimeout(() => (this.waits = false), 20_000);
    }
  }
}

/** Where something is heard from. */
export class Spot {
  /** What is to be heard goes in here. */
  readonly in: BiquadFilterNode;
  private readonly gain: GainNode;
  private readonly pan: StereoPannerNode;

  constructor(
    private readonly context: AudioContext,
    to: AudioNode,
  ) {
    this.in = new BiquadFilterNode(context, { type: "lowpass", frequency: 9_000, Q: 0.3 });
    this.gain = new GainNode(context, { gain: 0 });
    this.pan = new StereoPannerNode(context);
    this.in.connect(this.gain).connect(this.pan).connect(to);
  }

  /** So many metres to the right of the player and ahead of them. What is far away or behind them is duller. At once if `soon` is 0. */
  put(right: number, ahead: number, loud: number, soon = 0.1): void {
    const away = hypot(right, ahead);
    const now = this.context.currentTime;
    const behind = Math.max(0, -ahead / Math.max(1, away));
    // Right next to one's head, both ears hear it.
    const pan = (0.92 * right) / hypot(1.2, away);
    for (const [what, to] of [[this.gain.gain, loud], [this.pan.pan, pan], [this.in.frequency, (1_100 + 10_000 * Math.exp(-away / 22)) * (1 - 0.45 * behind)]] as const) {
      if (soon) what.setTargetAtTime(to, now, soon);
      else what.setValueAtTime(to, now);
    }
  }
}

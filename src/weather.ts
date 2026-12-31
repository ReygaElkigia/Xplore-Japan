import { Cartesian3 } from "cesium";
import type { Daylight } from "./daylight";
import { shared } from "./shared";

export type Kind = "clear" | "cloudy" | "rain" | "storm" | "fog" | "snow";
export const KINDS: Record<Kind, string> = { clear: "Clear", cloudy: "Cloudy", rain: "Rain", storm: "Thunderstorm", fog: "Fog", snow: "Snow" };

type Air = Pick<typeof shared, "cloud" | "rain" | "flakes" | "fog" | "storm" | "wind">;
const AIR: Record<Kind, Air> = {
  clear: { cloud: 0.26, rain: 0, flakes: 0, fog: 0, storm: 0, wind: 0.2 },
  cloudy: { cloud: 0.86, rain: 0, flakes: 0, fog: 0, storm: 0, wind: 0.35 },
  rain: { cloud: 1, rain: 0.55, flakes: 0, fog: 0.05, storm: 0.1, wind: 0.35 },
  storm: { cloud: 1, rain: 1, flakes: 0, fog: 0.08, storm: 1, wind: 0.95 },
  fog: { cloud: 0.72, rain: 0, flakes: 0, fog: 0.8, storm: 0, wind: 0.05 },
  snow: { cloud: 0.97, rain: 0, flakes: 0.7, fog: 0.06, storm: 0, wind: 0.2 },
};
const NAMES = Object.keys(AIR.clear) as (keyof Air)[];

/** Chances of clear, clouds, rain, thunder, fog and snow, for January to December. */
const TOKYO: number[][] = [
  [8, 3, 1, 0, 0.2, 0.6], [7, 3, 1.5, 0, 0.2, 0.8], [5, 4, 3, 0.3, 0.4, 0.1], [5, 4, 3, 0.4, 0.4, 0], [6, 4, 2.5, 0.5, 0.3, 0], [2, 5, 6, 0.8, 0.5, 0],
  [4, 4, 3, 1.6, 0.2, 0], [5, 3, 2, 2, 0.1, 0], [3, 4, 5, 1.5, 0.3, 0], [5, 4, 3, 0.4, 0.5, 0], [6, 3, 2, 0.1, 0.8, 0], [8, 3, 1, 0, 0.4, 0.2],
];
/** The same where it snows a lot. */
const SNOWY = (month: number) => (month < 2 || month === 11 ? [2, 3, 0.4, 0, 0.3, 6] : month === 2 ? [3, 4, 1, 0, 0.4, 3] : month === 10 ? [3, 4, 3, 0.2, 0.5, 1] : TOKYO[month]);

/** The weather around the player. It changes by itself every few minutes, as the season and the region have it. */
export class Weather {
  /** What the player chose, or undefined for weather that changes. */
  private choice?: Kind;
  private now: Kind = "clear";
  /** Seconds until the next change. */
  private left = 300;
  /** Seconds that a change takes. */
  private slow = 45;
  private table: () => number[] = () => TOKYO[0];
  /** How much old snow lies here in this season, and whether it stays frozen. */
  private lying: () => number = () => 0;
  private bolt = 8;

  /** What it is like outside, such as "Rain". */
  get label(): string {
    return KINDS[this.now];
  }

  choose(kind: Kind | undefined): void {
    if (this.choice === kind) return;
    this.choice = kind;
    // Someone who asks for rain wants to see it.
    this.slow = 3;
    if (kind) this.now = kind;
    this.left = Math.min(this.left, 240);
  }

  /** Arrival at a place, where the weather has been as it is for a while. */
  arrive(daylight: Daylight): void {
    this.table = () => {
      const { month, day, climate } = daylight;
      const warmth = climate.warmth(day);
      const chances = climate.snowy || warmth < 1 ? SNOWY(month) : TOKYO[month];
      return warmth > 9 ? [...chances.slice(0, 5), 0] : chances;
    };
    this.lying = () => {
      const [from, more] = daylight.climate.snowline(daylight.day);
      Cartesian3.fromElements(from, 1 / more, 0, shared.snowline);
      return 0.8 * Math.min(1, Math.max(0, -from / more));
    };
    this.now = this.choice ?? this.draw();
    this.left = 150 + Math.random() * 240;
    Object.assign(shared, AIR[this.now]);
    shared.wet = shared.rain ? 0.6 + 0.4 * shared.rain : 0;
    shared.snow = Math.max(shared.flakes ? 0.75 : 0, this.lying());
    shared.flash = 0;
  }

  /** The map has fine weather. */
  leave(): void {
    Object.assign(shared, AIR.clear, { wet: 0, snow: 0, flash: 0 });
  }

  private draw(): Kind {
    const chances = this.table();
    let pick = Math.random() * chances.reduce((a, b) => a + b, 0);
    return (Object.keys(AIR) as Kind[])[chances.findIndex((n) => (pick -= n) < 0)] ?? "clear";
  }

  update(dt: number): void {
    this.left -= dt;
    if (this.left < 0 && !this.choice) {
      const next = this.draw();
      // Rain does not fall from a blue sky.
      const falls = (kind: Kind) => kind === "rain" || kind === "storm" || kind === "snow";
      this.now = falls(next) && this.now === "clear" ? "cloudy" : next;
      this.left = this.now === "cloudy" && falls(next) ? 60 : 200 + Math.random() * 340;
      this.slow = 45;
    }
    const to = AIR[this.now];
    for (const name of NAMES) {
      // The clouds come before the rain, and leave after it.
      const late = name === "rain" || name === "flakes" || name === "storm";
      const goal = late && shared.cloud < 0.7 ? 0 : name === "cloud" && Math.max(shared.rain, shared.flakes) > 0.12 ? Math.max(to.cloud, 0.9) : to[name];
      shared[name] += (goal - shared[name]) * (1 - Math.exp(-dt / (this.slow * (late ? 0.45 : 0.6))));
      if (Math.abs(goal - shared[name]) < 0.004) shared[name] = goal;
    }

    const quick = this.slow < 10 ? 0.12 : 1;
    const drift = (name: "wet" | "snow", goal: number, seconds: number) => {
      shared[name] += (goal - shared[name]) * (1 - Math.exp(-dt / (seconds * quick)));
      if (goal === 0 && shared[name] < 0.004) shared[name] = 0;
    };
    const { rain, flakes, fog } = shared;
    const old = this.lying();
    if (rain > 0.03) drift("wet", Math.min(1, 0.55 + 0.5 * rain), 30);
    else drift("wet", shared.snow > 0.05 && flakes < 0.05 ? (old ? 0.12 : 0.35) : fog > 0.4 ? 0.25 : 0, 130);
    if (flakes > 0.03) drift("snow", Math.max(old, 0.45 + 0.55 * flakes), 70);
    else drift("snow", old, rain > 0.1 ? 40 : 200);

    this.thunder(dt);
  }

  private thunder(dt: number): void {
    this.bolt -= dt;
    if (shared.storm > 0.6 && this.bolt < 0) {
      this.bolt = 4 + Math.random() * 13;
      shared.bolt = Math.random() * 6.283;
    }
    // A stroke flickers three times within half a second.
    const since = this.bolt;
    const beat = Math.sin(performance.now() * 0.045) > -0.2 ? 1 : 0.25;
    if (since < 0.42 && since > 0 && shared.storm > 0.6) shared.flash = beat * (0.4 + since);
    else shared.flash = Math.max(0, shared.flash - dt * 5);
  }
}

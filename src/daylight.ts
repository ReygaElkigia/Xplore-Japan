import { Cartesian3, type Clock, DirectionalLight, JulianDate, Matrix3, type Scene, Simon1994PlanetaryPositions, SunLight, Transforms } from "cesium";
import { Climate } from "./climate";
import { shared } from "./shared";

/** How the clock runs: with the one in Japan, a day in 24 minutes, or not at all. */
export type Pace = "japan" | "fast" | "still";

/** The time of year: the real one, or a day in the middle of a season. */
export type Season = "auto" | "spring" | "summer" | "autumn" | "winter";
/** Month and day of each. */
const SEASONS: Record<Exclude<Season, "auto">, [number, number]> = { spring: [3, 4], summer: [6, 25], autumn: [10, 20], winter: [0, 20] };

/** Days since the first of January. */
const CHRISTMAS = 358;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Japan has one time zone, nine hours ahead, and no summer time. */
const JAPAN = 9 * HOUR;
const { PI, asin, min, max } = Math;

type RGB = [number, number, number];
interface Sky {
  /** Height of the sun over the horizon, in degrees. */
  at: number;
  sun: RGB;
  /** Light from above and from below. */
  sky: RGB;
  bounce: RGB;
  zenith: RGB;
  horizon: RGB;
  /** Around the place where the sun comes up or goes down. */
  glow: RGB;
}
/** A clear day, in linear light. Between two rows the colours blend. */
const SKIES: Sky[] = [
  { at: -18, sun: [0, 0, 0], sky: [0.034, 0.047, 0.082], bounce: [0.024, 0.025, 0.032], zenith: [0.0032, 0.0062, 0.017], horizon: [0.026, 0.031, 0.05], glow: [0, 0, 0] },
  { at: -12, sun: [0, 0, 0], sky: [0.04, 0.057, 0.105], bounce: [0.028, 0.031, 0.042], zenith: [0.006, 0.013, 0.04], horizon: [0.042, 0.055, 0.1], glow: [0.05, 0.022, 0.012] },
  { at: -6, sun: [0, 0, 0], sky: [0.1, 0.14, 0.255], bounce: [0.07, 0.08, 0.115], zenith: [0.022, 0.055, 0.165], horizon: [0.14, 0.185, 0.32], glow: [0.6, 0.2, 0.05] },
  { at: -3, sun: [0, 0, 0], sky: [0.185, 0.215, 0.33], bounce: [0.125, 0.125, 0.15], zenith: [0.045, 0.1, 0.26], horizon: [0.29, 0.29, 0.39], glow: [1.05, 0.36, 0.08] },
  { at: -0.6, sun: [0, 0, 0], sky: [0.285, 0.3, 0.405], bounce: [0.19, 0.175, 0.185], zenith: [0.075, 0.15, 0.35], horizon: [0.42, 0.38, 0.42], glow: [1.35, 0.52, 0.13] },
  { at: 2, sun: [0.95, 0.38, 0.11], sky: [0.37, 0.39, 0.485], bounce: [0.25, 0.225, 0.215], zenith: [0.1, 0.2, 0.44], horizon: [0.5, 0.47, 0.47], glow: [1.35, 0.62, 0.2] },
  { at: 6, sun: [1.42, 0.78, 0.34], sky: [0.46, 0.5, 0.6], bounce: [0.31, 0.285, 0.265], zenith: [0.125, 0.26, 0.54], horizon: [0.54, 0.55, 0.57], glow: [1.05, 0.6, 0.27] },
  { at: 14, sun: [1.5, 1.14, 0.79], sky: [0.54, 0.6, 0.71], bounce: [0.36, 0.34, 0.315], zenith: [0.145, 0.31, 0.635], horizon: [0.52, 0.6, 0.7], glow: [0.62, 0.46, 0.28] },
  { at: 24, sun: [1.45, 1.27, 1.01], sky: [0.59, 0.66, 0.77], bounce: [0.39, 0.37, 0.34], zenith: [0.158, 0.336, 0.675], horizon: [0.5, 0.62, 0.76], glow: [0.36, 0.3, 0.2] },
  { at: 45, sun: [1.42, 1.3, 1.1], sky: [0.6, 0.67, 0.78], bounce: [0.4, 0.38, 0.35], zenith: [0.16, 0.34, 0.68], horizon: [0.5, 0.62, 0.77], glow: [0.28, 0.25, 0.19] },
  { at: 75, sun: [1.46, 1.36, 1.17], sky: [0.62, 0.69, 0.79], bounce: [0.43, 0.41, 0.37], zenith: [0.15, 0.335, 0.7], horizon: [0.52, 0.64, 0.78], glow: [0.25, 0.23, 0.19] },
];

/** Share of windows with a lamp on, and of shops that are open, by the hour. */
const HOURS = {
  homes: [[0, 0.3], [2, 0.08], [4.5, 0.05], [6, 0.3], [7.5, 0.35], [9, 0.12], [16, 0.16], [18, 0.5], [20, 0.68], [22, 0.6], [24, 0.3]],
  offices: [[0, 0.12], [3, 0.05], [6, 0.06], [8.5, 0.6], [12, 0.8], [18, 0.82], [20, 0.55], [22, 0.28], [24, 0.12]],
  shops: [[0, 0.62], [3, 0.4], [6, 0.3], [8, 0.5], [10, 0.95], [21, 1], [23, 0.82], [24, 0.62]],
};
const byHour = (rows: number[][], hour: number) => {
  const i = Math.max(1, rows.findIndex(([at]) => at >= hour));
  const [[a, from], [b, to]] = [rows[i - 1], rows[i]];
  return from + ((to - from) * (hour - a)) / (b - a);
};

export const smooth = (low: number, high: number, x: number) => {
  const t = min(1, max(0, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
};
const bright = ({ x, y, z }: Cartesian3) => x * 0.2126 + y * 0.7152 + z * 0.0722;

/** The clock, and with it the sun, the moon and the colours of the sky. */
export class Daylight {
  /** Milliseconds, as the clocks of computers count them. */
  private now = Date.now();
  private pace: Pace = "japan";
  /** The time of year that was asked for. */
  season: Season = "auto";
  /** When spring and autumn come at this place. */
  climate = new Climate();
  private readonly sunLight = new SunLight();
  private readonly moonLight = new DirectionalLight({ direction: new Cartesian3(0, 0, -1) });
  /** Height of the sun over the horizon, in degrees. */
  height = 45;

  constructor(
    private readonly scene: Scene,
    private readonly clock: Clock,
  ) {}

  /** `hour` counts for the paces that do not follow the real clock. */
  set(pace: Pace, hour: number): void {
    const before = this.pace;
    this.pace = pace;
    if (pace === "japan") this.now = Date.now();
    else if (pace === "still" || before === "japan" || Math.abs(this.hour - hour) > 0.2) {
      const today = Date.now() + JAPAN;
      this.now = today - (today % DAY) + hour * HOUR - JAPAN;
    }
  }

  /** Whole days between today and the day whose sun shines. */
  private get shift(): number {
    const { season, climate } = this;
    if (season === "auto") return 0;
    // Who asks for spring wants to see blossom, also in the north, and in winter the lights in the trees.
    const later = season === "spring" ? climate.spring : season === "autumn" ? -climate.autumn : 0;
    const date = season === "winter" && climate.lit(CHRISTMAS) && !climate.lit(SEASONS.winter[1]) ? [11, 25] as const : SEASONS[season];
    return Math.floor(Date.UTC(new Date().getUTCFullYear(), ...date) / DAY + later) - Math.floor((Date.now() + JAPAN) / DAY);
  }

  /** The hour in Japan, 0 to 24. */
  get hour(): number {
    return (((this.pace === "japan" ? Date.now() : this.now) + JAPAN) % DAY) / HOUR;
  }

  /** Month in Japan, 0 for January. */
  get month(): number {
    return new Date(this.now + this.shift * DAY + JAPAN).getUTCMonth();
  }

  /** Days since the first of January. */
  get day(): number {
    const now = new Date(this.now + this.shift * DAY + JAPAN);
    return (Date.UTC(2001, now.getUTCMonth(), now.getUTCDate()) - Date.UTC(2001, 0, 1)) / DAY;
  }

  /** Such as 18:42. */
  get label(): string {
    return new Date(this.now + JAPAN).toISOString().slice(11, 16);
  }

  /** The map looks best in the morning. */
  morning(): void {
    this.clock.currentTime = JulianDate.fromIso8601("2026-04-10T00:20:00Z");
    this.scene.light = this.sunLight;
  }

  private readonly toSun = new Cartesian3();
  private readonly toMoon = new Cartesian3();
  /** Sets `shared` to the light of this moment for someone who has `up` overhead. */
  update(dt: number, up: Cartesian3): void {
    if (this.pace === "japan") this.now = Date.now();
    else if (this.pace === "fast") this.now += dt * 60_000;
    const time = (this.clock.currentTime = JulianDate.fromDate(new Date(this.now + this.shift * DAY), this.clock.currentTime));
    const turn = Transforms.computeIcrfToFixedMatrix(time) ?? Transforms.computeTemeToPseudoFixedMatrix(time);
    const { toSun, toMoon } = this;
    Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(time, toSun);
    Simon1994PlanetaryPositions.computeMoonPositionInEarthInertialFrame(time, toMoon);
    for (const way of [toSun, toMoon]) Cartesian3.normalize(Matrix3.multiplyByVector(turn, way, way), way);
    const height = (asin(Cartesian3.dot(toSun, up)) * 180) / PI;
    const moonHeight = (asin(Cartesian3.dot(toMoon, up)) * 180) / PI;
    this.height = height;

    const next = max(1, SKIES.findIndex((s) => s.at >= height));
    const [a, b] = height >= SKIES.at(-1)!.at ? [SKIES.at(-1)!, SKIES.at(-1)!] : [SKIES[next - 1], SKIES[next]];
    const share = a === b ? 0 : min(1, max(0, (height - a.at) / (b.at - a.at)));
    for (const name of ["sun", "sky", "bounce", "zenith", "horizon", "glow"] as const) {
      const [from, to] = [a[name], b[name]];
      Cartesian3.fromElements(from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share, from[2] + (to[2] - from[2]) * share, shared[name]);
    }
    shared.hour = this.hour;
    // In Tokyo, cherry trees bloom around the first of April, and by Christmas the last leaves have fallen.
    const { day, climate } = this;
    const [late, early] = [day - climate.spring, day + climate.autumn];
    if (climate.southern) Cartesian3.fromElements(1, 1, 0, shared.flowers);
    else Cartesian3.fromElements(max(smooth(316, 342, early), 1 - smooth(72, 98, late)), smooth(100, 112, late) * (1 - smooth(134, 150, late)), smooth(150, 164, late) * (1 - smooth(196, 214, late)), shared.flowers);
    if (climate.southern) Cartesian3.fromElements(1, 0, 0, shared.season);
    else Cartesian3.fromElements(smooth(90, 118, late) * (1 - smooth(322, 356, early)), smooth(296, 322, early), smooth(80, 88, late) * (1 - smooth(101, 108, late)), shared.season);
    for (const name of ["homes", "offices", "shops"] as const) shared[name] = byHour(HOURS[name], shared.hour);
    const dark = 1 - smooth(-4, 3.5, height);
    const { cloud, rain, flakes, fog, storm } = shared;

    // A closed blanket of clouds: grey light from everywhere, and no shadows.
    const { sun, sky, bounce, zenith, horizon, glow } = shared;
    const closed = smooth(0.55, 0.95, cloud);
    if (closed > 0) {
      const level = bright(sky) + bright(sun) * 0.26 * smooth(0, 25, height);
      const gloom = 1 - 0.3 * rain - 0.28 * storm - 0.1 * flakes;
      const grey = (to: Cartesian3, r: number, g: number, b_: number) => {
        const k = level * gloom;
        Cartesian3.fromElements(to.x + (r * k - to.x) * closed, to.y + (g * k - to.y) * closed, to.z + (b_ * k - to.z) * closed, to);
      };
      grey(sky, 0.84, 0.9, 0.98);
      grey(bounce, 0.52, 0.53, 0.55);
      // Over a city the clouds give back the light of the streets.
      const city = 0.014 * dark * closed;
      grey(zenith, 0.5, 0.55, 0.62);
      grey(horizon, 0.66, 0.71, 0.77);
      for (const c of [zenith, horizon]) Cartesian3.fromElements(c.x + city * 1.25, c.y + city, c.z + city * 0.85, c);
      Cartesian3.multiplyByScalar(sun, 1 - 0.985 * closed, sun);
      Cartesian3.multiplyByScalar(glow, 1 - 0.9 * closed, glow);
    } else Cartesian3.multiplyByScalar(sun, 1 - 0.25 * smooth(0.3, 0.55, cloud), sun);
    if (fog > 0) Cartesian3.multiplyByScalar(sun, 1 - 0.8 * fog, sun);
    // The street lamps also come on when the sky turns black at noon.
    shared.night = max(dark, 0.75 * closed * smooth(0.5, 1, storm), 0.45 * smooth(0.5, 1, fog));
    const [r, g, b_] = climate.lit(day) ?? [0, 0, 0];
    // They go out at midnight.
    const on = smooth(0.3, 0.75, dark) * (this.hour > 12 ? 1 : 0);
    Cartesian3.fromElements(r * on, g * on, b_ * on, shared.lights);
    shared.stars = (1 - smooth(-14, -6, height)) * (1 - smooth(0.2, 0.7, cloud)) * (1 - fog);

    // The moon takes over after the last ray of the sun.
    const full = (1 - Cartesian3.dot(toSun, toMoon)) / 2;
    const moonlight = height < -1 ? smooth(2, 16, moonHeight) * (0.15 + 0.85 * full) * smooth(-2, -9, height) * (1 - 0.95 * closed) * (1 - fog) : 0;
    shared.moon.x = toMoon.x;
    shared.moon.y = toMoon.y;
    shared.moon.z = toMoon.z;
    shared.moon.w = (0.25 + 0.75 * dark) * (1 - closed);
    if (height > -0.6) this.scene.light = this.sunLight;
    else {
      this.scene.light = this.moonLight;
      Cartesian3.negate(moonlight > 0 ? toMoon : up, this.moonLight.direction);
      Cartesian3.fromElements(0.105 * moonlight, 0.135 * moonlight, 0.2 * moonlight, sun);
    }
    if (shared.flash > 0) {
      // Lightning: for a moment everything is as bright as by day.
      const light = shared.flash * 0.8;
      for (const [c, k] of [[sky, 1], [bounce, 0.35], [zenith, 0.55], [horizon, 0.8]] as const) Cartesian3.fromElements(c.x + light * k * 0.78, c.y + light * k * 0.86, c.z + light * k, c);
    }
  }

  /** Whether anything throws a shadow that one can see. */
  get shadows(): boolean {
    return bright(shared.sun) > 0.012;
  }
}

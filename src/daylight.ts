import { Cartesian3, type Clock, DirectionalLight, JulianDate, Matrix3, type Scene, Simon1994PlanetaryPositions, SunLight, Transforms } from "cesium";
import { MOST_OPEN } from "./bays";
import { Climate } from "./climate";
import { ROOM, shared } from "./shared";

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
/**
 * A clear day, in linear light. Between two rows the colours blend. The sun is some four times as bright as all of the
 * blue sky, as it is outdoors: that, and nothing else, makes shadows look like those in a photo.
 */
const SKIES: Sky[] = [
  { at: -18, sun: [0, 0, 0], sky: [0.075, 0.088, 0.118], bounce: [0.053, 0.048, 0.048], zenith: [0.0032, 0.0062, 0.017], horizon: [0.026, 0.031, 0.05], glow: [0, 0, 0] },
  { at: -12, sun: [0, 0, 0], sky: [0.079, 0.094, 0.133], bounce: [0.056, 0.053, 0.055], zenith: [0.006, 0.013, 0.04], horizon: [0.042, 0.055, 0.1], glow: [0.05, 0.022, 0.012] },
  { at: -6, sun: [0, 0, 0], sky: [0.108, 0.137, 0.225], bounce: [0.074, 0.078, 0.1], zenith: [0.022, 0.055, 0.155], horizon: [0.13, 0.17, 0.29], glow: [0.6, 0.2, 0.05] },
  { at: -3, sun: [0, 0, 0], sky: [0.155, 0.185, 0.28], bounce: [0.108, 0.108, 0.13], zenith: [0.042, 0.095, 0.235], horizon: [0.26, 0.265, 0.35], glow: [1.05, 0.36, 0.08] },
  { at: 0, sun: [0, 0, 0], sky: [0.22, 0.24, 0.325], bounce: [0.155, 0.145, 0.155], zenith: [0.07, 0.14, 0.31], horizon: [0.38, 0.35, 0.385], glow: [1.35, 0.52, 0.13] },
  { at: 2, sun: [1.05, 0.44, 0.13], sky: [0.265, 0.29, 0.375], bounce: [0.2, 0.18, 0.175], zenith: [0.088, 0.18, 0.375], horizon: [0.45, 0.425, 0.435], glow: [1.45, 0.66, 0.21] },
  { at: 6, sun: [1.85, 1.02, 0.45], sky: [0.32, 0.36, 0.455], bounce: [0.25, 0.225, 0.21], zenith: [0.105, 0.225, 0.45], horizon: [0.51, 0.52, 0.55], glow: [1.2, 0.68, 0.3] },
  { at: 14, sun: [2.2, 1.66, 1.12], sky: [0.38, 0.445, 0.565], bounce: [0.295, 0.27, 0.245], zenith: [0.12, 0.265, 0.535], horizon: [0.52, 0.6, 0.7], glow: [0.75, 0.55, 0.33] },
  { at: 24, sun: [2.3, 1.98, 1.54], sky: [0.42, 0.495, 0.635], bounce: [0.32, 0.297, 0.268], zenith: [0.13, 0.285, 0.575], horizon: [0.53, 0.65, 0.79], glow: [0.45, 0.38, 0.26] },
  { at: 45, sun: [2.38, 2.2, 1.88], sky: [0.435, 0.52, 0.675], bounce: [0.335, 0.315, 0.285], zenith: [0.13, 0.285, 0.58], horizon: [0.54, 0.67, 0.83], glow: [0.36, 0.33, 0.26] },
  { at: 75, sun: [2.44, 2.3, 2.02], sky: [0.45, 0.535, 0.69], bounce: [0.355, 0.335, 0.3], zenith: [0.12, 0.275, 0.585], horizon: [0.56, 0.69, 0.84], glow: [0.33, 0.31, 0.26] },
];

/** Share of windows with a lamp on, and of shops that are open, by the hour. */
const HOURS = {
  homes: [[0, 0.3], [2, 0.08], [4.5, 0.05], [6, 0.3], [7.5, 0.35], [9, 0.12], [16, 0.16], [18, 0.5], [20, 0.68], [22, 0.6], [24, 0.3]],
  offices: [[0, 0.12], [3, 0.05], [6, 0.06], [8.5, 0.6], [12, 0.8], [18, 0.82], [20, 0.55], [22, 0.28], [24, 0.12]],
  shops: [[0, 0.62], [3, 0.4], [6, 0.3], [8, 0.5], [10, MOST_OPEN], [21, MOST_OPEN], [23, 0.82], [24, 0.62]],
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
/** How long a camera exposes in such a light. It leaves the night darker than the day, as eyes do. */
const exposure = (level: number) => 1 / (0.96 + 0.5 * level);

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
    shared.cold = climate.cold(day);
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
      const level = bright(sky) + bright(sun) * 0.24 * smooth(0, 25, height);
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
    if (height > 0) this.scene.light = this.sunLight;
    else {
      this.scene.light = this.moonLight;
      Cartesian3.negate(moonlight > 0 ? toMoon : up, this.moonLight.direction);
      // Faint enough that its shadows do not stand out between the lamps of a town.
      Cartesian3.fromElements(0.046 * moonlight, 0.059 * moonlight, 0.086 * moonlight, sun);
    }
    shared.store = exposure(bright(sky) + 0.6 * bright(sun)) / ROOM;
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

import { isSouthern } from "./avenue";
import type { Light } from "./mesh";
import { hypot } from "./shapes";

/** Mean temperatures in Tokyo, from January to December. */
const TOKYO = [5.4, 6.1, 9.4, 14.3, 18.8, 21.9, 25.7, 26.9, 23.3, 18, 12.5, 7.7];
/** Degrees that the air cools with every metre up. */
const COOLER = 0.0058;
const share = (value: number, from: number, to: number) => Math.min(1, Math.max(0, (value - from) / (to - from)));

/** Small lamps by the thousand on the trees of an avenue, in the evenings of winter. */
export interface Lights {
  color: Light;
  /** The first and the last day, counted from 1 January as 0. */
  from: number;
  to: number;
}
/** Where they are, as longitude, latitude and metres around it. Dates are about those of the last years. */
const LIGHTS: (Lights & { lon: number; lat: number; metres: number })[] = [
  { lon: 140.8675, lat: 38.2654, metres: 480, from: 334, to: 364, color: [1, 0.6, 0.24] }, // Pageant of Starlight on Jozenji Avenue
  { lon: 135.4995, lat: 34.699, metres: 700, from: 306, to: 364, color: [1, 0.72, 0.4] }, // Midosuji
  { lon: 139.7635, lat: 35.6815, metres: 420, from: 317, to: 45, color: [1, 0.66, 0.32] }, // Marunouchi, in front of Tokyo Station
  { lon: 139.765, lat: 35.6713, metres: 450, from: 311, to: 10, color: [1, 0.76, 0.48] }, // Ginza
  { lon: 139.811, lat: 35.71, metres: 320, from: 310, to: 358, color: [0.62, 0.76, 1] }, // Around Tokyo Skytree
  { lon: 139.632, lat: 35.457, metres: 620, from: 317, to: 45, color: [1, 0.7, 0.38] }, // Minato Mirai
  { lon: 141.3535, lat: 43.0605, metres: 600, from: 324, to: 72, color: [0.7, 0.82, 1] }, // White Illumination in Sapporo
  { lon: 136.9084, lat: 35.1709, metres: 380, from: 315, to: 45, color: [0.6, 0.78, 1] }, // Hisaya Odori in Nagoya
  { lon: 132.4535, lat: 34.3905, metres: 420, from: 320, to: 2, color: [1, 0.68, 0.36] }, // Peace Boulevard in Hiroshima
  { lon: 130.399, lat: 33.591, metres: 320, from: 315, to: 358, color: [1, 0.68, 0.34] }, // Tenjin
];
export const lightsAt = (lon: number, lat: number): Lights | undefined => LIGHTS.find((at) => hypot((lon - at.lon) * 111_320 * Math.cos((lat * Math.PI) / 180), (lat - at.lat) * 110_950) < at.metres);

/**
 * What a year is like at a place, from its latitude and its metres above the sea. The numbers are
 * fitted to the long-term means of Naha, Tokyo, Sendai and Sapporo. Days count from 1 January.
 */
export class Climate {
  /** Days by which spring comes later than in Tokyo, and autumn sooner. */
  readonly spring: number;
  readonly autumn: number;
  /** Trees never lose their leaves here. */
  readonly southern: boolean;
  /** The north, and the coast that faces the winter winds from Siberia. Elsewhere winters are dry. */
  readonly snowy: boolean;
  private readonly lights?: Lights;

  constructor(
    lon = 139.7,
    private readonly lat = 35.7,
    private readonly height = 0,
  ) {
    const north = lat - 35.7;
    this.spring = Math.min(60, Math.max(-4, north * 5) + height * 0.02);
    this.autumn = Math.min(50, Math.max(-6, north * 4) + height * 0.016);
    this.southern = isSouthern(lat);
    this.lights = lightsAt(lon, lat);
    this.snowy = lat > 39.5 || (lat > 35.3 && lon < 134.6 && lon > 132) || (lat > 36.2 && lon < 139.2);
  }

  /** Mean temperature of a day in °C. */
  warmth(day: number): number {
    const at = ((((day / 365.25) * 12 - 0.5) % 12) + 12) % 12;
    const [i, f] = [Math.floor(at), at % 1];
    // The north is far colder in winter, and only a little cooler in summer.
    const step = 0.85 + 0.35 * Math.cos(((day - 20) / 365.25) * 2 * Math.PI);
    return TOKYO[i] * (1 - f) + TOKYO[(i + 1) % 12] * f + (35.7 - this.lat) * step - this.height * COOLER;
  }

  /** How warmly people dress, from 0 in summer to 1. */
  cold(day: number): number {
    return 1 - share(this.warmth(day), 6.5, 22.5);
  }

  /** The colour of the small lamps on the trees on a day, if there are any. */
  lit(day: number): Light | undefined {
    const { lights } = this;
    if (!lights) return;
    const { from, to, color } = lights;
    return (from < to ? day >= from && day <= to : day >= from || day <= to) ? color : undefined;
  }

  /** Metres above this place from where on old snow lies under a clear sky, and how much more until it covers everything. It follows the cold of the last weeks. */
  snowline(day: number): [from: number, more: number] {
    const [first, last] = this.snowy ? [1.2, -1] : [-2, -9];
    return [(this.warmth(day - 21) - first) / COOLER, (first - last) / COOLER];
  }
}

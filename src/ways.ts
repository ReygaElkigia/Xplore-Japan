import { streetAt } from "./decks";
import { latOf, lonOf, MAP, mapTile, metresPerDegree, xOf, yOf } from "./map-data";
import type { P2, P3 } from "./mesh";
import { roughlyAt } from "./relief";
import { type Box, boxOf, hypot, overlap } from "./shapes";

/** The streets of the map and its roofs without walls, for who measures the houses of the city: in metres from where a trip began. */
export interface Way {
  line: P2[];
  /** Metres along it at each of those points. */
  along: number[];
  /** Half of its width, pavements included. */
  half: number;
  box: Box;
  /** Finds out how high it is, every `EVERY` metres from its beginning. Gives no heights if that takes too long. */
  measure(): Promise<number[]>;
}
export interface Streets {
  ways: Way[];
  roofs: P2[][];
}

export const EVERY = 4;
/** Up to so many metres from where a trip began, houses go by the land as it is made for the game. */
export const NEAR = 250;
/** Nobody waits longer than so many milliseconds for the map. Houses come without it, too. */
const PATIENCE = 6_000;
export const soon = <T>(work: Promise<T>): Promise<T | undefined> => Promise.race([work, new Promise<undefined>((done) => setTimeout(done, PATIENCE))]).catch(() => undefined);
/** The shape of the Earth in metres, as satellites know it. */
const RADIUS = 6_378_137;
const FLAT = 0.00669437999014;

/** Gives where spots are, in metres east, north and up of one of them. As the Earth is round, what is far away is a little lower. */
function seenFrom(lon: number, lat: number): (lon: number, lat: number, height: number) => P3 {
  const radians = Math.PI / 180;
  const inSpace = (lon: number, lat: number, height: number): P3 => {
    const [a, b] = [lon * radians, lat * radians];
    const wide = RADIUS / Math.sqrt(1 - FLAT * Math.sin(b) ** 2);
    return [(wide + height) * Math.cos(b) * Math.cos(a), (wide + height) * Math.cos(b) * Math.sin(a), (wide * (1 - FLAT) + height) * Math.sin(b)];
  };
  const [ox, oy, oz] = inSpace(lon, lat, 0);
  const [sin, cos, high, flat] = [Math.sin(lon * radians), Math.cos(lon * radians), Math.sin(lat * radians), Math.cos(lat * radians)];
  return (...spot) => {
    const [x, y, z] = inSpace(...spot);
    const [dx, dy, dz] = [x - ox, y - oy, z - oz];
    return [dy * cos - dx * sin, dz * flat - (dx * cos + dy * sin) * high, (dx * cos + dy * sin) * flat + dz * high];
  };
}

/** What the map knows around a spot, and how high the land is. Loads its tiles as soon as somebody asks for them. */
export class Surroundings {
  private readonly tiles = new Map<string, Promise<Streets>>();
  private readonly place: ReturnType<typeof seenFrom>;

  constructor(
    private readonly lon: number,
    private readonly lat: number,
  ) {
    this.place = seenFrom(lon, lat);
    // The first houses come from there. The land takes longer than they do, so it is made here as well as for the
    // ground, and nobody has to ask for it. Should something fail, that comes up where it is waited for.
    this.near([-NEAR, -NEAR, NEAR, NEAR]);
    this.land([0, -NEAR, NEAR].flatMap((x) => [0, -NEAR, NEAR].map((y): P2 => [x, y])), true);
  }

  /** All of that in a box, or nothing if that takes too long. */
  async near(box: Box): Promise<Streets> {
    const [perLon, perLat] = metresPerDegree(this.lat);
    const [x0, x1] = [box[0], box[2]].map((east) => Math.floor(xOf(this.lon + east / perLon)));
    const [y0, y1] = [box[3], box[1]].map((north) => Math.floor(yOf(this.lat + north / perLat)));
    const wanted: Promise<Streets>[] = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) wanted.push(this.tile(x, y));
    const all = (await soon(Promise.all(wanted))) ?? [];
    return { ways: all.flatMap(({ ways }) => ways).filter((way) => overlap(way.box, box)), roofs: all.flatMap(({ roofs }) => roofs).filter((ring) => overlap(boxOf(ring), box)) };
  }

  private tile(x: number, y: number): Promise<Streets> {
    const key = `${x}/${y}`;
    const known = this.tiles.get(key);
    if (known) return known;
    const made = this.read(x, y);
    this.tiles.set(key, made);
    // One that did not come may come the next time.
    made.catch(() => this.tiles.delete(key));
    return made;
  }

  private async read(x: number, y: number): Promise<Streets> {
    const { roads, roofs } = await mapTile(MAP, x, y);
    const flat = ([px, py]: P2): P2 => this.place(lonOf(px), latOf(py), 0).slice(0, 2) as P2;
    const ways = roads.filter(({ kind, deck }) => (kind === "road" || kind === "path") && !deck).map(({ points, width }): Way => {
      const line = points.map(flat);
      const along = [0];
      for (let i = 1; i < line.length; i++) along.push(along[i - 1] + hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
      let levels: Promise<number[]> | undefined;
      // Nearly all streets have no house on them, and to read the heights of the land takes a while.
      return { line, along, half: width / 2, box: boxOf(line, width / 2), measure: () => (levels ??= this.levelsOf(points, along)) };
    });
    return { ways, roofs: roofs.map((ring) => ring.map(flat)) };
  }
  /** How high the land is at some spots as it was measured, or as it is `made` for the game. Nothing if that takes too long. */
  async land(spots: P2[], made = false): Promise<number[]> {
    const [perLon, perLat] = metresPerDegree(this.lat);
    return this.heights(spots.flatMap(([x, y]) => [this.lon + x / perLon, this.lat + y / perLat]), made ? streetAt : roughlyAt);
  }
  private async levelsOf(points: P2[], along: number[]): Promise<number[]> {
    const spots: number[] = [];
    for (let s = 0, i = 1; s < along.at(-1)! + EVERY; s += EVERY) {
      while (i < points.length - 1 && along[i] < s) i++;
      const share = Math.min(1, (s - along[i - 1]) / (along[i] - along[i - 1] || 1));
      const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
      spots.push(lonOf(ax + (bx - ax) * share), latOf(ay + (by - ay) * share));
    }
    return this.heights(spots);
  }
  private async heights(spots: number[], heightsAt: (points: Float64Array) => Promise<Float32Array> = roughlyAt): Promise<number[]> {
    const heights = await soon(heightsAt(Float64Array.from(spots)));
    return [...(heights ?? [])].map((height, i) => this.place(spots[i * 2], spots[i * 2 + 1], height)[2]);
  }
}

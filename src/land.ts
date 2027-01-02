import { Cartographic, type CesiumTerrainProvider, HeightmapTerrainData, Math as CesiumMath, RequestErrorEvent, sampleTerrainMostDetailed, type TerrainData } from "cesium";
import type { Front } from "./bays";
import type { Walls } from "./footprints";
import type { LandReply, LandRequest } from "./land.worker";
import type { Net } from "./net";
import { SHARPEST } from "./ground";
import type { GroundPicture } from "./ground-nodes";
import { fromStation, metresPerDegree } from "./map-data";
import { LEVEL } from "./relief";
import type { Paved } from "./road-plan";
import type { Shore } from "./shore-plan";
import type { Furnished, StreetStyle } from "./street-plan";
import type { Square, Wood } from "./woods-plan";

type Question = LandRequest extends infer R ? (R extends LandRequest ? Omit<R, "id"> : never) : never;

/** Finest level that is made from the coarser official terrain. */
const FINEST = LEVEL + 2;
const SIZE = 65;
/** Whether a tile right below LEVEL is made here although the official terrain has it, because it lacks our squares and roads. */
const isRedone = (x: number, y: number) => fromStation(((x + 0.5) * 180) / 2 ** (LEVEL + 1) - 180, 90 - ((y + 0.5) * 180) / 2 ** (LEVEL + 1)) < 520;

/**
 * Finer ground than there is gets worked out from the tile above it. Cesium only finishes that one first
 * when it says so itself, and plain heights do not. The finer tile then waited for ever, and arriving in
 * a place took until the longest time was up.
 */
Object.defineProperty(HeightmapTerrainData.prototype, "canUpsample", {
  get(this: { _mesh?: object }) {
    return this._mesh !== undefined;
  },
});

/**
 * The edges of tiles hang down to hide gaps. The ground gives way to the streets on it, see draw-order.ts, but what
 * is upright does not, and showed as a thin line. Between the finest tiles a gap is a few millimetres wide, so there
 * an edge of a centimetre will do.
 */
Object.defineProperty(HeightmapTerrainData.prototype, "_skirtHeight", {
  get(this: { hem?: number }) {
    return this.hem;
  },
  set(this: HeightmapTerrainData & { hem?: number }, high?: number) {
    // Cesium takes tiles with fewer points for coarser ones.
    const long = high && (high * this._width) / SIZE;
    this.hem = long && long < 0.4 ? 0.01 : long;
  },
});

/** The heights of the tiles that are made here, from the north-west. */
const exact = new WeakMap<HeightmapTerrainData, Float32Array>();
const heightmap = (buffer: Float32Array, size: number, childTileMask: number, createdByUpsampling = false): HeightmapTerrainData => {
  const data = new HeightmapTerrainData({ buffer, width: size, height: size, childTileMask, createdByUpsampling });
  exact.set(data, buffer);
  return data;
};

/**
 * The finest tiles are cut out of the ones above them. Cesium gives each of them as many points as those have, and the
 * chip went through eight thousand triangles for a piece of ground of nineteen metres, all of them flat parts of the
 * same few. Here a tile takes over just the points that are there.
 */
const { upsample } = HeightmapTerrainData.prototype;
HeightmapTerrainData.prototype.upsample = function (scheme, x, y, level, toX, toY, toLevel) {
  const heights = exact.get(this);
  const half = (this._width - 1) / 2;
  if (!heights || half % 2 || toLevel !== level + 1) return upsample.call(this, scheme, x, y, level, toX, toY, toLevel);
  const [left, top] = [(toX - 2 * x) * half, (toY - 2 * y) * half];
  const part = new Float32Array((half + 1) ** 2).map((_, i) => heights[(top + Math.floor(i / (half + 1))) * this._width + left + (i % (half + 1))]);
  return Promise.resolve(heightmap(part, half + 1, 0, true));
};

/**
 * For a tile that got lost on its way, as the line was down. When Cesium gets nothing, it asks again later. Otherwise
 * it made such a tile out of a coarser one for good, with a worker whose own file did not come then either, and every
 * place waited for that until the longest time was up.
 */
const askAgain = () => new Promise<TerrainData>((done) => setTimeout(done, 1_000));

/** The ground with level roads, see relief.ts. */
export class Land {
  private readonly worker = new Worker(new URL("./land.worker.ts", import.meta.url), { type: "module" });
  private readonly waiting = new Map<number, (reply: LandReply) => void>();
  private next = 0;
  private readonly official: CesiumTerrainProvider["getTileDataAvailable"];

  constructor(private readonly terrain: CesiumTerrainProvider) {
    this.worker.onmessage = ({ data }: MessageEvent<LandReply>) => {
      this.waiting.get(data.id)?.(data);
      this.waiting.delete(data.id);
    };
    const official = (this.official = terrain.getTileDataAvailable.bind(terrain));
    const request = terrain.requestTileGeometry.bind(terrain);
    /** Whether tiles are made here, mostly because the official terrain is no finer than their ancestor. */
    const ours = (x: number, y: number, level: number) => {
      if (level <= LEVEL) return false;
      const up = (to: number) => official(x >> (level - to), y >> (level - to), to);
      return up(LEVEL) === true && (up(LEVEL + 1) === false || isRedone(x >> (level - LEVEL - 1), y >> (level - LEVEL - 1)));
    };
    terrain.getTileDataAvailable = (x, y, level) => (ours(x, y, level) ? level <= FINEST : official(x, y, level));
    // Below the finest pictures there is nothing more to see, so tiles need not be cut up any further.
    const error = terrain.getLevelMaximumGeometricError.bind(terrain);
    terrain.getLevelMaximumGeometricError = (level) => error(level) * (level < SHARPEST ? 1 : 0.001);
    terrain.requestTileGeometry = (x, y, level, throttle) => {
      if (!ours(x, y, level))
        return request(x, y, level, throttle)?.catch((err: unknown) => {
          if (err instanceof RequestErrorEvent && !err.statusCode) return askAgain();
          throw err;
        });
      if (this.waiting.size > 24) return undefined; // Cesium asks again later.
      return this.ask({ what: "tile", x, y, level, size: SIZE }).then((buffer) => {
        if (!buffer) throw new Error("No terrain here");
        return heightmap(buffer, SIZE, level < FINEST ? 15 : 0);
      }, askAgain);
    };
  }

  private async ask<T = Float32Array>(question: Question): Promise<T | null> {
    const id = this.next++;
    const reply = await new Promise<LandReply>((resolve) => {
      this.waiting.set(id, resolve);
      const walls = "walls" in question && question.walls;
      this.worker.postMessage({ id, ...question } as LandRequest, walls ? [walls.buffer] : []);
    });
    if (reply.failed) throw new Error("Could not work out the ground");
    return (reply.result ?? null) as T | null;
  }

  /** Makes what stands along the streets of one square, see street-plan.ts. For `walls`, see `CityStreamer.wallsAround`, and for `fronts`, `fitter.fronts`. */
  furnish(x: number, y: number, style: StreetStyle, walls?: Walls, fronts?: Front[]): Promise<Furnished | null> {
    return this.ask<Furnished>({ what: "street", x, y, style, walls, fronts });
  }

  /** Makes the roads and pavements of one square, see road-plan.ts. */
  pave(x: number, y: number): Promise<Paved | null> {
    return this.ask<Paved>({ what: "road", x, y });
  }

  /** Makes what stands along the water and over it in one square, see shore-plan.ts. */
  shore(x: number, y: number, old: boolean): Promise<Shore | null> {
    return this.ask<Shore>({ what: "shore", x, y, old });
  }

  /** Makes the trees and bushes of one square, see woods-plan.ts. */
  grow(square: Square, far: boolean, walls?: Walls): Promise<Wood | null> {
    return this.ask<Wood>({ what: "wood", square, far, walls });
  }

  /** Finds out how the streets around are joined, for cars and people. See net.ts. */
  net(lon: number, lat: number, reach: number, origin: { lon: number; lat: number; height: number }, walls?: Walls): Promise<Net | null> {
    return this.ask<Net>({ what: "net", lon, lat, reach, origin, walls });
  }

  /** Fills in the height of every point. */
  async sample(points: Cartographic[]): Promise<Cartographic[]> {
    const { x, y } = this.terrain.tilingScheme.positionToTileXY(points[0], LEVEL + 1);
    const redone = isRedone(x, y);
    if (!redone) {
      await sampleTerrainMostDetailed(this.terrain, points, true);
      if (this.official(x, y, LEVEL + 1) !== false) return points;
    }
    const heights = await this.heights(points.flatMap((p) => [CesiumMath.toDegrees(p.longitude), CesiumMath.toDegrees(p.latitude)]), true);
    if (redone && heights.some(Number.isNaN)) throw new Error("No terrain here");
    points.forEach((p, i) => {
      if (!Number.isNaN(heights[i])) p.height = heights[i];
    });
    return points;
  }

  /** Levels the land up to so many metres around a spot. That takes a while, so it begins before anybody asks for that land. */
  ahead(lon: number, lat: number, reach: number): void {
    const [perLon, perLat] = metresPerDegree(lat);
    const steps = [0, -reach, reach];
    this.heights(steps.flatMap((x) => steps.flatMap((y) => [lon + x / perLon, lat + y / perLat]))).catch(() => {});
  }

  /** The ground up to so many metres around a spot as the shaders want it, see ground-nodes.ts. `arrival` is the height where the player came. */
  async picture(lon: number, lat: number, reach: number, arrival: number): Promise<GroundPicture> {
    return (await this.ask<GroundPicture>({ what: "picture", lon, lat, reach, arrival }))!;
  }

  /** Heights of points given as longitude, latitude, longitude and so on. NaN where unknown. With `street`, those of bridges count too. */
  async heights(points: ArrayLike<number>, street = false): Promise<Float32Array> {
    return (await this.ask({ what: "points", points: Float64Array.from(points), street }))!;
  }
}

import { Cartographic, type CesiumTerrainProvider, HeightmapTerrainData, Math as CesiumMath, sampleTerrainMostDetailed } from "cesium";
import type { LandReply, LandRequest } from "./land.worker";
import { LEVEL } from "./relief";
import type { Furnished, StreetStyle } from "./street-plan";

type Question = LandRequest extends infer R ? (R extends LandRequest ? Omit<R, "id"> : never) : never;

/** Finest level that is made from the coarser official terrain. */
const FINEST = LEVEL + 2;
const SIZE = 65;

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
    /** Whether a tile is made here, because the official terrain is no finer than its ancestor. */
    const ours = (x: number, y: number, level: number) => {
      if (level <= LEVEL || level > FINEST) return false;
      const up = (to: number) => official(x >> (level - to), y >> (level - to), to);
      return up(LEVEL) === true && up(LEVEL + 1) === false;
    };
    terrain.getTileDataAvailable = (x, y, level) => ours(x, y, level) || official(x, y, level);
    terrain.requestTileGeometry = (x, y, level, throttle) => {
      if (!ours(x, y, level)) return request(x, y, level, throttle);
      if (this.waiting.size > 24) return undefined; // Cesium asks again later.
      return this.ask({ what: "tile", x, y, level, size: SIZE }).then((buffer) => {
        if (!buffer) throw new Error("No terrain here");
        return new HeightmapTerrainData({ buffer, width: SIZE, height: SIZE, childTileMask: level < FINEST ? 15 : 0 });
      });
    };
  }

  private async ask<T = Float32Array>(question: Question): Promise<T | null> {
    const id = this.next++;
    const reply = await new Promise<LandReply>((resolve) => {
      this.waiting.set(id, resolve);
      this.worker.postMessage({ id, ...question } as LandRequest);
    });
    if (reply.failed) throw new Error("Could not work out the ground");
    return (reply.result ?? null) as T | null;
  }

  /** Where the city data has bridges, the ground below them stays as it is. */
  leaveBridges(areas: number[][]): void {
    void this.ask({ what: "bridges", areas });
  }

  /** Makes what stands along the streets of one square, see street-plan.ts. */
  furnish(x: number, y: number, style: StreetStyle): Promise<Furnished | null> {
    return this.ask<Furnished>({ what: "street", x, y, style });
  }

  /** Fills in the height of every point. */
  async sample(points: Cartographic[]): Promise<Cartographic[]> {
    await sampleTerrainMostDetailed(this.terrain, points, true);
    const { x, y } = this.terrain.tilingScheme.positionToTileXY(points[0], LEVEL + 1);
    if (this.official(x, y, LEVEL + 1) !== false) return points;
    const heights = await this.heights(points.flatMap((p) => [CesiumMath.toDegrees(p.longitude), CesiumMath.toDegrees(p.latitude)]));
    points.forEach((p, i) => {
      if (!Number.isNaN(heights[i])) p.height = heights[i];
    });
    return points;
  }

  /** Heights of points given as longitude, latitude, longitude and so on. NaN where unknown. */
  async heights(points: number[]): Promise<Float32Array> {
    return (await this.ask({ what: "points", points: Float64Array.from(points) }))!;
  }
}

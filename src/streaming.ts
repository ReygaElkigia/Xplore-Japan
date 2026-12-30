import { type Cesium3DTile, type Cesium3DTileFeature, Cesium3DTileset, type Scene } from "cesium";
import { shaderFor } from "./shaders";

/** `base` is the simple version of every building; `bldg` the detailed version of some. */
export type TilesetKind = "base" | "bldg" | "brid" | "frn" | "veg";

export interface TilesetInfo {
  id: string;
  kind: TilesetKind;
  lod: number;
  /** Error in metres at which the tileset switches to its finest tiles. */
  error: number;
  /** west, south, east, north in degrees */
  bbox: [number, number, number, number];
  url: string;
}

/** How far from the player each layer keeps its full detail, in metres. */
const FULL_DETAIL: Record<TilesetKind, number> = { base: 400, bldg: 300, brid: 200, frn: 120, veg: 200 };
/** Screen height over twice the tangent of half the field of view: 900 px at 72 degrees. */
const PIXELS_PER_RADIAN = 620;

const LOAD_WITHIN = 500;
const UNLOAD_BEYOND = 1500;

/** Metres from a point to a bounding box; 0 when the point is inside it. */
function distanceTo([w, s, e, n]: TilesetInfo["bbox"], lon: number, lat: number): number {
  const dx = Math.max(w - lon, 0, lon - e) * 111_320 * Math.cos((lat * Math.PI) / 180);
  const dy = Math.max(s - lat, 0, lat - n) * 110_950;
  return Math.hypot(dx, dy);
}

/** Hides the simple version of a building while its detailed version is loaded. */
class DuplicateFilter {
  private readonly detailed = new Map<string, number>();
  private readonly simple = new Map<string, Set<Cesium3DTileFeature>>();
  private readonly tiles = new Map<Cesium3DTileset, Map<Cesium3DTile, [string, Cesium3DTileFeature][]>>();

  watch(tileset: Cesium3DTileset, kind: "base" | "bldg"): void {
    this.tiles.set(tileset, new Map());
    tileset.tileLoad.addEventListener((tile: Cesium3DTile) => this.add(tileset, tile, kind));
    tileset.tileUnload.addEventListener((tile: Cesium3DTile) => this.remove(tileset, tile, kind));
  }

  forget(tileset: Cesium3DTileset, kind: "base" | "bldg"): void {
    for (const tile of [...(this.tiles.get(tileset)?.keys() ?? [])]) this.remove(tileset, tile, kind);
    this.tiles.delete(tileset);
  }

  private add(tileset: Cesium3DTileset, tile: Cesium3DTile, kind: "base" | "bldg"): void {
    const { content } = tile;
    const found: [string, Cesium3DTileFeature][] = [];
    for (let i = 0; i < content.featuresLength; i++) {
      const feature = content.getFeature(i);
      const id = feature.getProperty("gml_id") as string | undefined;
      if (id) found.push([id, feature]);
    }
    this.tiles.get(tileset)?.set(tile, found);
    for (const [id, feature] of found) {
      if (kind === "base") {
        if (!this.simple.has(id)) this.simple.set(id, new Set());
        this.simple.get(id)!.add(feature);
        if (this.detailed.has(id)) feature.show = false;
      } else {
        const count = this.detailed.get(id) ?? 0;
        this.detailed.set(id, count + 1);
        if (count === 0) this.simple.get(id)?.forEach((f) => (f.show = false));
      }
    }
  }

  private remove(tileset: Cesium3DTileset, tile: Cesium3DTile, kind: "base" | "bldg"): void {
    const tiles = this.tiles.get(tileset);
    for (const [id, feature] of tiles?.get(tile) ?? []) {
      if (kind === "base") {
        const features = this.simple.get(id);
        features?.delete(feature);
        if (features?.size === 0) this.simple.delete(id);
      } else {
        const count = this.detailed.get(id)! - 1;
        if (count > 0) this.detailed.set(id, count);
        else {
          this.detailed.delete(id);
          this.simple.get(id)?.forEach((f) => (f.show = true));
        }
      }
    }
    tiles?.delete(tile);
  }
}

/** Keeps the 3D city data around the player loaded, and drops what is far away. */
export class CityStreamer {
  private readonly active = new Map<string, { info: TilesetInfo; tileset: Cesium3DTileset | null }>();
  private readonly failed = new Set<string>();
  private readonly duplicates = new DuplicateFilter();

  private constructor(
    private readonly scene: Scene,
    private readonly catalog: TilesetInfo[],
  ) {}

  static async create(scene: Scene): Promise<CityStreamer> {
    const res = await fetch("./data/tilesets.json");
    if (!res.ok) throw new Error(`City catalogue: HTTP ${res.status}`);
    return new CityStreamer(scene, await res.json());
  }

  hasBuildings(lon: number, lat: number): boolean {
    return this.catalog.some((t) => (t.kind === "base" || t.kind === "bldg") && distanceTo(t.bbox, lon, lat) === 0);
  }

  update(lon: number, lat: number): void {
    for (const info of this.catalog) {
      const d = distanceTo(info.bbox, lon, lat);
      if (d <= LOAD_WITHIN && !this.active.has(info.id) && !this.failed.has(info.id)) void this.load(info);
      else if (d > UNLOAD_BEYOND && this.active.has(info.id)) this.unload(info.id);
    }
  }

  clear(): void {
    for (const id of [...this.active.keys()]) this.unload(id);
    this.failed.clear();
  }

  /** True once everything needed for the current view has arrived. */
  get ready(): boolean {
    return [...this.active.values()].every(({ tileset }) => tileset?.tilesLoaded);
  }

  get failures(): number {
    return this.failed.size;
  }

  private async load(info: TilesetInfo): Promise<void> {
    const entry: { info: TilesetInfo; tileset: Cesium3DTileset | null } = { info, tileset: null };
    this.active.set(info.id, entry);
    try {
      const tileset = await Cesium3DTileset.fromUrl(info.url, {
        maximumScreenSpaceError: (info.error * PIXELS_PER_RADIAN) / FULL_DETAIL[info.kind],
        cacheBytes: (info.kind === "bldg" ? 384 : 64) * 1024 * 1024,
        maximumCacheOverflowBytes: (info.kind === "bldg" ? 512 : 192) * 1024 * 1024,
        // Facades are viewed from both sides at street level.
        backFaceCulling: false,
      });
      tileset.customShader = shaderFor(info.kind);
      // The player may have left, or left and come back, in the meantime.
      if (this.active.get(info.id) !== entry) {
        tileset.destroy();
        return;
      }
      if (info.kind === "base" || info.kind === "bldg") this.duplicates.watch(tileset, info.kind);
      this.scene.primitives.add(tileset);
      entry.tileset = tileset;
    } catch (err) {
      console.warn(`Could not load ${info.id}`, err);
      if (this.active.get(info.id) === entry) this.active.delete(info.id);
      this.failed.add(info.id);
    }
  }

  private unload(id: string): void {
    const entry = this.active.get(id);
    this.active.delete(id);
    if (!entry?.tileset) return;
    const { info, tileset } = entry;
    if (info.kind === "base" || info.kind === "bldg") this.duplicates.forget(tileset, info.kind);
    this.scene.primitives.remove(tileset);
  }
}

import { BoundingSphere, Cartesian3, type Cesium3DTile, Cesium3DTileColorBlendMode, type Cesium3DTileFeature, Cesium3DTileset, CullingVolume, type Scene } from "cesium";
import { ownData } from "./map-data";
import { OWN_LIGHT, shaderFor } from "./shaders";
import type { Thing } from "./solid";
import { kioskNames } from "./survey";
import { measureParts } from "./triangles";
import { describeBuilding } from "./uses";

/** `base` is the simple version of every building; `bldg` the detailed version of some, `brid` bridges and `frn` the walls of castles. */
export type TilesetKind = "base" | "bldg" | "brid" | "frn";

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
const FULL_DETAIL: Record<TilesetKind, number> = { base: 260, bldg: 150, brid: 150, frn: 70 };
/** Phones have far less memory, and a browser tab that uses too much is closed. */
const SHARE = matchMedia("(pointer: coarse)").matches ? 0.5 : 1;
/** Screen height over twice the tangent of half the field of view: 900 px at 72 degrees. */
const PIXELS_PER_RADIAN = 620;
/**
 * Megabytes each layer may keep. With less than the surroundings need, tiles are
 * thrown out and unpacked again without end, which shows as stutter and flicker.
 */
const CACHE: Record<TilesetKind, number> = { base: 192, bldg: 640, brid: 384, frn: 192 };

/** `Cesium3DTile.refine` of tiles whose children take their place. */
const REPLACE = 1;

const UNLOAD_BEYOND = 1500;

interface TilesetInternals {
  _statistics: { numberOfPendingRequests: number; numberOfTilesProcessing: number; numberOfAttemptedRequests: number };
}

/** Metres from a point to a bounding box; 0 when the point is inside it. */
function distanceTo([w, s, e, n]: TilesetInfo["bbox"], lon: number, lat: number): number {
  const dx = Math.max(w - lon, 0, lon - e) * 111_320 * Math.cos((lat * Math.PI) / 180);
  const dy = Math.max(s - lat, 0, lat - n) * 110_950;
  return Math.hypot(dx, dy);
}

type Found = [string, Cesium3DTileFeature][];

/**
 * Hides the simple version of a building while its detailed version is drawn.
 *
 * Drawn, not just loaded: coarse tiles leave small buildings out, so a tile with
 * more detail can be in memory while a coarser one is on screen. Going by what is
 * loaded made buildings vanish altogether.
 */
class DuplicateFilter {
  /** Detailed tiles that were on screen when last in view. */
  private readonly drawn = new Set<Cesium3DTile>();
  private readonly detailed = new Map<string, number>();
  private readonly simple = new Map<string, Set<Cesium3DTileFeature>>();
  private readonly tiles = new Map<Cesium3DTileset, Map<Cesium3DTile, Found>>();
  /** Buildings that are never shown, because a model stands there instead. */
  replaced: ReadonlySet<string> = new Set();
  /** Those of which only the simple version is shown. */
  simplified: ReadonlySet<string> = new Set();
  /** Goes up whenever buildings are hidden or shown. */
  changes = 0;

  watch(tileset: Cesium3DTileset, kind: "base" | "bldg"): void {
    this.tiles.set(tileset, new Map());
    tileset.tileLoad.addEventListener((tile: Cesium3DTile) => this.add(tileset, tile, kind));
    tileset.tileUnload.addEventListener((tile: Cesium3DTile) => this.remove(tileset, tile, kind));
    if (kind === "bldg") tileset.tileVisible.addEventListener((tile: Cesium3DTile) => this.draw(tileset, tile));
  }

  forget(tileset: Cesium3DTileset, kind: "base" | "bldg"): void {
    for (const tile of [...(this.tiles.get(tileset)?.keys() ?? [])]) this.remove(tileset, tile, kind);
    this.tiles.delete(tileset);
  }

  /** Hides what a model replaces among things that are not buildings. */
  clean({ content }: Cesium3DTile): void {
    for (let i = 0; i < content.featuresLength; i++) {
      const feature = content.getFeature(i);
      if (this.replaced.has(feature.getProperty("gml_id"))) feature.show = false;
    }
  }

  private add(tileset: Cesium3DTileset, tile: Cesium3DTile, kind: "base" | "bldg"): void {
    this.changes++;
    const { content } = tile;
    const found: Found = [];
    for (let i = 0; i < content.featuresLength; i++) {
      const feature = content.getFeature(i);
      const id = feature.getProperty("gml_id") as string | undefined;
      describeBuilding(feature, kind === "bldg");
      if (id && (this.replaced.has(id) || (kind === "bldg" && this.simplified.has(id)))) feature.show = false;
      else if (id) found.push([id, feature]);
    }
    this.tiles.get(tileset)?.set(tile, found);
    if (kind !== "base") return;
    for (const [id, feature] of found) {
      if (!this.simple.has(id)) this.simple.set(id, new Set());
      this.simple.get(id)!.add(feature);
      if (this.detailed.has(id)) feature.show = false;
    }
  }

  /** Called every frame for each detailed tile on screen. */
  private draw(tileset: Cesium3DTileset, tile: Cesium3DTile): void {
    if (this.drawn.has(tile)) return;
    const found = this.tiles.get(tileset)?.get(tile);
    if (!found) return;
    this.changes++;
    this.drawn.add(tile);
    for (const [id] of found) {
      const count = this.detailed.get(id) ?? 0;
      this.detailed.set(id, count + 1);
      if (count === 0) this.simple.get(id)?.forEach((f) => (f.show = false));
    }
    // It took the place of a coarser tile, or of the finer ones below it.
    for (let up = tile.parent; up; up = up.parent) if (up.refine === REPLACE) this.undraw(tileset, up);
    if (tile.refine !== REPLACE) return;
    for (const other of [...this.drawn])
      for (let up = other.parent; up; up = up.parent) if (up === tile) this.undraw(tileset, other);
  }

  private undraw(tileset: Cesium3DTileset, tile: Cesium3DTile): void {
    if (!this.drawn.delete(tile)) return;
    this.changes++;
    for (const [id] of this.tiles.get(tileset)?.get(tile) ?? []) {
      const count = this.detailed.get(id)! - 1;
      if (count > 0) this.detailed.set(id, count);
      else {
        this.detailed.delete(id);
        this.simple.get(id)?.forEach((f) => (f.show = true));
      }
    }
  }

  private remove(tileset: Cesium3DTileset, tile: Cesium3DTile, kind: "base" | "bldg"): void {
    const tiles = this.tiles.get(tileset);
    if (kind === "bldg") this.undraw(tileset, tile);
    else {
      for (const [id, feature] of tiles?.get(tile) ?? []) {
        const features = this.simple.get(id);
        features?.delete(feature);
        if (features?.size === 0) this.simple.delete(id);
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
  private readonly surroundings = new BoundingSphere();
  /** Until when no more tiles are measured. */
  private rest = 0;
  /** How far the player can see, in metres. Nothing beyond is loaded. */
  range = 240;

  private constructor(
    private readonly scene: Scene,
    private readonly catalog: TilesetInfo[],
    /** Ways down to the subway and the like, which are built with the streets. */
    private readonly kiosks: string[],
  ) {}

  static async create(scene: Scene): Promise<CityStreamer> {
    const [catalog, kiosks] = await Promise.all([ownData("tilesets.json").then((res) => res.json()), kioskNames()]);
    return new CityStreamer(scene, catalog, kiosks);
  }

  hasBuildings(lon: number, lat: number): boolean {
    return this.catalog.some((t) => (t.kind === "base" || t.kind === "bldg") && distanceTo(t.bbox, lon, lat) === 0);
  }

  /** Whether it is clear what the city data holds around the player. */
  get known(): boolean {
    return [...this.active.values()].every(({ tileset }) => tileset);
  }

  /** Whether the city data has things of this kind within so many metres. Its outlines promise more than there is. */
  has(kind: TilesetKind, lon: number, lat: number, metres: number): boolean {
    const at = Cartesian3.fromDegrees(lon, lat, this.scene.camera.positionCartographic.height);
    const holds = (tile: Cesium3DTile): boolean => {
      const { center, radius } = tile.boundingSphere;
      const away = Cartesian3.distance(center, at);
      return tile.children.length ? away < radius + metres && tile.children.some(holds) : away < metres + radius * 0.4;
    };
    return [...this.active.values()].some(({ info, tileset }) => info.kind === kind && tileset && holds(tileset.root));
  }

  /** Goes up whenever buildings are hidden or shown. */
  get changes(): number {
    return this.duplicates.changes;
  }

  /** The finest version of everything that is loaded within so many metres of a spot. */
  around(at: Cartesian3, metres: number): Thing[] {
    const found: Thing[] = [];
    /** Adds what is there, and says whether that is all of it. */
    const add = (tile: Cesium3DTile): boolean => {
      const { center, radius } = tile.boundingSphere;
      if (Cartesian3.distance(center, at) > radius + metres) return true;
      const own = () => {
        const { content } = tile;
        const model = tile.contentReady ? content._model : undefined;
        if (!model?.ready) return false;
        found.push({ model, hidden: content.featuresLength ? (owner) => !content.getFeature(owner).show : undefined });
        return true;
      };
      if (!tile.children.length) return own();
      const before = found.length;
      const all = tile.children.map(add).every(Boolean);
      if (tile.refine !== REPLACE) return own() && all;
      if (all) return true;
      // Until all of the finer tiles are there, the coarse one stays.
      const some = found.splice(before);
      if (own()) return true;
      found.push(...some);
      return false;
    };
    for (const { tileset } of this.active.values()) if (tileset) add(tileset.root);
    return found;
  }

  update(lon: number, lat: number): void {
    for (const info of this.catalog) {
      const d = distanceTo(info.bbox, lon, lat);
      if (d <= this.range && !this.active.has(info.id) && !this.failed.has(info.id)) void this.load(info);
      else if (d > UNLOAD_BEYOND && this.active.has(info.id)) this.unload(info.id);
    }
  }

  /** Leaves buildings out of everything that is loaded from now on: altogether, or only their detailed version. */
  leaveOut(all: ReadonlySet<string>, detailed: ReadonlySet<string>): void {
    this.duplicates.replaced = new Set([...this.kiosks, ...all]);
    this.duplicates.simplified = detailed;
  }

  clear(): void {
    for (const id of [...this.active.keys()]) this.unload(id);
    this.failed.clear();
  }

  /**
   * Also loads what is behind and beside the player, so that turning around
   * never shows a half-built street.
   */
  lookAround(on: boolean): void {
    const { scene } = this;
    const { camera } = scene;
    // Cesium has a pass that loads tiles for where a camera flight will end. It
    // takes any volume, so it gets everything around the player.
    camera.canPreloadFlight = () => on;
    if (!on) return;
    scene.preloadFlightCamera = camera;
    this.surroundings.center = camera.positionWC;
    this.surroundings.radius = this.range;
    scene.preloadFlightCullingVolume = CullingVolume.fromBoundingSphere(this.surroundings, scene.preloadFlightCullingVolume);
  }

  /** How many files are still to be fetched or unpacked. */
  get pending(): number {
    let n = 0;
    for (const { tileset } of this.active.values()) {
      const s = (tileset as unknown as TilesetInternals | null)?._statistics;
      n += s ? s.numberOfPendingRequests + s.numberOfTilesProcessing + s.numberOfAttemptedRequests : 5;
    }
    return n;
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
        ...OWN_LIGHT,
        maximumScreenSpaceError: (info.error * PIXELS_PER_RADIAN) / (FULL_DETAIL[info.kind] * SHARE),
        cacheBytes: CACHE[info.kind] * SHARE * 1024 * 1024,
        maximumCacheOverflowBytes: 256 * SHARE * 1024 * 1024,
        // Each of these saves work by leaving things out at the edges of the view,
        // in the distance or while moving. On foot that shows as buildings popping in.
        foveatedScreenSpaceError: false,
        dynamicScreenSpaceError: false,
        cullRequestsWhileMoving: false,
      });
      tileset.customShader = shaderFor(info.kind);
      // The colours of buildings carry what is known about them, see uses.ts. They tint nothing.
      tileset.colorBlendMode = Cesium3DTileColorBlendMode.MIX;
      tileset.colorBlendAmount = 0;
      // The player may have left, or left and come back, in the meantime.
      if (this.active.get(info.id) !== entry) {
        tileset.destroy();
        return;
      }
      if (info.kind === "base" || info.kind === "bldg") this.duplicates.watch(tileset, info.kind);
      else tileset.tileLoad.addEventListener((tile: Cesium3DTile) => this.duplicates.clean(tile));
      tileset.tileVisible.addEventListener((tile: Cesium3DTile) => this.measure(tile));
      this.scene.primitives.add(tileset);
      entry.tileset = tileset;
    } catch (err) {
      console.warn(`Could not load ${info.id}`, err);
      if (this.active.get(info.id) === entry) this.active.delete(info.id);
      this.failed.add(info.id);
    }
  }

  /** Called every frame for each tile on screen. Has to wait for the graphics chip, so it takes turns with the rest. */
  private measure({ content: { _model } }: Cesium3DTile): void {
    const now = performance.now();
    if (_model && now > this.rest && measureParts(_model)) this.rest = performance.now() + 3 * (performance.now() - now);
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

import {
  BoundingSphere,
  Cartesian3,
  Cartographic,
  type Cesium3DTile,
  Cesium3DTileColorBlendMode,
  type Cesium3DTileFeature,
  Cesium3DTilePass,
  Cesium3DTilePassState,
  Cesium3DTileset,
  Math as CesiumMath,
  CullingVolume,
  type DrawCommand,
  type Scene,
} from "cesium";
import type { Kind } from "./bays";
import { COVER, PER_WALL, type Walls } from "./footprints";
import { metresPerDegree, ownData } from "./map-data";
import type { P3 } from "./mesh";
import { cityStyle, OWN_LIGHT, shaderFor } from "./shaders";
import { hypot } from "./shapes";
import type { Thing } from "./solid";
import { kioskNames } from "./survey";
import { AHEAD, REPLACE, TilePicker } from "./tile-picker";
import { measureParts } from "./triangles";
import { describeBuilding } from "./uses";
import { fitter } from "./wall-fitter";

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

const UNLOAD_BEYOND = 1500;

interface TilesetInternals {
  _statistics: { numberOfPendingRequests: number; numberOfTilesProcessing: number };
}

/** Metres from a point to a bounding box; 0 when the point is inside it. */
function distanceTo([w, s, e, n]: TilesetInfo["bbox"], lon: number, lat: number): number {
  const dx = Math.max(w - lon, 0, lon - e) * 111_320 * Math.cos((lat * Math.PI) / 180);
  const dy = Math.max(s - lat, 0, lat - n) * 110_950;
  return hypot(dx, dy);
}

/** Metres from a point to a tile. The sphere around it reaches much further than what it holds. */
function awayFrom({ boundingVolume: { rectangle } }: Cesium3DTile, lon: number, lat: number): number {
  const { west, south, east, north } = rectangle;
  return distanceTo([west, south, east, north].map((angle) => CesiumMath.toDegrees(angle)) as TilesetInfo["bbox"], lon, lat);
}

type Found = [string, Cesium3DTileFeature][];

/** A tile that is there, as others see it. */
interface Piece extends Thing {
  kind: TilesetKind;
  tile: Cesium3DTile;
}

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

  /** All buildings of a tile, without those that are never shown. */
  inside(tile: Cesium3DTile): Found {
    return [...this.tiles.values()].flatMap((tiles) => tiles.get(tile) ?? []);
  }

  /** Hides what a model replaces among things that are not buildings. */
  clean({ content }: Cesium3DTile): void {
    this.changes++;
    for (let i = 0; i < content.featuresLength; i++) {
      const feature = content.getFeature(i);
      if (this.replaced.has(feature.getProperty("gml_id"))) feature.show = false;
    }
  }

  private add(tileset: Cesium3DTileset, tile: Cesium3DTile, kind: "base" | "bldg"): void {
    this.changes++;
    const { content } = tile;
    const found: Found = [];
    const names: string[] = [];
    const kinds: Kind[] = [];
    for (let i = 0; i < content.featuresLength; i++) {
      const feature = content.getFeature(i);
      const id = feature.getProperty("gml_id") as string | undefined;
      kinds[i] = describeBuilding(feature, kind === "bldg", cityStyle());
      if (!id) continue;
      const unseen = this.replaced.has(id) || (kind === "bldg" && this.simplified.has(id));
      names[i] = unseen ? "" : id;
      if (unseen) feature.show = false;
      else found.push([id, feature]);
    }
    this.tiles.get(tileset)?.set(tile, found);
    if (content._model) fitter.place(content._model, names, kinds, tile._depth + (kind === "bldg" ? 100 : 0));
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
  private readonly picker = new TilePicker(() => this.range);
  private readonly surroundings = new BoundingSphere();
  /** How far the player can see, in metres. */
  view = 240;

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

  /** Nothing further away than so many metres is loaded. */
  get range(): number {
    return Math.min(this.view, 1_000);
  }

  /** Goes up whenever buildings are hidden or shown. */
  get changes(): number {
    return this.duplicates.changes;
  }

  /** The finest version of everything that is loaded within so many metres of a spot. */
  around(at: Cartesian3, metres: number): Thing[] {
    const { longitude, latitude } = Cartographic.fromCartesian(at);
    return this.gather(CesiumMath.toDegrees(longitude), CesiumMath.toDegrees(latitude), metres).found;
  }
  /** How many of the finest tiles within so many metres of a spot are not there. In the distance some never come. */
  missing(lon: number, lat: number, metres: number): number {
    return this.gather(lon, lat, metres, true).missing;
  }
  /** Nothing is on its way any more. */
  get calm(): boolean {
    return this.known && this.ready && this.pending === 0;
  }
  /** Where a coarse tile stands in for finer ones, `mixed` also gives those of them that are there. They come after it. */
  private gather(lon: number, lat: number, metres: number, mixed = false): { found: Piece[]; missing: number } {
    const found: Piece[] = [];
    let finest = 0;
    /** Adds what is there, and says whether something is there everywhere, if only a coarse version. */
    const add = (tile: Cesium3DTile, kind: TilesetKind): boolean => {
      if (awayFrom(tile, lon, lat) > metres) return true;
      const own = () => {
        const { content } = tile;
        const model = tile.contentReady ? content._model : undefined;
        if (!model?.ready) return false;
        found.push({ model, kind, tile, hidden: content.featuresLength ? (owner) => !content.getFeature(owner).show : undefined });
        return true;
      };
      if (!tile.children.length) {
        finest++;
        return own();
      }
      const before = found.length;
      const covered = tile.children.map((child) => add(child, kind)).every(Boolean);
      if (tile.refine !== REPLACE) return own() && covered;
      if (covered) return true;
      // Until all of the finer tiles are there, the coarse one stays. It lacks most of the small buildings.
      const some = found.splice(before);
      const there = own();
      if (mixed || !there) found.push(...some);
      return there;
    };
    for (const { id, kind, bbox } of this.catalog) {
      if (this.failed.has(id) || distanceTo(bbox, lon, lat) > metres) continue;
      const tileset = this.active.get(id)?.tileset;
      if (tileset) add(tileset.root, kind);
      // Nobody knows yet how many it has.
      else finest += 1_000;
    }
    return { found, missing: finest - found.filter(({ tile }) => !tile.children.length).length };
  }

  update(lon: number, lat: number): void {
    for (const info of this.catalog) {
      const d = distanceTo(info.bbox, lon, lat);
      if (d <= this.range + AHEAD && !this.active.has(info.id) && !this.failed.has(info.id)) void this.load(info);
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
  lookAround(): void {
    const { scene } = this;
    const { camera } = scene;
    // Once everything is there, a look now and then is enough. But what is on its way is dropped as soon as nobody looks for it.
    const jumped = Cartesian3.distance(this.surroundings.center, camera.positionWC) > 3;
    this.looks = jumped || this.pending > 0 || scene.frameState.frameNumber % 12 === 0;
    // Cesium has a pass that loads tiles for where a camera flight will end. It
    // takes any volume, so it gets everything around the player.
    camera.canPreloadFlight = () => this.looks;
    scene.preloadFlightCamera = camera;
    Cartesian3.clone(camera.positionWC, this.surroundings.center);
    this.surroundings.radius = this.range;
    this.near = CullingVolume.fromBoundingSphere(this.surroundings, this.near);
    scene.preloadFlightCullingVolume = this.near;
  }
  private looks = true;
  private near = new CullingVolume();

  /** Draws all houses in a volume that throw a shadow, also those behind the player. */
  casters(volume: CullingVolume, commandList: DrawCommand[]): void {
    const { camera, frameState } = this.scene;
    // Towards a low sun, the volume goes on far beyond the city that is there.
    const cullingVolume = new CullingVolume([...volume.planes, ...this.near.planes]);
    const pass = new Cesium3DTilePassState({ pass: Cesium3DTilePass.SHADOW, camera, cullingVolume, commandList });
    for (const { tileset, info } of this.active.values()) {
      tileset?.updateForPass(frameState, pass);
      for (const tile of tileset?._selectedTiles ?? []) this.measure(tile, info.kind);
    }
  }

  /** Lets only those houses of a tile be drawn that can be seen. */
  private measure({ content }: Cesium3DTile, kind: TilesetKind): void {
    if (content._model) measureParts(content._model, this, kind === "brid", content.featuresLength ? (owner) => !content.getFeature(owner).show : undefined);
  }

  /** How many files are still to be fetched or unpacked. */
  get pending(): number {
    let n = fitter.busy ? 1 : 0;
    for (const { tileset } of this.active.values()) {
      const s = (tileset as unknown as TilesetInternals | null)?._statistics;
      n += s ? Math.max(s.numberOfPendingRequests + s.numberOfTilesProcessing, this.picker.missing(tileset!)) : 5;
    }
    return n;
  }

  /** True once everything needed for the current view has arrived. */
  get ready(): boolean {
    return [...this.active.values()].every(({ tileset }) => tileset?.tilesLoaded && !this.picker.missing(tileset));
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
      tileset.tileVisible.addEventListener((tile: Cesium3DTile) => this.measure(tile, info.kind));
      // It forgets what nobody looked at since its last reset, which must not be what is behind the player.
      const { reset } = tileset._cache;
      tileset._cache.reset = () => void (this.looks && reset.call(tileset._cache));
      this.scene.primitives.add(tileset);
      entry.tileset = tileset;
    } catch (err) {
      console.warn(`Could not load ${info.id}`, err);
      if (this.active.get(info.id) === entry) this.active.delete(info.id);
      this.failed.add(info.id);
    }
  }

  /**
   * The walls of the city near the ground, as far as `metres` east, north, west and south of a spot, and what one
   * sees of its bridges from below. For each triangle there are `PER_WALL` numbers, in metres east and north of
   * `from` and in metres of height. With `above`, only what is over the heads of people counts.
   */
  wallsAround(lon: number, lat: number, metres: number, from = { lon, lat }, above = false): Walls {
    const [perLon, perLat] = metresPerDegree(from.lat);
    const [u, v] = [(lon - from.lon) * perLon, (lat - from.lat) * perLat];
    let found = new Float32Array(PER_WALL << 12);
    let size = 0;
    let part = 0;
    const { found: pieces } = this.gather(lon, lat, metres * 1.42, true);
    // Many buildings are there more than once. The detailed version counts, and that in the finest tile.
    const known = new Set<string>();
    const twice = new Set<Cesium3DTileFeature>();
    for (const { tile } of above ? [] : [...pieces.filter(({ kind }) => kind === "base"), ...pieces.filter(({ kind }) => kind === "bldg")].reverse()) {
      const inside = this.duplicates.inside(tile);
      for (const [id, feature] of inside) if (known.has(id)) twice.add(feature);
      for (const [id] of inside) known.add(id);
    }
    const { turn, placeOf } = fitter.from(lon, lat);
    const spot = new Float32Array(9);
    /** Adds the triangle that begins at a place in a list, unless it is too far away. */
    const add = (list: ArrayLike<number>, i: number, [x, y, z]: P3, owner: number) => {
      for (let k = 0; k < 9; k += 3) {
        const [e, n, h] = [list[i + k], list[i + k + 1], list[i + k + 2]];
        spot[k] = e * turn[0] + n * turn[1] + h * turn[2] + x;
        spot[k + 1] = e * turn[3] + n * turn[4] + h * turn[5] + y;
        spot[k + 2] = e * turn[6] + n * turn[7] + h * turn[8] + z;
      }
      const [a, b, c, d, e, f] = [spot[0], spot[1], spot[3], spot[4], spot[6], spot[7]];
      if (Math.min(a, c, e) > metres || Math.max(a, c, e) < -metres || Math.min(b, d, f) > metres || Math.max(b, d, f) < -metres) return;
      if (size + PER_WALL > found.length) {
        const more = new Float32Array(found.length * 2);
        more.set(found);
        found = more;
      }
      for (let k = 0; k < 9; k += 3) {
        found[size + k] = spot[k] + u;
        found[size + k + 1] = spot[k + 1] + v;
        found[size + k + 2] = spot[k + 2];
      }
      found[size + 9] = owner;
      size += PER_WALL;
    };
    for (const { model, hidden, tile } of pieces) {
      for (const { origin, low, whose, plots, box, covers = [], covering } of fitter.within(model)) {
        part++;
        const place = placeOf(origin);
        const [x, y] = place;
        const reach = hypot(...([0, 1, 2].map((k) => Math.max(-box[k], box[k + 3])) as P3));
        if (Math.abs(x) > metres + reach || Math.abs(y) > metres + reach) continue;
        for (let i = 0; i < covers.length; i += 9) if (!covering || !hidden?.(covering[i / 9])) add(covers, i, place, COVER);
        if (above) continue;
        for (let p = 0; p < plots.length; p += 6) {
          const [first, many, e, n] = [plots[p], plots[p + 1], plots[p + 2], plots[p + 3]];
          // East is nearly the same way there as here.
          const far = metres + plots[p + 4] + plots[p + 5] + 1;
          if (Math.abs(e * turn[0] + n * turn[1] + x) > far || Math.abs(e * turn[3] + n * turn[4] + y) > far) continue;
          const owner = whose[first];
          if (hidden && (hidden(owner) || twice.has(tile.content.getFeature(owner)))) continue;
          // No two buildings have the same number, as long as a tile has no more than four thousand.
          for (let i = first * 9; i < (first + many) * 9; i += 9) add(low, i, place, (part % 4096) * 4096 + owner);
        }
      }
    }
    return found.slice(0, size);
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

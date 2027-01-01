import { type Cesium3DTile, Cesium3DTilePass, type Cesium3DTileset, Cesium3DTilesetBaseTraversal, Cesium3DTilesetTraversal, CullingVolume } from "cesium";

const { canTraverse, loadTile, selectTile, touchTile, updateTile } = Cesium3DTilesetTraversal;
const { MASK_INDETERMINATE, MASK_OUTSIDE } = CullingVolume;
type Frame = Parameters<typeof updateTile>[1];

/** `Cesium3DTile.refine` of tiles whose children take their place. */
export const REPLACE = 1;
/** So many metres further than one can see, the city is fetched already. */
export const AHEAD = 80;

/**
 * Decides which tiles of the city are fetched, and which of those are drawn.
 *
 * Cesium takes a fine tile only together with all others in the same square, no matter how far away these are,
 * and with every coarser version of it up to that of the whole city. In Ginza that was 230 megabytes, and
 * nobody ever saw 150 of them. Here only what one can see is fetched, and only as fine as it is drawn.
 */
export class TilePicker {
  /** Tiles whose finer versions are drawn in their place. They stay, should one in the distance be late. */
  private readonly split = new WeakSet<Cesium3DTile>();
  private readonly lacking = new WeakMap<Cesium3DTileset, number>();
  /** The tiles that are drawn as soon as they come into view, as found when Cesium last looked. */
  private readonly chosen = new WeakMap<Cesium3DTileset, Cesium3DTile[]>();

  /** `sight` says how many metres one can see. */
  constructor(private readonly sight: () => number) {
    Cesium3DTilesetBaseTraversal.selectTiles = (tileset, frame) => {
      for (const list of [tileset._requestedTiles, tileset._selectedTiles, tileset._selectedTilesToStyle, tileset._emptyTiles]) list.length = 0;
      // Cesium looks for tiles in a pass of its own, see `CityStreamer.lookAround`.
      if (tileset._pass === Cesium3DTilePass.PRELOAD_FLIGHT) return this.look(tileset, frame);
      for (const tile of this.chosen.get(tileset) ?? []) if (tile.contentReady && tile.visibility(frame, MASK_INDETERMINATE) !== MASK_OUTSIDE) selectTile(tile, frame);
    };
  }

  /** How many tiles that one can see were not there when Cesium last looked. */
  missing(tileset: Cesium3DTileset): number {
    return this.lacking.get(tileset) ?? 1;
  }

  private look(tileset: Cesium3DTileset, frame: Frame): void {
    const { root } = tileset;
    const all: Cesium3DTile[] = [];
    updateTile(root, frame);
    // All of it may be so far away that even the coarsest version is too fine.
    const counts = root.getScreenSpaceError(frame, true) > tileset.memoryAdjustedScreenSpaceError;
    this.lacking.set(tileset, counts ? this.fetch(root, frame) : 0);
    if (counts) this.gather(root, all);
    this.chosen.set(tileset, all);
    for (const tile of tileset._requestedTiles) tile.updatePriority();
  }

  /** Asks for what is needed of a tile, and gives how many of the tiles in sight are missing in it. */
  private fetch(tile: Cesium3DTile, frame: Frame): number {
    const { split } = this;
    updateTile(tile, frame);
    const beyond = tile._distanceToCamera - this.sight();
    if (beyond > AHEAD) {
      split.delete(tile);
      return 0;
    }
    touchTile(tile, frame);
    const there = tile.contentReady || tile.contentFailed;
    const finer = canTraverse(tile);
    let missing = 0;
    // A tile with finer ones in its place is not needed itself.
    if (!finer || tile.refine !== REPLACE) {
      loadTile(tile, frame);
      if (!there && beyond < 0) missing++;
    }
    if (finer) {
      for (const child of tile.children) missing += this.fetch(child, frame);
      if (!missing) split.add(tile);
    } else if (there) split.delete(tile);
    else if (split.has(tile)) this.keep(tile, frame);
    return missing;
  }

  /** The finer versions are drawn until the coarser one is there, so they must not be thrown away. */
  private keep(tile: Cesium3DTile, frame: Frame): void {
    touchTile(tile, frame);
    if (this.split.has(tile)) for (const child of tile.children) this.keep(child, frame);
  }

  private gather(tile: Cesium3DTile, all: Cesium3DTile[]): void {
    if (tile._distanceToCamera > this.sight() + AHEAD) return;
    const finer = this.split.has(tile);
    const own = tile.contentReady && tile.hasRenderableContent;
    if (own && !(finer && tile.refine === REPLACE)) all.push(tile);
    if (finer || !own || tile.refine !== REPLACE) for (const child of tile.children) this.gather(child, all);
  }
}

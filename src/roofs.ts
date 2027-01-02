import { Cartesian4, PixelFormat, Sampler, type Scene, Texture, TextureMagnificationFilter, TextureMinificationFilter } from "cesium";
import { PER_WALL } from "./footprints";
import { eachUnder, hypot } from "./shapes";
import { shared } from "./shared";
import type { CityStreamer } from "./streaming";

/** So many squares there are along each side of the picture, and so many metres each of them is wide. */
const SIDE = 512;
const CELL = 0.5;
const HALF = (SIDE * CELL) / 2;
/** A new picture when the player is so many metres from the middle of the last one. */
const APART = 12;
/** Heights count in steps of so many metres, and begin so far below the eyes of the player. */
const STEP = 0.25;
const DEEP = 16;
/** Metres from the feet of somebody to their eyes, and up to the lowest roof. */
const EYES = 1.65;
const ROOM = 1.9;

/** Tells from 0 to 1 whether something is over a spot, in metres east, north and up of where the player arrived. */
export const ROOFED = /* glsl */ `
float underRoof(vec3 at) {
  float lid = textureLod(czm_xRoofs, (at.xy - czm_xRoofsAt.xy) * czm_xRoofsAt.z, 0.0).r;
  // Far away nobody knows, and that must not show at once.
  float known = step(0.002, lid) * smoothstep(${(HALF - APART - 2).toFixed(1)}, ${(HALF - APART - 24).toFixed(1)}, length(at.xy - czm_xPlayer.xy));
  return known * smoothstep(0.5, 1.5, lid * ${(255 * STEP).toFixed(2)} + czm_xRoofsAt.w - at.z);
}
`;

/**
 * Where something is over the heads of people: roofs of arcades and stations, bridges, and passages through houses.
 * Neither rain nor snow gets there, see `ROOFED`.
 */
export class Roofs {
  /** For each square 0, or the height of the highest roof. */
  private readonly heights = new Uint8Array(SIDE * SIDE);
  private x = Infinity;
  private y = Infinity;
  private base = 0;
  /** How often the city had changed at the last time, and when that was. */
  private changes = -1;
  private made = 0;

  constructor(
    private readonly scene: Scene,
    private readonly city: CityStreamer,
  ) {}

  /** The player arrived somewhere. */
  enter(): void {
    this.x = this.y = Infinity;
  }

  /** To be called about ten times a second, for where the player is. */
  update(lon: number, lat: number): void {
    const { x, y, z } = shared.player;
    const now = performance.now();
    const moved = hypot(x - this.x, y - this.y) > APART;
    if (moved || (this.changes !== this.city.changes && now - this.made > 300)) {
      this.made = now;
      this.changes = this.city.changes;
      this.paint(lon, lat);
    }
    const dry = this.over(x, y, z - EYES) ? 1 : 0;
    shared.roofed += Math.max(-0.2, Math.min(0.2, dry - shared.roofed));
  }

  private paint(lon: number, lat: number): void {
    const { heights } = this;
    const { player } = shared;
    const [x, y] = [Math.round(player.x), Math.round(player.y)];
    [this.x, this.y, this.base] = [x, y, player.z - DEEP];
    heights.fill(0);
    const low = this.scene.camera.positionCartographic.height - DEEP;
    const covers = this.city.wallsAround(lon, lat, HALF, undefined, true);
    for (let i = 0; i < covers.length; i += PER_WALL) {
      const one = covers.subarray(i, i + 9);
      for (let k = 0; k < 9; k += 3) {
        one[k] += player.x - x;
        one[k + 1] += player.y - y;
        one[k + 2] -= low;
      }
      eachUnder(one, HALF, SIDE, CELL, (column, row, high) => {
        // Beyond the picture, the shaders go on with its last squares. So those stay empty.
        if (Math.min(column, row) < 1 || Math.max(column, row) > SIDE - 2) return;
        const at = row * SIDE + column;
        heights[at] = Math.max(heights[at], Math.min(255, Math.round(high / STEP)));
      });
    }
    const source = { width: SIDE, height: SIDE, arrayBufferView: heights };
    if (shared.roofs) shared.roofs.copyFrom({ source });
    else {
      const smooth = { minificationFilter: TextureMinificationFilter.LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR };
      shared.roofs = new Texture({ context: this.scene.context, pixelFormat: PixelFormat.RED, source, flipY: false, sampler: new Sampler(smooth) });
    }
    Cartesian4.fromElements(x - HALF, y - HALF, 1 / (2 * HALF), this.base, shared.roofsAt);
  }

  /** Whether a roof is over somebody who stands at a spot, in metres east, north and up of where the player arrived. */
  over(x: number, y: number, z: number): boolean {
    const [column, row] = [Math.floor((x - this.x + HALF) / CELL), Math.floor((y - this.y + HALF) / CELL)];
    if (!(column >= 0 && row >= 0 && column < SIDE && row < SIDE)) return false;
    const high = this.heights[row * SIDE + column];
    return high > 0 && this.base + high * STEP > z + ROOM;
  }
}

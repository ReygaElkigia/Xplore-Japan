import type { Model, Scene } from "cesium";
import type { Walls } from "./footprints";
import type { Land } from "./land";
import { metresPerDegree } from "./map-data";
import type { Part } from "./mesh";
import { drawParts } from "./parts";
import { moves } from "./shadow-maps";
import { hypot } from "./shapes";
import { type Between, distanceTo, extentOf, type Houses, type Near, nothingYet, shown, squaresNear, stand, wallsFor } from "./squares";
import { thingShader } from "./street";
import type { Wood } from "./woods-plan";

/** Metres from the player within which trees are drawn in full. Further away they are made of a few large pieces. */
const CLOSE = 42;
const AT_ONCE = 2;

interface Grove extends Between {
  /** Every tree, simple and in full. */
  far?: Model;
  full?: Model;
  /** The one in full was asked for. */
  asked: boolean;
  /** One of them is being made. */
  busy?: boolean;
}

/** The trees and bushes around the player: rows along the avenues, and parks as the aerial photos show them. */
export class Woods {
  /** How far from the player trees are drawn, in metres. */
  reach = 180;
  private readonly groves = new Map<string, Grove>();
  private making = 0;
  private wanted = 0;
  private visit = 0;
  private player = { lon: 0, lat: 0 };
  /** Told where the trunks of a new square are. */
  stands: (name: string, what: Pick<Wood, "lon" | "lat" | "solids">) => void = () => {};

  constructor(
    private readonly scene: Scene,
    private readonly land: Land,
    private readonly city: Houses,
  ) {}

  /** Adds the squares that came near, nearest first, and takes away those far behind. */
  update(lon: number, lat: number): void {
    this.player = { lon, lat };
    const close = Math.min(CLOSE + 12, this.reach);
    for (const [key, grove] of this.groves) {
      const away = distanceTo(key, lon, lat);
      if (away > this.reach + 60) this.remove(key);
      else if (grove.full && away > close + 50) {
        this.scene.primitives.remove(grove.full);
        grove.full = undefined;
        grove.asked = false;
      }
    }
    this.wanted = 0;
    for (const square of squaresNear(lon, lat, this.reach)) {
      const { key, away } = square;
      if (!this.groves.has(key)) this.groves.set(key, { ...nothingYet(), asked: false });
      const grove = this.groves.get(key)!;
      const full = away < close && !!grove.far && !grove.asked;
      // Nobody waits for what is far away.
      if (away < 90 && (full || !grove.made)) this.wanted++;
      if (this.making >= AT_ONCE || grove.busy) continue;
      // Trees keep away from houses, so those have to be there first.
      const walls = full ? this.city.wallsAround(...extentOf(square)) : wallsFor(this.city, square, grove);
      if (walls) void this.make(square, grove, walls, full);
    }
  }

  /** True once all trees nearby are there. */
  get ready(): boolean {
    const { lon, lat } = this.player;
    return this.wanted === 0 && [...this.groves].every(([key, { far, full, busy }]) => distanceTo(key, lon, lat) > 90 || (!busy && (far?.ready ?? true) && (full?.ready ?? true)));
  }

  clear(): void {
    this.visit++;
    this.wanted = 0;
    for (const key of this.groves.keys()) this.remove(key);
  }

  private remove(key: string): void {
    const { far, full } = this.groves.get(key) ?? {};
    for (const model of [far, full]) if (model) this.scene.primitives.remove(model);
    this.groves.delete(key);
  }

  /** Makes the simple trees of a square, or those in `full`. */
  private async make({ key, x, y }: Near, grove: Grove, walls: Walls, full: boolean): Promise<void> {
    const { visit } = this;
    // When the simple ones are made once more, more houses are known, and those in full have to make room for them, too.
    grove.asked = full;
    this.making++;
    grove.busy = true;
    const gone = () => visit !== this.visit || this.groves.get(key) !== grove || (full && !grove.asked);
    try {
      const made = await this.land.grow({ x, y }, !full, walls);
      if (!made || gone()) return;
      const model = await stand(this.scene, { ...made, file: made.model.file }, { customShader: thingShader() }, gone);
      if (!model) return;
      const [perLon, perLat] = metresPerDegree(made.lat);
      /** Whether a group of trees is so near that it is drawn in full. */
      const close = ({ at: [u, v] }: Part) => hypot((this.player.lon - made.lon) * perLon - u, (this.player.lat - made.lat) * perLat - v) < CLOSE;
      drawParts(model, made.model.parts, (part) => (full ? close(part) : !grove.full?.ready || !close(part)));
      // Leaves wave in the wind, and nearby one sees that in their shadows, too.
      if (full) moves(model, 2);
      const old = full ? grove.full : grove.far;
      if (old) {
        await shown([model], gone);
        this.scene.primitives.remove(old);
        if (gone()) return void this.scene.primitives.remove(model);
      }
      if (full) grove.full = model;
      else {
        grove.far = model;
        this.stands(`wood ${key}`, made);
      }
    } catch (err) {
      console.warn("Could not plant trees", err);
    } finally {
      this.making--;
      grove.busy = false;
      grove.made = true;
    }
  }
}

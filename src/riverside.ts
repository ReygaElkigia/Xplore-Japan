import { Cartesian3, type Model, type Scene } from "cesium";
import type { Lamps } from "./lamps";
import type { Nearby } from "./nearby";
import type { Land } from "./land";
import { drawParts } from "./parts";
import type { Thing } from "./solid";
import { distanceTo, type Near, squaresNear, stand } from "./squares";
import { thingShader } from "./street";

const AT_ONCE = 2;

/** Walls, walks and railings along the water around the player, and bridges over it. See shore-plan.ts. */
export class Riverside {
  /** How far from the player it shows, in metres. Bridges have to be seen from as far as the water. */
  reach = 240;
  /** An old quarter, with fences and bridges of wood. */
  old = false;
  private readonly squares = new Map<string, { model?: Model }>();
  private making = 0;
  private wanted = 0;
  private visit = 0;
  /** Told what one can use there. */
  uses: Nearby["set"] = () => {};

  constructor(
    private readonly scene: Scene,
    private readonly land: Land,
    private readonly lamps: Lamps,
  ) {}

  /** Adds the squares that came near, nearest first, and takes away those far behind. */
  update(lon: number, lat: number): void {
    for (const key of this.squares.keys()) if (distanceTo(key, lon, lat) > this.reach + 60) this.remove(key);
    const missing = squaresNear(lon, lat, this.reach).filter(({ key }) => !this.squares.has(key));
    this.wanted = missing.length;
    for (const square of missing.slice(0, AT_ONCE - this.making)) void this.make(square);
  }

  /** True once all of it is there. */
  get ready(): boolean {
    return this.wanted === 0 && this.making === 0 && [...this.squares.values()].every(({ model }) => model?.ready ?? true);
  }

  /** What carries or stops people within so many metres of a spot. */
  around(at: Cartesian3, metres: number): Thing[] {
    return [...this.squares.values()].flatMap(({ model }) => (model?.ready && Cartesian3.distance(model.boundingSphere.center, at) < model.boundingSphere.radius + metres ? [{ model }] : []));
  }

  clear(): void {
    this.visit++;
    this.wanted = 0;
    for (const key of this.squares.keys()) this.remove(key);
  }

  private remove(key: string): void {
    const model = this.squares.get(key)?.model;
    if (model) this.scene.primitives.remove(model);
    this.lamps.remove(`water ${key}`);
    this.squares.delete(key);
  }

  private async make({ key, x, y }: Near): Promise<void> {
    const { visit } = this;
    const square: { model?: Model } = {};
    this.squares.set(key, square);
    this.making++;
    this.wanted--;
    // The player may leave, or walk on, in the meantime.
    const gone = () => visit !== this.visit || this.squares.get(key) !== square;
    try {
      const made = await this.land.shore(x, y, this.old);
      if (!made || gone()) return;
      const model = await stand(this.scene, { ...made, file: made.model.file }, { customShader: thingShader() }, gone, true);
      if (!model) return;
      drawParts(model, made.model.parts);
      square.model = model;
      if (made.lamps.length) this.lamps.set(`water ${key}`, made.lon, made.lat, made.lamps);
      if (made.handles.length) this.uses(`water ${key}`, made);
    } catch (err) {
      console.warn("Could not build along the water", err);
    } finally {
      this.making--;
    }
  }
}

import { Axis, Cartesian3, type CustomShader, Model, type Scene, Transforms } from "cesium";
import type { Land } from "./land";
import { lonOf, xOf, yOf } from "./map-data";
import { MODEL } from "./model-paint";
import { paintedShader } from "./shaders";
import { paintSigns } from "./signs";
import { PARTS, type StreetStyle } from "./street-plan";

/** Squares that are being made at the same time. */
const AT_ONCE = 2;

/** Poles, wires, signs, cars and trees along the streets around the player. */
export class Street {
  /** How far from the player they are drawn, in metres. */
  reach = 120;
  style: StreetStyle = { old: false, shops: 1, lamps: true, trees: true };
  private readonly squares = new Map<string, Model | null>();
  private making = 0;
  private wanted = 0;
  private visit = 0;
  private shader?: CustomShader;

  constructor(
    private readonly scene: Scene,
    private readonly land: Land,
  ) {}

  /** Adds the squares that came near, nearest first, and takes away those far behind. */
  update(lon: number, lat: number): void {
    const [x, y] = [xOf(lon) * PARTS, yOf(lat) * PARTS];
    const metres = 111_320 * Math.cos((lat * Math.PI) / 180) * (lonOf(1 / PARTS) - lonOf(0));
    const away = (i: number, j: number) => Math.hypot(Math.max(i - x, 0, x - i - 1), Math.max(j - y, 0, y - j - 1)) * metres;
    const reach = this.reach ? Math.ceil(this.reach / metres) : -1;
    const near: { key: string; i: number; j: number; d: number }[] = [];
    for (let i = Math.floor(x) - reach; i <= Math.floor(x) + reach; i++)
      for (let j = Math.floor(y) - reach; j <= Math.floor(y) + reach; j++) {
        const d = away(i, j);
        if (d < this.reach) near.push({ key: `${i}/${j}`, i, j, d });
      }
    for (const [key, model] of this.squares) {
      const [i, j] = key.split("/").map(Number);
      if (this.reach && away(i, j) < this.reach + 60) continue;
      if (model) this.scene.primitives.remove(model);
      this.squares.delete(key);
    }
    near.sort((a, b) => a.d - b.d);
    const missing = near.filter(({ key }) => !this.squares.has(key));
    this.wanted = missing.length;
    for (const { key, i, j } of missing.slice(0, AT_ONCE - this.making)) void this.make(key, i, j);
  }

  /** True once every square in reach is there. */
  get ready(): boolean {
    return this.wanted === 0 && this.making === 0 && [...this.squares.values()].every((m) => !m || m.ready);
  }

  clear(): void {
    this.visit++;
    this.wanted = 0;
    for (const model of this.squares.values()) if (model) this.scene.primitives.remove(model);
    this.squares.clear();
  }

  private async make(key: string, i: number, j: number): Promise<void> {
    const { visit } = this;
    this.squares.set(key, null);
    this.making++;
    this.wanted--;
    let url: string | undefined;
    try {
      const made = await this.land.furnish(i, j, this.style);
      if (!made || visit !== this.visit) return;
      url = URL.createObjectURL(made.file);
      if (!this.shader || this.shader.isDestroyed()) this.shader = paintedShader(MODEL, "model(fsInput, gloss)", { u_sheet: paintSigns() });
      const model = await Model.fromGltfAsync({
        url,
        modelMatrix: Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(made.lon, made.lat, made.height)),
        customShader: this.shader,
        upAxis: Axis.Z,
        forwardAxis: Axis.X,
      });
      const release = () => URL.revokeObjectURL(url!);
      model.readyEvent.addEventListener(release);
      model.errorEvent.addEventListener(release);
      // The player may have left, or walked on, in the meantime.
      if (visit !== this.visit || !this.squares.has(key)) model.destroy();
      else this.squares.set(key, this.scene.primitives.add(model));
    } catch (err) {
      console.warn("Could not furnish a street", err);
      if (url) URL.revokeObjectURL(url);
    } finally {
      this.making--;
    }
  }
}

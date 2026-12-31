import { Cartesian3, type CustomShader, type Model, type Scene, ShadowMode } from "cesium";
import { onGround } from "./draw-order";
import type { Lamps } from "./lamps";
import type { Land } from "./land";
import type { Parted } from "./mesh";
import { MODEL } from "./model-paint";
import { drawParts } from "./parts";
import { roadShader } from "./road-paint";
import { paintedShader, shaderFor } from "./shaders";
import type { Thing } from "./solid";
import { distanceTo, type Near, squaresNear, stand } from "./squares";
import type { Furnished, StreetStyle } from "./street-plan";

/** Squares that are being made at the same time. */
const AT_ONCE = 2;

/** Metres to a square from which its small things show. */
const FINE = 38;

interface Square {
  models: Model[];
  /** The model with the small things, which is one of them. */
  fine?: Model;
  /** What carries or stops people: a road with parts that lie higher than the ground, and houses. */
  solid: Model[];
}

let shader: CustomShader | undefined;
/** The paint for everything that stands on streets and in parks. */
export function thingShader(): CustomShader {
  if (!shader || shader.isDestroyed()) shader = paintedShader(MODEL, "model(fsInput, gloss)", { street: true });
  return shader;
}

/** Roads, pavements, poles, wires and signs around the player. */
export class Street {
  /** How far from the player they are drawn, in metres. */
  reach = 120;
  style: StreetStyle = { old: false, shops: 1 };
  private readonly squares = new Map<string, Square>();
  private making = 0;
  private wanted = 0;
  private visit = 0;
  /** Told what stands on the pavements of a new square. */
  stands: (name: string, what: Pick<Furnished, "lon" | "lat" | "solids">) => void = () => {};

  constructor(
    private readonly scene: Scene,
    private readonly land: Land,
    private readonly lamps: Lamps,
  ) {}

  /** Adds the squares that came near, nearest first, and takes away those far behind. */
  update(lon: number, lat: number): void {
    for (const [key, { fine }] of this.squares) {
      const away = distanceTo(key, lon, lat);
      if (fine) fine.show = away < Math.min(FINE, this.reach * 0.4);
      if (!this.reach || away > this.reach + 60) this.remove(key);
    }
    const missing = squaresNear(lon, lat, this.reach).filter(({ key }) => !this.squares.has(key));
    this.wanted = missing.length;
    for (const square of missing.slice(0, AT_ONCE - this.making)) void this.make(square);
  }

  /** True once every square in reach is there. */
  get ready(): boolean {
    return this.wanted === 0 && this.making === 0 && [...this.squares.values()].every(({ models }) => models.every((m) => m.ready || !m.show));
  }

  /** What carries or stops people within so many metres of a spot, apart from the ground itself and small things. */
  around(at: Cartesian3, metres: number): Thing[] {
    // Only once a model is ready can its size be asked for.
    const near = (model: Model) => model.ready && Cartesian3.distance(model.boundingSphere.center, at) < model.boundingSphere.radius + metres;
    return [...this.squares.values()].flatMap(({ solid }) => solid.filter(near).map((model) => ({ model })));
  }

  clear(): void {
    this.visit++;
    this.wanted = 0;
    for (const key of this.squares.keys()) this.remove(key);
  }

  private remove(key: string): void {
    for (const model of this.squares.get(key)?.models ?? []) this.scene.primitives.remove(model);
    this.lamps.remove(key);
    this.squares.delete(key);
  }

  private async make({ key, x, y }: Near): Promise<void> {
    const { visit } = this;
    const square: Square = { models: [], solid: [] };
    this.squares.set(key, square);
    this.making++;
    this.wanted--;
    // The player may leave, or walk on, in the meantime.
    const gone = () => visit !== this.visit || this.squares.get(key) !== square;
    try {
      const [road, made] = await Promise.all([this.land.pave(x, y), this.land.furnish(x, y, this.style)]);
      if (road && !gone()) {
        const model = await stand(this.scene, road, { customShader: roadShader(), shadows: ShadowMode.RECEIVE_ONLY, allowPicking: false }, gone);
        if (model) {
          onGround.add(model);
          square.models.push(model);
          if (road.raised) square.solid.push(model);
        }
      }
      if (made && !gone()) {
        const put = async ({ file, parts }: Parted) => {
          const model = await stand(this.scene, { ...made, file }, { customShader: thingShader() }, gone);
          if (!model) return;
          square.models.push(model);
          drawParts(model, parts);
          return model;
        };
        await put(made.whole);
        if (made.fine && !gone()) square.fine = await put(made.fine);
        if (made.houses && !gone()) {
          const model = await stand(this.scene, { ...made, file: made.houses }, { customShader: shaderFor("bldg") }, gone);
          if (model) {
            square.models.push(model);
            square.solid.push(model);
          }
        }
        if (!gone()) {
          this.lamps.set(key, made.lon, made.lat, made.lamps);
          this.stands(`street ${key}`, made);
        }
      }
    } catch (err) {
      console.warn("Could not furnish a street", err);
    } finally {
      this.making--;
    }
  }
}

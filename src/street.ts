import { Cartesian3, type CustomShader, type Model, type Scene, ShadowMode } from "cesium";
import { onGround } from "./draw-order";
import type { Walls } from "./footprints";
import type { Lamps } from "./lamps";
import type { Land } from "./land";
import type { Parted } from "./mesh";
import { MODEL } from "./model-paint";
import { drawParts } from "./parts";
import { roadShader } from "./road-paint";
import { paintedShader, shaderFor } from "./shaders";
import type { Thing } from "./solid";
import { type Between, distanceTo, extentOf, type Houses, type Near, type Look, nothingYet, shown, squaresNear, stand, wallsFor } from "./squares";
import type { Furnished, StreetStyle } from "./street-plan";
import { fitter } from "./wall-fitter";

/** Squares that are being made at the same time: while the player walks, and on the way to a place. */
const AT_ONCE = { walking: 2, travelling: 4 };

/** Metres to a square from which its small things show. */
const FINE = 38;

interface Square extends Between {
  /** The road, and that it was looked for. */
  road?: Model;
  paved: boolean;
  /** What stands along it. */
  things: Model[];
  /** The model with the small things, which is one of them. */
  fine?: Model;
  /** What carries or stops people: a road with parts that lie higher than the ground, and houses. */
  solid: Model[];
  /** Something for it is being made. */
  busy: boolean;
}

let shader: CustomShader | undefined;
/** The paint for everything that stands on streets and in parks. */
export function thingShader(): CustomShader {
  if (!shader || shader.isDestroyed()) shader = paintedShader(MODEL, "model(fsInput, gloss)", { share: 0.04 });
  return shader;
}

/** What roads look like. */
export const roadLook = (): Look => ({ customShader: roadShader(), shadows: ShadowMode.RECEIVE_ONLY });
/** What houses of our own look like. With these settings, Cesium writes the very same shader for them as for those of the city. */
export const houseLook = (): Look => ({ customShader: shaderFor("bldg"), backFaceCulling: false, allowPicking: true });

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
  stands: (name: string, what: Furnished) => void = () => {};

  constructor(
    private readonly scene: Scene,
    private readonly land: Land,
    private readonly lamps: Lamps,
    private readonly city: Houses,
  ) {}

  /** Adds the squares that came near, nearest first, and takes away those far behind. */
  update(lon: number, lat: number, travelling: boolean): void {
    const atOnce = travelling ? AT_ONCE.travelling : AT_ONCE.walking;
    for (const [key, { fine }] of this.squares) {
      const away = distanceTo(key, lon, lat);
      if (fine) fine.show = away < Math.min(FINE, this.reach * 0.4);
      if (!this.reach || away > this.reach + 60) this.remove(key);
    }
    const near = squaresNear(lon, lat, this.reach);
    const missing = near.filter(({ key }) => !this.squares.has(key));
    this.wanted = missing.length;
    for (const square of missing.slice(0, Math.max(0, atOnce - this.making))) void this.make(square);
    // Where things stand along the road depends on the houses there.
    for (const one of near) {
      if (this.making >= atOnce) break;
      const square = this.squares.get(one.key);
      const walls = square?.paved && !square.busy ? wallsFor(this.city, one, square) : undefined;
      if (walls) void this.furnish(one, square!, walls);
    }
  }

  /** True once every square in reach is there. */
  get ready(): boolean {
    return this.wanted === 0 && this.making === 0 && [...this.squares.values()].every(({ made, road, things }) => made && [road, ...things].every((m) => !m || m.ready || !m.show));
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
    const { road, things = [] } = this.squares.get(key) ?? {};
    for (const model of [road, ...things]) if (model) this.scene.primitives.remove(model);
    this.lamps.remove(key);
    this.squares.delete(key);
  }

  /** The road, with its pavements. */
  private async make({ key, x, y }: Near): Promise<void> {
    const { visit } = this;
    const square: Square = { ...nothingYet(), paved: false, things: [], solid: [], busy: false };
    this.squares.set(key, square);
    this.making++;
    this.wanted--;
    // The player may leave, or walk on, in the meantime.
    const gone = () => visit !== this.visit || this.squares.get(key) !== square;
    try {
      const road = await this.land.pave(x, y);
      if (!road || gone()) return;
      const model = await stand(this.scene, road, roadLook(), gone, road.raised);
      if (!model) return;
      onGround.add(model);
      square.road = model;
      if (road.raised) square.solid.push(model);
    } catch (err) {
      console.warn("Could not pave a street", err);
    } finally {
      square.paved = true;
      this.making--;
    }
  }

  /** What stands along the road. When it is made once more, the first version stays until the second one is ready. */
  private async furnish(near: Near, square: Square, walls: Walls): Promise<void> {
    const { key, x, y } = near;
    const { visit } = this;
    this.making++;
    square.busy = true;
    const gone = () => visit !== this.visit || this.squares.get(key) !== square;
    const fresh: Model[] = [];
    try {
      const [lon, lat, metres] = extentOf(near);
      const made = await this.land.furnish(x, y, this.style, walls, await fitter.fronts(lon, lat, metres * 1.42));
      if (gone()) return;
      const old = square.things;
      const put = async (file: Blob | undefined, look: Look, parts?: Parted["parts"], solid = false) => {
        const model = file && (await stand(this.scene, { ...made!, file }, look, gone, solid));
        if (!model) return;
        fresh.push(model);
        if (parts) drawParts(model, parts);
        return model;
      };
      const [, fine, houses, steps] = await Promise.all([
        put(made?.whole?.file, { customShader: thingShader() }, made?.whole?.parts),
        put(made?.fine?.file, { customShader: thingShader() }, made?.fine?.parts),
        put(made?.houses, houseLook(), undefined, true),
        put(made?.steps, roadLook()),
      ]);
      if (steps) onGround.add(steps);
      if (old.length) await shown(fresh, gone);
      if (gone()) return;
      Object.assign(square, { things: fresh, fine, solid: [...(square.road && square.solid.includes(square.road) ? [square.road] : []), ...(houses ? [houses] : [])] });
      if (made) {
        this.lamps.set(key, made.lon, made.lat, made.lamps);
        this.stands(`street ${key}`, made);
      }
      for (const model of old) this.scene.primitives.remove(model);
    } catch (err) {
      console.warn("Could not furnish a street", err);
    } finally {
      if (gone()) for (const model of fresh) this.scene.primitives.remove(model);
      square.made = true;
      square.busy = false;
      this.making--;
    }
  }
}

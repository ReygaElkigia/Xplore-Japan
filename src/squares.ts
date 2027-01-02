import { Axis, Cartesian3, type FrameState, Matrix4, Model, type Scene, Transforms } from "cesium";
import { MARGIN, type Walls } from "./footprints";
import { latOf, lonOf, PARTS, xOf, yOf } from "./map-data";
import { trianglesIn } from "./mesh";
import type { Paved } from "./road-plan";
import { OWN_LIGHT } from "./shaders";
import { hypot } from "./shapes";
import { ownTriangles } from "./triangles";

/** The squares in which streets, trees and bushes are made and shown, about 125 metres wide. */
export interface Near {
  key: string;
  x: number;
  y: number;
  /** Metres from the player to its nearest edge. */
  away: number;
}

const metresAt = (lat: number) => 111_320 * Math.cos((lat * Math.PI) / 180) * (lonOf(1 / PARTS) - lonOf(0));

/** Metres from a spot to a square, by the name that `squaresNear` gave it. */
export function distanceTo(key: string, lon: number, lat: number): number {
  const [i, j] = key.split("/").map(Number);
  const [x, y] = [xOf(lon) * PARTS, yOf(lat) * PARTS];
  return hypot(Math.max(i - x, 0, x - i - 1), Math.max(j - y, 0, y - j - 1)) * metresAt(lat);
}

/** All squares within so many metres, nearest first. */
export function squaresNear(lon: number, lat: number, reach: number): Near[] {
  const [i, j] = [Math.floor(xOf(lon) * PARTS), Math.floor(yOf(lat) * PARTS)];
  const steps = reach ? Math.ceil(reach / metresAt(lat)) : -1;
  const found: Near[] = [];
  for (let x = i - steps; x <= i + steps; x++)
    for (let y = j - steps; y <= j + steps; y++) {
      const key = `${x}/${y}`;
      const away = distanceTo(key, lon, lat);
      if (away < reach) found.push({ key, x, y, away });
    }
  return found.sort((a, b) => a.away - b.away);
}
/** The middle of a square in degrees. */
export const middleOf = ({ x, y }: { x: number; y: number }): [lon: number, lat: number] => [lonOf((x + 0.5) / PARTS), latOf((y + 0.5) / PARTS)];

/** The 3D city, as far as others have to know where its houses stand. */
export interface Houses {
  missing(lon: number, lat: number, metres: number): number;
  readonly calm: boolean;
  wallsAround(lon: number, lat: number, metres: number, from?: { lon: number; lat: number }): Walls;
}
/** What was made between the houses of a square. */
export interface Between {
  /** It is there. */
  made: boolean;
  /** How many tiles of the city were missing when it was made, and how much was known of the walls. */
  lacked: number;
  known: number;
  /** When it was first looked at or last made, and when it will be looked at next. */
  since: number;
  next: number;
}
export const nothingYet = (): Between => ({ made: false, lacked: Infinity, known: -1, since: performance.now(), next: 0 });
/** Milliseconds that one waits for the houses of a square. */
const PATIENCE = 14_000;
/** The middle of a square, and metres from there to where one still has to know the houses. */
export function extentOf(square: Near): [lon: number, lat: number, metres: number] {
  const [lon, lat] = middleOf(square);
  return [lon, lat, metresAt(lat) / 2 + MARGIN];
}

/**
 * Says when to make what stands between the houses of a square: as soon as these are there, or nothing more
 * comes. What was made while some were missing is made once more when there are fewer of those, should that
 * change anything. Returns the walls then.
 */
export function wallsFor(city: Houses, square: Near, state: Between): Walls | undefined {
  const now = performance.now();
  if (!state.lacked || now < state.next) return;
  if (state.made) state.next = now + 1_000;
  const [lon, lat, metres] = extentOf(square);
  const missing = city.missing(lon, lat, metres * 1.42);
  if (missing >= state.lacked || (missing && !city.calm && now - state.since < PATIENCE)) return;
  state.lacked = missing;
  state.since = now;
  const walls = city.wallsAround(lon, lat, metres);
  if (walls.length === state.known) return;
  state.known = walls.length;
  return walls;
}

/** Waits until all of these can be seen, so that they can take the place of others. */
export async function shown(models: Model[], gone: () => boolean): Promise<void> {
  for (let i = 0; i < 60 && !gone() && models.some(({ ready }) => !ready); i++) await new Promise((r) => setTimeout(r, 50));
}

/** Frames after which nothing about a model changes any more, unless somebody moves it. */
const SETTLED = 60;
/** Cesium goes through everything about each model in every frame. Of a model that stands still, it only has to know what to draw. */
export function rest(model: Model): void {
  const { update } = model;
  const place = new Matrix4();
  let frames = 0;
  const once = (frame: FrameState) => {
    if (!Matrix4.equals(model.modelMatrix, place)) {
      Matrix4.clone(model.modelMatrix, place);
      frames = 0;
    }
    if (!model.ready || frames++ < SETTLED) return update.call(model, frame);
    if (model.show && frame.passes.render) model.sceneGraph.pushDrawCommands(frame);
  };
  Object.assign(model, { update: once });
}

export type Look = Partial<Parameters<typeof Model.fromGltfAsync>[0]>;
/** Opens a file made by a worker. `gone` says whether nobody waits for it any more, and `solid` that it stops or carries people. */
export async function stand(scene: Scene, { file, lon, lat, height }: Paved, look: Look, gone: () => boolean, solid = false): Promise<Model | undefined> {
  const url = URL.createObjectURL(file);
  const release = () => URL.revokeObjectURL(url);
  const modelMatrix = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(lon, lat, height));
  const [model, triangles] = await Promise.all([Model.fromGltfAsync({ url, modelMatrix, upAxis: Axis.Z, forwardAxis: Axis.X, allowPicking: false, ...OWN_LIGHT, ...look }), solid ? trianglesIn(file) : undefined]).catch((err: unknown) => {
    release();
    throw err;
  });
  model.readyEvent.addEventListener(release);
  model.errorEvent.addEventListener(release);
  if (gone()) return void model.destroy();
  if (triangles) ownTriangles.set(model, triangles);
  rest(model);
  return scene.primitives.add(model) as Model;
}

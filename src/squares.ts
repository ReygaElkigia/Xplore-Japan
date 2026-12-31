import { Axis, Cartesian3, Model, type Scene, Transforms } from "cesium";
import { latOf, lonOf, xOf, yOf } from "./map-data";
import type { Paved } from "./road-plan";
import { OWN_LIGHT } from "./shaders";
import { PARTS } from "./street-plan";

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
  return Math.hypot(Math.max(i - x, 0, x - i - 1), Math.max(j - y, 0, y - j - 1)) * metresAt(lat);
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

type Options = Partial<Parameters<typeof Model.fromGltfAsync>[0]>;
/** Opens a file made by a worker. `gone` says whether nobody waits for it any more. */
export async function stand(scene: Scene, { file, lon, lat, height }: Paved, options: Options, gone: () => boolean): Promise<Model | undefined> {
  const url = URL.createObjectURL(file);
  const release = () => URL.revokeObjectURL(url);
  const modelMatrix = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(lon, lat, height));
  const model = await Model.fromGltfAsync({ url, modelMatrix, upAxis: Axis.Z, forwardAxis: Axis.X, ...OWN_LIGHT, ...options }).catch((err: unknown) => {
    release();
    throw err;
  });
  model.readyEvent.addEventListener(release);
  model.errorEvent.addEventListener(release);
  if (gone()) return void model.destroy();
  return scene.primitives.add(model) as Model;
}

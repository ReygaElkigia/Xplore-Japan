import type { Front } from "./bays";
import { streetAt } from "./decks";
import type { Walls } from "./footprints";
import { type GroundPicture, paintGround } from "./ground-nodes";
import { type Net, netAround } from "./net";
import { groundAt, tileHeights } from "./relief";
import { pave, type Paved } from "./road-plan";
import { type Shore, shoreOf } from "./shore-plan";
import { type Furnished, furnish, type StreetStyle } from "./street-plan";
import { grow, type Square, type Wood } from "./woods-plan";

/** Works out the shape of the ground and what stands along the streets, away from the thread that draws. */
export type LandRequest =
  | { id: number; what: "tile"; x: number; y: number; level: number; size: number }
  | { id: number; what: "points"; points: Float64Array; street: boolean }
  | { id: number; what: "picture"; lon: number; lat: number; reach: number; arrival: number }
  | { id: number; what: "street"; x: number; y: number; style: StreetStyle; walls?: Walls; fronts?: Front[] }
  | { id: number; what: "road"; x: number; y: number }
  | { id: number; what: "shore"; x: number; y: number; old: boolean }
  | { id: number; what: "wood"; square: Square; far: boolean; walls?: Walls }
  | { id: number; what: "net"; lon: number; lat: number; reach: number; origin: { lon: number; lat: number; height: number }; walls?: Walls };
export interface LandReply {
  id: number;
  result?: Answer;
  failed?: boolean;
}
type Answer = Float32Array | GroundPicture | Furnished | Paved | Shore | Wood | Net | null;

async function answer(request: LandRequest): Promise<Answer> {
  switch (request.what) {
    case "tile":
      return tileHeights(request.x, request.y, request.level, request.size);
    case "points":
      return (request.street ? streetAt : groundAt)(request.points);
    case "picture":
      return paintGround(request.lon, request.lat, request.reach, request.arrival);
    case "street":
      return furnish(request.x, request.y, request.style, request.walls, request.fronts);
    case "road":
      return pave(request.x, request.y);
    case "shore":
      return shoreOf(request.x, request.y, request.old);
    case "wood":
      return grow(request.square, request.far, request.walls);
    case "net":
      return netAround(request.lon, request.lat, request.reach, request.origin, request.walls);
  }
}

self.onmessage = async ({ data }: MessageEvent<LandRequest>) => {
  const reply: LandReply = await answer(data).then(
    (result) => ({ id: data.id, result }),
    () => ({ id: data.id, failed: true }),
  );
  const { result } = reply;
  const numbers = result instanceof Float32Array ? result : result && "bytes" in result ? result.bytes : undefined;
  self.postMessage(reply, { transfer: numbers ? [numbers.buffer] : [] });
};

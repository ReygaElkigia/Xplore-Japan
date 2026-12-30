import { groundAt, setBridges, tileHeights } from "./relief";
import { type Furnished, furnish, type StreetStyle } from "./street-plan";

/** Works out the shape of the ground and what stands along the streets, away from the thread that draws. */
export type LandRequest =
  | { id: number; what: "bridges"; areas: number[][] }
  | { id: number; what: "tile"; x: number; y: number; level: number; size: number }
  | { id: number; what: "points"; points: Float64Array }
  | { id: number; what: "street"; x: number; y: number; style: StreetStyle };
export interface LandReply {
  id: number;
  result?: Float32Array | Furnished | null;
  failed?: boolean;
}

async function answer(request: LandRequest): Promise<Float32Array | Furnished | null> {
  switch (request.what) {
    case "bridges":
      setBridges(request.areas);
      return null;
    case "tile":
      return tileHeights(request.x, request.y, request.level, request.size);
    case "points":
      return groundAt(request.points);
    case "street":
      return furnish(request.x, request.y, request.style);
  }
}

self.onmessage = async ({ data }: MessageEvent<LandRequest>) => {
  const reply: LandReply = await answer(data).then(
    (result) => ({ id: data.id, result }),
    () => ({ id: data.id, failed: true }),
  );
  self.postMessage(reply, { transfer: reply.result instanceof Float32Array ? [reply.result.buffer] : [] });
};

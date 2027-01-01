import type { Front, Kind } from "./bays";
import type { P3 } from "./mesh";
import { type Axes, measure, type Part, Town } from "./wall-fit";

/** Measures the walls of the city and fits them between each other, away from the thread that draws. See wall-fit.ts. */
export type FitRequest =
  | { what: "enter"; axes: Axes }
  | { what: "measure"; id: number; points: Float32Array; corners: Uint16Array | Uint32Array; owners?: ArrayLike<number>; normals?: Float32Array }
  | { what: "place"; id: number; file: number; at: P3; names: string[]; kinds: Kind[]; worth: number }
  | { what: "fronts"; id: number; at: P3; turn: number[]; metres: number }
  | { what: "forget"; id: number };
export type FitReply =
  | ({ what: "measured"; id: number; points: Float32Array; corners: Uint16Array | Uint32Array; owners?: ArrayLike<number>; normals?: Float32Array } & Omit<Part, "runs" | "members">)
  | { what: "failed"; id: number; points: Float32Array; corners: Uint16Array | Uint32Array; owners?: ArrayLike<number>; normals?: Float32Array }
  | { what: "fronts"; id: number; fronts: Front[] }
  /** Walls that fit better now, and how many parts were placed so far. */
  | { what: "fitted"; parts: { id: number; along: Uint16Array<ArrayBuffer> }[]; placed: number };

let axes: Axes | undefined;
let town = new Town();
/** Parts whose place is not known yet. */
const waiting = new Map<number, Part>();
let placed = 0;
let planned: ReturnType<typeof setTimeout> | undefined;

const post = (reply: FitReply, transfer: Transferable[] = []) => self.postMessage(reply, { transfer });
const buffersOf = (lists: (ArrayLike<number> | undefined)[]) => lists.flatMap((list) => (ArrayBuffer.isView(list) ? [list.buffer as ArrayBuffer] : []));

/** Fits the walls of all parts that came since the last time. */
function settle(): void {
  if (planned === undefined) return;
  clearTimeout(planned);
  planned = undefined;
  const parts = [...town.settle()].map((id) => ({ id, along: town.along(id).slice() }));
  post({ what: "fitted", parts, placed }, buffersOf(parts.map(({ along }) => along)));
}

self.onmessage = ({ data }: MessageEvent<FitRequest>) => {
  if (data.what === "enter") {
    axes = data.axes;
    town = new Town();
    waiting.clear();
  } else if (data.what === "measure") {
    const { id, points, corners, owners, normals } = data;
    try {
      const part = measure(points, corners, owners, normals, axes!);
      waiting.set(id, part);
      const { along, around, low, uprights, whose, plots, box, stretches, sizes } = part;
      post({ what: "measured", id, points, corners, owners, normals, along, around, low, uprights, whose, plots, box, stretches, sizes }, buffersOf([points, corners, owners, normals, around, low, whose, plots, stretches, sizes]));
    } catch (err) {
      // The walls are worth showing without that, too.
      console.error(err);
      post({ what: "failed", id, points, corners, owners, normals });
    }
  } else if (data.what === "place") {
    const part = waiting.get(data.id);
    waiting.delete(data.id);
    if (part) town.add(data.id, part, data);
    placed++;
    // Several parts often come at once, and each has to do with those next to it.
    planned ??= setTimeout(settle, 25);
  } else if (data.what === "fronts") {
    settle();
    post({ what: "fronts", id: data.id, fronts: town.fronts(data.at, data.turn, data.metres) });
  } else {
    waiting.delete(data.id);
    town.remove(data.id);
  }
};

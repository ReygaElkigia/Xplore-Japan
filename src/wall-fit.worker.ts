import type { Front, Kind } from "./bays";
import { STEP } from "./bays";
import { coversOf, type Link, type Rebuilt, rebuild } from "./bridge-fit";
import { buffersOf, Canopy, type Carved, type Given, LOOKS } from "./carving";
import { sortHouses } from "./house-order";
import type { P3 } from "./mesh";
import { type Axes, type Changes, measure, type Part, Town } from "./wall-fit";

/** Measures the walls of the city and fits them between each other, away from the thread that draws. See wall-fit.ts. */
export type FitRequest =
  | { what: "enter"; axes: Axes }
  /** See opening.worker.ts for how houses and bridges change. `links` are for bridges only: the pieces that they lack. */
  | ({ what: "measure"; id: number; links?: Link[]; carved?: Carved } & Given & Changes)
  | { what: "place"; id: number; file: number; at: P3; names: string[]; kinds: Kind[]; worth: number }
  | { what: "fronts"; id: number; at: P3; turn: number[]; metres: number }
  | { what: "forget"; id: number };
export type FitReply =
  | ({ what: "measured"; id: number; bridge?: Bridge; open?: Pick<Carved, "covers" | "whose"> } & Given & Omit<Part, "runs" | "members" | "feet">)
  | ({ what: "failed"; id: number } & Given)
  | { what: "fronts"; id: number; fronts: Front[] }
  /** Walls that fit better now, and how many parts were placed so far. */
  | { what: "fitted"; parts: ({ id: number } & Pick<Part, "along" | "turns">)[]; placed: number };

/** What is known about a bridge besides its walls. */
export interface Bridge {
  /** How to draw it, unless the file is good enough. */
  rebuilt?: Rebuilt;
  /** What keeps trees away, see `coversOf`. */
  covers: Float32Array<ArrayBuffer>;
}

let axes: Axes | undefined;
let town = new Town();
/** Parts whose place is not known yet. */
const waiting = new Map<number, Part>();
let placed = 0;
let planned: ReturnType<typeof setTimeout> | undefined;

const post = (reply: FitReply, transfer: Transferable[] = []) => self.postMessage(reply, { transfer });

/** Sorts the triangles of bridges, so that only those in view have to be drawn. */
function orderOf({ points, corners, owners }: Rebuilt, { east, north, up }: Axes): Pick<Part, "stretches" | "sizes"> {
  const metres = [east, north, up].map(([a, b, c]) => Float32Array.from({ length: points.length / 3 }, (_, i) => points[i * 3] * a + points[i * 3 + 1] * b + points[i * 3 + 2] * c));
  const whose = Uint32Array.from(owners);
  return sortHouses(points, metres, corners, whose, whose.reduce((most, owner) => Math.max(most, owner), 0) + 1);
}

/** Tells the shader which points belong to open roofs and passages. Nobody has to fit anything to those. */
function mark(part: Part, { first, looks }: Carved): void {
  const whatOf = (point: number) => (point < first ? 0 : looks[(point - first) * LOOKS + 2]);
  part.runs = part.runs.flatMap((run) => {
    const what = whatOf(part.members[run.first]);
    // The walls of a passage are still a part of the outline of their house, but nothing can be in them.
    return what === Canopy.Wall ? [{ ...run, count: 0, lows: [[0, run.long]], passage: true }] : what ? [] : [run];
  });
  for (let i = 0; i < looks.length; i += LOOKS) {
    const [along, across, what, tall] = looks.subarray(i, i + LOOKS);
    if (!what) continue;
    const point = (first + i / LOOKS) * 4;
    part.along.fill(0, point, point + 4);
    part.around.set([along / STEP, across / STEP, tall / STEP, 0], point);
    // The feet of posts and walls go on into the ground.
    part.turns.set([what, (what === Canopy.Post || what === Canopy.Wall) && across > tall - 0.1 ? 1 : 0, 0, 0], point);
  }
}

/** Fits the walls of all parts that came since the last time. */
function settle(): void {
  if (planned === undefined) return;
  clearTimeout(planned);
  planned = undefined;
  const parts = [...town.settle()].map((id) => ({ id, along: town.along(id).slice(), turns: town.turns(id).slice() }));
  post({ what: "fitted", parts, placed }, buffersOf(...parts));
}

function look(data: FitRequest & { what: "measure" }): void {
  const { id, links, carved } = data;
  try {
    const shape = carved ?? data;
    const rebuilt = links && rebuild(shape.points, shape.corners, shape.owners, axes!, links);
    // What is not built anew goes back as it came, if it is a bridge. Others are opened in there.
    const { points, corners, owners, normals, paints } = links ? data : shape;
    const { solid } = rebuilt ?? {};
    const part = solid ? measure(solid.points, solid.corners, solid.owners, undefined, axes!) : measure(points, corners, owners, normals, axes!, data);
    if (carved && !links) mark(part, carved);
    // Only what is drawn has steps and handrails.
    if (rebuilt) Object.assign(part, orderOf(rebuilt, axes!));
    else if (!links) waiting.set(id, part);
    const bridge = links && { rebuilt, covers: coversOf(solid ?? { points, corners }, axes!) };
    const { along, around, turns, low, uprights, whose, plots, box, stretches, sizes } = part;
    const given = { points, corners, owners, normals, paints };
    const found = { around, low, whose, plots, stretches, sizes };
    const open = carved && !links ? { covers: carved.covers, whose: carved.whose } : undefined;
    // The worker still needs `along` and `turns` to fit them.
    post({ what: "measured", id, ...given, ...found, along, turns, uprights, box, bridge, open }, buffersOf(given, found, open, rebuilt, solid));
  } catch (err) {
    // The walls are worth showing without that, too.
    console.error(err);
    const { points, corners, owners, normals, paints } = data;
    post({ what: "failed", id, points, corners, owners, normals, paints });
  }
}

self.onmessage = ({ data }: MessageEvent<FitRequest>) => {
  if (data.what === "enter") {
    axes = data.axes;
    town = new Town();
    waiting.clear();
  } else if (data.what === "measure") look(data);
  else if (data.what === "place") {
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

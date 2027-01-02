import { DEEPER } from "./bays";
import { hangUp, openRoofs } from "./canopies";
import { buffersOf, type Carved, Carving, type Given, lowestOf, type Plot, type Shape, type Triangle } from "./carving";
import type { P2, P3 } from "./mesh";
import { blockedBy, openPassages } from "./passages";
import { type Box, inside, nearestOn, overlap } from "./shapes";
import { sunkAmong } from "./uphill";
import type { Axes, Changes } from "./wall-fit";
import { soon, Surroundings } from "./ways";

/**
 * Opens the roofs without walls in the files of the city, and leads streets through the houses and bridges that stand
 * on them, away from the thread that draws. Houses that the land hides grow. Then wall-fit.worker.ts measures them all,
 * and while it does, the next ones are opened here.
 */
export type OpenRequest =
  | { what: "enter"; axes: Axes; lon: number; lat: number }
  | ({ what: "open"; id: number } & Known & Given);
/** What is known about a piece of a file besides its shape. */
export interface Known {
  /** There are bridges in it, and no houses. */
  bridge: boolean;
  /** The houses that are roofs without walls, if the file knows that. */
  roofs?: number[];
  /** Where its origin is from where the trip began. Without that, nothing can be opened in there. */
  at?: P3;
  /** Where the player is, from there. */
  eyes?: P3;
  /** A number for the file, if it comes in several pieces, and how many those are. */
  file?: { id: number; pieces: number };
}
/** The shape as it came in, and the same with something opened, if there was anything. */
export type OpenReply = { what: "opened"; id: number; carved?: Carved } & Given & Changes;

let axes: Axes | undefined;
let surroundings: Surroundings | undefined;

type Piece = OpenRequest & { what: "open" };
/** What becomes of a file: each of its pieces, where that changes, and its houses. */
interface Opened extends Changes {
  carved: (Carved | undefined)[];
}
/** Files of which some pieces are still on their way. */
const coming = new Map<number, { here: Piece[]; complete: () => void; opened: Promise<Opened> }>();

/** Opens the houses of a file once all of its pieces are here, as the walls of a house may be in one of them and its roof in another. Gives what becomes of this one. */
async function openedWith(piece: Piece): Promise<{ carved?: Carved } & Changes> {
  const { id, pieces } = piece.file ?? { id: -1 - piece.id, pieces: 1 };
  let file = coming.get(id);
  if (!file) {
    const here: Piece[] = [];
    let complete = () => {};
    const all = new Promise<void>((done) => (complete = done));
    file = { here, complete, opened: soon(all).then(() => (coming.delete(id), opened(here))) };
    coming.set(id, file);
  }
  const nth = file.here.push(piece) - 1;
  if (file.here.length === pieces) file.complete();
  const { carved, ...changes } = await file.opened;
  return { carved: carved[nth], ...changes };
}

/** What begins so many metres over the land hangs between two other houses. The walls of all others are drawn down to the ground. */
const HANGS = DEEPER + 0.5;
/** Finds such houses in a file that is `at` that place, and how high the land is below each of them. */
async function hangingIn(houses: Map<number, Plot>, at: P3): Promise<Map<number, number>> {
  const all = [...houses.values()];
  // In most files no house begins so far over the one next to it, and nobody has to ask for the land.
  const high = [...houses].filter(([, { box: [west, south, east, north], low }]) => all.some((other) => other.low < low - HANGS && overlap(other.box, [west - 1, south - 1, east + 1, north + 1])));
  const land = high.length ? await surroundings!.land(high.map(([, { box: [west, south, east, north] }]) => [(west + east) / 2 + at[0], (south + north) / 2 + at[1]])) : [];
  return new Map(high.map(([owner], i): [number, number] => [owner, land[i] - at[2]]).filter(([owner, height]) => houses.get(owner)!.low > height + HANGS));
}

async function opened(shapes: Piece[]): Promise<Opened> {
  const [{ at, bridge, eyes, roofs: known }] = shapes;
  const whole = shapes.filter((shape): shape is Piece & Shape => !!shape.owners && !!shape.at);
  if (!at || whole.length < shapes.length) return { carved: [] };
  const pieces = whole.map((shape) => new Carving(shape, axes!));
  const houses = new Map<number, Plot>();
  for (const piece of pieces) piece.houses(houses);
  const around = [...houses.values()].reduce<Box>(([west, south, east, north], { box }) => [Math.min(west, box[0]), Math.min(south, box[1]), Math.max(east, box[2]), Math.max(north, box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  const streets = await surroundings!.near(around.map((n, i) => n + at[i % 2]) as Box);
  // Some cities do not say which of their houses are roofs without walls, but the map does. Those are as large, and in the same place.
  const flat = streets.roofs.map((ring) => ring.map(([x, y]): P2 => [x - at[0], y - at[1]]));
  const matches = ([west, south, east, north]: Box) =>
    flat.some((ring) => {
      const [wide, deep] = [0, 1].map((k) => Math.max(...ring.map((p) => p[k])) - Math.min(...ring.map((p) => p[k])));
      return inside(ring, (west + east) / 2, (south + north) / 2) && Math.abs(east - west - wide) < 2 + 0.2 * wide && Math.abs(north - south - deep) < 2 + 0.2 * deep;
    });
  const roofs = new Set(bridge ? [] : (known ?? [...houses].filter(([, { box }]) => matches(box)).map(([owner]) => owner)));
  const none = new Map<number, number>();
  const land = async (spots: P2[], made: boolean) => (await surroundings!.land(spots.map(([x, y]) => [x + at[0], y + at[1]]), made)).map((height) => height - at[2]);
  const [blocked, hanging, sunk] = await Promise.all([blockedBy(pieces, roofs, streets.ways, at), bridge ? none : hangingIn(houses, at), bridge || !eyes ? none : sunkAmong(houses, pieces, [eyes[0] - at[0], eyes[1] - at[1]], land)]);
  for (const owner of [...roofs, ...blocked.keys()]) hanging.delete(owner);
  for (const owner of [...roofs, ...blocked.keys(), ...hanging.keys()]) sunk.delete(owner);
  if (sunk.size) for (const piece of pieces) piece.raise(sunk, houses);
  if (!roofs.size && !blocked.size && !hanging.size) return { carved: [] };
  const taken = new Map<number, Triangle[]>();
  for (const piece of pieces) piece.take({ has: (owner) => roofs.has(owner) || blocked.has(owner) || hanging.has(owner) }, taken);
  const grounds = new Map([...taken].map(([owner, triangles]) => [owner, hanging.get(owner) ?? lowestOf(triangles)]));
  for (const [owner, land] of hanging) hangUp(owner, taken.get(owner)!, land);
  for (const [owner, hits] of blocked) await openPassages(owner, taken.get(owner)!, hits, streets.ways, at, bridge);
  const open = new Map<number, Triangle[]>([...taken].filter(([owner]) => roofs.has(owner)));
  openRoofs(pieces, open, ([x, y]) => streets.ways.some(({ line, half }) => nearestOn(line, x + at[0], y + at[1]).far < Math.max(1.2, half - 0.6)));
  return { carved: pieces.map((piece) => piece.done()), open: new Set([...roofs, ...hanging.keys()]), grounds };
}

self.onmessage = async ({ data }: MessageEvent<OpenRequest>) => {
  if (data.what === "enter") {
    axes = data.axes;
    surroundings = new Surroundings(data.lon, data.lat);
  } else {
    const { id, points, corners, owners, normals, paints } = data;
    const shape = { points, corners, owners, normals, paints };
    // The houses are worth showing as they are, too.
    const changed = await openedWith(data).catch((err: unknown) => void console.error(err));
    self.postMessage({ what: "opened", id, ...shape, ...changed } satisfies OpenReply, { transfer: buffersOf(shape, changed?.carved) });
  }
};

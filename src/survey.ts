import { metresPerDegree, ownData } from "./map-data";
import type { P2 } from "./mesh";
import { hypot } from "./shapes";

/** One thing that is painted on a street: a line, an arrow, a word, a crossing. Points are longitude and latitude. */
export interface Painted {
  yellow: boolean;
  /** Metres over the ellipsoid. Some lie on a motorway above the street. */
  height: number;
  points: P2[];
  /** Three for each triangle. */
  corners: number[];
}
interface Survey {
  id: string;
  lon: number;
  lat: number;
}

/** How far the files reach from the middle of a place, see scripts/build-survey.mjs. */
const RADIUS = 400;

let surveys: Promise<Survey[]> | undefined;
const files = new Map<string, Promise<Painted[]>>();

/** One thing that really stands on a street. */
export interface Standing {
  what: "subway" | "lift" | "shelter" | "phone" | "post" | "stop" | "statue" | "lantern" | "meter";
  lon: number;
  lat: number;
  /** Which way its longer side runs, in radians from east. That of a way down to the subway runs from where one goes in. */
  turn: number;
  long: number;
  wide: number;
  /** It is a building in the city data, see scripts/find-kiosks.mjs. All others come from the survey of the streets, which leaves out nothing. */
  built: boolean;
}
type Row = [what: Standing["what"] | "", lon: number, lat: number, turn: number, long: number, wide: number, more: number | string];
let kiosks: Promise<Row[]> | undefined;
const readKiosks = () => (kiosks ??= ownData("kiosks.json").then((res) => res.json() as Promise<Row[]>));
let standing: Promise<Standing[]> | undefined;
async function readStanding(): Promise<Standing[]> {
  const [things, others] = await Promise.all([ownData("things.json").then((res) => res.json() as Promise<Row[]>), readKiosks()]);
  return [things, others].flatMap((rows, k) => rows.flatMap(([what, lon, lat, turn, long, wide]) => (what ? [{ what, lon, lat, turn: (turn * Math.PI) / 180, long, wide, built: k > 0 }] : [])));
}
/** Names of the buildings that are something else, and built as that. */
export const kioskNames = async (): Promise<string[]> => (await readKiosks()).map((row) => String(row[6]));

/** What really stands on the streets within so many metres, as far as that is known. */
export async function standingNear(lon: number, lat: number, metres: number): Promise<Standing[]> {
  const all = await (standing ??= readStanding());
  const [perLon, perLat] = metresPerDegree(lat);
  return all.filter((one) => hypot((one.lon - lon) * perLon, (one.lat - lat) * perLat) < metres);
}

async function read({ id, lon, lat }: Survey): Promise<Painted[]> {
  const numbers = new Int16Array(await (await ownData(`markings/${id}.bin`)).arrayBuffer());
  const [perLon, perLat] = metresPerDegree(lat);
  const out: Painted[] = [];
  for (let i = 0; i < numbers.length; ) {
    const [yellow, height, count, triangles] = numbers.subarray(i, i + 4);
    i += 4;
    const points = Array.from({ length: count }, (_, k): P2 => [lon + numbers[i + k * 2] / 50 / perLon, lat + numbers[i + k * 2 + 1] / 50 / perLat]);
    i += count * 2;
    out.push({ yellow: yellow === 1, height: height / 10, points, corners: [...numbers.subarray(i, i + triangles * 3)] });
    i += triangles * 3;
  }
  return out;
}

/** What is really painted on the streets within so many metres, as far as it was surveyed. */
export async function paintedNear(lon: number, lat: number, metres: number): Promise<Painted[]> {
  const all = await (surveys ??= ownData("markings/index.json").then((res) => res.json() as Promise<Survey[]>));
  const [perLon, perLat] = metresPerDegree(lat);
  const near = all.filter((s) => hypot((s.lon - lon) * perLon, (s.lat - lat) * perLat) < RADIUS + metres);
  const found = await Promise.all(
    near.map((s) => {
      if (!files.has(s.id)) files.set(s.id, read(s));
      return files.get(s.id)!;
    }),
  );
  return found.flat();
}

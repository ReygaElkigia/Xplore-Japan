/**
 * Roads, water, railways and building outlines from the official vector map of Japan.
 * Used by the workers that paint the ground, level the roads and furnish the streets.
 */
import { knownBridge } from "./bridges";
import { fileFrom } from "./patience";
import { type Place, PLACES } from "./places";
import { areaOf, hypot, inside } from "./shapes";
import { CYCLE, type Signal } from "./signals";
import { isDeep, isDrain, watersOf } from "./waters";

/** Level of the vector map tiles, and the unit for all coordinates in here. */
export const MAP = 16;
/** The city is made in squares, so many along each side of a map tile: about 125 metres each. */
export const PARTS = 4;
export const GSI = "https://cyberjapandata.gsi.go.jp/xyz";

/** Reads a file from public/data. The page lies next to that folder, but its workers in one beside it. */
export async function ownData(name: string): Promise<Response> {
  const file = await fileFrom(new URL(`${"document" in self ? "." : ".."}/data/${name}`, self.location.href).href);
  if (!file) throw new Error(`There is no ${name}`);
  return new Response(file);
}

export type Point = [number, number];
export interface Road {
  points: Point[];
  /** Metres, pavements included. */
  width: number;
  /** Length in metres to keep free of markings at the start and the end. */
  trim: [number, number];
  crossing: [boolean, boolean];
  /** Where just one other road goes on from an end: the way it leaves, in radians to the left of east. */
  on: [number?, number?];
  /** Where it ends at narrower ones: from which way to which it must not come out behind them, in radians to the left of east. */
  past?: [Sector?, Sector?];
  /** Bridges are those in the city data, paths and stairs are not for cars. */
  kind: "road" | "bridge" | "path" | "stairs";
  /** Hangs over the water on a bridge of ours, see decks.ts. */
  deck?: boolean;
  /** Lies above another way on the map. Only bridges of ours do. */
  high?: boolean;
  /** People walk there, but there is nothing to see. */
  unseen?: boolean;
  /** Half of the width of a walk under trees that lies between both directions, in metres. */
  middle?: number;
  /** Most of that walk lies higher than the road, see `raisedAt`. */
  raised?: boolean;
  /** Metres from the middle to the kerb, where that does not follow from the width. */
  half?: number;
}
type Sector = [from: number, to: number];
/** One road at the spot where several meet. */
export interface Arm {
  road: Road;
  /** Which end of the road is here. */
  end: 0 | 1;
  /** The way it leaves, in radians to the left of east. */
  angle: number;
}
/** Three or more roads that meet, in order against the clock. */
export interface Junction {
  at: Point;
  arms: Arm[];
}
export interface Outline {
  ring: Point[];
  /** 0 for houses, 1 for solid buildings of three floors or more, 2 for towers. */
  size: 0 | 1 | 2;
  /** Missing in the 3D data, so that we build it. See houses.ts. */
  own?: boolean;
}
export interface MapTile {
  roads: Road[];
  water: Point[][][];
  rails: { points: Point[]; tracks: number }[];
  /** The platforms of subways and other railways below the ground. */
  platforms: Point[][];
  buildings: Outline[];
  /** Those without walls. */
  roofs: Point[][];
  junctions: Junction[];
}

// ---- Reading vector tiles -------------------------------------------------

type Field = [number, number | Uint8Array];

function varints(b: Uint8Array): number[] {
  const out: number[] = [];
  for (let p = 0; p < b.length; ) {
    let value = 0;
    let scale = 1;
    let byte: number;
    do {
      byte = b[p++];
      value += (byte & 127) * scale;
      scale *= 128;
    } while (byte & 128);
    out.push(value);
  }
  return out;
}

function fields(b: Uint8Array): Field[] {
  let p = 0;
  const varint = () => {
    let value = 0;
    let scale = 1;
    let byte: number;
    do {
      byte = b[p++];
      value += (byte & 127) * scale;
      scale *= 128;
    } while (byte & 128);
    return value;
  };
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Field[] = [];
  while (p < b.length) {
    const key = varint();
    const type = key & 7;
    const field = Math.floor(key / 8);
    if (type === 0) out.push([field, varint()]);
    else if (type === 2) {
      const length = varint();
      out.push([field, b.subarray(p, p + length)]);
      p += length;
    } else {
      out.push([field, type === 5 ? view.getFloat32(p, true) : view.getFloat64(p, true)]);
      p += type === 5 ? 4 : 8;
    }
  }
  return out;
}

const text = new TextDecoder();
const all = (list: Field[], n: number) => list.filter(([f]) => f === n).map(([, v]) => v);

/** Lines or rings of one feature, in map tile units. */
function geometry(commands: number[], extent: number, tx: number, ty: number): Point[][] {
  const parts: Point[][] = [];
  let x = 0;
  let y = 0;
  const signed = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2);
  for (let i = 0; i < commands.length; ) {
    const command = commands[i] & 7;
    const count = commands[i++] >> 3;
    if (command === 7) continue;
    for (let k = 0; k < count; k++) {
      x += signed(commands[i++]);
      y += signed(commands[i++]);
      if (command === 1) parts.push([]);
      parts[parts.length - 1].push([tx + x / extent, ty + y / extent]);
    }
  }
  return parts;
}

export const metresPerUnit = (y: number) => (40_075_017 / 2 ** MAP) / Math.cosh(Math.PI * (1 - (2 * y) / 2 ** MAP));

/** Radius of the kerb around a corner between two roads, in metres. */
export const roundness = (a: Road, b: Road) => (pavementOf(a) && pavementOf(b) ? Math.min(5, Math.min(a.width, b.width) * 0.33) : 1.6);
/** Half of the part of a road that is for cars. */
export const halfOf = (road: Road) => road.width / 2 - pavementOf(road);

/** Metres from a junction to where a road is clear of the one beside it, with room for a round corner. */
function cornerOf(road: Road, other: Arm, angle: number, side: 1 | -1): number {
  const between = (((other.angle - angle) * side) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
  if (between > 2.95 || between < 0.05) return 0;
  const [own, its] = [halfOf(road), halfOf(other.road)];
  return Math.max(0, (its + own * Math.cos(between)) / Math.sin(between) + roundness(road, other.road) / Math.tan(between / 2));
}

/** Reads a tile of the map. Its roads are made to fit between the houses, unless one wants them as they are. */
export async function readMap(tx: number, ty: number, fitted = true): Promise<MapTile> {
  const tile: MapTile = { roads: [], water: [], rails: [], platforms: [], buildings: [], roofs: [], junctions: [] };
  const file = await fileFrom(`${GSI}/optimal_bvmap-v1/${MAP}/${tx}/${ty}.pbf`);
  if (!file) return tile; // Open sea and mountains have none.
  for (const layer of all(fields(new Uint8Array(await file.arrayBuffer())), 3) as Uint8Array[]) {
    const parts = fields(layer);
    const name = text.decode(all(parts, 1)[0] as Uint8Array);
    if (name !== "RdCL" && name !== "WA" && name !== "RailCL" && name !== "BldA") continue;
    const keys = (all(parts, 3) as Uint8Array[]).map((k) => text.decode(k));
    const values = (all(parts, 4) as Uint8Array[]).map((v) => {
      const value = fields(v)[0]?.[1];
      return value instanceof Uint8Array ? text.decode(value) : value;
    });
    const extent = (all(parts, 5)[0] as number) ?? 4096;
    for (const feature of all(parts, 2) as Uint8Array[]) {
      const f = fields(feature);
      const shape = geometry(varints(all(f, 4)[0] as Uint8Array), extent, tx, ty);
      const tags = varints((all(f, 2)[0] as Uint8Array) ?? new Uint8Array());
      const tag = (key: string) => {
        for (let i = 0; i < tags.length; i += 2) if (keys[tags[i]] === key) return values[tags[i + 1]];
      };
      if (name === "WA") {
        // One entry can hold several waters. The holes in each run the other way round.
        for (const ring of shape) {
          if (ring === shape[0] || areaOf(ring) > 0) tile.water.push([]);
          tile.water.at(-1)!.push(ring);
        }
      }
      else if (name === "BldA") {
        const code = Number(tag("vt_code"));
        // What has a higher order stands on a bridge.
        if (Number(tag("vt_lvorder") ?? 0) > 0) continue;
        // 311x are open roofs without walls. In the 3D data, those over a pavement are part of the houses.
        if (code > 3103) tile.roofs.push(...shape.filter((ring) => ring.length > 2));
        else for (const ring of shape) if (ring.length > 2) tile.buildings.push({ ring, size: Math.max(0, code - 3101) as 0 | 1 | 2 });
      }
      else if (name === "RailCL") {
        // Only railways at street level: most in the cities run above or below it.
        const open = tag("vt_railstate") === "通常部" && !tag("vt_lvorder") && String(tag("vt_rtcode")).startsWith("JR");
        if (open) for (const points of shape) tile.rails.push({ points, tracks: tag("vt_sngldbl") === "単線" ? 1 : 2 });
        if (tag("vt_railstate") === "地下" && tag("vt_sngldbl") === "駅部分") tile.platforms.push(...shape);
      }
      else {
        // Codes are 27xy: x for road, garden path, footpath or stairs; y for ground, bridge or tunnel.
        const code = Number(tag("vt_code"));
        const [use, state] = [Math.floor(code / 10) % 10, code % 10];
        // Elevated roads are part of the 3D data, so the ground stays clear below. But some bridges begin that high.
        const motorway = Number(tag("vt_motorway")) === 1;
        const high = Number(tag("vt_lvorder") ?? 0) > 0;
        if (state === 4 || (high && (state !== 3 || motorway))) continue;
        const kind = use === 3 && state !== 3 ? "stairs" : use > 0 ? "path" : "road";
        const width = Math.min(60, Math.max(2.4, Number(tag("vt_width") ?? 300) / 100));
        for (const points of shape) if (points.length > 1) tile.roads.push({ points, width, trim: [0, 0], crossing: [false, false], on: [], kind, ...(state === 3 && (motorway ? { kind: "bridge" } : { deck: true, high })) });
      }
    }
  }
  tile.buildings = tile.buildings.filter(({ ring }) => !isKnown(ring[0]));
  for (const { line, ...way } of WAYS) {
    const points = line.map(atStation);
    if (Math.floor(points[0][0]) === tx && Math.floor(points[0][1]) === ty) tile.roads.push({ ...way, points, trim: [0, 0], crossing: [false, false], on: [] });
  }
  tile.roads = chain(keepDecks(tile.roads, watersOf(tile, tx, ty).filter(isDeep).map(({ rings }) => rings), ty));
  if (fitted) {
    const { widths, missing } = await (measured ??= readMeasured());
    const [gone, own] = [missing.gone, missing.own].map((houses) => new Set(houses[`${tx}/${ty}`]));
    tile.buildings = tile.buildings.filter(({ ring }) => !gone.has(spotOf(ring[0], tx, ty)));
    for (const house of tile.buildings) if (own.has(spotOf(house.ring[0], tx, ty))) house.own = true;
    const shores = watersOf(tile, tx, ty).flatMap((water) => (isDrain(water) ? [] : water.shore));
    fit(tile.roads, [...tile.buildings.map(({ ring }) => ring), ...tile.roofs].map((ring) => [ring.at(-1)!, ...ring]), shores, widths[`${tx}/${ty}`] ?? {}, tx, ty);
    for (const one of promenades()) {
      const { width, middle } = one;
      if (one.half) tile.roads = merge(tile.roads, one, one.half);
      else for (const road of tile.roads) if (road.kind === "road" && road.width > 40 && road.points.every((p) => one.beside(p) < 14)) Object.assign(road, { width, middle });
    }
  }
  for (const road of tile.roads) if (road.deck) road.width = knownBridge(...middleOf(road.points))?.width ?? road.width;
  tile.junctions = joinUp(tile.roads).filter(({ arms }) => arms.length > 2);
  // A wide street ends in the middle of the narrow one that it meets.
  for (const { arms } of tile.junctions)
    arms.forEach(({ road, end, angle }, i) => {
      const [left, right] = [arms[(i + 1) % arms.length], arms.at(i - 1)!];
      if (Math.min(left.road.width, right.road.width) > road.width - 0.5) return;
      const turn = (to: number) => (to - angle + 4 * Math.PI) % (2 * Math.PI);
      const [from, to] = [Math.max(turn(left.angle), Math.PI / 2), Math.min(turn(right.angle), 1.5 * Math.PI)];
      if (from < to) (road.past ??= [])[end] = [angle + from, angle + to];
    });
  return tile;
}

/** The area in which the city data has bridges over roads and railways, as west, south, east and north, and what it lacks there all the same. */
const MODELLED = [[139.6871, 35.6165, 139.8528, 35.7283]];
const LACKING = [[139.8005, 35.7, 139.8528, 35.7283]];
/** Longitude and latitude of a spot well within a line. */
export function middleOf(points: Point[]): [lon: number, lat: number] {
  const at = points[Math.floor(points.length / 2)];
  return [lonOf((at[0] + points[0][0]) / 2), latOf((at[1] + points[0][1]) / 2)];
}
const isModelled = (points: Point[]): boolean => {
  const [lon, lat] = middleOf(points);
  const within = ([west, south, east, north]: number[]) => lon > west && lon < east && lat > south && lat < north;
  return MODELLED.some(within) && !LACKING.some(within);
};
/**
 * Those over a river, a moat or a pond are ours, see decks.ts. The others are part of the city data, or lie
 * on the ground like any other road.
 */
function keepDecks(roads: Road[], waters: Point[][][], ty: number): Road[] {
  const metre = 1 / metresPerUnit(ty + 0.5);
  const decks = roads.filter(({ deck }) => deck);
  const wet = ([x, y]: Point) => waters.some((rings) => rings.reduce((odd, ring) => (inside(ring, x, y) ? !odd : odd), false));
  const kept = new Set(decks.filter(({ points }) => Array.from({ length: Math.ceil(lengthOf(points) / metre / 2) }, (_, i) => piece(points, i * 2 * metre, (i * 2 + 1) * metre).at(-1)).some((p) => p && wet(p))));
  // Those that lead up to one belong to it.
  for (const road of [...kept]) for (const next of decks) if ([road.points[0], road.points.at(-1)!].some((p) => [next.points[0], next.points.at(-1)!].some((q) => keyOf(p) === keyOf(q)))) kept.add(next);
  for (const road of decks) {
    if (kept.has(road)) continue;
    road.deck = undefined;
    if (isModelled(road.points)) road.kind = "bridge";
  }
  return roads.filter((road) => road.deck || !road.high);
}

/** A point, counted from the corner of its map tile. */
export const spotOf = ([x, y]: Point, tx: number, ty: number) => `${Math.round((x - tx) * 4096)},${Math.round((y - ty) * 4096)}`;
/** The name of a road in `widths.json`: both of its ends. */
export const nameOf = ({ points }: Road, tx: number, ty: number) => [points[0], points.at(-1)!].map((p) => spotOf(p, tx, ty)).join(" ");
/** What scripts/measure-widths.js found in the 3D data, by map tile. */
interface Measured {
  /** Metres between the houses along some roads. */
  widths: Record<string, Record<string, number>>;
  /** The first corner of each house that only the map has: those to leave out, and those that we build. */
  missing: Record<"gone" | "own", Record<string, string[]>>;
}
let measured: Promise<Measured> | undefined;
async function readMeasured(): Promise<Measured> {
  const [widths, missing] = await Promise.all(
    ["widths", "missing"].map(async (name) => (await ownData(`${name}.json`)).json()),
  );
  return { widths, missing };
}

/** The metres from a spot to the first wall in a direction, up to so many. */
type Free = (at: Point, way: Point, most: number) => number;

/** How many metres are free on each side of a road, beyond so many from its middle. Single spots that have less than the others do not count. */
function freeBeside({ points, width }: Road, start: number, free: Free): [left: number, right: number] {
  const metre = 1 / metresPerUnit(points[0][1]);
  const sides: [number[], number[]] = [[], []];
  for (let i = 1; i < points.length; i++) {
    const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
    const long = hypot(bx - ax, by - ay);
    if (!long) continue;
    const [ux, uy] = [(bx - ax) / long, (by - ay) / long];
    const steps = Math.ceil(long / (5 * metre));
    for (let k = 0; k < steps; k++) {
      const [x, y] = [ax + ((bx - ax) * (k + 0.5)) / steps, ay + ((by - ay) * (k + 0.5)) / steps];
      sides.forEach((list, i) => {
        const way: Point = i ? [uy, -ux] : [-uy, ux];
        list.push(start + free([x + way[0] * start * metre, y + way[1] * start * metre], way, width / 2 + 3 - start));
      });
    }
  }
  return sides.map((list) => list.sort((p, q) => p - q)[Math.floor(list.length * 0.35)] ?? Infinity) as [number, number];
}
/** In whole metres, because the next tile finds its own for the rest of the road. */
const narrowed = (width: number, room: number) => (room < width - 0.6 ? Math.max(2.4, Math.floor(room)) : width);
/** How wide a road can be between the houses on both sides. */
export function roomFor(road: Road, free: Free): number {
  // The roofs of tram stops stand in the middle of some wide roads.
  const [a, b] = freeBeside(road, road.width >= 13 ? road.width * 0.17 : 0, free);
  return narrowed(road.width, Math.max(2 * Math.min(a, b), a + b - 1.5));
}
/** How wide it can be beside the water, with a railing in between. */
const dryFor = (road: Road, free: Free): number => narrowed(road.width, 2 * (Math.min(...freeBeside(road, 0, free)) - 0.4));

/**
 * Makes roads fit between the walls of houses and the shores, where the map has them wider than that. Otherwise
 * the houses would stand on the pavement, and people would walk on the water.
 */
function fit(roads: Road[], houses: Point[][], shores: Point[][], known: Record<string, number>, tx: number, ty: number): void {
  const [house, water] = [houses, shores].map((walls) => freeFrom(walls, tx, ty));
  for (const road of roads) if (road.kind === "road") road.width = Math.min(known[nameOf(road, tx, ty)] ?? roomFor(road, house), dryFor(road, water));
}
function freeFrom(walls: Point[][], tx: number, ty: number): Free {
  const metre = 1 / metresPerUnit(ty + 0.5);
  const size = 16 * metre;
  /** Both ends of all walls, by squares of sixteen metres. */
  const cells = new Map<number, number[]>();
  const cell = (x: number, y: number) => Math.floor((x - tx) / size) * 65_536 + Math.floor((y - ty) / size);
  for (const wall of walls)
    wall.forEach(([bx, by], i) => {
      if (!i) return;
      const [ax, ay] = wall[i - 1];
      for (let x = Math.min(ax, bx); x < Math.max(ax, bx) + size; x += size)
        for (let y = Math.min(ay, by); y < Math.max(ay, by) + size; y += size) {
          const key = cell(x, y);
          const list = cells.get(key);
          if (list) list.push(ax, ay, bx, by);
          else cells.set(key, [ax, ay, bx, by]);
        }
    });
  return ([x, y], [ux, uy], most) => {
    let best = most * metre;
    let last = NaN;
    // This is asked many thousand times, and lists of two or four numbers would take most of the time.
    for (let s = 0; s < most * metre + size / 2; s += size / 2) {
      const key = cell(x + ux * Math.min(s, most * metre), y + uy * Math.min(s, most * metre));
      const list = key === last ? undefined : cells.get(key);
      last = key;
      if (!list) continue;
      for (let i = 0; i < list.length; i += 4) {
        const dx = list[i + 2] - list[i];
        const dy = list[i + 3] - list[i + 1];
        const across = ux * dy - uy * dx;
        if (!across) continue;
        const ax = list[i] - x;
        const ay = list[i + 1] - y;
        const far = (ax * dy - ay * dx) / across;
        const t = (ax * uy - ay * ux) / across;
        if (far > 0 && far < best && t >= 0 && t <= 1) best = far;
      }
    }
    return best / metre;
  };
}

/**
 * Makes one road of the two that the map has for both directions of an avenue. So they know of each other,
 * and of the walk in between. Side streets then lead up to the middle.
 */
function merge(roads: Road[], { width, middle, from = 0, raised, long, on, beside, at }: Avenue, half: number): Road[] {
  const own = new Set(roads.filter(({ kind, points }) => kind === "road" && points.every((p) => beside(p) < 12 && on(p) > -1 && on(p) < long + 1)));
  if (!own.size) return roads;
  const points = [...own].flatMap((road) => road.points);
  const joints = new Set(points.map(keyOf));
  // Tiles reach a little beyond their edges, and the pavements further than the middle.
  const stops = [Math.max(0, Math.min(...points.map(on)) - 8), Math.min(long, Math.max(...points.map(on)) + 8)];
  const rest = roads.filter((road) => !own.has(road));
  for (const road of rest)
    for (const end of [0, 1]) {
      const last = road.points.at(-end)!;
      if (!joints.has(keyOf(last))) continue;
      // Two of them within a metre are one.
      const s = stops.find((other) => Math.abs(other - on(last)) < 1) ?? on(last);
      if (!stops.includes(s)) stops.push(s);
      const line = end ? road.points : [...road.points].reverse();
      // Paths only have to end there, but cars come out at a right angle.
      const next = [...(road.kind === "path" || beside(last) < 1 ? line.slice(0, -1) : line), at(s)];
      road.points = end ? next : next.reverse();
    }
  const marks = stops.sort((a, b) => a - b);
  return [...rest, ...marks.slice(1).map((s, i): Road => ({ points: [at(marks[i]), at(s)], width, half, trim: [0, 0], crossing: [false, false], on: [], kind: "road", ...(marks[i] < from ? {} : { middle, raised: !!raised }) }))];
}

/** The same for all ends of roads that lie within a few centimetres of each other. */
export const keyOf = ([x, y]: Point) => `${Math.round(x * 4096)},${Math.round(y * 4096)}`;

/** Joins the pieces of a road that the map cuts although no other road meets it there. */
export function chain(roads: Road[]): Road[] {
  const ends = new Map<string, Road[]>();
  for (const road of roads) if (road.kind === "road" || road.kind === "bridge") for (const p of [road.points[0], road.points.at(-1)!]) ends.set(keyOf(p), [...(ends.get(keyOf(p)) ?? []), road]);
  const gone = new Map<Road, Road>();
  const now = (road: Road): Road => (gone.has(road) ? now(gone.get(road)!) : road);
  for (const [spot, two] of ends) {
    const [a, b] = two.map(now);
    if (two.length !== 2 || a === b || a.kind !== "road" || b.kind !== "road" || a.deck !== b.deck || Math.abs(a.width - b.width) > 0.3 || a.middle !== b.middle || a.half !== b.half) continue;
    const first = keyOf(a.points.at(-1)!) === spot ? a.points : [...a.points].reverse();
    const second = keyOf(b.points[0]) === spot ? b.points : [...b.points].reverse();
    // A sharp corner stays the end of both, so that cars take it slowly.
    const [[px, py], [x, y], [qx, qy]] = [first.at(-2)!, second[0], second[1]];
    if ((x - px) * (qx - x) + (y - py) * (qy - y) < 0.88 * hypot(x - px, y - py) * hypot(qx - x, qy - y)) continue;
    a.points = [...first.slice(0, -1), ...second];
    gone.set(b, a);
  }
  return roads.filter((road) => !gone.has(road));
}

/**
 * Finds where roads meet. Where three or more do, markings stop and wide roads get a crossing, which
 * this writes down for each road. Gives all ends of roads, also those where nothing goes on.
 */
export function joinUp(roads: Road[]): Junction[] {
  const nodes = new Map<string, Junction>();
  for (const road of roads) {
    if (road.kind !== "road" && road.kind !== "bridge") continue;
    for (const end of [0, 1] as const) {
      const points = end ? [...road.points].reverse() : road.points;
      // Some start with a tiny piece that points anywhere.
      const [[x, y]] = points;
      const metre = 1 / metresPerUnit(y);
      const [u, v] = piece(points, 0, 9 * metre).at(-1) ?? points[1];
      const node = nodes.get(keyOf(points[0])) ?? { at: points[0], arms: [] };
      node.arms.push({ road, end, angle: Math.atan2(y - v, u - x) });
      nodes.set(keyOf(points[0]), node);
    }
  }
  /** Metres that each road should keep free at a junction, and how wide the widest one across it is. */
  const needs = new Map<Arm, { free: number; widest: number; walked: boolean }>();
  for (const { at, arms } of nodes.values()) {
    if (arms.length === 2)
      arms.forEach(({ road, end }, i) => {
        const next = arms[1 - i];
        const line = next.end ? [...next.road.points].reverse() : next.road.points;
        const metre = 1 / metresPerUnit(line[0][1]);
        const [u, v] = line.find(([a, b]) => hypot(a - line[0][0], b - line[0][1]) > 0.3 * metre) ?? line[1];
        road.on[end] = Math.atan2(line[0][1] - v, u - line[0][0]);
      });
    arms.sort((a, b) => a.angle - b.angle);
    if (arms.length < 3) continue;
    arms.forEach((arm, i) => {
      const { road, end, angle } = arm;
      const free = Math.max(cornerOf(road, arms[(i + 1) % arms.length], angle, 1), cornerOf(road, arms.at(i - 1)!, angle, -1));
      // Roads that go straight on are no reason to stop.
      const across = arms.filter((other) => other !== arm && Math.cos(other.angle - angle) > -0.87).map((other) => other.road.width);
      const widest = Math.max(0, ...across);
      road.trim[end] = Math.min(free, Math.max(26, widest * 0.85));
      // People also cross where a walk in the middle of an avenue ends.
      const walked = !!road.middle && (!arms.some((other) => other !== arm && other.road.middle) || crossedAt(at, angle));
      needs.set(arm, { free: road.trim[end], widest, walked });
    });
  }
  const metres = (road: Road) => lengthOf(road.points) * metresPerUnit(road.points[0][1]);
  for (const road of roads) {
    // Between two junctions close to each other, both get a part of what there is.
    const [both, most] = [road.trim[0] + road.trim[1], metres(road) * 0.92];
    if (both > most) road.trim = [(road.trim[0] * most) / both, (road.trim[1] * most) / both];
  }
  for (const [{ road, end }, { free, widest, walked }] of needs)
    road.crossing[end] = free - road.trim[end] < 1 && metres(road) > road.trim[0] + road.trim[1] + 8 && (walked || (road.width >= 9 && widest >= 7.5) || (road.width >= 4.5 && widest >= 13));
  return [...nodes.values()];
}

/** The parts of a line inside one map tile. The tiles reach a little beyond their edges. */
export function cut(points: Point[], tx: number, ty: number): Point[][] {
  const parts: Point[][] = [];
  let open = false;
  for (let i = 1; i < points.length; i++) {
    const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
    const [dx, dy] = [bx - ax, by - ay];
    let [from, to] = [0, 1];
    for (const [d, low, high] of [[dx, tx - ax, tx + 1 - ax], [dy, ty - ay, ty + 1 - ay]]) {
      if (Math.abs(d) < 1e-12) {
        if (low > 0 || high < 0) to = -1;
      } else {
        from = Math.max(from, Math.min(low / d, high / d));
        to = Math.min(to, Math.max(low / d, high / d));
      }
    }
    if (from >= to) {
      open = false;
      continue;
    }
    if (!open || from > 0) parts.push([[ax + dx * from, ay + dy * from]]);
    parts.at(-1)!.push([ax + dx * to, ay + dy * to]);
    open = to === 1;
  }
  return parts;
}

/** Joins the parts of roads that were cut at the edge of a tile. */
export function sew(roads: Road[]): Road[] {
  const onEdge = ([x, y]: Point) => Math.min(Math.abs(x - Math.round(x)), Math.abs(y - Math.round(y))) < 1e-4;
  // The edge cuts a line at almost the same spot from both sides.
  const spot = ([x, y]: Point) => `${Math.round(x * 512)},${Math.round(y * 512)}`;
  const ends = new Map<string, Road[]>();
  for (const road of roads) for (const p of [road.points[0], road.points.at(-1)!]) if (onEdge(p)) ends.set(spot(p), [...(ends.get(spot(p)) ?? []), road]);
  const gone = new Map<Road, Road>();
  const now = (road: Road): Road => (gone.has(road) ? now(gone.get(road)!) : road);
  for (const [key, two] of ends) {
    const [a, b] = two.map(now);
    if (two.length !== 2 || a === b || Math.abs(a.width - b.width) > 0.3) continue;
    const first = spot(a.points.at(-1)!) === key ? a.points : [...a.points].reverse();
    const second = spot(b.points[0]) === key ? b.points : [...b.points].reverse();
    a.points = [...first.slice(0, -1), ...second];
    gone.set(b, a);
  }
  return roads.filter((road) => !gone.has(road) && road.points.length > 1);
}

/** Keeps what was fetched last, because neighbouring tiles share it. */
export function remember<T>(limit: number, make: (z: number, x: number, y: number) => Promise<T>) {
  const kept = new Map<string, Promise<T>>();
  return (z: number, x: number, y: number): Promise<T> => {
    const key = `${z}/${x}/${y}`;
    let value = kept.get(key);
    if (value) kept.delete(key);
    else {
      value = make(z, x, y);
      value.catch(() => kept.delete(key));
    }
    kept.set(key, value);
    if (kept.size > limit) kept.delete(kept.keys().next().value!);
    return value;
  };
}
export const mapTile = remember(60, (_, x, y) => readMap(x, y));

/**
 * Where people walk on stone, but the map has roads for cars: Senso-ji and the street
 * of shops in front of it. Corners are metres to the right of its axis and along it,
 * from the point the axis is measured from. See sensoji.ts.
 */
const PAVED = {
  lon: 139.796398,
  lat: 35.711374,
  turn: 4.68,
  areas: [
    { material: "plaza", corners: [[-38, 262], [44, 262], [44, 428], [-38, 428]] },
    { material: "plaza", corners: [[-9, -38], [9, -38], [9, 262], [-9, 262]] },
    { material: "slabs", corners: [[-4.4, -38], [4.4, -38], [4.4, 348], [-4.4, 348]] },
  ] as { material: "plaza" | "slabs"; corners: Point[] }[],
};
/** The grounds of Senso-ji: the middle, and areas around it as metres to the west, south, east and north, turned like `PAVED`. */
export const TEMPLE = {
  lon: 139.7964874,
  lat: 35.7143915,
  turn: PAVED.turn,
  areas: [[-70, -145, 15, -70], [-85, -70, 104, 55], [-85, 55, 119, 107]] as [west: number, south: number, east: number, north: number][],
};
/** Whether that is on the grounds of the temple. */
export function inTemple(lon: number, lat: number): boolean {
  if (Math.abs(lat - TEMPLE.lat) > 0.01) return false;
  const [perLon, perLat] = metresPerDegree(TEMPLE.lat);
  const [x, y] = [(lon - TEMPLE.lon) * perLon, (lat - TEMPLE.lat) * perLat];
  const [cos, sin] = [Math.cos((TEMPLE.turn * Math.PI) / 180), Math.sin((TEMPLE.turn * Math.PI) / 180)];
  const [a, b] = [x * cos - y * sin, x * sin + y * cos];
  return TEMPLE.areas.some(([west, south, east, north]) => a > west && a < east && b > south && b < north);
}
/** The castle to whose grounds a spot belongs, or that is at most so many metres further away. */
export function castleAt(lon: number, lat: number, more = 0): Place["castle"] {
  for (const { castle } of PLACES) {
    if (!castle || Math.abs(lat - castle.lat) > 0.01) continue;
    const [perLon, perLat] = metresPerDegree(castle.lat);
    if (hypot((lon - castle.lon) * perLon, (lat - castle.lat) * perLat) < castle.reach + more) return castle;
  }
}
/** An avenue with a walk under trees between both directions. */
interface Promenade {
  /** Longitude and latitude. */
  ends: [Point, Point];
  /** Metres between the houses, and half of the width of the walk. */
  width: number;
  middle: number;
  /** Metres from the middle to the outer kerbs, where the map has a road for each direction. */
  half?: number;
  /** Metres from the first end to where the walk begins. */
  from?: number;
  /** Between which distances from the first end it lies higher than the road. */
  raised?: [from: number, to: number][];
  /** Where people cross in between. */
  crossed?: number;
}
const PROMENADES: Promenade[] = [
  { ends: [[140.86346, 38.26466], [140.87152, 38.26617]], width: 49, middle: 6 }, // Jozenji Avenue
  // Wakamiya Avenue in Kamakura. Its walk, the Dankazura, lies on a wall of stone.
  { ends: [[139.552339, 35.3194641], [139.554979, 35.3237031]], width: 28.4, half: 11.2, middle: 4.4, from: 20, raised: [[60, 271.5], [287, 513]], crossed: 281 },
];
/** The same with metres along it and beside it for spots on the map. */
interface Avenue extends Promenade {
  long: number;
  on(p: Point): number;
  beside(p: Point): number;
  at(s: number): Point;
}
let measuredOnes: Avenue[] | undefined;
const promenades = (): Avenue[] =>
  (measuredOnes ??= PROMENADES.map((one) => {
    const [[ax, ay], [bx, by]] = one.ends.map(([lon, lat]): Point => [xOf(lon), yOf(lat)]);
    const metre = 1 / metresPerUnit((ay + by) / 2);
    const long = hypot(bx - ax, by - ay) / metre;
    const [ux, uy] = [(bx - ax) / long / metre, (by - ay) / long / metre];
    return {
      ...one,
      long,
      on: ([x, y]) => ((x - ax) * ux + (y - ay) * uy) / metre,
      beside: ([x, y]) => {
        const s = Math.min(long, Math.max(0, ((x - ax) * ux + (y - ay) * uy) / metre)) * metre;
        return hypot(x - ax - ux * s, y - ay - uy * s) / metre;
      },
      at: (s) => [ax + ux * s * metre, ay + uy * s * metre],
    };
  }));
/** Whether people cross an avenue here, on the arm of a junction that leads back to its first end. */
const crossedAt = (at: Point, angle: number): boolean =>
  promenades().some(({ crossed, on, beside, at: spot }) => {
    if (!crossed || beside(at) > 3 || Math.abs(on(at) - crossed) > 6) return false;
    const [[ax, ay], [bx, by]] = [spot(0), spot(1)];
    return Math.cos(angle - Math.atan2(by - ay, ax - bx)) > 0.7;
  });
/** Metres that a raised walk lies above the road, and over which it climbs at its ends. */
export const RAISED = 0.55;
const CLIMB = 4.5;
/** How far above the road a spot on a raised walk is, in metres. */
export function raisedAt(p: Point): number {
  for (const { raised, middle, on, beside } of promenades()) {
    if (!raised || beside(p) > middle - 0.3) continue;
    const s = on(p);
    return RAISED * Math.max(0, ...raised.map(([from, to]) => Math.min(1, (s - from) / CLIMB, (to - s) / CLIMB)));
  }
  return 0;
}
/** Metres from the first end of the avenue that a spot is on. */
export const onAvenue = (p: Point): number => promenades().find(({ beside }) => beside(p) < 5)?.on(p) ?? 0;
/** Where such a walk starts or ends to climb, in metres from the start of a line that follows it. */
export function kinksOn(points: Point[]): number[] {
  const [first, last] = [points[0], points.at(-1)!];
  for (const { raised, on, beside } of promenades()) {
    if (!raised || beside(first) > 1 || beside(last) > 1) continue;
    const [a, b] = [on(first), on(last)];
    return raised.flatMap(([from, to]) => [from, from + CLIMB, to - CLIMB, to]).map((s) => (b > a ? s - a : a - s)).filter((s) => s > 0 && s < Math.abs(b - a)).sort((p, q) => p - q);
  }
  return [];
}
/** Paths full of visitors: longitude and latitude of both ends, and how many times as many people walk there as on others. */
const CROWDED: [number, number, number, number, number][] = [
  [139.79634, 35.711, 139.79679, 35.71447, 18], // Nakamise, and on to the main hall of Senso-ji
];
export function crowdOn(points: Point[]): number {
  const middle = points.length / 2;
  const [[ax, ay], [bx, by]] = [points[Math.ceil(middle) - 1], points[Math.floor(middle)]];
  const [x, y] = [(ax + bx) / 2, (ay + by) / 2];
  for (const [west, south, east, north, much] of CROWDED) {
    const [ux, uy, vx, vy] = [xOf(west), yOf(south), xOf(east), yOf(north)];
    const [dx, dy] = [vx - ux, vy - uy];
    const t = Math.min(1, Math.max(0, ((x - ux) * dx + (y - uy) * dy) / (dx * dx + dy * dy)));
    if (hypot(x - ux - dx * t, y - uy - dy * t) * metresPerUnit(y) < 5) return much;
  }
  return 1;
}
/** Things in the middle of a path, which people pass on both sides: longitude, latitude, and metres to the middle of the ways around them. */
export const ROUNDS: [number, number, number][] = [
  [139.796698, 35.714344, 4.6], // The incense burner of Senso-ji
];
/** Quarters whose narrow streets are paved and closed to cars: longitude, latitude, radius in metres, and with what. */
const STONE_STREETS: [number, number, number, "slabs" | "tiles"][] = [
  [135.7815, 34.9962, 420, "slabs"], // Kiyomizu-zaka, Sannen-zaka and Ninen-zaka
  [135.7746, 35.0021, 330, "slabs"], // Gion
  [136.6668, 36.5724, 160, "slabs"], // Higashi Chaya
  [135.5022, 34.6687, 190, "tiles"], // Dotonbori, closed to cars
  [139.7013, 35.6945, 150, "tiles"], // Kabukicho
  [139.6984, 35.6606, 130, "tiles"], // Center-gai in Shibuya
];
/** Places without a lawn, where trees look like one from the air: longitude, latitude and metres around it. */
export const NO_GRASS = [
  [139.7653, 35.6813, 95], // The square in front of Tokyo Station
  [139.7005, 35.6595, 350], // Shibuya
  [139.7014, 35.6945, 350], // Kabukicho
  [139.7712, 35.6995, 400], // Akihabara
  [139.7653, 35.6714, 500], // Ginza
  [135.5018, 34.6687, 350], // Dotonbori
  [139.7966, 35.7125, 200], // Nakamise
];
/** Places whose light stone looks like sand from the air: longitude, latitude and metres around it. */
export const NO_SAND = [
  [139.7632, 35.682, 200], // The avenue from Tokyo Station to the palace
  [135.7834, 34.9953, 75], // The square above Kiyomizu-zaka
];
/** Places where the open ground is earth and gravel instead of stone: longitude, latitude and metres around it. */
const UNPAVED = [
  [135.5262, 34.6865, 620], // Osaka Castle
  [134.6936, 34.839, 520], // Himeji Castle
  [133.0508, 35.4752, 330], // Matsue Castle
  [132.4522, 34.3932, 330], // Peace Memorial Park
  [138.7274, 35.3606, 9000], // Mount Fuji
];
export const isUnpaved = (lon: number, lat: number) => UNPAVED.some(([a, b, metres]) => hypot((lon - a) * 111_320 * Math.cos((lat * Math.PI) / 180), (lat - b) * 110_950) < metres);
/** Whether a spot is on the open slopes of Mount Fuji. */
export const isWild = (lon: number, lat: number) => hypot((lon - 138.7274) * 90_700, (lat - 35.3606) * 110_950) < 9000;
/** Metres in one degree to the east and to the north, on the real shape of the Earth. */
export function metresPerDegree(lat: number): [east: number, north: number] {
  const [angle, flat, whole] = [(lat * Math.PI) / 180, 0.00669438, (6_378_137 * Math.PI) / 180];
  const w = 1 - flat * Math.sin(angle) ** 2;
  return [(whole * Math.cos(angle)) / Math.sqrt(w), (whole * (1 - flat)) / w ** 1.5];
}
export const lonOf = (x: number) => (x / 2 ** MAP) * 360 - 180;
export const latOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** MAP))) * 180) / Math.PI;
export const xOf = (lon: number) => ((lon + 180) / 360) * 2 ** MAP;
export const yOf = (lat: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** MAP;
/** What the narrow streets around a point are paved with, if not with tar. */
export function stoneStreets([x, y]: Point): "slabs" | "tiles" | undefined {
  const [lon, lat] = [lonOf(x), latOf(y)];
  return STONE_STREETS.find(([a, b, radius]) => hypot((lon - a) * 111_320 * Math.cos((lat * Math.PI) / 180), (lat - b) * 110_950) < radius)?.[3];
}

/** Streets that are closed to cars: stone lanes of old quarters, and the grounds of the temple. */
export function isStone(road: Road): boolean {
  if (road.width < 9 && stoneStreets(road.points[0])) return true;
  const [x, y] = road.points[Math.floor(road.points.length / 2)];
  return stones.some(({ corners }) =>
    corners.reduce((odd, [ax, ay], i) => {
      const [bx, by] = corners[(i + 1) % corners.length];
      return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd;
    }, false),
  );
}

/** Stripes across the middle of a junction, in metres east and north of a point in it. */
interface Band {
  from: Point;
  to: Point;
  /** How long the stripes are, and which way they run, in degrees to the left of east. */
  long: number;
  turn: number;
  /** Where two of them cross, there is nothing between these distances from the start. */
  free?: [number, number];
}
/** Junctions where people cross in all directions at once. The stripes are measured on the aerial photos of GSI. */
const SCRAMBLES: { name: string; lon: number; lat: number; bands: Band[] }[] = [
  { name: "Shibuya", lon: 139.70055, lat: 35.65952, bands: [{ from: [-7.9, 9.4], to: [9.7, -14.8], long: 9.5, turn: 18.5 }] },
  {
    name: "Sukiyabashi",
    lon: 139.76331,
    lat: 35.67253,
    bands: [
      { from: [-5.3, 19.2], to: [-4.3, -16], long: 6, turn: 1.6, free: [16.1, 22.2] },
      { from: [-22.4, -2.2], to: [14.1, 2.2], long: 6, turn: 96.9, free: [14.6, 20.5] },
    ],
  },
];
/** Metres from a spot in degrees to the middle of a scramble. */
const toScramble = (lon: number, lat: number, to: { lon: number; lat: number }) => {
  const [perLon, perLat] = metresPerDegree(lat);
  return hypot((lon - to.lon) * perLon, (lat - to.lat) * perLat);
};
/** The stripes across junctions within so many metres, each as its four corners in longitude and latitude. */
export function stripesNear(lon: number, lat: number, metres: number): Point[][] {
  return SCRAMBLES.filter((one) => toScramble(lon, lat, one) < metres + 40).flatMap((one) => {
    const [perLon, perLat] = metresPerDegree(one.lat);
    return one.bands.flatMap(({ from, to, long, turn, free = [0, 0] }) => {
      const length = hypot(to[0] - from[0], to[1] - from[1]);
      const way: Point = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
      const across: Point = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
      // The stripes are 45 cm wide, and so are the gaps between them.
      const wide = 0.45 / Math.abs(way[0] * across[1] - way[1] * across[0]);
      const out: Point[][] = [];
      for (let s = 0.2; s + wide < length; s += 2 * wide) {
        if (s + wide > free[0] && s < free[1]) continue;
        const corner = (along: number, side: number): Point => [one.lon + (from[0] + way[0] * along + across[0] * side) / perLon, one.lat + (from[1] + way[1] * along + across[1] * side) / perLat];
        out.push([corner(s, -long / 2), corner(s, long / 2), corner(s + wide, long / 2), corner(s + wide, -long / 2)]);
      }
      return out;
    });
  });
}
/**
 * The light for one road at a junction. Roads that go on in the same direction share theirs, and
 * along a street the lights change one after the other, as fast as cars drive.
 */
export function signalOf({ at: [x, y], arms }: Junction, arm: Arm): Signal {
  const rank = ({ road, angle }: Arm) => road.width + 0.1 * Math.abs(Math.sin(angle + 0.5));
  const { angle } = arms.reduce((a, b) => (rank(b) > rank(a) ? b : a));
  const group = Math.abs(Math.cos(arm.angle - angle)) > 0.72 ? 0 : 1;
  if (SCRAMBLES.some((one) => toScramble(lonOf(x), latOf(y), one) < 26)) return { group, offset: 0.4, scramble: true };
  const way = Math.cos(angle) + 0.2 * Math.sin(angle) > 0 ? 1 : -1;
  const along = ((x % 1) * Math.cos(angle) - (y % 1) * Math.sin(angle)) * way * metresPerUnit(y);
  return { group, offset: (((along / 11 / CYCLE) % 1) + 1) % 1 };
}

// ---- What the map does not have ------------------------------------------

/** The square at the end of the road up Mount Fuji, its 5th station. Around it, places are metres to the east and north. */
export const STATION = { lon: 138.73305, lat: 35.39434 };
const [STATION_EAST, STATION_NORTH] = metresPerDegree(STATION.lat);
const atStation = ([east, north]: Point): Point => [xOf(STATION.lon + east / STATION_EAST), yOf(STATION.lat + north / STATION_NORTH)];

/** Metres from there. */
export const fromStation = (lon: number, lat: number) => hypot((lon - STATION.lon) * STATION_EAST, (lat - STATION.lat) * STATION_NORTH);

/** A square or a car park, with the houses beside it. Each lies on a level of its own. */
export interface Lot {
  ring: Point[];
  /** Lawns in the middle of it. */
  islands: Point[][];
  level(lon: number, lat: number): number;
}
/** `level` is the height in the middle, and how much that grows with every metre to the east and to the north. */
const TERRACES: { level: [number, number, number]; ring: Point[]; islands?: Point[][] }[] = [
  {
    level: [2346.52, 0.0101, -0.04],
    ring: [[-80, -8], [-66, 8], [-58, 20], [-48, 28], [-36, 27], [-24, 22], [-12, 13], [-10, 11], [0, 46], [36, 37], [41, 11], [34, -13], [46, -18], [73, -50], [60, -57], [62, -74], [53, -76], [42, -58], [33, -46], [22, -44], [5, -36], [-18, -32], [-25, -31], [-26, -52], [-72, -52], [-72, -26], [-82, -25]],
    islands: [[[-64, -2], [-53, 13.4], [-42, 18], [-29.5, 13.5], [-24.5, 7.7], [-27, -0.8], [-35.5, -8.7], [-45, -11.5], [-58, -8]]],
  },
  { level: [2341.07, 0.0014, -0.0025], ring: [[-52, 68], [-48, 42], [-30, 38], [-14, 40], [-4, 46], [1, 64], [-2, 70], [-30, 73]] },
  { level: [2338.34, 0.0275, -0.0208], ring: [[-134, 50], [-118, 52], [-104, 42], [-90, 30], [-82, 22], [-84, 12], [-98, 6], [-114, 3], [-130, 6], [-136, 20]] },
  { level: [2334.06, 0.0273, -0.0155], ring: [[-118, 88], [-108, 102], [-70, 112], [-45, 122], [-16, 124], [-9, 108], [-8, 84], [-32, 78], [-50, 71], [-58, 58], [-66, 54], [-74, 58], [-90, 64], [-112, 74], [-119, 80]] },
];
export const lots = TERRACES.map(({ level: [middle, east, north], ring, islands = [] }): Lot => ({
  ring: ring.map(atStation),
  islands: islands.map((island) => island.map(atStation)),
  level: (lon, lat) => middle + (lon - STATION.lon) * STATION_EAST * east + (lat - STATION.lat) * STATION_NORTH * north,
}));
/** Whether a spot is on the tar of one of them. */
export const onLot = (x: number, y: number) => lots.some(({ ring, islands }) => inside(ring, x, y) && !islands.some((island) => inside(island, x, y)));

/** Roads up there, and ways across the square that only people know. The first road goes on from the one on the map. */
const WAYS: { kind: "road" | "path"; width: number; unseen?: boolean; line: Point[] }[] = [
  { kind: "road", width: 7, line: [[-70.89, -19.97], [-56, -20], [-42, -18.5], [-30, -14.5], [-20, -7.5], [-16, 0], [-17.5, 8], [-24, 15.5], [-34, 20.8], [-46, 22]] },
  { kind: "road", width: 7, line: [[-46, 22], [-56, 16], [-64, 7], [-71, -3], [-73, -11], [-70.89, -19.97]] },
  { kind: "road", width: 7, line: [[-46, 22], [-56, 31], [-68, 38], [-82, 44.5], [-98, 51], [-110, 60], [-114, 70], [-108, 82], [-92, 88]] },
  { kind: "path", width: 5, line: [[33, -30], [37, -42], [47, -59], [57.65, -75.16]] },
  ...([[[-4, -4], [10, -10]], [[10, -10], [24, -17]], [[24, -17], [33, -30]], [[33, -30], [8, -26]], [[8, -26], [-9, -21]], [[-9, -21], [-4, -4]], [[10, -10], [8, -26]]] as Point[][]).map((line) => ({ kind: "path" as const, width: 6, unseen: true, line })),
];
/** Whether a house on the map is one of those up Mount Fuji, which station.ts has. */
const isKnown = ([x, y]: Point) => fromStation(lonOf(x), latOf(y)) < 260;

/** The areas of `PAVED` in map units. */
export const stones = (() => {
  const x = xOf(PAVED.lon);
  const y = yOf(PAVED.lat);
  const metre = 1 / metresPerUnit(y);
  const [cos, sin] = [Math.cos((PAVED.turn * Math.PI) / 180), Math.sin((PAVED.turn * Math.PI) / 180)];
  return PAVED.areas.map(({ material, corners }) => ({
    material,
    corners: corners.map(([a, b]): Point => [x + (a * cos + b * sin) * metre, y - (b * cos - a * sin) * metre]),
  }));
})();
/** The part of a line between two distances from its start, `shift` to its right. */
export function piece(points: Point[], from: number, to: number, shift = 0): Point[] {
  const out: Point[] = [];
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const length = hypot(bx - ax, by - ay);
    if (length === 0) continue;
    const a = Math.max(0, (from - walked) / length);
    const b = Math.min(1, (to - walked) / length);
    if (a < b) {
      const sx = (-(by - ay) / length) * shift;
      const sy = ((bx - ax) / length) * shift;
      out.push([ax + (bx - ax) * a + sx, ay + (by - ay) * a + sy], [ax + (bx - ax) * b + sx, ay + (by - ay) * b + sy]);
    }
    walked += length;
  }
  return out;
}
export const lengthOf = (points: Point[]) => points.reduce((sum, [x, y], i) => (i ? sum + hypot(x - points[i - 1][0], y - points[i - 1][1]) : 0), 0);

/** Metres of pavement on each side of a road. Wide ones leave as much for cars as the lines need that are really painted in Ginza, Akihabara, Shinjuku and Shibuya. */
export const pavementOf = ({ width, half }: Pick<Road, "width" | "half">) => (half ? width / 2 - half : width >= 13 ? 3 + Math.max(0, width - 19) * 0.2 : width >= 9 ? 2 : width >= 7.5 ? 1.5 : 0);

/** Whether cars stop at the start and at the end of a road: at crossings, and where a small street meets a larger one. */
export function stopsOf(road: Road, junctions: Junction[]): [boolean, boolean] {
  const drive = halfOf(road) * 2;
  const widest = (end: 0 | 1): number => {
    for (const { arms } of junctions) if (arms.some((a) => a.road === road && a.end === end)) return Math.max(...arms.filter((a) => a.road !== road).map((a) => a.road.width));
    return 0;
  };
  const stops = (end: 0 | 1) => road.crossing[end] || (road.trim[end] > 0 && drive < 9 && drive >= 3.4 && widest(end) > road.width + 1.5);
  return [stops(0), stops(1)];
}

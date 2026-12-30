/**
 * Roads, water, railways and building outlines from the official vector map of Japan.
 * Used by the workers that paint the ground, level the roads and furnish the streets.
 */
/** Level of the vector map tiles, and the unit for all coordinates in here. */
export const MAP = 16;
export const GSI = "https://cyberjapandata.gsi.go.jp/xyz";

export type Point = [number, number];
export interface Road {
  points: Point[];
  /** Metres, pavements included. */
  width: number;
  /** Length in metres to keep free of markings at the start and the end. */
  trim: [number, number];
  crossing: [boolean, boolean];
  /** Bridges hang over the ground, paths and stairs are not for cars. */
  kind: "road" | "bridge" | "path" | "stairs";
}
export interface Outline {
  ring: Point[];
  /** 0 for houses, 1 for solid buildings of three floors or more, 2 for towers. */
  size: 0 | 1 | 2;
}
export interface MapTile {
  roads: Road[];
  water: Point[][][];
  rails: { points: Point[]; tracks: number }[];
  buildings: Outline[];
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

async function readMap(tx: number, ty: number): Promise<MapTile> {
  const tile: MapTile = { roads: [], water: [], rails: [], buildings: [] };
  const res = await fetch(`${GSI}/optimal_bvmap-v1/${MAP}/${tx}/${ty}.pbf`);
  if (!res.ok) return tile; // Open sea and mountains have none.
  for (const layer of all(fields(new Uint8Array(await res.arrayBuffer())), 3) as Uint8Array[]) {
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
      if (name === "WA") tile.water.push(shape);
      else if (name === "BldA") {
        const code = Number(tag("vt_code"));
        // 311x are open roofs without walls, and what has a higher order stands on a bridge.
        if (code > 3103 || Number(tag("vt_lvorder") ?? 0) > 0) continue;
        for (const ring of shape) if (ring.length > 2) tile.buildings.push({ ring, size: Math.max(0, code - 3101) as 0 | 1 | 2 });
      }
      else if (name === "RailCL") {
        // Only railways at street level: most in the cities run above or below it.
        const open = tag("vt_railstate") === "通常部" && !tag("vt_lvorder") && String(tag("vt_rtcode")).startsWith("JR");
        if (open) for (const points of shape) tile.rails.push({ points, tracks: tag("vt_sngldbl") === "単線" ? 1 : 2 });
      }
      else {
        // Elevated roads are part of the 3D data, so the ground stays clear below.
        if (Number(tag("vt_lvorder") ?? 0) > 0) continue;
        // Codes are 27xy: x for road, garden path, footpath or stairs; y for ground, bridge or tunnel.
        const code = Number(tag("vt_code"));
        const [use, state] = [Math.floor(code / 10) % 10, code % 10];
        if (state === 4) continue;
        const kind = state === 3 ? "bridge" : use === 3 ? "stairs" : use > 0 ? "path" : "road";
        const width = Math.min(60, Math.max(2.4, Number(tag("vt_width") ?? 300) / 100));
        for (const points of shape) if (points.length > 1) tile.roads.push({ points, width, trim: [0, 0], crossing: [false, false], kind });
      }
    }
  }
  // Where three or more roads meet, markings stop and wide roads get a crossing.
  const at = ([x, y]: Point) => `${Math.round(x * 4096)},${Math.round(y * 4096)}`;
  const nodes = new Map<string, Road[]>();
  for (const road of tile.roads)
    for (const end of [road.points[0], road.points[road.points.length - 1]]) nodes.set(at(end), [...(nodes.get(at(end)) ?? []), road]);
  for (const road of tile.roads)
    for (const i of [0, 1] as const) {
      const meeting = nodes.get(at(i ? road.points[road.points.length - 1] : road.points[0]))!;
      if (meeting.length < 3) continue;
      const widest = Math.max(...meeting.filter((r) => r !== road).map((r) => r.width));
      road.trim[i] = widest / 2 + 0.5;
      road.crossing[i] = road.width >= 9 && widest >= 5 && road.kind !== "path";
    }
  return tile;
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
/** Quarters whose narrow streets are paved with stone and closed to cars: longitude, latitude and radius in metres. */
const STONE_STREETS = [
  [135.7815, 34.9962, 420], // Kiyomizu-zaka, Sannen-zaka and Ninen-zaka
  [135.7746, 35.0021, 330], // Gion
  [136.6668, 36.5724, 160], // Higashi Chaya
  [135.5022, 34.6687, 190], // Dotonbori, closed to cars
  [139.7013, 35.6945, 150], // Kabukicho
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
export const lonOf = (x: number) => (x / 2 ** MAP) * 360 - 180;
export const latOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** MAP))) * 180) / Math.PI;
export const xOf = (lon: number) => ((lon + 180) / 360) * 2 ** MAP;
export const yOf = (lat: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** MAP;
export function stoneStreets([x, y]: Point): boolean {
  const [lon, lat] = [lonOf(x), latOf(y)];
  return STONE_STREETS.some(([a, b, radius]) => Math.hypot((lon - a) * 111_320 * Math.cos((lat * Math.PI) / 180), (lat - b) * 110_950) < radius);
}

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
    const length = Math.hypot(bx - ax, by - ay);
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
export const lengthOf = (points: Point[]) => points.reduce((sum, [x, y], i) => (i ? sum + Math.hypot(x - points[i - 1][0], y - points[i - 1][1]) : 0), 0);

export const pavementOf = (width: number) => (width >= 13 ? 3 : width >= 9 ? 2 : width >= 7.5 ? 1.5 : 0);

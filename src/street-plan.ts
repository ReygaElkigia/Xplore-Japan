import { latOf, lengthOf, lonOf, MAP, mapTile, pavementOf, type Point, type Road, stoneStreets } from "./map-data";
import { Mesh, type P2 } from "./mesh";
import { groundAt } from "./relief";
import * as things from "./street-things";

/** Streets are furnished in squares, `PARTS` along each side of a map tile: about 125 metres each. */
export const PARTS = 4;

export interface StreetStyle {
  /** An old quarter: tiled eaves, lanterns and wooden signs. */
  old: boolean;
  /** How many shops and signs there are: 0 for none, 1 as usual. */
  shops: number;
  /** The city data has no lamps or trees of its own here. */
  lamps: boolean;
  trees: boolean;
}
export interface Furnished {
  file: Blob;
  lon: number;
  lat: number;
  /** Height of the ground in the middle, which all heights in the model count from. */
  height: number;
}

interface Thing {
  /** Where the ground is measured: metres from the middle of the square. */
  at: P2;
  draw(ground: number): void;
}

/** Repeatable random numbers for a spot, so that a street looks the same on every visit. */
function randomAt(x: number, y: number): () => number {
  let seed = (Math.round(x * 2 ** 14) * 73_856_093) ^ (Math.round(y * 2 ** 14) * 19_349_663);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Everything along the streets of one square as a single model, or null when there is nothing. */
export async function furnish(px: number, py: number, style: StreetStyle): Promise<Furnished | null> {
  const [tx, ty] = [Math.floor(px / PARTS), Math.floor(py / PARTS)];
  const { roads, buildings } = await mapTile(MAP, tx, ty);
  const [west, north, size] = [px / PARTS, py / PARTS, 1 / PARTS];
  const [lon, lat] = [lonOf(west + size / 2), latOf(north + size / 2)];
  const [perLon, perLat] = [111_320 * Math.cos((lat * Math.PI) / 180), 110_950];
  const local = ([x, y]: Point): P2 => [(lonOf(x) - lon) * perLon, (latOf(y) - lat) * perLat];
  const half = local([west + size, north + size / 2])[0];
  const inside = ([x, y]: P2) => x >= -half && x < half && y >= -half && y < half;

  const m = new Mesh();
  const list: Thing[] = [];
  const put = (at: P2, turn: number, draw: () => void, own = true) => {
    if (own && inside(at)) list.push({ at, draw: (z) => m.at(at[0], at[1], z, turn, draw) });
  };

  const streets = roads.filter((r) => r.kind === "road").map((road) => ({ road, line: road.points.map(local) }));
  const near = streets.filter(({ line }) => line.some(([x, y]) => Math.abs(x) < half + 120 && Math.abs(y) < half + 120));
  /** Metres from a point to the edge of the nearest road, and how wide that road is. */
  const nearest = ([x, y]: P2) => {
    let best = { away: Infinity, width: 0 };
    for (const { road, line } of near)
      for (let i = 1; i < line.length; i++) {
        const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
        const [dx, dy] = [bx - ax, by - ay];
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        const away = Math.hypot(x - ax - dx * t, y - ay - dy * t) - road.width / 2;
        if (away < best.away) best = { away, width: road.width };
      }
    return best;
  };

  // ---- Along the buildings
  const shapes = buildings.map((b) => ({ size: b.size, ring: b.ring.map(local) })).filter(({ ring }) => ring.some(([x, y]) => Math.abs(x) < half + 40 && Math.abs(y) < half + 40));
  const large = shapes.filter((s) => s.size > 0).length / Math.max(1, shapes.length);
  // Streets with mostly solid buildings are shopping streets, others are quiet.
  const busy = Math.min(1, Math.max(0, (large - 0.25) / 0.4)) * Math.min(1, style.shops);
  for (const { ring, size: floors } of shapes) {
    let area = 0;
    ring.forEach(([x, y], i) => {
      const [u, v] = ring[(i + 1) % ring.length];
      area += x * v - u * y;
    });
    if (Math.abs(area) < 40) continue;
    // Outwards is to the right when the corners run against the clock.
    const corners = area > 0 ? ring : [...ring].reverse();
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 3.2) return;
      const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      const [ox, oy] = [uy, -ux];
      /** A point `s` metres along the wall and `out` metres in front of it. */
      const on = (s: number, out = 0): P2 => [a[0] + ux * s + ox * out, a[1] + uy * s + oy * out];
      if (!inside(on(length / 2))) return;
      const turn = Math.atan2(uy, ux);
      const r = randomAt(a[0] + lon * 1000, a[1] + lat * 1000);
      const street = nearest(on(length / 2, 0.5));
      if (street.away > 4 || street.away < -2.5) {
        // Side walls and backyards.
        if (!style.old && street.away > 1 && r() < 0.35) put(on(length * 0.4, 0.06), turn, () => things.coolingUnit(m), true);
        return;
      }
      const room = street.away;
      if (!style.shops) return;
      if (style.old) {
        if (length > 3.6 && r() < 0.8) put(on(length / 2, 0.02), turn, () => things.eaves(m, length + 0.2, 3.98, 0.95));
        if (r() < 0.5) for (const s of length > 7 ? [1, length - 1] : [1]) put(on(s), turn, () => things.redLantern(m, 2.35, r() < 0.5));
        if (r() < 0.25) put(on(length * 0.3), turn, () => things.hangingSign(m, 4.4, 0.6, 1.9, 24 + Math.floor(r() * 8)));
        if (r() < 0.2 && room > 0.2) put(on(length * 0.7, 0.6), turn, () => things.banner(m, 24 + Math.floor(r() * 8)));
        if (r() < 0.05) put(on(length * 0.6, 0.42), turn, () => things.vendingMachine(m, r));
        return;
      }
      const shops = Math.min(0.97, (0.12 + 0.75 * busy) * style.shops);
      const sign = () => Math.floor(r() * 24);
      if (floors > 0 && r() < shops) {
        const [z, tall] = [4.3 + r() * 0.8, 3 + r() * 1.8];
        const at = r() < 0.5 ? 0.7 : length - 0.7;
        const chosen = sign();
        if (r() < 0.62) put(on(at), turn, () => things.hangingSign(m, z, 0.95 + tall * 0.05, tall, chosen));
        else put(on(at), turn, () => things.signStack(m, z, 3 + Math.floor(r() * 5), chosen));
        if (length > 12 && r() < 0.6) put(on(length / 2), turn, () => things.hangingSign(m, 4.5, 0.9, 3.2, (chosen + 7) % 24));
      } else if (floors === 0 && r() < shops * 0.5) put(on(0.8), turn, () => things.hangingSign(m, 2.9, 0.55, 1.7, sign()));
      if (floors > 0 && street.width >= 11 && length > 9 && r() < 0.5 * busy) {
        const wide = Math.min(8, length * 0.6);
        put(on(length * (0.4 + r() * 0.2)), turn, () => things.wallBoard(m, 5 + r(), wide, wide / 4, sign()));
      }
      if (length > 4 && r() < 0.22 * shops * 2) put(on(length / 2), turn, () => things.awning(m, Math.min(length - 0.8, 6), 2.5, r));
      if (r() < 0.05 + 0.1 * busy) {
        const count = 1 + Math.floor(r() * 2.6);
        for (let k = 0; k < count; k++) put(on(Math.min(length - 0.7, 1 + k * 1.05), 0.42), turn, () => things.vendingMachine(m, r));
      }
      if (r() < 0.3 * shops && room > -0.2) put(on(length * 0.35, 0.7), turn + (r() - 0.5) * 0.5, () => things.standingBoard(m, sign()));
      if (r() < 0.22 * shops && room > -0.2) for (const s of [0.2, 0.8]) put(on(length * s, 0.5), turn, () => things.banner(m, sign()));
    });
  }

  // ---- Along the roads
  const crossings = new Set<string>();
  for (const { road, line } of streets) {
    const { width } = road;
    const length = lengthOf(line);
    const pavement = pavementOf(width);
    const drive = width - 2 * pavement;
    const r = randomAt(road.points[0][0] * 64, road.points[0][1] * 64);
    const old = style.old || stoneStreets(road.points[0]);
    const [from, to] = [road.trim[0] + (road.crossing[0] ? 6 : 1), length - road.trim[1] - (road.crossing[1] ? 6 : 1)];
    const on = (s: number, side: number) => along(line, s, side);
    const outside = (p: P2, clear: number) => nearestOther(streets, road, p) > clear;

    if (width < 9 && !old) {
      // Poles on one side, joined by wires.
      const side = (r() < 0.5 ? -1 : 1) * (width / 2 - 0.3);
      const count = Math.round((to - from) / 28);
      const spots = count > 0 ? Array.from({ length: count + 1 }, (_, i) => on(from + ((to - from) * i) / count, side)) : [];
      spots.forEach((spot, i) => {
        const other = spots[i + 1];
        const poles = randomAt(spot.at[0] + 7, spot.at[1]);
        if (inside(spot.at) && outside(spot.at, 0.3)) put(spot.at, spot.turn + (side > 0 ? Math.PI : 0), () => things.utilityPole(m, poles));
        if (!other || !inside(spot.at)) return;
        // The wires need the height at both ends.
        const next: { z?: number } = {};
        list.push({ at: other.at, draw: (z) => (next.z = z) });
        list.push({ at: spot.at, draw: (z) => things.wires(m, [...spot.at, z], [...other.at, next.z!], [-Math.sin(spot.turn), Math.cos(spot.turn)]) });
      });
    }
    if (pavement >= 1.5 && style.lamps)
      for (let s = from + 6, i = 0; s < to; s += 17, i++) {
        const side = (i % 2 ? 1 : -1) * (width / 2 - pavement + 0.45);
        const { at, turn } = on(s, side);
        put(at, turn + (side > 0 ? 0 : Math.PI), () => things.streetLamp(m));
      }
    if (pavement >= 2 && style.trees) {
      const kind = r() < 0.15 ? "cherry" : "green";
      for (let s = from + 3; s < to; s += 9)
        for (const side of [-1, 1]) {
          const { at } = on(s, side * (width / 2 - pavement + 0.75));
          const own = randomAt(at[0] + 3, at[1]);
          if (own() < 0.9 && outside(at, 0.5)) put(at, own() * 6, () => things.tree(m, kind, own));
        }
    }
    if (pavement >= 2)
      for (let s = from + 1; s + 8 < to; s += 9)
        for (const side of [-1, 1]) {
          const { at, turn } = on(s, side * (width / 2 - pavement + 0.2));
          if (randomAt(at[0], at[1] + 5)() < 0.45 && outside(at, 0.5)) put(at, turn, () => things.guardRail(m, 7));
        }

    // Traffic keeps left.
    if (drive >= 5.5 && !old) {
      const lanes = Math.max(1, Math.floor(drive / 2 / 3.1));
      for (const way of [-1, 1])
        for (let lane = 0; lane < Math.min(2, lanes); lane++)
          for (let s = from + 6; s < to - 4; s += 13) {
            const { at, turn } = on(s + (lane * 5) % 9, way * ((lane + 0.5) * drive) / 2 / lanes);
            const own = randomAt(at[0] + lane, at[1] + 11);
            if (own() > 0.26 || !outside(at, 2)) continue;
            put(at, turn + (way > 0 ? 0 : Math.PI), () => (own() < 0.14 ? things.truck(m, own) : things.car(m, own)));
          }
    } else if (!old && width >= 4 && length > 26 && r() < 0.16) {
      const { at, turn } = on(length * 0.5, width / 2 - 1.15);
      put(at, turn, () => things.car(m, r));
    }
    // Traffic lights at both ends of the larger roads, on the near left side.
    for (const i of [0, 1] as const) {
      if (!road.crossing[i] || drive < 5.5 || length < road.trim[0] + road.trim[1] + 8) continue;
      const s = i ? length - road.trim[1] - 0.6 : road.trim[0] + 0.6;
      const left = i ? 1 : -1;
      const { at, turn } = on(s, left * (drive / 2 + 0.6));
      const key = at.map((n) => Math.round(n / 5)).join();
      if (crossings.has(key)) continue;
      crossings.add(key);
      put(at, turn + (i ? 0 : Math.PI), () => things.trafficLight(m, Math.min(5, drive / 2 - 0.4)));
    }
  }

  if (!list.length) return null;
  const heights = await groundAt(Float64Array.from([[0, 0] as P2, ...list.map((t) => t.at)].flatMap(([x, y]) => [lon + x / perLon, lat + y / perLat])));
  const height = heights[0];
  if (Number.isNaN(height)) return null;
  list.forEach(({ draw }, i) => {
    const z = heights[i + 1];
    draw(Number.isNaN(z) ? 0 : z - height);
  });
  if (!m.triangles) return null;
  return { file: m.toFile(), lon, lat, height };
}

/** The spot `s` metres along a line and `side` metres to its left, and which way the line runs there. */
function along(line: P2[], s: number, side: number): { at: P2; turn: number } {
  for (let i = 1; ; i++) {
    const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
    const length = Math.hypot(bx - ax, by - ay) || 1e-6;
    if (s > length && i < line.length - 1) {
      s -= length;
      continue;
    }
    const [ux, uy] = [(bx - ax) / length, (by - ay) / length];
    return { at: [ax + ux * s - uy * side, ay + uy * s + ux * side], turn: Math.atan2(uy, ux) };
  }
}

/** Metres to the edge of the nearest road apart from one, so that nothing stands in a side street. */
function nearestOther(streets: { road: Road; line: P2[] }[], own: Road, [x, y]: P2): number {
  let best = Infinity;
  for (const { road, line } of streets) {
    if (road === own) continue;
    for (let i = 1; i < line.length; i++) {
      const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
      if (Math.min(ax, bx) - x > 40 || x - Math.max(ax, bx) > 40 || Math.min(ay, by) - y > 40 || y - Math.max(ay, by) > 40) continue;
      const [dx, dy] = [bx - ax, by - ay];
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      // The next piece of the same road starts where this one ends.
      if (t === 0 || t === 1) continue;
      best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t) - road.width / 2);
    }
  }
  return best;
}

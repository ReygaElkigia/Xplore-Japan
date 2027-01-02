import { randomAt } from "./avenue";
import { knownBridge } from "./bridges";
import { type Deck, decksIn } from "./decks";
import { castleAt, isUnpaved, latOf, lonOf, MAP, mapTile, metresPerDegree, middleOf, PARTS, type Point } from "./map-data";
import { Mesh, type P2, type Parted } from "./mesh";
import { buildQuay, measures, quaysOf } from "./quays";
import { groundAt } from "./relief";
import { hypot, nearestOn } from "./shapes";
import { buildSpan, type Look } from "./spans";
import type { Furnished } from "./street-plan";
import { watersOf } from "./waters";

/** What stands along the water and over it in one square: walls, walks, railings and bridges. */
export type Shore = Pick<Furnished, "lon" | "lat" | "height" | "lamps" | "handles"> & { model: Parted };

/** Metres between two spots under a bridge where the ground is measured. */
const STEP = 3;
/** The palace in Tokyo has moats like a castle: longitude, latitude, metres. */
const PALACE = [139.7545, 35.6845, 950];
/** What a bridge is made of. */
function lookOf({ points, width, landed }: Deck, rustic: boolean): Look {
  const [x, y] = points[Math.floor(points.length / 2)];
  const known = knownBridge(...middleOf(points));
  if (known) return known.look;
  // Several that are joined over the water are of one kind.
  if (!landed[0] || !landed[1]) return "steel";
  if (rustic && width < 12) return "wood";
  return width > 9 && width < 26 && randomAt(x * 64, y * 64)() < 0.5 ? "stone" : "steel";
}

export async function shoreOf(px: number, py: number, old: boolean): Promise<Shore | null> {
  const [tx, ty] = [Math.floor(px / PARTS), Math.floor(py / PARTS)];
  const tile = await mapTile(MAP, tx, ty);
  const [west, north, size] = [px / PARTS, py / PARTS, 1 / PARTS];
  const [lon, lat] = [lonOf(west + size / 2), latOf(north + size / 2)];
  const [perLon, perLat] = metresPerDegree(lat);
  const local = ([x, y]: Point): P2 => [(lonOf(x) - lon) * perLon, (latOf(y) - lat) * perLat];
  const half = local([west + size, north + size / 2])[0];
  const isHere = ([x, y]: P2) => x >= -half && x < half && y >= -half && y < half;

  // The outer moats belong to it as well.
  const castle = !!castleAt(lon, lat, 200) || hypot((lon - PALACE[0]) * perLon, (lat - PALACE[1]) * perLat) < PALACE[2];
  const rustic = old || castle || isUnpaved(lon, lat);
  const ways = tile.roads.map((road) => ({ road, line: road.points.map(local) }));
  const quays = quaysOf(watersOf(tile, tx, ty), local, ways.map(({ road, line }) => ({ line, width: road.width, met: [!!road.past?.[0], !!road.past?.[1]], walked: road.kind !== "road", over: !!road.deck })), tile.buildings.map(({ ring }) => [...ring, ring[0]].map(local)), isHere);
  const near = (await decksIn(MAP, tx, ty)).map((plan) => ({ plan, line: plan.points.map(local) })).filter(({ line, plan }) => line.some((p, i) => i && nearestOn([line[i - 1], p], 0, 0).far < half * 1.5 + plan.width));
  const decks = await Promise.all(near.map(async ({ plan, line }) => ({ deck: await plan.raised(), line })));
  if (!quays.length && !decks.length) return null;

  // First everything is measured, and then built.
  const list = quays.flatMap((quay) => measures(quay));
  const under = decks.map(({ deck, line }) => {
    const long = deck.marks.at(-1)!;
    const count = Math.max(1, Math.ceil(long / STEP));
    const heights = new Float32Array(count + 1);
    for (let i = 0, k = 1; i <= count; i++) {
      const s = (long * i) / count;
      while (k < line.length - 1 && deck.marks[k] < s) k++;
      const t = (s - deck.marks[k - 1]) / (deck.marks[k] - deck.marks[k - 1] || 1);
      list.push({ at: [line[k - 1][0] + (line[k][0] - line[k - 1][0]) * t, line[k - 1][1] + (line[k][1] - line[k - 1][1]) * t], draw: (z) => (heights[i] = z) });
    }
    return (s: number) => heights[Math.round((s / long) * count)];
  });
  const heights = await groundAt(Float64Array.from([[0, 0] as P2, ...list.map(({ at }) => at)].flatMap(([x, y]) => [lon + x / perLon, lat + y / perLat])));
  const height = heights[0];
  if (Number.isNaN(height)) return null;
  list.forEach(({ draw }, i) => draw(Number.isNaN(heights[i + 1]) ? 0 : heights[i + 1] - height));

  const m = new Mesh();
  for (const quay of quays) buildQuay(m, quay, rustic, castle);
  decks.forEach(({ deck, line }, i) => {
    const others = ways.filter(({ road }) => road.kind !== "stairs" && !road.points.some((p) => deck.points.some((q) => hypot(p[0] - q[0], p[1] - q[1]) < 1e-9 && road.deck && road.width === deck.width)));
    const long = deck.marks.at(-1)!;
    buildSpan(m, deck, lookOf(deck, rustic), {
      line,
      base: height,
      under: under[i],
      isHere,
      isOpen: (p) => others.some(({ road, line: way }) => {
        const { far, to } = nearestOn(way, ...p);
        // Not the road that goes on where the bridge ends, but those that come from the side.
        return far < road.width / 2 + 0.25 && nearestOn(line, ...to).far > 0.5 && long > 6;
      }),
    });
  });
  if (!m.triangles) return null;
  return { model: m.toParts(), lon, lat, height, lamps: m.lamps, handles: m.handles };
}

import { avenueOf, isSouthern, randomAt } from "./avenue";
import { lightsAt } from "./climate";
import { type Crown, crownsOn } from "./crowns";
import { Footprints, MARGIN, type Walls } from "./footprints";
import { streetAround } from "./ground-nodes";
import { kiosksNear } from "./kiosks";
import { castleAt, crowdOn, GSI, isUnpaved, latOf, lonOf, MAP, mapTile, metresPerDegree, onLot, PARTS, pavementOf, type Point, raisedAt, remember, xOf, yOf } from "./map-data";
import { Mesh, type P2, type Parted } from "./mesh";
import { fileFrom } from "./patience";
import { bush, tree, type Tree, TREES } from "./plants";
import { groundAt } from "./relief";
import { hypot, inside, nearestOn } from "./shapes";
import type { Furnished } from "./street-plan";
import { isDeep, LEDGE, SLOPE, watersOf } from "./waters";

/**
 * Trees and bushes. Along wide roads they stand in rows, everywhere else where the aerial photo has
 * them. Squares are those of the streets, and one of them is as large as one photo of level 18.
 */
export interface Wood extends Pick<Furnished, "lon" | "lat" | "height" | "solids"> {
  model: Parted;
}
export interface Square {
  x: number;
  y: number;
}

/** Trees are drawn in full or not by squares of so many metres. */
const GROUP = 12;
/** Smaller crowns on the photo are bushes. */
const BUSH = 1.75;

interface Plant {
  at: P2;
  name: Tree | "bush";
  /** Metres from the trunk to the outside of the crown. */
  wide: number;
  /** Metres that are free to the sides. */
  room: number;
  /** One of those that carry lights in winter. */
  lit?: boolean;
  /** Height of the ground over the middle of the square. */
  z: number;
}
interface Planted {
  plants: Plant[];
  lon: number;
  lat: number;
  height: number;
}

async function photoAt(x: number, y: number): Promise<Crown[]> {
  const file = await fileFrom(`${GSI}/seamlessphoto/${MAP + Math.log2(PARTS)}/${x}/${y}.jpg`);
  if (!file) return [];
  const image = await createImageBitmap(file);
  const n = image.width;
  const c = new OffscreenCanvas(n, n).getContext("2d", { willReadFrequently: true })!;
  c.drawImage(image, 0, 0);
  image.close();
  const [lon, lat] = [lonOf((x + 0.5) / PARTS), latOf((y + 0.5) / PARTS)];
  return crownsOn(c.getImageData(0, 0, n, n).data, n, n / ((lonOf((x + 1) / PARTS) - lonOf(x / PARTS)) * metresPerDegree(lat)[0]), isUnpaved(lon, lat));
}

/** The kind of a tree on the photo. Trees of the same kind like to stand together. */
function kindOf({ dark, pink, bare, radius }: Crown, [x, y]: P2, metre: number, lat: number, height: number, r: () => number): Tree {
  if (isSouthern(lat)) return r() < 0.16 && radius / metre < 3 ? "palm" : r() < 0.6 ? "camphor" : "oak";
  if (height > 1100) return bare || pink || r() > 0.85 ? (r() < 0.6 ? "maple" : "zelkova") : "fir";
  if (pink) return "cherry";
  // Around castles and in parks, most of the trees that lose their leaves are cherries.
  if (bare) return r() < 0.74 ? "cherry" : r() < 0.6 ? "zelkova" : "maple";
  const patch = randomAt(Math.floor(x / 38) + lat * 900, Math.floor(y / 38))();
  const pickFrom = (list: Tree[]) => list[Math.floor((patch * 0.6 + r() * 0.4) * list.length)];
  if (lat > 39.5) return pickFrom(dark > 0.75 ? ["fir", "zelkova", "oak", "fir"] : ["zelkova", "maple", "zelkova", "cherry", "ginkgo"]);
  // High ground outside the cities is planted with cedars.
  if (height > 90 && dark > 0.4 && patch < 0.55) return "cedar";
  return dark > 0.6 ? pickFrom(["camphor", "pine", "oak", "camphor", "cedar", "oak", "camphor"]) : pickFrom(["cherry", "zelkova", "oak", "camphor", "maple", "cherry", "zelkova", "ginkgo"]);
}

/** What grows in a square. */
const plantsIn = remember(60, async (_, px, py): Promise<Planted | null> => {
  const [west, north, size] = [px / PARTS, py / PARTS, 1 / PARTS];
  const [lon, lat] = [lonOf(west + size / 2), latOf(north + size / 2)];
  const [perLon, perLat] = metresPerDegree(lat);
  const local = ([x, y]: Point): P2 => [(lonOf(x) - lon) * perLon, (latOf(y) - lat) * perLat];
  const half = local([west + size, north + size / 2])[0];
  const [tx, ty] = [Math.floor(west), Math.floor(north)];
  // Houses and roads of the next tiles may reach in here.
  const edge = 0.04;
  const tiles = [tx - 1, tx, tx + 1].flatMap((x) => [ty - 1, ty, ty + 1].map((y) => ({ x, y }))).filter(({ x, y }) => x + 1 > west - edge && x < west + size + edge && y + 1 > north - edge && y < north + size + edge);
  const [crowns, own, ...maps] = await Promise.all([photoAt(px, py).catch(() => []), mapTile(MAP, tx, ty), ...tiles.map(({ x, y }) => mapTile(MAP, x, y))]);
  const near = (points: P2[], reach: number) => points.some(([x, y]) => Math.abs(x) < half + reach && Math.abs(y) < half + reach);

  const plants: Omit<Plant, "z">[] = [];
  const within = ([x, y]: P2) => x >= -half && x < half && y >= -half && y < half;
  const streets = own.roads.filter(({ kind }) => kind === "road").map((road) => ({ road, line: road.points.map(local) }));
  const lit = !!lightsAt(lon, lat);
  const { taken } = await kiosksNear(tx, ty, lon, lat);
  for (const street of streets) {
    const avenue = avenueOf(street, streets, own.junctions, taken);
    for (const { at } of avenue?.spots ?? []) if (within(at)) plants.push({ at, name: avenue!.tree, wide: TREES[avenue!.tree].wide * avenue!.size, room: street.road.raised ? 9 : pavementOf(street.road) - 0.5, lit });
  }
  const rows = plants.length;

  const houses = maps
    .flatMap(({ buildings }) => buildings.map(({ ring }) => [...ring, ring[0]].map(local)))
    .filter((ring) => near(ring, 30))
    .map((ring) => ({ ring, west: Math.min(...ring.map(([x]) => x)), east: Math.max(...ring.map(([x]) => x)), south: Math.min(...ring.map(([, y]) => y)), north: Math.max(...ring.map(([, y]) => y)) }));
  // Nothing grows on the walls along the water.
  const waters = maps.flatMap((map, i) => watersOf(map, tiles[i].x, tiles[i].y).map((water) => ({ rings: water.rings.map((ring) => ring.map(local)), shore: water.shore.map((edge) => edge.map(local)), room: !isDeep(water) ? 0 : LEDGE + (castleAt(lon, lat) ? SLOPE.most : SLOPE.least) + 0.4 })));
  const ways = maps.flatMap(({ roads }) => roads.filter(({ kind }) => kind !== "bridge").map((road) => ({ road, line: road.points.map(local) }))).filter(({ line }) => near(line, 60));
  const rails = maps.flatMap((map) => map.rails.map(({ points, tracks }) => ({ line: points.map(local), wide: tracks * 2 + 1 }))).filter(({ line }) => near(line, 60));
  const middle = await groundAt(Float64Array.of(lon, lat));
  if (Number.isNaN(middle[0])) return null;
  const pixel = (2 * half) / 256;
  for (const crown of crowns) {
    let [x, y]: P2 = [-half + crown.x * pixel, half - crown.y * pixel];
    const wide = crown.radius * pixel;
    const r = randomAt(x + lon * 500, y + lat * 500);
    // Trunks do not stand on roads, nor in the way of people who walk through a park.
    let free = !taken([x, y], 0.8);
    for (const { road, line } of ways) {
      const { far, to } = nearestOn(line, x, y);
      const path = road.kind !== "road";
      const need = road.width / 2 + (path ? (wide < BUSH ? wide * 0.8 : 0.55) : 0.5) + (road.kind === "stairs" ? 0.3 : 0);
      if (far >= need) {
        // Beside an avenue, the trees on the photo are those of its rows.
        if (!path && pavementOf(road) >= 2 && far < need + 1) free = false;
      } else if (!path || far < 0.05 || (wide < BUSH && far < road.width / 2)) free = false;
      else [x, y] = [to[0] + ((x - to[0]) * need) / far, to[1] + ((y - to[1]) * need) / far];
      if (!free) break;
    }
    const spot: Point = [xOf(lon + x / perLon), yOf(lat + y / perLat)];
    if (!free || crowdOn([spot, spot]) > 1 || onLot(...spot)) continue;
    if (rails.some(({ line, wide: room }) => nearestOn(line, x, y).far < room + 1)) continue;
    const gap = Math.min(1.6, 0.5 + wide * 0.35);
    if (houses.some(({ ring, ...box }) => x > box.west - gap && x < box.east + gap && y > box.south - gap && y < box.north + gap && (inside(ring, x, y) || nearestOn(ring, x, y).far < gap))) continue;
    if (waters.some(({ rings, shore, room }) => rings.reduce((odd, ring) => (inside(ring, x, y) ? !odd : odd), false) || (room && shore.some((edge) => nearestOn(edge, x, y).far < room)))) continue;
    if (plants.some(({ at }, i) => hypot(at[0] - x, at[1] - y) < (i < rows ? 3.5 : 1.2))) continue;
    if (wide < BUSH) plants.push({ at: [x, y], name: "bush", wide, room: wide });
    else plants.push({ at: [x, y], name: kindOf(crown, [x, y], 1 / pixel, lat, middle[0], r), wide, room: wide * 1.25 });
  }
  if (!isUnpaved(lon, lat)) {
    // Something small and green all alone between houses is no bush, but an awning or a car.
    const alone = plants.filter(({ name, at }) => name === "bush" && !plants.some((other) => other.at !== at && hypot(other.at[0] - at[0], other.at[1] - at[1]) < 7));
    for (const plant of alone) plants.splice(plants.indexOf(plant), 1);
  }
  if (!plants.length) return null;
  // The ground below each, and a metre further east and north.
  const heights = await groundAt(Float64Array.from(plants.flatMap(({ at: [x, y] }) => [[0, 0], [1, 0], [0, 1]].flatMap(([e, n]) => [lon + (x + e) / perLon, lat + (y + n) / perLat]))));
  const level = (plant: Omit<Plant, "z">, [here, east, north]: Float32Array) => {
    if (Number.isNaN(here + east + north)) return 0;
    // On a slope, a bush reaches the ground on its lower side too.
    return here - middle[0] - (plant.name === "bush" ? Math.min(0.9, hypot(east - here, north - here) * plant.wide * 0.55) : 0);
  };
  const up = streets.some(({ road }) => road.raised) ? ([x, y]: P2) => raisedAt([xOf(lon + x / perLon), yOf(lat + y / perLat)]) : () => 0;
  return { plants: plants.map((plant, i) => ({ ...plant, z: level(plant, heights.subarray(i * 3, i * 3 + 3)) + up(plant.at) })), lon, lat, height: middle[0] };
});

/**
 * Everything that grows in a square: every tree in full, or all of them in a simple shape for far away. The
 * `walls` are those of the 3D city around, see `CityStreamer.wallsAround`.
 */
export async function grow({ x, y }: Square, far: boolean, walls?: Walls): Promise<Wood | null> {
  const found = await plantsIn(0, x, y);
  if (!found) return null;
  const { lon, lat, height } = found;
  const reach = ((lonOf(1 / PARTS) - lonOf(0)) / 2) * metresPerDegree(lat)[0] + MARGIN;
  const real = walls?.length ? new Footprints(walls, reach, await streetAround(lon, lat, reach)) : undefined;
  const m = new Mesh();
  const solids: number[] = [];
  for (const { at, name, wide, room: most, lit, z } of found.plants) {
    const r = randomAt(at[0] + 17, at[1] - 5);
    const size = name === "bush" ? 1 : Math.min(2.1, Math.max(0.75, wide / TREES[name].wide));
    const tall = name === "bush" ? 1.6 : TREES[name].tall * Math.max(1, size);
    // Neither does a trunk stand in a wall or under a bridge, nor do branches reach through one.
    if (real?.blocks(...at, name === "bush" ? wide * 0.7 : 0.7, tall)) continue;
    const room = Math.min(most, Math.max(0.9, Math.min(real?.nearest(...at, 7)?.far ?? 10, real?.bridge(...at, 7, tall) ?? 10) * 0.9));
    m.together(at[0], at[1], () =>
      m.at(at[0], at[1], z, r() * 6, () => {
        if (name === "bush") bush(m, r, wide, far);
        else tree(m, name, r, { size, room, far, lit });
      }),
    );
    solids.push(...at, name === "bush" ? wide * 0.5 : 0.3, 0);
  }
  return m.triangles ? { model: m.toParts(GROUP), lon, lat, height, solids } : null;
}

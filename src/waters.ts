import { latOf, lonOf, MAP, type MapTile, mapTile, metresPerUnit, type Point, type Road, xOf, yOf } from "./map-data";
import { boxOf, hypot, inside, widthOf } from "./shapes";

/** A river, canal, moat, pond or drain on the map. */
export interface Water {
  rings: Point[][];
  /** About how many metres it is wide. */
  wide: number;
  /** Its edges with land on the other side, as long lines, and those where it goes on in another water. */
  shore: Point[][];
  seams: [Point, Point][];
}

/** The map also has the drains around squares and along paths. Those are too narrow for a mirror. */
export const isDrain = ({ wide }: Water) => wide < 1.7;
/** Wide enough to lie lower than the land around it, between walls of stone. See relief.ts. */
export const isDeep = ({ wide }: Water) => wide > 8;
/** Such a wall stands so many metres from the water, and goes back by this much up to its top. */
export const LEDGE = 1.2;
export const SLOPE = { least: 2.4, most: 5 };

const covers = ({ rings }: Water, x: number, y: number) => rings.reduce((odd, ring) => (inside(ring, x, y) ? !odd : odd), false);

/** Whether a place is out on a river, a moat or a pond. */
export async function isWet(lon: number, lat: number): Promise<boolean> {
  const [x, y] = [xOf(lon), yOf(lat)];
  const [tx, ty] = [Math.floor(x), Math.floor(y)];
  return watersOf(await mapTile(MAP, tx, ty), tx, ty).some((water) => !isDrain(water) && covers(water, x, y));
}

/** The nearest water within so many metres: where it begins, and how wide it is. On a bridge, it is right below. */
export async function nearestWater(lon: number, lat: number, reach: number): Promise<{ lon: number; lat: number; wide: number } | undefined> {
  const [x, y] = [xOf(lon), yOf(lat)];
  let least = reach / metresPerUnit(y);
  const tiles = (v: number) => new Set([Math.floor(v - least), Math.floor(v + least)]);
  const [across, down] = [tiles(x), tiles(y)];
  let found: { lon: number; lat: number; wide: number } | undefined;
  for (const ty of down)
    for (const tx of across)
      for (const water of watersOf(await mapTile(MAP, tx, ty), tx, ty)) {
        if (isDrain(water)) continue;
        if (covers(water, x, y)) return { lon, lat, wide: water.wide };
        for (const line of water.shore)
          for (let i = 1; i < line.length; i++) {
            const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
            const [dx, dy] = [bx - ax, by - ay];
            const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
            const [u, v] = [ax + dx * t, ay + dy * t];
            const far = hypot(u - x, v - y);
            if (far < least) [least, found] = [far, { lon: lonOf(u), lat: latOf(v), wide: water.wide }];
          }
      }
  return found;
}

const dams = new WeakMap<Road[], Road[]>();
/** The ways of a map tile that cross the water without a bridge, as on a dam. Those that lead up to a bridge of ours may go a little beyond the shore. */
export function damsOf(tile: Pick<MapTile, "roads" | "water">, tx: number, ty: number): Road[] {
  let found = dams.get(tile.roads);
  if (!found) {
    const metre = 1 / metresPerUnit(ty + 0.5);
    const waters = watersOf(tile, tx, ty).filter((water) => !isDrain(water)).map((water) => ({ water, box: boxOf(water.rings[0]) }));
    const heads = tile.roads.flatMap(({ deck, points }) => (deck ? [points[0], points.at(-1)!] : []));
    const isWet = (x: number, y: number) =>
      waters.some(({ water, box: [west, south, east, north] }) => x > west && y > south && x < east && y < north && covers(water, x, y)) && !heads.some(([u, v]) => hypot(u - x, v - y) < 6 * metre);
    const crosses = ({ points }: Road) =>
      points.some(([bx, by], i) => {
        if (!i) return false;
        const [ax, ay] = points[i - 1];
        const steps = Math.ceil(hypot(bx - ax, by - ay) / metre) || 1;
        for (let k = 0; k <= steps; k++) if (isWet(ax + ((bx - ax) * k) / steps, ay + ((by - ay) * k) / steps)) return true;
        return false;
      });
    dams.set(tile.roads, (found = waters.length ? tile.roads.filter((road) => !road.deck && crosses(road)) : []));
  }
  return found;
}

const known = new WeakMap<Point[][][], Water[]>();
/** The waters of a map tile. Where one was cut off just outside of the tile, it has no shore. */
export function watersOf({ water }: Pick<MapTile, "water">, tx: number, ty: number): Water[] {
  let found = known.get(water);
  if (!found) known.set(water, (found = measure(water, tx, ty)));
  return found;
}
function measure(water: Point[][][], tx: number, ty: number): Water[] {
  const nameOf = (...ends: Point[]) => ends.map((p) => p.map((v) => v.toFixed(6)).join()).sort().join(" ");
  const count = new Map<string, number>();
  const edges = water.map((rings) => rings.map((ring) => ring.map((a, k): [Point, Point] => [a, ring[(k + 1) % ring.length]]).filter(([a, b]) => a[0] !== b[0] || a[1] !== b[1])));
  for (const edge of edges.flat(2)) count.set(nameOf(...edge), (count.get(nameOf(...edge)) ?? 0) + 1);
  const isCut = (a: Point, b: Point) => [tx, ty].some((from, k) => Math.abs(a[k] - b[k]) < 1e-6 && (a[k] < from || a[k] > from + 1));
  return water.map((rings, k) => {
    const alone = (edge: [Point, Point]) => count.get(nameOf(...edge)) === 1;
    const shore: Point[][] = [];
    for (const ring of edges[k]) {
      const land = ring.map((edge) => alone(edge) && !isCut(...edge));
      // Begins where the land does, so that no line is torn in two.
      const first = Math.max(0, land.findIndex((yes, i) => yes && !land.at(i - 1)));
      ring.forEach((_, n) => {
        const i = (first + n) % ring.length;
        if (!land[i]) return;
        if (n && land.at(i - 1)) shore.at(-1)!.push(ring[i][1]);
        else shore.push([...ring[i]]);
      });
    }
    return { rings, wide: widthOf(rings) * metresPerUnit(ty + 0.5), shore, seams: edges[k].flat().filter((edge) => !alone(edge)) };
  });
}

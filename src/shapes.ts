import type { P2 } from "./mesh";

/** From 0 at `low` to 1 at `high`, without a kink at either end. */
export const ramp = (low: number, high: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

/** How long a way is. `Math.hypot` takes ten times as long for that. */
export const hypot = (x: number, y: number, z = 0): number => Math.sqrt(x * x + y * y + z * z);

/** Whether a spot lies in a ring of points. */
export function inside(ring: P2[], x: number, y: number): boolean {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, ay], [bx, by]] = [ring[i], ring[j]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
  }
  return odd;
}

/** The nearest spot on a line, and how far away it is. */
export function nearestOn(line: P2[], x: number, y: number): { far: number; to: P2 } {
  let best = { far: Infinity, to: [0, 0] as P2 };
  for (let i = 1; i < line.length; i++) {
    const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    const to: P2 = [ax + dx * t, ay + dy * t];
    const far = hypot(x - to[0], y - to[1]);
    if (far < best.far) best = { far, to };
  }
  return best;
}

/** The west, south, east and north end of something. */
export type Box = [west: number, south: number, east: number, north: number];
/** That of some points, with so many metres more on all sides. */
export function boxOf(points: P2[], more = 0): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    box[0] = Math.min(box[0], x - more);
    box[1] = Math.min(box[1], y - more);
    box[2] = Math.max(box[2], x + more);
    box[3] = Math.max(box[3], y + more);
  }
  return box;
}
export const overlap = (a: Box, b: Box) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/**
 * Goes through the small squares that lie under a triangle, and tells how high it is there. They fill a large one around
 * a spot, with `side` of them in a row, each `cell` metres wide, and begin `half` metres west and south of that spot. At
 * the rim of the triangle, about half a square is enough.
 */
export function eachUnder([ax, ay, az, bx, by, bz, cx, cy, cz]: Float32Array, half: number, side: number, cell: number, found: (column: number, row: number, high: number) => void): void {
  const twice = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  // How far a spot is from each edge, for a share of 1 that the corner across from it has.
  const [ha, hb, hc] = [hypot(cx - bx, cy - by), hypot(ax - cx, ay - cy), hypot(bx - ax, by - ay)].map((edge) => Math.abs(twice) / edge);
  const [least, most] = [Math.min(az, bz, cz), Math.max(az, bz, cz)];
  const range = (...v: number[]) => [Math.max(0, Math.floor((Math.min(...v) + half) / cell - 0.5)), Math.min(side - 1, Math.ceil((Math.max(...v) + half) / cell))];
  const [[west, east], [south, north]] = [range(ax, bx, cx), range(ay, by, cy)];
  for (let row = south; row <= north; row++)
    for (let column = west; column <= east; column++) {
      const [x, y] = [(column + 0.5) * cell - half, (row + 0.5) * cell - half];
      const u = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / twice;
      const v = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / twice;
      if (Math.min(u * ha, v * hb, (1 - u - v) * hc) >= -cell / 2) found(column, row, Math.min(most, Math.max(least, u * az + v * bz + (1 - u - v) * cz)));
    }
}

/** The area within a ring, or less than nothing when it runs the other way round. */
export function areaOf(ring: P2[]): number {
  return ring.reduce((sum, [ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    return sum + (ax * by - bx * ay) / 2;
  }, 0);
}

/** Twice the area over the length of all edges: about how wide a long and narrow shape is. The rings after the first are holes. */
export function widthOf(rings: P2[][]): number {
  let [area, edge] = [0, 0];
  rings.forEach((ring, k) => {
    area += Math.abs(areaOf(ring)) * (k ? -2 : 2);
    ring.forEach(([x, y], i) => (edge += hypot(ring[(i + 1) % ring.length][0] - x, ring[(i + 1) % ring.length][1] - y)));
  });
  return area / (edge || 1);
}

/** Cuts a triangle at some height: both ends of the line, seen from above, and the way out of the house. */
export function lineAt(t: ArrayLike<number>, i: number, z: number): [ax: number, ay: number, bx: number, by: number, nx: number, ny: number] | undefined {
  const cross: number[] = [];
  for (let k = 0; k < 3 && cross.length < 4; k++) {
    const [a, b] = [i + k * 3, i + ((k + 1) % 3) * 3];
    const [za, zb] = [t[a + 2] - z, t[b + 2] - z];
    if (za >= 0 === zb >= 0) continue;
    const f = za / (za - zb);
    cross.push(t[a] + (t[b] - t[a]) * f, t[a + 1] + (t[b + 1] - t[a + 1]) * f);
  }
  if (cross.length < 4) return;
  const [ux, uy, uz] = [t[i + 3] - t[i], t[i + 4] - t[i + 1], t[i + 5] - t[i + 2]];
  const [vx, vy, vz] = [t[i + 6] - t[i], t[i + 7] - t[i + 1], t[i + 8] - t[i + 2]];
  const [nx, ny] = [uy * vz - uz * vy, uz * vx - ux * vz];
  const l = hypot(nx, ny) || 1;
  return [cross[0], cross[1], cross[2], cross[3], nx / l, ny / l];
}

/** Where a line goes through a wall, whether it goes into the house there, and which house that is. */
export type Crossing = [at: number, enters: boolean, house: number];

/**
 * The parts of a line that lie in houses, from where it goes through their walls. With `open`, a house may go
 * on beyond what is known of it. Otherwise nothing is said about one that lacks a wall.
 */
export function withinHouses(crossings: Crossing[], open: boolean): [from: number, to: number][] {
  const houses = new Map<number, Crossing[]>();
  for (const one of crossings) {
    const list = houses.get(one[2]);
    if (list) list.push(one);
    else houses.set(one[2], [one]);
  }
  return [...houses.values()].flatMap((list) => withinHouse(list, open));
}
/** The same, for a line that only goes through the walls of one house. */
export function withinHouse(crossings: Crossing[], open: boolean): [from: number, to: number][] {
  const parts: [number, number][] = [];
  crossings.sort((a, b) => a[0] - b[0]);
  let [deep, least, most] = [0, 0, 0];
  for (const [, enters] of crossings) {
    deep += enters ? 1 : -1;
    [least, most] = [Math.min(least, deep), Math.max(most, deep)];
  }
  // In some files, all walls of a house face inwards.
  const sign = !open && !deep && least < 0 && !most ? -1 : 1;
  const whole = !deep && (sign > 0 ? !least : true);
  let now = open ? -least : 0;
  if (now > 0) parts.push([-Infinity, crossings[0][0]]);
  crossings.forEach(([at, enters], i) => {
    now += enters ? sign : -sign;
    const next = crossings[i + 1];
    if (open || whole ? now > 0 : enters && next && !next[1]) parts.push([at, next?.[0] ?? Infinity]);
  });
  return parts;
}

import { Cartesian3, Cartographic, Math as CesiumMath, Matrix4, Transforms } from "cesium";

/** Walls count up to so many metres over the lowest point around them, which is about where the ground is. */
const LOW = 6;
/** Metres to a side of the squares in which that lowest point is looked up. */
const SQUARE = 8;

/** The upright parts of a model near the ground. */
export interface ModelWalls {
  /** The spot that they are measured from, in degrees. */
  lon: number;
  lat: number;
  /** Nine numbers for each triangle: metres east and north of the spot, and metres of height. */
  corners: Float32Array;
  /** The building that each triangle belongs to. */
  owners?: Uint32Array;
  /** From the spot to the furthest corner. */
  reach: number;
}

/** Finds the walls among the triangles of a model, which `matrix` takes to where they are in the world. */
export function wallsOf(points: ArrayLike<number>, corners: ArrayLike<number>, matrix: Matrix4, owners?: ArrayLike<number>): ModelWalls | undefined {
  const count = Math.floor(points.length / 3);
  if (!count) return;
  const spot = Matrix4.multiplyByPoint(matrix, new Cartesian3(points[0], points[1], points[2]), new Cartesian3());
  const { longitude, latitude, height } = Cartographic.fromCartesian(spot);
  const home = Matrix4.inverseTransformation(Transforms.eastNorthUpToFixedFrame(spot), new Matrix4());
  const m = Matrix4.multiply(home, matrix, new Matrix4()) as unknown as number[];
  const p = new Float32Array(count * 3);
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    const [x, y, z] = [points[i], points[i + 1], points[i + 2]];
    const u = (p[i] = m[0] * x + m[4] * y + m[8] * z + m[12]);
    const v = (p[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]);
    p[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14] + height;
    if (u < west) west = u;
    if (u > east) east = u;
    if (v < south) south = v;
    if (v > north) north = v;
  }
  const wide = Math.floor((east - west) / SQUARE) + 1;
  const lowest = new Float32Array(wide * (Math.floor((north - south) / SQUARE) + 1)).fill(Infinity);
  const square = (i: number) => Math.floor((p[i + 1] - south) / SQUARE) * wide + Math.floor((p[i] - west) / SQUARE);
  for (let i = 0; i < p.length; i += 3) lowest[square(i)] = Math.min(lowest[square(i)], p[i + 2]);

  const found: number[] = [];
  const whose: number[] = [];
  for (let i = 0; i + 2 < corners.length; i += 3) {
    const [a, b, c] = [corners[i] * 3, corners[i + 1] * 3, corners[i + 2] * 3];
    const low = Math.min(p[a + 2], p[b + 2], p[c + 2]);
    // Floors and roofs are flat, and nothing far up is in anybody's way.
    if (Math.max(p[a + 2], p[b + 2], p[c + 2]) - low < 0.25 || low > lowest[square(a)] + LOW) continue;
    const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    if (nz * nz > 1.2 * (nx * nx + ny * ny)) continue;
    for (const k of [a, b, c]) found.push(p[k], p[k + 1], p[k + 2]);
    // Some files have one point more than they have owners.
    if (owners?.length) whose.push(owners[Math.min(corners[i], owners.length - 1)]);
  }
  if (!found.length) return;
  return {
    lon: CesiumMath.toDegrees(longitude),
    lat: CesiumMath.toDegrees(latitude),
    corners: Float32Array.from(found),
    owners: whose.length ? Uint32Array.from(whose) : undefined,
    reach: Math.hypot(Math.max(-west, east), Math.max(-south, north)),
  };
}

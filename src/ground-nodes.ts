import { streetAt } from "./decks";
import { metresPerDegree } from "./map-data";
import { between, groundAt, NODE } from "./relief";
import { hypot } from "./shapes";

/**
 * The height of the street at the nodes of the ground, and in between just as the ground is drawn. The shaders get them
 * as a picture, and what hangs on the walls goes by the same numbers. So the shop that is painted on a wall and the
 * sign board over it agree on where the street is.
 */
interface Nodes {
  /** The first one, counted from the south-west corner of the world, and how many there are to the east and north. */
  x: number;
  y: number;
  wide: number;
  tall: number;
}
/** The same for the shaders, see `groundAt` in shaders.ts. */
export interface GroundPicture extends Nodes {
  /** For each node how high it is, in red and green, and how the ground leans to the east and north. */
  bytes: Uint8Array<ArrayBuffer>;
}
/** The heights in the picture start so many metres below where the player arrived, and end as many above it. */
export const HIGHEST = 200;
/** Nodes to both sides by which the lean is measured. The light on the ground is as even as the ground looks. */
const ASIDE = 2;

/** All points up to so many metres east, north, west and south of a spot. */
function nodesAround(lon: number, lat: number, reach: number): Nodes & { points: Float64Array } {
  const [perLon, perLat] = metresPerDegree(lat);
  const [x, y] = [Math.floor((lon + 180 - reach / perLon) / NODE), Math.floor((lat + 90 - reach / perLat) / NODE)];
  const [wide, tall] = [Math.ceil((2 * reach) / perLon / NODE) + 2, Math.ceil((2 * reach) / perLat / NODE) + 2];
  const points = new Float64Array(wide * tall * 2);
  for (let j = 0, i = 0; j < tall; j++)
    for (let k = 0; k < wide; k++) {
      points[i++] = (x + k) * NODE - 180;
      points[i++] = (y + j) * NODE - 90;
    }
  return { x, y, wide, tall, points };
}

/** Tells how high the street is above the ellipsoid, at so many metres east and north of a spot. Further away than `reach`, it is the height of the nearest one that is known. */
export async function streetAround(lon: number, lat: number, reach: number): Promise<(east: number, north: number) => number> {
  const { points, x, y, wide, tall } = nodesAround(lon, lat, reach);
  const heights = await streetAt(points);
  const [perLon, perLat] = metresPerDegree(lat);
  const [u, v] = [(lon + 180) / NODE - x, (lat + 90) / NODE - y];
  const within = (at: number, most: number) => Math.min(most - 1, Math.max(0, at));
  return (east, north) => between(heights, wide, within(u + east / perLon / NODE, wide), within(v + north / perLat / NODE, tall));
}

/** Paints the heights around a spot, counted from that of where the player arrived. */
export async function paintGround(lon: number, lat: number, reach: number, arrival: number): Promise<GroundPicture> {
  const { points, x, y, wide, tall } = nodesAround(lon, lat, reach);
  // At the water, streets stay level while the ground goes down. Light falls on the ground.
  const [streets, ground] = await Promise.all([streetAt(points), groundAt(points)]);
  const [perLon, perLat] = metresPerDegree(lat);
  const bytes = new Uint8Array(wide * tall * 4);
  const height = (of: Float32Array, at: number) => (Number.isNaN(of[at]) ? 0 : of[at] - arrival);
  for (let j = 0; j < tall; j++) {
    const [south, north] = [Math.max(0, j - ASIDE), Math.min(tall - 1, j + ASIDE)];
    for (let i = 0; i < wide; i++) {
      const at = j * wide + i;
      const [west, east] = [Math.max(0, i - ASIDE), Math.min(wide - 1, i + ASIDE)];
      const steps = Math.max(0, Math.min(65_535, Math.round(((height(streets, at) + HIGHEST) / (2 * HIGHEST)) * 65_535)));
      const toEast = (height(ground, j * wide + west) - height(ground, j * wide + east)) / ((east - west) * NODE * perLon);
      const toNorth = (height(ground, south * wide + i) - height(ground, north * wide + i)) / ((north - south) * NODE * perLat);
      const long = hypot(toEast, toNorth, 1);
      bytes[at * 4] = steps >> 8;
      bytes[at * 4 + 1] = steps & 255;
      bytes[at * 4 + 2] = Math.round((toEast / long) * 127 + 128);
      bytes[at * 4 + 3] = Math.round((toNorth / long) * 127 + 128);
    }
  }
  return { x, y, wide, tall, bytes };
}

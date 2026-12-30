import { latOf, lonOf, MAP, mapTile, type Point, remember, stones, xOf, yOf } from "./map-data";

/**
 * Levels the roads. In the cities the official terrain has a height only every
 * sixteen metres or so, joined by flat triangles, and single points lie up to two
 * metres off. Streets across it look broken. Here the height of a road becomes a
 * smooth average along it, and the land beside it runs up or down to meet it.
 *
 * Works on whole terrain tiles of the finest level the cities have.
 */
export const LEVEL = 15;
/** Cells along each side of such a tile: about two metres each. */
const CELLS = 256;
const NODES = CELLS + 1;
/** Nodes beyond the edges that are looked at too, so that neighbouring tiles meet. */
const EDGE = 26;
const WIDE = NODES + 2 * EDGE;
const DEGREES = 180 / 2 ** LEVEL;
const TERRAIN = "https://tile.plateauview.mlit.go.jp/terrain";
/** How far along the road heights are averaged, in metres. */
const SMOOTH = 10;

/** The heights of a tile at evenly spaced nodes, from the south-west corner. Null where there is no tile. */
async function readTile(x: number, y: number): Promise<Float32Array | null> {
  const res = await fetch(`${TERRAIN}/${LEVEL}/${x}/${2 ** LEVEL - 1 - y}.terrain`, {
    headers: { Accept: "application/vnd.quantized-mesh,application/octet-stream;q=0.9" },
  });
  if (!res.ok) return null;
  const file = new DataView(await res.arrayBuffer());
  const [low, high] = [file.getFloat32(24, true), file.getFloat32(28, true)];
  const count = file.getUint32(88, true);
  let at = 92;
  const deltas = () => {
    const out = new Float32Array(count);
    for (let i = 0, sum = 0; i < count; i++, at += 2) {
      const n = file.getUint16(at, true);
      sum += (n >> 1) ^ -(n & 1);
      out[i] = sum / 32_767;
    }
    return out;
  };
  const [us, vs, hs] = [deltas(), deltas(), deltas()];
  const wide = count > 65_536;
  if (wide && at % 4) at += 2;
  const triangles = file.getUint32(at, true);
  at += 4;
  const corners = new Uint32Array(triangles * 3);
  for (let i = 0, highest = 0; i < corners.length; i++, at += wide ? 4 : 2) {
    const code = wide ? file.getUint32(at, true) : file.getUint16(at, true);
    corners[i] = highest - code;
    if (code === 0) highest++;
  }

  const out = new Float32Array(NODES * NODES).fill(NaN);
  for (let t = 0; t < corners.length; t += 3) {
    const [a, b, c] = [corners[t], corners[t + 1], corners[t + 2]];
    const [ax, ay, bx, by, cx, cy] = [us[a], vs[a], us[b], vs[b], us[c], vs[c]].map((n) => n * CELLS);
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-9) continue;
    const [x0, x1] = [Math.ceil(Math.min(ax, bx, cx) - 1e-3), Math.floor(Math.max(ax, bx, cx) + 1e-3)];
    const [y0, y1] = [Math.ceil(Math.min(ay, by, cy) - 1e-3), Math.floor(Math.max(ay, by, cy) + 1e-3)];
    for (let j = y0; j <= y1; j++)
      for (let i = x0; i <= x1; i++) {
        const p = ((bx - i) * (cy - j) - (cx - i) * (by - j)) / area;
        const q = ((cx - i) * (ay - j) - (ax - i) * (cy - j)) / area;
        if (p < -1e-3 || q < -1e-3 || p + q > 1.001) continue;
        out[j * NODES + i] = low + (high - low) * (p * hs[a] + q * hs[b] + (1 - p - q) * hs[c]);
      }
  }
  return out;
}
const rawTile = remember(24, (_, x, y) => readTile(x, y));

/** Weighted average of what lies around each node, first along the rows and then along the columns. */
function blur(values: Float32Array, weights: Float32Array, reachX: number, reachY: number): { mean: Float32Array; sum: Float32Array } {
  let [v, w] = [new Float32Array(values.length), weights.slice()];
  for (let i = 0; i < v.length; i++) v[i] = w[i] ? values[i] * w[i] : 0;
  for (const [reach, stride, other] of [[reachX, 1, WIDE], [reachY, WIDE, 1]]) {
    const radius = Math.min(EDGE / 2, Math.ceil(reach * 2.2));
    const kernel = Array.from({ length: radius + 1 }, (_, k) => Math.exp((-k * k) / (2 * reach * reach)));
    const [nv, nw] = [new Float32Array(v.length), new Float32Array(v.length)];
    for (let line = 0; line < WIDE; line++)
      for (let k = 0; k < WIDE; k++) {
        const at = line * other + k * stride;
        let [sv, sw] = [0, 0];
        for (let d = Math.max(-radius, -k); d <= radius && k + d < WIDE; d++) {
          const share = kernel[d < 0 ? -d : d];
          sv += v[at + d * stride] * share;
          sw += w[at + d * stride] * share;
        }
        nv[at] = sv;
        nw[at] = sw;
      }
    [v, w] = [nv, nw];
  }
  for (let i = 0; i < v.length; i++) v[i] = w[i] > 1e-6 ? v[i] / w[i] : NaN;
  return { mean: v, sum: w };
}

const ramp = (low: number, high: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

/** Areas in which the city data has bridges of its own: west, south, east, north. */
let bridged: number[][] = [];
export function setBridges(areas: number[][]): void {
  bridged = areas;
}

async function levelled(x: number, y: number): Promise<Float32Array | null> {
  const [west, south] = [x * DEGREES - 180, 90 - (y + 1) * DEGREES];
  // Metres per cell.
  const cellX = (DEGREES / CELLS) * 111_320 * Math.cos(((south + DEGREES / 2) * Math.PI) / 180);
  const cellY = (DEGREES / CELLS) * 110_950;
  const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [dx, dy]));
  const margin = EDGE / CELLS + 0.06;
  const maps: ReturnType<typeof mapTile>[] = [];
  const [mx0, mx1] = [xOf(west - margin * DEGREES), xOf(west + (1 + margin) * DEGREES)].map(Math.floor);
  const [my0, my1] = [yOf(south + (1 + margin) * DEGREES), yOf(south - margin * DEGREES)].map(Math.floor);
  for (let mx = mx0; mx <= mx1; mx++) for (let my = my0; my <= my1; my++) maps.push(mapTile(MAP, mx, my));
  const [raws, tiles] = await Promise.all([Promise.all(around.map(([dx, dy]) => rawTile(LEVEL, x + dx, y + dy).catch(() => null))), Promise.all(maps)]);
  if (!raws[4]) return null;

  const land = new Float32Array(WIDE * WIDE).fill(NaN);
  around.forEach(([dx, dy], n) => {
    const raw = raws[n];
    if (!raw) return;
    // North is up in the grid, but tile numbers count from the north.
    const [ox, oy] = [EDGE + dx * CELLS, EDGE - dy * CELLS];
    for (let j = Math.max(0, -oy); j < NODES && oy + j < WIDE; j++)
      for (let i = Math.max(0, -ox); i < NODES && ox + i < WIDE; i++) land[(oy + j) * WIDE + ox + i] = raw[j * NODES + i];
  });

  // Metres from the edge of the nearest road; below 0 on it.
  const away = new Float32Array(WIDE * WIDE).fill(99);
  const hanging = new Uint8Array(WIDE * WIDE);
  const place = ([px, py]: Point): Point => [(lonOf(px) - west) / (DEGREES / CELLS) + EDGE, (latOf(py) - south) / (DEGREES / CELLS) + EDGE];
  const mark = (a: Point, b: Point, half: number, bridge: boolean) => {
    const [reachX, reachY] = [(half + 5) / cellX, (half + 5) / cellY];
    const [x0, x1] = [Math.max(0, Math.ceil(Math.min(a[0], b[0]) - reachX)), Math.min(WIDE - 1, Math.floor(Math.max(a[0], b[0]) + reachX))];
    const [y0, y1] = [Math.max(0, Math.ceil(Math.min(a[1], b[1]) - reachY)), Math.min(WIDE - 1, Math.floor(Math.max(a[1], b[1]) + reachY))];
    const [dx, dy] = [(b[0] - a[0]) * cellX, (b[1] - a[1]) * cellY];
    const length = dx * dx + dy * dy || 1;
    for (let j = y0; j <= y1; j++)
      for (let i = x0; i <= x1; i++) {
        const [ex, ey] = [(i - a[0]) * cellX, (j - a[1]) * cellY];
        const t = Math.min(1, Math.max(0, (ex * dx + ey * dy) / length));
        const d = Math.hypot(ex - dx * t, ey - dy * t) - half;
        const at = j * WIDE + i;
        if (d < away[at]) away[at] = d;
        // The land under a bridge says nothing about the height of the road.
        if (bridge && d < 1 && t > 0 && t < 1) hanging[at] = 1;
      }
  };
  const [middleLon, middleLat] = [west + DEGREES / 2, south + DEGREES / 2];
  const ownBridges = bridged.some(([w, s, e, n]) => middleLon > w && middleLon < e && middleLat > s && middleLat < n);
  for (const { roads } of tiles)
    for (const { points, width, kind } of roads) {
      if (kind === "bridge" && ownBridges) continue;
      if (kind === "stairs") continue;
      const spots = points.map(place);
      for (let i = 1; i < spots.length; i++) mark(spots[i - 1], spots[i], width / 2, kind === "bridge");
    }
  for (const { corners } of stones) {
    // The stone floors are long rectangles: their middle line will do.
    const [a, b, c, d] = corners.map(place);
    const half = (p: Point, q: Point) => Math.hypot((p[0] - q[0]) * cellX, (p[1] - q[1]) * cellY) / 2;
    mark([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2], half(a, b), false);
  }

  const known = land.map((h) => (Number.isNaN(h) ? 0 : 1));
  const roads = away.map((d, i) => (d < 0.6 && !hanging[i] ? known[i] : 0));
  const first = blur(land, roads, SMOOTH / cellX, SMOOTH / cellY);
  // Then once more with less trust in points that stick out, such as the ends of old bridges.
  const steady = roads.map((w, i) => (w ? Math.exp(-(((land[i] - first.mean[i]) / 0.6) ** 2)) + 0.02 : 0));
  const road = blur(land, steady, SMOOTH / cellX, SMOOTH / cellY);
  const soft = blur(land, known, 5 / cellX, 5 / cellY);

  const out = new Float32Array(NODES * NODES);
  for (let j = 0; j < NODES; j++)
    for (let i = 0; i < NODES; i++) {
      const at = (j + EDGE) * WIDE + i + EDGE;
      // Small bumps in open ground go as well; walls, moats and banks stay.
      const bump = Math.abs(land[at] - soft.mean[at]);
      let h = soft.mean[at] + (land[at] - soft.mean[at]) * ramp(0.35, 1, bump);
      if (road.sum[at] > 0.02 && away[at] < 5) h += (road.mean[at] - h) * (1 - ramp(0.6, 5, away[at]));
      out[j * NODES + i] = h;
    }
  return out;
}
const levelTile = remember(16, (_, x, y) => levelled(x, y));

/** Heights for a terrain tile of a finer level: `size` by `size` nodes, row by row from the north-west. */
export async function tileHeights(x: number, y: number, level: number, size: number): Promise<Float32Array | null> {
  const parts = 2 ** (level - LEVEL);
  const heights = await levelTile(LEVEL, Math.floor(x / parts), Math.floor(y / parts));
  if (!heights) return null;
  const step = CELLS / parts / (size - 1);
  const [left, top] = [((x % parts) * CELLS) / parts, CELLS - ((y % parts) * CELLS) / parts];
  const out = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) out[j * size + i] = heights[(top - j * step) * NODES + left + i * step];
  return out;
}

/** Height of the ground at any point, or NaN. Loads the tiles it needs. */
export async function groundAt(points: Float64Array): Promise<Float32Array> {
  const out = new Float32Array(points.length / 2);
  const tiles = new Map<string, Float32Array | null>();
  const keyOf = (i: number) => `${Math.floor((points[i] + 180) / DEGREES)}/${Math.floor((90 - points[i + 1]) / DEGREES)}`;
  for (let i = 0; i < points.length; i += 2) tiles.set(keyOf(i), null);
  await Promise.all(
    [...tiles.keys()].map(async (key) => {
      const [x, y] = key.split("/").map(Number);
      tiles.set(key, await levelTile(LEVEL, x, y));
    }),
  );
  for (let i = 0; i < points.length; i += 2) {
    const heights = tiles.get(keyOf(i));
    const u = ((points[i] + 180) / DEGREES % 1) * CELLS;
    const v = (1 - (((90 - points[i + 1]) / DEGREES) % 1)) * CELLS;
    const [a, b] = [Math.min(CELLS - 1, Math.floor(u)), Math.min(CELLS - 1, Math.floor(v))];
    const [s, t] = [u - a, v - b];
    const at = b * NODES + a;
    out[i / 2] = heights
      ? (heights[at] * (1 - s) + heights[at + 1] * s) * (1 - t) + (heights[at + NODES] * (1 - s) + heights[at + NODES + 1] * s) * t
      : NaN;
  }
  return out;
}

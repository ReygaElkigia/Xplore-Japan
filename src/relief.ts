import { castleAt, fromStation, latOf, lonOf, lots, MAP, mapTile, type Point, remember, stones, xOf, yOf } from "./map-data";
import { fileFrom } from "./patience";
import { levelPlots } from "./plots";
import { hypot, inside, nearestOn, ramp } from "./shapes";
import { isDeep, LEDGE, SLOPE, watersOf } from "./waters";

/**
 * Levels the roads. In the cities the official terrain has a height only every
 * sixteen metres or so, joined by flat triangles, and single points lie up to two
 * metres off. Streets across it look broken. Here the height of a road becomes a
 * smooth average along it, and the land beside it runs up or down to meet it.
 * For the same reason rivers and moats climb up their banks there. Here they are
 * flat, and lie between steep walls.
 *
 * Works on whole terrain tiles of the finest level the cities have.
 */
export const LEVEL = 15;
/** Cells along each side of such a tile: about two metres each. */
const CELLS = 256;
const NODES = CELLS + 1;
/** Nodes beyond the edges that are looked at too, so that neighbouring tiles meet. */
const EDGE = 40;
const WIDE = NODES + 2 * EDGE;
const DEGREES = 180 / 2 ** LEVEL;
/** Degrees from one node to the next, to the east as well as to the north. */
export const NODE = DEGREES / CELLS;
const TERRAIN = "https://tile.plateauview.mlit.go.jp/terrain";
/** How far along the road heights are averaged, in metres. */
const SMOOTH = 10;
/** How far water lies below the land around it, at least. */
const DEPTH = 1.2;
/** Walls at the water of a town are no higher than this. Above them, the ground goes on in a slope. */
const TALLEST = 5.5;
/** Up to so many metres beside a road at the water, one is as high as on it. */
const BESIDE = 5;

/** Heights at the nodes of a tile: of the ground, and of the streets, which stay level where that goes down to the water below their edge. */
interface Heights {
  ground: Float32Array;
  streets: Float32Array;
}

/** The heights of a tile at evenly spaced nodes, from the south-west corner. Null where there is no tile. */
async function readTile(level: number, x: number, y: number): Promise<Float32Array | null> {
  const found = await fileFrom(`${TERRAIN}/${level}/${x}/${2 ** level - 1 - y}.terrain`, "application/vnd.quantized-mesh,application/octet-stream;q=0.9");
  if (!found) return null;
  const file = new DataView(await found.arrayBuffer());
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
const rawTile = remember(24, async (_, x, y) => {
  const whole = await readTile(LEVEL, x, y);
  if (!whole || fromStation((x + 0.5) * DEGREES - 180, 90 - (y + 0.5) * DEGREES) > 1200) return whole;
  // On Mount Fuji there are finer tiles, which know its terraces.
  const parts = await Promise.all([0, 1, 2, 3].map((i) => readTile(LEVEL + 1, x * 2 + (i % 2), y * 2 + (i < 2 ? 1 : 0)).catch(() => null)));
  const half = CELLS / 2;
  return whole.map((height, at) => {
    const [i, j] = [at % NODES, Math.floor(at / NODES)];
    const [a, b] = [i > half ? 1 : 0, j > half ? 1 : 0];
    return parts[b * 2 + a]?.[(j - b * half) * 2 * NODES + (i - a * half) * 2] || height;
  });
});

/** Weighted average of what lies around each node, and the sum of the weights. */
function blur(values: Float32Array, weights: Float32Array, reachX: number, reachY: number): { mean: Float32Array; sum: Float32Array } {
  const weighed = new Float32Array(values.length);
  for (let i = 0; i < weighed.length; i++) weighed[i] = weights[i] ? values[i] * weights[i] : 0;
  const [mean, sum] = [gather(weighed, reachX, reachY), gather(weights, reachX, reachY)];
  for (let i = 0; i < mean.length; i++) mean[i] = sum[i] > 1e-6 ? mean[i] / sum[i] : NaN;
  return { mean, sum };
}
/** How much something counts, by how many cells it is away. */
const sharesFor = (reach: number) => Float64Array.from({ length: Math.min(EDGE / 2, Math.ceil(reach * 2.2)) + 1 }, (_, k) => Math.exp((-k * k) / (2 * reach * reach)));
/** Adds up what lies around each node, the less the further away: along the rows, and then along the columns. */
function gather(of: Float32Array, reachX: number, reachY: number): Float32Array {
  const [along, upward] = [sharesFor(reachX), sharesFor(reachY)];
  const [left, below] = [along.length - 1, upward.length - 1];
  // There is nothing beyond the edges.
  const line = new Float64Array(WIDE + 2 * left);
  const across = new Float32Array((WIDE + 2 * below) * WIDE);
  for (let j = 0; j < WIDE; j++) {
    line.set(of.subarray(j * WIDE, (j + 1) * WIDE), left);
    for (let i = 0; i < WIDE; i++) {
      let sum = line[left + i];
      for (let k = 1; k <= left; k++) sum += (line[left + i - k] + line[left + i + k]) * along[k];
      across[(below + j) * WIDE + i] = sum;
    }
  }
  const out = new Float32Array(of.length);
  const row = new Float64Array(WIDE);
  for (let j = 0; j < WIDE; j++) {
    const middle = (below + j) * WIDE;
    row.set(across.subarray(middle, middle + WIDE));
    // Row by row here too, as the numbers lie in the memory like that.
    for (let k = 1; k <= below; k++) {
      const [up, down, share] = [middle - k * WIDE, middle + k * WIDE, upward[k]];
      for (let i = 0; i < WIDE; i++) row[i] += (across[up + i] + across[down + i]) * share;
    }
    out.set(row, j * WIDE);
  }
  return out;
}

const SIDES = [1, -1, WIDE, -WIDE];
const AROUND = [...SIDES, WIDE + 1, WIDE - 1, 1 - WIDE, -WIDE - 1];
/** The nodes that are marked, without the outermost ones. */
function listOf(marked: ArrayLike<number>): number[] {
  const list: number[] = [];
  for (let j = 1; j < WIDE - 1; j++) for (let i = 1; i < WIDE - 1; i++) if (marked[j * WIDE + i]) list.push(j * WIDE + i);
  return list;
}
/** Gives each node the lowest (`s` = 1) or highest (`s` = -1) value within so many steps over marked nodes. */
function spread(values: Float32Array, marked: ArrayLike<number>, list: number[], steps: number, s: 1 | -1): Float32Array {
  for (let step = 0; step < steps; step++) {
    const next = values.slice();
    for (const at of list) for (const side of step % 2 ? AROUND : SIDES) if (marked[at + side] && (values[at + side] - next[at]) * s < 0) next[at] = values[at + side];
    values = next;
  }
  return values;
}
/** Evens out the values of marked nodes among each other. */
function even(values: Float32Array, marked: ArrayLike<number>, list: number[], steps: number): Float32Array {
  for (let step = 0; step < steps; step++) {
    const next = values.slice();
    for (const at of list) {
      let [sum, count] = [values[at], 1];
      for (const side of SIDES)
        if (marked[at + side]) {
          sum += values[at + side];
          count++;
        }
      next[at] = sum / count;
    }
    values = next;
  }
  return values;
}
/** Hands the values of marked nodes on to those next to them. */
function reachOut(values: Float32Array, marked: Uint8Array, steps: number): void {
  /** 1 for nodes with a value, and 2 for the others at the outer edge, which get none. */
  const state = marked.slice();
  for (let i = 0; i < WIDE; i++) for (const at of [i, (WIDE - 1) * WIDE + i, i * WIDE, i * WIDE + WIDE - 1]) state[at] ||= 2;
  let last: number[] = [];
  for (let at = 0; at < marked.length; at++) if (marked[at]) last.push(at);
  for (let step = 0; step < steps; step++) {
    const next: number[] = [];
    for (const at of last)
      for (const side of AROUND)
        if (state[at + side] === 0) {
          state[at + side] = 3;
          next.push(at + side);
        }
    const means = next.map((at) => {
      let [sum, count] = [0, 0];
      for (const side of AROUND)
        if (state[at + side] === 1) {
          sum += values[at + side];
          count++;
        }
      return sum / count;
    });
    next.forEach((at, i) => {
      values[at] = means[i];
      state[at] = 1;
    });
    last = next;
  }
}

async function levelled(x: number, y: number): Promise<Heights | null> {
  const [west, south] = [x * DEGREES - 180, 90 - (y + 1) * DEGREES];
  // Metres per cell.
  const cellX = (DEGREES / CELLS) * 111_320 * Math.cos(((south + DEGREES / 2) * Math.PI) / 180);
  const cellY = (DEGREES / CELLS) * 110_950;
  const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [dx, dy]));
  const margin = EDGE / CELLS + 0.06;
  const maps: ReturnType<typeof mapTile>[] = [];
  const names: [number, number][] = [];
  const [mx0, mx1] = [xOf(west - margin * DEGREES), xOf(west + (1 + margin) * DEGREES)].map(Math.floor);
  const [my0, my1] = [yOf(south + (1 + margin) * DEGREES), yOf(south - margin * DEGREES)].map(Math.floor);
  for (let mx = mx0; mx <= mx1; mx++) for (let my = my0; my <= my1; my++) names.push([mx, my]);
  for (const [mx, my] of names) maps.push(mapTile(MAP, mx, my));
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
  const place = ([px, py]: Point): Point => [(lonOf(px) - west) / (DEGREES / CELLS) + EDGE, (latOf(py) - south) / (DEGREES / CELLS) + EDGE];
  /** Goes through all nodes near a line, and tells how many metres they are from it. */
  const beside = (a: Point, b: Point, reach: number, each: (at: number, far: number) => void) => {
    const [reachX, reachY] = [reach / cellX, reach / cellY];
    const [x0, x1] = [Math.max(0, Math.ceil(Math.min(a[0], b[0]) - reachX)), Math.min(WIDE - 1, Math.floor(Math.max(a[0], b[0]) + reachX))];
    const [y0, y1] = [Math.max(0, Math.ceil(Math.min(a[1], b[1]) - reachY)), Math.min(WIDE - 1, Math.floor(Math.max(a[1], b[1]) + reachY))];
    const [dx, dy] = [(b[0] - a[0]) * cellX, (b[1] - a[1]) * cellY];
    const length = dx * dx + dy * dy || 1;
    for (let j = y0; j <= y1; j++)
      for (let i = x0; i <= x1; i++) {
        const [ex, ey] = [(i - a[0]) * cellX, (j - a[1]) * cellY];
        const t = Math.min(1, Math.max(0, (ex * dx + ey * dy) / length));
        each(j * WIDE + i, hypot(ex - dx * t, ey - dy * t));
      }
  };
  const mark = (a: Point, b: Point, half: number) => beside(a, b, half + 5, (at, far) => (away[at] = Math.min(away[at], far - half)));
  /** Whatever lies on the ground itself. */
  const flat = tiles.map(({ roads }) => roads.filter(({ kind, deck }) => kind !== "stairs" && kind !== "bridge" && !deck));
  for (const { points, width } of flat.flat()) {
    const spots = points.map(place);
    for (let i = 1; i < spots.length; i++) mark(spots[i - 1], spots[i], width / 2);
  }
  for (const { corners } of stones) {
    // The stone floors are long rectangles: their middle line will do.
    const [a, b, c, d] = corners.map(place);
    const half = (p: Point, q: Point) => hypot((p[0] - q[0]) * cellX, (p[1] - q[1]) * cellY) / 2;
    mark([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2], half(a, b));
  }
  /** Where a node is, in degrees. */
  const spotOf = (at: number): [lon: number, lat: number] => [west + ((at % WIDE) - EDGE) * (DEGREES / CELLS), south + (Math.floor(at / WIDE) - EDGE) * (DEGREES / CELLS)];
  /** Metres from the edge of the nearest square or car park, below 0 on it, and the height that has. */
  const [off, level] = [new Float32Array(WIDE * WIDE).fill(99), new Float32Array(WIDE * WIDE)];
  for (const lot of lots) {
    const ring = lot.ring.map(place).map(([i, j]): Point => [i * cellX, j * cellY]);
    const [xs, ys] = [ring.map(([x]) => x / cellX), ring.map(([, y]) => y / cellY)];
    for (let j = Math.max(0, Math.floor(Math.min(...ys)) - 4); j <= Math.min(WIDE - 1, Math.max(...ys) + 4); j++)
      for (let i = Math.max(0, Math.floor(Math.min(...xs)) - 4); i <= Math.min(WIDE - 1, Math.max(...xs) + 4); i++) {
        const far = nearestOn([...ring, ring[0]], i * cellX, j * cellY).far * (inside(ring, i * cellX, j * cellY) ? -1 : 1);
        const at = j * WIDE + i;
        if (far >= off[at]) continue;
        off[at] = far;
        level[at] = lot.level(...spotOf(at));
      }
  }
  // Roads that lead there end at the same height.
  off.forEach((far, at) => {
    if (far > 0) return;
    land[at] = level[at];
    away[at] = Math.min(away[at], far);
  });

  const known = land.map((h) => (Number.isNaN(h) ? 0 : 1));
  /** Numbers of the houses on the nodes, from 1 on. */
  const houses = new Uint16Array(WIDE * WIDE);
  const tall = [false];
  for (const { buildings } of tiles)
    for (const { ring, size } of buildings) {
      const spots = ring.map(place);
      if (spots.some(([i, j]) => i > 0 && i < WIDE && j > 0 && j < WIDE)) flood([spots], houses, tall.push(size > 0) - 1);
    }
  // Which nodes have water, and how many metres each is from the shore.
  const wet = new Uint8Array(WIDE * WIDE);
  const shore = new Float32Array(WIDE * WIDE).fill(99);
  tiles.forEach((tile, n) => {
    for (const water of watersOf(tile, ...names[n])) {
      if (!isDeep(water)) continue;
      flood(water.rings.map((ring) => ring.map(place)), wet, 1);
      for (const line of water.shore) line.map(place).forEach((b, i, all) => i && beside(all[i - 1], b, 17, (at, far) => (shore[at] = Math.min(shore[at], far))));
    }
  });
  /** Metres from the nearest road whose ground stays up at the water, and from one that crosses it. Paths along the shore are part of the quay. */
  const [kept, dam] = [new Float32Array(WIDE * WIDE).fill(99), new Float32Array(WIDE * WIDE).fill(99)];
  const waters = listOf(wet);
  /** Where bridges of ours begin, some of them a little beyond the shore. */
  const heads = tiles.flatMap(({ roads }) => roads.filter(({ deck }) => deck).flatMap(({ points }) => [points[0], points.at(-1)!].map(place)));
  if (waters.length)
    for (const { points, width, kind } of flat.flat()) {
      const spots = points.map(place);
      const crosses = spots.some((b, i) => {
        const [a, parts] = [spots[i - 1] ?? b, 8];
        for (let n = 1; n <= parts; n++) {
          const [x, y] = [a[0] + ((b[0] - a[0]) * n) / parts, a[1] + ((b[1] - a[1]) * n) / parts].map(Math.round);
          if (x >= 0 && y >= 0 && x < WIDE && y < WIDE && wet[y * WIDE + x] && !heads.some(([u, v]) => hypot((u - x) * cellX, (v - y) * cellY) < 6)) return true;
        }
      });
      if (!crosses && kind !== "road") continue;
      for (let i = 1; i < spots.length; i++)
        beside(spots[i - 1], spots[i], width / 2 + BESIDE, (at, far) => {
          kept[at] = Math.min(kept[at], far - width / 2);
          if (crosses) dam[at] = Math.min(dam[at], far - width / 2);
        });
    }
  // The round end of a wide street can reach into the water. There it does not tell how high the street is.
  const roads = away.map((d, i) => (d < 0.6 && !(wet[i] && dam[i] > 0.6) ? known[i] : 0));
  const first = blur(land, roads, SMOOTH / cellX, SMOOTH / cellY);
  // Then once more with less trust in points that stick out.
  const steady = roads.map((w, i) => (w ? Math.exp(-(((land[i] - first.mean[i]) / 0.6) ** 2)) + 0.02 : 0));
  const road = blur(land, steady, SMOOTH / cellX, SMOOTH / cellY);

  /** Metres from the nearest railway, whose cuttings and banks stay. */
  const track = new Float32Array(WIDE * WIDE).fill(99);
  for (const { points } of tiles.flatMap(({ rails }) => rails)) points.map(place).forEach((b, i, all) => i && beside(all[i - 1], b, 12, (at, far) => (track[at] = Math.min(track[at], far))));
  // Stairs climb by themselves.
  const climbing = new Uint8Array(WIDE * WIDE);
  for (const { points, width } of tiles.flatMap(({ roads }) => roads.filter(({ kind }) => kind === "stairs"))) points.map(place).forEach((b, i, all) => i && beside(all[i - 1], b, width / 2, (at) => (climbing[at] = 1)));
  const climb = climbing.includes(1) ? blur(land, known, 5 / cellX, 5 / cellY).mean : land;
  const built = blur(Float32Array.from(houses, Math.sign), known, 12 / cellX, 12 / cellY).mean;
  const castle = castleAt(west + DEGREES / 2, south + DEGREES / 2, 600);
  /** From 0 to 1, how much the land at a node may change. */
  const loose = known.map((k, at) => (k && !wet[at] && !(castle && castleAt(...spotOf(at))) ? ramp(5, 12, track[at]) : 0));
  levelPlots(land, {
    wide: WIDE,
    cellX,
    cellY,
    houses,
    tall,
    streets: land.map((_, at) => (roads[at] ? road.mean[at] : climbing[at] ? climb[at] : NaN)),
    town: built.map((share, at) => ramp(0.08, 0.2, share) * loose[at]),
    free: loose.map((much, at) => much * ramp(10, 17, shore[at])),
  });
  const soft = blur(land, known, 5 / cellX, 5 / cellY);
  const bank = waters.length ? banks(land, known, wet, waters, shore, cellX, cellY) : undefined;
  /** Metres from the nearest house at the water. The land below houses stays. */
  const house = new Float32Array(bank ? WIDE * WIDE : 0).fill(99);
  if (bank)
    for (const { buildings } of tiles)
      for (const { ring } of buildings) {
        const spots = ring.map(place);
        if (!spots.some(([i, j]) => i > 0 && i < WIDE - 1 && j > 0 && j < WIDE - 1 && shore[Math.round(j) * WIDE + Math.round(i)] < 12)) continue;
        spots.forEach((a, k) => beside(a, spots[(k + 1) % spots.length], 2, (at, far) => (house[at] = Math.min(house[at], far))));
        flood([spots], house, 0);
      }
  const top = new Float32Array(WIDE * WIDE);
  for (let at = 0; at < top.length; at++) {
    // Small bumps in open ground go as well; walls and banks stay.
    const bump = Math.abs(land[at] - soft.mean[at]);
    let h = soft.mean[at] + (land[at] - soft.mean[at]) * ramp(0.35, 1, bump);
    // Banks go up to the wall at the water, those of castles all the way.
    if (bank && !wet[at] && shore[at] < 17)
      h += castleAt(...spotOf(at)) ? Math.max(0, bank.high[at] - h) * (1 - ramp(9, 16, shore[at])) : Math.min(0.8, Math.max(0, bank.mean[at] - h)) * (1 - ramp(4, 9, shore[at]));
    if (road.sum[at] > 0.02 && away[at] < 5) h += (road.mean[at] - h) * (1 - ramp(0.6, 5, away[at]));
    if (off[at] < 3) h += (level[at] - h) * (1 - ramp(0.5, 3, off[at]));
    top[at] = h;
  }
  const streets = top.slice();
  if (bank) {
    reachOut(bank.water, wet, 8);
    for (let at = 0; at < top.length; at++) {
      const under = bank.water[at];
      if ((!wet[at] && shore[at] >= 17) || !Number.isFinite(under) || Number.isNaN(top[at])) continue;
      const onRoad = road.sum[at] > 0.02;
      if (wet[at]) {
        // Water is flat, but some roads cross it on a dam.
        top[at] = under + (onRoad ? (road.mean[at] - under) * (1 - ramp(0, 1.2, dam[at])) : 0);
        continue;
      }
      const held = Math.max(onRoad ? 1 - ramp(0.6, 2.4, kept[at]) : 0, 1 - ramp(0.3, 1.5, house[at]));
      const most = under + TALLEST + Math.max(0, shore[at] - LEDGE - SLOPE.least - 3.5);
      if (top[at] > most && !castleAt(...spotOf(at))) top[at] = most + (top[at] - most) * held;
      if (shore[at] > LEDGE + SLOPE.most) continue;
      // A wall is steep, but not narrower than the cells of the grid, or its edge would be jagged.
      const wide = Math.min(SLOPE.most, Math.max(SLOPE.least, (top[at] - under) * 0.32));
      top[at] = under + (top[at] - under) * Math.max(held, Math.min(1, Math.max(0, (shore[at] - LEDGE) / wide)));
    }
    streets.forEach((before, at) => {
      const lowered = wet[at] || top[at] < before;
      streets[at] = lowered && kept[at] < BESIDE && road.sum[at] > 0.02 ? Math.max(top[at], road.mean[at]) : top[at];
    });
  }

  /** Without what lies beyond the edges of the tile. */
  const trimmed = (all: Float32Array) => new Float32Array(NODES * NODES).map((_, at) => all[(Math.floor(at / NODES) + EDGE) * WIDE + (at % NODES) + EDGE]);
  return { ground: trimmed(top), streets: trimmed(streets) };
}

/** Gives all nodes inside of some rings the same value. */
function flood(rings: Point[][], values: Uint8Array | Uint16Array | Float32Array, value: number): void {
  const rows = rings.flatMap((ring) => ring.map(([, j]) => j));
  for (let j = Math.max(0, Math.ceil(Math.min(...rows))); j <= Math.min(WIDE - 1, Math.max(...rows)); j++) {
    const cuts: number[] = [];
    for (const ring of rings)
      ring.forEach(([ax, ay], k) => {
        const [bx, by] = ring[(k + 1) % ring.length];
        if (ay > j !== by > j) cuts.push(ax + ((bx - ax) * (j - ay)) / (by - ay));
      });
    cuts.sort((a, b) => a - b);
    for (let k = 1; k < cuts.length; k += 2) for (let i = Math.max(0, Math.ceil(cuts[k - 1])); i <= Math.min(WIDE - 1, cuts[k]); i++) values[j * WIDE + i] = value;
  }
}

/** How high water stands, and the land around it: on average, and at its highest spot nearby. */
function banks(land: Float32Array, known: Float32Array, wet: Uint8Array, waters: number[], shore: Float32Array, cellX: number, cellY: number) {
  const dry = known.map((k, at) => (k && !wet[at] ? ramp(1, 6, shore[at]) + 0.01 : 0));
  const { mean, sum } = blur(land, dry, 8 / cellX, 8 / cellY);
  // The official heights of a river come from its banks and bridges as well, so the lowest one nearby is the right one.
  const start = land.map((h, at) => (wet[at] && known[at] ? Math.min(h, sum[at] > 0.02 ? mean[at] - DEPTH : Infinity) : Infinity));
  const open = wet.map((w, at) => (w && known[at] ? 1 : 0));
  const water = even(spread(start, open, waters.filter((at) => open[at]), 10, 1), open, waters.filter((at) => open[at]), 30);
  const beside = listOf(dry.map((d, at) => (d && shore[at] < 17 ? 1 : 0)));
  const high = even(spread(land.slice(), dry, beside, 7, -1), dry, beside, 4);
  return { mean, water, high };
}
const levelTile = remember(16, (_, x, y) => levelled(x, y));

/** Heights for a terrain tile of a finer level: `size` by `size` nodes, row by row from the north-west. */
export async function tileHeights(x: number, y: number, level: number, size: number): Promise<Float32Array | null> {
  const parts = 2 ** (level - LEVEL);
  const heights = (await levelTile(LEVEL, Math.floor(x / parts), Math.floor(y / parts)))?.ground;
  if (!heights) return null;
  const step = CELLS / parts / (size - 1);
  const [left, top] = [((x % parts) * CELLS) / parts, CELLS - ((y % parts) * CELLS) / parts];
  const out = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) out[j * size + i] = heights[(top - j * step) * NODES + left + i * step];
  // Without all of its heights, a tile can not be drawn at all.
  return out.some(Number.isNaN) ? null : out;
}

/** Height of the ground at any point, or that of the `streets`, or NaN. Loads the tiles it needs. */
export const groundAt = (points: Float64Array, streets = false): Promise<Float32Array> =>
  heightsAt(points, async (x, y) => (await levelTile(LEVEL, x, y))?.[streets ? "streets" : "ground"]);
/** The same with all bumps of the official map, which takes much less time. */
export const roughlyAt = (points: Float64Array): Promise<Float32Array> => heightsAt(points, async (x, y) => (await rawTile(LEVEL, x, y)) ?? undefined);

async function heightsAt(points: Float64Array, tile: (x: number, y: number) => Promise<Float32Array | undefined>): Promise<Float32Array> {
  const out = new Float32Array(points.length / 2);
  const tiles = new Map<number, Float32Array | undefined>();
  const keyOf = (i: number) => Math.floor((points[i] + 180) / DEGREES) * 2 ** LEVEL + Math.floor((90 - points[i + 1]) / DEGREES);
  for (let i = 0; i < points.length; i += 2) tiles.set(keyOf(i), undefined);
  await Promise.all([...tiles.keys()].map(async (key) => tiles.set(key, await tile(Math.floor(key / 2 ** LEVEL), key % 2 ** LEVEL))));
  for (let i = 0; i < points.length; i += 2) {
    const heights = tiles.get(keyOf(i));
    const u = ((points[i] + 180) / DEGREES % 1) * CELLS;
    const v = (1 - (((90 - points[i + 1]) / DEGREES) % 1)) * CELLS;
    out[i / 2] = heights ? between(heights, NODES, u, v) : NaN;
  }
  return out;
}

/** The height at a spot between nodes that are given row by row from the south-west, `wide` in each. */
export function between(heights: Float32Array, wide: number, u: number, v: number): number {
  const [a, b] = [Math.min(wide - 2, Math.floor(u)), Math.min(heights.length / wide - 2, Math.floor(v))];
  const [s, t] = [u - a, v - b];
  const at = b * wide + a;
  // Two triangles, as Cesium draws them. They meet in a line that runs north-east.
  const [low, high] = [heights[at], heights[at + wide + 1]];
  const side = heights[t > s ? at + wide : at + 1];
  return low + (side - low) * Math.max(s, t) + (high - side) * Math.min(s, t);
}

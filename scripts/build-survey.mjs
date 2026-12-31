// Builds what the app knows from the official survey of the streets around the famous places
// (PLATEAU, street furniture in the highest detail):
//   public/data/markings     the lines, arrows, words and crossings that are really painted there
//   public/data/things.json  where the ways down to the subway, phone boxes, post boxes and bus stops stand
//
// The city files hold the paint as finely cut photos that shimmer from the pavement, and the
// things as grey shapes. This keeps outlines and places only, so that the app can paint and build
// them itself. Needs packages that the app does not:
//   npm install --no-save draco3d earcut sharp && node scripts/build-survey.mjs
import { mkdir, writeFile } from "node:fs/promises";
import draco3d from "draco3d";
import earcut from "earcut";
import sharp from "sharp";
import { filesNear, forAll, get, metresPerDegree, numbersOf, readCatalog, readPlaces, toLonLat, unpack } from "./plateau.mjs";

/** How far around a place, in metres. */
const RADIUS = 400;
const PAINT = new Set(["車線境界線", "規制標示", "横断歩道", "区画線", "車道中央線", "停止線", "車道外側線", "道路標示", "指示標示"]);
/** Things to keep, with how far apart in metres the pieces of one may be. */
const THINGS = { 地下出入口: 0.5, 電話ボックス: 0.1, 郵便ポスト: 0.1, 停留所: 0.5, 立像: 0.3, 灯ろう: 0.3, 料金徴収施設: 0.1 };
/** Outlines may be off by this much, in centimetres. */
const TOLERANCE = 2;

const decoder = await draco3d.createDecoderModule({});

/** Triangles of everything in one file that is painted or worth keeping, in longitude, latitude and height. */
async function readTile(url) {
  const file = unpack(await get(url));
  const { gltf, view, facts, center } = file;
  const uses = facts.map((known) => known["frn:function"]);
  if (!uses.some((u) => PAINT.has(u) || u in THINGS)) return [];
  const out = [];
  for (const { primitives } of gltf.meshes)
    for (const primitive of primitives) {
      const numbers = numbersOf(primitive, file, decoder);
      if (!numbers) continue;
      const { points, ids, uvs, faces } = numbers;
      const { baseColorTexture, baseColorFactor = [1, 1, 1] } = gltf.materials?.[primitive.material]?.pbrMetallicRoughness ?? {};
      const texture = gltf.textures?.[baseColorTexture?.index];
      let image;
      const things = new Map();
      for (let f = 0; f < faces.length; f += 3) {
        const corners = [faces[f], faces[f + 1], faces[f + 2]];
        const id = ids[corners[0]];
        const use = uses[id];
        if (!PAINT.has(use) && !(use in THINGS)) continue;
        const thing = things.get(id) ?? { use, triangles: [], color: [0, 0, 0] };
        things.set(id, thing);
        // Files store y as up; the Earth has z there.
        thing.triangles.push(corners.map((i) => toLonLat(points[i * 3] + center[0], -points[i * 3 + 2] + center[1], points[i * 3 + 1] + center[2])));
        if (!PAINT.has(use)) continue;
        image ??= texture
          ? await sharp(view(gltf.images[texture.extensions?.EXT_texture_webp?.source ?? texture.source].bufferView)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
          : { data: baseColorFactor.slice(0, 3).map((c) => c * 255), info: { width: 1, height: 1, channels: 3 } };
        const { data: pixels, info } = image;
        const [u, v] = [0, 1].map((k) => corners.reduce((sum, i) => sum + uvs[i * 2 + k], 0) / 3);
        const pixel = (Math.min(info.height - 1, Math.max(0, Math.floor(v * info.height))) * info.width + Math.min(info.width - 1, Math.max(0, Math.floor(u * info.width)))) * info.channels;
        for (const k of [0, 1, 2]) thing.color[k] += pixels[pixel + k];
      }
      for (const { use, triangles, color } of things.values()) out.push({ use, triangles, color: color.map((c) => c / triangles.length) });
    }
  return out;
}

/** Leaves out points of a ring that lie on the line between others. */
function simplify(ring) {
  const keep = (from, to) => {
    const [ax, ay] = ring[from];
    const [bx, by] = ring[to % ring.length];
    const l = Math.hypot(bx - ax, by - ay);
    let [most, at] = [TOLERANCE, -1];
    for (let i = from + 1; i < to; i++) {
      const [x, y] = ring[i];
      const d = l ? Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / l : Math.hypot(x - ax, y - ay);
      if (d > most) [most, at] = [d, i];
    }
    return at < 0 ? [] : [...keep(from, at), at, ...keep(at, to)];
  };
  let far = 0;
  ring.forEach(([x, y], i) => {
    if (Math.hypot(x - ring[0][0], y - ring[0][1]) > Math.hypot(ring[far][0] - ring[0][0], ring[far][1] - ring[0][1])) far = i;
  });
  return [0, ...keep(0, far), far, ...keep(far, ring.length)].map((i) => ring[i]);
}
const areaOf = (ring) => ring.reduce((sum, [x, y], i) => sum + x * ring[(i + 1) % ring.length][1] - y * ring[(i + 1) % ring.length][0], 0) / 2;
const within = ([x, y], ring) => ring.reduce((odd, [ax, ay], i) => { const [bx, by] = ring[(i + 1) % ring.length]; return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd; }, false);

/** The outlines of one painted thing as few triangles, in whole centimetres. */
function redraw(triangles) {
  const points = [];
  const known = new Map();
  const point = ([x, y]) => {
    const key = `${x},${y}`;
    if (!known.has(key)) known.set(key, points.push([x, y]) - 1);
    return known.get(key);
  };
  // Edges that belong to one triangle only are the outline.
  const next = new Map();
  for (const t of triangles) {
    let [a, b, c] = t.map(point);
    if (a === b || b === c || a === c) continue;
    if (areaOf(t) < 0) [b, c] = [c, b];
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const back = next.get(q);
      if (back?.has(p)) back.delete(p);
      else {
        if (!next.has(p)) next.set(p, new Set());
        next.get(p).add(q);
      }
    }
  }
  const rings = [];
  for (const [first, ways] of next)
    while (ways.size) {
      const ring = [];
      let at = first;
      for (let guard = 0; guard < 20_000; guard++) {
        const way = next.get(at);
        if (!way?.size) break;
        const [to] = way;
        way.delete(to);
        ring.push(points[at]);
        at = to;
        if (at === first) break;
      }
      if (at === first && ring.length > 2) rings.push(simplify(ring));
    }
  const solid = rings.filter((r) => r.length > 2 && areaOf(r) > 60);
  const holes = rings.filter((r) => r.length > 2 && areaOf(r) < -60);
  const out = { points: [], corners: [] };
  for (const ring of solid) {
    const own = holes.filter((h) => within(h[0], ring) && !solid.some((s) => s !== ring && areaOf(s) < areaOf(ring) && within(h[0], s)));
    const all = [ring, ...own];
    const first = out.points.length;
    const starts = [];
    for (const r of all) {
      if (r !== ring) starts.push(out.points.length - first);
      out.points.push(...r);
    }
    out.corners.push(...earcut(out.points.slice(first).flat(), starts).map((i) => i + first));
  }
  return out;
}

/** Puts the pieces of each thing together. All in metres from the place. */
function gather(pieces) {
  const boxes = pieces.map(({ use, triangles }) => {
    const [x, y] = [0, 1].map((k) => triangles.flat().map((p) => p[k]));
    return { use, triangles, west: Math.min(...x), east: Math.max(...x), south: Math.min(...y), north: Math.max(...y) };
  });
  const groups = [];
  for (const box of boxes) {
    const gap = THINGS[box.use];
    const own = groups.filter((group) => group.some((o) => o.use === box.use && o.west - gap < box.east && box.west - gap < o.east && o.south - gap < box.north && box.south - gap < o.north));
    for (const other of own) groups.splice(groups.indexOf(other), 1);
    groups.push([box, ...own.flat()]);
  }
  return groups.map((group) => ({ use: group[0].use, triangles: group.flatMap(({ triangles }) => triangles) }));
}

/** The smallest box around a thing: its middle, how long and wide it is, and which way it runs, in radians. */
function boxAround(triangles) {
  const points = triangles.flat();
  let best;
  for (let degrees = 0; degrees < 180; degrees++) {
    const turn = (degrees * Math.PI) / 180;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const [along, across] = [points.map(([x, y]) => x * c + y * s), points.map(([x, y]) => y * c - x * s)].map((list) => [Math.min(...list), Math.max(...list)]);
    const [long, wide] = [along[1] - along[0], across[1] - across[0]];
    if (long + 0.01 < wide || (best && best.long * best.wide <= long * wide)) continue;
    const [u, v] = [(along[0] + along[1]) / 2, (across[0] + across[1]) / 2];
    best = { x: u * c - v * s, y: u * s + v * c, long, wide, turn };
  }
  const heights = points.map((p) => p[2]);
  return { ...best, low: Math.min(...heights), high: Math.max(...heights) - Math.min(...heights) };
}

/** Whether a wall closes one of the short ends of a way down. */
function isClosed(triangles, { x, y, long, wide, turn, low }, end) {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return triangles.some((t) => {
    const own = t.map(([px, py, pz]) => [((px - x) * c + (py - y) * s) * end, (py - y) * c - (px - x) * s, pz - low]);
    const [along, across, up] = [0, 1, 2].map((k) => own.map((p) => p[k]));
    return Math.min(...along) > long / 2 - 0.7 && Math.min(...across) < wide * 0.15 && Math.max(...across) > -wide * 0.15 && Math.min(...up) < 0.4 && Math.max(...up) > 0.5;
  });
}

const index = [];
const known = {};
await mkdir("public/data/markings", { recursive: true });
const tilesets = (await readCatalog((d) => d.type_en === "frn" && "frn")).filter((d) => d.lod === "3");
const wanted = process.argv.slice(2);
for (const place of (await readPlaces()).filter((p) => !wanted.length || wanted.includes(p.id))) {
  const [perLon, perLat] = metresPerDegree(place.lat);
  const files = await filesNear(tilesets, place, RADIUS);
  if (!files.length) continue;
  // In the order of the files, not of their arrival, so that every run writes the same.
  const read = [];
  await forAll([...files.entries()], 16, async ([i, url]) => (read[i] = await readTile(url)));
  const found = read.flat();
  const local = ([lon, lat, z]) => [(lon - place.lon) * perLon, (lat - place.lat) * perLat, z];

  // ---- Paint. Metres from the place, times fifty. Each thing: colour, height in decimetres, how many points and triangles, and those.
  const numbers = [];
  let [count, corners] = [0, 0];
  for (const { use, triangles, color } of found) {
    if (!PAINT.has(use) || Math.hypot(...local(triangles[0][0]).slice(0, 2)) > RADIUS) continue;
    const drawn = redraw(triangles.map((t) => t.map((p) => local(p).slice(0, 2).map((v) => Math.round(v * 100)))));
    if (!drawn.corners.length || drawn.points.length > 60_000) continue;
    const heights = triangles.map((t) => t[0][2]).sort((a, b) => a - b);
    const [r, , blue] = color;
    numbers.push(blue < r * 0.72 ? 1 : 0, Math.round(heights[heights.length >> 1] * 10), drawn.points.length, drawn.corners.length / 3);
    for (const [a, b] of drawn.points) numbers.push(Math.round(a / 2), Math.round(b / 2));
    numbers.push(...drawn.corners);
    count++;
    corners += drawn.corners.length / 3;
  }

  // ---- Things: what it is, longitude, latitude, which way it runs in degrees, and how long, wide and high it is.
  const things = [];
  for (const { use, triangles } of gather(found.filter(({ use }) => use in THINGS).map(({ use, triangles }) => ({ use, triangles: triangles.map((t) => t.map(local)) })))) {
    const box = boxAround(triangles);
    const { x, y, long, wide, high } = box;
    if (Math.hypot(x, y) > RADIUS) continue;
    let what = { 電話ボックス: "phone", 郵便ポスト: "post", 立像: "statue", 灯ろう: "lantern", 料金徴収施設: "meter" }[use];
    if (use === "停留所") what = long > 3 ? "shelter" : high > 1.3 ? "stop" : undefined;
    if (use === "地下出入口" && long > 4 && long < 14 && wide > 1.6 && wide < 6 && high > 1.9) {
      what = "subway";
      // It runs from the end where one goes in.
      if (isClosed(triangles, box, -1) && !isClosed(triangles, box, 1)) box.turn += Math.PI;
    }
    if (what) things.push([what, +(place.lon + x / perLon).toFixed(7), +(place.lat + y / perLat).toFixed(7), Math.round((box.turn * 180) / Math.PI), ...[long, wide, high].map((n) => +n.toFixed(1))]);
  }
  if (things.length) known[place.id] = things.sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);
  console.log(`${place.id}: ${files.length} files, ${things.length} things`);

  // A few leftovers say nothing about the streets.
  if (corners < 200) continue;
  await writeFile(`public/data/markings/${place.id}.bin`, Buffer.from(Int16Array.from(numbers).buffer));
  index.push({ id: place.id, lon: place.lon, lat: place.lat });
  console.log(`  ${count} painted, ${corners} triangles, ${Math.round(numbers.length / 512)} kB`);
}
if (!wanted.length) {
  await writeFile("public/data/markings/index.json", `${JSON.stringify(index)}\n`);
  await writeFile("public/data/things.json", `[\n${Object.values(known).flat().map((t) => JSON.stringify(t)).join(",\n")}\n]\n`);
} else console.log(JSON.stringify(known, null, 0));

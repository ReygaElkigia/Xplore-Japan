// Finds out which small buildings of the city data are ways down to the subway, lifts or bus
// shelters, and writes them to public/data/kiosks.json, so that the app builds those instead of a
// tiny house with a shop in it.
//
// The data does not say what they are. They are told by their size, by standing on a pavement of
// the map, by whether they have walls, and by how far the platforms of a subway are. Needs a package that the app does not:
//   npm install --no-save draco3d && node scripts/find-kiosks.mjs
import { readFile, writeFile } from "node:fs/promises";
import draco3d from "draco3d";
import { createServer } from "vite";
import { filesNear, forAll, get, metresPerDegree, numbersOf, readPlaces, toLonLat, unpack } from "./plateau.mjs";

/** How far around a place, and from the platforms of a subway to the ways down, in metres. */
const RADIUS = 430;
const PLATFORM = 125;
/** How long and wide they have to be at least, in metres. */
const LEAST = { subway: [5, 2], lift: [1.8, 1.8], shelter: [3.6, 1.2] };

// The app reads the map, so that both see the same streets.
const server = await createServer({ server: { port: 5190, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }, cacheDir: "node_modules/.vite-kiosks", logLevel: "error" });
await server.listen();
globalThis.self = { location: { href: new URL("src/map-data.ts", server.resolvedUrls.local[0]).href } };
const { halfOf, latOf, lonOf, MAP, mapTile, metresPerUnit, xOf, yOf } = await server.ssrLoadModule("/src/map-data.ts");
const { nearestOn } = await server.ssrLoadModule("/src/shapes.ts");

const decoder = await draco3d.createDecoderModule({});
const tilesets = JSON.parse(await readFile("public/data/tilesets.json", "utf8")).filter(({ kind }) => kind === "base");
const surveyed = JSON.parse(await readFile("public/data/things.json", "utf8"));

/** Of every building: whether it is only a roof, and whether it is something else for sure. Police boxes are as small, and parts of a house have the floors of all of it. */
const about = new Map();

/** The corners of every building in a file by its name, three for each triangle. */
async function readTile(url) {
  const file = unpack(await get(url));
  file.facts.forEach((known, i) => {
    const floors = known["bldg:storeysAboveGround"];
    about.set(file.names[i], { open: known["bldg:class"] === "普通無壁舎", other: !!known["gml:name"] || /官公庁|住宅/.test(known["bldg:usage"]) || (floors > 1 && floors < 99) });
  });
  const buildings = new Map();
  for (const { primitives } of file.gltf.meshes)
    for (const primitive of primitives) {
      const numbers = numbersOf(primitive, file, decoder);
      if (!numbers) continue;
      const { points, ids, faces } = numbers;
      const [x, y, z] = file.center;
      for (const i of faces) {
        const name = file.names[ids[i]];
        if (!buildings.has(name)) buildings.set(name, []);
        buildings.get(name).push(toLonLat(points[i * 3] + x, -points[i * 3 + 2] + y, points[i * 3 + 1] + z));
      }
    }
  return buildings;
}

/** How far some points reach to the west, south, east and north. */
function squareAround(points) {
  const square = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    square[0] = Math.min(square[0], x);
    square[1] = Math.min(square[1], y);
    square[2] = Math.max(square[2], x);
    square[3] = Math.max(square[3], y);
  }
  return square;
}

/** The walls of a building at some height, as both ends of every piece. */
function wallsAt(points, z) {
  const walls = [];
  for (let i = 0; i < points.length; i += 3) {
    const cut = [];
    for (let k = 0; k < 3; k++) {
      const [a, b] = [points[i + k], points[i + ((k + 1) % 3)]];
      if (a[2] > z === b[2] > z) continue;
      const t = (z - a[2]) / (b[2] - a[2]);
      cut.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    if (cut.length === 2) walls.push(cut);
  }
  return walls;
}

/** The smallest box around some points: its middle, how long and wide it is, and which way it runs, in degrees. */
function boxAround(points) {
  let best;
  for (let turn = 0; turn < 180; turn++) {
    const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
    let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of points) {
      const [a, b] = [x * c + y * s, y * c - x * s];
      [a0, a1, b0, b1] = [Math.min(a0, a), Math.max(a1, a), Math.min(b0, b), Math.max(b1, b)];
    }
    const [long, wide] = [a1 - a0, b1 - b0];
    if (long + 0.01 < wide || (best && best.long * best.wide <= long * wide)) continue;
    const [u, v] = [(a0 + a1) / 2, (b0 + b1) / 2];
    best = { at: [u * c - v * s, u * s + v * c], long, wide, turn };
  }
  return best;
}

/** What a small building on a pavement is. */
function kindOf({ long, wide, high, open, other }, platform) {
  if (other || high < 2 || high > 5) return;
  if (wide < 1.85 || (open && wide < (platform > PLATFORM ? 2.6 : 2.25))) return long > 3.5 && high < 4 ? "shelter" : undefined;
  if (platform > PLATFORM || wide > 5.8) return;
  if (long > 4.6 || (long > 3.7 && long / wide > 1.6)) return "subway";
  return open ? undefined : "lift";
}

const found = [];
const wanted = process.argv.slice(2);
await forAll((await readPlaces()).filter(({ id }) => !wanted.length || wanted.includes(id)), 6, async (place) => {
  const [perLon, perLat] = metresPerDegree(place.lat);
  const local = ([lon, lat, ...height]) => [(lon - place.lon) * perLon, (lat - place.lat) * perLat, ...height];
  const onMap = (points) => points.map(([x, y]) => local([lonOf(x), latOf(y)]));
  const [x, y] = [xOf(place.lon), yOf(place.lat)];
  const reach = RADIUS / metresPerUnit(y);
  const asked = [];
  for (let tx = Math.floor(x - reach); tx <= Math.floor(x + reach); tx++) for (let ty = Math.floor(y - reach); ty <= Math.floor(y + reach); ty++) asked.push(mapTile(MAP, tx, ty));
  const tiles = await Promise.all(asked);
  // Each with the square that it is in.
  const roads = tiles.flatMap(({ roads }) => roads.filter(({ kind, deck }) => kind === "road" && !deck)).map((road) => ({ road, edge: road.width / 2, line: onMap(road.points) })).map((road) => ({ ...road, square: squareAround(road.line) }));
  const platforms = tiles.flatMap((tile) => tile.platforms.map(onMap));
  const corners = tiles.flatMap(({ junctions }) => junctions.filter(({ arms }) => arms.filter(({ road }) => road.width >= 11).length > 2).map(({ at }) => onMap([at])[0]));
  const away = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  const buildings = new Map();
  await forAll(await filesNear(tilesets, place, RADIUS), 6, async (url) => {
    for (const [name, points] of await readTile(url)) buildings.set(name, (buildings.get(name) ?? []).concat(points));
  });
  const own = [];
  for (const [name, all] of buildings) {
    // Most of them are too high, too large or too far away.
    const heights = all.map((p) => p[2]);
    const low = heights.reduce((a, b) => Math.min(a, b));
    const high = heights.reduce((a, b) => Math.max(a, b)) - low;
    if (high > 5) continue;
    const points = all.map(local);
    const [west, south, east, north] = squareAround(points);
    const [u, v] = [(west + east) / 2, (south + north) / 2];
    if (Math.max(east - west, north - south) > 18 || Math.hypot(u, v) > RADIUS) continue;
    // It stands on the pavement of the nearest road, or on the road itself where that is narrower than the map makes it.
    let near;
    for (const { road, edge, line, square: [w, s, e, n] } of roads) {
      if (u < w - 40 || u > e + 40 || v < s - 40 || v > n + 40) continue;
      const spot = nearestOn(line, u, v);
      if (!near || spot.far - edge < near.far - near.edge) near = { road, edge, ...spot };
    }
    if (!near) continue;
    const { edge, far } = near;
    const half = halfOf(near.road);
    if (edge - half < 2 || far > edge + 1.5) continue;
    let { at, long, wide, turn } = boxAround(points);
    const { open, other } = about.get(name);
    const what = kindOf({ long, wide, high, open, other }, Math.min(...platforms.map((line) => nearestOn(line, ...at).far)));
    // What the survey of the streets knows is only hidden.
    const known = surveyed.some(([kind, lon, lat, , length]) => (kind === "subway" || kind === "shelter") && away(local([lon, lat]), at) < 1.5 + length / 4);
    // Whatever would stand on the roadway of the app is cut off, but some room has to stay.
    const out = [0, 1].map((k) => (at[k] - near.to[k]) / (Math.hypot(at[0] - near.to[0], at[1] - near.to[1]) || 1));
    const beside = Math.abs(out[0] * Math.cos((turn * Math.PI) / 180) + out[1] * Math.sin((turn * Math.PI) / 180)) < 0.7;
    const across = beside ? wide : long;
    const over = half + 0.4 + across / 2 - (at[0] - near.to[0]) * out[0] - (at[1] - near.to[1]) * out[1];
    // A roof alone is no house, whatever it is.
    if (known || (what && over > 6) || (open && !what)) own.push({ name });
    else if (what) {
      if (over > 0) {
        const left = Math.max(Math.min(across, LEAST[what][beside ? 1 : 0]), across - over);
        at = [0, 1].map((k) => at[k] + out[k] * (over - (across - left) / 2));
        if (beside) wide = left;
        else long = left;
      }
      if (what === "subway") {
        // Most stairs lead towards the corner, below which the station is.
        const [corner] = corners.map((p) => [p[0] - at[0], p[1] - at[1]]).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
        if (corner && corner[0] * Math.cos((turn * Math.PI) / 180) + corner[1] * Math.sin((turn * Math.PI) / 180) < 0) turn += 180;
      }
      own.push({ name, what, at, turn, long, wide, low });
    }
  }
  // Around some, there are only pieces of a larger thing. Of these, the largest counts.
  own.sort((a, b) => (b.long ?? 99) * (b.wide ?? 99) - (a.long ?? 99) * (a.wide ?? 99));
  own.forEach((one, i) => {
    if (one.what && own.slice(0, i).some((other) => other.what && away(other.at, one.at) < (other.wide + one.wide) / 2)) delete one.what;
  });
  // Where the wall of a house stands in one of them, only the rest of its width is left. Some are within a house.
  const houses = [...buildings].filter(([name]) => !own.some((one) => one.name === name)).map(([, points]) => points.map(local)).map((points) => ({ points, square: squareAround(points) }));
  for (const one of own) {
    if (!one.what) continue;
    const [c, s] = [Math.cos((one.turn * Math.PI) / 180), Math.sin((one.turn * Math.PI) / 180)];
    let [low, high] = [-one.wide / 2, one.wide / 2];
    /** Spots on walls nearby, seen from its middle. */
    one.walls = [];
    let within = false;
    for (const { points, square: [w, s_, e, n] } of houses) {
      if (one.at[0] < w - 12 || one.at[0] > e + 12 || one.at[1] < s_ - 12 || one.at[1] > n + 12) continue;
      let odd = false;
      for (const [a, b] of wallsAt(points, one.low + 1.2)) {
        if (a[1] > one.at[1] !== b[1] > one.at[1] && one.at[0] < ((b[0] - a[0]) * (one.at[1] - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd;
        const steps = Math.ceil(away(a, b) / 0.2) || 1;
        for (let i = 0; i <= steps; i++) {
          const [x, y] = [0, 1].map((k) => a[k] + ((b[k] - a[k]) * i) / steps - one.at[k]);
          one.walls.push([x * c + y * s, y * c - x * s]);
        }
      }
      within ||= odd;
    }
    for (const [u, v] of one.walls) {
      if (Math.abs(u) > one.long / 2 - 0.2 || v < low + 0.2 || v > high - 0.2) continue;
      if (v > (low + high) / 2) high = v - 0.1;
      else low = v + 0.1;
    }
    if (within || high - low < LEAST[one.what][1] - 0.4) delete one.what;
    const middle = (one.aside = (low + high) / 2);
    one.at = [one.at[0] - s * middle, one.at[1] + c * middle];
    one.wide = high - low;
  }
  // People need some room in front of the stairs. If another one stands there, one goes in from behind.
  const inside = ({ at, turn, long, wide }, [x, y], room) => {
    const [c, s, dx, dy] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180), x - at[0], y - at[1]];
    return Math.abs(dx * c + dy * s) < long / 2 + room && Math.abs(dy * c - dx * s) < wide / 2 + room;
  };
  for (const one of own) {
    if (one.what !== "subway") continue;
    const front = (way) => [one.at[0] + Math.cos((one.turn * Math.PI) / 180) * way * (one.long / 2 + 1.6), one.at[1] + Math.sin((one.turn * Math.PI) / 180) * way * (one.long / 2 + 1.6)];
    const taken = (way) => own.some((other) => other !== one && other.what && inside(other, front(way), 0.8)) || one.walls.some(([u, v]) => u * way > one.long / 2 - 0.2 && u * way < one.long / 2 + 1.8 && Math.abs(v - one.aside) < one.wide / 2 - 0.4);
    if (taken(-1) && taken(1)) delete one.what;
    else if (taken(-1)) one.turn += 180;
  }
  const count = {};
  for (const { name, what = "", at = [0, 0], turn = 0, long = 0, wide = 0 } of own) {
    if (found.some((one) => one.at(-1) === name)) continue;
    count[what || "known"] = (count[what || "known"] ?? 0) + 1;
    found.push(what ? [what, +(place.lon + at[0] / perLon).toFixed(7), +(place.lat + at[1] / perLat).toFixed(7), turn, +long.toFixed(1), +wide.toFixed(1), name] : ["", 0, 0, 0, 0, 0, name]);
  }
  console.log(place.id, buildings.size, JSON.stringify(count));
});
found.sort((a, b) => a.at(-1).localeCompare(b.at(-1)));
const text = `[\n${found.map((one) => JSON.stringify(one)).join(",\n")}\n]\n`;
if (wanted.length) console.log(text);
else await writeFile("public/data/kiosks.json", text);
console.log(`${found.length} in all`);
await server.close();
process.exit(0);

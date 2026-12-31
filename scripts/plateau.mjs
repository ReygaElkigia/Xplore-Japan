// Reads the files of the official PLATEAU data, for the other scripts here.
import { readFile } from "node:fs/promises";

const CATALOG = "https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets";

export const get = async (url) => {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (i > 2) throw err;
    }
  }
};
export const getJson = async (url) => JSON.parse((await get(url)).toString());

// Best = textured first, then highest level of detail, then newest.
const better = (a, b) => Number(b.texture) - Number(a.texture) || Number(b.lod) - Number(a.lod) || b.year - a.year;
/** The best version of each layer of 3D Tiles that every municipality has. `kindOf` names what to compare, or nothing. */
export async function readCatalog(kindOf) {
  const best = new Map();
  for (const d of (await getJson(CATALOG)).datasets) {
    const kind = d.format === "3D Tiles" && d.lod && kindOf(d);
    if (!kind) continue;
    const key = `${d.ward_code ?? d.city_code}|${kind}`;
    if (!best.has(key) || better(d, best.get(key)) < 0) best.set(key, { ...d, kind });
  }
  return [...best.values()];
}

/** Does something for each entry of a list, so many at the same time. */
export async function forAll(list, atOnce, work) {
  const queue = [...list];
  await Promise.all(Array.from({ length: atOnce }, async () => { while (queue.length) await work(queue.pop()); }));
}

/** The famous places of the app. */
export async function readPlaces() {
  const source = await readFile("src/places.ts", "utf8");
  return [...source.matchAll(/id: "([^"]+)".*?lat: ([\d.]+), lon: ([\d.]+)/g)].map(([, id, lat, lon]) => ({ id, lon: +lon, lat: +lat }));
}

export const metresPerDegree = (lat) => {
  const [angle, flat, whole] = [(lat * Math.PI) / 180, 0.00669438, (6_378_137 * Math.PI) / 180];
  const w = 1 - flat * Math.sin(angle) ** 2;
  return [(whole * Math.cos(angle)) / Math.sqrt(w), (whole * (1 - flat)) / w ** 1.5];
};
/** Turns a point counted from the middle of the Earth into longitude and latitude in degrees, and height. */
export const toLonLat = (x, y, z) => {
  const [a, e2, p] = [6378137, 0.00669437999014, Math.hypot(x, y)];
  let [lat, n] = [Math.atan2(z, p * (1 - e2)), a];
  for (let i = 0; i < 6; i++) {
    n = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
    lat = Math.atan2(z + e2 * n * Math.sin(lat), p);
  }
  return [(Math.atan2(y, x) * 180) / Math.PI, (lat * 180) / Math.PI, p / Math.cos(lat) - n];
};

/** West, south, east and north of a bounding volume, in degrees. */
export const boxOf = (volume) => {
  if (volume.region) return volume.region.slice(0, 4).map((r) => (r * 180) / Math.PI);
  if (!volume.box) return null;
  const [cx, cy, cz, ...h] = volume.box;
  const corners = [];
  for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, 1]) corners.push(toLonLat(...[cx, cy, cz].map((c, n) => c + i * h[n] + j * h[n + 3] + k * h[n + 6])));
  const [lon, lat] = [0, 1].map((n) => corners.map((c) => c[n]));
  return [Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat)];
};

/** The finest files of some tilesets within so many metres of a spot. */
export async function filesNear(tilesets, { lon, lat }, metres) {
  const [perLon, perLat] = metresPerDegree(lat);
  const [wide, tall] = [metres / perLon, metres / perLat];
  const near = ([w, s, e, n]) => lon > w - wide && lon < e + wide && lat > s - tall && lat < n + tall;
  const files = [];
  await Promise.all(
    tilesets.map(async ({ url }) => {
      const visit = (tile) => {
        if (!near(boxOf(tile.boundingVolume))) return;
        if (tile.children?.length) tile.children.forEach(visit);
        else if (tile.content) files.push(new URL(tile.content.uri ?? tile.content.url, url).href);
      };
      visit((await getJson(url)).root);
    }),
  );
  return files;
}

/** What a file holds: the glTF, its data, the name of each thing in it and what is known about it, and where the file stands on Earth. */
export function unpack(b) {
  const packed = b.subarray(0, 4).toString() === "b3dm";
  const [ftj, ftb, btj, btb] = packed ? [12, 16, 20, 24].map((o) => b.readUInt32LE(o)) : [0, 0, 0, 0];
  const off = packed ? 28 + ftj + ftb + btj + btb : 0;
  const length = b.readUInt32LE(off + 12);
  const gltf = JSON.parse(b.subarray(off + 20, off + 20 + length).toString());
  const bin = b.subarray(off + 28 + length);
  const view = (i) => bin.subarray(gltf.bufferViews[i].byteOffset ?? 0, (gltf.bufferViews[i].byteOffset ?? 0) + gltf.bufferViews[i].byteLength);
  const table = btj ? JSON.parse(b.subarray(28 + ftj + ftb, 28 + ftj + ftb + btj).toString()) : {};
  const columns = gltf.extensions?.EXT_structural_metadata?.propertyTables?.[0]?.properties ?? {};
  /** The words in one column of the table about all things. */
  const words = (name) => {
    const column = columns[name];
    if (!column) return table[name] ?? [];
    const [values, offsets] = [view(column.values), view(column.stringOffsets)];
    return Array.from({ length: offsets.length / 4 - 1 }, (_, i) => values.subarray(offsets.readUInt32LE(i * 4), offsets.readUInt32LE(i * 4 + 4)).toString());
  };
  /** All that is known about each thing. */
  const facts = words("attributes").map((a) => {
    try {
      return (typeof a === "string" ? JSON.parse(a) : a) ?? {};
    } catch {
      return {};
    }
  });
  const [x, y, z] = gltf.nodes?.[0]?.translation ?? [0, 0, 0];
  const center = gltf.extensions?.CESIUM_RTC?.center ?? (ftj ? JSON.parse(b.subarray(28, 28 + ftj).toString()).RTC_CENTER : undefined) ?? [x, -z, y];
  return { gltf, view, names: words("gml_id"), facts, center };
}

const TYPES = { 5121: ["readUInt8", 1], 5123: ["readUInt16LE", 2], 5125: ["readUInt32LE", 4], 5126: ["readFloatLE", 4] };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/** The numbers of one piece of geometry, packed or not. `decoder` is the module of draco3d. */
export function numbersOf({ attributes, indices, extensions }, { gltf, view }, decoder) {
  const draco = extensions?.KHR_draco_mesh_compression;
  if (draco) {
    const data = view(draco.bufferView);
    const [reader, buffer, mesh, face] = [new decoder.Decoder(), new decoder.DecoderBuffer(), new decoder.Mesh(), new decoder.DracoInt32Array()];
    buffer.Init(new Int8Array(data), data.length);
    if (!reader.DecodeBufferToMesh(buffer, mesh).ok()) return null;
    const read = (id, size) => {
      if (id === undefined) return new Float32Array(mesh.num_points() * size);
      const values = new decoder.DracoFloat32Array();
      reader.GetAttributeFloatForAllPoints(mesh, reader.GetAttributeByUniqueId(mesh, id), values);
      const list = Float32Array.from({ length: mesh.num_points() * size }, (_, i) => values.GetValue(i));
      decoder.destroy(values);
      return list;
    };
    const { POSITION, _BATCHID, _FEATURE_ID_0, TEXCOORD_0 } = draco.attributes;
    const out = { points: read(POSITION, 3), ids: read(_BATCHID ?? _FEATURE_ID_0, 1), uvs: read(TEXCOORD_0, 2), faces: [] };
    for (let f = 0; f < mesh.num_faces(); f++) {
      reader.GetFaceFromMesh(mesh, f, face);
      out.faces.push(face.GetValue(0), face.GetValue(1), face.GetValue(2));
    }
    for (const used of [face, mesh, buffer, reader]) decoder.destroy(used);
    return out;
  }
  const read = (id, size) => {
    if (id === undefined) return new Float32Array(gltf.accessors[attributes.POSITION].count * size);
    const { bufferView, byteOffset = 0, componentType, count, type } = gltf.accessors[id];
    const [data, [how, bytes], parts] = [view(bufferView), TYPES[componentType], SIZES[type]];
    const stride = gltf.bufferViews[bufferView].byteStride ?? bytes * parts;
    return Array.from({ length: count * parts }, (_, i) => data[how](byteOffset + Math.floor(i / parts) * stride + (i % parts) * bytes));
  };
  return { points: read(attributes.POSITION, 3), ids: read(attributes._BATCHID ?? attributes._FEATURE_ID_0, 1), uvs: read(attributes.TEXCOORD_0, 2), faces: read(indices, 1) };
}

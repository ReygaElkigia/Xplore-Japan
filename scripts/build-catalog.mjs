// Builds public/data/tilesets.json from the official PLATEAU data catalogue.
//
// For every municipality it keeps the most detailed textured version of each
// layer and records its bounding box, so the app can stream whatever surrounds
// the player anywhere in Japan. Detailed building sets leave out many buildings,
// so the simple (LOD1) set is kept too, as "base". Roads (tran) are left out:
// they are untextured and clash with the terrain, while the aerial photos draped
// over the terrain already show crossings and lane markings. Re-run with `npm run catalog` when PLATEAU
// publishes new data.
import { mkdir, writeFile } from "node:fs/promises";

const CATALOG = "https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets";
const KINDS = new Set(["bldg", "brid", "frn", "veg"]);

const getJson = async (url, tries = 3) => {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (i >= tries) throw err;
    }
  }
};

const { datasets } = await getJson(CATALOG);

// Best = textured first, then highest level of detail, then newest.
const better = (a, b) =>
  Number(b.texture) - Number(a.texture) || Number(b.lod) - Number(a.lod) || b.year - a.year;

const best = new Map();
for (const d of datasets) {
  if (d.format !== "3D Tiles" || !KINDS.has(d.type_en) || !d.lod) continue;
  // Vegetation is published as separate sub-layers (single trees, plant cover).
  const sub = d.id.match(/_veg_([A-Za-z]+)_/)?.[1] ?? "";
  const kind = d.type_en === "bldg" && d.lod === "1" ? "base" : d.type_en;
  const key = [d.ward_code ?? d.city_code, kind, sub].join("|");
  const current = best.get(key);
  if (!current || better(d, current) < 0) best.set(key, { ...d, kind });
}

const deg = (rad) => +((rad * 180) / Math.PI).toFixed(6);

/** Converts an earth-centred point to [longitude, latitude] in degrees. */
const toLonLat = (x, y, z) => {
  const a = 6378137;
  const e2 = 0.00669437999014;
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - e2));
  for (let i = 0; i < 5; i++) {
    const n = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
    lat = Math.atan2(z + e2 * n * Math.sin(lat), p);
  }
  return [deg(Math.atan2(y, x)), deg(lat)];
};

const bboxOf = (volume) => {
  if (volume.region) return volume.region.slice(0, 4).map(deg);
  if (volume.box) {
    const [cx, cy, cz, ...h] = volume.box;
    const pts = [];
    for (const i of [-1, 1])
      for (const j of [-1, 1])
        for (const k of [-1, 1])
          pts.push(
            toLonLat(
              cx + i * h[0] + j * h[3] + k * h[6],
              cy + i * h[1] + j * h[4] + k * h[7],
              cz + i * h[2] + j * h[5] + k * h[8],
            ),
          );
    const lon = pts.map((p) => p[0]);
    const lat = pts.map((p) => p[1]);
    return [Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat)];
  }
  return null;
};

/**
 * The error (in metres) at which a tileset hands over to its finest tiles. It
 * ranges from 8 to 300 across datasets, so the app needs it to pick a distance.
 */
const finestError = (root) => {
  const errors = [];
  const visit = (tile) => {
    const children = tile.children ?? [];
    if (children.some((c) => !c.children?.length)) errors.push(tile.geometricError);
    children.forEach(visit);
  };
  visit(root);
  errors.sort((a, b) => a - b);
  return Math.max(1, Math.round(errors[errors.length >> 1] ?? root.geometricError));
};

const queue = [...best.values()];
const total = queue.length;
const out = [];
const failed = [];
await Promise.all(
  Array.from({ length: 12 }, async () => {
    for (let d; (d = queue.pop()); ) {
      try {
        const { root } = await getJson(d.url);
        const bbox = bboxOf(root.boundingVolume);
        if (!bbox) throw new Error("unsupported bounding volume");
        out.push({ id: d.id, kind: d.kind, lod: +d.lod, error: finestError(root), bbox, url: d.url });
      } catch (err) {
        failed.push(`${d.id}: ${err.message}`);
      }
    }
  }),
);

out.sort((a, b) => a.id.localeCompare(b.id));
await mkdir("public/data", { recursive: true });
await writeFile("public/data/tilesets.json", `[\n${out.map((o) => JSON.stringify(o)).join(",\n")}\n]\n`);
console.log(`Wrote ${out.length} of ${total} tilesets.`);
if (failed.length) console.warn(`Skipped ${failed.length}:\n${failed.join("\n")}`);

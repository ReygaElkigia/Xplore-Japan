// Builds public/data/tilesets.json from the official PLATEAU data catalogue.
//
// For every municipality it keeps the most detailed textured version of its buildings and
// bridges and records its bounding box, so the app can stream whatever surrounds the player
// anywhere in Japan. Detailed building sets leave out many buildings, so the simple (LOD1) set
// is kept too, as "base". Roads (tran) are left out: they are untextured and clash with the
// terrain. So are most things in the streets (frn) and all plants (veg): they come without
// photos and take longer to load than the houses, and the app makes better ones itself. Only
// a few sets with photos stay, for the walls of castles. Bridges whose files are far too large
// for a phone are left out as well. Re-run with `npm run catalog` when PLATEAU publishes new data.
import { mkdir, writeFile } from "node:fs/promises";
import { boxOf, filesNear, forAll, get, getJson, readCatalog, unpack } from "./plateau.mjs";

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

/** Bytes. The decks at the station of Sendai come in files of up to 120 MB, all others stay below 25. */
const HEAVIEST = 30_000_000;
const filesOf = (tile, url) => [...(tile.content ? [new URL(tile.content.uri ?? tile.content.url, url)] : []), ...(tile.children ?? []).flatMap((c) => filesOf(c, url))];
const sizeOf = async (url) => +(await fetch(url, { method: "HEAD" })).headers.get("content-length");

const KINDS = new Set(["bldg", "brid", "frn"]);
const sets = (await readCatalog((d) => KINDS.has(d.type_en) && (d.type_en === "bldg" && d.lod === "1" ? "base" : d.type_en))).filter((d) => d.kind !== "frn" || (d.lod === "2" && d.texture));
const out = [];
const failed = [];
await forAll(sets, 12, async (d) => {
  try {
    const { root } = await getJson(d.url);
    const bbox = boxOf(root.boundingVolume)?.map((n) => +n.toFixed(6));
    if (!bbox) throw new Error("unsupported bounding volume");
    if (d.kind === "frn") {
      // Some only claim to have photos.
      const [file] = await filesNear([d], { lon: (bbox[0] + bbox[2]) / 2, lat: (bbox[1] + bbox[3]) / 2 }, 20_000);
      if (!unpack(await get(file)).gltf.textures?.length) return;
    }
    if (d.kind === "brid" && Math.max(...(await Promise.all(filesOf(root, d.url).map(sizeOf)))) > HEAVIEST) return;
    out.push({ id: d.id, kind: d.kind, lod: +d.lod, error: finestError(root), bbox, url: d.url });
  } catch (err) {
    failed.push(`${d.id}: ${err.message}`);
  }
});

out.sort((a, b) => a.id.localeCompare(b.id));
await mkdir("public/data", { recursive: true });
await writeFile("public/data/tilesets.json", `[\n${out.map((o) => JSON.stringify(o)).join(",\n")}\n]\n`);
console.log(`Wrote ${out.length} of ${sets.length} tilesets.`);
if (failed.length) console.warn(`Skipped ${failed.length}:\n${failed.join("\n")}`);

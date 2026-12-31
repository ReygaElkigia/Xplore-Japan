// Copies the CesiumJS runtime files (workers, sky textures, decoders) into
// public/cesium, where the page loads them from. They are not committed.
import { cp, readFile, rm, writeFile } from "node:fs/promises";

const from = "node_modules/cesium/Build/Cesium";
const to = "public/cesium";
const read = (file) => readFile(file, "utf8").catch(() => "");
const { version } = JSON.parse(await read("node_modules/cesium/package.json"));

// Only if they are not there yet: on Windows, a development server that is running keeps the
// processor busy from the moment one of its folders is deleted.
if ((await read(`${to}/version.txt`)) !== version) {
  await rm(to, { recursive: true, force: true });
  for (const dir of ["Assets", "ThirdParty", "Workers"]) {
    await cp(`${from}/${dir}`, `${to}/${dir}`, { recursive: true });
  }
  // Last, so that a copy that was cut short is made again.
  await writeFile(`${to}/version.txt`, version);
  console.log("Copied Cesium runtime files to", to);
}

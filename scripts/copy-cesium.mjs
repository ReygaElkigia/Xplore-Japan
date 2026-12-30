// Copies the CesiumJS runtime files (workers, sky textures, decoders) into
// public/cesium, where the page loads them from. They are not committed.
import { cp, rm } from "node:fs/promises";

const from = "node_modules/cesium/Build/Cesium";
const to = "public/cesium";

await rm(to, { recursive: true, force: true });
for (const dir of ["Assets", "ThirdParty", "Workers"]) {
  await cp(`${from}/${dir}`, `${to}/${dir}`, { recursive: true });
}
console.log("Copied Cesium runtime files to", to);

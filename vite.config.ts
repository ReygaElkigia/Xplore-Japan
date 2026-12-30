import { defineConfig, type Plugin } from "vite";

/**
 * Cesium's source checks every argument of every call. Its own releases leave
 * those checks out, and so does this build: they take up time in each frame.
 */
const withoutCesiumChecks: Plugin = {
  name: "without-cesium-checks",
  apply: "build",
  transform(code, id) {
    if (!/@cesium[\\/]/.test(id) || !code.includes("includeStart('debug'")) return null;
    return { code: code.replace(/\/\/>>includeStart\('debug'[\s\S]*?\/\/>>includeEnd\('debug'\);?/g, ""), map: null };
  },
};

export default defineConfig({
  plugins: [withoutCesiumChecks],
  // Relative URLs, so the build also works from a sub-folder.
  base: "./",
  // CesiumJS alone is several megabytes; the default warning is just noise here.
  build: { chunkSizeWarningLimit: 6000 },
});

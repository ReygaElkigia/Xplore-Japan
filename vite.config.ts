import { defineConfig } from "vite";

export default defineConfig({
  // Relative URLs, so the build also works from a sub-folder.
  base: "./",
  // CesiumJS alone is several megabytes; the default warning is just noise here.
  build: { chunkSizeWarningLimit: 6000 },
});

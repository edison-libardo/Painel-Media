import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  base: "./",
  build: {
    assetsInlineLimit: 10000000,
  },
  plugins: [viteSingleFile()],
});

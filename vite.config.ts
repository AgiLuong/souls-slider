import { defineConfig } from "vite";

// Relative base so the build works under the GitHub Pages project subpath
// (agiluong.github.io/souls-slider/) and anywhere else.
export default defineConfig({
  base: "./",
  build: {
    outDir: "dist-web",
    emptyOutDir: true,
  },
});

import { defineConfig } from "vite";

export default defineConfig({
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    // No data: URIs, so the CSP can stay at 'self'.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    // The real limit is the spec budget, enforced by scripts/budget.ts.
    chunkSizeWarningLimit: 800,
  },
});

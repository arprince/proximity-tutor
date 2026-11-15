// The browser app lives in web/ and builds to dist/, which the Node server serves. In development
// Vite serves the page itself and forwards API calls to that server.

import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  root: "web",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./web/src", import.meta.url)) } },
  server: { proxy: { "/api": "http://localhost:4747" } },
  // One local page, so there's nothing to gain from splitting the bundle.
  build: { outDir: "../dist", emptyOutDir: true, chunkSizeWarningLimit: 1000 },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/test/setup.ts",
    css: false,
  },
});

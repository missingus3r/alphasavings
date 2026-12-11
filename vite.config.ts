import { defineConfig } from "vite";
import solid from "@solidjs/vite-plugin";

// Tauri espera un puerto fijo. 1450: AlphaTerm usa 1420, AlphaDisk 1430 y AlphaMarkets 1440.
export default defineConfig({
  plugins: [solid()],
  clearScreen: false,
  server: { port: 1450, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  build: { target: "es2022", sourcemap: false },
});

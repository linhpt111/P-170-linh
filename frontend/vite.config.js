import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Cross-origin isolation gives the page SharedArrayBuffer, which the MotherDuck
// client needs. `credentialless` (rather than `require-corp`) keeps the fonts
// and the Pyodide CDN loading although they send no CORP header.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "credentialless",
};

export default defineConfig({
  plugins: [react()],
  server: { headers: isolation },
  preview: { headers: isolation },
  // These ship their own workers and WebAssembly; pre-bundling them breaks the
  // relative URLs they load those from.
  optimizeDeps: { exclude: ["@duckdb/duckdb-wasm", "@mlc-ai/web-llm", "@motherduck/wasm-client"] },
});

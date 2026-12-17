import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

// HTA frontend. The dev server is intentionally bound to localhost only.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  server: {
    port: 5183,
    // Fail loudly instead of drifting to 5184: the backend CORS allow-list only
    // includes :5183, so a silent port change turns every API call into a CORS
    // error that looks like a backend outage.
    strictPort: true,
    host: "127.0.0.1",

    watch: {
      // Keep the watcher away from tooling output and editor temp files.
      // Watching those caused EBUSY crashes on Windows while files were
      // being written by the editor/agent.
      ignored: [
        "**/tools/**",
        "**/docs/**",
        "**/.screenshots/**",
        "**/*.tmp",
        "**/.*.tmpdir/**",
        "**/*.tmpdir/**",
      ],
    },
  },
  preview: {
    port: 5184,
    host: "127.0.0.1",
  },
});

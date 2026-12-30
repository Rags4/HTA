import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { CATEGORY_LABELS, catalogueStats, featuredSites, getSite, nearbySites, sitesInClass }
  from "./src/services/heritageService";

// Compute the landing page from the same frozen snapshot as the full catalogue.
// Only secondary routes need to download and index all UNESCO records.
const home = {
  CATEGORY_LABELS, catalogueStats, featuredSites,
  heroPrimary: getSite("tn-brihadisvara-thanjavur"),
  heroSecondary: getSite("tn-meenakshi-madurai"),
  nearby: nearbySites({ lat: 10.7828, lng: 79.1318 }, { radiusKm: 120, limit: 4 }),
  classCounts: Object.fromEntries((Object.keys(CATEGORY_LABELS) as (keyof typeof CATEGORY_LABELS)[])
    .map(key => [key, sitesInClass(key).length])),
};

// HTA frontend. The dev server is intentionally bound to localhost only.
export default defineConfig({
  plugins: [react(), {
    name: "hta-public-env-guard",
    config(_, {mode}) {
      const vars = loadEnv(mode, process.cwd(), "VITE_");
      if (vars.VITE_HTA_FIREBASE_AUTH === "true" && !vars.VITE_FIREBASE_WEB_API_KEY)
        throw Error("Firebase sign-in requires the HTA Web configuration");
      if (Object.keys(vars).some(k => vars[k] &&
        !(k === "VITE_FIREBASE_WEB_API_KEY" && /^AIza[\w-]{35}$/.test(vars[k])) &&
        /(?:PRIVATE_KEY|CLIENT_EMAIL|SERVICE_ACCOUNT|SECRET|TOKEN|API_KEY|CUSTOMERS|PASSWORD|LLM_KEY)/i.test(k)))
        throw Error("Remove credentials from public Vite variables");
    },
  }, {
    name: "hta-home",
    resolveId(id) {
      if (id === "virtual:hta-home") return "\0" + id;
    },
    load(id) {
      if (id === "\0virtual:hta-home") {
        return Object.entries(home).map(([key, value]) =>
          `export const ${key} = ${JSON.stringify(value)};`).join("\n");
      }
    },
  }],
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  server: {
    proxy: loadEnv("development", process.cwd(), "VITE_").VITE_HTA_LOCAL_PREVIEW === "true"
      ? { "/api/v1/assistant/": "http://localhost:4197" } : undefined,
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

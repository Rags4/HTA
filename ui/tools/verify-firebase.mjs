import test from "node:test";
import assert from "node:assert/strict";
import { deleteApp } from "firebase/app";
import { readFileSync } from "node:fs";
import { htaFirebase } from "../src/services/firebase.ts";
import { resolveConfig } from "vite";

const sample = "AIza" + "x".repeat(35);
test("web app is bound to the Firebase CLI project and reusable", async () => {
  const cli = JSON.parse(readFileSync(new URL("../../.firebaserc", import.meta.url)));
  const app = htaFirebase(sample);
  try {
    assert.equal(app.options.projectId, cli.projects.default);
    assert.equal(app.options.projectId, "hta-assistant");
    assert.equal(app.options.appId, "1:634927311225:web:b024ada1fc28674c94e7a8");
    assert.equal(htaFirebase(sample), app);
    assert.throws(() => htaFirebase("invalid"));
  } finally { await deleteApp(app); }
});
test("public Firebase key exception rejects unrelated credentials", async () => {
  process.env.VITE_FIREBASE_WEB_API_KEY = sample;
  await resolveConfig({}, "build");
  process.env.VITE_HTA_LLM_API_KEY = sample;
  await assert.rejects(resolveConfig({}, "build"), /Remove credentials/);
  delete process.env.VITE_HTA_LLM_API_KEY;
  process.env.VITE_FIREBASE_WEB_API_KEY = "invalid";
  await assert.rejects(resolveConfig({}, "build"), /Remove credentials/);
});

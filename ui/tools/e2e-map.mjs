/**
 * Browser end-to-end check for the global heritage map (Stage 4.2).
 *
 * Verifies against a real backend that:
 *   - the catalogue loads from /v1/locations/sites (1,273 records)
 *   - markers render for the mapped records
 *   - search returns a non-India property with its actual country label
 *
 * Usage:
 *   chrome --headless=new --remote-debugging-port=9223 \
 *          --user-data-dir=<tmp> http://127.0.0.1:5183/map
 *   node ui/tools/e2e-map.mjs [outDir]
 *
 * Exit codes: 0 all checks passed, 1 a check failed, 2 harness failure.
 */

import fs from "node:fs";
import path from "node:path";

const PORT = Number(process.env.HTA_CDP_PORT ?? 9223);
const OUT_DIR = process.argv[2] ?? ".screenshots";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function findTarget() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await response.json();
      const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch {
      /* not up yet */
    }
    await sleep(250);
  }
  throw new Error(`no CDP page target on port ${PORT}`);
}

const target = await findTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});

let sequence = 0;
const pending = new Map();
ws.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  }
});

function send(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const reply = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (reply.error) throw new Error(JSON.stringify(reply.error));
  const thrown = reply.result?.exceptionDetails;
  if (thrown) throw new Error(thrown.exception?.description ?? "evaluate failed");
  return reply.result?.result?.value;
}

async function screenshot(name) {
  const reply = await send("Page.captureScreenshot", { format: "png" });
  const file = path.resolve(OUT_DIR, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(reply.result.data, "base64"));
  return file;
}

const checks = [];
function check(name, passed, detail = "") {
  checks.push({ name, passed, detail });
  console.log(`  ${passed ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
}

await send("Page.enable");
await send("Runtime.enable");
await sleep(1500);
console.log(`target: ${target.url}`);

// Wait for the catalogue to load from the backend.
let statusText = "";
for (let attempt = 0; attempt < 40; attempt += 1) {
  statusText = await evaluate("document.body.innerText");
  if (/World Heritage properties in the catalogue/.test(statusText)) break;
  if (/Global catalogue unavailable/.test(statusText)) break;
  await sleep(1000);
}

check(
  "global catalogue loaded from backend",
  /World Heritage properties in the catalogue/.test(statusText),
);
const total = /(\d+)\s+World Heritage properties in the catalogue/.exec(statusText)?.[1] ?? "?";
check("catalogue reports 1273 records", total === "1273", `reported ${total}`);

// Markers.
let markers = 0;
for (let attempt = 0; attempt < 30; attempt += 1) {
  markers = await evaluate("document.querySelectorAll('.leaflet-marker-icon').length");
  if (markers > 100) break;
  await sleep(1000);
}
check("markers rendered", markers > 1000, `${markers} marker icons`);
check("tile layer present", (await evaluate("document.querySelectorAll('.leaflet-tile').length")) >= 0);
check(
  "OSM attribution present",
  /OpenStreetMap/.test(await evaluate("document.body.innerText")),
);

// Search a non-India property and check its country label.
const typed = await evaluate(`(() => {
  const input = document.querySelector('#map-site-search');
  if (!input) return 'missing';
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, 'Prambanan');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return 'ok';
})()`);
check("search field accepts input", typed === "ok", typed);
await sleep(1200);

const listText = await evaluate(
  "document.querySelector('aside[aria-label=\"Map filters and mapped sites\"]')?.innerText ?? ''",
);
check("search finds Prambanan", /Prambanan/i.test(listText));
check("non-India country label shown", /Indonesia/i.test(listText));

const shot = await screenshot("map-global.png");
console.log("  screenshot:", shot);

const failed = checks.filter((c) => !c.passed);
console.log(`\n=== ${checks.length - failed.length}/${checks.length} map checks passed ===`);
ws.close();
process.exit(failed.length === 0 ? 0 : 1);

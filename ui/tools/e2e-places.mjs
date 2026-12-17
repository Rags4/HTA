/**
 * Browser end-to-end check for Stage 4.7 (places wiring).
 *
 * Map: the "Show places" toggle adds OpenStreetMap circle markers and shows the
 * ODbL attribution. Nearby: selecting an origin loads real POI groups and no
 * demo content remains.
 *
 * Usage:
 *   chrome --headless=new --remote-debugging-port=9223 \
 *          --user-data-dir=<tmp> http://127.0.0.1:5183/map
 *   node ui/tools/e2e-places.mjs [outDir]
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
  const reply = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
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
if (process.argv.includes("--mobile")) {
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
}
await sleep(1500);
console.log(`target: ${target.url}`);

/* ---------------- Map: POI layer ---------------- */
for (let i = 0; i < 40; i += 1) {
  const body = await evaluate("document.body.innerText");
  if (/World Heritage properties in the catalogue/.test(body)) break;
  await sleep(1000);
}

const clicked = await evaluate(`(() => {
  const button = [...document.querySelectorAll('button')].find((b) => /show places/i.test(b.textContent));
  if (!button) return 'missing';
  button.click();
  return 'ok';
})()`);
check("map offers a 'Show places' toggle", clicked === "ok", clicked);

let mapText = "";
for (let i = 0; i < 30; i += 1) {
  mapText = await evaluate("document.body.innerText");
  if (/OpenStreetMap places in view/i.test(mapText) && !/Loading mapped places/i.test(mapText)) break;
  await sleep(1000);
}

const circleCount = await evaluate("document.querySelectorAll('path.hta-poi').length");
check("displayed count matches markers", mapText.includes(circleCount + " OpenStreetMap places in view"));
check("map fits viewport", await evaluate("document.documentElement.scrollWidth <= innerWidth"));
check("POI circle markers rendered", circleCount > 0, `${circleCount} svg circles`);
check("POI count line shown", /OpenStreetMap places in view/i.test(mapText));
check("ODbL attribution on the map", /ODbL/i.test(mapText) && /OpenStreetMap contributors/i.test(mapText));
check("coverage caveat shown", /rectangular extract, nodes only/i.test(mapText));
check("map identifies covered radius", /search area inside/i.test(mapText));
console.log("  screenshot:", await screenshot("map-places.png"));
await evaluate("[...document.querySelectorAll('button')].find(b => /hide places/i.test(b.textContent)).click()");
await sleep(400);
check("hiding places clears markers", await evaluate("!document.querySelector('path.hta-poi')"));

// Exercise the live API at Agra without depending on map tile availability.
await evaluate(`(() => {
  const original = window.fetch;
  window.fetch = (url, opts) => {
    if (!String(url).includes('/v1/locations/nearby')) return original(url, opts);
    const query = new URL(url, location.href);
    query.searchParams.set('lat', '27.175');
    query.searchParams.set('lng', '78.042');
    return original(query, opts);
  };
  [...document.querySelectorAll('button')].find(b => /show places/i.test(b.textContent)).click();
})()`);
for (let i = 0; i < 60; i++) {
  mapText = await evaluate("document.body.innerText");
  if (/outside POI coverage/i.test(mapText)) break;
  await sleep(250);
}
check("Agra map warns about coverage instead of zero", /outside POI coverage/i.test(mapText) &&
  !/0 OpenStreetMap places in view|no mapped places in view/i.test(mapText));

/* ---------------- Nearby: real POI panel ---------------- */
await send("Page.navigate", { url: "http://127.0.0.1:5183/nearby" });
await sleep(2500);

const picked = await evaluate(`(() => {
  const select = document.querySelector('#nearby-origin');
  if (!select) return 'missing';
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
  setter.call(select, 'tn-brihadisvara-thanjavur');
  select.dispatchEvent(new Event('change', { bubbles: true }));
  return 'ok';
})()`);
check("nearby origin selectable", picked === "ok", picked);

let nearbyText = "";
for (let i = 0; i < 30; i += 1) {
  nearbyText = await evaluate(`document.querySelector('[aria-label="Real places nearby"]')?.innerText ?? ""`);
  if (/Places near/i.test(nearbyText) && /km|m\b/i.test(nearbyText) && !/Looking up mapped places/i.test(nearbyText)) break;
  await sleep(1000);
}

check("real places panel rendered", /Places near Brihadisvara/i.test(nearbyText));
check("POI groups present", /Food & drink|Where to stay|Getting there|Visitor facilities/i.test(nearbyText));
check("distances shown", /\b\d+(\.\d)?\s?(m|km)\b/.test(nearbyText));
check("OSM attribution in the panel", /OpenStreetMap contributors/i.test(nearbyText));
check("demo content removed", !/demo/i.test(nearbyText));

// Bring the real-places panel into view before the screenshot.
await evaluate(`(() => {
  const heading = [...document.querySelectorAll('h2, h3')].find((h) => /places near/i.test(h.textContent));
  heading?.scrollIntoView({ block: 'start' });
  return true;
})()`);
await sleep(500);
console.log("  screenshot:", await screenshot("nearby-places.png"));
check("nearby fits viewport", await evaluate("document.documentElement.scrollWidth <= innerWidth"));
const panel = `document.querySelector('[aria-label="Real places nearby"]')`;
check("group limits respected", await evaluate(`[...${panel}.querySelectorAll('ul')].every(list => list.children.length <= 6)`));
// Simulate failures only within this test page. Keep the real API running.
await evaluate(`(() => {
  const original = window.fetch;
  window.fetch = (url, opts) => {
    if (!String(url).includes('/v1/locations/nearby')) return original(url, opts);
    const coords = { outside: [27.175,78.042], corner: [14.07,80.67], partial: [14,79.5] }[window.fixture];
    if (coords) {
      const query = new URL(url, location.href);
      query.searchParams.set('lat', coords[0]);
      query.searchParams.set('lng', coords[1]);
      return original(query, opts);
    }
    if (window.fixture === 'unknown') return Promise.resolve(Response.json({pois: [], count: 0}));
    if (window.fixture === 'empty') return original(url, opts).then(async response =>
      Response.json({...await response.json(), pois: [], count: 0}));
    if (window.fixture === 'error') return Promise.resolve(new Response(null, {status: 503}));
    return original(url, opts);
  };
  window.choose = value => {
    const select = document.querySelector('#nearby-origin');
    select.value = value;
    select.dispatchEvent(new Event('change', {bubbles:true}));
  };
})()`);
async function waitPanel(pattern) {
  for (let i = 0; i < 60; i++) {
    if (pattern.test(await evaluate(panel + ".innerText"))) return true;
    await sleep(250);
  }
  return false;
}
for (const [fixture, message] of Object.entries({
  partial: /partial POI coverage/i,
  outside: /outside POI coverage/i,
  corner: /outside POI coverage/i,
  unknown: /coverage could not be verified/i,
  empty: /no mapped places/i,
  error: /retry nearby places/i,
})) {
  await evaluate("window.choose('all')");
  await waitPanel(/select a heritage place/i);
  await evaluate(`window.fixture = '${fixture}'; window.choose('tn-brihadisvara-thanjavur')`);
  check(fixture + " state", await waitPanel(message));
  const rows = await evaluate(`${panel}.querySelectorAll('li').length`);
  check(fixture + " result visibility", fixture === "partial" ? rows > 0 : rows === 0);
}
await evaluate(`window.fixture = ''; ${panel}.querySelector('button')?.click()`);
check("retry restores real results", await waitPanel(/OpenStreetMap contributors/i));

const failed = checks.filter((c) => !c.passed);
console.log(`\n=== ${checks.length - failed.length}/${checks.length} places checks passed ===`);
ws.close();
process.exit(failed.length === 0 ? 0 : 1);

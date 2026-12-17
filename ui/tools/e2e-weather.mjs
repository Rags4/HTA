/**
 * Browser end-to-end check for the weather card (Stage 4.3).
 *
 * Opens a site detail page with coordinates and verifies the live card renders
 * a temperature, the Open-Meteo attribution, and an hourly strip.
 *
 * Usage:
 *   chrome --headless=new --remote-debugging-port=9223 \
 *          --user-data-dir=<tmp> http://127.0.0.1:5183/site/tn-brihadisvara-thanjavur
 *   node ui/tools/e2e-weather.mjs [outDir]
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

// Wait for the card to settle into ready or error.
let text = "";
for (let attempt = 0; attempt < 40; attempt += 1) {
  text = await evaluate("document.body.innerText");
  if (/Weather now/.test(text) && (/°C/.test(text) || /unavailable/i.test(text))) break;
  await sleep(1000);
}

// Headings use CSS uppercase, and innerText reports the transformed text.
check("site page rendered", /Brihadisvara/i.test(text));
check("weather card present", /weather now/i.test(text));
check("live temperature rendered", /-?\d+\s*°C/.test(text), (/[-\d]+\s*°C/.exec(text) ?? [""])[0]);
check("provider attribution shown", /open-meteo/i.test(text));
check("no unavailable state", !/weather is unavailable/i.test(text));
check("hourly strip rendered", /km\/h/i.test(text));

// Scroll the card into view before the screenshot.
await evaluate(`(() => {
  const heading = [...document.querySelectorAll('h2')].find((h) => h.textContent.trim() === 'Weather now');
  heading?.scrollIntoView({ block: 'center' });
  return true;
})()`);
await sleep(400);
console.log("  screenshot:", await screenshot("weather-card.png"));

const failed = checks.filter((c) => !c.passed);
console.log(`\n=== ${checks.length - failed.length}/${checks.length} weather UI checks passed ===`);
ws.close();
process.exit(failed.length === 0 ? 0 : 1);

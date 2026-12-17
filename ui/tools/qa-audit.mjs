/**
 * Headless QA audit.
 *
 * Drives the already-running debugging Chrome over CDP to check, for every
 * route at desktop and mobile widths:
 *   - horizontal overflow (scrollWidth vs viewport) and the elements causing it
 *   - console errors and uncaught exceptions
 *   - failed network requests (missing images, tiles, fonts)
 *
 * Usage:  node tools/qa-audit.mjs [baseUrl]
 * Requires Chrome started with --remote-debugging-port=9222.
 */

const HTTP = "http://127.0.0.1:9222";
const BASE = process.argv[2] ?? "http://127.0.0.1:5183";

const ROUTES = [
  ["home", "/"],
  ["explore", "/explore"],
  ["detail", "/site/tn-brihadisvara-thanjavur"],
  ["map", "/map"],
  ["assistant", "/assistant"],
  ["planner", "/planner"],
  ["nearby", "/nearby"],
  ["offline", "/offline"],
  ["404", "/this-page-does-not-exist"],
];

const VIEWPORTS = [
  { label: "desktop", width: 1440, height: 1000 },
  { label: "mobile", width: 390, height: 844 },
];

class Client {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${method} -> ${JSON.stringify(msg.error)}`));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params, sessionId }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`timeout: ${method}`));
        }
      }, 30000);
    });
  }

  take(sessionId) {
    const mine = this.events.filter((e) => e.sessionId === sessionId);
    this.events = this.events.filter((e) => e.sessionId !== sessionId);
    return mine;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const MEASURE = `(() => {
  const vw = window.innerWidth;
  const offenders = [];
  for (const el of document.querySelectorAll('body *')) {
    const style = getComputedStyle(el);
    if (style.position === 'fixed' || style.display === 'none') continue;
    // Leaflet positions markers/tiles inside its own clipped pane; those
    // coordinates are not page overflow.
    if (el.closest('.leaflet-container')) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.right > vw + 1) {
      offenders.push({
        tag: el.tagName.toLowerCase(),
        cls: String(el.className || '').slice(0, 90),
        right: Math.round(r.right),
        width: Math.round(r.width),
      });
    }
  }
  offenders.sort((a, b) => b.right - a.right);
  const seen = new Set();
  const unique = offenders.filter((o) => {
    const key = o.tag + o.cls;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return JSON.stringify({
    vw,
    scrollWidth: document.documentElement.scrollWidth,
    bodyScroll: document.body.scrollWidth,
    offenders: unique.slice(0, 8),
  });
})()`;

async function main() {
  let version;
  try {
    version = await (await fetch(`${HTTP}/json/version`)).json();
  } catch (error) {
    throw new Error(`cannot reach CDP at ${HTTP}: ${error.message}`);
  }
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener(
      "error",
      (event) => reject(new Error(`websocket error: ${event?.message ?? "unknown"}`)),
      { once: true },
    );
  });

  const client = new Client(ws);
  const report = [];

  for (const viewport of VIEWPORTS) {
    for (const [name, path] of ROUTES) {
      const { targetId } = await client.send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await client.send("Target.attachToTarget", { targetId, flatten: true });

      await client.send("Page.enable", {}, sessionId);
      await client.send("Runtime.enable", {}, sessionId);
      await client.send("Log.enable", {}, sessionId);
      await client.send("Network.enable", {}, sessionId);
      await client.send(
        "Emulation.setDeviceMetricsOverride",
        {
          width: viewport.width,
          height: viewport.height,
          deviceScaleFactor: 1,
          mobile: viewport.width < 700,
        },
        sessionId,
      );

      await client.send("Page.navigate", { url: `${BASE}${path}` }, sessionId);
      await sleep(2600);

      let layout = {};
      try {
        const result = await client.send(
          "Runtime.evaluate",
          { expression: MEASURE, returnByValue: true },
          sessionId,
        );
        layout = JSON.parse(result.result.value);
      } catch (error) {
        layout = { error: String(error.message) };
      }

      const events = client.take(sessionId);

      // Map request ids to URLs so failures can be named, not just counted.
      const requestUrls = new Map();
      for (const event of events) {
        if (event.method === "Network.requestWillBeSent") {
          requestUrls.set(event.params.requestId, event.params.request.url);
        }
      }

      const consoleErrors = events
        .filter(
          (e) =>
            (e.method === "Runtime.consoleAPICalled" && e.params.type === "error") ||
            e.method === "Runtime.exceptionThrown" ||
            (e.method === "Log.entryAdded" && e.params.entry.level === "error"),
        )
        .map((e) => {
          if (e.method === "Runtime.exceptionThrown") {
            return e.params.exceptionDetails?.exception?.description?.slice(0, 200) ?? "exception";
          }
          if (e.method === "Log.entryAdded") return e.params.entry.text.slice(0, 200);
          return (e.params.args ?? [])
            .map((a) => a.value ?? a.description ?? a.type)
            .join(" ")
            .slice(0, 200);
        });

      const failedRequests = events
        .filter((e) => e.method === "Network.loadingFailed")
        .map((e) => `${e.params.errorText} ${requestUrls.get(e.params.requestId) ?? "?"}`)
        .slice(0, 8);

      report.push({ viewport: viewport.label, name, path, layout, consoleErrors, failedRequests });
      await client.send("Target.closeTarget", { targetId });
    }
  }

  let problems = 0;
  for (const row of report) {
    // `overflow-x: clip` on <html> stops scrollWidth from growing, so the
    // element-level offender list is the reliable signal, not scrollWidth.
    const offenders = row.layout.offenders ?? [];
    const overflow = offenders.length > 0;
    const ok = !overflow && row.consoleErrors.length === 0;
    if (!ok) problems += 1;
    console.log(
      `${ok ? "PASS" : "FAIL"}  ${row.viewport.padEnd(7)} ${row.name.padEnd(10)} ` +
        `vw=${row.layout.vw} scroll=${row.layout.scrollWidth} offenders=${offenders.length} ` +
        `console=${row.consoleErrors.length} netFail=${row.failedRequests.length}`,
    );
    if (overflow) {
      for (const o of offenders) {
        console.log(`        overflow: <${o.tag}> w=${o.width} right=${o.right} .${o.cls}`);
      }
    }
    for (const message of row.consoleErrors.slice(0, 4)) console.log(`        console: ${message}`);
    for (const message of row.failedRequests.slice(0, 6)) console.log(`        net: ${message}`);
  }

  console.log(`\n${problems} page/viewport combination(s) with problems out of ${report.length}`);
  ws.close();
  process.exitCode = problems > 0 ? 1 : 0;
}

main().catch((error) => {
  console.error("audit failed:", error?.stack ?? error?.message ?? String(error));
  process.exitCode = 2;
});

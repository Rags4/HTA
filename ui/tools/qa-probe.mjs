/**
 * Narrow diagnostic: find the widest overflowing element on a page and print
 * its ancestor chain with the layout facts that explain the width.
 *
 * Usage: node tools/qa-probe.mjs <url> <viewportWidth>
 */

const HTTP = "http://127.0.0.1:9222";
const URL_ARG = process.argv[2] ?? "http://127.0.0.1:5183/";
const WIDTH = Number(process.argv[3] ?? 390);

class Client {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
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
}

const EXPR = `(() => {
  const vw = window.innerWidth;
  const describe = (el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      tag: el.tagName.toLowerCase(),
      cls: String(el.className || '').slice(0, 70),
      width: Math.round(r.width),
      left: Math.round(r.left),
      right: Math.round(r.right),
      display: cs.display,
      minWidth: cs.minWidth,
      widthProp: cs.width,
      flexShrink: cs.flexShrink,
      overflowX: cs.overflowX,
      padding: cs.padding,
    };
  };

  let worst = null;
  let worstRight = vw;
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('.leaflet-container')) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.position === 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.right > worstRight + 1) {
      worst = el;
      worstRight = r.right;
    }
  }

  if (!worst) return JSON.stringify({ vw, offenders: [] });

  const chain = [];
  let node = worst;
  while (node && node !== document.documentElement) {
    chain.push(describe(node));
    node = node.parentElement;
  }
  return JSON.stringify({ vw, scrollWidth: document.documentElement.scrollWidth, chain }, null, 1);
})()`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const version = await (await fetch(`${HTTP}/json/version`)).json();
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", () => reject(new Error("ws error")), { once: true });
});

const client = new Client(ws);
const { targetId } = await client.send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await client.send("Target.attachToTarget", { targetId, flatten: true });
await client.send("Page.enable", {}, sessionId);
await client.send("Runtime.enable", {}, sessionId);
await client.send(
  "Emulation.setDeviceMetricsOverride",
  { width: WIDTH, height: 900, deviceScaleFactor: 1, mobile: WIDTH < 700 },
  sessionId,
);
await client.send("Page.navigate", { url: URL_ARG }, sessionId);
await sleep(3000);

const result = await client.send("Runtime.evaluate", { expression: EXPR, returnByValue: true }, sessionId);
console.log(result.result.value);

await client.send("Target.closeTarget", { targetId });
ws.close();

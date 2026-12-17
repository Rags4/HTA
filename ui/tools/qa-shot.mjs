/**
 * CDP screenshot helper.
 *
 * Chrome's `--screenshot` CLI hangs on some pages; driving the already-running
 * debugging browser is reliable and gives exact viewport control.
 *
 * Usage: node tools/qa-shot.mjs <url> <width> <height> <outputPath>
 */

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const HTTP = "http://127.0.0.1:9222";
const [url, widthArg, heightArg, output] = process.argv.slice(2);
if (!url || !output) {
  console.error("usage: node tools/qa-shot.mjs <url> <width> <height> <outputPath>");
  process.exit(2);
}
const width = Number(widthArg ?? 1440);
const height = Number(heightArg ?? 1000);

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const version = await (await fetch(`${HTTP}/json/version`)).json();
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", () => reject(new Error("websocket error")), { once: true });
});

const client = new Client(ws);
const { targetId } = await client.send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await client.send("Target.attachToTarget", { targetId, flatten: true });

await client.send("Page.enable", {}, sessionId);
await client.send("Runtime.enable", {}, sessionId);
await client.send(
  "Emulation.setDeviceMetricsOverride",
  { width, height, deviceScaleFactor: 1, mobile: width < 700 },
  sessionId,
);
await client.send("Page.navigate", { url }, sessionId);
await sleep(4200);

const shot = await client.send(
  "Page.captureScreenshot",
  { format: "png", captureBeyondViewport: false, fromSurface: true },
  sessionId,
);

mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, Buffer.from(shot.data, "base64"));
console.log(`saved ${output} (${width}x${height})`);

await client.send("Target.closeTarget", { targetId });
ws.close();

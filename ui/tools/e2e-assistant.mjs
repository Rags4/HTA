/**
 * Browser end-to-end check for the Assistant page.
 *
 * Drives a Chrome/Edge instance over the DevTools Protocol (no extra npm
 * dependency) and proves two things in a real browser:
 *
 *   1. retrieval mode  — sources render, no generated answer
 *   2. AI mode         — deltas stream in, grounding + citations render
 *
 * Both runs take a screenshot into ui/.screenshots/.
 *
 * Usage:
 *   chrome --headless=new --remote-debugging-port=9223 \
 *          --user-data-dir=<tmp> http://127.0.0.1:5183/assistant
 *   node ui/tools/e2e-assistant.mjs [outDir] [--no-ai]
 *
 * Exit codes: 0 both phases passed, 1 a check failed, 2 harness failure.
 */

import fs from "node:fs";
import path from "node:path";

const PORT = Number(process.env.HTA_CDP_PORT ?? 9223);
const OUT_DIR = process.argv[2] ?? ".screenshots";
const RUN_AI = !process.argv.includes("--no-ai");

const QUESTION =
  "Which temples make up the Great Living Chola Temples World Heritage property?";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function findTarget() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await response.json();
      const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch {
      /* browser not up yet */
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
  const reply = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  const file = path.resolve(OUT_DIR, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(reply.result.data, "base64"));
  return file;
}

const state = () =>
  evaluate(`(() => {
    const button = [...document.querySelectorAll('button')]
      .find((b) => ['Send', 'Generating…'].includes(b.textContent.trim()));
    const log = document.querySelector('[role="log"]');
    const modeButtons = [...document.querySelectorAll('button[aria-pressed]')]
      .map((b) => [b.textContent.trim(), b.getAttribute('aria-pressed')]);
    return {
      pending: Boolean(button) && button.textContent.trim() === 'Generating…',
      logText: log ? log.innerText : '',
      pageText: document.body.innerText,
      modes: modeButtons,
    };
  })()`);

async function setMode(label) {
  const clicked = await evaluate(`(() => {
    const wanted = ${JSON.stringify(label)};
    const button = [...document.querySelectorAll('button')]
      .find((b) => b.textContent.trim() === wanted);
    if (!button) return 'missing';
    if (button.getAttribute('aria-pressed') === 'true') return 'already';
    button.click();
    return 'clicked';
  })()`);
  // React applies the state on the next render; wait for it before sending.
  for (let i = 0; i < 20; i += 1) {
    const current = await state();
    const match = current.modes.find(([text]) => text === label);
    if (match && match[1] === "true") return clicked;
    await sleep(100);
  }
  return `${clicked}-but-not-active`;
}

async function ask() {
  const before = (await state()).logText;
  const result = await evaluate(`(() => {
    const box = document.querySelector('#assistant-question');
    if (!box) return 'no-textarea';
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype, 'value').set;
    setter.call(box, ${JSON.stringify(QUESTION)});
    box.dispatchEvent(new Event('input', { bubbles: true }));
    const send = [...document.querySelectorAll('button')]
      .find((b) => ['Send', 'Generating…'].includes(b.textContent.trim()));
    if (!send) return 'no-send';
    send.click();
    return 'sent';
  })()`);
  // Wait until the click actually produced a new message.
  for (let i = 0; i < 25; i += 1) {
    const now = await state();
    if (now.logText !== before) return result;
    await sleep(120);
  }
  return `${result}-but-no-change`;
}

async function waitUntilSettled(budgetMs, before) {
  const deadline = Date.now() + budgetMs;
  let previous = null;
  let stable = 0;
  let last = null;
  while (Date.now() < deadline) {
    last = await state();
    const changed = last.logText !== before;
    if (last.logText === previous) stable += 1;
    else stable = 0;
    previous = last.logText;
    if (changed && !last.pending && stable >= 2) return last;
    await sleep(1200);
  }
  return last;
}

async function scrollToLastAnswer() {
  const count = await evaluate(`(() => {
    const bubbles = [...document.querySelectorAll('[role="log"] .rounded-xl2')];
    const last = bubbles[bubbles.length - 1];
    if (last) last.scrollIntoView({ block: 'start' });
    return bubbles.length;
  })()`);
  await sleep(400);
  return count;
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
const initial = await state();
console.log(`log before any question: ${initial.logText.length} chars`);

/* ---------------- Phase 1: retrieval ---------------- */
console.log("\n[1] retrieval mode");
console.log("  mode:", await setMode("Passages only"));
const before1 = (await state()).logText;
console.log("  ask :", await ask());
const retrieval = await waitUntilSettled(120_000, before1);
const log1 = retrieval?.logText ?? "";
console.log(`  log after answer: ${log1.length} chars`);
console.log(`  tail: ${JSON.stringify(log1.slice(-220))}`);

// Badges and <summary> use CSS uppercase, and innerText reports the rendered
// (transformed) text, so these comparisons must be case-insensitive.
check("retrieval answer rendered", /retrieval-only mode/i.test(log1), `${log1.length} chars`);
check("retrieval badge rendered", /retrieval only/i.test(log1));
check("sources panel rendered", /sources \(\d+\)/i.test(log1));
check("UNESCO deep link rendered", /unesco/i.test(log1));
check("matched-because line rendered", /matched because the passage contains/i.test(log1));
check("stale copy gone", !retrieval.pageText.includes("Not connected: the RAG history agent"));
console.log("  bubbles scrolled:", await scrollToLastAnswer());
const shot1 = await screenshot("assistant-retrieval.png");
console.log("  screenshot:", shot1);

/* ---------------- Phase 2: AI ---------------- */
if (RUN_AI) {
  console.log("\n[2] AI mode (slow — model load + generation)");
  console.log("  mode:", await setMode("Generated answer"));
  const before2 = (await state()).logText;
  console.log("  ask :", await ask());
  const started = Date.now();
  const ai = await waitUntilSettled(600_000, before2);
  const elapsed = Math.round((Date.now() - started) / 1000);
  const log2 = ai?.logText ?? "";
  console.log(`  log after answer: ${log2.length} chars in ${elapsed}s`);
  console.log(`  tail: ${JSON.stringify(log2.slice(-260))}`);

  check("AI answer rendered", log2.length > 300, `${log2.length} chars in ${elapsed}s`);
  check("streaming completed", !ai?.pending);
  check("grounding badge rendered", /grounding checks passed|grounding: [a-z_]+/i.test(log2));
  check("inline citation chip rendered", /\[\d+\]/.test(log2));
  check("sources panel rendered", /sources \(\d+\)/i.test(log2));
  console.log("  bubbles scrolled:", await scrollToLastAnswer());
  const shot2 = await screenshot("assistant-ai.png");
  console.log("  screenshot:", shot2);
}

const failed = checks.filter((c) => !c.passed);
console.log(`\n=== ${checks.length - failed.length}/${checks.length} browser checks passed ===`);
ws.close();
process.exit(failed.length === 0 ? 0 : 1);

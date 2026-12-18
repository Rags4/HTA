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
  // Vite can still be loading the Assistant route when the initial delay ends.
  for (let i = 0; i < 100; i += 1) {
    if ((await state()).modes.some(([text]) => text === label)) break;
    await sleep(150);
  }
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
  throw Error(`Could not activate ${label} (${clicked})`);
}

async function ask(question = QUESTION) {
  const before = (await state()).logText;
  const result = await evaluate(`(() => {
    const box = document.querySelector('#assistant-question');
    if (!box) return 'no-textarea';
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype, 'value').set;
    setter.call(box, ${JSON.stringify(question)});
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

if (process.argv.includes("--p1") && new URL(target.url).origin !== "http://127.0.0.1:5183") {
  throw Error("Expected local HTA test tab");
}
await send("Page.enable");
if (process.argv.includes("--p1")) {
  await send("Page.navigate", { url: "http://127.0.0.1:5183/assistant" });
}
await send("Runtime.enable");
await sleep(1500);

console.log(`target: ${target.url}`);
if (process.argv.includes("--voice")) {
  if (new URL(target.url).origin !== "http://127.0.0.1:5183") throw Error("Expected local HTA");
  console.log("Native voice languages", await evaluate("window.speechSynthesis?.getVoices().map(v=>v.lang)"));
  // Test only in a disposable browser profile. No microphone or audio output.
  function fixtures() {
    const put = (name, value) => Object.defineProperty(window, name, { configurable: true, value });
    const v = window.voiceTest = { calls: [], spoken: [], cancels: 0, voices: ["en-IN","ta-IN","hi-IN"] };
    put("SpeechRecognition", class {
      start() { v.mic = this; }
      abort() { this.aborted = true; this.onend(); }
      stop() { this.onend(); }
    });
    put("SpeechSynthesisUtterance", class { constructor(text) { this.text = text; } });
    put("speechSynthesis", {
      getVoices: () => v.voices.map(lang => ({lang})),
      cancel: () => { v.cancels++; },
      speak: item => v.spoken.push(item),
    });
    v.click = label => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === label).click();
    v.lang = code => {
      const el = document.querySelector("#assistant-language");
      el.value = code;
      el.dispatchEvent(new Event("change", {bubbles:true}));
    };
    const original = window.fetch;
    window.fetch = (url, opts) => {
      if (!String(url).endsWith("/assistant/stream")) return original(url, opts);
      v.calls.push(JSON.parse(opts.body));
      const events = [["delta", {text:v.answer}], ["grounding", {grounded:!v.block, withheld:!!v.block}],
        ["done", {grounded:!v.block, withheld:!!v.block}]];
      return Promise.resolve(new Response(events.map(([name, data]) =>
        "event: " + name + "\ndata: " + JSON.stringify(data) + "\n\n").join(""),
        {headers:{"Content-Type":"text/event-stream"}}));
    };
  }
  const injection = await send("Page.addScriptToEvaluateOnNewDocument", {source:"("+fixtures.toString()+")()"});
  await send("Page.reload");
  await sleep(2000);
  await setMode("Generated answer");
  const run = async expression => { await evaluate(expression); await sleep(300); };
  await run(`document.querySelector('[aria-labelledby="voice-replies-label"][aria-checked="false"]')?.click()`);
  for (const [code, question, answer] of [
    ["en","Where is the Taj Mahal?","India"], ["ta","தாஜ்மஹால் எங்கே உள்ளது?","இந்தியா"],
    ["hi","ताजमहल कहाँ है?","भारत"],
  ]) {
    await run("voiceTest.lang("+JSON.stringify(code)+")");
    const count = await evaluate("voiceTest.calls.length");
    await run("voiceTest.click('Speak')");
    check(code+" recognition locale", await evaluate("voiceTest.mic.lang") === code+"-IN");
    await run("voiceTest.mic.onresult({results:[[{transcript:"+JSON.stringify(question)+"}]]});voiceTest.mic.onend()");
    check(code+" editable transcript before sending", await evaluate("document.querySelector('#assistant-question').value") === question &&
      await evaluate("voiceTest.calls.length") === count);
    await run("voiceTest.answer="+JSON.stringify(answer+" [Source 1]")+";voiceTest.click('Send')");
    const call = await evaluate("voiceTest.calls.at(-1)");
    check(code+" API language", call?.language === code && call.question === question);
    const speech = await evaluate("voiceTest.spoken.at(-1)");
    check(code+" playback language and citation removal", speech?.lang === code+"-IN" && speech.text === answer);
  }
  await run("voiceTest.click('Speak')");
  await run("voiceTest.lang('ta')");
  await run("voiceTest.mic.onresult({results:[[{transcript:'stale'}]]})");
  check("language switch aborts old microphone", await evaluate("voiceTest.mic.aborted && !document.querySelector('#assistant-question').value"));
  await run("voiceTest.click('Speak')");
  await run("voiceTest.mic.onerror({error:'not-allowed'})");
  check("permission denied permits typing", /please type instead/i.test((await state()).pageText));
  await run("voiceTest.block=true;voiceTest.answer='Withheld'");
  await ask("தாஜ்மஹால் எங்கே?");
  await sleep(600);
  check("localized withholding notice", /சரிபார்க்க/.test(await evaluate("voiceTest.spoken.at(-1).text")));
  await run("voiceTest.voices=['en-US']");
  await ask("தாஜ்மஹால் பற்றி");
  await sleep(600);
  check("missing language voice uses text fallback", /No matching browser voice/i.test((await state()).pageText));
  const prior = await evaluate("voiceTest.cancels");
  await run(`document.querySelector('[aria-labelledby="voice-replies-label"]').click()`);
  check("turning off playback cancels speech", await evaluate("voiceTest.cancels") > prior);
  await send("Page.removeScriptToEvaluateOnNewDocument", {identifier:injection.result.identifier});
  await send("Page.addScriptToEvaluateOnNewDocument", {source:
    "for(const key of ['SpeechRecognition','webkitSpeechRecognition','speechSynthesis']) Object.defineProperty(window,key,{value:undefined})"});
  await send("Page.reload");
  await sleep(2000);
  await setMode("Passages only");
  await run(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Speak').click()`);
  check("unsupported browser permits typing", /type your question/i.test((await state()).pageText));
  check("unsupported playback disabled", await evaluate(`document.querySelector('[aria-labelledby="voice-replies-label"]').disabled`));
  console.log("Voice simulations passed", checks.filter(c=>c.passed).length, "/", checks.length);
  ws.close();
  process.exit(checks.some(c=>!c.passed) ? 1 : 0);
}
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
check("description includes the temples", /Airavatesvara Temple at Darasuram/i.test(log1));
check("description badge rendered", /description/i.test(log1));
check("no unrelated chunks", !/relevance|matched because|retrieval-only mode/i.test(log1));
check("UNESCO deep link rendered", await evaluate(`!!document.querySelector('[role="log"] a[href*="whc.unesco.org/en/list/250"]')`));
check("one heritage record", (log1.match(/view heritage record/ig) ?? []).length === 1);
await ask("check the Saved itineraries then tell is plan is good");
const savedLog = (await state()).logText;
check("saved plan prompts mode switch", /use generated answer/i.test(savedLog) && !/Agrigento|Silk Roads/i.test(savedLog));
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Use Generated answer')?.click()`);
await sleep(350);
check("generated mode handles local plans", /most recently saved plan|no saved itinerary/i.test((await state()).logText));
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

// Optional outage simulation, restricted to an isolated local test tab.
if (process.argv.includes("--p1")) {
  if (new URL(target.url).origin !== "http://127.0.0.1:5183") throw Error("Expected local HTA");
  await send("Network.enable");
  await send("Network.setBlockedURLs", { urls: ["*127.0.0.1:8010/*"] });
  try {
    await setMode("Generated answer");
    await ask("What is Bharatanatyam?");
    check("saved dance guide", /rhythmic footwork/i.test((await state()).logText));
    await ask("What should I know before visiting a temple?");
    check("saved temple guide", /footwear area/i.test((await state()).logText));
    for (const [question, expected] of [
      ["Plan one day in Madurai", "Thirumalai Nayak Palace"],
      ["Which Chola temples can I visit near Thanjavur?", "Airavatesvara Temple at Darasuram"],
      ["What is Kutiyattam?", "Sanskrit theatre tradition"],
      ["Which living crafts are documented?", "Thatheras of Jandiala Guru"],
    ]) {
      await ask(question);
      check(question, (await state()).logText.includes(expected));
    }
    check("guide links", await evaluate(`document.querySelectorAll('[role="log"] a[href^="https://"]').length >= 6`));
    await setMode("Passages only");
    await ask("Tell me about the Taj Mahal");
    await sleep(700);
    const offline = (await state()).logText;
    check("offline catalogue with retry", /retry live answer/i.test(offline) && /white marble/i.test(offline));
    check("no internal network error", !/network_error|127[.]0[.]0[.]1:8010/.test(offline));
  } finally {
    await send("Network.setBlockedURLs", { urls: [] });
  }
  const before = (await state()).logText;
  await evaluate(`[...document.querySelectorAll('button')].find(b => /retry live answer/i.test(b.textContent))?.click()`);
  const after = (await waitUntilSettled(30000, before)).logText;
  check("retry replaces fallback", !/retry live answer/i.test(after) && (after.match(/view heritage record/ig) ?? []).length === 2);
  check("no duplicate user message", (after.match(/Tell me about the Taj Mahal/g) ?? []).length === 1);
  await send("Page.navigate", { url: "http://127.0.0.1:5183/" });
  await sleep(2500);
  const photos = await evaluate(`[...document.images].map(i => i.currentSrc || i.src)`);
  check("responsive photos", photos.some(src => /\/thumb\/|\/unesco\/cards\//.test(src)) &&
    photos.every(src => !src.includes("wikimedia.org") || src.includes("/thumb/") || src.endsWith(".svg")));
}

// Simulate an accepted stream that stops sending data, including heartbeats.
if (process.argv.includes("--idle")) {
  if (new URL(target.url).origin !== "http://127.0.0.1:5183") throw Error("Expected local HTA");
  await send("Page.navigate", { url: "http://127.0.0.1:5183/assistant" });
  await sleep(2000);
  await setMode("Passages only");
  await evaluate(`(() => {
    const original = window.fetch;
    window.restoreHtaFetch = () => { window.fetch = original; };
    window.fetch = (url, options) => {
      if (!String(url).endsWith('/v1/assistant/stream')) return original(url, options);
      window.idleStarted = performance.now();
      return Promise.resolve(new Response(new ReadableStream({
        start(controller) {
          options.signal.addEventListener('abort', () => {
            window.idleMs = performance.now() - window.idleStarted;
            controller.error(new DOMException('Aborted', 'AbortError'));
          }, {once: true});
        }
      }), {headers: {'Content-Type': 'text/event-stream'}}));
    };
  })()`);
  try {
    const before = (await state()).logText;
    await ask("Tell me about the Taj Mahal");
    const result = await waitUntilSettled(60000, before);
    const ms = await evaluate("window.idleMs");
    check("silent stream aborted after 45 seconds", ms >= 44500 && ms < 55000, String(ms));
    check("idle timeout offers catalogue and retry", !result.pending &&
      /retry live answer/i.test(result.logText) && /white marble/i.test(result.logText));
  } finally {
    await evaluate("window.restoreHtaFetch()");
  }
}

const failed = checks.filter((c) => !c.passed);
console.log(`\n=== ${checks.length - failed.length}/${checks.length} browser checks passed ===`);
ws.close();
process.exit(failed.length === 0 ? 0 : 1);

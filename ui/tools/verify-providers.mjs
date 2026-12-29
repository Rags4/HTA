import test from "node:test";
import assert from "node:assert/strict";
import { createRouter, ProviderUnavailable } from "../server/providers.ts";

const env = {
  HTA_RUNPOD_ENABLED: "true",
  HTA_RUNPOD_URL: "https://example-8010.proxy.runpod.net",
  HTA_RUNPOD_TOKEN: "x".repeat(43),
  HTA_HOSTED_ENABLED: "true",
  HTA_LLM_API_KEY: "dummy-server-credential",
};
const input = { mode: "ai", question: "Tell me about Hampi", detail: "short", language: "en" };
const sources = [{ rank: 1, text: "Hampi was a capital." }];
const ok = { status: "ok", text: "Hampi was a capital. [Source 1]", sources };
const unavailable = async () => { throw new ProviderUnavailable(); };

function fixture() {
  const calls = [];
  const adapters = {
    local: { generate: async () => { calls.push("local"); return ok; }, retrieve: unavailable },
    runpod: { generate: async () => { calls.push("runpod"); return ok; }, retrieve: unavailable },
    catalogue: async () => { calls.push("catalogue"); return sources; },
    hosted: {
      authorize: async () => { calls.push("budget"); return true; },
      generate: async (ctx, config, rows) => {
        calls.push("hosted");
        assert.equal(config.token, env.HTA_LLM_API_KEY);
        assert.equal(rows, sources);
        return ok.text;
      },
      validate: async (_, text, rows) => {
        calls.push("validate");
        return text === ok.text && rows === sources;
      },
    },
  };
  return { adapters, calls };
}

test("development prefers the local HTA server", async () => {
  const { adapters, calls } = fixture();
  assert.deepEqual(await createRouter({ ...env, NODE_ENV: "development" }, adapters).route(input), ok);
  assert.deepEqual(calls, ["local"]);
});

test("production never uses the developer machine or leaks keys", async () => {
  const { adapters, calls } = fixture();
  const router = createRouter(env, adapters);
  assert.deepEqual(await router.route(input), ok);
  assert.deepEqual(calls, ["runpod"]);
  const output = JSON.stringify(router.configuration());
  for (const secret of [env.HTA_LLM_API_KEY, env.HTA_RUNPOD_TOKEN, env.HTA_RUNPOD_URL])
    assert.ok(!output.includes(secret));
});

test("disabled providers, missing credentials, and missing adapters are unavailable", async () => {
  for (const settings of [{}, { HTA_HOSTED_ENABLED: "true" }, { HTA_RUNPOD_ENABLED: "true" }]) {
    const { adapters, calls } = fixture();
    assert.equal((await createRouter(settings, adapters).route(input)).status, "unavailable");
    assert.deepEqual(calls, []);
  }
  assert.equal((await createRouter(env, {}).route(input)).status, "unavailable");
});

test("invalid policies and credential destinations fail at startup", () => {
  for (const change of [
    { HTA_PROVIDER_ORDER: "runpod,runpod" }, { HTA_PROVIDER_ORDER: "other" },
    { HTA_PROVIDER_ORDER: "local" }, { HTA_RUNPOD_ENABLED: "yes" },
    { HTA_LOCAL_ENABLED: "true", VERCEL_ENV: "preview", NODE_ENV: "development" },
    { VITE_HTA_LLM_API_KEY: "exposed" }, { HTA_PROVIDER_TIMEOUT_MS: "-1" },
    { HTA_LLM_BASE_URL: "https://api.deepseek.com.example.org" },
    { HTA_RUNPOD_URL: "https://example-8010.proxy.runpod.net@attacker.example" },
    { HTA_LLM_API_KEY: env.HTA_RUNPOD_TOKEN },
  ]) assert.throws(() => createRouter({ ...env, ...change }, {}));
});

test("Runpod outage falls back to independent evidence, budget, hosted, validation", async () => {
  const { adapters, calls } = fixture();
  adapters.runpod.generate = unavailable;
  assert.deepEqual(await createRouter(env, adapters).route(input), ok);
  assert.deepEqual(calls, ["catalogue", "budget", "hosted", "validate"]);
});

test("passage only never invokes generation or budget checks", async () => {
  const { adapters, calls } = fixture();
  const result = await createRouter(env, adapters).route({ ...input, mode: "retrieval" });
  assert.deepEqual(result, { status: "passages", sources });
  assert.deepEqual(calls, ["catalogue"]);
});

test("a reachable search can supply evidence when chat is down", async () => {
  const { adapters, calls } = fixture();
  adapters.runpod.generate = unavailable;
  adapters.runpod.retrieve = async () => sources;
  assert.deepEqual(await createRouter(env, adapters).route(input), ok);
  assert.deepEqual(calls, ["budget", "hosted", "validate"]);
});

test("no hosted call without evidence or budget", async () => {
  for (const expected of ["insufficient_evidence", "access_denied", "unavailable"]) {
    const { adapters, calls } = fixture();
    adapters.runpod.generate = unavailable;
    if (expected === "insufficient_evidence") adapters.catalogue = async () => [];
    if (expected === "access_denied") adapters.hosted.authorize = async () => false;
    if (expected === "unavailable") delete adapters.catalogue;
    assert.equal((await createRouter(env, adapters).route(input)).status, expected);
    assert.ok(!calls.includes("hosted"));
  }
});

test("withheld claims and unexpected errors never trigger a second provider", async () => {
  for (const status of ["withheld", "insufficient_evidence", "unavailable"]) {
    const { adapters, calls } = fixture();
    adapters.runpod.generate = async () => {
      if (status === "unavailable") throw Error(env.HTA_LLM_API_KEY);
      return { status };
    };
    assert.deepEqual(await createRouter(env, adapters).route(input), { status });
    assert.deepEqual(calls, []);
  }
});

test("failed hosted grounding does not expose generated text", async () => {
  const { adapters } = fixture();
  adapters.hosted.validate = async () => false;
  const router = createRouter({ ...env, HTA_PROVIDER_ORDER: "hosted" }, adapters);
  assert.deepEqual(await router.route(input), { status: "withheld" });
});

test("timeouts abort work, respect cooldown, then restore the primary", async () => {
  let time = 0;
  let attempts = 0;
  let signal;
  const { adapters } = fixture();
  adapters.runpod.generate = async ctx => {
    if (++attempts > 1) return ok;
    signal = ctx.signal;
    return new Promise(() => {});
  };
  const router = createRouter({ ...env, HTA_PROVIDER_TIMEOUT_MS: "100" }, adapters, () => time);
  assert.deepEqual(await router.route(input), ok);
  assert.equal(signal.aborted, true);
  assert.deepEqual(await router.route(input), ok);
  assert.equal(attempts, 1);
  time = 60001;
  assert.deepEqual(await router.route(input), ok);
  assert.equal(attempts, 2);
});

test("cancellation stops failover", async () => {
  const { adapters, calls } = fixture();
  const controller = new AbortController();
  adapters.runpod.generate = async () => { controller.abort(); return unavailable(); };
  assert.deepEqual(await createRouter(env, adapters).route(input, controller.signal), { status: "cancelled" });
  assert.deepEqual(calls, []);
});

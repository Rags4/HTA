import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import snapshot from "../src/data/unesco.snapshot.json" with { type: "json" };
import { createAssistantRouter, searchCatalogue } from "../server/catalogue.ts";
import { ProviderUnavailable } from "../server/providers.ts";

const request = { question: "Tell me about Hampi", mode: "retrieval", language: "en", detail: "short" };

test("all bundled names resolve to the original record with valid citation destinations", () => {
  const records = [...snapshot.worldHeritage, ...snapshot.intangibleHeritage];
  assert.equal(records.length, 2122);
  for (const record of records) {
    const result = searchCatalogue(record.name).find(row => row.chunkId === "catalogue:" + record.id);
    assert.ok(result, record.name);
    assert.ok(result.text.includes(record.summary.trim()));
    assert.equal(result.metadataOnly, !record.summary.trim());
    assert.equal(result.unescoId, result.dataset === "whc" ? record.sourceRecordId : null);
    const url = new URL(result.sourceUrl);
    assert.equal(url.protocol, "https:");
    assert.equal(url.host, result.dataset === "whc" ? "whc.unesco.org" : "ich.unesco.org");
  }
});

for (const [file, field, count] of [
  ["evaluation/golden_qa", "expected_unesco_id", 40], ["tools/heritage_qa", "site", 100],
]) {
  test("rank one for " + count + " local questions in " + file, () => {
    const data = readFileSync(new URL("../../backend/" + file + ".jsonl", import.meta.url), "utf8");
    const cases = data.trim().split("\n").map(line => JSON.parse(line));
    assert.equal(cases.length, count);
    for (const sample of cases) {
      const [top] = searchCatalogue(sample.question);
      assert.equal(top?.unescoId, sample[field], sample.question);
      if (sample.anchor) assert.ok(top.text.includes(sample.anchor), sample.question);
    }
  });
}

test("BM25 retrieves descriptive questions with no explicit site name", () => {
  const rows = searchCatalogue("white marble mausoleum Agra", 2);
  assert.equal(rows[0].unescoId, "252");
  assert.deepEqual(rows.map(r => r.rank), [1, 2]);
  assert.ok(rows[0].score > rows[1].score);
  assert.deepEqual(searchCatalogue("white marble mausoleum Agra", 2), rows);
});

test("name matching handles shorthand, accents, whitespace and single edits", () => {
  for (const [q, id] of [["Tajmahal", "252"], ["Taj Mahall", "252"], ["Machu Pichu", "274"],
    ["Mamallapuram", "249"], ["  HUMAYUN’S  TOMB  ", "232"], ["Brasília", "445"]]) {
    assert.equal(searchCatalogue(q)[0]?.unescoId, id, q);
  }
  assert.deepEqual(searchCatalogue("Taj Mahal and Agra Fort").map(r => r.unescoId).sort(), ["251", "252"]);
});

test("country and category constrain catalogue lists", () => {
  const rows = searchCatalogue("cultural heritage in Cambodia");
  assert.ok(rows.length > 1);
  assert.ok(rows.every(r => r.category === "Cultural" && r.country.includes("Cambodia")));
  assert.ok(searchCatalogue("national parks in India").every(r => r.country.includes("India")));
});

test("empty, unrelated, excessive and malformed queries", () => {
  for (const q of ["", "?", "Tell me about Atlantis", "explain quantum physics", "x".repeat(2001)])
    assert.deepEqual(searchCatalogue(q), []);
  assert.throws(() => searchCatalogue("Hampi", 11), RangeError);
  assert.throws(() => searchCatalogue("Hampi", NaN), RangeError);
});

test("offline passages need no FastAPI, LLM, API key or network", async () => {
  const router = createAssistantRouter({});
  const result = await router.route(request);
  assert.equal(result.status, "passages");
  assert.equal(result.sources[0].unescoId, "241");
  assert.equal((await router.route({ ...request, mode: "ai" })).status, "unavailable");
  assert.equal((await router.route({ ...request, question: "Atlantis" })).status, "insufficient_evidence");
  const yoga = await router.route({ ...request, question: "Yoga" });
  assert.equal(yoga.sources[0].dataset, "ich");
  assert.match(yoga.sources[0].sourceUrl, /^https:\/\/ich\.unesco\.org\//);
});

test("unreachable FastAPI uses real catalogue evidence before simulated hosted generation", async () => {
  let calls = 0;
  const down = async () => { throw new ProviderUnavailable(); };
  const router = createAssistantRouter({ NODE_ENV: "development", HTA_HOSTED_ENABLED: "true",
    HTA_LLM_API_KEY: "test-only" }, {
    local: { retrieve: down, generate: down },
    hosted: {
      authorize: async () => { calls++; return true; },
      generate: async (_, __, evidence) => {
        assert.match(evidence[0].text, /Vijayanagar/);
        return "Hampi [Source 1]";
      },
      validate: async () => true,
    },
  });
  assert.equal((await router.route(request)).status, "passages");
  assert.equal(calls, 0);
  const ai = { ...request, mode: "ai" };
  assert.equal((await router.route(ai)).status, "ok");
  assert.equal((await router.route({ ...ai, question: "Atlantis" })).status, "insufficient_evidence");
  const missing = { ...request, question: "Sebastia" };
  assert.equal((await router.route(missing)).sources[0].metadataOnly, true);
  assert.equal((await router.route({ ...missing, mode: "ai" })).status, "insufficient_evidence");
  assert.equal(calls, 1);
});

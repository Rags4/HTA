/** Network-independent evidence for the server router. No model or secret required. */
import snapshot from "../src/data/unesco.snapshot.json" with { type: "json" };
import translations from "./catalogueAliases.json" with { type: "json" };
import { createRouter, type Adapters, type Env } from "./providers.ts";
import type { RagSource } from "../src/services/apiClient.ts";

const aliases: Record<string, string[]> = translations;
const regions = new Intl.DisplayNames(["en"], { type: "region" });
const stop = new Set(("a an and are at about by can describe do does explain for from give history how i in is it " +
  "list me of on or please property site sites show some tell that the their this to was what when where which who why " +
  "world heritage unesco country information details overview known built").split(" "));

function tokens(value: string): string[] {
  // Fold Latin diacritics only. Removing all marks corrupts Indic vowel signs.
  return value.normalize("NFD").toLowerCase().replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFC").match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? [];
}

function terms(value: string) {
  return tokens(value).filter(t => t.length > 1 && !stop.has(t));
}

export type Passage = RagSource & {
  dataset: "whc" | "ich";
  sourceUrl: string;
  metadataOnly: boolean;
};
type Entry = Omit<Passage, "rank" | "score" | "scoreLabel">;
type Name = { id: number; words: string[] };

// Allow one edit in a long Latin name. Avoid guessing short or Indic names.
function near(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

function buildIndex() {
  const docs: Entry[] = [];
  const lengths: number[] = [];
  const postings = new Map<string, [number, number][]>();
  const names = new Map<string, Name[]>();
  const spellings = new Map<string, Set<number>>();
  const countries = new Map<string, Set<number>>();
  let total = 0;
  for (const row of [...snapshot.worldHeritage, ...snapshot.intangibleHeritage]) {
    const whc = "category" in row;
    const id = docs.length;
    const country = row.countries.split(",").map(c => c.trim()).filter(Boolean)
      .map(c => /^[A-Z]{2}$/.test(c) ? regions.of(c) ?? c : c).join(", ") || (whc ? row.statesParties : "");
    const category = whc ? row.category : "Intangible";
    for (const name of country.split(", ")) {
      const key = tokens(name).join(" ");
      if (!key) continue;
      const ids = countries.get(key) ?? new Set<number>();
      ids.add(id);
      countries.set(key, ids);
    }
    const summary = row.summary.trim();
    const fields = ["Heritage Site: " + row.name, country && "Country: " + country,
      category && "Category: " + category, row.yearInscribed && "Inscription year: " + row.yearInscribed,
      summary && "Short Description: " + summary];
    docs.push({
      dataset: whc ? "whc" : "ich", chunkId: "catalogue:" + row.id,
      unescoId: whc ? row.sourceRecordId : null, siteName: row.name, country, category,
      metadataOnly: !summary, text: fields.filter(Boolean).join("\n\n"),
      sourceUrl: whc ? "https://whc.unesco.org/en/list/" + row.sourceRecordId + "/" : row.sourceUrl,
    });
    const labels = new Set([row.name, ...(whc ? aliases[row.sourceRecordId] ?? [] : [])]);
    for (const label of labels) {
      const words = tokens(label);
      if (!words.length || (words.length === 1 && (stop.has(words[0]) || words[0].length < 3))) continue;
      const bucket = names.get(words[0]) ?? [];
      bucket.push({ id, words });
      names.set(words[0], bucket);
      const compact = words.join("");
      if (/^[a-z]{6,64}$/.test(compact)) {
        const ids = spellings.get(compact) ?? new Set<number>();
        ids.add(id);
        spellings.set(compact, ids);
      }
    }
    const body = terms([summary, country, category, whc ? "" : row.domains, row.yearInscribed].join(" "));
    const title = terms(row.name);
    const counts = new Map<string, number>();
    for (const word of body) counts.set(word, (counts.get(word) ?? 0) + 1);
    for (const word of title) counts.set(word, (counts.get(word) ?? 0) + 4);
    lengths.push(body.length + title.length);
    total += lengths[id];
    for (const [term, tf] of counts) {
      const list = postings.get(term) ?? [];
      list.push([id, tf]);
      postings.set(term, list);
    }
  }
  return { docs, lengths, postings, names, countries, spellings, average: total / docs.length };
}

let cached: ReturnType<typeof buildIndex> | undefined;

export function searchCatalogue(question: string, limit = 5): Passage[] {
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) throw RangeError("Expected 1–10 passages");
  if (!question.trim() || question.length > 2000) return [];
  const { docs, lengths, postings, names, countries, spellings, average } = cached ??= buildIndex();
  const words = tokens(question);
  const exact = new Map<number, number>();
  // Longest title at each position wins. Keep distinct sites in comparisons.
  for (let pos = 0; pos < words.length; pos++) {
    const matches = names.get(words[pos])?.filter(m => m.words.every((w, j) => w === words[pos + j]));
    if (!matches?.length) continue;
    const width = Math.max(...matches.map(m => m.words.length));
    for (const m of matches) if (m.words.length === width) exact.set(m.id, width);
    pos += width - 1;
  }

  const query = [...new Set(terms(question))];
  const phrase = " " + words.join(" ") + " ";
  const countryMatches = [...countries].filter(([name]) => phrase.includes(" " + name + " "));
  const filters = ["natural", "mixed", "cultural", "intangible"].filter(c => query.includes(c));
  if (!exact.size && !countryMatches.length) {
    const compact = query.join("");
    if (/^[a-z]{6,64}$/.test(compact)) {
      const candidates = spellings.get(compact) ?? new Set<number>();
      if (!candidates.size) {
        for (const [spelling, ids] of spellings) {
          if (near(compact, spelling)) for (const id of ids) candidates.add(id);
        }
      }
      if (candidates.size === 1) for (const id of candidates) exact.set(id, 1);
    }
  }
  const scores = new Map<number, number>();
  const hits = new Map<number, number>();
  for (const term of query) {
    const list = postings.get(term);
    if (!list) continue;
    const idf = Math.log(1 + (docs.length - list.length + 0.5) / (list.length + 0.5));
    for (const [id, tf] of list) {
      if (exact.size && !exact.has(id)) continue;
      if (!exact.size && countryMatches.length && !countryMatches.some(([, ids]) => ids.has(id))) continue;
      if (!exact.size && filters.length === 1 && docs[id].category?.toLowerCase() !== filters[0]) continue;
      const norm = 1.2 * (0.25 + 0.75 * lengths[id] / average);
      scores.set(id, (scores.get(id) ?? 0) + idf * tf * 2.2 / (tf + norm));
      hits.set(id, (hits.get(id) ?? 0) + 1);
    }
  }
  for (const [id, width] of exact) scores.set(id, (scores.get(id) ?? 0) + 20 + width);
  const required = query.length <= 1 ? 1 : Math.max(2, Math.ceil(query.length / 2));
  return [...scores].filter(([id]) => exact.has(id) || (hits.get(id) ?? 0) >= required)
    .sort(([a, x], [b, y]) => y - x || a - b).slice(0, limit)
    .map(([id, score], i) => ({
      ...docs[id], rank: i + 1, score,
      scoreLabel: "Catalogue relevance (BM25 and name matching), not confidence",
    }));
}

export const catalogue: NonNullable<Adapters["catalogue"]> = async ({ request, signal }) => {
  signal.throwIfAborted();
  const rows = searchCatalogue(request.question, request.top_k);
  if (request.mode === "retrieval") return rows;
  return rows.filter(r => !r.metadataOnly).map((r, i) => ({ ...r, rank: i + 1 }));
};

export function createAssistantRouter(env: Env, adapters: Omit<Adapters, "catalogue"> = {}) {
  return createRouter(env, { ...adapters, catalogue });
}

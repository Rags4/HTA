# Factual-accuracy evaluation

`golden_qa.jsonl` — 40 questions scored by `backend/tools/evaluate_accuracy.py`.

## Provenance (no invented facts)

| Kind | Count | How the expectation is derived |
|---|---|---|
| `country` | 20 | "Which country is *X* in?" — answer is the `country_or_state_as_listed` field **of that property in the frozen mapping** |
| `category` | 10 | "Is *X* cultural, natural or mixed?" — answer is the `category` field in the mapping |
| `topic` | 10 | The topical queries from `tools/verify_rag.py`, scored on retrieval/grounding/citation only |

Coverage: **11 countries**, 10 India properties and 10 non-India properties, sampled
with a deterministic stride over the sorted property ids — no hand-picking, and
nothing comes from an author's memory.

Each record:

```json
{"id":"Q000","kind":"country","question":"…","expected_unesco_id":"945",
 "must_contain":["India"],"notes":"metadata-derived"}
```

## What is measured

| Axis | Meaning |
|---|---|
| `hit@1`, `hit@k`, `MRR` | the expected property appears in the retrieved sources |
| `avg_distinct_properties` | source diversity (should stay above 1) |
| `grounded_rate` | answer passed the deterministic grounding check |
| `citation_valid_rate` | at least one citation is present and every parsed `[Source N]` refers to an existing source |
| `citation_supports_rate` | at least one cited source belongs to the expected property |
| `fact_ok_rate` | the expected country/category string appears in the answer |

AI metrics are reported **only** over the questions actually generated
(`--limit`), never extrapolated to the whole set.

## Run

```powershell
$py = 'python'
& $py backend/tools/evaluate_accuracy.py                 # retrieval, all 40 — fast
& $py backend/tools/evaluate_accuracy.py --ai --limit 3  # sample AI answers — slow
```

For a complete run, use the project root and a fresh report path.

~~~powershell
& $py -X utf8 backend/tools/evaluate_accuracy.py --ai --report temp/accuracy.json
& $py -X utf8 backend/tools/review_accuracy.py temp/accuracy.json --evidence
& $py -X utf8 backend/tools/check_abstentions.py
~~~

Exit code 0 requires hit@1 ≥ 90% and hit@k ≥ 95%. With AI enabled, all requested
answers must complete, 100% must have valid references, at least 95% must cite
the target property and at least 95% of applicable answers must contain
the expected value. Code 1 means a threshold failed. Code 2 means the run failed.
The replay command checks stored passages without generating new answers.
Inspect every topical claim and abstention manually before signing off.

## Limits

- 40 questions is a smoke-grade set, not a benchmark. It can detect a
  regression, not certify accuracy.
- The fact check matches the expected country/category at word boundaries. It does
  not verify every claim in an answer.
- Grounding remains a **lexical** tripwire — a fluent wrong answer with no new
  numbers, names or citations can still pass.

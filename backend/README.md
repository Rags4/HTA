# HTA backend

Task 1 scope: **load the existing RAG index and freeze the answer contract.**
No HTTP API, no GIS, no voice, no UI changes in this stage.

## What this code does

| Module | Responsibility |
|---|---|
| `hta_core/config.py` | Resolve and validate RAG asset paths from env vars |
| `hta_core/errors.py` | Typed error hierarchy (`RagUnavailable` → 503, `InvalidQuestion` → 422, …) |
| `hta_core/deps.py` | Lazy `faiss` / `numpy` / `ollama` imports with install hints |
| `hta_core/rag/index_store.py` | Load index + mapping **once**, assert they match |
| `hta_core/rag/embedder.py` | Query embedding via Ollama `bge-m3` (1024-d) |
| `hta_core/rag/retriever.py` | `retrieve(question, top_k=5)` → ranked chunks |
| `hta_core/rag/prompt.py` | Prompt ported verbatim from the notebook |
| `hta_core/rag/answerer.py` | `answer()` via Ollama `qwen3:8b`, with citations |
| `hta_core/rag/service.py` | `RagService` facade (the only thing FastAPI will touch) |
| `tools/verify_rag.py` | 10 golden queries, pass/fail report |

## Read-only guarantee

* The index is opened with `faiss.read_index`; the mapping with `json.load`.
* There is **no** `faiss.write_index`, `json.dump` or `open(..., "w")` anywhere
  in `hta_core/`.
* No corpus vectors are recomputed — only the ten query strings are embedded.

## Install (do not run until approved)

```powershell
$py = 'python'
& $py -m pip install --dry-run "faiss-cpu==1.16.1" "ollama==0.6.5" "numpy==2.4.6"
& $py -m pip install "faiss-cpu==1.16.1" "ollama==0.6.5" "numpy==2.4.6"
```

`numpy==2.4.6` is passed deliberately: it is already installed and must not be
upgraded (numpy 2.5+ has no Python 3.11 wheel).

## Run the verification

```powershell
$py = 'python'
& $py backend/tools/verify_rag.py
& $py backend/tools/verify_rag.py --json
```

Exit codes: `0` all cases pass · `1` a retrieval miss · `2` harness could not run
(config, missing package, Ollama down, or a fixture whose ID is not in the corpus).

**Prerequisites:** Ollama running at `OLLAMA_HOST` with `bge-m3` and `qwen3:8b`
pulled. The harness verifies the expected UNESCO ID exists in the corpus before
running, so a bad fixture is reported as `INVALID`, never as a retrieval miss.

## Configuration

Copy `.env.example` to `.env` (not committed) or export the variables directly:

| Variable | Default |
|---|---|
| `HTA_RAG_DIR` | `<repo>/data/processed/whc001_rag_documents` |
| `HTA_FAISS_INDEX` | `$HTA_RAG_DIR/whc001_faiss.index` |
| `HTA_FAISS_MAPPING` | `$HTA_RAG_DIR/whc001_faiss_mapping.json` |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` |
| `HTA_EMBED_MODEL` | `bge-m3` |
| `HTA_CHAT_MODEL` | `qwen3:8b` |
| `HTA_EMBEDDING_DIM` | `1024` |
| `HTA_TOP_K` | `5` |
| `HTA_MAX_QUESTION_CHARS` | `2000` |
| `HTA_GROUNDING_MIN_COVERAGE` | `0.55` |
| `HTA_GROUNDING_MIN_ENTITY_SUPPORT` | `0.85` |
| `HTA_GROUNDING_STRICT` | `true` (withhold failed answers) |
| `HTA_MAX_OUTPUT_TOKENS_SHORT` | `128` (caps generation time; 32+) |
| `HTA_MAX_OUTPUT_TOKENS_DETAILED` | `384` (must be ≥ the short cap) |
| `HTA_EMBED_KEEP_ALIVE` | `15m` (per-request keep-alive for `bge-m3`; empty = server default) |
| `HTA_WARMUP` | `false` (load the chat model in a background thread at startup) |
| `HTA_MAX_CHUNKS_PER_PROPERTY` | `2` (diversifies results: one site can no longer fill the whole top-k) |
| `HTA_LEXICAL_NAME_BOOST` | `true` (promotes a property the question names explicitly; ordering only, scores unchanged) |
| `HTA_SITES_GEOJSON` | `data/raw/whc001.geojson` (1,273 UNESCO properties) |
| `HTA_WEATHER_ENABLED` | `true` (Open-Meteo adapter for `/v1/weather`) |
| `HTA_WEATHER_TTL_SECONDS` | `900` (per-coordinate forecast cache) |
| `HTA_WEATHER_TIMEOUT_SECONDS` | `6` |
| `HTA_WEATHER_BASE_URL` | `https://api.open-meteo.com/v1/forecast` |
| `HTA_OSM_POIS` | `data/processed/osm/pois.parquet` (built by `tools/ingest_osm_pois.py`) |

**Ordering note.** With the name boost on, `sources` are ordered by relevance of
*intent*, not strictly by cosine score: a property the question names can rank
first with a lower score than rank 2. `rank` is authoritative for display;
`sources[].score` remains the untouched cosine similarity.
| `HTA_API_HOST` | `127.0.0.1` |
| `HTA_API_PORT` | `8010` |
| `HTA_CORS_ORIGINS` | `http://127.0.0.1:5183,http://localhost:5183` |
| `HTA_API_DOCS` | `true` |
| `HTA_MAX_CONCURRENT_AI` | `2` |

---

# HTTP API (Stage 6-A)

## Start the local stack on Windows

From the project root in PowerShell, run `./Start-HTA.ps1`. Open
[the assistant](http://127.0.0.1:5183/assistant) after the readiness message.
Run the launcher again after a reboot. It reuses listening services and checks
the two installed Ollama models, API health, strict grounding and frontend.
It does not install dependencies, stop existing services or register a Windows service.
New process logs are under `temp/`. If an outdated API is running, stop that
instance before launching again.

The launcher prefers the project's Windows .venv, then python.exe on PATH.
Activate hta_ai first if using Conda. Use `-Python 'path\to\python.exe'` for another prepared environment or
`-ChatModel 'model:tag'` to select an installed chat model. The local default
is Qwen3 8B. The FAISS index requires the original BGE-M3 embedding model.

Short answers use up to 500 characters per passage in the model prompt.
Detailed mode keeps full passages. The source cards retain the retrieved text
in both modes. Some English questions about unspecified places or terms absent
from the passages return clarification immediately. To run offline regression
checks from the backend directory, use `python -m tools.verify_p0`.

FastAPI layer over the same `RagService`. One worker, one `IndexStore`, one
service created during application lifespan.

```powershell
cd backend
& 'python' -m hta_api
# → http://127.0.0.1:8010
```

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | index stats, model availability, limits (`status`: `ok`\|`degraded`) |
| POST | `/v1/assistant/query` | both response modes |
| GET | `/docs` | Swagger UI |
| GET | `/openapi.json` | OpenAPI schema |
| GET | `/v1/locations/sites` | 1,273 UNESCO properties; filters `country`, `category`, `bbox`, `limit`, `offset` |
| GET | `/v1/locations/sites/{id}` | one property by id (`whc-250`) |
| GET | `/v1/locations/meta` | counts, 174 countries, categories |
| GET | `/v1/weather?lat&lng&hours` | Open-Meteo forecast, cached 15 min, `provider_unavailable` on failure |
| GET | `/v1/locations/nearby?lat&lng&radius_m&categories` | OSM POIs via DuckDB, nearest first, ODbL attribution |

## `POST /v1/assistant/query`

```json
{ "question": "Which temples make up the Great Living Chola Temples?",
  "mode": "ai", "language": "en", "detail": "short", "top_k": 5 }
```

* `mode`: `ai` (default) or `retrieval`. Retrieval returns `"answer": null` and
  never calls the chat model.
* `detail`: `short` (default) or `detailed`.
* `top_k`: 1–20.

Response is the Stage 5 envelope unchanged: `mode`, `question`, `language`,
`detail`, `answer`, `sources`, `meta`. In `ai` mode `answer.grounding` carries the
deterministic grounding report; it is a **lexical tripwire, not a guarantee of
factual correctness**.

Retrieval scores are relevance, never confidence: each source carries
`score_label`.

## Streaming (SSE) — Stage 6-B

`POST /v1/assistant/stream` — additive; `/query` is unchanged.

```http
POST /v1/assistant/stream
{ "question": "…", "mode": "ai", "language": "en", "detail": "short", "top_k": 5 }
Content-Type: text/event-stream
```

Event order:

| Event | Data | When |
|---|---|---|
| `meta` | mode, question, language, detail, top_k, llm_called, index | immediately |
| `sources` | sources[] (verbatim chunks), retrieved, distinct_properties, latency_ms | immediately after retrieval |
| `delta` | `{"text": "…"}` | AI mode, one checked reply by default |
| `grounding` | full grounding report | AI mode, after the last delta |
| `done` | latency_ms, llm_called, grounded, withheld, model, chars | last |
| `error` | `{"error": {code, message, retryable, mode}}` | only if a failure occurs mid-stream |

Retrieval mode emits `meta → sources → done` and **never** calls the LLM.
Invalid requests and a missing chat model are rejected **before** the body
starts, so they still return the normal JSON 422/503 with `Retry-After`.

```python
import httpx
with httpx.stream("POST", "http://127.0.0.1:8010/v1/assistant/stream",
                  json={"question": "…", "mode": "ai"}, timeout=None) as r:
    for line in r.iter_lines():
        if line.startswith("data:"):
            print(line[5:])
```

**Previous advisory-mode measurement:** 59 deltas for a 224-char answer. Time-to-first-token
was **259 s of a 291 s total** on a cold model — prefill and model load, not
generation, dominate. Streaming therefore helps mostly once the model is warm;
it does not by itself remove the long wait. Warm-up at boot and `keep_alive`
are the next levers.

**`HTA_GROUNDING_STRICT=true`** (default) buffers the answer until the verdict is known,
so the deltas arrive only after the check and an ungrounded answer can still be
withheld (one `delta` carrying the withheld notice, `done.withheld=true`).

## Building the OSM POI store (Stage 4.4)

`/v1/locations/nearby` is served from a Parquet file that DuckDB queries
directly. The snapshot is included. To prepare a new candidate in a separate working copy, use the following procedure.

```powershell
# 1. Official extract (1.6 GB, git-ignored)
curl.exe -L -o data/raw/osm/india-latest.osm.pbf `
  https://download.geofabrik.de/asia/india/india-latest.osm.pbf

# 2. Scan it and keep POIs inside the default rectangle (~46 min on an i5-6300U)
python backend/tools/ingest_osm_pois.py

# 3. Verify
python backend/tools/verify_pois.py
```

**Coverage is a rectangle, not a state boundary.** The default extract is
`75.5–80.6 E, 7.8–14.0 N`, which spans Tamil Nadu and Puducherry **and parts of
Karnataka (Bengaluru, Mysuru), Andhra Pradesh (Tirupati), Kerala (Kochi,
Thiruvananthapuram) and southern Telangana**. The service says
`administrative_clip: false` and reports the bbox rather than implying
state-boundary precision; clipping to state outlines needs a boundary polygon,
which this stage does not ship.

Result on this machine: **111,220 node POIs** (89,156 named) from 262.9 M nodes,
5.0 MB Parquet. That is **not** the region's total POI count:

- **Only `node` geometry is read.** Ways and relations are excluded, so large
  area features (park polygons, campuses, station buildings) are absent.
  Resolving way geometry needs a node-location cache that does not fit in 16 GB
  RAM.
- 22,064 of the kept nodes have no `name` tag and are returned with
  `name: null`.

The ingest writes `pois.meta.json` beside the Parquet; the API serves those
facts as its `coverage` object. `--write-meta` regenerates the sidecar from an
existing Parquet without rescanning.

Data: © OpenStreetMap contributors, **ODbL-1.0**. The attribution travels on
every response.

## Errors

Every non-2xx response uses one envelope:

```json
{ "error": { "code": "chat_model_unavailable", "message": "…", "retryable": true, "mode": "ai" } }
```

| Code | Status | Meaning |
|---|---|---|
| `invalid_question` | 422 | empty or whitespace question |
| `question_too_long` | 422 | exceeds `HTA_MAX_QUESTION_CHARS` |
| `invalid_mode` | 422 | unknown `mode` / `detail` |
| `validation_error` | 422 | malformed JSON or unknown field |
| `chat_model_unavailable` | 503 | chat model missing — retrieval still works |
| `rag_unavailable` | 503 | Ollama unreachable, or all generation slots busy |
| `internal_error` | 500 | configuration, index integrity or unexpected failure |

503 responses carry `Retry-After: 30`.

## Operational notes

* **`/docs` loads Swagger assets from a CDN.** Without internet the UI page will
  not render; `/openapi.json` still works. Set `HTA_API_DOCS=false` to disable both.
* **One worker only.** Each worker would load its own index; the model host is the
  bottleneck. Cold start is ~18 s, so a healthcheck needs a generous `start_period`.
* **AI latency is 20 s–5 min** on CPU (≈1.9 tok/s). Clients must use a long
  timeout. Streaming is planned for Stage 6-B.
* Handlers are sync on purpose: blocking FAISS/Ollama calls run in the threadpool,
  guarded by `HTA_MAX_CONCURRENT_AI`.
* Bind to `127.0.0.1` in development — there is no authentication yet.

## Tests

```powershell
$py = 'python'
& $py backend/tools/verify_api.py                # in-process, fast
& $py backend/tools/verify_api.py --with-ai      # adds one slow AI call
& $py backend/tools/verify_api.py --live http://127.0.0.1:8010
```

## Local startup and recovery

From the repository root on the HTA development machine, check existing processes before launching another copy. Run each long-lived service in a separate PowerShell terminal.

1. Run `ollama list`. If the service is down, start `ollama serve`. Confirm `bge-m3:latest` and `qwen3:8b` appear.
2. Check `Invoke-RestMethod http://127.0.0.1:8010/health`. If refused, use the backend launch command under HTTP API above. For code updates, stop the previous server with Ctrl+C in its own terminal before relaunching.
3. Require status `ok`, a populated index, embed_model_present and chat availability. HTTP 200 alone can indicate degraded service. Restore missing models or data before retesting.
4. Confirm `VITE_HTA_API_URL=http://127.0.0.1:8010` in `ui/.env.local`. If the UI is down, run `npm.cmd --prefix ui run dev -- --host 127.0.0.1 --port 5183 --strictPort`. Restart Vite after environment changes.
5. Run the live verification command above. In the assistant, test Passages only and Generated answer. Confirm sources and live status. The page retries readiness 30 seconds after each check, with a 10-second timeout. Reload for an immediate check.

## Environment note

`environment.yml` describes a clean-room rebuild named **`hta_backend`**. It is
not the existing `hta_ai` environment and must not be used to modify it.

## Optional BGE Reranker v2 M3

Disabled by default. From backend with the existing Python environment, install
the optional packages into an isolated folder and fetch the public INT8 ONNX
conversion. The downloader and loader verify both SHA-256 digests. Model source
is [onnx-community](https://huggingface.co/onnx-community/bge-reranker-v2-m3-ONNX/tree/6f5ff65298512715a1e669753bc754d2bc8f367b).
The cache is ignored by Git. Allow about 588 MB for the weights and tokenizer
plus runtime packages.

```powershell
python -m pip install --target .reranker/packages -r requirements-reranker.txt
$env:PYTHONPATH = "$(Resolve-Path .reranker/packages);$env:PYTHONPATH"
python -m tools.fetch_reranker
python -m tools.benchmark_reranker
$env:HTA_NEURAL_RERANK = 'true'
```

Launch the backend from that shell. Set HTA_NEURAL_RERANK=false and restart
to revert. The benchmark compares the same six queries using cached local
embeddings, excluding embedding time and answer generation. It requires Ollama
and the FAISS assets. The first neural query includes checksum and model loading.
Run python -m unittest tools.verify_rerank for offline regression tests.

Both retrieval-only and generated answers use the same shortlist. The encoder
scores up to six candidates per request, one pair at a time, with two CPU threads
and a 256-token pair limit. Longer passages may lose evidence at the end.
Explicit category constraints and the primary site description take precedence.
For site overviews only supporting passages are reranked. The displayed scores
remain original cosine similarities. Failed model loading or inference logs an
error and uses catalogue ranking until restart. No user questions are sent to
Hugging Face. Each backend process loads its own copy.

## Multilingual history and categories

Choose Tamil or Hindi as the reply language. Examples include மகாபலிபுரத்தின் வரலாறு என்ன?,
ताजमहल के बारे में बताइए and இயற்கை பாரம்பரிய தளங்கள் எவை?
The shared retrieval path resolves supported aliases to catalogue names.
History summaries cover Mahabalipuram, the Great Living Chola Temples, Hampi,
the Taj Mahal, Ellora Caves and Angkor. Country lookups use the same six records.
Category examples cover Natural, Cultural and Mixed across the index and preserve
official English names. Retrieval only returns the indexed English passages.

These brief translations are authored templates. History requires an exact
description excerpt, matching property ID and title. Validation scores refer to
the English evidence, not translation quality. Catalogue replies report
llm_called=false. Other questions retain normal generation and grounding.
Run python -m unittest tools.verify_multilingual tools.verify_voice with local
Ollama embeddings and FAISS available.

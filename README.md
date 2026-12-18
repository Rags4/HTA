# Heritage Tourism Assistant (HTA)

**HackNorth: Polar Edition · Round 2 · Open Innovation**
Team SMANCR · Ragavan S

HTA helps travellers and students explore heritage sites, check historical claims against UNESCO passages and find services near a destination. A visitor can read the original passages or request a locally generated answer with citations.

## Current progress

The prototype already supported heritage search, maps and regional nearby services before HackNorth. The results below come from local testing on 16 December 2026. The remaining work is planned for review.

| Area | Working prototype | Remaining work |
| --- | --- | --- |
| Heritage assistant | Ranked passages, cited answers, streaming and clarification for some ambiguous questions | Reduce generation time and test more questions |
| Map and travel | Global UNESCO catalogue, regional nearby search, coverage notices, weather integration and saved itineraries | Test provider outages and expand regional coverage |
| Voice | Browser speech recognition and playback prototype | Test English, Tamil and Hindi across devices, including text fallback |
| Deployment | Local API and browser checks | Verify a fresh installation, privacy controls, concurrent users and staging deployment |

## How it works

The React and TypeScript interface uses Vite and Leaflet. FastAPI receives the question and uses BGE-M3 through Ollama to create a search vector. FAISS ranks UNESCO passages. In generated mode, Qwen3 8B uses the retrieved context to compose a cited answer. Users can open source cards to check the evidence.

DuckDB searches a regional OpenStreetMap Parquet file. Open-Meteo supplies forecasts separately. A site can appear on the global map even when nearby service data is unavailable.

## Run locally

Use Python 3.11, Node.js with pnpm, Git LFS and Ollama. The commands below use PowerShell. Start Ollama first. If you already have the public checkout, begin with `git lfs pull` in its root.

~~~powershell
git lfs install
git clone https://github.com/Rags4/HTA.git
cd HTA
git lfs pull
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
ollama pull bge-m3
ollama pull qwen3:8b
cd backend
..\.venv\Scripts\python.exe -m hta_api
~~~

In another PowerShell terminal, start at the repository root.

~~~powershell
Invoke-RestMethod http://127.0.0.1:8010/health
cd ui
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
$env:VITE_HTA_API_URL = "http://127.0.0.1:8010"
pnpm install --frozen-lockfile
pnpm dev
~~~

Open [HTA](http://127.0.0.1:5183). Check [API health](http://127.0.0.1:8010/health) for a healthy service and 10,330 vectors. The default Ollama address is `http://127.0.0.1:11434`. Restart Vite after changing API settings.

## Demo walkthrough

1. Open Assistant and confirm the live backend is connected. Select **Passages only**.
2. Ask “What monuments are protected at Mahabalipuram?” Open the source cards and look for the Group of Monuments at Mahabalipuram, UNESCO property 249.
3. Switch to **Generated answer** and compare the citations with the underlying passages. Detailed answers can take several minutes on a CPU.
4. In a separate query, ask “When was the temple built?” HTA should ask for the temple name or location.
5. Open Map or Nearby. Compare a destination in Tamil Nadu with one outside the regional extract. The coverage notice distinguishes missing data from an empty search.

## Local evaluation

| Measure | Observed result |
| --- | --- |
| Expected site ranked first | 40 of 40 English questions |
| Answers citing the expected site | 40 of 40 |
| Country or category matched the catalogue | 30 of 30 applicable questions |
| Lexical grounding after rescoring the same answers | 38 of 40 |
| Median passage retrieval | 257 ms |
| Median AI query | 25.33 seconds |
| Detailed topical queries on CPU | 159–273 seconds |

The retrieval score measures site ranking on a fixed sample. A correct citation does not establish that every generated claim is accurate. Two answers retained wording-related warnings. User time savings and multilingual quality remain unmeasured.

These measurements predate the strict grounding default. See the [evaluation instructions](backend/evaluation/README.md) and [regional tests](backend/tools/verify_pois.py).

With Ollama running, use the following commands from the repository root. The live API check also requires FastAPI.

~~~powershell
.\.venv\Scripts\python.exe backend/tools/verify_assets.py .
.\.venv\Scripts\python.exe backend/tools/verify_api.py --live http://127.0.0.1:8010
pnpm --dir ui run typecheck
~~~

## Data and recovery

- [UNESCO WHC001](https://data.unesco.org/explore/dataset/whc001/) (CC BY-SA 4.0) supplies the catalogue. The project snapshot has 1,273 properties and 10,330 indexed passages.
- [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL) supply 111,220 regional nodes covering Tamil Nadu, Puducherry and parts of neighbouring states. The extract excludes ways and relations. Nearby results can be incomplete.
- [Open-Meteo](https://open-meteo.com/) supplies weather data. Forecast requests need an internet connection.

The public repository documents the catalogue, FAISS index, passage mapping and regional POI store as runtime assets. The Git LFS embedding export is for rebuilding the index. Model binaries and the original India PBF are external. Full archival verification and recovery require the matching PBF. Routine search uses the prepared assets.

If the API fails to start, check Ollama with `ollama list`, confirm both model tags and compare the paths in the [asset manifest](backend/assets.json). For a checkout missing runtime files, follow the [recovery guide](backend/ASSETS.md). See also [backend startup](backend/README.md#local-startup-and-recovery) and [frontend documentation](ui/README.md).

## Privacy and limitations

The browser stores favourites, itineraries and preferences locally. Nearby searches can use a selected site without device location permission. Local model inference still leaves external map, weather and browser speech services subject to their own data handling. Avoid sensitive input. Check current admission prices, opening hours and travel conditions with the relevant site authority.

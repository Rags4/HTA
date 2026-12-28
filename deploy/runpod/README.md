# HTA split deployment

Vercel imports only ui as a Vite project. Omit VITE_HTA_API_URL for catalogue mode.
The public frontend contains no API credentials.

## Backend implementation order

The same FastAPI endpoints should serve both paths. Keep the Vercel UI independent
of inference credentials. Phase A supports Ollama chat by default and opt-in OpenAI-compatible chat.
Both use private Ollama for BGE-M3 embeddings. No hosted requests are needed for CI.

### Phase A checks

From backend, with local Ollama running and OLLAMA_MODELS pointing to its store,
run python -m tools.inventory_phase_a. The ignored reports/phase-a-inventory.json
contains local paths, sizes, SHA-256 hashes, package versions and model digests.
Run python -m unittest tools.verify_providers tools.verify_p0 tools.verify_rerank
and the tools.verify_api and tools.verify_stream modules for regressions.

To opt into hosted chat, set HTA_LLM_PROVIDER=openai, HTA_CHAT_MODEL to the
provider model ID, HTA_LLM_BASE_URL to its HTTPS API base including the version
(e.g. https://example.invalid/v1) and HTA_LLM_API_KEY in server secrets.
The adapter appends /chat/completions and expects max_tokens and SSE with [DONE].
Only enable this for an approved provider. Questions and selected passages
leave the backend during generation. Health reports configuration only for hosted
chat. It does not authenticate or spend credits. Keep HTA_WARMUP=false.
HTA_MODEL_LOAD_MODE=preloaded prevents automatic pulls in container startup.
Hosted mode skips the Qwen check and download. Local development defaults remain.


| Priority | Work | Acceptance check |
| --- | --- | --- |
| 1 | Inventory model tags, digests, FAISS mapping, index, GeoJSON and POI files. Record checksums and expected embedding dimensions. | Fail on missing files, mismatched row counts or incompatible embeddings. |
| 2 | Establish a local API baseline using Ollama and the existing FastAPI service. | Verify model discovery, 1,024-dimensional BGE-M3 embeddings, retrieval, Qwen chat, SSE and citations. |
| 3 | Separate chat and embedding settings. Add hosted chat alongside local Ollama. Skip local chat downloads and probes in hosted mode. | Test credentials, failures, streaming and timeouts with mock responses. Keep BGE-M3 compatible with the original index. |
| 4 | Build Linux amd64 in GitHub Actions after checking included usage. Test startup with small fixtures, real data loading, health and retrieval. | No live provider keys or full weight downloads in CI. Passing CPU checks do not certify GPU execution. |
| 5 | Publish the tested image to GHCR after approval. | Record the immutable image digest and verify a clean pull. |
| 6 | Test hosted inference if desired and authorized. FastAPI, embeddings and FAISS still need a host. | Verify exact model availability, privacy, limits, price, citations and streaming against the baseline. |
| 7 | Prepare the GPU template, select storage and define the weight source before renting. | Document GPU fit, disk capacity, cold-start time, hourly and persistent costs and teardown. Obtain spending approval before provisioning. |
| 8 | On an approved Pod, attach storage at creation, stage or fetch models and verify the artifacts. | Run real inference, inspect ollama ps for GPU residency, restart and verify reuse without downloads. |
| 9 | Compare both paths, protect the API, then connect Vercel. | Check factual answers, retrieval, SSE, p50/p95 latency, cost, auth, rate limits, CORS, HTTPS and rollback. |

### Weight and data handling

- Current startup checks each tag with ollama show and pulls missing models.
  It reuses a complete Ollama store under /workspace/ollama. A tag lookup alone
  does not prove the expected digest or that weights are resident in VRAM.
- For a preloaded store, preserve manifests and blobs. For compatible GGUF files,
  import with a Modelfile and ollama create before the startup checks. Use
  HTA_MODEL_LOAD_MODE=preloaded to fail if required models are missing.
- Keep the current FAISS index and mapping together with their embedding model
  version. A different embedding model can require reindexing even at the same
  dimension. GeoJSON and OSM data stay on CPU/storage. The optional ONNX
  reranker is a separate artifact and is currently excluded.
- A hosted chat API does not supply HTA retrieval. Keep embeddings local or use
  a separately validated compatible service. Never send secrets to the browser.

## Runpod preparation

From the repository root build a Linux amd64 image with Docker BuildKit.
The image excludes the optional neural reranker and the large embeddings JSONL.
It reads the FAISS index and mapping, GeoJSON and OSM Parquet directly.

    docker build --platform linux/amd64 -f deploy/runpod/Dockerfile -t hta-api:local .

After approving hosting costs, publish to a private registry accessible by Runpod.
Use the image on a GPU Pod with persistent storage mounted at /workspace.
Keep the default command. Set HTA_CORS_ORIGINS to the Vercel production origin
including https and no trailing slash. Initial startup downloads bge-m3 and qwen3:8b.
Check GPU usage, /health, retrieval and streaming before connecting the frontend.

Keep Ollama private. The template defaults to a shared pilot token. Use an authenticated,
rate-limited HTTPS gateway to port 8010 before public use. CORS alone cannot
prevent direct API calls. Set VITE_HTA_API_URL on Vercel to that gateway origin
and redeploy. Never place Runpod or registry credentials in VITE variables.

## Phase C handoff

The local template.v2.json is a draft for Runpod REST v2 CreateTemplateRequest.
It pins the verified P15D image, disables SSH and Jupyter and requests no
public ports. Local Qwen needs no hosted API key.

1. Confirm the CORS origin matches https://hta-theta.vercel.app.
2. Before any paid operation, compare current prices and availability for a
   single NVIDIA GPU with 24 GB VRAM, 40 GB container disk and a proposed
   20 GB network volume. These are starting estimates, not reservations.
3. Choose a volume in the Pod's data center. Replace the placeholder volume ID
   in pod-storage.example.json and merge this fragment into the Pod request,
   never the template. Do not combine it with a host-local persistent mount.
4. Use auto to populate /workspace/ollama once, or preloaded after transferring
   the manifests and blobs. Check the active model digests against backend/assets.json.
   Inspect GPU residency during inference. Restart with preloaded and verify cache reuse.
5. Keep port 11434 private. Test /health and both assistant modes through a private
   connection. Add an authenticated, rate-limited gateway before enabling ingress.
   Review ongoing storage charges independently of GPU shutdown.

Offline validation uses jsonschema and a local copy of
https://docs.runpod.io/api-reference-v2/openapi.json
Run python deploy/runpod/check_template.py PATH_TO_SPEC from the project root.
This checks schema and configuration only. No Pod or template is created.

From backend, python -m tools.compare_phase_c compares native Ollama against
its local OpenAI-style endpoint. Both use the same Taj Mahal question and one
public source. The loopback client adds /no_think for Qwen3. A single sample
per mode is a compatibility check, not a throughput or accuracy benchmark.
For an explicitly approved paid test, put HTA_LLM_API_KEY in the ignored backend/.env
and run python -m tools.compare_phase_c --hosted-host api.deepseek.com.
Each invocation can send two billable requests. The comparison hardcodes
DeepSeek Flash for this provider. No automatic retry or top-up is performed.

### P08 and P09 private pilot

1. Rebuild the Linux image with the updated workflow and verify the GHCR digest.
   For future releases update the template pin only after verification.
2. Confirm live GPU stock and hourly cost, storage price and shutdown plan before
   provisioning. Choose one exact GPU and a network volume in the same data center.
   Create the Runpod secret HTA_ACCESS_TOKEN referenced by {{ RUNPOD_SECRET_HTA_ACCESS_TOKEN }} using 32 random bytes
   encoded as unpadded base64url. Keep this independent of provider credentials.
3. Render the REST v2 Pod body locally with the following command. It does not
   submit the body. Review the image provenance and mount before any paid create.

       python deploy/runpod/plan.py --origin https://hta-theta.vercel.app --digest sha256:88a70a570a4132ba764341f958936c1873ea3095c057d770288cfca7b2ceb58b --dc DC_ID --volume VOLUME_ID --gpu "EXACT GPU ID"

   Replace the origin with the lowercase production origin without a trailing slash.
   The only exposed port is 8010/http. Use auto for initial download to /workspace/ollama,
   then --mode preloaded for subsequent starts. The GPU check requires pinned
   BGE-M3 and Qwen3:8b manifests, 1024-dimensional embeddings and nonzero VRAM
   for each model at startup. Partial CPU offload remains possible. The FAISS
   index and mapping ship in the image. Neural reranking remains disabled.
4. Verify unauthenticated /health returns 401, then check authenticated /health,
   retrieval, query, streaming and locations via the HTTPS proxy. Confirm model
   VRAM in startup logs. Stop on a mismatch. Keep Ollama private.
5. Set VITE_HTA_PRIVATE_API=true and VITE_HTA_API_URL to the exact HTTPS proxy
   origin in Vercel and rebuild. Enter the pilot token at runtime on a trusted
   device. Reload clears in-memory access. Never put tokens in VITE variables.
   Shared pilot access has one quota of 60 requests per minute per worker.
   Rotate the secret and restart to revoke access. For a public rollout replace
   shared access with individual identities and enforce upstream abuse limits.
   To restore catalogue mode remove both Vite settings and redeploy.

### P10 rotation and monitoring

The planner requires the exact reviewed origin and image pin. Update the template
and its checks together when migrating domains. Keep deploy/runpod/.env local.
Discard stale browser forms after rotation. When funding is approved, create
HTA_ACCESS_TOKEN in Runpod using only the new value. Replacing the local file
does not revoke credentials already configured in a running service.

healthcheck.py is a standalone probe. Mount it read-only inside the API container
and run python /path/to/healthcheck.py with the same environment as the API.
It contacts only loopback and prints a status and elapsed milliseconds. Exit 1
means investigate authentication, model availability, strict grounding or index
integrity. Run at most once per minute to conserve the shared pilot quota.
No external monitoring service or scheduler is enabled. The probe is separate
from the pinned image. It does not test generation or GPU residency.

## P15A local verification

The template pins the verified Linux amd64 image built from 19998fd.
Shared pilot mode remains the default. Named access requires separate configuration.

### Named pilot users

Choose one authentication mode. For individual pilot access, remove both
HTA_ACCESS_TOKEN and RUNPOD_SECRET_HTA_ACCESS_TOKEN from the backend environment.
Inject HTA_USER_TOKENS as a server-side JSON object mapping distinct operator
IDs to separate tokens. Use a secrets manager to generate 32 random bytes per
user encoded as unpadded base64url. Do not reuse a model provider key. Distribute
each token privately. The existing pilot form accepts the individual token.
Keep the production HTTPS origin exact. Remove an entry and restart all workers
to revoke that identity. Test the removed token for 401 before handing over.

Each identity has 60 authenticated requests per minute per worker. The app
accepts up to 100 named users. POST payloads are capped at 64 KiB in protected
mode. This is a private pilot. Public use still needs managed account lifecycle,
gateway abuse prevention, shared quotas across workers and capacity tests.
Bind to loopback for local development. Always configure credentials explicitly
when overriding the bind address on the uvicorn command line.

### Verification and recovery

Run from backend with the local HTA Python environment and Ollama available.

    python -m tools.verify_local_load
    python -m tools.recovery_drill
    python -m pytest -q tools/verify_pilot.py tools/verify_multilingual.py

The load check uses temporary credentials and four concurrent in-process
clients. It tests retrieval and sites, not generated-answer throughput.
The drill needs the complete manifest dataset and about 4 GB free scratch
space. It verifies every source, creates and restores a temporary archive,
loads FAISS, damages only the temporary mapping and verifies its recovery.
Keep independent durable backups of the manifest and source assets. The
temporary drill archive is discarded. No secret files are included.

### Local alert integration

For named access, reserve a separate monitor identity. Supply its matching
HTA_MONITOR_TOKEN to the probe process only. From the project root run

    python deploy/runpod/healthcheck.py --state backend/reports/pilot.state

Use a dedicated writable state path in a private directory. One scheduler
should invoke the probe per instance. The JSON event is alert on a new
failure, recovered on return to healthy, and null for unchanged status.
Exit status remains nonzero during repeated failures. On an authentication
failure check the probe credential, on degradation inspect Ollama availability,
and on index mismatch stop traffic and verify assets against the manifest.
No automatic restarts, external alerts or scheduled jobs are installed.

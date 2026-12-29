# HTA hybrid assistant routing (P16.1)

Server-only routing policy and Vercel handlers. Keep all secrets outside browser code.

## Configuration

Create one router per server instance with createRouter(process.env, adapters).
Pass server settings directly. Do not derive provider configuration from user
input or spread environment variables into a response. The example in this
directory is a reference only. Never store real values in it.

- Standalone NODE_ENV=development without VERCEL or VERCEL_ENV defaults to
  local,runpod,hosted. Local means the HTA FastAPI service on 127.0.0.1:8010.
  Set HTA_LOCAL_ENABLED=false to skip local calls.
- All other environments default to runpod,hosted and reject local routes.
  HTA_PROVIDER_ORDER is an ordered subset. Missing credentials skip a provider.
  Disabled providers remain disabled even if secrets are present.
- Runpod requires HTA_RUNPOD_ENABLED=true, an HTTPS port-8010 Pod proxy URL
  and a dedicated HTA_RUNPOD_TOKEN for HTA. Never use a Runpod management key.
- Hosted generation requires HTA_HOSTED_ENABLED=true and an administrator's
  HTA_LLM_API_KEY. Only DeepSeek Flash on api.deepseek.com is allowed here.
  This is a separate switch from FastAPI's HTA_LLM_PROVIDER.
- No credentials belong in VITE_ variables. Configuration diagnostics describe
  settings only. They do not prove reachability, quota or adapter installation.
- Timeout and cooldown values are per operation in milliseconds. Defaults are
  30000 and 60000. The HTTP layer must provide a request-level AbortSignal
  shorter than the caller's deadline. The cooldown is process-local.

## Adapter requirements

The HTTP layer must authenticate and validate each request before routing.
Pass the validated mode (ai or retrieval), language, detail and question.
Do not accept caller-supplied evidence, credentials, model IDs or destinations.
Forward cancellation and disable redirects when sending credentials.

Local and Runpod generation must return only grounded FastAPI responses.
Map explicit pre-response infrastructure failures to ProviderUnavailable.
Do not retry after emitting response data, on client authorization failures,
or on missing evidence or withheld answers. An empty search is authoritative.
Search and generation have separate availability because an embedding service
can remain reachable during a chat outage.

The hosted adapter needs a trusted search result, a server-side authorization
and budget reservation, and a citation and grounding validator. The current
interface buffers complete answers. Never expose unvalidated model tokens.
Do not enable hosted production requests until persistent spending controls,
identity enforcement, evidence validation and streaming integration are tested.

## Local checks

From ui run npm run test:providers on Node 22.6+ with TypeScript stripping,
then npm run build. Tests use fake adapters and synthetic credentials only.
Run npm run test:catalogue from the full repository for the P16.2 integration
tests. The benchmark fixtures live in backend and are used only by tests.

## P16.2 catalogue fallback

Use createAssistantRouter(env, adapters) from catalogue.ts in the
P16.3 handler. It supplies the local search adapter to createRouter.
Without adapters, retrieval still works and generation is unavailable.
An explicit empty FastAPI result remains authoritative. The fallback handles
disabled, missing and unavailable search providers.

The index is built on first search per server instance from the existing
unesco.snapshot.json. It uses exact token sequences, curated aliases,
conservative single-edit matching of compact Latin names, and title-weighted
BM25 (k1 1.2, b 0.75). Keep catalogueAliases.json synchronized with the
backend's localized site names, genitives and aliases when adding languages.
Country and category filters apply to broad searches, not exact property names.
Search defaults to five distinct results with a maximum of ten. Scores are
relevance signals and cannot establish factual support.

The HTTP response includes source_url and dataset.
World Heritage IDs and intangible heritage IDs are separate namespaces.
Intangible records keep their ich-prefixed chunk ID and have no WHC unescoId.
The snapshot contains summaries and catalogue metadata, not the full FAISS
passage collection. Metadata-only records are excluded from AI evidence.
Query aliases do not translate the original English summaries.

## P16.3 local development credentials

Use ui as the Vercel root. For all Vercel credentials follow P16.6 below. POST JSON to /api/v1/assistant/query or
/api/v1/assistant/stream with Authorization Bearer followed by a space and
HTA_GATEWAY_TOKEN. Set a unique random server secret of at least 32 characters.
Never ship this token to the browser. Customer session integration is pending.
Missing configuration returns 503. Invalid credentials return 401.

Example body

    {"question":"Taj Mahal","mode":"retrieval","language":"en","detail":"short","top_k":5}

Use ai for generation. The private endpoints accept 1–10 results and a
question up to 2000 characters. The SSE endpoint buffers the complete answer
until validation, then emits a single delta. Errors use JSON before any events.
FastAPI uses the server routing settings above. Hosted generation requires the P16.4 settings below. Run npm run test:api for offline checks.

## P16.4 hosted inference

Use server runtime variables from server/.env.example. The example is documentation
only. Keep HTA_RUNPOD_ENABLED=false. To stage a hosted-only server set
HTA_PROVIDER_ORDER=hosted and use separate private HTA_GATEWAY_TOKEN,
HTA_LLM_API_KEY and HTA_QUOTA_REST_TOKEN values. Use the write-capable REST
token for a dedicated Upstash Redis database and its HTTPS origin in
HTA_QUOTA_REST_URL. Avoid eviction or counter resets. Keep preview isolated.

After approval set HTA_HOSTED_DAILY_REQUESTS to a positive integer and
HTA_HOSTED_ENABLED=true. The Redis EVAL reserves a global UTC-day attempt
before inference. Failures consume reservations. This limits requests, not
currency. Denied attempts still use Redis commands. Missing quota fails closed.
Do not enable public access without customer authentication and rate limits.

DeepSeek receives the question, language and numbered evidence from the server.
The model selects up to two sentences for short answers or five for detailed
answers. Only exact source sentences and server citations are returned.
Extractive answers retain the source language and can still be irrelevant.
Run npm run test:hosted for mock-only checks before live validation.

## P16.5 local hybrid browser pilot

Enable VITE_HTA_HYBRID=true at build time for the private pilot. Leave
VITE_HTA_PRIVATE_API off and omit VITE_HTA_API_URL for a gateway-only build.
The existing direct backend and offline modes remain available when hybrid is off.
Configure HTA_GATEWAY_TOKEN and HTA_USER_TOKENS only on the server. The latter
is a JSON object mapping pilot names to individual random base64url tokens
of 43–128 characters. Use distinct values for every user and service.
Only enter the individual pilot token at sign-in. It stays in memory until reload.
The pilot gate covers the app. It does not provide public customer sessions.

The client checks /api/v1/assistant/access, then uses same-origin query and
stream routes. The server owns failover. AI errors allow manual retry without
automatically replaying a paid request. Passage requests can fall back to the
bundled catalogue on network failure. Run npm run test:hybrid for offline tests.

## P16.6 production and preview

Vercel, NODE_ENV=production, or a nonempty HTA_CUSTOMERS setting activates
customer authentication. P16.3 and P16.5 pilot credentials are local only.
Remove HTA_USER_TOKENS and HTA_GATEWAY_TOKEN from deployed environments.
Keep VITE_HTA_HYBRID=true and VITE_HTA_PRIVATE_API unset. The browser
stores a customer bearer code in memory. Sign out clears the current tab by
reloading. The code remains valid until expiration or administrative revocation.

Run node tools/issue-customer.mjs customer-id 7 in a private terminal under ui.
Send the generated code privately. Merge only the printed hash entry into
HTA_CUSTOMERS on the server. Use opaque stable customer IDs across rotations.
Remove old hashes to revoke. Redeploy after configuration changes and protect
or retire older deployments. Separate preview credentials and Redis stores.
Never log Authorization headers or use VITE_ for customer or service secrets.

Configure the Upstash REST URL and write token from P16.4 even for retrieval.
The API fails closed during quota store outages. Direct Vercel ingress uses
the platform forwarding header for login counters. Other hosts share a bucket.
Defaults are 10 login checks or invalid attempts per IP per minute, 30 requests
per customer per minute and 20 validated AI attempts per customer per UTC day.
Both assistant endpoints share counters. Failed generations count. Daily AI
exhaustion still permits retrieval within the minute limit. The separate
HTA_HOSTED_DAILY_REQUESTS cap must be positive to allow hosted inference.
These fixed windows can allow bursts at boundaries and are not dollar caps.
Apply edge limits before public traffic because rejected calls still use Redis.
Run npm run test:security locally and verify real expiry, 429, Redis EVAL,
provider budgets and access isolation on the protected preview before launch.

import { backendFetch, hybridAssistant } from "./pilot";
/**
 * HTA integration seam.
 *
 * Pages never talk to the network directly — every backend call goes through
 * this module.
 *
 * The RAG history agent is live: `POST /v1/assistant/query` on the FastAPI
 * backend returns retrieved UNESCO passages and, in `ai` mode, a generated
 * answer with a deterministic grounding report.
 *
 * Enable it by pointing the UI at the backend:
 *
 *   ui/.env.local
 *   VITE_HTA_API_URL=http://127.0.0.1:8010
 *
 * VITE_HTA_HYBRID=true routes assistant calls through the same-origin pilot gateway.
 * Otherwise when the variable is absent the app stays in demo mode: answers come from the
 * bundled catalogue and are labelled as such, never invented.
 */

export type ServiceStatus = "unavailable" | "ready";

const RAW_BASE_URL = import.meta.env.VITE_HTA_API_URL ?? "";
const API_BASE_URL = RAW_BASE_URL.replace(/\/+$/, "");

export interface IntegrationConfig {
  apiBaseUrl: string;
  cartoUrlTemplate: string;
  cartoAttribution: string;
  ragEndpoint: string | null;
  realtimeEndpoint: string | null;
  voiceEndpoint: string | null;
}

export const integrationConfig: IntegrationConfig = {
  // Set VITE_HTA_API_URL to the FastAPI origin (e.g. http://127.0.0.1:8010).
  apiBaseUrl: API_BASE_URL,
  // Map basemap. CARTO's raster basemaps now watermark without an API key, so
  // this prototype uses OpenStreetMap tiles and keeps the CARTO template here
  // for the agreed integration:
  //   https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png
  cartoUrlTemplate: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
  cartoAttribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors. Swap in the project CARTO basemap or a vector style here once a key is provisioned.',
  // Only offered when a backend origin is configured; otherwise every call
  // would be a relative request to the static host and always fail.
  ragEndpoint: hybridAssistant ? "/api/v1/assistant/query" : API_BASE_URL ? "/v1/assistant/query" : null,
  realtimeEndpoint: null,
  voiceEndpoint: null,
};

export function integrationStatus(): {
  backend: ServiceStatus;
  rag: ServiceStatus;
  realtime: ServiceStatus;
  voice: ServiceStatus;
} {
  return {
    backend: integrationConfig.apiBaseUrl ? "ready" : "unavailable",
    rag: integrationConfig.ragEndpoint ? "ready" : "unavailable",
    realtime: integrationConfig.realtimeEndpoint ? "ready" : "unavailable",
    voice: integrationConfig.voiceEndpoint ? "ready" : "unavailable",
  };
}

/* ------------------------------------------------------------------ *
 * Contract types — mirror the Stage 5 response envelope
 * ------------------------------------------------------------------ */

export type AssistantMode = "ai" | "retrieval";
export type DetailLevel = "short" | "detailed";

export interface RagSource {
  sourceUrl?: string;
  rank: number;
  chunkId: string;
  unescoId: string | null;
  siteName: string | null;
  country: string | null;
  category: string | null;
  score: number;
  /** Deliberately verbose: a relevance score is not a confidence percentage. */
  scoreLabel: string;
  text: string;
}

export interface GroundingReport {
  status: string;
  grounded: boolean;
  coverage: number;
  entitySupport: number;
  flags: string[];
  unsupportedNumbers: string[];
  invalidCitations: number[];
  withheld: boolean;
  limitations?: string;
}

export interface Citation {
  label: string;
  url: string;
}

export type AssistantOrigin = "rag" | "retrieval" | "demo" | "error";

export interface AssistantReply {
  origin: AssistantOrigin;
  /** Empty when origin is "retrieval" (sources only) or "error". */
  answer: string;
  citations: Citation[];
  sources: RagSource[];
  mode?: AssistantMode;
  grounded?: boolean;
  grounding?: GroundingReport;
  model?: string;
  latencyMs?: { retrieval: number; generation: number; total: number };
  /** Human-readable reason when origin is "error". */
  detail?: string;
}

const EMPTY_REPLY: AssistantReply = {
  origin: "demo",
  answer: "",
  citations: [],
  sources: [],
};

/* ------------------------------------------------------------------ *
 * Wire types (snake_case, exactly as the backend serialises them)
 * ------------------------------------------------------------------ */

interface WireSource {
  source_url?: string;
  rank: number;
  chunk_id: string;
  unesco_id: string | null;
  site_name: string | null;
  country: string | null;
  category: string | null;
  score: number;
  score_label: string;
  text: string;
}

interface WireGrounding {
  status: string;
  grounded: boolean;
  coverage: number;
  entity_support: number;
  flags?: string[];
  unsupported_numbers?: string[];
  invalid_citations?: number[];
  withheld?: boolean;
  limitations?: string;
}

interface WireAnswer {
  text: string;
  grounded: boolean;
  model: string;
  cited_sources?: number[];
  withheld?: boolean;
  grounding: WireGrounding;
}

interface WireEnvelope {
  mode: string;
  question: string;
  language: string;
  detail: string;
  answer: WireAnswer | null;
  sources: WireSource[];
  meta: {
    top_k?: number;
    retrieved?: number;
    distinct_properties?: number;
    latency_ms?: { retrieval?: number; generation?: number; total?: number };
    llm_called?: boolean;
    model?: string | null;
  };
}

interface WireError {
  error?: { code?: string; message?: string; retryable?: boolean; mode?: string | null };
}

function mapSource(source: WireSource): RagSource {
  return {
    rank: source.rank,
    chunkId: source.chunk_id,
    sourceUrl: source.source_url,
    unescoId: source.unesco_id,
    siteName: source.site_name,
    country: source.country,
    category: source.category,
    score: source.score,
    scoreLabel: source.score_label,
    text: source.text,
  };
}

/**
 * UNESCO World Heritage Centre reference for a property id.
 * Every corpus record carries one, so citations always resolve to a real page.
 */
export function heritageUrl(source: RagSource) {
  if (source.sourceUrl && /^https:\/\/(whc|ich|data)\.unesco\.org\//i.test(source.sourceUrl)) return source.sourceUrl;
  return source.unescoId && /^\d+$/.test(source.unescoId) ? "https://whc.unesco.org/en/list/" + source.unescoId + "/" : null;
}

function citationFor(source: RagSource): Citation | null {
  const url = heritageUrl(source);
  if (!url) return null;
  const site = source.siteName ?? `UNESCO property ${source.unescoId}`;
  return {
    label: `Source ${source.rank} · ${site}`,
    url,
  };
}

/* ------------------------------------------------------------------ *
 * Assistant call
 * ------------------------------------------------------------------ */

export interface AskOptions {
  mode?: AssistantMode;
  detail?: DetailLevel;
  topK?: number;
  signal?: AbortSignal;
}

/**
 * Ask the HTA history agent.
 *
 * Returns origin "demo" when no backend is configured (the caller then falls
 * back to the local catalogue), and origin "error" when the backend rejects or
 * fails the request, so the UI can say exactly what went wrong instead of
 * pretending an answer exists.
 */
export async function askAssistant(
  question: string,
  language: string,
  options: AskOptions = {},
): Promise<AssistantReply> {
  const endpoint = integrationConfig.ragEndpoint;
  if (!endpoint) return EMPTY_REPLY;

  const mode: AssistantMode = options.mode ?? "ai";
  const body = {
    question,
    mode,
    language,
    detail: options.detail ?? "short",
    top_k: options.topK ?? 5,
  };

  try {
    const response = await backendFetch(`${hybridAssistant ? "" : integrationConfig.apiBaseUrl}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: options.signal,
    });

    if (!response.ok) {
      let payload: WireError | null = null;
      try {
        payload = (await response.json()) as WireError;
      } catch {
        /* non-JSON error body */
      }
      const code = payload?.error?.code ?? `http_${response.status}`;
      const message = payload?.error?.message ?? `The assistant returned HTTP ${response.status}.`;
      return {
        ...EMPTY_REPLY,
        origin: "error",
        mode,
        detail: `${code}: ${message}`,
      };
    }

    const envelope = (await response.json()) as WireEnvelope;
    const sources = (envelope.sources ?? []).map(mapSource);
    const citations = sources
      .map(citationFor)
      .filter((citation): citation is Citation => citation !== null);

    const latency = envelope.meta?.latency_ms;

    // Retrieval mode: no generated answer, by design.
    if (!envelope.answer) {
      return {
        origin: "retrieval",
        answer: "",
        citations,
        sources,
        mode: "retrieval",
        latencyMs: {
          retrieval: latency?.retrieval ?? 0,
          generation: latency?.generation ?? 0,
          total: latency?.total ?? 0,
        },
      };
    }

    const answer = envelope.answer;
    return {
      origin: "rag",
      answer: answer.text,
      citations,
      sources,
      mode: "ai",
      grounded: answer.grounded,
      model: answer.model,
      latencyMs: {
        retrieval: latency?.retrieval ?? 0,
        generation: latency?.generation ?? 0,
        total: latency?.total ?? 0,
      },
      grounding: {
        status: answer.grounding.status,
        grounded: answer.grounding.grounded,
        coverage: answer.grounding.coverage,
        entitySupport: answer.grounding.entity_support,
        flags: answer.grounding.flags ?? [],
        unsupportedNumbers: answer.grounding.unsupported_numbers ?? [],
        invalidCitations: answer.grounding.invalid_citations ?? [],
        withheld: answer.grounding.withheld ?? answer.withheld ?? false,
        limitations: answer.grounding.limitations,
      },
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ...EMPTY_REPLY, origin: "error", mode, detail: "aborted: the request was cancelled." };
    }
    return {
      ...EMPTY_REPLY,
      origin: "error",
      mode,
      detail: `network_error: could not reach the assistant at ${integrationConfig.apiBaseUrl}.`,
    };
  }
}

/* ------------------------------------------------------------------ *
 * Streaming (SSE)
 * ------------------------------------------------------------------ */

export interface StreamMeta {
  mode: AssistantMode;
  question: string;
  language: string;
  detail: string;
  topK: number;
  llmCalled: boolean;
}

export interface StreamDone {
  latencyMs: { retrieval: number; generation: number; total: number };
  llmCalled: boolean;
  grounded: boolean | null;
  withheld: boolean;
  model: string | null;
  chars?: number;
}

export interface StreamHandlers {
  /** Includes keep-alive comments while the model is generating. */
  onActivity?: () => void;
  onMeta?: (meta: StreamMeta) => void;
  onSources?: (sources: RagSource[], citations: Citation[]) => void;
  onDelta?: (text: string) => void;
  onGrounding?: (grounding: GroundingReport) => void;
  onDone?: (done: StreamDone) => void;
}

/**
 * Ask the assistant and receive the answer progressively.
 *
 * Uses `POST /v1/assistant/stream`. The backend emits `meta → sources →
 * delta* → grounding → done`, plus `: keep-alive` comments during long model
 * loads (ignored here). Falls back to the non-streaming call when the response
 * has no readable body, so an old proxy cannot break the page.
 */
export async function askAssistantStream(
  question: string,
  language: string,
  options: AskOptions & { handlers?: StreamHandlers } = {},
): Promise<AssistantReply> {
  const endpoint = integrationConfig.ragEndpoint;
  if (!endpoint) return EMPTY_REPLY;

  const handlers = options.handlers ?? {};
  const mode: AssistantMode = options.mode ?? "ai";
  const streamPath = endpoint.replace(/\/query$/, "/stream");

  let sources: RagSource[] = [];
  let citations: Citation[] = [];
  let answer = "";
  let grounding: GroundingReport | undefined;
  let done: StreamDone | undefined;
  let resolvedMode: AssistantMode = mode;
  let streamError: string | null = null;

  let response: Response;
  try {
    response = await backendFetch(`${hybridAssistant ? "" : integrationConfig.apiBaseUrl}${streamPath}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({
        question,
        mode,
        language,
        detail: options.detail ?? "short",
        top_k: options.topK ?? 5,
      }),
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ...EMPTY_REPLY, origin: "error", mode, detail: "aborted: request cancelled." };
    }
    return {
      ...EMPTY_REPLY,
      origin: "error",
      mode,
      detail: `network_error: could not reach ${integrationConfig.apiBaseUrl}.`,
    };
  }

  if (!response.ok) {
    let payload: WireError | null = null;
    try {
      payload = (await response.json()) as WireError;
    } catch {
      /* non-JSON body */
    }
    const code = payload?.error?.code ?? `http_${response.status}`;
    const message = payload?.error?.message ?? `The assistant returned HTTP ${response.status}.`;
    return { ...EMPTY_REPLY, origin: "error", mode, detail: `${code}: ${message}` };
  }

  if (!response.body) {
    // No readable stream (very old browser or a buffering proxy): degrade.
    if (hybridAssistant) return { ...EMPTY_REPLY, origin:"error", mode, detail:"stream_error: missing body" };
    return askAssistant(question, language, options);
  }

  const handleFrame = (frame: string) => {
    let name = "";
    const dataLines: string[] = [];
    for (const rawLine of frame.split("\n")) {
      const line = rawLine.replace(/\r$/, "");
      if (!line || line.startsWith(":")) continue; // comment / heartbeat
      if (line.startsWith("event:")) name = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (!name || dataLines.length === 0) return;

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
    } catch {
      return;
    }

    if (name === "meta") {
      resolvedMode = (payload.mode as AssistantMode) ?? mode;
      handlers.onMeta?.({
        mode: resolvedMode,
        question: String(payload.question ?? question),
        language: String(payload.language ?? language),
        detail: String(payload.detail ?? "short"),
        topK: Number(payload.top_k ?? 5),
        llmCalled: Boolean(payload.llm_called),
      });
    } else if (name === "sources") {
      const raw = (payload.sources as WireSource[] | undefined) ?? [];
      sources = raw.map(mapSource);
      citations = sources
        .map(citationFor)
        .filter((citation): citation is Citation => citation !== null);
      handlers.onSources?.(sources, citations);
    } else if (name === "delta") {
      const text = String(payload.text ?? "");
      if (text) {
        answer += text;
        handlers.onDelta?.(text);
      }
    } else if (name === "grounding") {
      const wire = payload as unknown as WireGrounding;
      grounding = {
        status: String(wire.status ?? "unknown"),
        grounded: Boolean(wire.grounded),
        coverage: Number(wire.coverage ?? 0),
        entitySupport: Number(wire.entity_support ?? 0),
        flags: wire.flags ?? [],
        unsupportedNumbers: wire.unsupported_numbers ?? [],
        invalidCitations: wire.invalid_citations ?? [],
        withheld: Boolean(wire.withheld),
        limitations: wire.limitations,
      };
      handlers.onGrounding?.(grounding);
    } else if (name === "done") {
      const latency = (payload.latency_ms as StreamDone["latencyMs"]) ?? {
        retrieval: 0,
        generation: 0,
        total: 0,
      };
      done = {
        latencyMs: latency,
        llmCalled: Boolean(payload.llm_called),
        grounded: payload.grounded === null ? null : Boolean(payload.grounded),
        withheld: Boolean(payload.withheld),
        model: (payload.model as string | null) ?? null,
        chars: typeof payload.chars === "number" ? payload.chars : undefined,
      };
      handlers.onDone?.(done);
    } else if (name === "error") {
      const err = (payload.error ?? {}) as { code?: string; message?: string };
      streamError = `${err.code ?? "error"}: ${err.message ?? "stream failed"}`;
    }
  };

  try {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { done: finished, value } = await reader.read();
      if (finished) break;
      handlers.onActivity?.();
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf("\n\n");
      while (boundary >= 0) {
        handleFrame(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf("\n\n");
      }
    }
    if (buffer.trim()) handleFrame(buffer);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return {
        origin: "error",
        mode: resolvedMode,
        detail: "aborted: request cancelled.",
        answer,
        citations,
        sources,
        grounding,
        latencyMs: done?.latencyMs,
      };
    }
    streamError = `stream_error: ${error instanceof Error ? error.message : "read failed"}`;
  }

  if (!done && !streamError) streamError = "stream_error: missing completion event";
  if (streamError) {
    return {
      origin: "error",
      mode: resolvedMode,
      detail: streamError,
      answer,
      citations,
      sources,
      grounding,
      latencyMs: done?.latencyMs,
    };
  }

  const latencyMs = done?.latencyMs ?? { retrieval: 0, generation: 0, total: 0 };

  if (resolvedMode === "retrieval") {
    return {
      origin: "retrieval",
      answer: "",
      citations,
      sources,
      mode: "retrieval",
      latencyMs,
    };
  }

  return {
    origin: "rag",
    answer: answer.trim(),
    citations,
    sources,
    mode: "ai",
    grounded: grounding?.grounded ?? done?.grounded ?? undefined,
    model: done?.model ?? undefined,
    grounding,
    latencyMs,
  };
}

/* ------------------------------------------------------------------ *
 * Health probe
 * ------------------------------------------------------------------ */

export interface RagHealth {
  status: "ok" | "degraded";
  chatModel: string | null;
  chatAvailable: boolean;
  embedAvailable: boolean;
  vectors: number | null;
}

/** Probe `GET /health`. Returns null when no backend is configured/unreachable. */
export async function probeRag(signal?: AbortSignal): Promise<RagHealth | null> {
  if (!integrationConfig.apiBaseUrl) return null;
  try {
    const response = await backendFetch(`${integrationConfig.apiBaseUrl}/health`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    });
    if (!response.ok) return null;
    const body = (await response.json()) as {
      status?: string;
      index?: { vectors?: number };
      models?: {
        chat?: { available?: boolean; model?: string };
        embed?: { reachable?: boolean; embed_model_present?: boolean };
      };
    };
    return {
      status: body.status === "ok" && body.models?.embed?.embed_model_present ? "ok" : "degraded",
      chatModel: body.models?.chat?.model ?? null,
      chatAvailable: Boolean(body.models?.chat?.available),
      embedAvailable: Boolean(body.models?.embed?.reachable && body.models.embed.embed_model_present),
      vectors: body.index?.vectors ?? null,
    };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * Voice capability detection (unchanged behaviour)
 * ------------------------------------------------------------------ */

export interface VoiceAvailability {
  recognition: boolean;
  synthesis: boolean;
  detail: string;
}

/** Feature-detects browser speech APIs without claiming a working service. */
export function detectVoiceSupport(): VoiceAvailability {
  const recognition =
    typeof window !== "undefined" &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition ??
        (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition,
    );
  const synthesis = typeof window !== "undefined" && Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance);

  return {
    recognition,
    synthesis,
    detail: !recognition
      ? "Live speech recognition is not connected in this prototype."
      : "Your browser may process audio online.",
  };
}

/** Server-only. Pass the server environment at startup, never request data. */
import type { AssistantMode, DetailLevel, RagSource } from "../src/services/apiClient.ts";

export type Env = Readonly<Record<string, string | undefined>>;
type Provider = "local" | "runpod" | "hosted";
type Search = Exclude<Provider, "hosted"> | "catalogue";
type Reason = "disabled" | "unconfigured" | "configured";
type Settings = { origin: string; token?: string; model?: string };
type Request = { question: string; language: string; mode: AssistantMode; detail: DetailLevel; top_k?: number };
type Context = { request: Readonly<Request>; signal: AbortSignal };
type Evidence = readonly Readonly<RagSource>[];
type Generated = { status: "ok"; text: string; grounding?: {status:string; grounded:boolean; coverage:number; entity_support:number}; sources: Evidence } |
  { status: "withheld" | "insufficient_evidence" };
type Result = Generated | { status: "passages"; sources: Evidence } |
  { status: "unavailable" | "cancelled" | "access_denied" };
type Adapter = {
  retrieve(ctx: Context, config: Settings): Promise<Evidence>;
  // Local and Runpod provide their own retrieval and grounding via FastAPI.
  generate(ctx: Context, config: Settings): Promise<Generated>;
};
export type Adapters = {
  local?: Adapter;
  runpod?: Adapter;
  catalogue?: (ctx: Context) => Promise<Evidence>;
  hosted?: {
    // The implementation must reserve quota atomically before a billable request.
    authorize(ctx: Context): Promise<boolean>;
    generate(ctx: Context, config: Settings, sources: Evidence): Promise<string>;
    validate(ctx: Context, text: string, sources: Evidence): Promise<boolean>;
  };
};

// Only throw this for safe-to-retry outages before any response is committed.
export class ProviderUnavailable extends Error {}

function toggle(env: Env, name: string, fallback = false) {
  const value = env[name]?.trim();
  if (!value) return fallback;
  if (value !== "true" && value !== "false") throw Error("Invalid " + name);
  return value === "true";
}

function duration(env: Env, name: string, fallback: number) {
  const value = env[name]?.trim();
  if (!value) return fallback;
  if (!/^\d+$/.test(value) || +value < 100 || +value > 300000) throw Error("Invalid " + name);
  return +value;
}

function configure(env: Env) {
  if (typeof window !== "undefined") throw Error("Server runtime required");
  if (Object.keys(env).some(k => /^VITE_.*(?:API_KEY|ACCESS_TOKEN|RUNPOD_TOKEN|LLM_KEY|USER_TOKENS)$/.test(k) && env[k]))
    throw Error("Remove credentials from public Vite variables");
  const dev = env.NODE_ENV === "development" && !env.VERCEL && !env.VERCEL_ENV;
  const defaults: Provider[] = dev ? ["local", "runpod", "hosted"] : ["runpod", "hosted"];
  const order = env.HTA_PROVIDER_ORDER?.trim()
    ? env.HTA_PROVIDER_ORDER.split(",").map(s => s.trim()) as Provider[] : defaults;
  if (order.some(id => !defaults.includes(id)) || new Set(order).size !== order.length)
    throw Error("Invalid HTA_PROVIDER_ORDER");
  const settings: Partial<Record<Provider, Settings>> = {};
  const state: Record<Provider, Reason> = { local: "disabled", runpod: "disabled", hosted: "disabled" };
  if (toggle(env, "HTA_LOCAL_ENABLED", dev)) {
    if (!dev) throw Error("Local inference requires standalone development");
    if (order.includes("local")) {
      settings.local = { origin: "http://127.0.0.1:8010" };
      state.local = "configured";
    }
  }
  if (toggle(env, "HTA_RUNPOD_ENABLED") && order.includes("runpod")) {
    const origin = env.HTA_RUNPOD_URL?.trim().replace(/\/$/, "");
    const token = env.HTA_RUNPOD_TOKEN?.trim();
    if (origin && !/^https:\/\/[a-z0-9-]+-8010\.proxy\.runpod\.net$/.test(origin))
      throw Error("Invalid HTA_RUNPOD_URL");
    if (token && !/^[A-Za-z0-9_-]{43,128}$/.test(token)) throw Error("Invalid HTA_RUNPOD_TOKEN");
    if (origin && token) settings.runpod = { origin, token };
    state.runpod = settings.runpod ? "configured" : "unconfigured";
  }
  if (toggle(env, "HTA_HOSTED_ENABLED") && order.includes("hosted")) {
    const origin = (env.HTA_LLM_BASE_URL || "https://api.deepseek.com").trim().replace(/\/$/, "");
    if (!["https://api.deepseek.com", "https://api.deepseek.com/v1"].includes(origin))
      throw Error("Unapproved HTA_LLM_BASE_URL");
    const token = env.HTA_LLM_API_KEY?.trim();
    const model = env.HTA_CHAT_MODEL?.trim() || "deepseek-flash";
    if (model !== "deepseek-flash") throw Error("Unapproved HTA_CHAT_MODEL");
    if (token && (/\s/.test(token) || token === settings.runpod?.token))
      throw Error("Invalid or reused hosted credential");
    if (token) settings.hosted = { origin, model, token };
    state.hosted = settings.hosted ? "configured" : "unconfigured";
  }
  return { settings, state, order,
    timeout: duration(env, "HTA_PROVIDER_TIMEOUT_MS", 30000),
    cooldown: duration(env, "HTA_PROVIDER_COOLDOWN_MS", 60000) };
}

/** Keep this instance server-side. No URLs, keys or provider errors in responses. */
export function createRouter(env: Env, adapters: Adapters, now = Date.now) {
  const { settings, state, order, timeout, cooldown } = configure(env);
  const search: Search[] = order.filter((id): id is Exclude<Provider, "hosted"> => id !== "hosted");
  search.push("catalogue");
  const blockedUntil = new Map<string, number>();
  const cooling = (id: string) => (blockedUntil.get(id) ?? 0) > now();

  async function route(input: Request, parent?: AbortSignal): Promise<Result> {
    if (parent?.aborted) return { status: "cancelled" };
    if (input.mode !== "ai" && input.mode !== "retrieval") return { status: "access_denied" };
    const request = Object.freeze({ ...input });
    async function attempt<T>(id: string, work: (ctx: Context) => Promise<T>): Promise<T | undefined> {
      if (parent?.aborted) throw Error("cancelled");
      if (cooling(id)) return;
      const controller = new AbortController();
      const cancel = () => controller.abort();
      parent?.addEventListener("abort", cancel, { once: true });
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const deadline = new Promise<never>((_, reject) => {
          controller.signal.addEventListener("abort", () => reject(new ProviderUnavailable()), { once: true });
          timer = setTimeout(cancel, timeout);
        });
        return await Promise.race([deadline, work({ request, signal: controller.signal })]);
      } catch (error) {
        if (parent?.aborted || !(error instanceof ProviderUnavailable)) throw error;
        blockedUntil.set(id, now() + cooldown);
      } finally {
        clearTimeout(timer);
        parent?.removeEventListener("abort", cancel);
      }
    }

    async function retrieve(): Promise<Evidence | undefined> {
      for (const id of search) {
        const config = id === "catalogue" ? undefined : settings[id];
        const rows = id === "catalogue"
          ? adapters.catalogue && await attempt(id, adapters.catalogue)
          : config && adapters[id] && await attempt(id + ":search", ctx => adapters[id]!.retrieve(ctx, config));
        if (rows !== undefined) return rows;
      }
    }

    try {
      if (request.mode === "retrieval") {
        const sources = await retrieve();
        if (!sources) return { status: "unavailable" };
        return sources.length ? { status: "passages", sources } : { status: "insufficient_evidence" };
      }
      for (const id of order) {
        const config = settings[id];
        if (!config || !adapters[id] || cooling(id)) continue;
        if (id !== "hosted") {
          const answer = await attempt(id, ctx => adapters[id]!.generate(ctx, config));
          if (answer) return answer;
          continue;
        }
        const hosted = adapters.hosted!;
        const sources = await retrieve();
        if (!sources) continue;
        if (!sources.length) return { status: "insufficient_evidence" };
        const answer = await attempt<Result>(id, async ctx => {
          if (!await hosted.authorize(ctx)) return { status: "access_denied" };
          ctx.signal.throwIfAborted();
          const text = await hosted.generate(ctx, config, sources);
          if (!text.trim() || !await hosted.validate(ctx, text, sources)) return { status: "withheld" };
          return { status: "ok", text, sources };
        });
        if (answer) return answer;
      }
    } catch {
      // Never convert an unknown, authorization or validation failure into a paid retry.
      return { status: parent?.aborted ? "cancelled" : "unavailable" };
    }
    return { status: "unavailable" };
  }
  return { route, configuration: () => ({ order: [...order], providers: { ...state } }) };
}

import { firestoreQuota, type Reserve } from "./firestoreQuota.ts";
import { firebaseMode, verifyIdentity } from "./firebaseIdentity.ts";
import { checkCustomer, protectedRuntime } from "./security.ts";
import { deepSeek } from "./deepseek.ts";
import { createAssistantRouter } from "./catalogue.ts";
import { ProviderUnavailable, type Adapters, type Env } from "./providers.ts";

declare const process: { env: Env };
type Primary = NonNullable<Adapters["local"]>;

function fastApi(send: typeof fetch): Primary {
  async function query({ request, signal }: Parameters<Primary["retrieve"]>[0],
                       config: Parameters<Primary["retrieve"]>[1], mode: "ai" | "retrieval") {
    const headers = new Headers({ "Content-Type": "application/json" });
    if (config.token) headers.set("Authorization", "Bearer " + config.token);
    const response = await send(config.origin + "/v1/assistant/query", {
      method: "POST", headers, signal, redirect: "manual", cache: "no-store",
      body: JSON.stringify({ ...request, mode }),
    }).catch(() => { throw new ProviderUnavailable(); });
    if ([502, 503, 504].includes(response.status)) throw new ProviderUnavailable();
    if (!response.ok) throw Error();
    const body = await response.json();
    if (body.mode !== mode || !Array.isArray(body.sources)) throw Error();
    const sources = body.sources.slice(0, request.top_k ?? 5).map((s: Record<string, unknown>, i:number) => {
      if (s.rank !== i + 1 || typeof s.text !== "string" || !s.text.trim() ||
          typeof s.chunk_id !== "string" || typeof s.score !== "number" ||
          typeof s.score_label !== "string") throw Error();
      const label = (v: unknown) => typeof v === "string" ? v : null;
      return { rank:i+1, text:s.text, chunkId:s.chunk_id, score:s.score, scoreLabel:s.score_label,
        siteName:label(s.site_name), unescoId:label(s.unesco_id), country:label(s.country), category:label(s.category) };
    });
    return { sources, answer:body.answer };
  }
  return {
    async retrieve(ctx, config) { return (await query(ctx, config, "retrieval")).sources; },
    async generate(ctx, config) {
      const { sources, answer } = await query(ctx, config, "ai");
      if (!sources.length) return { status:"insufficient_evidence" };
      const g = answer?.grounding;
      if (answer?.grounded !== true || answer.withheld || g?.grounded !== true || g.withheld ||
          g.invalid_citations?.length || typeof answer.text !== "string" || !answer.text.trim())
        return { status:"withheld" };
      return { status:"ok", text:answer.text, sources, grounding:{
        status:String(g.status), grounded:true, coverage:Number(g.coverage), entity_support:Number(g.entity_support),
      }};
    },
  };
}

const headers = { "Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff" };
function fail(status:number, code:string, message = "Request rejected.") {
  return Response.json({ error:{ code, message, retryable:status === 503 } },
    { status, headers:status === 405 ? { ...headers, Allow:"POST" } : headers });
}

export function pilotAllowed(req:Request, env:Env) {
  try {
    if (!env.HTA_GATEWAY_TOKEN || env.HTA_GATEWAY_TOKEN.length < 32) return false;
    const users = JSON.parse(env.HTA_USER_TOKENS || "{}");
    if (!users || typeof users !== "object" || Array.isArray(users)) return false;
    const reserved = [env.HTA_GATEWAY_TOKEN, env.HTA_LLM_API_KEY, env.HTA_RUNPOD_TOKEN, env.HTA_QUOTA_REST_TOKEN];
    return Object.values(users).some(value => typeof value === "string" &&
      /^[A-Za-z0-9_-]{43,128}$/.test(value) && !reserved.some(k => k?.trim() === value) &&
      req.headers.get("authorization") === "Bearer " + value);
  } catch { return false; }
}

export function makeAssistant(env:Env, send:typeof fetch = fetch, hosted?:Adapters["hosted"], identity = verifyIdentity, reserve:Reserve = firestoreQuota(env)) {
  const primary = fastApi(send);
  let router: ReturnType<typeof createAssistantRouter> | undefined;
  return async (req:Request, stream:boolean) => {
    const start = Date.now();
    if (req.method !== "POST") return fail(405,"method");
    const firebase = firebaseMode(env);
    const user = firebase ? await identity(req) : null;
    if (firebase) {
      if (!user) return fail(401,"unauthorized");
      const denied = await reserve("request",user.uid);
      if (denied) return denied;
    } else if (protectedRuntime(env)) {
      const rejected = await checkCustomer(req,env,send,"request");
      if (rejected) return rejected;
    } else {
    const token = env.HTA_GATEWAY_TOKEN;
    if (!token || token.length < 32 || token === env.HTA_RUNPOD_TOKEN || token === env.HTA_LLM_API_KEY?.trim() || token === env.HTA_QUOTA_REST_TOKEN?.trim())
      return fail(503,"unconfigured","Assistant unavailable. Please contact support.");
    if (req.headers.get("authorization") !== "Bearer " + token && !pilotAllowed(req, env)) return fail(401,"unauthorized");
    }
    if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
      return fail(415,"content_type");
    if (Number(req.headers.get("content-length")) > 16384) return fail(413,"too_large");
    let input;
    try {
      const bytes = await req.arrayBuffer();
      if (bytes.byteLength > 16384) return fail(413,"too_large");
      input = JSON.parse(new TextDecoder().decode(bytes));
    } catch { return fail(400,"invalid_json"); }
    if (!input || Object.keys(input).some(k => !["question","language","mode","detail","top_k"].includes(k)))
      return fail(400,"invalid_input");
    const { question, language="en", mode="ai", detail="short", top_k=5 } = input;
    if (typeof question !== "string" || !question.trim() || question.length > 2000 ||
        typeof language !== "string" || !/^[a-z]{2,3}(-[a-z]{2,4})?$/i.test(language) ||
        !["ai","retrieval"].includes(mode) || !["short","detailed"].includes(detail) ||
        !Number.isInteger(top_k) || top_k < 1 || top_k > 10) return fail(400,"invalid_input");
    if (firebase && mode === "ai" && (env.HTA_HOSTED_ENABLED !== "true" || !env.HTA_LLM_API_KEY?.trim()))
      return fail(403,"access_denied");
    if (!firebase && mode === "ai" && protectedRuntime(env)) {
      const rejected = await checkCustomer(req,env,send,"ai");
      if (rejected) return rejected;
    }
    const data = { question:question.trim(), language, mode, detail, top_k };
    try {
      let refusal:Response | null = null;
      // Keep the identity and reservation callback scoped to this request.
      const active = user ? createAssistantRouter({
        ...env, HTA_LOCAL_ENABLED:"false", HTA_RUNPOD_ENABLED:"false", HTA_PROVIDER_ORDER:"hosted",
      },{hosted:{
        ...deepSeek(env,send),
        async authorize({signal}) {
          signal.throwIfAborted();
          refusal = await reserve("ai",user.uid);
          return !refusal;
        },
      }}) : (router ??= createAssistantRouter(env,{local:primary,runpod:primary,hosted:hosted ?? deepSeek(env,send)}));
      const result = await active.route(data, AbortSignal.any([req.signal, AbortSignal.timeout(45000)]));
      if (refusal) return refusal;
      if (result.status === "access_denied") return fail(403,result.status);
      if (result.status === "withheld" || result.status === "insufficient_evidence")
        return fail(422,result.status,"Insufficient verified heritage evidence. Try a specific site name.");
      if (result.status !== "ok" && result.status !== "passages")
        return fail(503,result.status,"Assistant unavailable. Retry later or contact support.");
      const sources = result.sources.map(s => ({
        rank:s.rank, chunk_id:s.chunkId, unesco_id:s.unescoId, site_name:s.siteName, country:s.country,
        category:s.category, score:s.score, score_label:s.scoreLabel, text:s.text,
        source_url:"sourceUrl" in s ? s.sourceUrl : undefined, dataset:"dataset" in s ? s.dataset : undefined,
        metadata_only:"metadataOnly" in s ? s.metadataOnly : undefined,
      }));
      const answer = result.status === "ok" ? { text:result.text, model:result.grounding ? "assistant" : "deepseek-flash", grounded:true,
        grounding:result.grounding ?? {status:"extractive", grounded:true, coverage:1, entity_support:1, limitations:"Original source language. Exact excerpts do not guarantee relevance."} } : null;
      const meta = { top_k, retrieved:sources.length, llm_called:!!answer, latency_ms:{ total:Date.now()-start } };
      if (!stream) return Response.json({...data, answer, sources, meta}, {headers});
      const event = (name:string, payload:unknown) => "event: "+name+"\ndata: "+JSON.stringify(payload)+"\n\n";
      return new Response(event("meta",{...data,...meta}) + event("sources",{sources}) +
        (answer ? event("delta",{text:answer.text}) + event("grounding",answer.grounding) : "") +
        event("done",{...meta, mode, grounded:answer?.grounded ?? null}),
        { headers:{...headers,"Content-Type":"text/event-stream; charset=utf-8"} });
    } catch { return fail(503,"unavailable","Assistant unavailable. Retry later or contact support."); }
  };
}

export const assistant = makeAssistant(process.env, (input, init) => fetch(input, init));

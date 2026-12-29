import type { Env } from "./providers.ts";

export function protectedRuntime(env:Env) {
  return !!(env.VERCEL || env.VERCEL_ENV || env.NODE_ENV === "production" || env.HTA_CUSTOMERS);
}

async function digest(value:string) {
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,"0")).join("");
}

function denied(status:number, code:string, delay=0) {
  const headers = new Headers({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});
  if (delay) headers.set("Retry-After",String(delay));
  return Response.json({status:false,error:{code,retryable:status===429 || status===503}},
    {status,headers});
}

function limit(value:string|undefined, fallback:number) {
  if (!value) return fallback;
  if (!/^[1-9][0-9]{0,5}$/.test(value)) throw Error();
  return Number(value);
}

// All workers and both answer endpoints share fixed UTC windows.
const reserve = "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n";

export async function checkCustomer(req:Request, env:Env, send:typeof fetch, stage:"access"|"request"|"ai") {
  try {
    const url = env.HTA_QUOTA_REST_URL?.trim().replace(/\/$/,"");
    const secret = env.HTA_QUOTA_REST_TOKEN?.trim();
    const secrets = [secret,env.HTA_LLM_API_KEY,env.HTA_GATEWAY_TOKEN,env.HTA_RUNPOD_TOKEN]
      .map(v=>v?.trim()).filter(Boolean);
    if (!url || !/^https:\/\/[a-z0-9-]+\.upstash\.io$/.test(url) || !secret ||
        new Set(secrets).size !== secrets.length || env.HTA_USER_TOKENS && env.HTA_USER_TOKENS !== "{}")
      throw Error();
    const customers = JSON.parse(env.HTA_CUSTOMERS || "{}");
    if (!customers || typeof customers !== "object" || Array.isArray(customers)) throw Error();
    const token = /^Bearer ([a-zA-Z0-9_-]{43,128})$/.exec(req.headers.get("authorization") ?? "")?.[1];
    const hash = token && !secrets.includes(token) ? await digest(token) : "";
    const account = customers[hash];
    const valid = hash && /^[a-zA-Z0-9_-]{1,64}$/.test(account?.id ?? "") &&
      typeof account?.id === "string" && typeof account.expires === "string" && Date.parse(account.expires)>Date.now();
    const auth = stage==="access" || !valid;
    const ai = !auth && stage==="ai";
    const seconds = ai ? 86400 : 60;
    const now = Math.floor(Date.now()/1000);
    const max = auth ? limit(env.HTA_LOGIN_RPM,10) : ai ? limit(env.HTA_CUSTOMER_DAILY_AI,20) : limit(env.HTA_CUSTOMER_RPM,30);
    const ip = env.VERCEL === "1" ? req.headers.get("x-forwarded-for")?.split(",")[0].trim() : null;
    const bucket = auth ? "login:"+await digest(ip || "shared") : (ai?"ai:":"api:")+await digest(account.id);
    const key = "hta:v1:"+bucket+":"+Math.floor(now/seconds);
    const response = await send(url,{method:"POST",redirect:"error",cache:"no-store",
      signal:AbortSignal.any([req.signal,AbortSignal.timeout(3000)]),
      headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},
      body:JSON.stringify(["EVAL",reserve,1,key,seconds*2])});
    if (!response.ok) throw Error();
    const {result,error} = await response.json();
    if (error || !Number.isSafeInteger(result) || result<1) throw Error();
    if (result>max) return denied(429,ai?"daily_limit":"rate_limited",seconds-now%seconds);
    if (!valid) return denied(401,"unauthorized");
    return null;
  } catch { return denied(503,"access_unavailable"); }
}

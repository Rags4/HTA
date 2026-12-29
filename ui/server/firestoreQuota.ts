import type { Firestore } from "@google-cloud/firestore";
import type { Env } from "./providers.ts";

export type QuotaStage = "login" | "request" | "ai";
export type Reserve = (stage:QuotaStage, subject:string) => Promise<Response | null>;

function integer(raw:string | undefined, fallback:number) {
  if (raw === undefined) return fallback;
  if (!/^(0|[1-9][0-9]{0,8})$/.test(raw)) throw Error("Invalid quota configuration");
  return Number(raw);
}

function reject(code:string, status:number, delay?:number) {
  const headers = new Headers({"Cache-Control":"private, no-store"});
  if (delay) headers.set("Retry-After",String(delay));
  return Response.json({status:false,error:{code,retryable:status!==403}}, {status,headers});
}

async function hash(subject:string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(subject));
  return Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,"0")).join("");
}

type Limit = {id:string; window:number; max:number; code:string; reset:number; budget?:number};

// Fixed document IDs bound storage growth. The transaction owns every counter
// for one reservation. Never call an external provider inside a retryable transaction.
export function quotas(env:Env, connect:()=>Promise<Firestore>, clock=Date.now):Reserve {
  return async (stage,subject)=>{
    try {
      const id = await hash(subject);
      const now = Math.floor(clock()/1000);
      const minute = Math.floor(now/60);
      const day = Math.floor(now/86400);
      const date = new Date(now*1000);
      const month = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)/1000;
      const next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth()+1, 1)/1000;
      let cost = 0;
      let limits:Limit[];
      if (stage === "ai") {
        cost = integer(env.HTA_HOSTED_RESERVE_MICRO_USD,0);
        const daily = integer(env.HTA_HOSTED_DAILY_REQUESTS,0);
        const monthlyBudget = integer(env.HTA_HOSTED_MONTHLY_MICRO_USD,0);
        if (env.HTA_HOSTED_ENABLED !== "true" || !cost || !daily || !monthlyBudget)
          return reject("access_denied",403);
        limits = [
          {id:"customer_"+id,window:day,max:integer(env.HTA_CUSTOMER_DAILY_AI,20),code:"daily_limit",reset:(day+1)*86400},
          {id:"deepseek_day",window:day,max:daily,code:"global_limit",reset:(day+1)*86400},
          {id:"deepseek_month",window:month,max:Number.MAX_SAFE_INTEGER,code:"budget_limit",reset:next,budget:monthlyBudget},
        ];
      } else {
        const max = stage==="login" ? integer(env.HTA_LOGIN_RPM,10) : integer(env.HTA_CUSTOMER_RPM,30);
        limits = [{id:stage+"_"+id,window:minute,max,code:"rate_limited",reset:(minute+1)*60}];
      }
      const db = await connect();
      const refs = limits.map(l=>db.collection("usage").doc(l.id));
      return await db.runTransaction(async tx=>{
        const snapshots = await tx.getAll(...refs);
        const updates = [];
        for (const [i,limit] of limits.entries()) {
          const stored = snapshots[i].data();
          if (stored && (!Number.isSafeInteger(stored.window) || stored.window > limit.window)) throw Error();
          const current = stored?.window === limit.window ? stored : undefined;
          const count = current ? current.count : 0;
          const reserved = current && limit.budget ? current.reservedMicroUsd : 0;
          if (![count,reserved].every(x=>Number.isSafeInteger(x) && x>=0)) throw Error();
          if (count >= limit.max || (limit.budget && reserved + cost > limit.budget))
            return reject(limit.code,429,limit.reset-now);
          updates.push({window:limit.window,count:count+1,
            ...(limit.budget ? {reservedMicroUsd:reserved+cost} : {})});
        }
        updates.forEach((update,i)=>tx.set(refs[i],update));
        return null;
      },{maxAttempts:5});
    } catch { return reject("access_unavailable",503); }
  };
}

export function firestoreQuota(env:Env):Reserve {
  let client:Firestore | undefined;
  return quotas(env,async()=>{
    if (client) return client;
    const email=env.HTA_FIREBASE_CLIENT_EMAIL?.trim();
    const key=env.HTA_FIREBASE_PRIVATE_KEY?.replace(/\\n/g,"\n");
    if (!email?.endsWith("@hta-assistant.iam.gserviceaccount.com") || !key ||
        env.FIRESTORE_EMULATOR_HOST) throw Error("Missing Firestore credentials");
    const {Firestore}=await import("@google-cloud/firestore");
    return client ??= new Firestore({projectId:"hta-assistant",
      credentials:{client_email:email,private_key:key}});
  });
}

import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import { makeAssistant } from "../server/http.ts";
import { checkCustomer } from "../server/security.ts";
const customer="c".repeat(43);
const hash=createHash("sha256").update(customer).digest("hex");
const env={VERCEL:"1",HTA_GATEWAY_TOKEN:"g".repeat(43),HTA_QUOTA_REST_URL:"https://mock.upstash.io",
 HTA_QUOTA_REST_TOKEN:"store",HTA_CUSTOMERS:JSON.stringify({[hash]:{id:"customer1",expires:"2099-01-01T00:00:00Z"}})};
function req(code=customer,mode="retrieval"){
 return new Request("https://example.org/api/v1/assistant/query",{method:"POST",
 headers:{Authorization:"Bearer "+code,"Content-Type":"application/json","x-forwarded-for":"192.0.2.1"},
 body:JSON.stringify({question:"Taj Mahal",mode})});
}
function store(){
 const counts=new Map();
 return async(url,opts)=>{
  assert.equal(url,env.HTA_QUOTA_REST_URL);
  assert.equal(opts.redirect,"error");
  assert.doesNotMatch(opts.body,/customer1|192\.0|Taj Mahal|c{43}/);
  const [, , ,key]=JSON.parse(opts.body);
  counts.set(key,(counts.get(key)||0)+1);
  return Response.json({result:counts.get(key)});
 };
}
test("production rejects admin, expired and revoked codes",async()=>{
 for(const [code,customers] of [[env.HTA_GATEWAY_TOKEN,env.HTA_CUSTOMERS],[customer,"{}"],[customer,env.HTA_CUSTOMERS.replace("2099","2000")]]){
  const run=makeAssistant({...env,HTA_CUSTOMERS:customers},store());
  assert.equal((await run(req(code))).status,401);
 }
});
test("shared rate limit covers query and stream",async()=>{
 const send=store();
 const run=()=>makeAssistant({...env,HTA_CUSTOMER_RPM:"1"},send);
 const results=await Promise.all([run()(req(),true),run()(req(),false)]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,429]);
 assert.ok(+results.find(r=>r.status===429).headers.get("retry-after")>0);
});
test("daily generation cap preserves passages",async()=>{
 const run=makeAssistant({...env,HTA_CUSTOMER_DAILY_AI:"1"},store());
 assert.equal((await run(req(customer,"ai"))).status,503);
 const r=await run(req(customer,"ai"));
 assert.equal(r.status,429);
 assert.equal((await r.json()).error.code,"daily_limit");
 assert.equal((await run(req())).status,200);
});
test("login throttle and valid identity",async()=>{
 const send=store(), config={...env,HTA_LOGIN_RPM:"1"};
 assert.equal(await checkCustomer(req(),config,send,"access"),null);
 assert.equal((await checkCustomer(req("bad"),config,send,"access")).status,429);
});
test("unavailable store, reused credential and bad settings fail closed",async()=>{
 for(const config of [{},{HTA_USER_TOKENS:"invalid"},{HTA_LLM_API_KEY:"store"},{HTA_CUSTOMER_RPM:"0"}]){
  const run=makeAssistant({...env,...config},Object.keys(config).length?store():async()=>{throw Error("private")});
  const response=await run(req());
  assert.equal(response.status,503);
  assert.doesNotMatch(await response.text(),/private|store/);
 }
});

test("production access and Vercel handlers enforce the same customer and daily quota",async()=>{
 const original=globalThis.fetch;
 const save={...process.env};
 try {
  Object.assign(process.env,env,{HTA_USER_TOKENS:"{}",HTA_CUSTOMER_DAILY_AI:"1",
   HTA_RUNPOD_ENABLED:"false",HTA_HOSTED_ENABLED:"false",HTA_LOCAL_ENABLED:"false",
   HTA_PROVIDER_ORDER:"hosted"});
  globalThis.fetch=store();
  const {default:access}=await import("../api/v1/assistant/access.ts");
  const {default:query}=await import("../api/v1/assistant/query.ts");
  const {default:stream}=await import("../api/v1/assistant/stream.ts");
  const login=code=>access.fetch(new Request("https://example.org/api/v1/assistant/access",
   {headers:{Authorization:"Bearer "+code}}));
  assert.equal((await login(env.HTA_GATEWAY_TOKEN)).status,401);
  assert.equal((await login(customer)).status,200);
  assert.equal((await query.fetch(req(customer,"ai"))).status,503);
  assert.equal((await stream.fetch(req(customer,"ai"))).status,429);
  const passages=await stream.fetch(req());
  assert.equal(passages.status,200);
  assert.match(await passages.text(),/event: sources/);
  process.env.HTA_CUSTOMERS="{}";
  assert.equal((await query.fetch(req())).status,401);
 } finally {
  globalThis.fetch=original;
  for(const key of Object.keys(process.env)) if(!(key in save)) delete process.env[key];
  Object.assign(process.env,save);
 }
});

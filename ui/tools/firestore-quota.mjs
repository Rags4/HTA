import test, {after,beforeEach} from "node:test";
import assert from "node:assert/strict";
import { Firestore } from "@google-cloud/firestore";
import { quotas, firestoreQuota } from "../server/firestoreQuota.ts";
import { makeAssistant } from "../server/http.ts";

const host="127.0.0.1:8195";
process.env.FIRESTORE_EMULATOR_HOST=host;
const projectId="demo-hta-assistant";
const db=new Firestore({projectId,host,ssl:false});
const config={HTA_FIREBASE_AUTH_ENABLED:"true",HTA_HOSTED_ENABLED:"true",HTA_LLM_API_KEY:"mock",
  HTA_HOSTED_DAILY_REQUESTS:"3",HTA_CUSTOMER_DAILY_AI:"2",HTA_HOSTED_RESERVE_MICRO_USD:"1000",
  HTA_HOSTED_MONTHLY_MICRO_USD:"4000",HTA_LOGIN_RPM:"1"};
let time;
const reserve=(overrides={})=>quotas({...config,...overrides},async()=>db,()=>time);
const code=async response=>(await response.json()).error.code;
beforeEach(async()=>{
  time=Date.UTC(2026,0,30,23,59,50);
  const docs=await db.collection("usage").get();
  await Promise.all(docs.docs.map(d=>d.ref.delete()));
});
after(async()=>{await db.terminate()});

test("minute limits separate login, user and fixed windows",async()=>{
  const check=reserve({HTA_CUSTOMER_RPM:"1"});
  assert.equal(await check("login","ip"),null);
  assert.equal((await check("login","ip")).status,429);
  assert.equal(await check("request","a"),null);
  const denied=await check("request","a");
  assert.equal(denied.headers.get("Retry-After"),"10");
  assert.equal(await code(denied),"rate_limited");
  assert.equal(await check("request","b"),null);
  time+=10000;
  assert.equal(await check("request","a"),null);
});

test("simultaneous reservations across workers cannot exceed the global allowance", {timeout:30000},async()=>{
  const responses=await Promise.all(["a","b","c","d"].map(id=>reserve({HTA_HOSTED_DAILY_REQUESTS:"1"})("ai",id)));
  assert.equal(responses.filter(r=>!r).length,1);
  for(const denied of responses.filter(Boolean)) assert.equal(await code(denied),"global_limit");
  const docs=await db.collection("usage").get();
  assert.equal(docs.size,3);
  assert.equal(docs.docs.find(d=>d.id==="deepseek_month").get("reservedMicroUsd"),1000);
});

test("daily and monthly windows reset separately and denied requests do not debit customers",async()=>{
  const check=reserve();
  for(const id of ["a","a","b"]) assert.equal(await check("ai",id),null);
  assert.equal(await code(await check("ai","a")),"daily_limit");
  assert.equal(await code(await check("ai","b")),"global_limit");
  time+=10000;
  assert.equal(await check("ai","a"),null);
  assert.equal(await code(await check("ai","b")),"budget_limit");
  time+=86400000;
  assert.equal(await check("ai","b"),null);
});

test("missing credentials, invalid counters and disabled budgets fail closed",async()=>{
  assert.equal((await firestoreQuota({})("request","a")).status,503);
  assert.equal((await reserve({HTA_CUSTOMER_RPM:"bad"})("request","a")).status,503);
  for(const field of ["HTA_HOSTED_MONTHLY_MICRO_USD","HTA_HOSTED_RESERVE_MICRO_USD","HTA_HOSTED_DAILY_REQUESTS"])
    assert.equal((await reserve({[field]:"0"})("ai","a")).status,403);
  await db.doc("usage/deepseek_day").set({count:1});
  assert.equal((await reserve()("ai","a")).status,503);
});

test("query and SSE share limits, no evidence costs no AI quota, retrieval remains available",async()=>{
  let calls=0;
  const run=makeAssistant(config,async url=>{
    assert.equal(url,"https://api.deepseek.com/chat/completions");
    calls++;
    return Response.json({choices:[{finish_reason:"stop",message:{content:'{"ids":["1.1"]}'}}]});
  },undefined,async()=>({uid:"alice"}),reserve({HTA_CUSTOMER_DAILY_AI:"1",HTA_CUSTOMER_RPM:"4"}));
  const ask=(mode,stream=false,question="Taj Mahal")=>run(new Request("https://example.org",{method:"POST",
    headers:{"Content-Type":"application/json"},body:JSON.stringify({mode,question})}),stream);
  assert.equal((await ask("ai",false,"explain quantum physics")).status,422);
  assert.equal((await ask("ai")).status,200);
  assert.equal(await code(await ask("ai",true)),"daily_limit");
  assert.equal((await ask("retrieval",true)).status,200);
  assert.equal(await code(await ask("retrieval")),"rate_limited");
  assert.equal(calls,1);
});

test("failed inference is charged once, blocked attempts are not retried",async()=>{
  let calls=0;
  const run=makeAssistant(config,async()=>{calls++; return new Response(null,{status:503})},
    undefined,async()=>({uid:"alice"}),reserve({HTA_CUSTOMER_DAILY_AI:"1"}));
  const ask=()=>run(new Request("https://example.org",{method:"POST",
    headers:{"Content-Type":"application/json"},body:JSON.stringify({question:"Taj Mahal"})}),false);
  assert.equal((await ask()).status,503);
  assert.equal(await code(await ask()),"daily_limit");
  assert.equal(calls,1);
  assert.equal((await db.doc("usage/deepseek_month").get()).get("reservedMicroUsd"),1000);
});

test("storage outages, insufficient budget and invalid authentication prevent all provider calls",async()=>{
  let calls=0;
  for(const [uid,check,status] of [
    ["alice",quotas(config,async()=>{throw Error("offline")}),503],
    ["alice",reserve({HTA_HOSTED_MONTHLY_MICRO_USD:"999"}),429],
    [null,reserve(),401],
  ]){
    const run=makeAssistant(config,async()=>{calls++; throw Error()},undefined,async()=>uid?{uid}:null,check);
    const r=await run(new Request("https://example.org",{method:"POST",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({question:"Taj Mahal"})}),true);
    assert.equal(r.status,status);
  }
  assert.equal(calls,0);
});

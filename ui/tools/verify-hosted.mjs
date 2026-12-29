import test from "node:test";
import assert from "node:assert/strict";
import { makeAssistant } from "../server/http.ts";

const env = { HTA_PROVIDER_ORDER:"hosted", HTA_HOSTED_ENABLED:"true",
  HTA_GATEWAY_TOKEN:"gateway".repeat(6), HTA_LLM_API_KEY:"fake-model-secret",
  HTA_QUOTA_REST_URL:"https://mock.upstash.io", HTA_QUOTA_REST_TOKEN:"fake-store-secret",
  HTA_HOSTED_DAILY_REQUESTS:"1" };
const ask = (run, params={}, stream=false) => run(new Request("https://example.org", {
  method:"POST",headers:{Authorization:"Bearer "+env.HTA_GATEWAY_TOKEN,"Content-Type":"application/json"},
  body:JSON.stringify({question:"Tell me about the Taj Mahal",...params}),
}),stream);
function fake(selection={ids:["1.1"]}, status=200) {
  const calls=[];
  let count=0;
  const send=async (url,options)=>{
    calls.push({url,...options});
    if(url===env.HTA_QUOTA_REST_URL) return Response.json({result:++count});
    return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify(selection)}}]}, {status});
  };
  return {send,calls};
}
test("verified UNESCO excerpts, isolated secrets and server-selected destinations",async()=>{
  const {calls,send}=fake();
  const r=await ask(makeAssistant(env,send));
  assert.equal(r.status,200);
  const body=await r.json();
  assert.match(body.answer.text,/\[1\]$/);
  assert.ok(body.sources[0].text.includes(body.answer.text.slice(0,-4)));
  assert.equal(body.answer.model,"deepseek-flash");
  assert.doesNotMatch(JSON.stringify(body),/fake-|gateway/);
  assert.equal(calls.length,2);
  assert.equal(calls[0].headers.Authorization,"Bearer "+env.HTA_QUOTA_REST_TOKEN);
  assert.equal(calls[1].url,"https://api.deepseek.com/chat/completions");
  assert.equal(calls[1].headers.Authorization,"Bearer "+env.HTA_LLM_API_KEY);
  assert.equal(calls[1].redirect,"error");
  assert.doesNotMatch(calls[1].body,/fake-|gateway/);
});
test("no spend for missing key, missing quota, unsupported questions or retrieval",async()=>{
  const {calls,send}=fake();
  for(const change of [{HTA_LLM_API_KEY:""},{HTA_HOSTED_ENABLED:"false"},{HTA_HOSTED_DAILY_REQUESTS:"0"},{HTA_QUOTA_REST_TOKEN:""}])
    assert.equal((await ask(makeAssistant({...env,...change},send))).ok,false);
  const run=makeAssistant(env,send);
  assert.equal((await ask(run,{question:"explain quantum physics"})).status,422);
  assert.equal((await ask(run,{mode:"retrieval"})).status,200);
  assert.equal((await ask(run,{api_key:"user"})).status,400);
  assert.equal(calls.length,0);
});
test("two instances share one quota and only one completion",async()=>{
  const {calls,send}=fake();
  const responses=await Promise.all([ask(makeAssistant(env,send)),ask(makeAssistant(env,send))]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,403]);
  assert.equal(calls.length,3);
});
test("invalid citations, invented prose and empty evidence withheld before SSE",async()=>{
  for(const output of [{ids:["99.1"]},{ids:[]},{ids:["1.1"],text:"invention"},{ids:["1.1","1.1"]}]){
    const r=await ask(makeAssistant(env,fake(output).send),{},true);
    assert.equal(r.status,422);
    assert.doesNotMatch(await r.text(),/delta|invention/);
  }
});
test("provider failure does not retry",async()=>{
  const {calls,send}=fake({},429);
  assert.equal((await ask(makeAssistant(env,send))).status,503);
  assert.equal(calls.length,2);
});

import test from "node:test";
import assert from "node:assert/strict";
import { makeAssistant } from "../server/http.ts";
import query from "../api/v1/assistant/query.ts";
import stream from "../api/v1/assistant/stream.ts";

const key = "test-only-".repeat(5);
const env = { HTA_GATEWAY_TOKEN:key };
const dev = { ...env, NODE_ENV:"development" };
const request = (params={}, token=key) => new Request("https://example.org/api/v1/assistant/query", {
  method:"POST", headers:{"Content-Type":"application/json", Authorization:"Bearer "+token},
  body:JSON.stringify({ question:"Taj Mahal", mode:"retrieval", ...params }),
});
test("actual Vercel exports serve catalogue JSON and SSE with providers disabled", async () => {
  Object.assign(process.env, env, { HTA_LOCAL_ENABLED:"false", HTA_RUNPOD_ENABLED:"false",
    HTA_HOSTED_ENABLED:"false", HTA_PROVIDER_ORDER:"hosted" });
  const r = await query.fetch(request({top_k:1}));
  assert.equal(r.status,200);
  const data = await r.json();
  assert.equal(data.sources.length,1);
  assert.match(data.sources[0].source_url,/whc.unesco.org/);
  assert.equal(data.answer,null);
  const s = await stream.fetch(request());
  assert.match(s.headers.get("content-type"),/event-stream/);
  assert.deepEqual((await s.text()).match(/event: \w+/g),["event: meta","event: sources","event: done"]);
  assert.equal((await query.fetch(request({mode:"ai"}))).status,503);
});
test("rejects missing configuration, unauthorized callers, overrides and oversized input",async()=>{
  const run = makeAssistant(env);
  assert.equal((await makeAssistant({})(request())).status,503);
  assert.equal((await run(request({},"bad"))).status,401);
  assert.equal((await run(new Request("https://example.org"))).status,405);
  for (const params of [{model:"x"},{question:" "},{top_k:11},{mode:"other"},{sources:[]}])
    assert.equal((await run(request(params))).status,400);
  assert.equal((await run(request({question:"a".repeat(17000)}))).status,413);
});
test("outage permits catalogue recovery but backend auth failures do not",async()=>{
  for (const [status,expected] of [[503,200],[401,503]]) {
    const run = makeAssistant(dev,async()=>new Response("private",{status}));
    const r = await run(request());
    assert.equal(r.status,expected);
    assert.doesNotMatch(await r.text(),/private/);
  }
});
test("only grounded answers enter SSE and credentials stay server-side",async()=>{
  for (const grounded of [true,false]) {
    let sent;
    const run = makeAssistant(dev,async(url,opts)=>{
      sent = [url,opts.headers.get("authorization"),opts.redirect];
      return Response.json({mode:"ai", sources:[{rank:1,text:"Taj Mahal",chunk_id:"1",score:1,score_label:"score"}],
        answer:{text:"answer content",grounded,grounding:{grounded,status:"ok",coverage:1,entity_support:1}}});
    });
    const r = await run(request({mode:"ai"}),true);
    assert.deepEqual(sent,["http://127.0.0.1:8010/v1/assistant/query",null,"manual"]);
    assert.equal(r.status,grounded?200:422);
    const body = await r.text();
    assert.equal(body.includes("answer content"),grounded);
    if(grounded) assert.match(body,/event: delta.*event: grounding.*event: done/s);
  }
});

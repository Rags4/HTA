import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { makeAssistant } from "../server/http.ts";
import access from "../api/v1/assistant/access.ts";

test("pilot client through JSON and SSE, primary outage and hosted fallback",async()=>{
  process.env.VITE_HTA_HYBRID="true";
  const user="u".repeat(48);
  const env={NODE_ENV:"development",HTA_USER_TOKENS:JSON.stringify({test:user}),
    HTA_GATEWAY_TOKEN:"g".repeat(48),HTA_HOSTED_ENABLED:"true",HTA_LLM_API_KEY:"mock-secret",
    HTA_QUOTA_REST_URL:"https://fake.upstash.io",HTA_QUOTA_REST_TOKEN:"quota",HTA_HOSTED_DAILY_REQUESTS:"1"};
  Object.assign(process.env,env);
  const vite=await createServer({configFile:false,envDir:false,server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
  const original=globalThis.fetch;
  let calls=0;
  const run=makeAssistant(env,async url=>{
    if(url.startsWith("http://127.")) return new Response(null,{status:503});
    if(url===env.HTA_QUOTA_REST_URL) return Response.json({result:++calls});
    return Response.json({choices:[{finish_reason:"stop",message:{content:'{"ids":["1.1"]}'}}]});
  });
  try {
    const pilot=await vite.ssrLoadModule("/src/services/pilot.ts");
    assert.equal(pilot.hybridAssistant,true);
    const api=await vite.ssrLoadModule("/src/services/apiClient.ts");
    globalThis.fetch=async (path,opts)=>{
      assert.match(path,/^\/api\/v1\/assistant\/(access|stream|query)$/);
      assert.equal(opts.mode,"same-origin");
      const req=new Request("https://example.org"+path,opts);
      if(path.endsWith("access")) return access.fetch(req);
      assert.equal(req.headers.get("authorization"),"Bearer "+user);
      return run(req,path.endsWith("stream"));
    };
    await assert.rejects(pilot.unlock("wrong"));
    await pilot.unlock(user);
    const p=await api.askAssistant("Taj Mahal","en",{mode:"retrieval"});
    assert.equal(p.origin,"retrieval");
    assert.match(p.citations[0].url,/whc.unesco.org/);
    assert.equal(calls,0);
    const ich=await api.askAssistantStream("Yoga","en",{mode:"retrieval"});
    assert.equal(ich.origin,"retrieval");
    assert.ok(ich.citations.some(c=>c.url.startsWith("https://ich.unesco.org/")));
    assert.equal(api.heritageUrl({sourceUrl:"https://ich.unesco.org.evil.test/"}),null);
    const a=await api.askAssistantStream("Taj Mahal","en",{mode:"ai"});
    assert.equal(a.origin,"rag",a.detail);
    assert.equal(a.grounding.status,"extractive");
    assert.match(a.answer,/\[1\]/);
    const denied=await api.askAssistantStream("Taj Mahal","en",{mode:"ai"});
    assert.match(denied.detail,/^access_denied/);
  } finally { globalThis.fetch=original; await vite.close(); }
});

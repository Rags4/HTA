import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPair, SignJWT } from "jose";
import { verifyIdentity } from "../server/firebaseIdentity.ts";
import { makeAssistant } from "../server/http.ts";

const {publicKey,privateKey} = await generateKeyPair("RS256");
const now = Math.floor(Date.now()/1000);
const env={HTA_FIREBASE_AUTH_ENABLED:"true", HTA_GATEWAY_TOKEN:"g".repeat(48)};
const issue = (changes={}) => new SignJWT({
  sub:"test-user",iat:now,exp:now+3600,auth_time:now,
  aud:"hta-assistant",iss:"https://securetoken.google.com/hta-assistant",
  firebase:{sign_in_provider:"password"},...changes
}).setProtectedHeader({alg:"RS256",kid:"fixture"}).sign(privateKey);
const req=(token,mode="retrieval")=>new Request("https://example.org/api/v1/assistant/query",{
  method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
  body:JSON.stringify({question:"Taj Mahal",mode}),
});
const identity = request=>verifyIdentity(request,async()=>publicKey);

test("verified Google and email identities",async()=>{
 for(const sign_in_provider of ["password","google.com"])
  assert.deepEqual(await identity(req(await issue({firebase:{sign_in_provider}}))),{uid:"test-user"});
});
test("invalid identity is refused",async()=>{
 for(const claims of [{sub:""},{aud:"another"},{iss:"another"},{exp:now-1},{auth_time:now+1},{iat:now+100},{firebase:{sign_in_provider:"anonymous"}}])
   assert.equal(await identity(req(await issue(claims))),null);
 const other=await generateKeyPair("RS256");
 assert.equal(await verifyIdentity(req(await issue()),async()=>other.publicKey),null);
});
test("Firebase routes reject pilot codes and never invoke Redis, Runpod or inference",async()=>{
 let calls=0;
 const run=makeAssistant(env,async()=>{calls++;throw Error()},undefined,identity,async()=>null);
 assert.equal((await run(req(env.HTA_GATEWAY_TOKEN))).status,401);
 const token=await issue();
 assert.equal((await run(req(token,"ai"))).status,403);
 assert.equal((await run(req(token))).status,200);
 assert.match(await (await run(req(token),true)).text(),/Taj Mahal/);
 assert.equal(calls,0);
});

import { createServer } from "vite";
import assert from "node:assert/strict";

const server = await createServer({server:{middlewareMode:true,hmr:false},appType:"custom"});
try {
  const { travelRequest: ask } = await server.ssrLoadModule("/src/services/travelAssistant.ts");
  const question = "tell me about the distance and POI from the Mahabalipuram to Great Living Chola";
  const failed = async () => { throw Error("Offline"); };
  const fake = async (lat,lng) => ({
    center:{lat,lng}, radius_m:10000, coverage:{scope:"rectangular_extract",bbox:[76,8,82,14],note:"Nodes only"},
    pois:["Museum","Fort","Fort"].map((name,i)=>({osm_id:i+1,name,osm_type:"node",distance_m:100+i})),
    attribution:"OSM",licence:"ODbL"
  });
  const pair = await ask(question,"en",false,fake);
  console.log(pair.text);
  assert.match(pair.text,/20[0-9]\.\d km straight-line/);
  assert.equal(pair.sites.length,2);
  assert.equal(pair.pois.length,2);
  assert.match(pair.notices.join(" "),/reference point/);
  const plan = await ask("Plan one day in Mahabalipuram","en",false,fake);
  assert.match(plan.text,/Morning.*Museum/);
  assert.match(plan.text,/Afternoon.*Fort/);
  assert.doesNotMatch((await ask("Plan one day in Mahabalipuram","en",true,fake)).text,/Morning/);
  assert.equal((await ask("POIs near Taj Mahal","en",false,fake)).pois.length,0);
  assert.match((await ask(question,"en",false,failed)).notices.join(" "),/unavailable/);
  assert.match((await ask("distance from Hampi to unknown","en",false,fake)).text,/unique/);
  assert.match((await ask("distance between Mamallapuram and Mahabalipuram","en",false,fake)).text,/same/);
  assert.equal(ask("Tell me about Mahabalipuram","en",false,fake),undefined);
  if(process.argv.includes("--live")){
    const live=await ask(question,"en",false);
    console.log(live.text,live.notices);
    assert.ok(live.pois.length);
    const day=await ask("Plan one day in Thanjavur","en",false);
    console.log(day.text);
    assert.match(day.text,/Morning/);
  }
  console.log("Travel checks passed");
} finally {await server.close()}

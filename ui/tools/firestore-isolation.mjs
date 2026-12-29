import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, getDocs, collection, collectionGroup, setDoc, updateDoc, deleteDoc,
  serverTimestamp, writeBatch, setLogLevel } from "firebase/firestore";

setLogLevel("silent");
const env = await initializeTestEnvironment({
  projectId:"demo-hta-assistant",
  firestore:{host:"127.0.0.1",port:8195,rules:readFileSync(new URL("../../firestore.rules",import.meta.url),"utf8")}
});
after(async()=>{ await env.clearFirestore(); await env.cleanup(); });
await env.clearFirestore();
const user=(uid,method)=>env.authenticatedContext(uid,{firebase:{sign_in_provider:method}}).firestore();
const alice=user("alice","password"), bob=user("bob","google.com");
const guest=env.unauthenticatedContext().firestore();
const profile={displayName:"Test",updatedAt:serverTimestamp()};
const prefs={language:"ta",textScale:1,voiceReplies:true};
const place={savedAt:serverTimestamp()};
const plan={destination:"Agra",startDate:"2027-01-10",days:2,preferences:["History"],
  siteIds:["whc-252"],createdAt:serverTimestamp(),travelParty:"Solo"};
const paths=[["",profile],["/preferences/default",prefs],["/savedPlaces/whc-252",place],["/itineraries/trip",plan]];

test("both sign-in providers can create and read their own records",async()=>{
  for(const [db,id] of [[alice,"alice"],[bob,"bob"]]) {
    for(const [suffix,data] of paths){
      const ref=doc(db,"users/"+id+suffix);
      await assertSucceeds(setDoc(ref,data));
      assert.ok((await assertSucceeds(getDoc(ref))).exists());
    }
    await assertSucceeds(updateDoc(doc(db,"users/"+id+"/itineraries/trip"),{days:3}));
    await assertSucceeds(getDocs(collection(db,"users/"+id+"/savedPlaces")));
  }
});

test("other users, anonymous providers and signed-out clients cannot access records",async()=>{
  for(const [db,id] of [[bob,"alice"],[alice,"bob"],[guest,"alice"],[user("alice","anonymous"),"alice"]]){
    for(const [suffix,data] of paths){
      const ref=doc(db,"users/"+id+suffix);
      await assertFails(getDoc(ref));
      await assertFails(setDoc(ref,data));
      await assertFails(updateDoc(ref,data));
      await assertFails(deleteDoc(ref));
    }
    await assertFails(setDoc(doc(db,"users/"+id+"/savedPlaces/new"),place));
    await assertFails(getDocs(collection(db,"users/"+id+"/itineraries")));
  }
});

test("no user enumeration or cross-account collection queries",async()=>{
  await assertFails(getDocs(collection(alice,"users")));
  await assertFails(getDocs(collectionGroup(alice,"savedPlaces")));
});

test("privilege escalation, unexpected paths, invalid fields and quota writes are denied",async()=>{
  for(const path of ["users/alice/usage/today","usage/global","admins/alice","users/alice/private/key"]){
    await assertFails(setDoc(doc(alice,path),{count:0}));
    await assertFails(getDoc(doc(alice,path)));
  }
  await assertFails(setDoc(doc(alice,"users/alice"),{...profile,admin:true}));
  await assertFails(setDoc(doc(alice,"users/alice/preferences/default"),{...prefs,textScale:99}));
  await assertFails(setDoc(doc(alice,"users/alice/savedPlaces/new"),{savedAt:0}));
  await assertFails(updateDoc(doc(alice,"users/alice/itineraries/trip"),{days:0}));
  await assertFails(updateDoc(doc(alice,"users/alice/itineraries/trip"),{createdAt:new Date(0)}));
});

test("conversation and message history are only readable by their owner",async()=>{
  for(const path of ["users/alice/conversations/chat","users/alice/conversations/chat/messages/one"]){
    await env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),path),{text:"test"}));
    await assertSucceeds(getDoc(doc(alice,path)));
    for(const db of [bob,guest]) await assertFails(getDoc(doc(db,path)));
    await assertFails(setDoc(doc(alice,path),{text:"fake"}));
    await assertFails(deleteDoc(doc(alice,path)));
  }
});

test("mixed-owner writes fail atomically and owner deletion works",async()=>{
  const batch=writeBatch(alice);
  batch.delete(doc(alice,"users/alice/savedPlaces/whc-252"));
  batch.delete(doc(alice,"users/bob/savedPlaces/whc-252"));
  await assertFails(batch.commit());
  assert.ok((await getDoc(doc(alice,"users/alice/savedPlaces/whc-252"))).exists());
  for(const [suffix] of [...paths].reverse()) await assertSucceeds(deleteDoc(doc(alice,"users/alice"+suffix)));
});

test("first login creates minimal documents and later logins retain customer choices", async () => {
  const {customerRecords}=await import("../src/services/customerRecords.ts");
  const db=user("first","password");
  const account=customerRecords(db,"first");
  await account.initialize(null,{...prefs, favourites:["private"],itineraries:[]});
  const profileRef=doc(db,"users/first");
  const settingsRef=doc(db,"users/first/preferences/default");
  assert.equal((await getDoc(profileRef)).data().displayName,"Traveller");
  assert.deepEqual((await getDoc(settingsRef)).data(),prefs);
  await account.rename("  Test traveller  ");
  await account.change({language:"hi"});
  await account.initialize("New provider name",{...prefs,voiceReplies:false});
  assert.equal((await getDoc(profileRef)).data().displayName,"Test traveller");
  assert.deepEqual((await getDoc(settingsRef)).data(),{...prefs,language:"hi"});
  assert.throws(()=>account.rename("  "));
  await assertFails(customerRecords(bob,"first").change({voiceReplies:false}));
});

test("two clients synchronize the same UID without overwriting unrelated fields", {timeout:15000},async()=>{
  const {customerRecords}=await import("../src/services/customerRecords.ts");
  const a=customerRecords(user("shared","google.com"),"shared");
  const b=customerRecords(user("shared","google.com"),"shared");
  await a.initialize("Test",prefs);
  let stop;
  try {
    let notify;
    const next=(matches=()=>true)=>new Promise(resolve=>{notify=value=>{if(matches(value)) resolve(value)}});
    const initial=next();
    stop=b.watch((name,values,status)=>{
      if(status==="Synced") notify({name,values});
    },()=>assert.fail("watch failed"));
    assert.deepEqual(await initial,{name:"Test",values:prefs});
    const renamed=next(event=>event.name==="Visitor");
    await a.rename("Visitor");
    assert.equal((await renamed).name,"Visitor");
    await Promise.all([a.change({textScale:1.5}),b.change({voiceReplies:false})]);
    const latest=next(event=>event.values.language==="fr");
    await a.change({language:"fr"});
    assert.deepEqual((await latest).values,{language:"fr",textScale:1.5,voiceReplies:false});
  } finally { stop?.(); }
});

test("profile initialization sanitizes invalid device defaults and repairs missing preferences",async()=>{
  const {customerRecords}=await import("../src/services/customerRecords.ts");
  const db=user("repair","password");
  const account=customerRecords(db,"repair");
  await setDoc(doc(db,"users/repair"),profile);
  await account.initialize(null,{language:"bad",textScale:999,voiceReplies:"false"});
  assert.deepEqual((await getDoc(doc(db,"users/repair/preferences/default"))).data(),
    {language:"en",textScale:1,voiceReplies:false});
  assert.equal((await getDoc(doc(db,"users/repair"))).data().displayName,"Test");
});

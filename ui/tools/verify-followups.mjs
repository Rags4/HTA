import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const code = readFileSync(new URL("../src/services/heritageFollowup.ts", import.meta.url), "utf8");
const js = ts.transpile(code, { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 });
const { heritageFollowup } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
const taj = { unescoId: "252", siteName: "Taj Mahal" };
const other = { unescoId: "241", siteName: "Group of Monuments at Hampi" };
for (const [lang, question, expected] of [
  ["ta", "அது எந்த நாட்டில் உள்ளது?", "எந்த நாட்டில் உள்ளது?"],
  ["ta", "அதன் வரலாறு என்ன?", "பற்றி சொல்லுங்கள்"],
  ["ta", "இதை யார் கட்டியது?", "யார் கட்டியது?"],
  ["ta", "அது எப்போது கட்டப்பட்டது?", "எப்போது கட்டப்பட்டது?"],
  ["hi", "यह किस देश में है?", "किस देश में है?"],
  ["hi", "इसका इतिहास बताइए।", "का इतिहास बताइए"],
  ["hi", "इसे किसने बनवाया?", "किसने बनवाया?"],
  ["hi", "उसका निर्माण कब हुआ?", "का निर्माण कब हुआ?"],
]) {
  assert.equal(heritageFollowup(question, lang, [taj, taj]), "Taj Mahal " + expected);
  assert.equal(heritageFollowup(question, lang, [taj, other]), question);
  assert.equal(heritageFollowup(question, lang, []), question);
}
assert.equal(heritageFollowup("हम्पी का इतिहास", "hi", [taj]), "हम्पी का इतिहास");
console.log("25 follow-up checks passed");

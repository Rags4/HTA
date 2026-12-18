import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
try {
  const { selectPassage, reviewSavedPlan } = await server.ssrLoadModule("/src/services/heritagePassages.ts");
  const unrelated = [{ unescoId: "831", text: "Park plan visitor itineraries" }];
  const check = selectPassage("check the Saved itineraries then tell is plan is good", unrelated);
  assert(check.suggestAI);
  assert(!check.site);
  assert.match(check.text, /Generated answer/);
  assert.match(reviewSavedPlan([]), /no saved itinerary/);
  const review = reviewSavedPlan([{
    destination: "All Tamil Nadu", days: 5, travelParty: "Family with children",
    siteIds: ["tn-brihadisvara-thanjavur", "whc-250", "tn-darasuram-airavatesvara"],
  }]);
  assert.match(review, /remove the group/);
  assert.equal(selectPassage("Give me a short description of the Taj Mahal").label, "Short description");
  assert.match(selectPassage("Who built the Taj Mahal?").text, /Shah Jahan/);
  assert.equal(selectPassage("Which country is the Taj Mahal in?").text, "India");
  assert.equal(selectPassage("When was the Taj Mahal inscribed?").text, "1983");
  assert.match(selectPassage("Tell me about Mahabalipuram", [{ unescoId: "249" }]).text, /Pallava/);
  assert(selectPassage("What is the entry fee for the Taj Mahal?", unrelated).suggestAI);
  assert(selectPassage("Is it raining today?", unrelated).suggestAI);
  const combined = selectPassage("Taj Mahal description and short description");
  assert.equal(combined.text, combined.site.summary);
  console.log("Passage and saved plan checks passed");
} finally {
  await server.close();
}

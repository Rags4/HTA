import { allSites, getSite } from "./heritageService";
import type { HeritageSite, SavedItinerary } from "@/types/heritage";
import type { RagSource } from "./apiClient";

export interface Passage {
  label: string;
  text: string;
  site?: HeritageSite;
  suggestAI?: boolean;
}

const normalize = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const names = allSites.map(site => ({ site, name: normalize(site.name) })).filter(row => row.name);

export function savedPlanQuestion(question: string) {
  return /\b(?:saved|my|our)\s+(?:(?:travel|trip|holiday)\s+)?(?:itinerar(?:y|ies)|plans?|trips?)\b/i.test(question);
}

export function reviewSavedPlan(plans: SavedItinerary[]): string {
  const plan = plans[0];
  if (!plan) return "There is no saved itinerary in this browser. Save a plan in Planner first.";
  const stops = plan.siteIds.length;
  const pace = stops / Math.max(1, plan.days);
  const advice = [`Most recently saved plan: ${plan.destination} · ${plan.days} days · ${stops} entries · ${plan.travelParty}.`];
  if (plan.siteIds.includes("whc-250") && plan.siteIds.some(id =>
    ["tn-brihadisvara-thanjavur", "tn-gangaikondacholapuram", "tn-darasuram-airavatesvara"].includes(id))) {
    advice.push("Great Living Chola Temples is a group that includes individual temples in your plan. Count each temple once and remove the group as a separate stop.");
  }
  if (new Set(plan.siteIds).size < stops) advice.push("Some entries repeat. Check whether you want to visit them twice.");
  if (plan.siteIds.some(id => !getSite(id)?.location.point)) advice.push("Some entries have no map point. Confirm their locations before setting the route.");
  advice.push(`The plan averages ${Number(pace.toFixed(1))} entries per day. ` +
    (pace >= 3 ? "Consider making the last stop optional to leave time for travel and breaks." : "Leave time for travel and breaks between stops."));
  advice.push("I can check the saved list and pace. Opening hours, road times and exact day assignments are unverified.");
  return advice.join("\n\n");
}

export function suggestGeneration(question: string): Passage {
  const reason = savedPlanQuestion(question)
    ? "UNESCO descriptions cannot assess a saved itinerary. Use Generated answer to check the most recent plan saved in this browser."
    : "I couldn’t find a heritage description that answers this question directly. Try the full heritage name or use Generated answer for a broader question.";
  return { label: "Passages only", text: reason, suggestAI: true };
}

// Similarity ranks candidates. A matching title and a supported request are
// required before showing any source. Never display raw management chunks.
export function selectPassage(question: string, sources: RagSource[] = []): Passage {
  const q = normalize(question);
  const fallback = () => suggestGeneration(question);
  if (!q || savedPlanQuestion(question)) return fallback();
  const padded = ` ${q} `;
  const exact = names.filter(row => padded.includes(` ${row.name} `)).sort((a,b) => b.name.length - a.name.length);
  if (exact.length > 1 && exact[0].name === exact[1].name) return fallback();
  let match = exact[0];
  // Short names are accepted only when unambiguous in the catalogue.
  let subject = match?.name;
  if (!match) {
    subject = q.replace(/^(?:please )?(?:tell me about|what is|where is|describe|show me|give me|which country is) /, "")
      .replace(/^(?:the |a )?(?:(?:short |full )?description (?:of |for )?)?(?:the )?/, "")
      .replace(/ (?:in|short description|description|details)$/, "");
    if (subject.length < 4) return fallback();
    const candidates = names.filter(row => (" " + row.name + " ").includes(" " + subject + " "));
    const properties = candidates.filter(row => row.site.id.startsWith("whc-"));
    if (candidates.length !== 1 && properties.length !== 1) return fallback();
    match = properties[0] ?? candidates[0];
    if (sources.length && match.site.id.startsWith("whc-") &&
        !sources.some(source => "whc-" + source.unescoId === match.site.id)) return fallback();
  }
  const { site } = match;
  const intent = padded.replace(" " + subject + " ", " ").trim()
    .replace(/\b(?:please|a|an|the|me|of|about|for|world heritage property|world heritage site)\b/g, " ")
    .replace(/\s+/g, " ").trim();
  const answer = (label: string, text: string): Passage => ({ label, site, text });
  if (/^(?:where is|where is located|(?:what|which) country is(?: located)?(?: in)?|country|location)$/.test(intent)) {
    return answer("Location", [site.location.district, site.location.state, site.location.country].filter(Boolean).join(", "));
  }
  if (/^(?:what is |which |what )?(?:category|heritage category|heritage type)$/.test(intent)) {
    return answer("Category", site.unesco?.listType || site.subtype);
  }
  if (/^(?:when was (?:inscribed|listed)|(?:year|date) (?:inscription|listing)|inscription year)$/.test(intent) && site.unesco?.inscriptionYear) {
    return answer("Inscription year", String(site.unesco.inscriptionYear));
  }
  const description = site.history?.trim() || site.summary.trim();
  if (!description) return fallback();
  if (/^(?:who built|who constructed|when was built|when was constructed)$/.test(intent)) {
    const sentence = description.split(/(?<=[.!?])\s+/).find(line =>
      /\b(?:built|constructed|commissioned)\b/i.test(line) &&
      (intent.startsWith("who") ? /\bby\b/i.test(line) : /\b(?:\d{3,4}|century|centuries)\b/i.test(line)));
    return sentence ? answer("Description", sentence) : fallback();
  }
  if (/^which temples make up$/.test(intent) && site.id === "whc-250") {
    return answer("Description", description);
  }
  if (!/^(?:(?:what is|tell|show|give|provide|describe|explain|share|can you describe) ?)?(?:(?:short|brief|full|detailed|heritage) )?(?:description|details|information|overview|history|summary|short description and description|description and short description)?$/.test(intent)) return fallback();
  if (/(?:short description|brief description|summary)$/.test(intent) && !intent.includes(" and ") && site.summary) {
    return answer("Short description", site.summary);
  }
  if (site.summary && site.summary !== description && !intent.includes("full")) {
    return answer("Description", "Short description\n" + site.summary + "\n\nDescription\n" + description);
  }
  return answer("Description", description);
}

import { allSites, getSite, haversineKm } from "./heritageService";
import { coverageNotice, fetchNearbyPois, formatDistance, searchCoverage, type Poi } from "./poiService";
import type { HeritageSite } from "@/types/heritage";

const aliases: Record<string, string> = {
  mahabalipuram: "whc-249", mamallapuram: "whc-249", "great living chola": "whc-250",
  "great living chola temples": "whc-250", "chola temples": "whc-250", hampi: "whc-241",
  "shore temple": "tn-shore-temple", "pancha rathas": "tn-pancha-rathas",
  thanjavur: "tn-brihadisvara-thanjavur", darasuram: "tn-darasuram-airavatesvara",
  gangaikondacholapuram: "tn-gangaikondacholapuram", madurai: "tn-meenakshi-madurai",
};
function resolve(place: string) {
  const name = place.trim().replace(/^the /, "");
  if (Object.prototype.hasOwnProperty.call(aliases, name)) return getSite(aliases[name]);
  const matches = allSites.filter(s => s.name.toLowerCase() === name);
  return matches.length === 1 ? matches[0] : undefined;
}

export interface TravelResult {
  text: string;
  sites: HeritageSite[];
  notices: string[];
  pois: Poi[];
}

async function nearby(site: HeritageSite, fetcher: typeof fetchNearbyPois) {
  const { lat, lng } = site.location.point!;
  try {
    const result = await fetcher(lat, lng, 10000, ["attraction", "museum", "historic", "heritage", "worship"], 100);
    const coverage = searchCoverage(result);
    const seen = new Set([site.name.toLowerCase(), site.name.split(",")[0].toLowerCase()]);
    const pois = coverage === "outside" ? [] : result.pois
      .filter(p => p.osm_type === "node" && p.name?.trim() && Number.isSafeInteger(p.osm_id)
        && p.distance_m >= 0 && p.distance_m <= 10000)
      .sort((a, b) => a.distance_m - b.distance_m)
      .filter(p => {
        const name = p.name!.trim().toLowerCase();
        if (seen.has(name)) return false;
        seen.add(name);
        return true;
      }).slice(0, 3);
    return { pois, notices: [coverageNotice(coverage), result.coverage.note,
      result.attribution + " · " + result.licence] };
  } catch {
    return { pois: [], notices: ["Nearby lookup unavailable. Try again when the location service is connected."] };
  }
}

export function travelRequest(raw: string, language: string, retrieval: boolean,
                              fetcher = fetchNearbyPois): Promise<TravelResult> | undefined {
  if (!/^en(?:-|$)/i.test(language)) return;
  const q = raw.toLowerCase().trim().replace(/[?.!]+$/, "").replace(/\s+/g, " ")
    .replace(/^(?:please |tell me about |what is |show me |give me )?(?:the )?/, "");
  const pair = q.match(/^(distance(?: (?:and|&) (?:nearby )?(?:pois?|points of interest))?|how far is|driving distance|road distance) (?:from |between )?(.+?) (?:to|and|from) (.+)$/);
  const around = q.match(/^(?:nearby )?(?:pois?|points of interest|places to visit|attractions|what can i visit) (?:near|around|in|at) (.+)$/);
  const plan = q.match(/^(?:plan (?:one|a|1) day in|(?:one[ -]day |1[ -]day )?itinerary (?:for|in)|day trip to) (.+)$/)
    ?? q.match(/^(.+?) (?:one[ -]day )?itinerary$/);
  if (!pair && !around && !plan) return;
  const places = pair ? [pair[2], pair[3]] : [(around ?? plan)![1]];
  const sites: HeritageSite[] = [];
  const notices = new Set<string>();
  for (const place of places) {
    const s = resolve(place);
    if (!s?.location.point) return Promise.resolve({
      text: `I need a unique mapped heritage site for “${place}”. Try its full catalogue name.`,
      sites, notices: [], pois: [],
    });
    if (sites.some(item => item.id === s.id)) return Promise.resolve({
      text: "Both names refer to the same catalogue site. Choose two different sites.", sites, notices: [], pois: [],
    });
    sites.push(s);
    if (s.id === "whc-250") notices.add("The Chola group uses one UNESCO reference point. For a specific temple, enter Thanjavur, Darasuram or Gangaikondacholapuram.");
  }
  return (async () => {
    const lines: string[] = [];
    const pois: Poi[] = [];
    if (pair) {
      const km = haversineKm(sites[0].location.point!, sites[1].location.point!);
      lines.push(`${sites[0].name} to ${sites[1].name} · ${km.toFixed(1)} km straight-line distance between catalogue points. Road distances and travel times are unavailable.`);
    }
    if (!pair || /poi/.test(pair[1])) {
      const groups = await Promise.all(sites.map(s => nearby(s, fetcher)));
      groups.forEach((group, i) => {
        const name = sites[i].name;
        const stops = group.pois.map(p => `${p.name} (${formatDistance(p.distance_m)})`);
        if (plan && !retrieval && stops.length) {
          lines.push(`Suggested day in the area · Start at ${name}.\nMorning · ${stops[0]}`);
          if (stops[1]) lines.push(`Afternoon · ${stops[1]}`);
          if (stops[2]) lines.push(`Optional stop · ${stops[2]}`);
          notices.add("Check hours, access and transport before visiting. Distances are from the starting point. The order is a suggestion.");
        } else {
          lines.push(`Within 10 km of ${name} · ${stops.join(", ") || "No named stops available from this search."}`);
        }
        group.notices.forEach(n => notices.add(n));
        for (const p of group.pois) if (!pois.some(x => x.osm_id === p.osm_id)) pois.push(p);
      });
      if (pair) notices.add("POIs are near the endpoints. Their position along a road route is unverified.");
    }
    return { text: lines.join("\n\n"), sites, notices: [...notices], pois };
  })();
}

import { curatedTamilNaduSites } from "@/data/tamilNaduSites";
import rawSnapshot from "@/data/unesco.snapshot.json";
import rawImages from "@/data/site-images.json";
import datasetImageData from "@/data/dataset-images.json";
import type { HeritageClass, HeritageSite, HeritageSource, GeoPoint } from "@/types/heritage";

/* ------------------------------------------------------------------ *
 * Snapshot shapes (produced by tools/extract_unesco.py)
 * ------------------------------------------------------------------ */
interface WhcRecord {
  id: string;
  sourceDataset: string;
  sourceRecordId: string;
  uuid: string;
  name: string;
  summary: string;
  countries: string;
  yearInscribed: string;
  inscriptionAndExtensionYears: string;
  inDanger: boolean;
  areaHectares: string;
  criteria: string;
  category: string;
  statesParties: string;
  region: string;
  image: string;
  imageAuthor: string;
  imageCopyright: string;
  imageCaption: string;
  point: [number, number] | null;
  componentCount: string;
  sourceUrl: string;
}

interface IchRecord {
  id: string;
  sourceDataset: string;
  sourceRecordId: string;
  uuid: string;
  name: string;
  summary: string;
  yearInscribed: string;
  typeOfElement: string;
  countries: string;
  domains: string;
  image: string;
  imageAuthor: string;
  imageCopyright: string;
  sourceUrl: string;
}

interface ImageEntry {
  url: string;
  file?: string | null;
  creditUrl?: string;
  credit?: string;
  licence?: string;
  article?: string;
}

const snapshot = rawSnapshot as unknown as {
  worldHeritage: WhcRecord[];
  intangibleHeritage: IchRecord[];
};

const imageMap = (rawImages as unknown as { images: Record<string, ImageEntry> }).images ?? {};

/**
 * World Heritage properties that lie wholly or partly in Tamil Nadu.
 *
 * Kept as explicit references to the UNESCO record IDs rather than guessing
 * from descriptions. Properties spanning several states are tagged, not
 * silently reassigned.
 */
const TAMIL_NADU_WHC: Record<string, { state: string; note?: string }> = {
  "250": { state: "Tamil Nadu" }, // Great Living Chola Temples
  "249": { state: "Tamil Nadu" }, // Group of Monuments at Mahabalipuram
  "944": { state: "Tamil Nadu", note: "Nilgiri component is in Tamil Nadu" }, // Mountain Railways of India
  "1739": { state: "Tamil Nadu", note: "Gingee Fort is the Tamil Nadu component" },
  "1342": { state: "Tamil Nadu", note: "Tamil Nadu is one of four states" }, // Western Ghats
};

const SUBTYPE_BY_KEYWORD: [RegExp, string][] = [
  [/cave/i, "Cave complex"],
  [/fort/i, "Fort"],
  [/railway|rail/i, "Railway"],
  [/temple/i, "Temple"],
  [/church|convent|basilica/i, "Religious complex"],
  [/monastery|mahavihara/i, "Monastic site"],
  [/national park|sanctuary|wildlife|conservation/i, "Protected landscape"],
  [/stepwell/i, "Stepwell"],
  [/minar|tomb|fort complex/i, "Monument"],
  [/archaeological|harappan/i, "Archaeological site"],
  [/city|urban/i, "Historic city"],
  [/ensemble/i, "Architectural ensemble"],
];

function subtypeFor(name: string, category: string): string {
  for (const [pattern, label] of SUBTYPE_BY_KEYWORD) {
    if (pattern.test(name)) return label;
  }
  return category === "Natural" ? "Natural landscape" : category === "Mixed" ? "Mixed heritage" : "Heritage property";
}

function classFor(category: string): HeritageClass {
  if (category === "Natural") return "natural";
  return "tangible"; // Cultural and Mixed surface as tangible, Mixed also carries natural
}

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

function countryNames(record: WhcRecord | IchRecord): string {
  const names = record.countries.split(",").map((code) => code.trim()).filter(Boolean)
    .map((code) => regionNames.of(code) ?? code);
  return names.join(", ") || ("statesParties" in record ? record.statesParties : "");
}

/**
 * WHC001 stores `https://whc.unesco.org/document/<id>`, which serves real image
 * bytes but cannot be embedded by a browser cross-origin (the CDN answers with
 * ERR_BLOCKED_BY_RESPONSE.NotSameOrigin, and rejects Node clients with 403).
 *
 * Those exact URLs are therefore downloaded once by
 * tools/cache_dataset_images.py, downscaled and served from /public/unesco, so
 * the dataset's own photograph is what the UI shows. Anything left over is not
 * embeddable and is dropped: the alternative photograph or artwork takes over.
 */
function usableDatasetImage(url: string): string | undefined {
  if (!url) return undefined;
  if (/whc\.unesco\.org|ich\.unesco\.org/i.test(url)) return undefined;
  return /\.(jpe?g|png|webp|avif)(\?|$)/i.test(url) ? url : undefined;
}

/** Locally cached copies of the dataset photographs, keyed by site id. */
const cachedDatasetImages = (datasetImageData as unknown as {
  images: Record<string, { src: string; author?: string; copyright?: string; caption?: string }>;
}).images;

function toWorldHeritageSite(record: WhcRecord): HeritageSite {
  const isMixed = record.category === "Mixed";
  const tn = TAMIL_NADU_WHC[record.sourceRecordId];
  const cached = cachedDatasetImages[record.id];
  const datasetImage = cached?.src ?? usableDatasetImage(record.image);
  const image: HeritageSite["image"] = datasetImage
    ? {
        url: datasetImage,
        author: cached?.author || record.imageAuthor || undefined,
        copyright: cached?.copyright || record.imageCopyright || undefined,
        caption: cached?.caption || record.imageCaption || undefined,
      }
    : undefined;

  return {
    id: record.id,
    name: record.name,
    category: classFor(record.category),
    subtype: subtypeFor(record.name, record.category),
    location: {
      state: tn?.state ?? "",
      country: countryNames(record),
      point: record.point ? { lat: record.point[0], lng: record.point[1] } : null,
    },
    summary: record.summary,
    history: record.summary || undefined,
    architecture: undefined,
    culturalSignificance: undefined,
    visitorInfo: {
      note: tn?.note
        ? `${tn.note}. Visitor facilities, timings and tickets are not part of the current dataset.`
        : "Visitor facilities, timings and tickets are not part of the current dataset.",
    },
    unesco: {
      inscriptionYear: record.yearInscribed || undefined,
      criteria: record.criteria || undefined,
      listType: record.category || undefined,
      reference: record.name,
    },
    image,
    tags: [
      record.category,
      ...(isMixed ? ["Mixed"] : []),
      ...(record.inDanger ? ["In danger"] : []),
      ...(tn ? ["Tamil Nadu"] : []),
      record.region,
    ].filter(Boolean),
    verification: "verified",
    sources: [
      { label: "UNESCO World Heritage — WHC001 record", url: record.sourceUrl },
      { label: "UNESCO World Heritage Centre", url: `https://whc.unesco.org/en/list/${record.sourceRecordId}/` },
    ],
    datasetId: record.sourceRecordId,
  };
}

function toIntangibleSite(record: IchRecord): HeritageSite {
  return {
    id: record.id,
    name: record.name,
    category: "intangible",
    subtype: record.typeOfElement || "Living heritage",
    location: { state: "", country: countryNames(record), point: null },
    summary: record.summary,
    history: record.summary,
    period: record.yearInscribed ? `Inscribed ${record.yearInscribed}` : undefined,
    culturalSignificance: record.domains ? `Domains: ${record.domains}` : undefined,
    visitorInfo: {
      note: "Living heritage does not have visitor opening hours. Local practice varies by region and season.",
    },
    unesco: {
      inscriptionYear: record.yearInscribed || undefined,
      listType: record.typeOfElement || undefined,
      reference: record.name,
    },
    image: usableDatasetImage(record.image)
      ? { url: usableDatasetImage(record.image) as string, author: record.imageAuthor || undefined, copyright: record.imageCopyright || undefined }
      : undefined,
    tags: ["Intangible", "Living heritage", ...(record.domains ? [record.domains] : [])],
    verification: "verified",
    sources: [
      { label: "UNESCO Intangible Cultural Heritage", url: record.sourceUrl },
    ],
    datasetId: record.sourceRecordId,
  };
}

function withResolvedImage(site: HeritageSite): HeritageSite {
  const resolved = imageMap[site.id];
  if (!resolved?.url) return site;

  const credit: HeritageSource = {
    label: "Alternative photograph credit / licence",
    url: resolved.creditUrl ?? resolved.url,
  };

  // Dataset photograph stays first. The whc.unesco.org endpoint refuses some
  // cross-origin requests, so a already-resolved photograph is kept as the
  // second attempt instead of dropping straight to artwork.
  if (site.image?.url) {
    if (site.image.url === resolved.url) return site;
    return {
      ...site,
      imageFallback: { url: resolved.url, copyright: resolved.credit },
      sources: [...site.sources, credit],
    };
  }

  return {
    ...site,
    image: { url: resolved.url, caption: site.image?.caption, copyright: resolved.credit },
    sources: [...site.sources, credit],
  };
}

/* ------------------------------------------------------------------ *
 * Catalogue
 * ------------------------------------------------------------------ */

const tamilNadu = curatedTamilNaduSites.map(withResolvedImage);
const worldHeritage = snapshot.worldHeritage.map(toWorldHeritageSite).map(withResolvedImage);
const intangible = snapshot.intangibleHeritage.map(toIntangibleSite).map(withResolvedImage);

/** Full merged catalogue: curated Tamil Nadu first, then dataset records. */
export const allSites: HeritageSite[] = [...tamilNadu, ...worldHeritage, ...intangible].sort((a, b) =>
  a.name.localeCompare(b.name),
);

export const siteById = new Map(allSites.map((site) => [site.id, site]));

export function getSite(id: string | undefined): HeritageSite | undefined {
  return id ? siteById.get(id) : undefined;
}

export const CATEGORY_LABELS: Record<HeritageClass, { title: string; blurb: string; accent: string }> = {
  tangible: {
    title: "Tangible Heritage",
    blurb: "Temples, forts, monuments and excavated sites you can walk through.",
    accent: "terracotta",
  },
  intangible: {
    title: "Intangible Heritage",
    blurb: "Living traditions — dance, craft, music and festival practice.",
    accent: "gold",
  },
  natural: {
    title: "Natural Heritage",
    blurb: "Coasts, forests, wetlands and hill landscapes.",
    accent: "forest",
  },
};

/** A property qualifies for a class if it is that class, or Mixed heritage. */
export function matchesClass(site: HeritageSite, target: HeritageClass): boolean {
  if (site.category === target) return true;
  return target === "natural" && site.tags.includes("Mixed");
}

export function stateOf(site: HeritageSite): string {
  if (site.location.state) return site.location.state;
  if (site.location.country && site.location.country !== "India") return site.location.country;
  return site.category === "intangible" ? "India — living tradition" : "India — other states";
}

// A transnational property belongs to each participating country, once per group.
export const byLocation = new Map<string, HeritageSite[]>();
for (const site of allSites) {
  const places = new Set([
    ...site.location.country.split(", "),
    site.location.state,
    site.location.district,
  ]);
  for (const place of places) {
    if (!place) continue;
    const group = byLocation.get(place) ?? [];
    group.push(site);
    byLocation.set(place, group);
  }
}

export const districts = (() => {
  const set = new Set<string>();
  for (const site of allSites) {
    if (site.location.district) set.add(site.location.district);
    else if (site.location.state) set.add(site.location.state);
    else set.add(stateOf(site));
  }
  return [...set].sort((a, b) => a.localeCompare(b));
})();

/* ------------------------------------------------------------------ *
 * Queries
 * ------------------------------------------------------------------ */

const normalise = (value: string) => value.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");

export function searchSites(sites: HeritageSite[], query: string): HeritageSite[] {
  const q = normalise(query.trim());
  if (!q) return sites;
  const terms = q.split(/\s+/).filter(Boolean);
  return sites.filter((site) => {
    const haystack = normalise(
      [
        site.name,
        site.summary,
        site.subtype,
        site.location.country,
        site.location.state,
        site.location.district ?? "",
        site.dynasty ?? "",
        site.period ?? "",
        site.tags.join(" "),
      ].join(" "),
    );
    return terms.every((term) => haystack.includes(term));
  });
}

export function sitesInClass(target: HeritageClass): HeritageSite[] {
  return allSites.filter((site) => matchesClass(site, target));
}

/** Tamil Nadu records: curated entries plus TN World Heritage properties. */
export const tamilNaduSites: HeritageSite[] = allSites.filter(
  (site) => site.location.state === "Tamil Nadu" || site.id.startsWith("tn-"),
);

export const mappableSites: HeritageSite[] = allSites.filter((site) => site.location.point !== null);

export const featuredSites: HeritageSite[] = [
  "tn-brihadisvara-thanjavur",
  "tn-meenakshi-madurai",
  "tn-shore-temple",
  "tn-gingee-fort",
  "tn-kanchipuram-silk",
  "tn-point-calimere",
]
  .map((id) => getSite(id))
  .filter((site): site is HeritageSite => Boolean(site));

export function nearbySites(
  origin: GeoPoint,
  options: { radiusKm?: number; limit?: number; excludeId?: string } = {},
): (HeritageSite & { distanceKm: number })[] {
  const { radiusKm = 80, limit = 12, excludeId } = options;
  return allSites
    .filter((site) => site.location.point && site.id !== excludeId)
    .map((site) => ({
      ...site,
      distanceKm: haversineKm(origin, site.location.point as GeoPoint),
    }))
    .filter((site) => site.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, limit);
}

export function nearbyById(id: string, radiusKm = 90, limit = 6) {
  const site = getSite(id);
  if (!site?.location.point) return [];
  return nearbySites(site.location.point, { radiusKm, limit, excludeId: id });
}

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const catalogueStats = {
  total: allSites.length,
  tamilNadu: tamilNaduSites.length,
  verified: allSites.filter((s) => s.verification === "verified").length,
  curated: allSites.filter((s) => s.verification === "curated").length,
  mappable: mappableSites.length,
};

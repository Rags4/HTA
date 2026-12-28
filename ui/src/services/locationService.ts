import { backendFetch } from "./pilot";
/**
 * Global heritage-site catalogue (`GET /v1/locations/sites`).
 *
 * The backend serves all 1,273 UNESCO properties; this module maps them into
 * the `HeritageSite` shape the existing pages already understand, so the map,
 * search and filters keep working unchanged.
 *
 * Nothing is invented: a missing country, coordinate or description stays
 * empty, and a site without coordinates is returned with `point: null` so the
 * map can skip it.
 */

import { integrationConfig } from "@/services/apiClient";
import type { HeritageClass, HeritageSite } from "@/types/heritage";

const TIMEOUT_MS = 12_000;
const PAGE_LIMIT = 2000; // backend maximum: the whole catalogue in one call

export interface ApiSite {
  id: string;
  name: string;
  country: string | null;
  countries: string[];
  iso_codes?: string[];
  region: string | null;
  category: string;
  lat: number | null;
  lng: number | null;
  coordinate_quality: "ok" | "invalid" | "missing";
  year_inscribed: number | null;
  in_danger: boolean;
  components_count: number | null;
  description: string | null;
  image_url: string | null;
  source_record_id: string;
  unesco_url: string;
}

export interface SitesMeta {
  records: number;
  with_coordinates: number;
  without_coordinates: number;
  invalid_coordinates: number;
  source: string;
  licence: string;
  attribution: string;
}

export interface SitesPayload {
  total: number;
  count: number;
  offset: number;
  limit: number;
  sites: ApiSite[];
  meta: SitesMeta;
}

export interface GlobalSitesResult {
  sites: HeritageSite[];
  meta: SitesMeta;
  /** Records the backend holds but that cannot be plotted. */
  withoutCoordinates: number;
}

function classOf(category: string): HeritageClass {
  return category === "Natural" ? "natural" : "tangible";
}

function subtypeOf(category: string): string {
  if (category === "Natural") return "Natural landscape";
  if (category === "Mixed") return "Mixed heritage";
  return "Heritage property";
}

/** API record → the shape the existing pages already render. */
export function toHeritageSite(site: ApiSite): HeritageSite {
  const countries = site.countries?.length ? site.countries : site.country ? [site.country] : [];
  return {
    id: site.id,
    name: site.name,
    category: classOf(site.category),
    subtype: subtypeOf(site.category),
    location: {
      state: "",
      country: countries.join(", "),
      point:
        site.coordinate_quality === "ok" && site.lat !== null && site.lng !== null
          ? { lat: site.lat, lng: site.lng }
          : null,
    },
    summary: site.description ?? "",
    visitorInfo: {
      note: "Visitor facilities, timings and tickets are not part of the UNESCO record.",
    },
    unesco: {
      inscriptionYear: site.year_inscribed ? String(site.year_inscribed) : undefined,
      listType: site.category,
      reference: site.name,
    },
    image: site.image_url ? { url: site.image_url } : undefined,
    tags: [site.category, site.region, site.in_danger ? "In danger" : ""].filter(
      (tag): tag is string => Boolean(tag),
    ),
    verification: "verified",
    sources: [{ label: "UNESCO World Heritage — WHC001 record", url: site.unesco_url }],
    datasetId: site.source_record_id,
  };
}

export function locationsConfigured(): boolean {
  return Boolean(integrationConfig.apiBaseUrl);
}

/** Fetch the whole catalogue once. Throws on transport or HTTP failure. */
export async function fetchGlobalSites(signal?: AbortSignal): Promise<GlobalSitesResult> {
  if (!integrationConfig.apiBaseUrl) {
    throw new Error("No backend configured (VITE_HTA_API_URL).");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  if (signal) {
    signal.addEventListener("abort", () => controller.abort(), { once: true });
  }

  try {
    const url = `${integrationConfig.apiBaseUrl}/v1/locations/sites?limit=${PAGE_LIMIT}`;
    const response = await backendFetch(url, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`locations API returned HTTP ${response.status}`);
    }
    const payload = (await response.json()) as SitesPayload;
    const sites = payload.sites.map(toHeritageSite);
    return {
      sites,
      meta: payload.meta,
      withoutCoordinates: payload.meta.without_coordinates,
    };
  } finally {
    clearTimeout(timer);
  }
}

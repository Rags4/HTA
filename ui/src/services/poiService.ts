import { backendFetch } from "./pilot";
/**
 * Nearby POI client (`GET /v1/locations/nearby`).
 *
 * Returns real OpenStreetMap nodes from the backend's DuckDB store. The payload
 * carries its own coverage metadata (rectangle, node-only) and the ODbL
 * attribution, both of which the UI must display rather than paraphrase.
 */

import { integrationConfig } from "@/services/apiClient";

export interface Poi {
  osm_type: string;
  osm_id: number;
  name: string | null;
  category: string;
  lat: number;
  lng: number;
  distance_m: number;
  attributes: Record<string, string>;
  source: string;
  licence: string;
  attribution: string;
}

export interface PoiCoverage {
  scope: string;
  bbox: number[];
  bbox_order?: string[];
  administrative_clip: boolean;
  osm_types: string[];
  excluded_osm_types: string[];
  source: string;
  source_file?: string | null;
  built_at?: string | null;
  note: string;
}

export interface NearbyResult {
  center: { lat: number; lng: number };
  radius_m: number;
  count: number;
  pois: Poi[];
  source: string;
  licence: string;
  attribution: string;
  coverage: PoiCoverage;
}

export type SearchCoverage = "inside" | "partial" | "outside" | "unknown";

/** Compare the requested circle with the API's non-wrapping extract rectangle.
 * This describes geography only. Even an inside search can lack mapped nodes.
 */
export function searchCoverage(result: NearbyResult): SearchCoverage {
  const box = result.coverage?.bbox;
  if (result.coverage?.scope !== "rectangular_extract" || box?.length !== 4 ||
      !box.every(Number.isFinite)) return "unknown";
  const [west, south, east, north] = box;
  if (west >= east || south >= north) return "unknown";
  const { lat, lng } = result.center;
  const rad = Math.PI / 180;
  const phi = lat * rad;
  const radius = result.radius_m / 6371000;
  const longitudeSpan = Math.asin(Math.min(1, Math.sin(radius) / Math.cos(phi))) / rad;
  if (lat - radius / rad >= south && lat + radius / rad <= north &&
      lng - longitudeSpan >= west && lng + longitudeSpan <= east) return "inside";

  // The closest latitude on a meridian can differ from the search latitude.
  // Clamping both axes also handles a circle that narrowly misses a corner.
  const delta = (lng - Math.max(west, Math.min(east, lng))) * rad;
  const nearest = Math.atan2(Math.sin(phi), Math.cos(phi) * Math.cos(delta));
  const edge = Math.max(south * rad, Math.min(north * rad, nearest));
  const hav = Math.sin((phi - edge) / 2) ** 2 +
    Math.cos(phi) * Math.cos(edge) * Math.sin(delta / 2) ** 2;
  return hav <= Math.sin(radius / 2) ** 2 ? "partial" : "outside";
}

export function coverageNotice(status: SearchCoverage): string {
  switch (status) {
    case "outside":
      return "Outside POI coverage. The regional extract covers Tamil Nadu, Puducherry and parts of neighbouring states.";
    case "partial":
      return "Partial POI coverage. Only the part of this search inside the regional extract is shown.";
    case "unknown":
      return "POI coverage could not be verified.";
    case "inside":
      return "Search area inside the regional extract. Some places may be unmapped.";
  }
}

export const POI_CATEGORY_LABELS: Record<string, string> = {
  food: "Food & drink",
  lodging: "Where to stay",
  "transport.rail": "Railway station",
  "transport.bus": "Bus stop",
  "transport.station": "Transit station",
  "transport.taxi": "Taxi stand",
  toilets: "Toilets",
  parking: "Parking",
  information: "Information",
  finance: "Bank / ATM",
  health: "Health care",
  attraction: "Attraction",
  museum: "Museum",
  historic: "Historic site",
  heritage: "Heritage",
  worship: "Place of worship",
};

/** The groups the nearby panel renders, in display order. */
export const POI_GROUPS: { id: string; title: string; categories: string[] }[] = [
  { id: "food", title: "Food & drink", categories: ["food"] },
  { id: "stay", title: "Where to stay", categories: ["lodging"] },
  {
    id: "transport",
    title: "Getting there",
    categories: ["transport.rail", "transport.bus", "transport.station", "transport.taxi"],
  },
  {
    id: "facilities",
    title: "Visitor facilities",
    categories: ["toilets", "parking", "information", "finance", "health"],
  },
];

export function poiConfigured(): boolean {
  return Boolean(integrationConfig.apiBaseUrl);
}

export function formatDistance(metres: number): string {
  if (metres < 1000) return `${Math.round(metres)} m`;
  return `${(metres / 1000).toFixed(metres < 10_000 ? 1 : 0)} km`;
}

export async function fetchNearbyPois(
  lat: number,
  lng: number,
  radiusM = 10_000,
  categories?: string[],
  limit = 100,
): Promise<NearbyResult> {
  if (!integrationConfig.apiBaseUrl) {
    throw new Error("No backend configured (VITE_HTA_API_URL).");
  }

  const params = new URLSearchParams({
    lat: lat.toFixed(5),
    lng: lng.toFixed(5),
    radius_m: String(radiusM),
    limit: String(limit),
  });
  if (categories && categories.length > 0) {
    params.set("categories", categories.join(","));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await backendFetch(`${integrationConfig.apiBaseUrl}/v1/locations/nearby?${params}`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`nearby API returned HTTP ${response.status}`);
    }
    return (await response.json()) as NearbyResult;
  } finally {
    clearTimeout(timer);
  }
}

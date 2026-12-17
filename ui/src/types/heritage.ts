/**
 * HTA domain types.
 *
 * `verification` is deliberately explicit and surfaced in the UI:
 *  - "verified": value came from the project's UNESCO datasets (WHC001 / ICH001)
 *    via tools/extract_unesco.py. No editorial rewriting of facts.
 *  - "curated": hand-authored from public reference material, not yet part of
 *    the project RAG corpus. Must be reviewed before being presented as fact.
 *  - "demo": placeholder content for UI demonstration only.
 */
export type Verification = "verified" | "curated" | "demo";

/** The three heritage classes requested for the explorer. */
export type HeritageClass = "tangible" | "intangible" | "natural";

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface HeritageSource {
  label: string;
  url: string;
}

export interface HeritageImage {
  url: string;
  author?: string;
  copyright?: string;
  caption?: string;
}

export interface HeritageLocation {
  state: string;
  district?: string;
  country: string;
  point: GeoPoint | null;
}

export interface HeritageSite {
  id: string;
  name: string;
  category: HeritageClass;
  /** Human-readable sub-type: Temple, Fort, Monuments, Craft, Dance, Landscape... */
  subtype: string;
  location: HeritageLocation;
  /** One or two sentence hook shown on cards. */
  summary: string;
  /** Longer narrative for the detail page. */
  history?: string;
  /** Only populated where the era is documented. */
  dynasty?: string;
  period?: string;
  architecture?: string;
  culturalSignificance?: string;
  /** Visitor logistics. Never invented — omitted when unverified. */
  visitorInfo?: {
    note?: string;
    bestTime?: string;
    accessibility?: string;
  };
  unesco?: {
    inscriptionYear?: string;
    criteria?: string;
    listType?: string;
    reference?: string;
  };
  image?: HeritageImage;
  /** Second-choice photograph, tried if the primary URL is refused. */
  imageFallback?: HeritageImage;
  tags: string[];
  verification: Verification;
  sources: HeritageSource[];
  /** Set when the record was generated from a project dataset row. */
  datasetId?: string;
}

export interface CulturalExperience {
  id: string;
  title: string;
  kind: "museum" | "festival" | "food" | "craft" | "performance" | "market";
  district: string;
  summary: string;
  /** Illustrative month/season — demo content, not a live event feed. */
  season?: string;
  verification: Verification;
}

export type SavedItinerary = {
  id: string;
  destination: string;
  startDate: string;
  days: number;
  preferences: string[];
  siteIds: string[];
  createdAt: string;
  travelParty: string;
};

export interface LanguageOption {
  code: string;
  label: string;
  englishLabel: string;
  /** true when HTA ships hand-written UI strings for this locale. */
  translated: boolean;
  dir?: "ltr" | "rtl";
}

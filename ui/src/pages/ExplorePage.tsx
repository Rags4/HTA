import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { CardSkeleton, EmptyState, Notice, SectionHeading } from "@/components/ui/States";
import { HeritageGrid } from "@/components/heritage/HeritageCard";
import { MobileHeritageList } from "@/components/heritage/MobileHeritageCard";
import { useCompactViewport } from "@/hooks/useMediaQuery";
import { CategoryTabs, type CategoryFilter } from "@/components/heritage/CategoryTabs";
import { SearchField } from "@/components/heritage/SearchField";
import { useAppState } from "@/context/AppStateContext";
import {
  allSites,
  matchesClass,
  searchSites,
  byLocation,
  sitesInClass,
  tamilNaduSites,
} from "@/services/heritageService";
import type { HeritageSite } from "@/types/heritage";

type SortKey = "recommended" | "name" | "inscription" | "verification";

const sortLabels: Record<SortKey, string> = {
  recommended: "Recommended",
  name: "Name (A–Z)",
  inscription: "Earliest inscription",
  verification: "Verified data first",
};

function isCategory(value: string | null): value is CategoryFilter {
  return value === "all" || value === "tangible" || value === "intangible" || value === "natural";
}

const verificationRank = { verified: 0, curated: 1, demo: 2 } as const;

export default function ExplorePage() {
  const { t } = useAppState();
  const compact = useCompactViewport();
  const [params, setParams] = useSearchParams();

  const initialCategory = params.get("category");
  const [category, setCategory] = useState<CategoryFilter>(isCategory(initialCategory) ? initialCategory : "all");
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [location, setLocation] = useState(params.get("place") ?? "all");
  const [sort, setSort] = useState<SortKey>("recommended");
  const [verifiedOnly, setVerifiedOnly] = useState(params.get("verified") === "1");
  const [page, setPage] = useState(1);
  const pageSize = 24;
  const [busy, setBusy] = useState(true);

  // Keep the URL shareable without turning typing into history spam.
  useEffect(() => {
    const next = new URLSearchParams();
    if (query) next.set("q", query);
    if (category !== "all") next.set("category", category);
    if (location !== "all") next.set("place", location);
    if (verifiedOnly) next.set("verified", "1");
    setParams(next, { replace: true });
  }, [query, category, location, verifiedOnly, setParams]);

  // Brief, honest loading state — the catalogue is local, so this is a paint
  // settle rather than a network wait.
  useEffect(() => {
    setPage(1);
    setBusy(true);
    const timer = window.setTimeout(() => setBusy(false), 180);
    return () => window.clearTimeout(timer);
  }, [category, query, location, sort, verifiedOnly]);

  const locations = useMemo(() => [...byLocation.keys()].sort((a, b) => a.localeCompare(b)), []);

  const counts = useMemo(
    () => ({
      all: allSites.length,
      tangible: sitesInClass("tangible").length,
      intangible: sitesInClass("intangible").length,
      natural: sitesInClass("natural").length,
    }),
    [],
  );

  const results = useMemo<HeritageSite[]>(() => {
    let list = location === "all" ? allSites : byLocation.get(location) ?? [];
    if (category !== "all") list = list.filter((site) => matchesClass(site, category));
    if (verifiedOnly) list = list.filter((site) => site.verification === "verified");
    if (query.trim()) list = searchSites(list, query);

    const sorted = [...list];
    switch (sort) {
      case "name":
        sorted.sort((a, b) => a.name.localeCompare(b.name));
        break;
      case "inscription":
        sorted.sort((a, b) => {
          const ay = Number(a.unesco?.inscriptionYear ?? 9999);
          const by = Number(b.unesco?.inscriptionYear ?? 9999);
          return ay - by;
        });
        break;
      case "verification":
        sorted.sort((a, b) => verificationRank[a.verification] - verificationRank[b.verification]);
        break;
      default:
        // Curated Tamil Nadu entries first, then dataset records.
        sorted.sort((a, b) => verificationRank[a.verification] - verificationRank[b.verification]);
    }
    return sorted;
  }, [category, location, verifiedOnly, query, sort]);

  const visible = results.slice((page - 1) * pageSize, page * pageSize);
  const pages = Math.ceil(results.length / pageSize);
  const changePage = (next: number) => {
    setPage(next);
    document.getElementById("catalogue-results")?.scrollIntoView({ block: "start" });
  };

  const activeFilters = [
    category !== "all" ? { key: "category", label: category } : null,
    location !== "all" ? { key: "place", label: location } : null,
    verifiedOnly ? { key: "verified", label: "Verified data only" } : null,
    query ? { key: "query", label: `“${query}”` } : null,
  ].filter(Boolean) as { key: string; label: string }[];

  const resetAll = () => {
    setCategory("all");
    setQuery("");
    setLocation("all");
    setVerifiedOnly(false);
    setSort("recommended");
  };

  return (
    <div className="container-h py-12 sm:py-16">
      <SectionHeading
        eyebrow="Heritage explorer"
        title="Browse the heritage catalogue"
        description="Search across dataset-verified UNESCO records and curated Tamil Nadu entries. Filter by heritage class, place and data provenance."
      />

      <div className="mt-8 grid grid-cols-1 gap-4 lg:grid-cols-[1fr_auto] lg:items-center">
        <SearchField value={query} onChange={setQuery} placeholder={t("common.searchPlaceholder")} />
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="forest" icon="check">
            {counts.all} records
          </Badge>
          <Badge tone="gold" icon="pin">
            {tamilNaduSites.length} in Tamil Nadu
          </Badge>
        </div>
      </div>

      <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-line/80 bg-ivory/60 p-3 sm:flex-row sm:items-center sm:justify-between">
        <CategoryTabs value={category} onChange={setCategory} counts={counts} />

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="filter-location" className="sr-only">
            Filter by place
          </label>
          <div className="relative">
            <select
              id="filter-location"
              value={location}
              onChange={(event) => setLocation(event.target.value)}
              className="h-10 appearance-none rounded-full border border-line bg-ivory pl-4 pr-9 text-[0.8125rem] font-medium text-ink focus:border-bronze/70 focus:outline-none"
            >
              <option value="all">All locations</option>
              {locations.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-soft">
              <Icon name="chevronDown" size={14} />
            </span>
          </div>

          <label htmlFor="filter-sort" className="sr-only">
            Sort results
          </label>
          <div className="relative">
            <select
              id="filter-sort"
              value={sort}
              onChange={(event) => setSort(event.target.value as SortKey)}
              className="h-10 appearance-none rounded-full border border-line bg-ivory pl-4 pr-9 text-[0.8125rem] font-medium text-ink focus:border-bronze/70 focus:outline-none"
            >
              {Object.entries(sortLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-soft">
              <Icon name="chevronDown" size={14} />
            </span>
          </div>

          <label className="flex h-10 cursor-pointer items-center gap-2 rounded-full border border-line bg-ivory px-3.5 text-[0.8125rem] font-medium text-ink">
            <input
              type="checkbox"
              checked={verifiedOnly}
              onChange={(event) => setVerifiedOnly(event.target.checked)}
              className="h-4 w-4 rounded border-line text-maroon focus:ring-maroon/40"
            />
            Verified only
          </label>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[0.8125rem] text-ink-soft" aria-live="polite">
          <strong id="catalogue-results" className="scroll-mt-28 font-semibold text-ink">{results.length}</strong> {t("common.results")}
          {query && <span> for “{query}”</span>}
        </p>
        {activeFilters.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {activeFilters.map((filter) => (
              <span
                key={filter.key}
                className="inline-flex items-center gap-1.5 rounded-full bg-sandstone/80 px-2.5 py-1 text-[0.75rem] font-medium capitalize text-ink-soft"
              >
                {filter.label}
              </span>
            ))}
            <Button variant="ghost" size="sm" onClick={resetAll} iconLeft="close">
              {t("common.clear")}
            </Button>
          </div>
        )}
      </div>

      <div className="mt-6">
        {busy ? (
          <CardSkeleton count={6} />
        ) : results.length === 0 ? (
          <EmptyState
            icon="search"
            title="No heritage sites match those filters"
            description="Try widening the category, clearing the place filter, or searching for a dynasty, district or tradition instead."
            action={
              <Button variant="secondary" size="sm" onClick={resetAll} iconLeft="arrowRight">
                Reset filters
              </Button>
            }
          />
        ) : compact ? (
          <MobileHeritageList sites={visible} />
        ) : (
          <HeritageGrid sites={visible} />
        )}
        {!busy && pages > 1 && (
          <nav aria-label="Catalogue pages" className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button variant="secondary" disabled={page === 1} onClick={() => changePage(page - 1)}>Previous</Button>
            <select aria-label="Catalogue page" className="rounded-xl border border-line bg-ivory p-2"
              value={page} onChange={(event) => changePage(Number(event.target.value))}>
              {Array.from({ length: pages }, (_, index) => (
                <option key={index} value={index + 1}>Page {index + 1} of {pages}</option>
              ))}
            </select>
            <Button variant="secondary" disabled={page === pages} onClick={() => changePage(page + 1)}>Next</Button>
          </nav>
        )}
      </div>

      <div className="mt-12">
        <Notice tone="info" icon="info" title="How these results are labelled">
          Records marked <strong>Verified data</strong> come from the project's UNESCO WHC001 and ICH001 datasets.
          Records marked <strong>Curated</strong> are hand-authored Tamil Nadu entries awaiting review against the HTA
          RAG corpus. Mixed properties appear in both Tangible and Natural filters and count once in the total.
        </Notice>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {(["tangible", "intangible", "natural"] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setCategory(key);
              setSort("verification");
            }}
            className="surface flex items-center justify-between gap-3 p-4 text-left transition-colors hover:border-bronze/45"
          >
            <span>
              <span className="block text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-bronze">
                Quick view
              </span>
              <span className="mt-1 block text-sm font-semibold capitalize text-ink">{key} heritage</span>
            </span>
            <span className="grid h-9 w-9 place-items-center rounded-full bg-sandstone/70 text-maroon">
              <Icon name="chevronRight" size={16} />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

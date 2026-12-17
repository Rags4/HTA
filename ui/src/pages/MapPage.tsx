import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

import { Badge, VerificationBadge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { SmartImage } from "@/components/ui/SmartImage";
import { Notice, SectionHeading } from "@/components/ui/States";
import { SaveButton } from "@/components/heritage/SaveButton";
import { SearchField } from "@/components/heritage/SearchField";
import { useAppState } from "@/context/AppStateContext";
import { integrationConfig } from "@/services/apiClient";
import { fetchGlobalSites, locationsConfigured } from "@/services/locationService";
import { coverageNotice, fetchNearbyPois, formatDistance, POI_CATEGORY_LABELS, searchCoverage, type SearchCoverage } from "@/services/poiService";
import {
  CATEGORY_LABELS,
  getSite,
  haversineKm,
  mappableSites,
  searchSites,
} from "@/services/heritageService";
import type { GeoPoint, HeritageClass, HeritageSite } from "@/types/heritage";

/* ------------------------------------------------------------------ *
 * Map presentation constants
 * ------------------------------------------------------------------ */

const CATEGORY_ORDER: HeritageClass[] = ["tangible", "intangible", "natural"];

const CATEGORY_COLOR: Record<HeritageClass, string> = {
  tangible: "#B4472A",
  intangible: "#9A6B3F",
  natural: "#1E4A3C",
};

const CATEGORY_GLYPH: Record<HeritageClass, string> = {
  tangible: "T",
  intangible: "I",
  natural: "N",
};

const CATEGORY_SHORT: Record<HeritageClass, string> = {
  tangible: "Tangible",
  intangible: "Intangible",
  natural: "Natural",
};

const CATEGORY_TONE: Record<HeritageClass, "terracotta" | "gold" | "forest"> = {
  tangible: "terracotta",
  intangible: "gold",
  natural: "forest",
};

const CATEGORY_ICON = {
  tangible: "landmark",
  intangible: "spark",
  natural: "leaf",
} as const;

const INITIAL_CENTER: [number, number] = [11.0, 78.5];
const INITIAL_ZOOM = 7;
const MAX_ROUTE_STOPS = 5;
const DEFAULT_CLASSES: HeritageClass[] = ["tangible", "natural"];

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

function placeOf(site: HeritageSite): string {
  return site.location.district || site.location.state || site.location.country || "Location not recorded";
}

function formatKm(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km)} km`;
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

/** Sites served by the backend carry a `whc-` id and have no local detail page. */
function isGlobalSite(site: HeritageSite): boolean {
  return site.id.startsWith("whc-");
}

function siteHref(site: HeritageSite): string {
  if (!isGlobalSite(site)) return `/site/${encodeURIComponent(site.id)}`;
  const source = site.sources.find((entry) => Boolean(entry.url));
  return source?.url ?? "https://whc.unesco.org/en/list/";
}

/**
 * Leaflet popups are plain HTML, so this string is rendered outside React.
 * Only catalogue fields are interpolated (escaped), and the link is a plain
 * anchor because a React <Link> cannot live inside a Leaflet popup.
 */
function buildPopupHtml(site: HeritageSite, detailsLabel: string): string {
  const category = CATEGORY_LABELS[site.category].title;
  const external = isGlobalSite(site) ? ' target="_blank" rel="noreferrer noopener"' : "";
  return `
    <div style="padding:0.85rem 0.95rem 0.95rem">
      <p style="margin:0;font-size:0.625rem;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#8C6A43">
        ${escapeHtml(category)}
      </p>
      <p style="margin:0.3rem 0 0;font-family:Fraunces,Georgia,serif;font-size:1rem;font-weight:600;line-height:1.25;color:#241C17">
        ${escapeHtml(site.name)}
      </p>
      <p style="margin:0.25rem 0 0;font-size:0.72rem;color:#5A4C42">
        ${escapeHtml(site.subtype)} &middot; ${escapeHtml(placeOf(site))}
      </p>
      <a href="${escapeHtml(siteHref(site))}"${external}
         style="display:inline-block;margin-top:0.65rem;border-radius:999px;background:#5E1F27;color:#FBF7F0;padding:0.4rem 0.8rem;font-size:0.72rem;font-weight:600;text-decoration:none">
        ${escapeHtml(isGlobalSite(site) ? "UNESCO record" : detailsLabel)} &rarr;
      </a>
    </div>`;
}

/* ------------------------------------------------------------------ *
 * Page
 * ------------------------------------------------------------------ */

export default function MapPage() {
  const { t } = useAppState();

  const [query, setQuery] = useState("");
  const [classes, setClasses] = useState<HeritageClass[]>(DEFAULT_CLASSES);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [routeIds, setRouteIds] = useState<string[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const [tilesFailed, setTilesFailed] = useState(false);

  const [globalSites, setGlobalSites] = useState<HeritageSite[] | null>(null);
  const [sitesState, setSitesState] = useState<"off" | "loading" | "ready" | "error">(
    locationsConfigured() ? "loading" : "off",
  );
  const [globalCounts, setGlobalCounts] = useState<{ total: number; unmapped: number } | null>(
    null,
  );

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<ReturnType<typeof L.map> | null>(null);
  const tileLayerRef = useRef<ReturnType<typeof L.tileLayer> | null>(null);
  const markersLayerRef = useRef<ReturnType<typeof L.layerGroup> | null>(null);
  const routeLayerRef = useRef<ReturnType<typeof L.layerGroup> | null>(null);
  const markerRefs = useRef<Map<string, ReturnType<typeof L.marker>>>(new Map());
  const poiLayerRef = useRef<ReturnType<typeof L.layerGroup> | null>(null);

  const [poiOn, setPoiOn] = useState(false);
  const [poiStatus, setPoiStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [poiCount, setPoiCount] = useState(0);
  const [poiCoverage, setPoiCoverage] = useState<SearchCoverage>("unknown");
  const [poiRadius, setPoiRadius] = useState(0);

  /* ---------------- Global catalogue ---------------- */

  useEffect(() => {
    if (!locationsConfigured()) return;
    let cancelled = false;
    void fetchGlobalSites()
      .then((result) => {
        if (cancelled) return;
        setGlobalSites(result.sites);
        setGlobalCounts({ total: result.meta.records, unmapped: result.withoutCoordinates });
        setSitesState("ready");
      })
      .catch(() => {
        if (!cancelled) setSitesState("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /* ---------------- Filtering ---------------- */

  const sitePool = globalSites ?? mappableSites;

  /** Sites that actually carry a coordinate (the 2 without one are listed, not plotted). */
  const plottableCount = useMemo(
    () => sitePool.filter((site) => site.location.point !== null).length,
    [sitePool],
  );

  const searched = useMemo(() => searchSites(sitePool, query), [sitePool, query]);

  const counts = useMemo<Record<HeritageClass, number>>(
    () => ({
      tangible: searched.filter((site) => site.category === "tangible").length,
      intangible: searched.filter((site) => site.category === "intangible").length,
      natural: searched.filter((site) => site.category === "natural").length,
    }),
    [searched],
  );

  const filtered = useMemo(
    () => searched.filter((site) => classes.includes(site.category)),
    [searched, classes],
  );

  /** Only records with a coordinate can actually be plotted. */
  const plottedNow = useMemo(
    () => filtered.filter((site) => site.location.point !== null).length,
    [filtered],
  );

  const resolveSite = useCallback(
    (id?: string | null) =>
      id ? sitePool.find((site) => site.id === id) ?? getSite(id) : undefined,
    [sitePool],
  );

  const selectedSite = resolveSite(selectedId);

  /* ---------------- Route calculations ---------------- */

  const routeSites = useMemo(
    () =>
      routeIds
        .map((id) => resolveSite(id))
        .filter((site): site is HeritageSite => Boolean(site)),
    [routeIds, resolveSite],
  );

  const routeLegs = useMemo(() => {
    const legs: { from: HeritageSite; to: HeritageSite; km: number }[] = [];
    for (let index = 1; index < routeSites.length; index += 1) {
      const from = routeSites[index - 1].location.point;
      const to = routeSites[index].location.point;
      if (from && to) {
        legs.push({ from: routeSites[index - 1], to: routeSites[index], km: haversineKm(from, to) });
      }
    }
    return legs;
  }, [routeSites]);

  const totalKm = routeLegs.reduce((sum, leg) => sum + leg.km, 0);

  const inRoute = selectedSite ? routeIds.includes(selectedSite.id) : false;
  const routeFull = routeIds.length >= MAX_ROUTE_STOPS;

  /* ---------------- Map lifecycle ---------------- */

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: INITIAL_CENTER,
      zoom: INITIAL_ZOOM,
      zoomControl: true,
      scrollWheelZoom: true,
    });

    const tiles = L.tileLayer(integrationConfig.cartoUrlTemplate, {
      attribution: integrationConfig.cartoAttribution,
      maxZoom: 19,
    }).addTo(map);

    let disposed = false;
    tiles.on("tileerror", () => {
      if (!disposed) setTilesFailed(true);
    });

    const markersLayer = L.layerGroup().addTo(map);
    const routeLayer = L.layerGroup().addTo(map);
    const poiLayer = L.layerGroup();

    mapRef.current = map;
    tileLayerRef.current = tiles;
    markersLayerRef.current = markersLayer;
    routeLayerRef.current = routeLayer;
    poiLayerRef.current = poiLayer;
    setMapReady(true);

    // The map sits in a responsive column, so Leaflet must recalculate its size.
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => map.invalidateSize());
    observer?.observe(container);

    return () => {
      disposed = true;
      observer?.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
      routeLayerRef.current = null;
      poiLayerRef.current = null;
      markerRefs.current.clear();
    };
  }, []);

  /* ---------------- Markers ---------------- */

  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;

    layer.clearLayers();
    markerRefs.current.clear();

    for (const site of filtered) {
      const point = site.location.point;
      if (!point) continue;

      const icon = L.divIcon({
        className: "hta-marker",
        html: `<div class="hta-marker__pin" style="background:${CATEGORY_COLOR[site.category]}"><span class="hta-marker__glyph">${CATEGORY_GLYPH[site.category]}</span></div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 30],
        popupAnchor: [0, -32],
      });

      const latlng: [number, number] = [point.lat, point.lng];
      const marker = L.marker(latlng, {
        icon,
        title: site.name,
        alt: site.name,
        keyboard: true,
        riseOnHover: true,
      }).addTo(layer);

      marker.bindPopup(buildPopupHtml(site, t("common.viewDetails")), { maxWidth: 280, minWidth: 220 });
      marker.on("click", () => setSelectedId(site.id));
      markerRefs.current.set(site.id, marker);
    }
  }, [filtered, mapReady, t]);

  /* ---------------- Selection highlight ---------------- */

  useEffect(() => {
    markerRefs.current.forEach((marker, id) => {
      const element = marker.getElement();
      if (!element) return;
      element.classList.toggle("hta-marker--active", id === selectedId);
      marker.setZIndexOffset(id === selectedId ? 1000 : 0);
    });
  }, [selectedId, filtered, mapReady]);

  // A filter may remove the currently selected site; keep the detail card honest.
  useEffect(() => {
    if (selectedId && !filtered.some((site) => site.id === selectedId)) {
      setSelectedId(null);
    }
  }, [filtered, selectedId]);

  /* ---------------- Route line (straight-line preview) ---------------- */

  useEffect(() => {
    const layer = routeLayerRef.current;
    if (!layer) return;

    layer.clearLayers();
    if (routeSites.length < 2) return;

    const points = routeSites
      .map((site) => site.location.point)
      .filter((point): point is GeoPoint => point !== null)
      .map((point): [number, number] => [point.lat, point.lng]);

    if (points.length < 2) return;

    L.polyline(points, {
      color: "#8C6A43",
      weight: 2.5,
      opacity: 0.9,
      dashArray: "7 8",
      lineCap: "round",
    }).addTo(layer);
  }, [routeSites, mapReady]);

  /* ---------------- OSM POI layer ---------------- */

  useEffect(() => {
    const map = mapRef.current;
    const layer = poiLayerRef.current;
    if (!map || !layer || !mapReady) return;

    if (!poiOn) {
      layer.clearLayers();
      map.removeLayer(layer);
      setPoiStatus("idle");
      setPoiCount(0);
      return;
    }

    layer.addTo(map);
    let cancelled = false;
    let revision = 0;
    let timer: number | undefined;

    const load = () => {
      const request = ++revision;
      const centre = map.getCenter().wrap();
      const worldOffset = map.getCenter().lng - centre.lng;
      const zoom = map.getZoom();
      // Wider radius when zoomed out; the API caps the result at 100 anyway.
      const radius = zoom >= 14 ? 2_000 : zoom >= 12 ? 5_000 : zoom >= 10 ? 15_000 : 40_000;
      setPoiStatus("loading");
      void fetchNearbyPois(centre.lat, centre.lng, radius, undefined, 100)
        .then((result) => {
          if (cancelled || request !== revision) return;
          layer.clearLayers();
          const bounds = map.getBounds();
          const visible = result.pois.filter((poi) => bounds.contains([poi.lat, poi.lng + worldOffset]));
          for (const poi of visible) {
            L.circleMarker([poi.lat, poi.lng + worldOffset], {
              className: "hta-poi",
              radius: 4,
              color: "#1E4A3C",
              weight: 1,
              fillColor: "#1E4A3C",
              fillOpacity: 0.65,
            })
              .bindPopup(
                `<div style="padding:0.5rem 0.6rem;font-size:0.75rem;line-height:1.35">
                   <strong>${escapeHtml(poi.name?.trim() || "Unnamed place")}</strong><br/>
                   ${escapeHtml(POI_CATEGORY_LABELS[poi.category] ?? poi.category)} ·
                   ${escapeHtml(formatDistance(poi.distance_m))} from map centre<br/>
                   <span style="color:#5A4C42">© OpenStreetMap contributors</span>
                 </div>`,
              )
              .addTo(layer);
          }
          setPoiCount(visible.length);
          setPoiCoverage(searchCoverage(result));
          setPoiRadius(result.radius_m);
          setPoiStatus("ready");
        })
        .catch(() => {
          if (!cancelled && request === revision) {
            layer.clearLayers();
            setPoiStatus("error");
          }
        });
    };

    load();
    const onMove = () => {
      revision++;
      layer.clearLayers();
      setPoiStatus("loading");
      window.clearTimeout(timer);
      timer = window.setTimeout(load, 450);
    };
    map.on("moveend", onMove);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      map.off("moveend", onMove);
      layer.clearLayers();
    };
  }, [poiOn, mapReady]);

  /* ---------------- Actions ---------------- */

  const toggleClass = (target: HeritageClass) => {
    setClasses((prev) => {
      if (prev.includes(target)) {
        return prev.length === 1 ? prev : prev.filter((item) => item !== target);
      }
      return [...prev, target];
    });
  };

  const resetFilters = () => {
    setQuery("");
    setClasses(DEFAULT_CLASSES);
    setSelectedId(null);
  };

  const resetView = () => {
    mapRef.current?.flyTo(INITIAL_CENTER, INITIAL_ZOOM, { duration: 0.8 });
  };

  const retryTiles = () => {
    setTilesFailed(false);
    tileLayerRef.current?.redraw();
  };

  const pickSite = (site: HeritageSite) => {
    setSelectedId(site.id);
    const map = mapRef.current;
    const point = site.location.point;
    if (!map || !point) return;

    const target: [number, number] = [point.lat, point.lng];
    map.flyTo(target, Math.max(map.getZoom(), 9), { duration: 0.8 });
    markerRefs.current.get(site.id)?.openPopup();
  };

  const addToRoute = (siteId: string) => {
    setRouteIds((prev) =>
      prev.includes(siteId) || prev.length >= MAX_ROUTE_STOPS ? prev : [...prev, siteId],
    );
  };

  const removeFromRoute = (siteId: string) => {
    setRouteIds((prev) => prev.filter((id) => id !== siteId));
  };

  const clearRoute = () => setRouteIds([]);

  const routeButtonLabel = inRoute
    ? "Already in route"
    : routeFull
      ? `Route is full (${MAX_ROUTE_STOPS})`
      : `Add to route (${routeIds.length}/${MAX_ROUTE_STOPS})`;

  return (
    <>
      {/* ---------------- Page heading ---------------- */}
      <section className="border-b border-line/70 bg-parchment/40">
        <div className="container-h py-10 sm:py-12">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="gold" icon="map">
              Explore by place
            </Badge>
            <Badge tone="neutral">Prototype &middot; map preview</Badge>
          </div>
          <h1 className="mt-4 max-w-3xl text-balance font-display text-[2.1rem] font-semibold leading-[1.08] tracking-[-0.02em] text-ink sm:text-[2.6rem]">
            Heritage map
          </h1>
          <p className="lede mt-3 max-w-3xl">
            Plot UNESCO World Heritage properties on an OpenStreetMap basemap, filter by heritage class, and
            preview straight-line distances between stops. The map opens centred on Tamil Nadu and covers the
            global catalogue.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-[0.75rem] text-ink-soft">
            <span>
              <strong className="font-semibold text-ink">{plottableCount}</strong> mapped records
            </span>
            <span>
              <strong className="font-semibold text-ink">{plottedNow}</strong> plotted now
            </span>
            <span>
              <strong className="font-semibold text-ink">{routeIds.length}</strong> / {MAX_ROUTE_STOPS} route stops
            </span>
          </div>

          {sitesState === "loading" && (
            <div className="mt-4 max-w-3xl">
              <Notice tone="info" icon="info" title="Loading the global catalogue">
                Fetching every World Heritage property from the backend. Markers appear when the request
                completes.
              </Notice>
            </div>
          )}
          {sitesState === "error" && (
            <div className="mt-4 max-w-3xl">
              <Notice tone="warn" icon="alert" title="Global catalogue unavailable">
                The backend did not return the site catalogue, so the map is showing the bundled subset only.
                Start the API and reload to plot all World Heritage properties.
              </Notice>
            </div>
          )}
          {sitesState === "ready" && globalCounts && (
            <p className="mt-3 max-w-3xl text-[0.75rem] text-ink-soft">
              {globalCounts.total} World Heritage properties in the catalogue
              {globalCounts.unmapped > 0
                ? ` · ${globalCounts.unmapped} have no published coordinate and are not plotted`
                : ""}
              .
            </p>
          )}
        </div>
      </section>

      <section className="container-h py-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[21rem_minmax(0,1fr)] lg:items-start">
          {/* ---------------- Filters and list ---------------- */}
          <aside className="surface p-4 sm:p-5 lg:sticky lg:top-24" aria-label="Map filters and mapped sites">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-ink">Find a site</h2>
              <span className="text-[0.6875rem] font-medium text-ink-soft">{filtered.length} shown</span>
            </div>

            <div className="mt-3">
              <SearchField
                value={query}
                onChange={setQuery}
                id="map-site-search"
                label="Search mapped heritage sites"
                placeholder="Search mapped sites…"
              />
            </div>

            <div className="mt-3" role="group" aria-label="Filter by heritage category">
              <div className="flex flex-wrap gap-1.5">
                {CATEGORY_ORDER.map((category) => {
                  const active = classes.includes(category);
                  const count = counts[category];
                  const unavailable = count === 0;
                  return (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={active}
                      disabled={unavailable}
                      title={
                        unavailable
                          ? "No mapped records in this class. Living traditions are not tied to a single coordinate."
                          : undefined
                      }
                      onClick={() => toggleClass(category)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.6875rem] font-semibold uppercase tracking-[0.08em] transition-colors ${
                        active
                          ? "border-bronze/55 bg-sandstone text-ink"
                          : "border-line bg-ivory/70 text-ink-soft hover:border-bronze/40"
                      } disabled:cursor-not-allowed disabled:opacity-45`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: CATEGORY_COLOR[category] }}
                        aria-hidden="true"
                      />
                      {CATEGORY_SHORT[category]}
                      <span className="font-medium text-ink-soft/80">{count}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[0.6875rem] leading-relaxed text-ink-soft">
                Living traditions (intangible) are not plotted — they are not tied to a single coordinate.
              </p>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 border-t border-line/70 pt-3">
              <h3 className="text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-bronze">
                Mapped sites
              </h3>
              <Button variant="ghost" size="sm" onClick={resetFilters} className="h-8 px-2.5">
                Clear filters
              </Button>
            </div>

            <div
              className="mt-2 max-h-[20rem] overflow-y-auto pr-1 xl:max-h-[24rem]"
              role="region"
              aria-label="Scrollable list of mapped sites"
              tabIndex={0}
            >
              {filtered.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line bg-parchment/50 px-4 py-8 text-center">
                  <span className="mx-auto grid h-10 w-10 place-items-center rounded-full border border-line bg-ivory text-bronze">
                    <Icon name="search" size={18} />
                  </span>
                  <p className="mt-2 text-sm font-medium text-ink">No mapped sites match</p>
                  <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-soft">
                    Try a broader search or switch a heritage class back on.
                  </p>
                  <Button variant="secondary" size="sm" className="mt-3" onClick={resetFilters}>
                    Clear filters
                  </Button>
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {filtered.map((site) => {
                    const active = selectedId === site.id;
                    return (
                      <li key={site.id}>
                        <button
                          type="button"
                          onClick={() => pickSite(site)}
                          aria-current={active ? "true" : undefined}
                          className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                            active
                              ? "border-terracotta/45 bg-terracotta/[0.07]"
                              : "border-line/70 bg-ivory/60 hover:border-bronze/40 hover:bg-sandstone/40"
                          }`}
                        >
                          <span
                            className="grid h-7 w-7 shrink-0 place-items-center rounded-full border"
                            style={{
                              borderColor: `${CATEGORY_COLOR[site.category]}55`,
                              color: CATEGORY_COLOR[site.category],
                            }}
                          >
                            <Icon name={CATEGORY_ICON[site.category]} size={13} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[0.8125rem] font-semibold text-ink">
                              {site.name}
                            </span>
                            <span className="mt-0.5 block truncate text-[0.71875rem] text-ink-soft">
                              {site.subtype} &middot; {placeOf(site)}
                            </span>
                          </span>
                          <Icon name="chevronRight" size={14} className="shrink-0 text-bronze" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>

          {/* ---------------- Map, detail and route ---------------- */}
          <div className="min-w-0 space-y-6">
            <div className="surface overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 px-4 py-3">
                <div>
                  <h2 className="font-display text-lg font-semibold text-ink">Heritage map</h2>
                  <p className="mt-0.5 text-[0.75rem] text-ink-soft">
                    <span className="font-semibold text-ink">{plottedNow}</span> of {plottableCount}{" "}
                    mapped sites plotted &middot; centred on Tamil Nadu
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant={poiOn ? "secondary" : "ghost"}
                    size="sm"
                    iconLeft="pin"
                    onClick={() => setPoiOn((value) => !value)}
                    aria-pressed={poiOn}
                  >
                    {poiOn ? "Hide places" : "Show places"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    iconLeft="compass"
                    onClick={resetView}
                    disabled={!mapReady}
                  >
                    Reset view
                  </Button>
                </div>
              </div>

              {tilesFailed && (
                <div className="px-4 pt-4">
                  <Notice tone="warn" icon="wifiOff" title="Some basemap tiles did not load">
                    <p>
                      Some OpenStreetMap basemap tiles could not be fetched. The map remains usable: markers, popups, the
                      site list and route distances do not depend on the basemap. Check your connection and retry.
                    </p>
                    <Button variant="secondary" size="sm" className="mt-2" onClick={retryTiles}>
                      Retry tiles
                    </Button>
                  </Notice>
                </div>
              )}

              <div className="relative h-[21rem] sm:h-[27rem] lg:h-[31rem]">
                <div
                  ref={mapContainerRef}
                  className="h-full w-full"
                  role="region"
                  aria-label="Interactive heritage map centred on Tamil Nadu. Use the site list for a keyboard-friendly alternative."
                />
                {!mapReady && (
                  <div
                    className="absolute inset-0 z-[600] grid place-items-center bg-sandstone/80 backdrop-blur-sm"
                    role="status"
                    aria-live="polite"
                  >
                    <div className="flex flex-col items-center gap-3 text-center">
                      <span
                        className="h-8 w-8 animate-spin rounded-full border-2 border-bronze/30 border-t-terracotta"
                        aria-hidden="true"
                      />
                      <p className="text-sm font-medium text-ink">Preparing the map…</p>
                      <p className="max-w-xs text-[0.75rem] text-ink-soft">
                        Loading site coordinates from the local catalogue.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {poiOn && (
                <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-xs text-ink-soft">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#1E4A3C]" aria-hidden="true" />
                    {poiStatus === "loading"
                      ? "Loading mapped places…"
                      : poiStatus === "error"
                        ? "Mapped places are unavailable. Move the map or toggle places to retry."
                        : poiCoverage === "outside"
                          ? "Move the map to the supported region to see local places."
                          : poiCount === 0
                            ? `No mapped places in view within ${formatDistance(poiRadius)} of the centre.`
                            : `${poiCount} OpenStreetMap places in view · up to 100 within ${formatDistance(poiRadius)} of the centre`}
                  </span>
                  {poiStatus === "ready" && <strong>{coverageNotice(poiCoverage)}</strong>}
                  {poiStatus === "ready" && (
                    <span>
                      © OpenStreetMap contributors ·{" "}
                      <a
                        href="https://www.openstreetmap.org/copyright"
                        target="_blank"
                        rel="noreferrer noopener"
                        className="underline underline-offset-2 hover:text-ink"
                      >
                        ODbL
                      </a>{" "}
                      · rectangular extract, nodes only
                    </span>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line/70 px-4 py-2.5 text-[0.6875rem] text-ink-soft">
                <span className="font-semibold uppercase tracking-[0.12em] text-bronze">Marker key</span>
                {CATEGORY_ORDER.map((category) => (
                  <span key={category} className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: CATEGORY_COLOR[category] }}
                      aria-hidden="true"
                    />
                    {CATEGORY_GLYPH[category]} &middot; {CATEGORY_SHORT[category]}
                  </span>
                ))}
                <span className="w-full sm:ml-auto sm:w-auto">
                  Intangible records have no single coordinate, so they are not plotted.
                </span>
              </div>
            </div>

            <div className="grid gap-5 xl:grid-cols-2">
              {/* ---------------- Selected site ---------------- */}
              {selectedSite ? (
                <article className="surface overflow-hidden">
                  <div className="relative">
                    <SmartImage
                      src={selectedSite.image?.url}
                      alt={selectedSite.image?.caption || selectedSite.name}
                      category={selectedSite.category}
                      subtype={selectedSite.subtype}
                      seed={selectedSite.id}
                      className="aspect-[16/9] w-full"
                    />
                    <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
                      <Badge
                        tone={CATEGORY_TONE[selectedSite.category]}
                        icon={CATEGORY_ICON[selectedSite.category]}
                      >
                        {CATEGORY_LABELS[selectedSite.category].title}
                      </Badge>
                    </div>
                  </div>
                  <div className="p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <VerificationBadge verification={selectedSite.verification} />
                      <span className="text-[0.75rem] font-medium text-ink-soft">{selectedSite.subtype}</span>
                    </div>
                    <h2 className="mt-2 font-display text-xl font-semibold leading-snug text-ink">
                      {isGlobalSite(selectedSite) ? (
                        <a
                          href={siteHref(selectedSite)}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="hover:text-maroon"
                        >
                          {selectedSite.name}
                        </a>
                      ) : (
                        <Link to={siteHref(selectedSite)} className="hover:text-maroon">
                          {selectedSite.name}
                        </Link>
                      )}
                    </h2>
                    <p className="mt-1 flex items-center gap-1 text-[0.75rem] text-ink-soft">
                      <Icon name="pin" size={13} />
                      {placeOf(selectedSite)}
                      {selectedSite.location.state && selectedSite.location.state !== placeOf(selectedSite) ? (
                        <span className="text-ink-soft/70">&middot; {selectedSite.location.state}</span>
                      ) : null}
                    </p>
                    <p className="mt-3 text-[0.8125rem] leading-relaxed text-ink-soft">
                      {selectedSite.summary}
                    </p>
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <SaveButton
                        siteId={selectedSite.id}
                        siteName={selectedSite.name}
                        variant="full"
                      />
                      <Button
                        variant="secondary"
                        size="md"
                        iconLeft="route"
                        onClick={() => addToRoute(selectedSite.id)}
                        disabled={inRoute || routeFull}
                      >
                        {routeButtonLabel}
                      </Button>
                      {isGlobalSite(selectedSite) ? (
                        <Button
                          variant="ghost"
                          size="md"
                          iconRight="arrowRight"
                          onClick={() =>
                            window.open(siteHref(selectedSite), "_blank", "noopener,noreferrer")
                          }
                        >
                          UNESCO record
                        </Button>
                      ) : (
                        <ButtonLink
                          to={siteHref(selectedSite)}
                          variant="ghost"
                          size="md"
                          iconRight="arrowRight"
                        >
                          {t("common.viewDetails")}
                        </ButtonLink>
                      )}
                    </div>
                  </div>
                </article>
              ) : (
                <div className="surface flex min-h-[16rem] flex-col items-center justify-center gap-2 p-6 text-center">
                  <span className="grid h-12 w-12 place-items-center rounded-full border border-line bg-sandstone/60 text-bronze">
                    <Icon name="pin" size={22} />
                  </span>
                  <h2 className="mt-1 font-display text-lg font-semibold text-ink">Select a site</h2>
                  <p className="max-w-xs text-[0.8125rem] leading-relaxed text-ink-soft">
                    Choose a marker on the map or a site in the list to see its record, save it, or add it to a
                    route preview.
                  </p>
                </div>
              )}

              {/* ---------------- Route preview ---------------- */}
              <div className="surface p-5">
                <SectionHeading
                  eyebrow="UI preview"
                  title="Route exploration"
                  description="Build a short list of stops to compare how far apart they are."
                  action={<Badge tone="demo" icon="info">Routing not connected</Badge>}
                />

                <div className="mt-4">
                  <Notice tone="warn" icon="route" title="Straight-line preview only">
                    Real routing and directions are not connected in this prototype. Distances are straight-line
                    calculations between coordinates — not road distance, travel time or turn-by-turn navigation.
                    The dashed line on the map only joins your stops.
                  </Notice>
                </div>

                <div className="mt-4">
                  {routeSites.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-line bg-parchment/40 px-4 py-6 text-center text-[0.8125rem] leading-relaxed text-ink-soft">
                      Select a site, then choose <span className="font-semibold text-ink">Add to route</span>. Add
                      between two and five stops to see straight-line distances.
                    </p>
                  ) : (
                    <>
                      <ol className="space-y-1">
                        {routeSites.map((site, index) => {
                          const leg = routeLegs[index];
                          return (
                            <li key={site.id}>
                              <div className="flex items-center gap-2 rounded-xl border border-line/70 bg-parchment/40 px-2.5 py-2">
                                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-maroon text-[0.6875rem] font-semibold text-ivory">
                                  {index + 1}
                                </span>
                                <span className="min-w-0 flex-1">
                                  {isGlobalSite(site) ? (
                                    <a
                                      href={siteHref(site)}
                                      target="_blank"
                                      rel="noreferrer noopener"
                                      className="block truncate text-[0.8125rem] font-medium text-ink hover:text-maroon"
                                    >
                                      {site.name}
                                    </a>
                                  ) : (
                                    <Link
                                      to={siteHref(site)}
                                      className="block truncate text-[0.8125rem] font-medium text-ink hover:text-maroon"
                                    >
                                      {site.name}
                                    </Link>
                                  )}
                                  <span className="block truncate text-[0.6875rem] text-ink-soft">
                                    {placeOf(site)}
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => removeFromRoute(site.id)}
                                  aria-label={`Remove ${site.name} from the route`}
                                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-ink-soft transition-colors hover:bg-sandstone hover:text-maroon"
                                >
                                  <Icon name="close" size={13} />
                                </button>
                              </div>
                              {leg ? (
                                <p className="ml-3 border-l border-dashed border-bronze/40 py-1 pl-4 text-[0.6875rem] text-ink-soft">
                                  ↓ {formatKm(leg.km)} straight-line
                                </p>
                              ) : null}
                            </li>
                          );
                        })}
                      </ol>

                      <div className="mt-3 flex flex-wrap items-end justify-between gap-2 border-t border-line/70 pt-3">
                        <div>
                          <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-bronze">
                            Total straight-line
                          </p>
                          <p className="mt-0.5 font-display text-xl font-semibold text-maroon">
                            {routeLegs.length > 0 ? formatKm(totalKm) : "—"}
                          </p>
                          <p className="text-[0.6875rem] text-ink-soft">
                            {routeSites.length} {routeSites.length === 1 ? "stop" : "stops"}
                          </p>
                        </div>
                        <Button variant="quiet" size="sm" onClick={clearRoute}>
                          Clear route
                        </Button>
                      </div>

                      {routeSites.length === 1 && (
                        <p className="mt-2 text-[0.75rem] text-ink-soft">
                          Add one more stop to calculate a distance.
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

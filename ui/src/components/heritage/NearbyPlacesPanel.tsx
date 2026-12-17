/**
 * Real places around a heritage site (OpenStreetMap, via the HTA backend).
 *
 * Replaces the old demo experience feed: every card here is a mapped OSM node
 * with a measured distance. When the provider is unavailable or nothing is
 * mapped nearby, the panel says so — it never falls back to placeholder places.
 */

import { useEffect, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { Badge } from "@/components/ui/Badge";
import { SectionHeading } from "@/components/ui/States";
import {
  coverageNotice,
  fetchNearbyPois,
  searchCoverage,
  formatDistance,
  POI_CATEGORY_LABELS,
  POI_GROUPS,
  poiConfigured,
  type NearbyResult,
  type Poi,
} from "@/services/poiService";
import type { GeoPoint, HeritageSite } from "@/types/heritage";

const RADIUS_M = 10_000;

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; results: NearbyResult[] }
  | { kind: "error" };

function PoiRow({ poi }: { poi: Poi }) {
  return (
    <li className="flex items-start justify-between gap-3 border-t border-line/60 py-2.5 first:border-t-0 first:pt-0">
      <div className="min-w-0">
        <p className="truncate text-[0.8125rem] font-medium text-ink">
          {poi.name?.trim() || POI_CATEGORY_LABELS[poi.category] || poi.category}
          {!poi.name?.trim() && <span className="ml-1 text-[0.6875rem] font-normal text-ink-soft">(unnamed)</span>}
        </p>
        <p className="mt-0.5 truncate text-[0.6875rem] text-ink-soft">
          {POI_CATEGORY_LABELS[poi.category] ?? poi.category}
          {poi.attributes?.opening_hours ? ` · ${poi.attributes.opening_hours}` : ""}
        </p>
      </div>
      <span className="shrink-0 text-[0.75rem] font-semibold tabular-nums text-bronze">
        {formatDistance(poi.distance_m)}
      </span>
    </li>
  );
}

export function NearbyPlacesPanel({ origin }: { origin?: HeritageSite }) {
  const point: GeoPoint | null = origin?.location.point ?? null;
  const [state, setState] = useState<State>({ kind: "idle" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!point || !poiConfigured()) {
      setState({ kind: "idle" });
      return;
    }
    let cancelled = false;
    setState({ kind: "loading" });
    // Limit each group independently so dense categories cannot crowd out others.
    void Promise.all(POI_GROUPS.map(({ categories }) =>
      fetchNearbyPois(point.lat, point.lng, RADIUS_M, categories, 6),
    ))
      .then((results) => {
        if (!cancelled) setState({ kind: "ready", results });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [point?.lat, point?.lng, attempt]);

  const coverage = state.kind === "ready" ? searchCoverage(state.results[0]) : "unknown";
  const groups = POI_GROUPS.map((group, index) => ({
    ...group,
    pois: state.kind === "ready" ? state.results[index].pois : [],
  })).filter((group) => group.pois.length > 0);

  return (
    <section aria-label="Real places nearby" aria-live="polite">
      <SectionHeading
        eyebrow="OpenStreetMap · real POIs"
        title={origin ? `Places near ${origin.name}` : "Places nearby"}
        description={
          origin
            ? `Mapped places within ${RADIUS_M / 1000} km of the selected origin, nearest first. Straight-line distances, node-based OSM data.`
            : "Choose an origin with coordinates to list mapped food, lodging, transport and visitor facilities around it."
        }
        action={
          <Badge tone="forest" icon="pin">
            OSM · ODbL
          </Badge>
        }
      />

      {state.kind === "ready" && (
        <p className="mt-4 rounded-xl bg-parchment/60 px-4 py-3 text-sm text-ink">
          {coverageNotice(coverage)}
        </p>
      )}
      {!origin || !point ? (
        <div className="mt-5 rounded-2xl border border-dashed border-line bg-parchment/40 px-5 py-8 text-center">
          <p className="text-sm leading-relaxed text-ink-soft">
            Select a heritage place above to show the real places mapped around it.
          </p>
        </div>
      ) : state.kind === "loading" ? (
        <p className="mt-5 text-sm text-ink-soft">Looking up mapped places…</p>
      ) : state.kind === "error" ? (
        <div className="mt-5 rounded-2xl border border-line bg-parchment/40 px-5 py-6">
          <p className="text-sm font-medium text-ink">Nearby places are unavailable right now</p>
          <button type="button" className="mt-2 text-sm font-medium text-bronze underline"
            onClick={() => setAttempt((value) => value + 1)}>Retry nearby places</button>
        </div>
      ) : state.kind === "idle" ? (
        <p className="mt-5 text-sm text-ink-soft">
          Nearby places are not configured in this build (no backend URL).
        </p>
      ) : groups.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-dashed border-line bg-parchment/40 px-5 py-8 text-center">
          <p className="text-sm leading-relaxed text-ink-soft">
            {coverage === "outside"
              ? "Choose a different origin to search for local services. Heritage site distances are still available."
              : coverage === "unknown"
                ? "No results returned. The available area is unknown."
                : "No mapped places in the selected service groups within the covered part of the 10 km search."}
          </p>
        </div>
      ) : (
        <>
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            {groups.map((group) => (
              <div key={group.id} className="surface p-5">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-bronze">
                    {group.title}
                  </h3>
                  <span className="text-[0.6875rem] text-ink-soft">{group.pois.length} nearest</span>
                </div>
                <ul className="mt-2">
                  {group.pois.map((poi) => (
                    <PoiRow key={`${poi.osm_type}-${poi.osm_id}`} poi={poi} />
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.6875rem] leading-relaxed text-ink-soft">
            <Icon name="pin" size={12} className="text-bronze" />
            <span>
              Showing up to six places per group within {RADIUS_M / 1000} km ·{" "}
              {state.results[0].attribution} ·{" "}
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noreferrer noopener"
                className="underline underline-offset-2 hover:text-ink"
              >
                {state.results[0].licence}
              </a>
            </span>
          </p>
          <p className="mt-1 text-[0.6875rem] leading-relaxed text-ink-soft">
            {state.results[0].coverage.note}
          </p>
        </>
      )}
    </section>
  );
}

import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { SmartImage } from "@/components/ui/SmartImage";
import { EmptyState, Notice, SectionHeading } from "@/components/ui/States";
import { useAppState } from "@/context/AppStateContext";
import { getSite, haversineKm, matchesClass, allSites, byLocation, searchSites, tamilNaduSites } from "@/services/heritageService";
import type { GeoPoint, HeritageSite, SavedItinerary } from "@/types/heritage";

const ALL_RECORDS = "All destinations";
const ALL_TAMIL_NADU = "All Tamil Nadu";
const DAY_OPTIONS = [1, 2, 3, 4, 5];
const TRAVEL_PARTY_OPTIONS = ["Solo", "Couple", "Family with children", "Friends", "Group"] as const;
const STEP_LABELS = ["Destination", "Dates & length", "Preferences", "Itinerary"] as const;

type TravelParty = (typeof TRAVEL_PARTY_OPTIONS)[number];

const chipBase =
  "inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-[0.8125rem] font-medium transition-colors";
const chipOn = "border-maroon/40 bg-maroon text-ivory shadow-card";
const chipOff = "border-line bg-ivory/70 text-ink-soft hover:border-bronze/50 hover:text-ink";

/* ------------------------------------------------------------------ *
 * Dates
 * ------------------------------------------------------------------ */

const shortDateFormatter = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const weekdayFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});

function todayIso(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  return new Date(now.getTime() - offset * 60_000).toISOString().slice(0, 10);
}

function parseDate(iso: string): Date | null {
  if (!iso) return null;
  const parsed = new Date(`${iso}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function addDays(date: Date, amount: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function formatDate(iso: string): string {
  const parsed = parseDate(iso);
  return parsed ? shortDateFormatter.format(parsed) : "Start date not set";
}

function formatDayDate(iso: string, offset: number): string {
  const parsed = parseDate(iso);
  return parsed ? weekdayFormatter.format(addDays(parsed, offset)) : "Start date not set";
}

function formatTimestamp(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "date not recorded" : shortDateFormatter.format(parsed);
}

function formatKm(value: number): string {
  return value < 10 ? value.toFixed(1) : Math.round(value).toLocaleString();
}

/* ------------------------------------------------------------------ *
 * Planning helpers
 * ------------------------------------------------------------------ */

function placeOf(site: HeritageSite): string {
  return site.location.district || site.location.state || site.location.country || "Location not recorded";
}

function districtList(): string[] {
  const values = new Set<string>();
  for (const site of tamilNaduSites) {
    if (site.location.district) values.add(site.location.district);
  }
  return [...values].sort((a, b) => a.localeCompare(b));
}

const districtsInCatalogue = districtList();

const districtSiteCounts = new Map<string, number>();
for (const site of tamilNaduSites) {
  const district = site.location.district;
  if (!district) continue;
  districtSiteCounts.set(district, (districtSiteCounts.get(district) ?? 0) + 1);
}

const countries = [...byLocation.keys()]
  .filter((name) => name !== "Tamil Nadu" && !districtSiteCounts.has(name))
  .sort((a, b) => a.localeCompare(b));

interface PreferenceOption {
  id: string;
  label: string;
  description: string;
  icon: IconName;
  /** Present only when the catalogue has data that can act as a filter. */
  matches?: (site: HeritageSite) => boolean;
}

const PREFERENCES: PreferenceOption[] = [
  {
    id: "temples",
    label: "Temples & monuments",
    description: "Temple, monument and rock-cut records in the catalogue.",
    icon: "landmark",
    matches: (site) => /temple|monument|rock-cut/i.test(site.subtype),
  },
  {
    id: "living",
    label: "Living traditions",
    description: "Intangible records: dance, theatre, music, craft and festival traditions.",
    icon: "spark",
    matches: (site) => site.category === "intangible",
  },
  {
    id: "nature",
    label: "Nature & wildlife",
    description: "Natural and mixed heritage landscapes.",
    icon: "leaf",
    matches: (site) => matchesClass(site, "natural"),
  },
  {
    id: "forts",
    label: "Forts & fort history",
    description: "Records whose catalogue subtype is a fort.",
    icon: "map",
    matches: (site) => /fort/i.test(site.subtype),
  },
  {
    id: "crafts",
    label: "Crafts & workshops",
    description: "Craft records, including weaving, bronze casting and painting.",
    icon: "camera",
    matches: (site) => /craft/i.test(site.subtype),
  },
  {
    id: "photography",
    label: "Photography",
    description: "A trip-style preference. The catalogue has no photography metadata, so it does not filter sites.",
    icon: "camera",
  },
  {
    id: "family",
    label: "Family friendly",
    description:
      "A trip-style preference. The catalogue has no family-suitability data, so it does not filter sites.",
    icon: "users",
  },
  {
    id: "slow",
    label: "Slow travel",
    description: "Paces the plan at no more than two sites a day.",
    icon: "clock",
  },
];

function centroidOf(sites: HeritageSite[]): GeoPoint | null {
  const points = sites
    .map((site) => site.location.point)
    .filter((point): point is GeoPoint => point !== null);

  if (points.length === 0) return null;

  return {
    lat: points.reduce((sum, point) => sum + point.lat, 0) / points.length,
    lng: points.reduce((sum, point) => sum + point.lng, 0) / points.length,
  };
}

/**
 * Orders records by straight-line distance with a nearest-neighbour walk from
 * the centre of the matched coordinates. Records without coordinates are kept
 * after the measurable ones rather than being silently dropped.
 */
function orderByStraightLine(sites: HeritageSite[], anchor: GeoPoint | null, limit: number): HeritageSite[] {
  if (!anchor) return sites;

  const remaining = [...sites];
  const ordered: HeritageSite[] = [];
  let current = anchor;

  while (remaining.length > 0 && ordered.length < limit) {
    let bestIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (let index = 0; index < remaining.length; index += 1) {
      const point = remaining[index].location.point;
      if (!point) continue;
      const distance = haversineKm(current, point);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    }

    const next = remaining.splice(bestIndex, 1)[0];
    ordered.push(next);
    if (next.location.point) current = next.location.point;
  }

  return ordered;
}

/** Splits a route into balanced day groups (2–3 sites a day at this catalogue size). */
function splitAcrossDays(sites: HeritageSite[], days: number): HeritageSite[][] {
  const groups: HeritageSite[][] = Array.from({ length: days }, () => []);
  if (sites.length === 0) return groups;

  const base = Math.floor(sites.length / days);
  const remainder = sites.length % days;
  let cursor = 0;

  for (let day = 0; day < days; day += 1) {
    const size = base + (day < remainder ? 1 : 0);
    groups[day] = sites.slice(cursor, cursor + size);
    cursor += size;
  }

  return groups;
}

interface DayPlan {
  dayNumber: number;
  dateLabel: string;
  sites: HeritageSite[];
  /** Straight-line leg from the previous stop; null for the first stop or missing coordinates. */
  legs: (number | null)[];
  distanceKm: number;
}

interface Plan {
  matchedCount: number;
  destinationCount: number;
  scheduledCount: number;
  remainingCount: number;
  days: DayPlan[];
  totalKm: number;
  measuredLegs: number;
  legsWithoutCoordinates: number;
}

interface SavedPreview {
  groups: HeritageSite[][];
  siteCount: number;
  missingCount: number;
}

function previewSavedItinerary(itinerary: SavedItinerary): SavedPreview {
  const numericDays = Number.isFinite(itinerary.days) ? Math.round(itinerary.days) : 1;
  const savedDays = Math.min(DAY_OPTIONS.length, Math.max(1, numericDays));
  const sites = itinerary.siteIds
    .map((id) => getSite(id))
    .filter((site): site is HeritageSite => Boolean(site));

  return {
    groups: splitAcrossDays(sites, savedDays),
    siteCount: sites.length,
    missingCount: itinerary.siteIds.length - sites.length,
  };
}

/* ------------------------------------------------------------------ *
 * Page
 * ------------------------------------------------------------------ */

export default function PlannerPage() {
  const { t, itineraries, saveItinerary, removeItinerary, persistenceAvailable } = useAppState();

  const [step, setStep] = useState(1);
  const [destination, setDestination] = useState(ALL_RECORDS);
  const [search, setSearch] = useState("");
  const matchingSites = useMemo(() => search.trim() ? searchSites(allSites, search) : [], [search]);
  const [startDate, setStartDate] = useState(todayIso);
  const [days, setDays] = useState(3);
  const [preferences, setPreferences] = useState<string[]>([]);
  const [travelParty, setTravelParty] = useState<TravelParty>("Solo");
  const [savedFingerprint, setSavedFingerprint] = useState<string | null>(null);
  const [openItineraryId, setOpenItineraryId] = useState<string | null>(null);

  const plan = useMemo<Plan>(() => {
    const selected = getSite(destination);
    const inDestination = destination === ALL_RECORDS ? allSites
      : destination === ALL_TAMIL_NADU ? tamilNaduSites
      : selected ? [selected] : byLocation.get(destination) ?? [];

    const activeFilters = PREFERENCES.filter(
      (preference) => preferences.includes(preference.id) && preference.matches !== undefined,
    );

    const matched =
      activeFilters.length === 0
        ? inDestination
        : inDestination.filter((site) =>
            activeFilters.some((preference) => preference.matches?.(site) === true),
          );

    const perDay = preferences.includes("slow") ? 2 : 3;
    const ordered = orderByStraightLine(matched, centroidOf(matched), days * perDay);
    const dailySites = splitAcrossDays(ordered.slice(0, days * perDay), days);

    let totalKm = 0;
    let measuredLegs = 0;
    let legsWithoutCoordinates = 0;

    const dayPlans: DayPlan[] = dailySites.map((daySites, index) => {
      const legs = daySites.map((site, siteIndex) => {
        if (siteIndex === 0) return null;
        const from = daySites[siteIndex - 1].location.point;
        const to = site.location.point;
        if (!from || !to) {
          legsWithoutCoordinates += 1;
          return null;
        }
        const km = haversineKm(from, to);
        totalKm += km;
        measuredLegs += 1;
        return km;
      });

      return {
        dayNumber: index + 1,
        dateLabel: formatDayDate(startDate, index),
        sites: daySites,
        legs,
        distanceKm: legs.reduce<number>((sum, value) => sum + (value ?? 0), 0),
      };
    });

    return {
      matchedCount: matched.length,
      destinationCount: inDestination.length,
      scheduledCount: dayPlans.reduce((sum, day) => sum + day.sites.length, 0),
      remainingCount: matched.length - ordered.slice(0, days * perDay).length,
      days: dayPlans,
      totalKm,
      measuredLegs,
      legsWithoutCoordinates,
    };
  }, [destination, preferences, days, startDate]);

  const preferenceLabels = PREFERENCES.filter((preference) => preferences.includes(preference.id)).map(
    (preference) => preference.label,
  );

  const destinationLabel = getSite(destination)?.name ?? destination;
  const fingerprint = `${destinationLabel}|${startDate}|${days}|${travelParty}|${preferences.join(",")}|${plan.days
    .flatMap((day) => day.sites.map((site) => site.id))
    .join(",")}`;
  const justSaved = savedFingerprint === fingerprint;
  const canAdvance = step === 1 ? Boolean(destination) : step === 2 ? Boolean(parseDate(startDate)) : true;
  const perDay = preferences.includes("slow") ? 2 : 3;

  const togglePreference = (id: string) => {
    setPreferences((previous) =>
      previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id],
    );
  };

  const changeStep = (next: number) => {
    setStep(next);
    window.requestAnimationFrame(() => {
      document
        .getElementById("planner-step-heading")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const resetFilters = () => {
    setDestination(ALL_RECORDS);
    setSearch("");
    setPreferences([]);
    setSavedFingerprint(null);
    changeStep(3);
  };

  const startNewPlan = () => {
    setStep(1);
    setDestination(ALL_RECORDS);
    setSearch("");
    setStartDate(todayIso());
    setDays(3);
    setPreferences([]);
    setTravelParty("Solo");
    setSavedFingerprint(null);
    setOpenItineraryId(null);
    document.getElementById("planner-top")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleSave = () => {
    if (plan.scheduledCount === 0) return;

    const itinerary: SavedItinerary = {
      id: `it-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      destination: destinationLabel,
      startDate,
      days,
      preferences: preferenceLabels,
      siteIds: plan.days.flatMap((day) => day.sites.map((site) => site.id)),
      createdAt: new Date().toISOString(),
      travelParty,
    };

    saveItinerary(itinerary);
    setSavedFingerprint(fingerprint);
    setOpenItineraryId(itinerary.id);
  };

  return (
    <div className="pb-4">
      <section className="border-b border-line/70 bg-parchment/65">
        <div className="container-h py-10 sm:py-14">
          <div className="flex flex-wrap items-center gap-2">
            <p className="eyebrow">{t("nav.planner")}</p>
            <Badge tone="neutral">Local prototype data</Badge>
          </div>
          <h1 className="mt-3 max-w-3xl text-balance font-display text-3xl font-semibold text-maroon sm:text-4xl lg:text-[2.75rem]">
            Plan a heritage journey
          </h1>
          <p className="lede mt-4 max-w-2xl">
            Pick a destination, choose your days and preferences, and assemble a draft route from the records already in
            the HTA catalogue. No account, booking or live travel service is involved.
          </p>
          <div className="mt-6 max-w-3xl">
            <Notice tone="warn" icon="alert" title="Local prototype data — routing and ticketing are not connected">
              The planner builds a draft from the catalogue loaded in your browser. Road routing, opening hours, ticket
              availability and travel times are not connected. The plan is not a booking, and no availability is
              checked.
            </Notice>
          </div>
        </div>
      </section>

      <div className="container-h py-10 lg:py-14">
        <div id="planner-top" className="scroll-mt-28">
          <ol className="grid gap-2 sm:grid-cols-4">
            {STEP_LABELS.map((label, index) => {
              const number = index + 1;
              const isCurrent = step === number;
              const isDone = step > number;
              return (
                <li
                  key={label}
                  aria-current={isCurrent ? "step" : undefined}
                  className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${
                    isCurrent
                      ? "border-maroon/40 bg-sandstone/70"
                      : isDone
                        ? "border-forest/20 bg-forest/[0.04]"
                        : "border-line/80 bg-ivory/50"
                  }`}
                >
                  <span
                    className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-[0.75rem] font-semibold ${
                      isCurrent ? "bg-maroon text-ivory" : isDone ? "bg-forest text-ivory" : "bg-sandstone text-ink-soft"
                    }`}
                  >
                    {isDone ? <Icon name="check" size={13} /> : number}
                  </span>
                  <span className={`text-[0.8125rem] font-medium ${isCurrent ? "text-maroon" : "text-ink-soft"}`}>
                    {label}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
          <div>
            <section className="surface p-5 sm:p-7" aria-labelledby="planner-step-heading">
              <p className="eyebrow">Step {step} of 4</p>
              <h2
                id="planner-step-heading"
                className="mt-1 scroll-mt-28 font-display text-2xl font-semibold text-ink"
              >
                {step === 1
                  ? "Where would you like to go?"
                  : step === 2
                    ? "When are you travelling, and for how long?"
                    : step === 3
                      ? "What kind of trip do you want?"
                      : "Your draft itinerary"}
              </h2>

              {step === 1 && (
                <>
                  <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                    Browse all {allSites.length} records, choose a country or district, or search for a specific
                    heritage entry. Narrow your selection for a practical route.
                  </p>
                  <label className="mt-5 block text-sm font-semibold">
                    Country or territory
                    <select className="mt-2 block w-full rounded-xl border border-line bg-ivory p-3"
                      value={byLocation.has(destination) && !districtSiteCounts.has(destination) ? destination : ""}
                      onChange={(event) => { setDestination(event.target.value || ALL_RECORDS); setSearch(""); }}>
                      <option value="">Choose a country or territory</option>
                      {countries.map((name) => (
                        <option key={name} value={name}>{name} ({byLocation.get(name)?.length})</option>
                      ))}
                    </select>
                  </label>
                  <label className="mt-4 block text-sm font-semibold">
                    Find a heritage record
                    <input type="search" className="mt-2 block w-full rounded-xl border border-line bg-ivory p-3"
                      placeholder="Search by name or place" value={search} onChange={(event) => setSearch(event.target.value)} />
                  </label>
                  {search.trim() && (
                    <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-line">
                      {!matchingSites.length && <p className="p-3">No matching records.</p>}
                      {matchingSites.map((site) => (
                        <button type="button" key={site.id} aria-pressed={destination === site.id}
                          className="block w-full p-3 text-left text-sm hover:bg-sandstone aria-pressed:bg-sandstone"
                          onClick={() => setDestination(site.id)}>
                          {site.name} · {site.location.country}
                        </button>
                      ))}
                    </div>
                  )}
                  <fieldset className="mt-6">
                    <legend className="sr-only">Choose a destination</legend>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {[
                        { value: ALL_RECORDS, count: allSites.length },
                        { value: ALL_TAMIL_NADU, count: tamilNaduSites.length },
                        ...districtsInCatalogue.map((district) => ({
                          value: district,
                          count: districtSiteCounts.get(district) ?? 0,
                        })),
                      ].map((option) => (
                        <label
                          key={option.value}
                          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${
                            destination === option.value
                              ? "border-maroon/45 bg-sandstone/60 shadow-card"
                              : "border-line bg-white/45 hover:border-bronze/50"
                          }`}
                        >
                          <input
                            type="radio"
                            name="planner-destination"
                            value={option.value}
                            checked={destination === option.value}
                            onChange={() => { setDestination(option.value); setSearch(""); }}
                            className="mt-1 h-4 w-4 shrink-0 accent-terracotta"
                          />
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-baseline gap-2">
                              <span className="font-medium text-ink">{option.value}</span>
                              <span className="text-xs text-ink-soft">
                                {option.count} {option.count === 1 ? "record" : "records"}
                              </span>
                            </span>
                            {option.value === ALL_TAMIL_NADU && (
                              <span className="mt-1 block text-xs leading-relaxed text-ink-soft">
                                Every Tamil Nadu record in the catalogue, across all recorded districts.
                              </span>
                            )}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </>
              )}

              {step === 2 && (
                <>
                  <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                    Dates label the days in your plan. Nothing is checked against opening times or availability.
                  </p>
                  <div className="mt-6 grid gap-6 sm:grid-cols-2">
                    <div>
                      <label htmlFor="planner-start-date" className="mb-2 block text-sm font-medium text-ink">
                        Start date
                      </label>
                      <input
                        id="planner-start-date"
                        type="date"
                        value={startDate}
                        onChange={(event) => setStartDate(event.target.value)}
                        className="h-11 w-full rounded-xl border border-line bg-ivory px-3 text-sm text-ink focus:border-bronze/70 focus:outline-none focus-visible:outline-offset-2"
                      />
                      <p className="mt-2 text-xs leading-relaxed text-ink-soft">
                        Used only to label each day. The prototype does not check seasonal closures or events.
                      </p>
                    </div>

                    <div>
                      <p className="mb-2 text-sm font-medium text-ink">Number of days</p>
                      <div className="flex flex-wrap gap-2" role="group" aria-label="Number of days">
                        {DAY_OPTIONS.map((value) => (
                          <button
                            key={value}
                            type="button"
                            aria-pressed={days === value}
                            aria-label={`${value} ${value === 1 ? "day" : "days"}`}
                            onClick={() => setDays(value)}
                            className={`grid h-11 w-11 place-items-center rounded-full border text-sm font-semibold transition-colors ${
                              days === value
                                ? "border-maroon/40 bg-maroon text-ivory shadow-card"
                                : "border-line bg-ivory/70 text-ink-soft hover:border-bronze/50 hover:text-ink"
                            }`}
                          >
                            {value}
                          </button>
                        ))}
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-ink-soft">
                        {preferences.includes("slow")
                          ? "Slow travel is selected: the plan holds up to two sites a day."
                          : "The plan holds up to three sites a day. Slow travel reduces that to two."}
                      </p>
                    </div>
                  </div>

                  <div className="mt-6 rounded-xl border border-line/70 bg-parchment/50 p-4">
                    <p className="eyebrow">Dates at a glance</p>
                    {parseDate(startDate) ? (
                      <ul className="mt-2 grid gap-1 text-sm text-ink-soft sm:grid-cols-2">
                        {Array.from({ length: days }, (_, index) => (
                          <li key={index}>
                            <span className="font-medium text-ink">Day {index + 1}</span> ·{" "}
                            {formatDayDate(startDate, index)}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-sm text-ink-soft">Choose a start date to label the days.</p>
                    )}
                  </div>
                </>
              )}

              {step === 3 && (
                <>
                  <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                    Preferences filter the catalogue where the data supports it. Trip-style preferences are recorded
                    with the plan but do not remove records.
                  </p>

                  <fieldset className="mt-6">
                    <legend className="text-sm font-medium text-ink">Travel preferences</legend>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {PREFERENCES.map((preference) => {
                        const active = preferences.includes(preference.id);
                        return (
                          <button
                            key={preference.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => togglePreference(preference.id)}
                            className={`${chipBase} ${active ? chipOn : chipOff}`}
                          >
                            <Icon name={preference.icon} size={15} />
                            {preference.label}
                          </button>
                        );
                      })}
                    </div>

                    {preferenceLabels.length > 0 && (
                      <ul className="mt-4 grid gap-1.5 rounded-xl border border-line/70 bg-parchment/40 p-3 text-xs leading-relaxed text-ink-soft">
                        {PREFERENCES.filter((preference) => preferences.includes(preference.id)).map((preference) => (
                          <li key={preference.id}>
                            <span className="font-semibold text-ink">{preference.label}:</span>{" "}
                            {preference.description}
                          </li>
                        ))}
                      </ul>
                    )}
                  </fieldset>

                  <div className="mt-6 max-w-sm">
                    <label htmlFor="planner-party" className="mb-2 block text-sm font-medium text-ink">
                      Travel party
                    </label>
                    <select
                      id="planner-party"
                      value={travelParty}
                      onChange={(event) => setTravelParty(event.target.value as TravelParty)}
                      className="h-11 w-full rounded-xl border border-line bg-ivory px-3 text-sm text-ink focus:border-bronze/70 focus:outline-none focus-visible:outline-offset-2"
                    >
                      {TRAVEL_PARTY_OPTIONS.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                    <p className="mt-2 text-xs leading-relaxed text-ink-soft">
                      Saved with the itinerary as a label. No pricing, availability or suitability is inferred.
                    </p>
                  </div>
                </>
              )}

              {step === 4 &&
                (plan.matchedCount === 0 ? (
                  <div className="mt-6">
                    <EmptyState
                      icon="sliders"
                      title="No sites match this plan yet"
                      description={`None of the ${plan.destinationCount} catalogue records for ${destinationLabel} matches the selected preferences. Try another destination, fewer preferences, or reset the filters.`}
                      action={
                        <Button variant="secondary" size="sm" onClick={resetFilters} iconLeft="route">
                          Reset destination and preferences
                        </Button>
                      }
                    />
                  </div>
                ) : (
                  <div className="mt-6 space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="neutral" icon="calendar">
                        {days} {days === 1 ? "day" : "days"}
                      </Badge>
                      <Badge tone="gold" icon="pin">
                        {destinationLabel}
                      </Badge>
                      <Badge tone="neutral" icon="landmark">
                        {plan.scheduledCount} of {plan.matchedCount} matches scheduled
                      </Badge>
                    </div>

                    <Notice tone="info" icon="route" title="Straight-line estimate only">
                      {plan.measuredLegs === 0 ? (
                        <>
                          No straight-line distance can be estimated because none of the scheduled sites has
                          coordinates in the catalogue.
                        </>
                      ) : (
                        <>
                          <strong>≈ {formatKm(plan.totalKm)} km</strong> across {plan.measuredLegs} measured{" "}
                          {plan.measuredLegs === 1 ? "within-day leg" : "within-day legs"}. Calculated from catalogue
                          coordinates with the haversine formula — this is{" "}
                          <strong>not a road distance, travel time or route</strong>. Transfers between days are not
                          included.
                          {plan.legsWithoutCoordinates > 0 && (
                            <>
                              {" "}
                              {plan.legsWithoutCoordinates} further{" "}
                              {plan.legsWithoutCoordinates === 1 ? "leg is" : "legs are"} omitted because a site has no
                              coordinates.
                            </>
                          )}
                        </>
                      )}
                    </Notice>

                    {plan.remainingCount > 0 && (
                      <Notice tone="info" icon="info" title="Plan capacity">
                        To keep the plan at {perDay} sites a day, {plan.remainingCount} further{" "}
                        {plan.remainingCount === 1 ? "match is" : "matches are"} not scheduled. Narrow the destination
                        or preferences to keep every match in the plan.
                      </Notice>
                    )}

                    <div className="space-y-4">
                      {plan.days.map((day) => (
                        <article
                          key={day.dayNumber}
                          className="overflow-hidden rounded-2xl border border-line/80 bg-ivory/90 shadow-card"
                        >
                          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 bg-parchment/60 px-5 py-4">
                            <div className="flex items-center gap-3">
                              <span className="grid h-10 w-10 place-items-center rounded-full bg-maroon font-display text-sm font-semibold text-ivory">
                                {day.dayNumber}
                              </span>
                              <div>
                                <h3 className="text-base font-semibold text-ink">Day {day.dayNumber}</h3>
                                <p className="text-xs text-ink-soft">{day.dateLabel}</p>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge tone="neutral">
                                {day.sites.length} {day.sites.length === 1 ? "site" : "sites"}
                              </Badge>
                              {day.distanceKm > 0 && (
                                <Badge tone="gold">≈ {formatKm(day.distanceKm)} km straight-line</Badge>
                              )}
                            </div>
                          </header>

                          <div className="p-4 sm:p-5">
                            {day.sites.length === 0 ? (
                              <p className="rounded-xl border border-dashed border-line bg-parchment/35 px-4 py-5 text-sm leading-relaxed text-ink-soft">
                                No additional catalogue sites matched for this day. The plan is shorter than the
                                number of days chosen.
                              </p>
                            ) : (
                              <ol className="space-y-3">
                                {day.sites.map((site, index) => {
                                  const leg = day.legs[index];
                                  const legLabel =
                                    index === 0
                                      ? "First stop"
                                      : leg !== null
                                        ? `${formatKm(leg)} km straight-line from previous stop`
                                        : "Distance from previous stop not recorded";
                                  return (
                                    <li
                                      key={site.id}
                                      className="flex gap-3 rounded-xl border border-line/60 bg-white/60 p-2.5"
                                    >
                                      <Link
                                        to={`/site/${site.id}`}
                                        aria-label={`View details for ${site.name}`}
                                        className="shrink-0 overflow-hidden rounded-lg focus-visible:outline-offset-4"
                                      >
                                        <SmartImage
                                          src={site.image?.url}
                                          fallbackSrc={site.imageFallback?.url}
                                          alt=""
                                          category={site.category}
                                          subtype={site.subtype}
                                          seed={`planner-${site.id}`}
                                          className="h-16 w-16 sm:h-20 sm:w-20"
                                        />
                                      </Link>
                                      <div className="min-w-0 flex-1">
                                        <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.1em] text-bronze">
                                          Stop {index + 1} · {legLabel}
                                        </p>
                                        <h4 className="mt-0.5 text-sm font-semibold leading-snug text-ink">
                                          <Link to={`/site/${site.id}`} className="hover:text-maroon hover:underline underline-offset-4">
                                            {site.name}
                                          </Link>
                                        </h4>
                                        <p className="text-xs text-ink-soft">
                                          {site.subtype} · {placeOf(site)}
                                        </p>
                                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-soft/90">
                                          {site.summary}
                                        </p>
                                      </div>
                                    </li>
                                  );
                                })}
                              </ol>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                ))}
            </section>

            <div className="mt-6 flex flex-col-reverse gap-3 border-t border-line/70 pt-6 sm:flex-row sm:items-center sm:justify-between">
              <Button
                variant="ghost"
                onClick={() => changeStep(Math.max(1, step - 1))}
                disabled={step === 1}
                className="w-full sm:w-auto"
              >
                Back
              </Button>

              <div className="flex flex-col gap-2 sm:items-end">
                {step < 4 ? (
                  <Button
                    onClick={() => changeStep(step + 1)}
                    disabled={!canAdvance}
                    iconRight="arrowRight"
                    className="w-full sm:w-auto"
                  >
                    {step === 3 ? "Generate itinerary" : "Continue"}
                  </Button>
                ) : (
                  <Button
                    onClick={handleSave}
                    disabled={plan.scheduledCount === 0}
                    iconLeft="heart"
                    className="w-full sm:w-auto"
                  >
                    Save itinerary
                  </Button>
                )}
                {step === 2 && !parseDate(startDate) && (
                  <p className="text-xs text-terracotta-deep">Choose a start date to continue.</p>
                )}
              </div>
            </div>

            {justSaved && persistenceAvailable && (
              <p
                role="status"
                className="mt-4 rounded-xl border border-forest/25 bg-forest/[0.06] px-4 py-3 text-sm leading-relaxed text-forest"
              >
                Saved to this browser. The itinerary appears under “Saved itineraries” below and can be reopened or
                deleted there.
              </p>
            )}

            {justSaved && !persistenceAvailable && (
              <p
                role="status"
                className="mt-4 rounded-xl border border-terracotta/25 bg-terracotta/[0.055] px-4 py-3 text-sm leading-relaxed text-ink"
              >
                Saved for this session only. Browser local storage is unavailable, so this itinerary will be lost when
                the page reloads.
              </p>
            )}
          </div>

          <aside className="space-y-4 lg:sticky lg:top-24">
            <div className="surface p-5">
              <p className="eyebrow">Plan summary</p>
              <dl className="mt-4 space-y-3 text-[0.8125rem]">
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-ink-soft">Destination</dt>
                  <dd className="text-right font-medium text-ink">{destinationLabel}</dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-ink-soft">Start date</dt>
                  <dd className="text-right font-medium text-ink">{formatDate(startDate)}</dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-ink-soft">Length</dt>
                  <dd className="text-right font-medium text-ink">
                    {days} {days === 1 ? "day" : "days"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-ink-soft">Travel party</dt>
                  <dd className="text-right font-medium text-ink">{travelParty}</dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="shrink-0 text-ink-soft">Preferences</dt>
                  <dd className="text-right font-medium text-ink">
                    {preferenceLabels.length > 0 ? preferenceLabels.join(", ") : "None selected"}
                  </dd>
                </div>
              </dl>
              <div className="mt-4 border-t border-line/70 pt-3 text-xs leading-relaxed text-ink-soft">
                <p>
                  <strong className="font-semibold text-ink">{plan.matchedCount}</strong> matching{" "}
                  {plan.matchedCount === 1 ? "record" : "records"} ·{" "}
                  <strong className="font-semibold text-ink">{plan.scheduledCount}</strong> scheduled
                </p>
              </div>
            </div>

            <Notice tone="info" icon="info" title="How the route is ordered">
              Mapped sites are ordered by straight-line distance from the centre of the matching coordinates, using a
              nearest-neighbour walk. Records without coordinates follow them and may not fit in a capped plan. No road
              network, transport or travel-time data is used.
            </Notice>
          </aside>
        </div>

        <section className="mt-16">
          <SectionHeading
            eyebrow={persistenceAvailable ? "Saved locally" : "Saved for this session"}
            title="Saved itineraries"
            description={
              persistenceAvailable
                ? "Itineraries are kept in this browser's local storage. Deleting one removes it from this browser only; nothing is stored on a server."
                : "Browser local storage is unavailable, so itineraries are kept in memory for this session only. Nothing is stored on a server."
            }
            action={
              <Button variant="secondary" size="sm" onClick={startNewPlan} iconLeft="route">
                Start a new plan
              </Button>
            }
          />

          <div className="mt-6">
            {itineraries.length === 0 ? (
              <EmptyState
                icon="route"
                title="No saved itineraries yet"
                description={
                  persistenceAvailable
                    ? "Generate a plan above and choose “Save itinerary” to keep it here in this browser."
                    : "Generate a plan above and choose “Save itinerary” to keep it in memory for this session only."
                }
                action={
                  <Button variant="secondary" size="sm" onClick={startNewPlan} iconLeft="arrowRight">
                    Start planning
                  </Button>
                }
              />
            ) : (
              <div className="grid gap-4 xl:grid-cols-2">
                {itineraries.map((itinerary) => (
                  <SavedItineraryCard
                    key={itinerary.id}
                    itinerary={itinerary}
                    open={openItineraryId === itinerary.id}
                    onToggle={() =>
                      setOpenItineraryId((current) => (current === itinerary.id ? null : itinerary.id))
                    }
                    onDelete={() => {
                      removeItinerary(itinerary.id);
                      setSavedFingerprint(null);
                      setOpenItineraryId((current) => (current === itinerary.id ? null : current));
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Saved itinerary
 * ------------------------------------------------------------------ */

function SavedItineraryCard({
  itinerary,
  open,
  onToggle,
  onDelete,
}: {
  itinerary: SavedItinerary;
  open: boolean;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const preview = previewSavedItinerary(itinerary);
  const previewId = `saved-itinerary-${itinerary.id}`;

  return (
    <article className="surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-ink">{itinerary.destination}</h3>
            <Badge tone="neutral" icon="calendar">
              {itinerary.days} {itinerary.days === 1 ? "day" : "days"}
            </Badge>
            {itinerary.travelParty && (
              <Badge tone="neutral" icon="users">
                {itinerary.travelParty}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-ink-soft">
            Starts {formatDate(itinerary.startDate)} · {itinerary.siteIds.length}{" "}
            {itinerary.siteIds.length === 1 ? "site" : "sites"} · saved {formatTimestamp(itinerary.createdAt)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={open ? previewId : undefined}
          >
            {open ? "Close preview" : "Preview"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            iconLeft="close"
            onClick={onDelete}
            aria-label={`Delete saved itinerary to ${itinerary.destination}`}
          >
            Delete
          </Button>
        </div>
      </div>

      {itinerary.preferences.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {itinerary.preferences.map((preference) => (
            <li key={preference}>
              <Badge tone="gold">{preference}</Badge>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <div id={previewId} className="mt-4 rounded-xl border border-line/70 bg-parchment/40 p-4">
          <p className="eyebrow">Saved preview</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-soft">
            Rebuilt from the saved site references and start date. Day grouping is reconstructed evenly because the
            saved record stores the site order and total days, not per-day assignments. Nothing is re-checked live.
          </p>

          {preview.missingCount > 0 && (
            <p className="mt-2 text-xs leading-relaxed text-terracotta-deep">
              {preview.missingCount} saved {preview.missingCount === 1 ? "reference is" : "references are"} no longer in
              the catalogue and cannot be shown.
            </p>
          )}

          <div className="mt-3 space-y-3">
            {preview.groups.map((sites, index) => (
              <div key={index}>
                <p className="text-xs font-semibold text-ink">
                  Day {index + 1} · {formatDayDate(itinerary.startDate, index)}
                </p>
                {sites.length === 0 ? (
                  <p className="mt-1 text-xs text-ink-soft">No sites saved for this day.</p>
                ) : (
                  <ul className="mt-1.5 flex flex-wrap gap-2">
                    {sites.map((site) => (
                      <li key={site.id}>
                        <Link
                          to={`/site/${site.id}`}
                          className="inline-flex rounded-full border border-line bg-ivory px-3 py-1 text-xs font-medium text-ink-soft transition-colors hover:border-bronze/50 hover:text-maroon"
                        >
                          {site.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>

          <p className="mt-3 text-[0.6875rem] leading-relaxed text-ink-soft/90">
            {preview.siteCount} catalogue {preview.siteCount === 1 ? "site" : "sites"} resolved from{" "}
            {itinerary.siteIds.length} saved {itinerary.siteIds.length === 1 ? "reference" : "references"}.
          </p>
        </div>
      )}
    </article>
  );
}

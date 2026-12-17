import { Link } from "react-router-dom";
import { Badge, VerificationBadge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { SmartImage } from "@/components/ui/SmartImage";
import { EmptyState, Notice, SectionHeading } from "@/components/ui/States";
import { SaveButton } from "@/components/heritage/SaveButton";
import { useAppState } from "@/context/AppStateContext";
import { getSite, stateOf, tamilNaduSites } from "@/services/heritageService";
import type { HeritageSite } from "@/types/heritage";

const NO_DISTRICT = "District not recorded";

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});

function parseIsoDate(value: string): Date | null {
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatDateRange(startDate: string, days: number): string {
  const start = parseIsoDate(startDate);
  if (!start) return "Dates not recorded";

  const length = Number.isFinite(days) && days > 0 ? Math.floor(days) : 1;
  if (length === 1) return dateFormatter.format(start);

  const end = new Date(start);
  end.setDate(end.getDate() + length - 1);
  return `${dateFormatter.format(start)} – ${dateFormatter.format(end)}`;
}

interface GuidePack {
  district: string;
  sites: HeritageSite[];
}

const guidePackMap = new Map<string, HeritageSite[]>();
for (const site of tamilNaduSites) {
  const district = site.location.district ?? NO_DISTRICT;
  const bucket = guidePackMap.get(district);
  if (bucket) bucket.push(site);
  else guidePackMap.set(district, [site]);
}

const guidePacks: GuidePack[] = [...guidePackMap.entries()]
  .map(([district, sites]) => ({ district, sites }))
  .sort((a, b) => {
    const aMissing = a.district === NO_DISTRICT;
    const bMissing = b.district === NO_DISTRICT;
    if (aMissing !== bMissing) return aMissing ? 1 : -1;
    return b.sites.length - a.sites.length || a.district.localeCompare(b.district);
  });

function guideTitle(district: string): string {
  return district === NO_DISTRICT
    ? "Tamil Nadu records without a recorded district"
    : `${district} district`;
}

function SavedPlaceCard({ site }: { site: HeritageSite }) {
  return (
    <li className="flex gap-3 rounded-2xl border border-line/80 bg-ivory/90 p-3 shadow-card">
      <Link to={`/site/${site.id}`} className="shrink-0 overflow-hidden rounded-xl focus-visible:outline-offset-4">
        <SmartImage
          src={site.image?.url}
          fallbackSrc={site.imageFallback?.url}
          alt={site.image?.caption || site.name}
          category={site.category}
          subtype={site.subtype}
          seed={`saved-${site.id}`}
          className="h-20 w-20 sm:h-24 sm:w-24"
        />
      </Link>

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-semibold leading-snug text-ink">
            <Link to={`/site/${site.id}`} className="hover:text-maroon hover:underline underline-offset-4">
              {site.name}
            </Link>
          </h3>
          <SaveButton siteId={site.id} siteName={site.name} />
        </div>
        <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">
          {site.subtype} · {site.location.district ?? stateOf(site)}
        </p>
        <div className="mt-2">
          <VerificationBadge verification={site.verification} />
        </div>
      </div>
    </li>
  );
}

export default function OfflinePage() {
  const { t, favourites, itineraries, toggleFavourite, removeItinerary, persistenceAvailable } = useAppState();

  const savedSites: HeritageSite[] = [];
  const missingIds: string[] = [];
  for (const id of favourites) {
    const site = getSite(id);
    if (site) savedSites.push(site);
    else missingIds.push(id);
  }

  return (
    <div className="pb-4">
      <section className="border-b border-line/70 bg-parchment/65">
        <div className="container-h py-10 sm:py-14">
          <div className="flex flex-wrap items-center gap-2">
            <p className="eyebrow">{t("nav.offline")}</p>
            <Badge tone="demo" icon="wifiOff">
              Offline storage not implemented
            </Badge>
          </div>
          <h1 className="mt-3 max-w-3xl text-balance font-display text-3xl font-semibold text-maroon sm:text-4xl lg:text-[2.75rem]">
            Saved places and the guide library
          </h1>
          <p className="lede mt-4 max-w-2xl">
            Keep track of places and itineraries in this browser, and preview the guide packs the prototype is
            designed to offer. The guide downloads themselves are not implemented.
          </p>
          <div className="mt-6 max-w-3xl">
            <Notice tone="warn" icon="alert" title="Offline downloads do not work in this prototype">
              This build has no service worker, packaged guide files or download pipeline. The Download controls below
              are disabled on purpose, no progress is simulated, and no guide is stored for offline reading. Saved
              places and itineraries rely on this browser's local storage; they still depend on the app being
              available and are not an offline guide.
            </Notice>
          </div>
        </div>
      </section>

      <div className="container-h space-y-12 py-10 lg:py-14">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="surface p-4">
            <p className="eyebrow">Saved places</p>
            <p className="mt-1 font-display text-2xl font-semibold text-maroon">{favourites.length}</p>
            <p className="mt-0.5 text-xs text-ink-soft">
              {persistenceAvailable ? "Stored in this browser" : "Storage unavailable"}
            </p>
          </div>
          <div className="surface p-4">
            <p className="eyebrow">Saved itineraries</p>
            <p className="mt-1 font-display text-2xl font-semibold text-maroon">{itineraries.length}</p>
            <p className="mt-0.5 text-xs text-ink-soft">
              {persistenceAvailable ? "Stored in this browser" : "Storage unavailable"}
            </p>
          </div>
          <div className="surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="eyebrow">Guide packs</p>
              <Badge tone="demo" icon="wifiOff">
                Not available
              </Badge>
            </div>
            <p className="mt-1 font-display text-2xl font-semibold text-maroon">0 of {guidePacks.length}</p>
            <p className="mt-0.5 text-xs text-ink-soft">Available for offline reading</p>
          </div>
        </div>

        <Notice
          tone={persistenceAvailable ? "ok" : "warn"}
          icon={persistenceAvailable ? "check" : "alert"}
          title={
            persistenceAvailable
              ? "Saved places and itineraries live in this browser's local storage only"
              : "Browser storage is unavailable in this session"
          }
        >
          {persistenceAvailable ? (
            <>
              Nothing is stored on a server. Clearing this site's browser data may remove your saved places and
              itineraries, and they are not shared with another browser or device.
            </>
          ) : (
            <>
              This browser is blocking or refusing local storage, so saved places and itineraries will not survive a
              reload. Nothing is stored on a server.
            </>
          )}
        </Notice>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <section>
            <SectionHeading
              eyebrow={persistenceAvailable ? "Local only" : "Session only"}
              title="Saved places"
              description={
                persistenceAvailable
                  ? "Places you have hearted across the catalogue. Remove one with its heart control; the list is stored in this browser only."
                  : "Places you have hearted across the catalogue. Remove one with its heart control. Local storage is unavailable, so this list will not survive a reload."
              }
              action={
                <Badge tone="neutral" icon="heart">
                  {savedSites.length} {savedSites.length === 1 ? "place" : "places"}
                </Badge>
              }
            />

            <div className="mt-5">
              {savedSites.length === 0 ? (
                <EmptyState
                  icon="heart"
                  title="No saved places yet"
                  description={
                    persistenceAvailable
                      ? "Use the heart control on any heritage card to keep a place here. Saved places are stored in this browser only."
                      : "Use the heart control on any heritage card to keep a place here. Local storage is unavailable, so saves will not survive a reload."
                  }
                  action={
                    <ButtonLink to="/explore" variant="secondary" size="sm" iconLeft="compass">
                      Explore heritage
                    </ButtonLink>
                  }
                />
              ) : (
                <ul className="space-y-3">
                  {savedSites.map((site) => (
                    <SavedPlaceCard key={site.id} site={site} />
                  ))}
                </ul>
              )}

              {missingIds.length > 0 && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-terracotta/25 bg-terracotta/[0.05] px-4 py-3 text-xs leading-relaxed text-ink-soft">
                  <p>
                    {missingIds.length} saved {missingIds.length === 1 ? "reference is" : "references are"} no longer
                    in the catalogue and cannot be shown.
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    iconLeft="close"
                    onClick={() => missingIds.forEach((id) => toggleFavourite(id))}
                  >
                    Remove missing
                  </Button>
                </div>
              )}
            </div>
          </section>

          <section>
            <SectionHeading
              eyebrow={persistenceAvailable ? "Local only" : "Session only"}
              title="Saved itineraries"
              description={
                persistenceAvailable
                  ? "Plans saved from the travel planner. Delete removes the plan from this browser only."
                  : "Plans saved from the travel planner. Local storage is unavailable, so plans will not survive a reload."
              }
              action={
                <Badge tone="neutral" icon="route">
                  {itineraries.length} {itineraries.length === 1 ? "plan" : "plans"}
                </Badge>
              }
            />

            <div className="mt-5">
              {itineraries.length === 0 ? (
                <EmptyState
                  icon="route"
                  title="No saved itineraries yet"
                  description={
                    persistenceAvailable
                      ? "Generate a plan in the travel planner and choose “Save itinerary”. It will appear here, stored in this browser only."
                      : "Generate a plan in the travel planner and choose “Save itinerary”. Local storage is unavailable, so it will not survive a reload."
                  }
                  action={
                    <ButtonLink to="/planner" variant="secondary" size="sm" iconLeft="route">
                      Open the planner
                    </ButtonLink>
                  }
                />
              ) : (
                <ul className="space-y-3">
                  {itineraries.map((itinerary) => (
                    <li key={itinerary.id}>
                      <article className="surface p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-ink">{itinerary.destination}</h3>
                            <p className="mt-0.5 text-xs text-ink-soft">
                              {formatDateRange(itinerary.startDate, itinerary.days)}
                            </p>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            iconLeft="close"
                            onClick={() => removeItinerary(itinerary.id)}
                            aria-label={`Delete saved itinerary to ${itinerary.destination}`}
                          >
                            Delete
                          </Button>
                        </div>

                        <div className="mt-3 flex flex-wrap gap-1.5">
                          <Badge tone="neutral" icon="calendar">
                            {itinerary.days} {itinerary.days === 1 ? "day" : "days"}
                          </Badge>
                          <Badge tone="neutral" icon="landmark">
                            {itinerary.siteIds.length} {itinerary.siteIds.length === 1 ? "site" : "sites"}
                          </Badge>
                          {itinerary.travelParty && (
                            <Badge tone="neutral" icon="users">
                              {itinerary.travelParty}
                            </Badge>
                          )}
                        </div>

                        {itinerary.preferences.length > 0 && (
                          <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-soft">
                            Preferences: {itinerary.preferences.join(", ")}
                          </p>
                        )}
                      </article>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>

        <section>
          <SectionHeading
            eyebrow="Not available offline"
            title="Guide library"
            description="District bundles derived from the Tamil Nadu records in the catalogue. They show the intended shape of a guide pack; none is packaged or downloadable in this build."
            action={
              <Badge tone="demo" icon="wifiOff">
                0 of {guidePacks.length} available offline
              </Badge>
            }
          />

          <div className="mt-5">
            <Notice tone="warn" icon="alert" title="Why every Download button is disabled">
              There is no service worker, no packaged guide file and no download pipeline in this prototype, so a
              download would have nothing to store. Implementing offline guides needs a real download pipeline,
              storage-quota handling and versioning; that work has not been done.
            </Notice>
          </div>

          <ul className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {guidePacks.map((pack, index) => {
              const statusId = `guide-status-${index}`;
              const previewNames = pack.sites.slice(0, 3).map((site) => site.name).join(" · ");
              const remaining = pack.sites.length - 3;

              return (
                <li key={pack.district}>
                  <article className="surface flex h-full flex-col p-5">
                    <div className="flex items-start justify-between gap-3">
                      <span className="grid h-10 w-10 place-items-center rounded-xl bg-sandstone text-maroon">
                        <Icon name="book" size={19} />
                      </span>
                      <Badge tone="neutral">
                        {pack.sites.length} {pack.sites.length === 1 ? "record" : "records"}
                      </Badge>
                    </div>

                    <h3 className="mt-3 font-display text-lg font-semibold leading-snug text-ink">
                      {guideTitle(pack.district)}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-soft">
                      {previewNames}
                      {remaining > 0 ? ` · +${remaining} more` : ""}
                    </p>

                    <div className="mt-4">
                      <p
                        id={statusId}
                        className="flex items-start gap-1.5 text-xs font-semibold text-terracotta-deep"
                      >
                        <Icon name="wifiOff" size={14} className="mt-0.5 shrink-0" />
                        Available for offline reading: not yet
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-ink-soft">
                        Not downloaded — feature not implemented. Guide content is not packaged or cached in this
                        build.
                      </p>
                    </div>

                    <div className="mt-auto pt-4">
                      <Button
                        variant="secondary"
                        size="sm"
                        iconLeft="download"
                        disabled
                        aria-describedby={statusId}
                        className="w-full"
                      >
                        Download
                      </Button>
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>

          <p className="mt-5 text-xs leading-relaxed text-ink-soft">
            Packs are grouped by the district recorded on each Tamil Nadu entry. Records without a recorded district
            are grouped separately; the counts are catalogue counts, not a claim of offline-complete coverage.
          </p>
        </section>
      </div>
    </div>
  );
}

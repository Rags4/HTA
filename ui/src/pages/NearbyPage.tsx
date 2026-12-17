import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Badge, VerificationBadge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { SmartImage } from "@/components/ui/SmartImage";
import { EmptyState, Notice, SectionHeading } from "@/components/ui/States";
import { SaveButton } from "@/components/heritage/SaveButton";
import { NearbyPlacesPanel } from "@/components/heritage/NearbyPlacesPanel";
import { useAppState } from "@/context/AppStateContext";
import {
  CATEGORY_LABELS,
  getSite,
  mappableSites,
  nearbyById,
  stateOf,
  tamilNaduSites,
} from "@/services/heritageService";
import type { HeritageSite } from "@/types/heritage";

const CATEGORY_TONE = {
  tangible: "terracotta",
  intangible: "gold",
  natural: "forest",
} as const;

const tamilNaduMappable = mappableSites.filter((site) => site.location.state === "Tamil Nadu");
const otherMappable = mappableSites.filter((site) => site.location.state !== "Tamil Nadu");

function optionLabel(site: HeritageSite): string {
  return `${site.name} — ${site.location.district ?? stateOf(site)}`;
}

function formatDistanceKm(value: number): string {
  return value < 10 ? value.toFixed(1) : Math.round(value).toLocaleString();
}

function NearbySiteCard({ site, distanceKm }: { site: HeritageSite; distanceKm?: number }) {
  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-line/80 bg-ivory/85 shadow-card transition-all duration-500 ease-heritage hover:-translate-y-1 hover:border-bronze/40 hover:shadow-card-hover">
      <div className="relative">
        <SmartImage
          src={site.image?.url}
          fallbackSrc={site.imageFallback?.url}
          alt={site.image?.caption || site.name}
          category={site.category}
          subtype={site.subtype}
          seed={`nearby-${site.id}`}
          className="aspect-[16/10]"
          imgClassName="transition-transform duration-700 ease-heritage group-hover:scale-[1.045]"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink/40 via-ink/0 to-ink/0" />
        <div className="absolute left-3 top-3">
          <Badge tone={CATEGORY_TONE[site.category]}>{CATEGORY_LABELS[site.category].title}</Badge>
        </div>
        <div className="absolute right-3 top-3">
          <SaveButton siteId={site.id} siteName={site.name} />
        </div>
      </div>

      <div className="flex flex-1 flex-col p-5">
        <h3 className="text-[1.0625rem] font-semibold leading-snug text-ink">
          <Link to={`/site/${site.id}`} className="hover:text-maroon hover:underline underline-offset-4">
            {site.name}
          </Link>
        </h3>
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-ink-soft">
          <Icon name="pin" size={13} className="shrink-0 text-bronze" />
          <span className="truncate">
            {site.location.district ? `${site.location.district} · ` : ""}
            {stateOf(site)}
          </span>
        </p>
        <p className="mt-2 line-clamp-3 flex-1 text-[0.8125rem] leading-relaxed text-ink-soft">{site.summary}</p>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3">
          <VerificationBadge verification={site.verification} />
          {distanceKm !== undefined ? (
            <span
              className="inline-flex items-center gap-1 text-[0.75rem] font-semibold text-maroon"
              title="Straight-line (haversine) distance from the selected origin — not a road distance or travel time"
            >
              <Icon name="route" size={13} />
              {formatDistanceKm(distanceKm)} km straight-line
            </span>
          ) : (
            <span className="text-[0.75rem] text-ink-soft">Distance not calculated</span>
          )}
        </div>
      </div>
    </article>
  );
}

export default function NearbyPage() {
  const { t } = useAppState();

  const [originId, setOriginId] = useState("all");

  const origin = originId === "all" ? undefined : getSite(originId);

  const nearby = useMemo<(HeritageSite & { distanceKm: number })[]>(
    () => (originId === "all" ? [] : nearbyById(originId)),
    [originId],
  );

  const heritageItems: { site: HeritageSite; distanceKm?: number }[] =
    originId === "all"
      ? tamilNaduSites.map((site) => ({ site }))
      : nearby.map((item) => ({ site: item, distanceKm: item.distanceKm }));

  return (
    <div className="pb-4">
      <section className="border-b border-line/70 bg-parchment/65">
        <div className="container-h py-10 sm:py-14">
          <div className="flex flex-wrap items-center gap-2">
            <p className="eyebrow">{t("nav.nearby")}</p>
            <Badge tone="neutral" icon="pin">
              OpenStreetMap places connected
            </Badge>
          </div>
          <h1 className="mt-3 max-w-3xl text-balance font-display text-3xl font-semibold text-maroon sm:text-4xl lg:text-[2.75rem]">
            Nearby heritage and real places
          </h1>
          <p className="lede mt-4 max-w-2xl">
            Pick a catalogue place to see real heritage records within about 90 km, then the places actually mapped
            around it: food, lodging, transport and visitor facilities from OpenStreetMap.
          </p>
          <div className="mt-6 max-w-3xl">
            <Notice tone="warn" icon="alert" title="What is real here — and what is not">
              <ul className="mt-1 space-y-1.5">
                <li>
                  <strong className="font-semibold text-ink">Real:</strong> heritage records from the local catalogue,
                  their stored coordinates, haversine straight-line distances, and the OpenStreetMap places mapped
                  around the selected origin (food, lodging, transport and visitor facilities).
                </li>
                <li>
                  <strong className="font-semibold text-ink">Coverage:</strong> the OSM extract is a rectangle around
                  Tamil Nadu and neighbouring states, node-based only. It is not an administrative boundary and not
                  every place in the region is mapped.
                </li>
                <li>
                  <strong className="font-semibold text-ink">Not connected:</strong> opening hours, tickets,
                  availability, events and live transport timetables. Hours appear only where a mapper recorded them.
                </li>
              </ul>
            </Notice>
          </div>
        </div>
      </section>

      <div className="container-h space-y-14 py-10 lg:py-14">
        <section className="surface p-5 sm:p-7" aria-labelledby="nearby-origin-heading">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-end">
            <div>
              <p className="eyebrow">Choose an origin</p>
              <h2 id="nearby-origin-heading" className="mt-1 font-display text-2xl font-semibold text-ink">
                Where are you starting from?
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                Only catalogue records with stored coordinates can be an origin. Device location is not used and is
                not requested.
              </p>

              <label htmlFor="nearby-origin" className="mt-5 mb-2 block text-sm font-medium text-ink">
                Heritage place
              </label>
              <div className="relative">
                <select
                  id="nearby-origin"
                  value={originId}
                  onChange={(event) => setOriginId(event.target.value)}
                  className="h-12 w-full appearance-none rounded-xl border border-line bg-ivory pl-4 pr-10 text-sm text-ink focus:border-bronze/70 focus:outline-none focus-visible:outline-offset-2"
                >
                  <option value="all">All Tamil Nadu — no origin</option>
                  <optgroup label="Tamil Nadu records with coordinates">
                    {tamilNaduMappable.map((site) => (
                      <option key={site.id} value={site.id}>
                        {optionLabel(site)}
                      </option>
                    ))}
                  </optgroup>
                  {otherMappable.length > 0 && (
                    <optgroup label="Other catalogue records with coordinates">
                      {otherMappable.map((site) => (
                        <option key={site.id} value={site.id}>
                          {optionLabel(site)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-soft">
                  <Icon name="chevronDown" size={15} />
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-line/70 bg-parchment/50 p-4">
              {origin ? (
                <>
                  <p className="eyebrow">Selected origin</p>
                  <p className="mt-1 font-display text-xl font-semibold leading-snug text-ink">{origin.name}</p>
                  <p className="mt-0.5 text-xs text-ink-soft">
                    {origin.location.district ? `${origin.location.district} · ` : ""}
                    {stateOf(origin)}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Badge tone="verified" icon="check">
                      Coordinates in catalogue
                    </Badge>
                    <ButtonLink to={`/site/${origin.id}`} variant="secondary" size="sm" iconRight="arrowRight">
                      View record
                    </ButtonLink>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-ink-soft">
                    Showing up to six closest catalogue records within about 90 km. Distances are straight-line
                    calculations, not road distances or travel times.
                  </p>
                </>
              ) : (
                <>
                  <p className="eyebrow">No origin selected</p>
                  <p className="mt-1 font-display text-xl font-semibold leading-snug text-ink">
                    Browsing all Tamil Nadu
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-ink-soft">
                    Every Tamil Nadu record in the catalogue is listed below. Choose a place above to show records
                    within about 90 km and calculate straight-line distances.
                  </p>
                </>
              )}
            </div>
          </div>
        </section>

        <section aria-label="Nearby heritage sites">
          <SectionHeading
            eyebrow="Real catalogue records"
            title={origin ? `Heritage sites near ${origin.name}` : "Heritage records across Tamil Nadu"}
            description={
              origin
                ? "Up to six closest catalogue records within about 90 km, with straight-line distances from stored coordinates."
                : "Every Tamil Nadu record in the local catalogue. Select an origin to calculate distances."
            }
            action={<Badge tone="neutral" icon="landmark">Heritage records</Badge>}
          />

          {originId !== "all" && heritageItems.length === 0 ? (
            <div className="mt-6">
              <EmptyState
                icon="pin"
                title="No catalogue records within about 90 km"
                description="The local catalogue has no mapped heritage record inside this radius of the selected place. Try another origin or browse all of Tamil Nadu."
                action={
                  <Button variant="secondary" size="sm" onClick={() => setOriginId("all")} iconLeft="map">
                    Show all Tamil Nadu
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {heritageItems.map(({ site, distanceKm }) => (
                <NearbySiteCard key={site.id} site={site} distanceKm={distanceKm} />
              ))}
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs leading-relaxed text-ink-soft">
              {origin
                ? "These records come from the catalogue; distances are calculated locally with the haversine formula."
                : `${tamilNaduSites.length} Tamil Nadu catalogue records, including intangible heritage without a mapped point.`}
            </p>
            <ButtonLink to="/explore" variant="ghost" size="sm" iconRight="arrowRight">
              Open the full explorer
            </ButtonLink>
          </div>
        </section>

        <NearbyPlacesPanel origin={origin} />

        <Notice tone="info" icon="info" title="Places come from OpenStreetMap">
          Food, lodging, transport and visitor-facility entries are real OpenStreetMap nodes served from the
          HTA backend, nearest first with straight-line distances. They are not bookable, and opening hours
          appear only where a mapper recorded them. Data © OpenStreetMap contributors, ODbL.
        </Notice>
      </div>
    </div>
  );
}

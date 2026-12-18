import { Link, useParams } from "react-router-dom";
import type { ReactNode } from "react";
import { Badge, VerificationBadge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { SmartImage } from "@/components/ui/SmartImage";
import { EmptyState, Notice, SectionHeading } from "@/components/ui/States";
import { HeritageCard } from "@/components/heritage/HeritageCard";
import { SaveButton } from "@/components/heritage/SaveButton";
import { CATEGORY_LABELS, getSite, nearbyById, stateOf } from "@/services/heritageService";
import { WeatherCard } from "@/components/heritage/WeatherCard";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-t border-line/70 py-3 first:border-t-0 first:pt-0">
      <dt className="text-[0.6875rem] font-semibold uppercase tracking-[0.13em] text-bronze">{label}</dt>
      <dd className="mt-1 text-[0.875rem] leading-relaxed text-ink">{children}</dd>
    </div>
  );
}

export default function SiteDetailPage() {
  const { siteId } = useParams();
  const site = getSite(siteId);

  if (!site) {
    return (
      <div className="container-h py-20">
        <EmptyState
          icon="pin"
          title="That heritage record was not found"
          description="The link may be out of date, or the record may have been removed from the catalogue."
          action={
            <ButtonLink to="/explore" variant="primary" size="sm" iconRight="arrowRight">
              Back to the explorer
            </ButtonLink>
          }
        />
      </div>
    );
  }

  const nearby = nearbyById(site.id, 120, 3);
  const place = [site.location.district, site.location.state || stateOf(site)].filter(Boolean).join(", ");

  const narrative: { title: string; body?: string }[] = [
    { title: "Historical significance", body: site.history },
    { title: "Architecture and form", body: site.architecture },
    { title: "Cultural importance", body: site.culturalSignificance },
  ].filter((section) => Boolean(section.body) && section.body !== site.summary);

  return (
    <article>
      {/* ---------- Hero ---------- */}
      <div className="relative">
        <SmartImage
          src={site.image?.url}
          fallbackSrc={site.imageFallback?.url}
          alt={site.image?.caption || site.name}
          category={site.category}
          subtype={site.subtype}
          seed={`${site.id}-hero`}
          priority
          className="h-[19rem] w-full sm:h-[24rem] lg:h-[27rem]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-ink/88 via-ink/45 to-ink/10" />

        <div className="container-h absolute inset-x-0 bottom-0 pb-6 sm:pb-9">
          <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-1.5 text-[0.75rem] text-ivory/70">
            <Link to="/" className="hover:text-ivory hover:underline underline-offset-4">
              Home
            </Link>
            <Icon name="chevronRight" size={12} />
            <Link to="/explore" className="hover:text-ivory hover:underline underline-offset-4">
              Explore
            </Link>
            <Icon name="chevronRight" size={12} />
            <span className="text-ivory/90">{site.name}</span>
          </nav>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-line/50 bg-ivory px-3 py-1 text-[0.6875rem] font-semibold uppercase tracking-[0.09em] text-maroon shadow-sm">
              {CATEGORY_LABELS[site.category].title}
            </span>
            <Badge tone="neutral" className="border-white/25 bg-ink/35 text-ivory backdrop-blur-sm">
              {site.subtype}
            </Badge>
          </div>

          <h1 className="mt-3 max-w-4xl text-balance font-display text-[2rem] font-semibold leading-[1.08] text-ivory sm:text-[2.7rem]">
            {site.name}
          </h1>
          <p className="mt-2 flex items-center gap-2 text-[0.875rem] text-ivory/85">
            <Icon name="pin" size={15} className="text-gold" />
            {place}
            {site.location.state && site.location.country && site.location.country !== "India" && <span>· {site.location.country}</span>}
          </p>
        </div>
      </div>

      <div className="container-h py-10 sm:py-12">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1.55fr_1fr] lg:gap-14">
          {/* ---------- Main column ---------- */}
          <div>
            <p className="lede border-l-2 border-gold/60 pl-4 text-[1.0625rem] text-ink">{site.summary}</p>

            {narrative.length > 0 ? (
              <div className="mt-8 space-y-8">
                {narrative.map((section) => (
                  <section key={section.title}>
                    <h2 className="font-display text-xl font-semibold text-ink">{section.title}</h2>
                    <div className="prose-heritage mt-3">
                      {(section.body ?? "").split(/\n+/).map((paragraph, index) => (
                        <p key={index}>{paragraph}</p>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <div className="mt-8">
                <Notice tone="info" icon="info">
                  A longer historical narrative is not yet available for this record. The summary above is all the
                  current dataset provides.
                </Notice>
              </div>
            )}

            {/* Dynasty / period — only when documented */}
            {(site.dynasty || site.period) && (
              <section className="mt-8">
                <h2 className="font-display text-xl font-semibold text-ink">Dynasty and period</h2>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {site.dynasty && (
                    <div className="surface p-4">
                      <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.13em] text-bronze">Dynasty</p>
                      <p className="mt-1 text-[0.9375rem] font-medium text-ink">{site.dynasty}</p>
                    </div>
                  )}
                  {site.period && (
                    <div className="surface p-4">
                      <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.13em] text-bronze">Period</p>
                      <p className="mt-1 text-[0.9375rem] font-medium text-ink">{site.period}</p>
                    </div>
                  )}
                </div>
                <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-soft/90">
                  Shown only where the record documents it. For World Heritage properties the inscription year is
                  listed under key facts instead, because it is not a construction date.
                </p>
              </section>
            )}

            {/* Visitor information */}
            <section className="mt-10">
              <h2 className="font-display text-xl font-semibold text-ink">Visitor information</h2>
              <div className="mt-3 rounded-2xl border border-terracotta/20 bg-terracotta/[0.045] p-5">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 text-terracotta-deep">
                    <Icon name="alert" size={18} />
                  </span>
                  <div>
                    <p className="text-[0.875rem] font-medium text-ink">Practical details are not connected yet</p>
                    <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-soft">
                      {site.visitorInfo?.note ??
                        "Opening hours, ticket prices, accessibility facilities and live conditions are not part of the current dataset."}{" "}
                      HTA will not display estimated-hours or invented ticket prices. Confirm details with the
                      managing authority before travelling.
                    </p>
                    {site.visitorInfo?.bestTime && (
                      <p className="mt-2 text-[0.8125rem] text-ink-soft">
                        <strong className="font-semibold text-ink">Best time: </strong>
                        {site.visitorInfo.bestTime}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* Sources */}
            <section className="mt-10">
              <h2 className="font-display text-xl font-semibold text-ink">Source references</h2>
              <ul className="mt-3 space-y-2">
                {site.sources.map((source) => (
                  <li key={source.url}>
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="group flex items-center justify-between gap-3 rounded-xl border border-line/80 bg-ivory/60 px-4 py-3 text-[0.8125rem] text-ink-soft transition-colors hover:border-bronze/45 hover:text-ink"
                    >
                      <span className="flex items-center gap-2">
                        <Icon name="book" size={15} className="text-bronze" />
                        {source.label}
                      </span>
                      <Icon name="external" size={14} className="shrink-0 text-ink-soft/70 group-hover:text-maroon" />
                    </a>
                  </li>
                ))}
              </ul>
              {site.image?.copyright && (
                <p className="mt-3 text-[0.75rem] leading-relaxed text-ink-soft/85">Image: {site.image.copyright}</p>
              )}
            </section>
          </div>

          {/* ---------- Sidebar ---------- */}
          <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
            <div className="surface p-5">
              <div className="flex flex-wrap gap-2">
                <SaveButton siteId={site.id} siteName={site.name} variant="full" className="flex-1" />
                <ButtonLink
                  to={`/map?site=${site.id}`}
                  variant="secondary"
                  size="md"
                  iconLeft="map"
                  ariaLabel="Show this site on the map"
                >
                  Map
                </ButtonLink>
              </div>
              <p className="mt-3 text-[0.75rem] leading-relaxed text-ink-soft">
                Saved places are stored in this browser only and appear under Offline guides.
              </p>
            </div>

            <div className="surface p-5">
              <h2 className="text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-bronze">Key facts</h2>
              <dl className="mt-3">
                <Fact label="Data provenance">
                  <VerificationBadge verification={site.verification} />
                </Fact>
                <Fact label="Heritage class">{CATEGORY_LABELS[site.category].title}</Fact>
                <Fact label="Type">{site.subtype}</Fact>
                <Fact label="Location">{place}</Fact>
                {site.unesco && (
                  <>
                    <Fact label="UNESCO status">{site.unesco.listType ?? "World Heritage"}</Fact>
                    {site.unesco.inscriptionYear && <Fact label="Inscribed">{site.unesco.inscriptionYear}</Fact>}
                    {site.unesco.criteria && <Fact label="Criteria">{site.unesco.criteria}</Fact>}
                  </>
                )}
                {site.location.point && (
                  <Fact label="Coordinates">
                    <span className="font-mono text-[0.8125rem]">
                      {site.location.point.lat.toFixed(4)}, {site.location.point.lng.toFixed(4)}
                    </span>
                  </Fact>
                )}
              </dl>
            </div>

            {site.location.point && <WeatherCard point={site.location.point} />}

            {nearby.length > 0 && (
              <div className="surface p-5">
                <h2 className="text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-bronze">
                  Nearby heritage
                </h2>
                <ul className="mt-3 space-y-2.5">
                  {nearby.map((item) => (
                    <li key={item.id}>
                      <Link
                        to={`/site/${item.id}`}
                        className="group flex items-center gap-3 rounded-xl p-1.5 transition-colors hover:bg-sandstone/50"
                      >
                        <SmartImage
                          src={item.image?.url}
                          fallbackSrc={item.imageFallback?.url}
                          alt={item.name}
                          category={item.category}
                          subtype={item.subtype}
                          seed={item.id}
                          className="h-11 w-11 shrink-0 rounded-lg"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[0.8125rem] font-medium text-ink">{item.name}</span>
                          <span className="block text-[0.6875rem] text-ink-soft">
                            {Math.round(item.distanceKm)} km away
                          </span>
                        </span>
                        <Icon name="chevronRight" size={14} className="shrink-0 text-ink-soft/70" />
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[0.6875rem] leading-relaxed text-ink-soft/85">
                  Straight-line distances, not road distance.
                </p>
              </div>
            )}
          </aside>
        </div>

        {/* ---------- Related ---------- */}
        {nearby.length > 0 && (
          <section className="mt-16">
            <SectionHeading
              eyebrow="Keep exploring"
              title="Nearby attractions"
              action={
                <ButtonLink to="/explore" variant="secondary" size="sm" iconRight="arrowRight">
                  Browse all
                </ButtonLink>
              }
            />
            <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {nearby.map((item) => (
                <HeritageCard key={item.id} site={item} compact />
              ))}
            </div>
          </section>
        )}

        <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-line/80 pt-6">
          <Link
            to="/explore"
            className="inline-flex items-center gap-2 text-[0.8125rem] font-medium text-maroon hover:underline underline-offset-4"
          >
            <Icon name="arrowRight" size={15} className="rotate-180" />
            Back to the heritage explorer
          </Link>
          <ButtonLink to="/planner" variant="primary" size="sm" iconLeft="route">
            Add to a trip plan
          </ButtonLink>
        </div>
      </div>
    </article>
  );
}

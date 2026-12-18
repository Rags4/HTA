import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { SmartImage } from "@/components/ui/SmartImage";
import { SectionHeading, Notice } from "@/components/ui/States";
import { HeritageGrid } from "@/components/heritage/HeritageCard";
import { MobileHeritageList } from "@/components/heritage/MobileHeritageCard";
import { useCompactViewport } from "@/hooks/useMediaQuery";
import { useAppState } from "@/context/AppStateContext";
import {
  CATEGORY_LABELS,
  catalogueStats,
  featuredSites,
  getSite,
  nearbySites,
  sitesInClass,
} from "@/services/heritageService";
import { demoExperiences, EXPERIENCE_LABELS } from "@/data/experiences";
import type { HeritageClass } from "@/types/heritage";

const classCards: { key: HeritageClass; icon: "landmark" | "spark" | "leaf"; tone: string }[] = [
  { key: "tangible", icon: "landmark", tone: "from-terracotta/12 to-sandstone/40" },
  { key: "intangible", icon: "spark", tone: "from-gold/15 to-sandstone/40" },
  { key: "natural", icon: "leaf", tone: "from-forest/12 to-sandstone/40" },
];

/** Reference point used by the "nearby" strip on the home page. */
const HOME_ORIGIN = { lat: 10.7828, lng: 79.1318 }; // Thanjavur

export default function HomePage() {
  const { t } = useAppState();
  const navigate = useNavigate();
  const compact = useCompactViewport();
  const [query, setQuery] = useState("");

  const nearby = nearbySites(HOME_ORIGIN, { radiusKm: 120, limit: 4 });
  const experiences = demoExperiences.filter((item) =>
    ["festival", "craft", "food", "performance"].includes(item.kind),
  ).slice(0, 6);

  const heroPrimary = getSite("tn-brihadisvara-thanjavur");
  const heroSecondary = getSite("tn-meenakshi-madurai");

  return (
    <>
      {/* ---------------- Hero ---------------- */}
      <section className="relative overflow-hidden">
        <div className="container-h relative z-10 pb-6 pt-12 sm:pt-16 lg:pb-16 lg:pt-20">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14">
            <div className="animate-fade-up">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="gold" icon="spark">
                  Heritage Tourism Assistant
                </Badge>
                <Badge tone="neutral" className="bg-ivory/70">
                  Prototype · UI phase
                </Badge>
              </div>

              <h1 className="mt-5 text-balance font-display text-[2.35rem] font-semibold leading-[1.05] tracking-[-0.02em] text-ink sm:text-[3.1rem] lg:text-[3.5rem]">
                {t("home.heroTitle")}
              </h1>
              <p className="mt-4 max-w-xl text-[1.0625rem] leading-relaxed text-ink-soft">
                {t("home.heroSubtitle")} Explore UNESCO records from around the world and curated Tamil Nadu entries, understand
                what makes each place significant, and shape a visit around what you care about.
              </p>

              <form
                className="mt-7 max-w-xl"
                onSubmit={(event) => {
                  event.preventDefault();
                  const trimmed = query.trim();
                  navigate(trimmed ? `/explore?q=${encodeURIComponent(trimmed)}` : "/explore");
                }}
                role="search"
              >
                <div className="relative">
                  <label htmlFor="hero-search" className="sr-only">
                    Search heritage sites, temples, forts or traditions
                  </label>
                  <span className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-bronze">
                    <Icon name="search" size={20} />
                  </span>
                  <input
                    id="hero-search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Try “Chola temples”, “Madurai”…"
                    className="h-14 w-full rounded-full border border-line bg-ivory/95 pr-[4.75rem] text-[0.9375rem] text-ink shadow-card placeholder:text-ink-soft/65 focus:border-bronze/70 focus:outline-none focus-visible:outline-offset-2 sm:pr-36 sm:pl-14"
                    style={{ paddingLeft: "3.25rem" }}
                  />
                  <div className="absolute right-1.5 top-1/2 -translate-y-1/2">
                    <Button
                      type="submit"
                      size="md"
                      iconRight="arrowRight"
                      className="h-11 px-4 sm:px-5"
                      aria-label="Search heritage sites"
                    >
                      <span className="hidden sm:inline">Search</span>
                    </Button>
                  </div>
                </div>
              </form>

              <div className="mt-5 flex flex-wrap items-center gap-2">
                <span className="text-[0.75rem] font-medium text-ink-soft/85">Popular:</span>
                {["Thanjavur", "Mahabalipuram", "Madurai", "Living crafts"].map((suggestion) => (
                  <Link
                    key={suggestion}
                    to={`/explore?q=${encodeURIComponent(suggestion)}`}
                    className="rounded-full border border-line/90 bg-ivory/60 px-3 py-1.5 text-[0.75rem] font-medium text-ink-soft transition-colors hover:border-bronze/50 hover:text-maroon"
                  >
                    {suggestion}
                  </Link>
                ))}
              </div>

              <dl className="mt-8 grid max-w-lg grid-cols-1 gap-3 border-t border-line/70 pt-6 sm:grid-cols-3">
                {[
                  { label: "Heritage records", value: catalogueStats.total },
                  { label: "Tamil Nadu entries", value: catalogueStats.tamilNadu },
                  { label: "Dataset-verified", value: catalogueStats.verified },
                ].map((stat) => (
                  <div key={stat.label} className="min-w-0">
                    <dt className="text-[0.6875rem] font-semibold uppercase leading-tight tracking-[0.13em] text-bronze">
                      {stat.label}
                    </dt>
                    <dd className="mt-1 font-display text-2xl font-semibold text-maroon">{stat.value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Image composition */}
            <div className="relative hidden lg:block">
              <div className="pattern-heritage absolute -inset-6 rounded-xl3 opacity-60" aria-hidden="true" />
              <div className="relative grid grid-cols-5 grid-rows-6 gap-3">
                <figure className="col-span-3 row-span-6 overflow-hidden rounded-xl2 border border-line/70 shadow-lift">
                  <SmartImage
                    src={heroPrimary?.image?.url}
                    alt={heroPrimary?.name ?? "Heritage site"}
                    category="tangible"
                    subtype="Temple"
                    seed="hero-primary"
                    priority
                    className="h-full min-h-[26rem] w-full"
                  />
                </figure>
                <figure className="col-span-2 row-span-3 overflow-hidden rounded-xl2 border border-line/70 shadow-card">
                  <SmartImage
                    src={heroSecondary?.image?.url}
                    alt={heroSecondary?.name ?? "Heritage site"}
                    category="tangible"
                    subtype="Temple"
                    seed="hero-secondary"
                    priority
                    className="h-full min-h-[12.5rem] w-full"
                  />
                </figure>
                <div className="col-span-2 row-span-3 flex flex-col justify-between overflow-hidden rounded-xl2 border border-line/70 bg-maroon p-5 text-ivory shadow-card">
                  <Icon name="compass" size={22} className="text-gold" />
                  <div>
                    <p className="font-display text-lg leading-tight">Five World Heritage properties</p>
                    <p className="mt-1.5 text-[0.75rem] leading-relaxed text-ivory/75">
                      Tamil Nadu holds a share of India's UNESCO-listed heritage — from Chola temples to the Nilgiri
                      railway and the Western Ghats.
                    </p>
                    <Link
                      to="/explore?place=Tamil+Nadu&verified=1"
                      className="mt-3 inline-flex items-center gap-1 text-[0.75rem] font-semibold text-gold hover:underline underline-offset-4"
                    >
                      Browse the list <Icon name="arrowRight" size={13} />
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- Category entry ---------------- */}
      <section className="container-h py-14">
        <SectionHeading
          eyebrow="Three ways to look"
          title="Tangible, intangible and natural"
          description="Heritage is not only monuments. HTA separates what you can walk through, what is carried by people, and what the landscape itself preserves."
        />
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {classCards.map((card) => {
            const meta = CATEGORY_LABELS[card.key];
            const count = sitesInClass(card.key).length;
            return (
              <Link
                key={card.key}
                to={`/explore?category=${card.key}`}
                className={`group relative overflow-hidden rounded-2xl border border-line/80 bg-gradient-to-br ${card.tone} p-6 shadow-card transition-all duration-500 ease-heritage hover:-translate-y-1 hover:border-bronze/45 hover:shadow-card-hover`}
              >
                <span className="grid h-11 w-11 place-items-center rounded-xl border border-line/80 bg-ivory/80 text-maroon">
                  <Icon name={card.icon} size={20} />
                </span>
                <h3 className="mt-4 font-display text-xl font-semibold text-ink">{meta.title}</h3>
                <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink-soft">{meta.blurb}</p>
                <div className="mt-5 flex items-center justify-between">
                  <span className="text-[0.75rem] font-semibold text-bronze">{count} records</span>
                  <span className="grid h-8 w-8 place-items-center rounded-full border border-line/80 bg-ivory/70 text-maroon transition-transform duration-300 group-hover:translate-x-1">
                    <Icon name="arrowRight" size={15} />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* ---------------- Featured ---------------- */}
      <section className="container-h py-6">
        <SectionHeading
          eyebrow="Highlights"
          title="Featured heritage sites"
          description="A starting selection spanning Chola architecture, Pallava rock-cut monuments, living crafts and coastal landscapes."
          action={
            <ButtonLink to="/explore" variant="secondary" size="sm" iconRight="arrowRight">
              See all {catalogueStats.total}
            </ButtonLink>
          }
        />
        <div className="mt-8">
          {compact ? <MobileHeritageList sites={featuredSites} /> : <HeritageGrid sites={featuredSites} />}
        </div>
      </section>

      {/* ---------------- Nearby ---------------- */}
      <section className="container-h py-14">
        <div className="overflow-hidden rounded-xl3 border border-line/80 bg-parchment/60">
          <div className="grid grid-cols-1 gap-0 lg:grid-cols-[0.9fr_1.1fr]">
            <div className="p-7 sm:p-9">
              <p className="eyebrow">Around Thanjavur</p>
              <h2 className="mt-2 font-display text-2xl font-semibold text-ink">Nearby heritage, measured in kilometres</h2>
              <p className="mt-2.5 text-[0.9375rem] leading-relaxed text-ink-soft">
                Distances are straight-line calculations from the reference point, not road distance or travel time.
                Open the map to explore the same records geographically.
              </p>
              <ul className="mt-6 space-y-3">
                {nearby.map((site) => (
                  <li key={site.id}>
                    <Link
                      to={`/site/${site.id}`}
                      className="group flex items-center gap-3 rounded-xl border border-line/70 bg-ivory/70 p-3 transition-colors hover:border-bronze/45 hover:bg-ivory"
                    >
                      <SmartImage
                        src={site.image?.url}
                        fallbackSrc={site.imageFallback?.url}
                        alt={site.name}
                        category={site.category}
                        subtype={site.subtype}
                        seed={site.id}
                        className="h-14 w-14 shrink-0 rounded-lg"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-ink">{site.name}</span>
                        <span className="block text-[0.75rem] text-ink-soft">
                          {Math.round(site.distanceKm)} km · {site.subtype}
                        </span>
                      </span>
                      <Icon name="chevronRight" size={15} className="shrink-0 text-ink-soft group-hover:text-maroon" />
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="mt-6 flex flex-wrap gap-2">
                <ButtonLink to="/map" variant="primary" size="sm" iconLeft="map">
                  Open the map
                </ButtonLink>
                <ButtonLink to="/nearby" variant="secondary" size="sm" iconRight="arrowRight">
                  Nearby & experiences
                </ButtonLink>
              </div>
            </div>
            <div className="relative min-h-[18rem] border-t border-line/70 lg:border-l lg:border-t-0">
              <div className="pattern-heritage absolute inset-0" aria-hidden="true" />
              <div className="relative grid h-full grid-cols-2 gap-3 p-4 sm:p-6">
                {nearby.slice(0, 4).map((site) => (
                  <figure
                    key={site.id}
                    className="overflow-hidden rounded-xl border border-line/70 shadow-card"
                  >
                    <SmartImage
                      src={site.image?.url}
                      fallbackSrc={site.imageFallback?.url}
                      alt={site.name}
                      category={site.category}
                      subtype={site.subtype}
                      seed={`${site.id}-tile`}
                      className="h-full min-h-[8rem] w-full"
                    />
                  </figure>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- Experiences ---------------- */}
      <section className="container-h py-8">
        <SectionHeading
          eyebrow="Living culture"
          title="Popular cultural experiences"
          description="Festivals, food and craft traditions that give the monuments their context."
          action={
            <ButtonLink to="/nearby" variant="secondary" size="sm" iconRight="arrowRight">
              More experiences
            </ButtonLink>
          }
        />
        <div className="mt-4">
          <Notice tone="warn" icon="info">
            These experiences are <strong>demo content</strong> for UI review. No live event, museum, restaurant or
            ticketing feed is connected, and seasonal notes describe long-standing annual patterns rather than a dated
            event listing.
          </Notice>
        </div>
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {experiences.map((experience) => (
            <article key={experience.id} className="surface flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <Badge tone="demo">{EXPERIENCE_LABELS[experience.kind]}</Badge>
                <span className="text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-bronze">
                  {experience.district}
                </span>
              </div>
              <h3 className="mt-3 font-display text-lg font-semibold leading-snug text-ink">{experience.title}</h3>
              <p className="mt-2 flex-1 text-[0.8125rem] leading-relaxed text-ink-soft">{experience.summary}</p>
              {experience.season && (
                <p className="mt-3 flex items-center gap-1.5 text-[0.75rem] text-ink-soft/90">
                  <Icon name="calendar" size={13} className="text-bronze" />
                  {experience.season}
                </p>
              )}
            </article>
          ))}
        </div>
      </section>

      {/* ---------------- Assistant ---------------- */}
      <section className="container-h py-14">
        <div className="relative overflow-hidden rounded-xl3 bg-maroon px-7 py-10 text-ivory shadow-lift sm:px-10 sm:py-12">
          <div className="pattern-heritage absolute inset-0 opacity-[0.18]" aria-hidden="true" />
          <div className="relative grid grid-cols-1 gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
            <div>
              <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.2em] text-gold">AI tourism assistant</p>
              <h2 className="mt-3 text-balance font-display text-[1.9rem] font-semibold leading-tight sm:text-[2.35rem]">
                Ask about a temple, a dynasty or a day in Madurai.
              </h2>
              <p className="mt-3 max-w-xl text-[0.9375rem] leading-relaxed text-ivory/78">
                The assistant retrieves UNESCO passages and, when the HTA backend is running, returns a grounded
                answer with citations and its retrieved sources. Without the backend it falls back to a clearly
                labelled catalogue lookup. Speech recognition and voice output are not connected.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <ButtonLink to="/assistant" variant="inverse" size="md" iconLeft="spark">
                  {t("home.ctaAssistant")}
                </ButtonLink>
                <ButtonLink
                  to="/offline"
                  variant="ghost"
                  size="md"
                  className="text-ivory hover:bg-ivory/10"
                  iconLeft="download"
                >
                  Offline guides
                </ButtonLink>
              </div>
            </div>
            <ul className="grid gap-2.5">
              {[
                "Which Chola temples can I see near Thanjavur?",
                "What makes Mahabalipuram significant?",
                "Explain Bharatanatyam in simple terms",
                "Which sites are natural heritage?",
              ].map((question) => (
                <li key={question}>
                  <Link
                    to={`/assistant?q=${encodeURIComponent(question)}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-ivory/15 bg-ivory/[0.06] px-4 py-3 text-[0.8125rem] text-ivory/90 transition-colors hover:bg-ivory/[0.12]"
                  >
                    <span>{question}</span>
                    <Icon name="arrowRight" size={15} className="shrink-0 text-gold" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </>
  );
}

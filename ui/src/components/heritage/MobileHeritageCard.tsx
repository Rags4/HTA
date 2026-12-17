import { Link } from "react-router-dom";
import { Icon } from "@/components/ui/Icon";
import { SmartImage } from "@/components/ui/SmartImage";
import { SaveButton } from "@/components/heritage/SaveButton";
import { stateOf } from "@/services/heritageService";
import type { HeritageSite } from "@/types/heritage";

/**
 * Phone / tablet card.
 *
 * Follows the mobile reference: a full-bleed photograph, a compact title block
 * and two thumb-reach actions. Wording stays honest — the primary action opens
 * the map view of the site, and the secondary adds it to the trip planner,
 * because neither turn-by-turn routing nor booking is connected.
 */
export function MobileHeritageCard({ site, priority = false }: { site: HeritageSite; priority?: boolean }) {
  const place = site.location.district ?? stateOf(site);

  return (
    <article className="group overflow-hidden rounded-2xl border border-line/80 bg-ivory shadow-card">
      <div className="relative">
        <Link to={`/site/${site.id}`} aria-label={`Open ${site.name}`} className="block">
          <SmartImage
            src={site.image?.url}
            fallbackSrc={site.imageFallback?.url}
            alt={site.image?.caption || site.name}
            category={site.category}
            subtype={site.subtype}
            seed={site.id}
            priority={priority}
            className="aspect-[16/9] w-full"
            imgClassName="transition-transform duration-500 ease-heritage group-hover:scale-[1.03]"
          />
        </Link>
        <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between">
          <span className="rounded-full border border-line/60 bg-ivory/95 px-2.5 py-1 text-[0.625rem] font-semibold uppercase tracking-[0.08em] text-maroon shadow-sm backdrop-blur-sm">
            {site.category}
          </span>
          <span className="pointer-events-auto">
            <SaveButton siteId={site.id} siteName={site.name} />
          </span>
        </div>
      </div>

      <div className="p-4">
        <h3 className="text-[0.9375rem] font-semibold leading-snug text-ink">
          <Link to={`/site/${site.id}`}>{site.name}</Link>
        </h3>
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[0.6875rem] font-medium text-ink-soft">
          <Icon name="pin" size={12} className="text-bronze" />
          {place}
          <span className="text-ink-soft/50">·</span>
          <span>{site.subtype}</span>
          {site.unesco && (
            <>
              <span className="text-ink-soft/50">·</span>
              <span className="text-maroon/80">UNESCO</span>
            </>
          )}
        </p>
        <p className="mt-2 line-clamp-2 text-[0.8125rem] leading-relaxed text-ink-soft">{site.summary}</p>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <Link
            to={`/map?site=${site.id}`}
            className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-maroon text-[0.75rem] font-semibold text-ivory transition-colors hover:bg-terracotta-deep"
          >
            <Icon name="map" size={14} />
            View on map
          </Link>
          <Link
            to="/planner"
            className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-bronze/45 bg-ivory text-[0.75rem] font-semibold text-maroon transition-colors hover:border-bronze hover:bg-white"
          >
            <Icon name="route" size={14} />
            Add to plan
          </Link>
        </div>
      </div>
    </article>
  );
}

export function MobileHeritageList({ sites }: { sites: HeritageSite[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {sites.map((site, index) => (
        <MobileHeritageCard key={site.id} site={site} priority={index < 2} />
      ))}
    </div>
  );
}

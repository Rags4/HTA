import { Link } from "react-router-dom";
import { Badge, VerificationBadge } from "@/components/ui/Badge";
import { Icon } from "@/components/ui/Icon";
import { SmartImage } from "@/components/ui/SmartImage";
import { SaveButton } from "@/components/heritage/SaveButton";
import { useAppState } from "@/context/AppStateContext";
import { stateOf } from "@/services/heritageService";
import type { HeritageSite } from "@/types/heritage";

const categoryTone = {
  tangible: "terracotta",
  intangible: "gold",
  natural: "forest",
} as const;

const categoryIcon = {
  tangible: "landmark",
  intangible: "spark",
  natural: "leaf",
} as const;

export function HeritageCard({
  site,
  compact = false,
  priority = false,
}: {
  site: HeritageSite;
  compact?: boolean;
  priority?: boolean;
}) {
  const { t } = useAppState();
  const place = site.location.district ?? stateOf(site);

  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-line/80 bg-ivory/85 shadow-card transition-all duration-500 ease-heritage hover:-translate-y-1 hover:border-bronze/40 hover:shadow-card-hover">
      <div className="relative">
        <SmartImage
          src={site.image?.url}
          fallbackSrc={site.imageFallback?.url}
          alt={site.image?.caption || site.name}
          category={site.category}
          subtype={site.subtype}
          seed={site.id}
          priority={priority}
          className={compact ? "aspect-[16/10]" : "aspect-[4/3]"}
          imgClassName="transition-transform duration-700 ease-heritage group-hover:scale-[1.045]"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink/45 via-ink/0 to-ink/0 opacity-80" />
        <div className="absolute left-3 top-3 flex flex-wrap gap-2">
          <Badge tone={categoryTone[site.category]} icon={categoryIcon[site.category]}>
            {site.category}
          </Badge>
          {site.unesco && <Badge tone="neutral" className="bg-ivory/90">UNESCO</Badge>}
        </div>
        <div className="absolute right-3 top-3">
          <SaveButton siteId={site.id} siteName={site.name} />
        </div>
        <p className="absolute bottom-3 left-4 right-4 flex items-center gap-1.5 text-[0.75rem] font-medium text-ivory/95">
          <Icon name="pin" size={13} />
          {place}
          <span className="text-ivory/60">·</span>
          <span className="truncate">{site.subtype}</span>
        </p>
      </div>

      <div className="flex flex-1 flex-col p-5">
        <h3 className="text-[1.0625rem] font-semibold leading-snug text-ink">
          <Link to={`/site/${site.id}`} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-offset-4">
            {site.name}
          </Link>
        </h3>
        <p className="mt-2 line-clamp-3 flex-1 text-[0.8125rem] leading-relaxed text-ink-soft">{site.summary}</p>

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-line/70 pt-3.5">
          <VerificationBadge verification={site.verification} />
          <span className="flex items-center gap-1 text-[0.75rem] font-semibold text-maroon transition-colors group-hover:text-terracotta-deep">
            {t("common.viewDetails")}
            <Icon name="arrowRight" size={14} />
          </span>
        </div>
      </div>
    </article>
  );
}

export function HeritageGrid({
  sites,
  compact = false,
}: {
  sites: HeritageSite[];
  compact?: boolean;
}) {
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {sites.map((site, index) => (
        <HeritageCard key={site.id} site={site} compact={compact} priority={index < 3} />
      ))}
    </div>
  );
}

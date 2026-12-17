import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { HeritageGrid } from "@/components/heritage/HeritageCard";
import { SectionHeading } from "@/components/ui/States";
import { useAppState } from "@/context/AppStateContext";
import { featuredSites } from "@/services/heritageService";

const suggestions = featuredSites.slice(0, 3);

export default function NotFoundPage() {
  const { t } = useAppState();

  return (
    <div className="pb-4">
      <section className="relative overflow-hidden border-b border-line/70 bg-parchment/65">
        <div className="pattern-heritage pointer-events-none absolute inset-0 opacity-50" aria-hidden="true" />
        <div className="container-h relative py-16 sm:py-24">
          <div className="mx-auto max-w-3xl text-center">
            <p
              aria-hidden="true"
              className="font-display text-[6rem] font-semibold leading-none text-sandstone-deep sm:text-[8rem]"
            >
              404
            </p>
            <span
              aria-hidden="true"
              className="mx-auto mt-3 grid h-14 w-14 place-items-center rounded-full border border-bronze/30 bg-ivory text-maroon shadow-card"
            >
              <Icon name="compass" size={26} />
            </span>
            <p className="eyebrow mt-6">Page not found</p>
            <h1 className="mt-2 text-balance font-display text-3xl font-semibold text-maroon sm:text-4xl">
              This path leads off the heritage map
            </h1>
            <p className="mx-auto mt-4 max-w-xl text-[0.9375rem] leading-relaxed text-ink-soft">
              The address you followed is not part of this prototype, or the link may be out of date. No heritage
              record exists at this path.
            </p>

            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <ButtonLink to="/" iconLeft="home">
                {t("nav.home")}
              </ButtonLink>
              <ButtonLink to="/explore" variant="secondary" iconLeft="compass">
                {t("nav.explore")}
              </ButtonLink>
            </div>

            <p className="mt-5 text-xs leading-relaxed text-ink-soft">
              Or search from the Explore page for a temple, fort, living tradition or district.
            </p>
          </div>
        </div>
      </section>

      <section className="container-h py-14" aria-label="Featured heritage sites">
        <SectionHeading
          eyebrow="A place to start"
          title="Featured heritage records"
          description="Three records from the local catalogue, in case you were looking for somewhere specific."
        />
        <div className="mt-8">
          <HeritageGrid sites={suggestions} compact />
        </div>
      </section>
    </div>
  );
}

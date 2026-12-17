import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Button } from "@/components/ui/Button";

export function SectionHeading({
  eyebrow,
  title,
  description,
  action,
  className = "",
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between ${className}`}>
      <div className="max-w-2xl">
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h2 className="text-balance text-2xl font-semibold text-ink sm:text-[1.75rem]">{title}</h2>
        {description && <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-soft">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function EmptyState({
  icon = "search",
  title,
  description,
  action,
}: {
  icon?: IconName;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="surface flex flex-col items-center gap-3 px-6 py-14 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-full border border-line bg-sandstone/60 text-bronze">
        <Icon name={icon} size={24} />
      </span>
      <h3 className="mt-1 text-lg font-semibold text-ink">{title}</h3>
      {description && <p className="max-w-md text-sm leading-relaxed text-ink-soft">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong",
  description,
  onRetry,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-terracotta/25 bg-terracotta/[0.05] px-6 py-12 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-full border border-terracotta/30 bg-terracotta/10 text-terracotta-deep">
        <Icon name="alert" size={24} />
      </span>
      <h3 className="text-lg font-semibold text-ink">{title}</h3>
      {description && <p className="max-w-md text-sm leading-relaxed text-ink-soft">{description}</p>}
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry} iconLeft="arrowRight">
          Try again
        </Button>
      )}
    </div>
  );
}

export function CardSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="surface overflow-hidden">
          <div className="skeleton h-48 w-full rounded-none" />
          <div className="space-y-3 p-5">
            <div className="skeleton h-3 w-24" />
            <div className="skeleton h-5 w-3/4" />
            <div className="skeleton h-3 w-full" />
            <div className="skeleton h-3 w-5/6" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Inline notice used for honest "not connected yet" messaging. */
export function Notice({
  tone = "info",
  icon = "info",
  title,
  children,
}: {
  tone?: "info" | "warn" | "ok";
  icon?: IconName;
  title?: string;
  children: ReactNode;
}) {
  const tones = {
    info: "border-bronze/25 bg-sandstone/45 text-ink-soft",
    warn: "border-terracotta/25 bg-terracotta/[0.055] text-ink",
    ok: "border-forest/25 bg-forest/[0.055] text-ink",
  } as const;

  return (
    <div className={`flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-[0.8125rem] leading-relaxed ${tones[tone]}`}>
      <span className="mt-0.5 shrink-0 text-bronze">
        <Icon name={icon} size={17} />
      </span>
      <div>
        {title && <p className="mb-0.5 font-semibold text-ink">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}

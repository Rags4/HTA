import { CATEGORY_LABELS } from "@/services/heritageService";
import type { HeritageClass } from "@/types/heritage";

export type CategoryFilter = HeritageClass | "all";

const options: { value: CategoryFilter; label: string }[] = [
  { value: "all", label: "All heritage" },
  { value: "tangible", label: CATEGORY_LABELS.tangible.title },
  { value: "intangible", label: CATEGORY_LABELS.intangible.title },
  { value: "natural", label: CATEGORY_LABELS.natural.title },
];

export function CategoryTabs({
  value,
  onChange,
  counts,
  className = "",
}: {
  value: CategoryFilter;
  onChange: (value: CategoryFilter) => void;
  counts?: Partial<Record<CategoryFilter, number>>;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Filter by heritage category"
      className={`flex flex-wrap items-center gap-1.5 rounded-full border border-line/80 bg-ivory/70 p-1.5 ${className}`}
    >
      {options.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[0.8125rem] font-medium transition-all duration-300 ${
              active
                ? "bg-maroon text-ivory shadow-[0_8px_18px_-12px_rgb(94_31_39/0.9)]"
                : "text-ink-soft hover:bg-sandstone/70 hover:text-ink"
            }`}
          >
            {option.label}
            {counts?.[option.value] !== undefined && (
              <span
                className={`rounded-full px-1.5 text-[0.6875rem] font-semibold ${
                  active ? "bg-ivory/20 text-ivory" : "bg-sandstone text-ink-soft"
                }`}
              >
                {counts[option.value]}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

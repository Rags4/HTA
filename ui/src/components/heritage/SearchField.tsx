import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";

/** Debounced search field with a clear affordance and keyboard shortcut. */
export function SearchField({
  value,
  onChange,
  placeholder = "Search heritage sites…",
  label = "Search heritage sites",
  size = "md",
  autoFocus = false,
  id = "hta-search",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  size?: "md" | "lg";
  autoFocus?: boolean;
  id?: string;
}) {
  const [local, setLocal] = useState(value);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    setLocal(value);
  }, [value]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const commit = (next: string) => {
    setLocal(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => onChange(next), 220);
  };

  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-bronze">
        <Icon name="search" size={size === "lg" ? 20 : 17} />
      </span>
      <input
        id={id}
        type="search"
        value={local}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onChange={(event) => commit(event.target.value)}
        className={`w-full rounded-full border border-line bg-ivory/95 pl-11 pr-11 text-ink shadow-card placeholder:text-ink-soft/70 focus:border-bronze/70 focus:outline-none focus-visible:outline-offset-2 ${
          size === "lg" ? "h-14 pr-14 text-[0.9375rem]" : "h-11 text-sm"
        }`}
      />
      {local && (
        <button
          type="button"
          onClick={() => commit("")}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-ink-soft transition-colors hover:bg-sandstone hover:text-ink"
        >
          <Icon name="close" size={15} />
        </button>
      )}
    </div>
  );
}

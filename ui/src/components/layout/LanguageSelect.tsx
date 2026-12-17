import { useEffect, useId, useRef, useState } from "react";
import { languages } from "@/i18n/languages";
import { useAppState } from "@/context/AppStateContext";
import { Icon } from "@/components/ui/Icon";

/**
 * Language selector.
 *
 * A native <select> is used deliberately: it is keyboard operable, screen
 * reader friendly and works on every mobile browser without a custom popover.
 */
export function LanguageSelect({ compact = false }: { compact?: boolean }) {
  const { language, setLanguage } = useAppState();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const current = languages.find((item) => item.code === language) ?? languages[0];

  return (
    <div ref={wrapperRef} className="relative">
      <label htmlFor={id} className="sr-only">
        Interface language
      </label>
      <select
        id={id}
        value={language}
        onChange={(event) => {
          setLanguage(event.target.value);
          setOpen(false);
        }}
        className={`h-10 cursor-pointer appearance-none rounded-full border border-line bg-ivory/80 pl-9 pr-8 text-[0.8125rem] font-medium text-ink transition-colors hover:border-bronze/60 focus-visible:outline-offset-2 ${
          compact ? "w-full" : "w-[8.5rem]"
        }`}
      >
        {languages.map((item) => (
          <option key={item.code} value={item.code}>
            {compact ? `${item.label} · ${item.englishLabel}` : item.label}
          </option>
        ))}
      </select>
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-bronze">
        <Icon name="globe" size={16} />
      </span>
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-soft">
        <Icon name="chevronDown" size={14} />
      </span>
      <span className="sr-only" aria-live="polite">
        Language set to {current.englishLabel}
      </span>
    </div>
  );
}

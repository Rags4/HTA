import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";

type Tone = "verified" | "curated" | "demo" | "neutral" | "gold" | "forest" | "terracotta";

const tones: Record<Tone, string> = {
  verified: "border-forest/25 bg-forest/10 text-forest",
  curated: "border-gold/50 bg-gold/15 text-[#7a5a12]",
  demo: "border-terracotta/25 bg-terracotta/10 text-terracotta-deep",
  neutral: "border-line bg-sandstone/60 text-ink-soft",
  gold: "border-gold/45 bg-gold/12 text-[#7a5a12]",
  forest: "border-forest/25 bg-forest/10 text-forest",
  terracotta: "border-terracotta/25 bg-terracotta/10 text-terracotta-deep",
};

interface BadgeProps {
  tone?: Tone;
  icon?: IconName;
  children: ReactNode;
  className?: string;
  title?: string;
}

export function Badge({ tone = "neutral", icon, children, className = "", title }: BadgeProps) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.6875rem] font-semibold uppercase tracking-[0.09em] ${tones[tone]} ${className}`}
    >
      {icon && <Icon name={icon} size={12} strokeWidth={2.1} />}
      {children}
    </span>
  );
}

/**
 * Verification badge — the honesty contract of the prototype.
 * Verified = straight from the project UNESCO datasets.
 * Curated   = hand-authored, pending review against the RAG corpus.
 * Demo      = placeholder content, no data source at all.
 */
export function VerificationBadge({ verification }: { verification: "verified" | "curated" | "demo" }) {
  if (verification === "verified") {
    return (
      <Badge tone="verified" icon="check" title="Straight from the project's UNESCO dataset (WHC001 / ICH001)">
        Verified data
      </Badge>
    );
  }
  if (verification === "curated") {
    return (
      <Badge
        tone="curated"
        icon="book"
        title="Hand-authored from public references — not yet reviewed against the HTA RAG corpus"
      >
        Curated
      </Badge>
    );
  }
  return (
    <Badge tone="demo" icon="info" title="Placeholder content for UI demonstration — no live data source">
      Demo
    </Badge>
  );
}

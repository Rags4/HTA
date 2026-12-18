import { useEffect, useState } from "react";
import { responsiveImage } from "@/services/responsiveImage";
import { HeritageArt } from "@/components/ui/HeritageArt";
import type { HeritageClass } from "@/types/heritage";

interface SmartImageProps {
  src?: string;
  /** Second source, tried when the first is refused or broken. */
  fallbackSrc?: string;
  alt: string;
  category: HeritageClass;
  subtype?: string;
  seed: string;
  className?: string;
  imgClassName?: string;
  sizes?: string;
  priority?: boolean;
}

/**
 * Image with a designed fallback chain.
 *
 * 1. the primary URL (a dataset photograph where one exists);
 * 2. the alternative URL, if the first is blocked or broken;
 * 3. generated heritage artwork, so a missing or refused image never renders
 *    a broken-image icon and never collapses the layout.
 */
export function SmartImage({
  src,
  fallbackSrc,
  alt,
  category,
  subtype,
  seed,
  className = "",
  imgClassName = "",
  sizes,
  priority,
}: SmartImageProps) {
  const sources = [src, fallbackSrc].filter((value): value is string => Boolean(value));
  const [attempt, setAttempt] = useState(0);

  // A different record deserves a fresh first attempt.
  useEffect(() => {
    setAttempt(0);
  }, [src, fallbackSrc]);

  const current = sources[attempt];
  const exhausted = attempt >= sources.length;

  return (
    <div className={`relative overflow-hidden bg-sandstone ${className}`}>
      {exhausted || !current ? (
        <HeritageArt
          category={category}
          subtype={subtype}
          seed={seed}
          className="absolute inset-0 h-full w-full"
        />
      ) : (
        <img
          key={current}
          {...responsiveImage(current, priority)}
          alt={alt}
          sizes={sizes ?? (priority ? "(max-width: 960px) 100vw, 960px" : "(max-width: 640px) 90vw, 360px")}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setAttempt((value) => value + 1)}
          className={`absolute inset-0 h-full w-full object-cover ${imgClassName}`}
        />
      )}
    </div>
  );
}

import { useEffect, useState } from "react";

/**
 * Subscribe to a CSS media query.
 *
 * Used to render one layout instead of two: a mobile/tablet list and the
 * desktop grid both exist in code, but only the matching one is mounted, so
 * photographs are never fetched twice.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const list = window.matchMedia(query);
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    setMatches(list.matches);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }, [query]);

  return matches;
}

/** True for phones and tablets, false for desktop. Matches Tailwind's `lg`. */
export function useCompactViewport(): boolean {
  return useMediaQuery("(max-width: 1023px)");
}

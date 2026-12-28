import type { HeritageSite } from "@/types/heritage";

export function stateOf(site: HeritageSite): string {
  if (site.location.state) return site.location.state;
  if (site.location.country && site.location.country !== "India") return site.location.country;
  return site.category === "intangible" ? "India — living tradition" : "India — other states";
}

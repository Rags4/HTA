declare module "virtual:hta-home" {
  type Service = typeof import("./services/heritageService");
  export const catalogueStats: Service["catalogueStats"];
  export const CATEGORY_LABELS: Service["CATEGORY_LABELS"];
  export const featuredSites: Service["featuredSites"];
  export const nearby: ReturnType<Service["nearbySites"]>;
  export const heroPrimary: ReturnType<Service["getSite"]>;
  export const heroSecondary: ReturnType<Service["getSite"]>;
  export const classCounts: Record<keyof typeof CATEGORY_LABELS, number>;
}

import type { CulturalExperience } from "@/types/heritage";

/**
 * DEMONSTRATION CONTENT.
 *
 * No live events, museum feeds, restaurant data or ticketing source is
 * connected. These entries exist so the Nearby / Experiences modules can be
 * designed and reviewed; every one is rendered with a "Demo" badge and the UI
 * states that live sources are not integrated.
 *
 * Seasonal notes describe general, long-standing annual patterns only — never
 * a dated event listing, price, or availability claim.
 */
export const demoExperiences: CulturalExperience[] = [
  {
    id: "exp-saraswathi-mahal",
    title: "Saraswathi Mahal Library",
    kind: "museum",
    district: "Thanjavur",
    summary:
      "A historic manuscript library within the Thanjavur palace complex, holding palm-leaf and paper collections assembled under the Maratha rulers.",
    verification: "demo",
  },
  {
    id: "exp-tanjore-art-gallery",
    title: "Thanjavur Royal Palace art gallery",
    kind: "museum",
    district: "Thanjavur",
    summary:
      "Chola bronze and stone sculpture displayed in the palace's former assembly hall — a compact introduction to Chola metalwork.",
    verification: "demo",
  },
  {
    id: "exp-dakshina-chitra",
    title: "DakshinaChitra heritage museum",
    kind: "museum",
    district: "Chengalpattu",
    summary:
      "An open-air museum of South Indian vernacular architecture, with relocated houses, craft workshops and live demonstrations near the coast.",
    verification: "demo",
  },
  {
    id: "exp-government-museum-chennai",
    title: "Government Museum, Chennai",
    kind: "museum",
    district: "Chennai",
    summary:
      "One of India's oldest museums, with an archaeological collection and a separate bronze gallery of Chola-period icons.",
    verification: "demo",
  },
  {
    id: "exp-pongal",
    title: "Pongal harvest festival",
    kind: "festival",
    district: "Statewide",
    summary:
      "The Tamil harvest festival over four days in the Tamil month of Thai, with kolam drawing, new clothes and the boiling-over of the pongal pot.",
    season: "Mid-January (Thai 1–4)",
    verification: "demo",
  },
  {
    id: "exp-natyanjali",
    title: "Natyanjali dance festival",
    kind: "festival",
    district: "Thanjavur & Chidambaram",
    summary:
      "Classical dancers perform as an offering in temple precincts, traditionally around Maha Shivaratri.",
    season: "Around Maha Shivaratri (Feb–Mar)",
    verification: "demo",
  },
  {
    id: "exp-margazhi",
    title: "Margazhi music season",
    kind: "festival",
    district: "Chennai",
    summary:
      "The December–January Carnatic music and dance season, when sabhas across Chennai run weeks of concerts.",
    season: "December–January",
    verification: "demo",
  },
  {
    id: "exp-thanjavur-dosa",
    title: "Thanjavur-style dosai and filter coffee",
    kind: "food",
    district: "Thanjavur",
    summary:
      "Delta cooking leans on rice, lentils and sesame oil; crisp dosai and strong filter coffee are the everyday staples.",
    verification: "demo",
  },
  {
    id: "exp-chettinad",
    title: "Chettinad cuisine",
    kind: "food",
    district: "Sivaganga",
    summary:
      "A pepper- and star-anise-forward cooking style from the Chettiar trading towns, with an elaborate vegetarian banquet tradition.",
    verification: "demo",
  },
  {
    id: "exp-madurai-jigarthanda",
    title: "Madurai street sweets",
    kind: "food",
    district: "Madurai",
    summary:
      "Jigarthanda, a cold almond-gum and milk drink, and halwa shops around the temple streets are long-standing local favourites.",
    verification: "demo",
  },
  {
    id: "exp-kanchipuram-weaving",
    title: "Kanchipuram weaving workshop visit",
    kind: "craft",
    district: "Kanchipuram",
    summary:
      "Family workshops demonstrate the korvai interlock technique used to join sari body, border and pallu on a pit loom.",
    verification: "demo",
  },
  {
    id: "exp-swamimalai-foundry",
    title: "Swamimalai bronze foundry",
    kind: "craft",
    district: "Thanjavur",
    summary:
      "Sthapathy workshops demonstrate lost-wax casting of temple icons in the Chola tradition.",
    verification: "demo",
  },
  {
    id: "exp-mahabalipuram-sculptors",
    title: "Mahabalipuram stone-carving quarter",
    kind: "craft",
    district: "Chengalpattu",
    summary:
      "Sculptors along the coast continue the Pallava granite-carving idiom for temple and garden commissions.",
    verification: "demo",
  },
  {
    id: "exp-therukoothu-night",
    title: "Village Therukoothu performance",
    kind: "performance",
    district: "Villupuram & Cuddalore",
    summary:
      "Night-long street theatre staged at temple festivals, with sung narration, painted faces and drum accompaniment.",
    season: "Temple festival season (varies by village)",
    verification: "demo",
  },
  {
    id: "exp-parai-festival",
    title: "Parai drumming at a village festival",
    kind: "performance",
    district: "Madurai & southern districts",
    summary:
      "Parai ensembles lead processions at temple festivals and community celebrations across the south.",
    verification: "demo",
  },
  {
    id: "exp-thanjavur-market",
    title: "Thanjavur market and bronze workshops",
    kind: "market",
    district: "Thanjavur",
    summary:
      "A working market district where brassware, bronze icons and craft supplies are sold alongside everyday produce.",
    verification: "demo",
  },
];

export const EXPERIENCE_LABELS: Record<CulturalExperience["kind"], string> = {
  museum: "Museums",
  festival: "Festivals",
  food: "Food",
  craft: "Crafts",
  performance: "Performances",
  market: "Markets",
};

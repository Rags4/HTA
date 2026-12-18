/** Bundled editorial answers. Keep the match narrow so specific questions still use search. */
export interface VisitorGuide {
  match: RegExp;
  text: string;
  label: string;
  url: string;
}

const guides: VisitorGuide[] = [
  {
    match: /^(?:plan (?:one|1|a) day in madurai|madurai (?:one[ -]day )?itinerary|how (?:can|should) i spend a day in madurai)$/,
    text: "Start at the Meenakshi Sundareswarar Temple, then visit Thirumalai Nayak Palace about 1.5 km away. After lunch, consider the Gandhi Museum. This is a suggested route. Check entry restrictions and opening times for your date before setting out.",
    label: "Madurai District · Places to visit",
    url: "https://madurai.nic.in/tourist-places/",
  },
  {
    match: /^(?:which chola temples can i visit near thanjavur|(?:great living )?chola temples(?: near thanjavur)?)$/,
    text: "Start with Brihadisvara Temple in Thanjavur. The other two sites in the Great Living Chola Temples group are Airavatesvara Temple at Darasuram and Brihadisvara Temple at Gangaikondacholapuram. Allow time for travel between towns and confirm each temple’s visiting hours.",
    label: "UNESCO · Great Living Chola Temples",
    url: "https://whc.unesco.org/en/list/250",
  },
  {
    match: /^(?:bharata?natyam|bharatha?natyam)(?: dance)?$/,
    text: "Bharatanatyam is a classical Indian dance form associated with Tamil Nadu. Look for rhythmic footwork, expressive hand gestures and a steady upper body. The dancer can use gesture and facial expression to tell a story.",
    label: "Incredible India · Chennai’s performing arts",
    url: "https://www.incredibleindia.gov.in/en/tamil-nadu/chennai/discovering-chennais-artistic-delights",
  },
  {
    match: /^(?:temple etiquette|temple (?:rules|dress code|photography)|(?:what (?:should i know|should i wear|do i need to know)|tips) (?:before|for|when) visiting (?:an? |the )?(?:hindu )?temple|can i take (?:photos|pictures) (?:in|at) a temple)$/,
    text: "Check the temple’s entry rules, dress requirements and opening times before you leave. Look for the footwear area, ask before taking photos and follow the queue for worship. Rules vary. At Tirumala, for example, the temple authority asks visitors to leave footwear outside the temple area. Which temple are you visiting?",
    label: "Tirumala Tirupati Devasthanams · Visitor rules",
    url: "https://www.tirumala.org/Dos_Donot.aspx",
  },
  {
    match: /^(?:kutiyattam|koodiyattam)(?: theatre)?$/,
    text: "Kutiyattam is a Sanskrit theatre tradition from Kerala. Performers use carefully controlled eye movements and hand gestures to explore a character’s thoughts and emotions.",
    label: "UNESCO · Kutiyattam, Sanskrit theatre",
    url: "https://ich.unesco.org/en/RL/kutiyattam-sanskrit-theatre-00010",
  },
  {
    match: /^(?:which living crafts are documented|thatheras|thathera craft|traditional crafts of punjab)$/,
    text: "One documented living craft is the metalwork of the Thatheras of Jandiala Guru in Punjab. Artisans hammer brass and copper into utensils. UNESCO lists the skills and their transmission as intangible cultural heritage.",
    label: "UNESCO · Thatheras of Jandiala Guru",
    url: "https://ich.unesco.org/en/RL/traditional-brass-and-copper-craft-of-utensil-making-among-the-thatheras-of-jandiala-guru-punjab-india-00845",
  },
];

export function findGuide(question: string, language: string) {
  if (!/^en(?:-|$)/i.test(language)) return;
  const normalized = question.toLowerCase().trim().replace(/[?.!]+$/, "").replace(/\s+/g, " ")
    .replace(/^(?:what is|tell me about|explain|define) (?:the )?/, "");
  return guides.find((guide) => guide.match.test(normalized));
}

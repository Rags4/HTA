import type { HeritageSite } from "@/types/heritage";

/**
 * Curated Tamil Nadu entries.
 *
 * These records are NOT part of the project's UNESCO datasets. They are
 * hand-authored from public reference material so the prototype has real
 * Tamil Nadu depth beyond the five World Heritage properties in WHC001.
 *
 * Every record carries `verification: "curated"`, which the UI renders as a
 * visible "Curated" badge, plus at least one source reference. Editors must
 * review them against the HTA RAG corpus before release.
 *
 * Rule followed throughout: no invented opening hours, ticket prices, crowd
 * levels or weather. Where a fact is not documented, the field is omitted.
 */

const WIKI = "https://en.wikipedia.org/wiki/";
const TN_TOURISM = "https://www.tamilnadutourism.tn.gov.in/";
const ASI = "https://asi.nic.in/";

export const curatedTamilNaduSites: HeritageSite[] = [
  {
    id: "tn-brihadisvara-thanjavur",
    name: "Brihadisvara Temple, Thanjavur",
    category: "tangible",
    subtype: "Temple",
    location: {
      state: "Tamil Nadu",
      district: "Thanjavur",
      country: "India",
      point: { lat: 10.7828, lng: 79.1318 },
    },
    summary:
      "The great Chola temple of Rajaraja I, and the centrepiece of the Great Living Chola Temples World Heritage property. Its pyramidal vimana dominates the Kaveri delta skyline.",
    history:
      "Commissioned by the Chola emperor Rajaraja I and completed in the early 11th century, the temple was conceived as a royal monument and a working centre of worship. It remains an active Shaiva temple and is one of the three components of the UNESCO-listed Great Living Chola Temples.",
    dynasty: "Chola",
    period: "c. 1003–1010 CE",
    architecture:
      "A Dravidian temple built around a monumental sanctum tower, with a fortified enclosure, axial gopuras and a pillared hall. The walls carry extensive Chola-period sculpture and inscriptions.",
    culturalSignificance:
      "The temple is a living place of worship and a landmark of Chola bronze casting, painting and temple administration. It anchors the cultural landscape of the Kaveri delta.",
    unesco: {
      inscriptionYear: "1987",
      criteria: "(ii)(iii)",
      listType: "Cultural",
      reference: "Great Living Chola Temples",
    },
    tags: ["Chola", "Temple", "UNESCO component", "Living tradition"],
    verification: "curated",
    sources: [
      { label: "UNESCO World Heritage Centre — Great Living Chola Temples", url: "https://whc.unesco.org/en/list/250/" },
      { label: "Wikipedia", url: `${WIKI}Brihadisvara_Temple,_Thanjavur` },
      { label: "Tamil Nadu Tourism", url: TN_TOURISM },
    ],
  },
  {
    id: "tn-gangaikondacholapuram",
    name: "Brihadisvara Temple, Gangaikondacholapuram",
    category: "tangible",
    subtype: "Temple",
    location: {
      state: "Tamil Nadu",
      district: "Ariyalur",
      country: "India",
      point: { lat: 11.2056, lng: 79.4497 },
    },
    summary:
      "Rajendra I's imperial temple in the Chola capital he founded after his Ganges campaign. Its vimana is famously more sinuous than Thanjavur's.",
    history:
      "Built by Rajendra I to mark the new Chola capital, the temple was completed in the 11th century and forms one of the three components of the Great Living Chola Temples. The surrounding city was the Chola capital for roughly two centuries.",
    dynasty: "Chola",
    period: "c. 1035 CE",
    architecture:
      "A recessed-corner vimana rising in a graceful upward curve, contrasting with the severe straight profile at Thanjavur. The complex includes extensive sculptural panels and a large Nandi shrine.",
    culturalSignificance:
      "An expression of Chola imperial ambition and one of the high points of South Indian temple sculpture.",
    unesco: {
      inscriptionYear: "2004",
      criteria: "(ii)(iii)",
      listType: "Cultural",
      reference: "Great Living Chola Temples (extension)",
    },
    tags: ["Chola", "Temple", "UNESCO component"],
    verification: "curated",
    sources: [
      { label: "UNESCO World Heritage Centre — Great Living Chola Temples", url: "https://whc.unesco.org/en/list/250/" },
      { label: "Wikipedia", url: `${WIKI}Brihadisvara_Temple,_Gangaikonda_Cholapuram` },
    ],
  },
  {
    id: "tn-darasuram-airavatesvara",
    name: "Airavatesvara Temple, Darasuram",
    category: "tangible",
    subtype: "Temple",
    location: {
      state: "Tamil Nadu",
      district: "Thanjavur",
      country: "India",
      point: { lat: 10.9469, lng: 79.3562 },
    },
    summary:
      "A 12th-century Chola temple of exceptional stone detail, built by Rajaraja II and the third component of the Great Living Chola Temples.",
    history:
      "Built by Rajaraja II at Darasuram, the temple is a compact, richly ornamented Chola foundation of the 12th century. It was added to the World Heritage property as an extension in 2004.",
    dynasty: "Chola",
    period: "12th century CE",
    architecture:
      "Known for the precision of its carving, its wheeled stone mandapa and narrative sculptural panels. The vimana is markedly smaller than at Thanjavur, giving the complex an intimate scale.",
    culturalSignificance:
      "A showcase of later Chola craftsmanship and a living temple in the Kaveri delta.",
    unesco: {
      inscriptionYear: "2004",
      criteria: "(ii)(iii)",
      listType: "Cultural",
      reference: "Great Living Chola Temples (extension)",
    },
    tags: ["Chola", "Temple", "Stone carving", "UNESCO component"],
    verification: "curated",
    sources: [
      { label: "UNESCO World Heritage Centre — Great Living Chola Temples", url: "https://whc.unesco.org/en/list/250/" },
      { label: "Wikipedia", url: `${WIKI}Airavatesvara_Temple` },
    ],
  },
  {
    id: "tn-shore-temple",
    name: "Shore Temple, Mahabalipuram",
    category: "tangible",
    subtype: "Monument",
    location: {
      state: "Tamil Nadu",
      district: "Chengalpattu",
      country: "India",
      point: { lat: 12.6165, lng: 80.1994 },
    },
    summary:
      "A Pallava-era structural temple standing at the water's edge, part of the Group of Monuments at Mahabalipuram.",
    history:
      "Built under the Pallava king Narasimhavarman II in the early 8th century, the Shore Temple is among the earliest structural stone temples in the region and survived centuries of coastal erosion.",
    dynasty: "Pallava",
    period: "Early 8th century CE",
    architecture:
      "A complex of shrines built of dressed stone rather than excavated rock, with slender towers and sculpted panels. It sits within the wider Mahabalipuram group of rock-cut monuments.",
    culturalSignificance:
      "A key marker in the transition from rock-cut to structural temple building in South India.",
    unesco: {
      inscriptionYear: "1984",
      criteria: "(i)(ii)(iii)(vi)",
      listType: "Cultural",
      reference: "Group of Monuments at Mahabalipuram",
    },
    tags: ["Pallava", "Coastal", "Temple", "UNESCO component"],
    verification: "curated",
    sources: [
      { label: "UNESCO World Heritage Centre — Group of Monuments at Mahabalipuram", url: "https://whc.unesco.org/en/list/249/" },
      { label: "Wikipedia", url: `${WIKI}Shore_Temple` },
    ],
  },
  {
    id: "tn-pancha-rathas",
    name: "Pancha Rathas, Mahabalipuram",
    category: "tangible",
    subtype: "Rock-cut monument",
    location: {
      state: "Tamil Nadu",
      district: "Chengalpattu",
      country: "India",
      point: { lat: 12.609, lng: 80.1926 },
    },
    summary:
      "Five monolithic rock-cut shrines, each carved from a single granite outcrop in a different temple form.",
    history:
      "Excavated in the 7th century under Pallava patronage, the five rathas were each cut from a single boulder and never completed as places of worship. They are named after the Pandavas and Draupadi.",
    dynasty: "Pallava",
    period: "7th century CE",
    architecture:
      "Each ratha models a distinct temple type — from apsidal to pyramidal — functioning as a catalogue of early Dravidian form. Sculpted elephants, lions and bulls stand between them.",
    culturalSignificance:
      "A laboratory of South Indian temple architecture and one of the most photographed monuments in Tamil Nadu.",
    unesco: {
      inscriptionYear: "1984",
      criteria: "(i)(ii)(iii)(vi)",
      listType: "Cultural",
      reference: "Group of Monuments at Mahabalipuram",
    },
    tags: ["Pallava", "Rock-cut", "Monolith", "UNESCO component"],
    verification: "curated",
    sources: [
      { label: "UNESCO World Heritage Centre", url: "https://whc.unesco.org/en/list/249/" },
      { label: "Wikipedia", url: `${WIKI}Pancha_Rathas` },
    ],
  },
  {
    id: "tn-kailasanathar-kanchipuram",
    name: "Kailasanathar Temple, Kanchipuram",
    category: "tangible",
    subtype: "Temple",
    location: {
      state: "Tamil Nadu",
      district: "Kanchipuram",
      country: "India",
      point: { lat: 12.8426, lng: 79.6899 },
    },
    summary:
      "The oldest surviving structural temple in Kanchipuram, built by the Pallava king Rajasimha and famed for its cell-like shrines and fresco traces.",
    history:
      "Built in the late 7th to early 8th century under Narasimhavarman II (Rajasimha), the temple predates the great Chola monuments and preserves some of the earliest Pallava stone architecture in the region.",
    dynasty: "Pallava",
    period: "Late 7th – early 8th century CE",
    architecture:
      "A sandstone temple with a perimeter of small cell shrines, each with its own carving, and a tower in the Pallava manner. Traces of old painting survive in the inner passages.",
    culturalSignificance:
      "A formative monument of Dravidian architecture and an anchor of Kanchipuram's temple townscape.",
    tags: ["Pallava", "Temple", "Kanchipuram", "Early structural temple"],
    verification: "curated",
    sources: [
      { label: "Wikipedia", url: `${WIKI}Kailasanathar_Temple,_Kanchipuram` },
      { label: "Tamil Nadu Tourism", url: TN_TOURISM },
    ],
  },
  {
    id: "tn-meenakshi-madurai",
    name: "Meenakshi Amman Temple, Madurai",
    category: "tangible",
    subtype: "Temple",
    location: {
      state: "Tamil Nadu",
      district: "Madurai",
      country: "India",
      point: { lat: 9.9195, lng: 78.1193 },
    },
    summary:
      "Madurai's vast temple complex, a working pilgrimage centre laid out in concentric enclosures with towering, sculpted gopuras.",
    history:
      "The temple's origins are associated with the Pandya rulers of Madurai; most of the present complex was rebuilt and expanded between the 16th and 17th centuries, notably under the Nayaka ruler Thirumalai Nayak.",
    dynasty: "Pandya origins, Nayaka expansion",
    period: "16th–17th century (present form)",
    architecture:
      "A concentric temple town of high enclosure walls and gateway towers covered in painted stucco figures, with the Golden Lotus Tank and the Hall of a Thousand Pillars within the complex.",
    culturalSignificance:
      "The ritual and cultural heart of Madurai, and one of the defining Dravidian temple complexes of South India.",
    tags: ["Pandya", "Nayaka", "Temple", "Pilgrimage", "Gopura"],
    verification: "curated",
    sources: [
      { label: "Wikipedia", url: `${WIKI}Meenakshi_Temple,_Madurai` },
      { label: "Tamil Nadu Tourism", url: TN_TOURISM },
    ],
  },
  {
    id: "tn-srirangam-ranganathaswamy",
    name: "Ranganathaswamy Temple, Srirangam",
    category: "tangible",
    subtype: "Temple",
    location: {
      state: "Tamil Nadu",
      district: "Tiruchirappalli",
      country: "India",
      point: { lat: 10.8623, lng: 78.6891 },
    },
    summary:
      "A temple town on an island in the Kaveri, built as seven concentric enclosures around the shrine of Ranganatha.",
    history:
      "Developed over many centuries under the Cholas, Pandyas, Hoysalas, Vijayanagara and Nayaka rulers, Srirangam grew into a fortified temple city. It remains a major Vaishnava pilgrimage centre.",
    dynasty: "Chola, Pandya, Hoysala, Vijayanagara, Nayaka",
    period: "9th century onward",
    architecture:
      "Seven prakarams (enclosures) with gateways, colonnades and tanks, forming a town-scale sacred plan. The outer gopura is among the tallest temple towers in India.",
    culturalSignificance:
      "A centre of Sri Vaishnavism and Tamil temple literature, and a remarkable example of a temple as a city.",
    tags: ["Vaishnava", "Temple town", "Kaveri", "Gopura"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Ranganathaswamy_Temple,_Srirangam` }],
  },
  {
    id: "tn-chidambaram-nataraja",
    name: "Nataraja Temple, Chidambaram",
    category: "tangible",
    subtype: "Temple",
    location: {
      state: "Tamil Nadu",
      district: "Cuddalore",
      country: "India",
      point: { lat: 11.3995, lng: 79.6937 },
    },
    summary:
      "The principal temple of Nataraja, where Shiva is worshipped as the cosmic dancer, laid out with four great gopuras and the Chidambaram Rahasyam.",
    history:
      "Chidambaram has been a major Shaiva centre since the Chola period, with the present temple fabric largely dating from the 10th century onward and enriched by later patrons.",
    dynasty: "Chola and later",
    period: "10th century onward",
    architecture:
      "Four tall gopuras face the cardinal directions around a large tank, the Shiva Ganga, with the Kanaka Sabha — the hall of the cosmic dance — at the centre.",
    culturalSignificance:
      "The mythological and ritual home of Bharatanatyam's patron deity, and a key site in the Tamil Shaiva canon.",
    tags: ["Shaiva", "Bharatanatyam", "Temple", "Gopura"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Thillai_Nataraja_Temple,_Chidambaram` }],
  },
  {
    id: "tn-vellore-fort",
    name: "Vellore Fort",
    category: "tangible",
    subtype: "Fort",
    location: {
      state: "Tamil Nadu",
      district: "Vellore",
      country: "India",
      point: { lat: 12.9165, lng: 79.1327 },
    },
    summary:
      "A moated Vijayanagara-era fort whose granite ramparts enclose a temple, a mosque and a church — and once held the captive Tipu Sultan's family.",
    history:
      "Built in the 16th century under Vijayanagara rule, the fort later passed to the Bijapur Sultanate, the Marathas and the Mughals before coming under British control. It is associated with the 1806 Vellore Mutiny.",
    dynasty: "Vijayanagara",
    period: "16th century CE",
    architecture:
      "A broad moat and massive granite walls with bastions, enclosing the Jalakandeswarar Temple and later religious buildings — a compact demonstration of the region's layered faiths.",
    culturalSignificance:
      "A rare intact fort-town ensemble in northern Tamil Nadu and an important site of early anti-colonial resistance.",
    tags: ["Vijayanagara", "Fort", "Moat", "Colonial history"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Vellore_Fort` }, { label: "ASI", url: ASI }],
  },
  {
    id: "tn-gingee-fort",
    name: "Gingee Fort (Senji Kottai)",
    category: "tangible",
    subtype: "Fort",
    location: {
      state: "Tamil Nadu",
      district: "Villupuram",
      country: "India",
      point: { lat: 12.2547, lng: 79.3926 },
    },
    summary:
      "Three fortified granite hills rising from the plain, developed by Vijayanagara and Nayaka rulers and later contested by the Marathas and Mughals.",
    history:
      "The site was fortified from the 15th–16th centuries under the Vijayanagara empire and the Nayakas of Gingee, and later became a Maratha stronghold under Shivaji's commanders before Mughal and French occupation.",
    dynasty: "Vijayanagara, Nayaka, Maratha",
    period: "15th–17th century CE",
    architecture:
      "Three fortified summits — Rajagiri, Krishnagiri and Chandrayandurg — linked by walls, granaries, temples, mosques and a water system. Granite outcrops are integrated directly into the defences.",
    culturalSignificance:
      "Nicknamed the 'Troy of the East' in colonial accounts, Gingee is one of Tamil Nadu's most dramatic fortified landscapes.",
    tags: ["Vijayanagara", "Nayaka", "Maratha", "Fort", "Hill fort"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Gingee_Fort` }, { label: "ASI", url: ASI }],
  },
  {
    id: "tn-fort-dansborg",
    name: "Fort Dansborg, Tharangambadi",
    category: "tangible",
    subtype: "Fort",
    location: {
      state: "Tamil Nadu",
      district: "Mayiladuthurai",
      country: "India",
      point: { lat: 11.0274, lng: 79.8528 },
    },
    summary:
      "The 17th-century Danish fort above the shore at Tranquebar, the second-largest Danish fortification in the world after Kronborg.",
    history:
      "Built in 1620 after the Danish East India Company obtained trading rights at Tranquebar, the fort served as the Danish base on the Coromandel coast until the settlement was sold to the British in 1845.",
    dynasty: "Danish colonial",
    period: "1620 CE",
    architecture:
      "A trapezoidal granite fort with a vaulted lower storey, ramparts and a sea-facing battery, combining Scandinavian military planning with local building craft.",
    culturalSignificance:
      "A rare surviving Danish colonial ensemble in India, and the setting of early Lutheran mission printing in Tamil.",
    tags: ["Danish", "Colonial", "Fort", "Coastal", "Printing history"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Fort_Dansborg` }, { label: "Tamil Nadu Tourism", url: TN_TOURISM }],
  },
  {
    id: "tn-thanjavur-maratha-palace",
    name: "Thanjavur Maratha Palace",
    category: "tangible",
    subtype: "Palace",
    location: {
      state: "Tamil Nadu",
      district: "Thanjavur",
      country: "India",
      point: { lat: 10.7867, lng: 79.1378 },
    },
    summary:
      "The seat of the Bhonsle Maratha rulers of Thanjavur, housing a Sardar Mahal, a bell tower and the Saraswathi Mahal Library.",
    history:
      "The palace complex grew under the Nayakas of Thanjavur and became the residence of the Maratha Bhonsle dynasty from the late 17th century. Its library became a celebrated manuscript collection.",
    dynasty: "Nayaka, then Bhonsle Maratha",
    period: "16th–19th century CE",
    architecture:
      "A layered complex of courts, halls and towers built across dynasties, with the Durbar Hall's painted ceiling among the notable interiors.",
    culturalSignificance:
      "A record of the transition from Nayaka to Maratha power in the Kaveri delta, and home to the Saraswathi Mahal Library.",
    tags: ["Maratha", "Nayaka", "Palace", "Library", "Manuscripts"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Thanjavur_Maratha_Palace` }],
  },
  {
    id: "tn-keeladi",
    name: "Keeladi Archaeological Site",
    category: "tangible",
    subtype: "Archaeological site",
    location: {
      state: "Tamil Nadu",
      district: "Sivaganga",
      country: "India",
      point: { lat: 9.85, lng: 78.1833 },
    },
    summary:
      "A Sangam-age settlement excavation on the Vaigai plain that has yielded inscribed sherds, brick structures and craft evidence.",
    history:
      "Excavated by the Tamil Nadu State Department of Archaeology from 2014 onward, Keeladi has produced evidence of an urban settlement dated by the excavators to the Sangam period. Interpretation of the finds is an active area of research and debate.",
    period: "Sangam period (as reported by the excavators)",
    architecture:
      "Brick-built structures, drainage channels and craft-working areas have been exposed in trench sections, alongside pottery with graffiti marks.",
    culturalSignificance:
      "Central to current discussion of early Tamil literacy, urbanism and craft production in the Vaigai basin.",
    tags: ["Archaeology", "Sangam", "Excavation", "Tamil epigraphy"],
    verification: "curated",
    sources: [
      { label: "Tamil Nadu State Department of Archaeology", url: "https://www.tnarch.gov.in/" },
      { label: "Wikipedia", url: `${WIKI}Keeladi` },
    ],
  },
  {
    id: "tn-poompuhar",
    name: "Poompuhar (Kaveripoompattinam)",
    category: "tangible",
    subtype: "Archaeological site",
    location: {
      state: "Tamil Nadu",
      district: "Mayiladuthurai",
      country: "India",
      point: { lat: 11.14, lng: 79.855 },
    },
    summary:
      "The celebrated Sangam-era port at the mouth of the Kaveri, sung in Tamil classical literature and now an underwater archaeology site.",
    history:
      "Poompuhar is the Kaveripoompattinam of Sangam literature, described as a major Chola port. Marine archaeology has investigated submerged structures offshore, and a shore temple and museum mark the site today.",
    dynasty: "Early Chola (as described in Sangam literature)",
    period: "Sangam period onward",
    culturalSignificance:
      "A literary landscape as much as an archaeological one — central to the Tamil poetic corpus describing maritime trade.",
    tags: ["Sangam", "Port", "Maritime heritage", "Underwater archaeology"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Puhar` }, { label: "Tamil Nadu Tourism", url: TN_TOURISM }],
  },

  // ---------------- Natural heritage ----------------
  {
    id: "tn-point-calimere",
    name: "Point Calimere Wildlife Sanctuary",
    category: "natural",
    subtype: "Wildlife sanctuary",
    location: {
      state: "Tamil Nadu",
      district: "Nagapattinam",
      country: "India",
      point: { lat: 10.2833, lng: 79.85 },
    },
    summary:
      "A coastal sanctuary of tidal flats, salt marsh and dry evergreen forest at the Kaveri delta's edge, important for migratory waterbirds.",
    history:
      "Declared a wildlife sanctuary in 1967, Point Calimere protects a Ramsar-listed coastal wetland complex and the associated dry evergreen forest of the Coromandel coast.",
    architecture: undefined,
    culturalSignificance:
      "The surrounding landscape includes the Chola-period lighthouse site and coastal settlements tied to the delta's maritime history.",
    tags: ["Wetland", "Ramsar", "Birds", "Coastal", "Conservation"],
    verification: "curated",
    sources: [
      { label: "Ramsar Sites Information Service", url: "https://rsis.ramsar.org/" },
      { label: "Wikipedia", url: `${WIKI}Point_Calimere_Wildlife_and_Bird_Sanctuary` },
    ],
  },
  {
    id: "tn-gulf-of-mannar",
    name: "Gulf of Mannar Marine National Park",
    category: "natural",
    subtype: "Marine national park",
    location: {
      state: "Tamil Nadu",
      district: "Ramanathapuram",
      country: "India",
      point: { lat: 9.1333, lng: 79.0 },
    },
    summary:
      "A chain of 21 islands and coral reefs between Rameswaram and Tuticorin, protecting seagrass beds, corals and dugong habitat.",
    history:
      "Established as a marine national park in 1980 within the Gulf of Mannar Biosphere Reserve, the area has been recognised for its coral and seagrass ecosystems.",
    culturalSignificance:
      "The gulf sits between the Tamil mainland and Sri Lanka, a sea route with deep significance in Tamil literary and pilgrimage geography.",
    tags: ["Marine", "Coral reef", "Biosphere reserve", "Dugong", "Islands"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Gulf_of_Mannar_Marine_National_Park` }],
  },
  {
    id: "tn-mudumalai",
    name: "Mudumalai Tiger Reserve",
    category: "natural",
    subtype: "Tiger reserve",
    location: {
      state: "Tamil Nadu",
      district: "Nilgiris",
      country: "India",
      point: { lat: 11.5667, lng: 76.5333 },
    },
    summary:
      "A Nilgiri Biosphere Reserve landscape of moist and dry deciduous forest, part of a continuous elephant and tiger habitat.",
    history:
      "Protected since the 19th century as a reserved forest and declared a tiger reserve in 2007, Mudumalai forms part of the Nilgiri Biosphere Reserve and connects with adjoining protected areas in Karnataka and Kerala.",
    culturalSignificance:
      "The reserve borders the Nilgiri hill tracts whose Toda and Kurumba communities have long-standing relationships with these landscapes.",
    tags: ["Tiger reserve", "Nilgiri Biosphere", "Elephants", "Forest"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Mudumalai_National_Park` }],
  },
  {
    id: "tn-dhanushkodi",
    name: "Dhanushkodi",
    category: "natural",
    subtype: "Coastal landscape",
    location: {
      state: "Tamil Nadu",
      district: "Ramanathapuram",
      country: "India",
      point: { lat: 9.1667, lng: 79.4167 },
    },
    summary:
      "A narrow sand spit at the tip of Rameswaram island, where the Bay of Bengal meets the Gulf of Mannar, beside the ruins of a town abandoned in 1964.",
    history:
      "The town was devastated by the Rameswaram cyclone of December 1964 and abandoned. The spit remains a place of pilgrimage and a stark coastal landscape.",
    culturalSignificance:
      "Associated with the Ramayana geography of Rameswaram and with the memory of a lost railway town.",
    tags: ["Coast", "Ruins", "Pilgrimage", "Cyclone history"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Dhanushkodi` }],
  },

  // ---------------- Intangible heritage ----------------
  {
    id: "tn-bharatanatyam",
    name: "Bharatanatyam",
    category: "intangible",
    subtype: "Classical dance",
    location: { state: "Tamil Nadu", country: "India", point: null },
    summary:
      "Tamil Nadu's classical dance form, codified in the Natya Shastra tradition and rooted in the temple dance heritage of the Kaveri delta.",
    history:
      "Bharatanatyam developed in the temples and courts of Tamil Nadu, was reshaped in the 19th and 20th centuries, and was revived and institutionalised in the modern period. It is today performed worldwide.",
    culturalSignificance:
      "Combines nritta (pure movement), nritya (expressive gesture) and natya (drama), with a repertoire built on Carnatic music. Chidambaram, Thanjavur and the Devadasi tradition are central to its history.",
    tags: ["Dance", "Performance", "Carnatic", "Living tradition"],
    verification: "curated",
    sources: [
      { label: "Sangeet Natak Akademi", url: "https://www.sangeetnatak.gov.in/" },
      { label: "Wikipedia", url: `${WIKI}Bharatanatyam` },
    ],
  },
  {
    id: "tn-therukoothu",
    name: "Therukoothu",
    category: "intangible",
    subtype: "Street theatre",
    location: { state: "Tamil Nadu", country: "India", point: null },
    summary:
      "Tamil street theatre performed at village festivals, with sung narration, painted faces and elaborate costume.",
    history:
      "Therukoothu has been performed for centuries at temple festivals across northern and central Tamil Nadu, staging episodes from the epics over long night-long sessions.",
    culturalSignificance:
      "A community form carried by hereditary performer families, combining song, dance and improvised dialogue in a shared ritual setting.",
    tags: ["Theatre", "Folk performance", "Festival", "Oral tradition"],
    verification: "curated",
    sources: [{ label: "Sangeet Natak Akademi", url: "https://www.sangeetnatak.gov.in/" }],
  },
  {
    id: "tn-karagattam",
    name: "Karagattam",
    category: "intangible",
    subtype: "Folk dance",
    location: { state: "Tamil Nadu", country: "India", point: null },
    summary:
      "A balancing dance in which performers carry decorated pots on their heads, performed in honour of the goddess.",
    history:
      "Karagattam is a ritual folk dance of the Tamil country, performed during the Aadi and Navaratri seasons in village processions honouring Mariamman and related deities.",
    culturalSignificance:
      "Combines acrobatic balance, percussion and devotional song, and remains a living village ritual rather than a staged art form.",
    tags: ["Folk dance", "Ritual", "Goddess worship", "Percussion"],
    verification: "curated",
    sources: [{ label: "Tamil Nadu Art & Culture", url: TN_TOURISM }],
  },
  {
    id: "tn-silambam",
    name: "Silambam",
    category: "intangible",
    subtype: "Martial art",
    location: { state: "Tamil Nadu", country: "India", point: null },
    summary:
      "A Tamil staff-fighting discipline with footwork patterns, mentioned in Sangam literature and still taught in traditional akharas.",
    history:
      "Silambam is an indigenous Tamil martial art whose techniques are described in Sangam-era texts and later martial treatises. It was historically taught alongside other combat forms in the region.",
    culturalSignificance:
      "A living link to Tamil martial culture, with a structured curriculum of footwork (kaaladi), staff patterns and breathing.",
    tags: ["Martial art", "Sangam", "Living tradition", "Movement"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Silambam` }],
  },
  {
    id: "tn-kanchipuram-silk",
    name: "Kanchipuram Silk Weaving",
    category: "intangible",
    subtype: "Craft",
    location: { state: "Tamil Nadu", district: "Kanchipuram", country: "India", point: null },
    summary:
      "The handwoven silk sari craft of Kanchipuram, known for its contrast borders and korvai joining technique.",
    history:
      "Kanchipuram's weaving tradition is associated with the temple town's long textile history and was organised into weaver guilds over several centuries. The craft received geographical indication protection in India.",
    culturalSignificance:
      "Saris are woven in three parts — body, border and pallu — joined by the korvai interlock, a technique that defines the Kanchipuram style. Motifs draw on temple architecture.",
    tags: ["Craft", "Textile", "GI protected", "Handloom"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Kanchipuram_silk_sari` }],
  },
  {
    id: "tn-swamimalai-bronze",
    name: "Swamimalai Bronze Casting",
    category: "intangible",
    subtype: "Craft",
    location: { state: "Tamil Nadu", district: "Thanjavur", country: "India", point: null },
    summary:
      "The lost-wax bronze casting tradition of Swamimalai, carried by sthapathy craftsmen families using the Chola method.",
    history:
      "The craft continues the Chola-period bronze tradition, using the cire perdue (lost-wax) method. Swamimalai, near Kumbakonam, is its best-known centre today.",
    culturalSignificance:
      "Icons are cast for temples and collectors worldwide, following proportions set out in the Shilpa Shastra. The alloy traditionally used is a five-metal panchaloha.",
    tags: ["Craft", "Bronze", "Lost-wax", "Temple art"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Swamimalai` }],
  },
  {
    id: "tn-tanjore-painting",
    name: "Tanjore Painting",
    category: "intangible",
    subtype: "Craft",
    location: { state: "Tamil Nadu", district: "Thanjavur", country: "India", point: null },
    summary:
      "A devotional painting tradition of Thanjavur distinguished by gilded relief work, gesso detailing and rich mineral colour.",
    history:
      "Tanjore painting flourished under the Maratha court of Thanjavur from the 18th century, building on earlier Nayaka and Vijayanagara painting traditions.",
    culturalSignificance:
      "Panels typically depict deities in a formal, frontal composition, built up with gesso relief and covered with gold foil — a craft sustained today by family workshops.",
    tags: ["Craft", "Painting", "Maratha", "Gilding"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Tanjore_painting` }],
  },
  {
    id: "tn-jallikattu",
    name: "Jallikattu",
    category: "intangible",
    subtype: "Festival tradition",
    location: { state: "Tamil Nadu", district: "Madurai", country: "India", point: null },
    summary:
      "A bull-taming event held during the Pongal season in the Madurai region, with deep roots in Tamil rural culture.",
    history:
      "Jallikattu is documented in Tamil literature and temple sculpture over many centuries. Its regulation, animal welfare and cultural status have been the subject of sustained legal and public debate in India.",
    culturalSignificance:
      "The event is tied to Pongal and to the prestige of native bull breeds. Its practice is legally restricted and regulated; visitors should check current status before planning around it.",
    tags: ["Festival", "Pongal", "Rural culture", "Regulated"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Jallikattu` }],
  },
  {
    id: "tn-parai-isai",
    name: "Parai Isai",
    category: "intangible",
    subtype: "Music",
    location: { state: "Tamil Nadu", country: "India", point: null },
    summary:
      "The parai frame drum and its repertoire, a percussion tradition central to Tamil festival and procession music.",
    history:
      "The parai is among the oldest Tamil percussion instruments, depicted in Sangam literature and temple sculpture. It is played by hereditary drummer communities at festivals, funerals and protests.",
    culturalSignificance:
      "Parai Isai carries both ritual and social-history meaning in Tamil Nadu, and has been central to contemporary movements for the dignity of Dalit artists.",
    tags: ["Music", "Percussion", "Festival", "Sangam"],
    verification: "curated",
    sources: [{ label: "Wikipedia", url: `${WIKI}Parai` }],
  },
];

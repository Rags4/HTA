# HTA — Heritage Tourism Assistant (Frontend)

First working frontend for the HTA project: a heritage discovery, exploration, mapping,
assistant and trip‑planning interface for Tamil Nadu and the rest of India.

This is a **UI implementation phase prototype**. It is deliberately honest about what is
connected and what is not — see [Data provenance](#data-provenance).

---

## Stack

| Layer | Choice | Why |
|---|---|---|
| Framework | React 18 + TypeScript | Required by the brief; no existing frontend to reuse |
| Build | Vite 5 | Fast dev server, small config |
| Styling | Tailwind CSS 3.4 + CSS custom properties | Design tokens stay in one place |
| Routing | react-router-dom 6 | Client‑side routes, lazy‑loaded pages |
| Map | Leaflet 1.9 + CARTO raster basemap | No API key, tiles already used by the project's CARTO work |
| State | React context + `localStorage` | No state library needed at this size |
| Icons / art | Inline SVG (hand‑written) | Avoids an icon dependency and a broken‑image dependency |

Dependencies were kept to the minimum: **4 runtime**, **9 dev** packages.

---

## Getting started

```bash
cd ui
pnpm install
pnpm dev
```

Then open the URL Vite prints (default <http://127.0.0.1:5183>).

> **This machine has no `node` on `PATH`.** If `pnpm` is not recognised, use the Node
> runtime that ships with DeepSeek Harness:
>
> ```powershell
> $node = 'C:\Users\ragss\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
> $pnpm = 'C:\Users\ragss\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs'
> & $node $pnpm dev
> ```

Other scripts:

```bash
pnpm build      # typecheck (tsc --noEmit) + production build
pnpm preview    # serve the production build
pnpm typecheck  # types only
```

Regenerating the data (optional, source datasets are only read):

```bash
python tools/extract_unesco.py          # src/data/unesco.snapshot.json
python tools/audit_whc_images.py        # docs/image-audit.md + whc-image-audit.json
python tools/cache_dataset_images.py    # public/unesco/*.jpg + dataset-images.json
python tools/fetch_site_images.py       # src/data/site-images.json (curated TN only)
```

Quality audit (needs a Chrome started with `--remote-debugging-port=9222`):

```bash
node tools/qa-audit.mjs                 # overflow + console + failed requests
node tools/qa-probe.mjs <url> 390       # trace one overflowing element
```

---

## Folder structure

```
ui/
├─ index.html
├─ package.json
├─ pnpm-workspace.yaml          # pnpm 11 build-script allowlist (esbuild)
├─ tailwind.config.js           # design tokens -> utility classes
├─ postcss.config.js
├─ tsconfig.json
├─ vite.config.ts
├─ tools/
│  ├─ extract_unesco.py         # WHC001 / ICH001 -> unesco.snapshot.json
│  ├─ audit_whc_images.py       # classify + probe every dataset image URL
│  ├─ cache_dataset_images.py   # download once -> public/unesco/*.jpg
│  ├─ fetch_site_images.py      # curated TN photos (Wikimedia) + credits
│  ├─ qa-audit.mjs              # overflow / console / failed-request audit
│  ├─ qa-probe.mjs              # trace one overflowing element
│  └─ qa-shot.mjs               # viewport-accurate screenshot over CDP
├─ docs/
│  └─ image-audit.md            # generated image report
├─ public/
│  └─ unesco/                   # 42 cached dataset photographs (8.3 MB)
└─ src/
   ├─ main.tsx                  # root, router, providers
   ├─ App.tsx                   # route table, lazy loading, scroll restore
   ├─ index.css                 # CSS variables, base styles, Leaflet re-skin
   ├─ types/heritage.ts         # domain model
   ├─ hooks/useMediaQuery.ts    # desktop vs phone/tablet switch
   ├─ i18n/
   │  ├─ languages.ts           # 10 locales
   │  └─ translations.ts        # UI string dictionaries + English fallback
   ├─ context/AppStateContext.tsx
   ├─ services/
   │  ├─ heritageService.ts     # catalogue, search, filters, distance
   │  ├─ apiClient.ts           # RAG / CARTO / realtime / voice integration seam
   │  └─ storage.ts             # safe localStorage wrapper
   ├─ data/
   │  ├─ unesco.snapshot.json   # generated from the project datasets
   │  ├─ site-images.json       # generated image URLs + attribution
   │  ├─ tamilNaduSites.ts      # curated Tamil Nadu records
   │  └─ experiences.ts         # demo experiences (clearly labelled)
   ├─ components/
   │  ├─ layout/                # AppShell, Header, Footer, MobileTabBar, LanguageSelect
   │  ├─ ui/                    # Button, Badge, Icon, SmartImage, HeritageArt, States
   │  └─ heritage/              # HeritageCard, MobileHeritageCard, SearchField, CategoryTabs, SaveButton
   └─ pages/
      ├─ HomePage.tsx
      ├─ ExplorePage.tsx
      ├─ SiteDetailPage.tsx
      ├─ MapPage.tsx
      ├─ AssistantPage.tsx
      ├─ PlannerPage.tsx
      ├─ NearbyPage.tsx
      ├─ OfflinePage.tsx
      └─ NotFoundPage.tsx
```

---

## Routes

| Route | Module | What it does |
|---|---|---|
| `/` | 1 — Discovery dashboard | Hero + search, category entry, featured sites, nearby strip, experiences, assistant entry |
| `/explore` | 2 — Heritage Explorer | Search, category / place / provenance filters, sorting, cards |
| `/site/:id` | 3 — Site details | Narrative, dynasty & period, visitor caveats, sources, nearby, save |
| `/map` | 4 — Interactive map | Leaflet + CARTO tiles, markers, list panel, route preview |
| `/assistant` | 5 — AI voice assistant | Mic UI, text chat, language selector, history, suggested questions |
| `/planner` | 6 — Travel planner | Destination, dates, preferences, generated itinerary, save |
| `/nearby` | 7 — Nearby recommendations | Nearby heritage + demo museums/events/food/crafts |
| `/offline` | 8 — Offline guides | Saved places, saved itineraries, guide library (download not implemented) |
| `*` | — | 404 |

Module 9 (language & accessibility) is cross‑cutting: a 10‑locale selector, text scaling,
keyboard focus rings, skip link, semantic landmarks, `aria-live` regions and responsive
layouts at 375 / 768 / 1440 px.

---

## Data provenance

Three provenance tiers are rendered as visible badges everywhere a record appears:

| Badge | Meaning |
|---|---|
| **Verified data** | Taken directly from the project's `WHC001` (World Heritage) and `ICH001` (Intangible Heritage) datasets. Text is not rewritten. |
| **Curated** | Hand‑authored Tamil Nadu entries, written from public reference material and listed with source links. **Not yet reviewed against the HTA RAG corpus.** |
| **Demo** | Placeholder content for UI review. No data source at all. |

### Real data

- `data/raw/whc001.csv` → **45** India World Heritage records (name, description,
  year, criteria, coordinates, images).
- `data/raw/ich001.csv` → **16** India Intangible Cultural Heritage elements.
- Both are read **read‑only** by `tools/extract_unesco.py`; the originals are untouched.
- Lead photographs come from the dataset itself — see **Photographs** below.

### Photographs

The dataset's own photographs are used, not re-collected ones.

1. `tools/audit_whc_images.py` classifies and probes every `Main image` value in
   `whc001.csv`: **42 usable**, **0 invalid**, **3 missing**. Every populated value is a
   `https://whc.unesco.org/document/<id>` link that returns real `image/jpeg` or
   `image/webp` bytes. Full report: [`docs/image-audit.md`](docs/image-audit.md).
2. That endpoint cannot be embedded by a browser cross-origin
   (`ERR_BLOCKED_BY_RESPONSE.NotSameOrigin`), and a Node proxy is answered `403` by
   Cloudflare. So `tools/cache_dataset_images.py` downloads those exact URLs once,
   downscales them to 1600 px and stores them in `public/unesco/` — **8.3 MB for 42
   images**, served same-origin.
3. Display order: cached dataset photo → alternative photo → generated artwork. A
   missing or refused image never renders a broken-image icon.

Curated Tamil Nadu records (not in the dataset) use photographs resolved once from the
public Wikipedia / Wikimedia Commons API, with the file page kept as the licence link.

### Curated data

27 Tamil Nadu records (temples, forts, palaces, archaeology, natural landscapes and
living traditions). Every entry lists its sources and carries the Curated badge.

### Demo data

Museums, festivals, food, crafts and markets in `src/data/experiences.ts`.

### Deliberately absent

No opening hours, ticket prices, crowd levels, weather, transport times or hotel data
are shown anywhere, because no such source is integrated. The UI says so in place of
inventing values.

---

## What is wired to a real service

| Capability | State |
|---|---|
| Heritage catalogue, search, filters, sorting | **Working** — local data |
| Distance between sites | **Working** — haversine straight‑line estimate, labelled as such |
| Map rendering + markers | **Working** — CARTO/OpenStreetMap raster tiles |
| Favourites, saved itineraries, preferences | **Working** — browser `localStorage` |
| Itinerary generation | **Working** — rule‑based over local data, not an LLM |
| Interface language switching | **Working** — 10 locales for UI chrome |
| History Agent / RAG answers | **Connected** — `POST /v1/assistant/query` returns grounded answers with citations; falls back to a labelled catalogue lookup when the backend is not running |
| Nearby Place Agent (CARTO SQL) | **Not connected** — nearby heritage uses local coordinates |
| Real‑Time Agent (weather, crowd, transport) | **Not connected** |
| Speech recognition / voice synthesis | **Not connected** — browser capability is feature‑detected only |
| Offline downloads | **Not implemented** — clearly marked in the UI |

### Where to plug the backend in

`src/services/apiClient.ts` is the single integration seam:

```ts
integrationConfig.apiBaseUrl      // VITE_HTA_API_URL
integrationConfig.ragEndpoint     // POST /chat -> { answer, citations }
integrationConfig.realtimeEndpoint
integrationConfig.voiceEndpoint
integrationConfig.cartoUrlTemplate
```

`askAssistant()` already has the intended RAG request/response shape; it falls back to
the demo reply when no endpoint is configured, so the UI never dead‑ends.

---

## Accessibility notes

- Skip‑to‑content link, semantic landmarks, one `<h1>` per page.
- All controls are native elements (`button`, `select`, `input`, `a`) — no div‑buttons.
- Visible focus ring on every interactive element (`:focus-visible`).
- Live regions for search result counts, language changes and the assistant conversation.
- Text scale control (90–130 %) and `prefers-reduced-motion` support.
- Colour contrast: body text on ivory and maroon/gold pairings were chosen for AA at
  normal text sizes; badges pair a tint with a border and a text label (never colour alone).

---

## Responsive strategy

Desktop (≥ 1024 px) and the compact layout are intentionally different, not merely
reflowed:

| | Desktop | Phone / tablet |
|---|---|---|
| Navigation | Sticky top bar, six sections | Top bar with menu + app-style bottom tab bar (Explore, Map, HTA AI, Nearby, Saved) |
| Cards | Editorial grid, 3 columns, hover lift | Full-bleed photo, two thumb-reach actions (“View on map”, “Add to plan”) |
| Discovery | Wide hero with image composition | Stacked hero, icon search button |
| Side panels | Sticky sidebars (detail, map, planner) | Stacked sections |

Both share the same design tokens, typography and data. The switch is a real
mount-time decision (`useCompactViewport`), so photographs are not downloaded twice.

Verified at 390 px, 820 px and 1440 px with `tools/qa-audit.mjs`
(0 overflowing elements, 0 console errors, 0 failed requests on all 9 routes).

---

## Known limitations

1. Heritage descriptions are English only; the UI chrome is translated. Machine
   translation of verified historical text was rejected on purpose.
2. Curated Tamil Nadu entries need editorial review before release.
3. The map needs network access for tiles; markers and layout still work without them.
4. No tests yet — verification was manual (typecheck, production build, browser pass).
5. `react-router-dom` uses `BrowserRouter`, so the production host needs SPA rewrites.

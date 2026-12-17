# WHC001 image audit

Source: `data/raw/whc001.csv`, column `Main image` (read-only).

## Summary

- Records (India): **45**
- Usable image URLs: **42**
- Unusable URLs: **0**
- No image value: **3**
- URL types: document = 42, empty = 3

## What the URLs actually are

Every populated value is a `https://whc.unesco.org/document/<id>` endpoint,
not a file path. Probed with a browser user agent it answers `200` with an
`image/jpeg` or `image/webp` body, so it is used directly as an `<img src>`
with `referrerPolicy="no-referrer"` to avoid hotlink protection.

## Records

| UNESCO ID | Site | URL type | Probe | Attribution |
|---|---|---|---|---|
| 927 | Ancient Buddhist Site of Sarnath | document | 200 image/jpeg | Archaeological Survey of India |
| 1739 | Maratha Military Landscapes of India | document | 200 image/jpeg | DRONAH |
| 1711 | Moidams – the Mound-Burial System of the Ahom Dynast | document | 200 image/jpeg | Directorate of Archaeology, Government of As |
| 1670 | Sacred Ensembles of the Hoysalas | document | 200 image/jpeg | INTACH Bengaluru Chapter |
| 1375 | Santiniketan | document | 200 image/jpeg | Rabindra Bhavan Archives |
| 1645 | Dholavira: a Harappan City | document | 200 image/jpeg | ASI |
| 1570 | Kakatiya Rudreshwara (Ramappa) Temple, Telangana | document | 200 image/jpeg | ASI |
| 1605 | Jaipur City, Rajasthan | document | 200 image/jpeg | DRONAH |
| 1480 | Victorian Gothic and Art Deco Ensembles of Mumbai | document | 200 image/jpeg | Abha Narain Lambah Associates |
| 1551 | Historic City of Ahmadabad | document | 200 image/jpeg | AMC |
| 1502 | Archaeological Site of Nalanda Mahavihara at Nalanda | document | 200 image/jpeg | Rajneesh Raj |
| 1513 | Khangchendzonga National Park | document | 200 image/jpeg | FEWMD |
| 1321 | The Architectural Work of Le Corbusier, an Outstandi | document | 200 image/jpeg | AONDH |
| 1406 | Great Himalayan National Park Conservation Area | document | 200 image/jpeg | IUCN/Graeme Worboys |
| 922 | Rani-ki-Vav (the Queen’s Stepwell) at Patan, Gujarat | document | 200 image/webp | Archaeological Survey of India |
| 247 | Hill Forts of Rajasthan | document | 200 image/webp | DRONAH |
| 1342 | Western Ghats | document | 200 image/webp | S. Thangaraj Panner Selvam, Forest Ranger, U |
| 1338 | The Jantar Mantar, Jaipur | document | 200 image/webp | DRONAH |
| 231 | Red Fort Complex | document | 200 image/webp | C. Babu Rajeev |
| 945 | Chhatrapati Shivaji Terminus (formerly Victoria Term | document | 200 image/jpeg | UNESCO |
| 1101 | Champaner-Pavagadh Archaeological Park | document | 200 image/webp | — |
| 925 | Rock Shelters of Bhimbetka | document | 200 image/webp | — |
| 1056 | Mahabodhi Temple Complex at Bodh Gaya | document | 200 image/webp | query_squidier |
| 944 | Mountain Railways of India | document | 200 image/webp | OUR PLACE The World Heritage Collection |
| 232 | Humayun's Tomb, Delhi | document | 200 image/jpeg | UNESCO |
| 233 | Qutb Minar and its Monuments, Delhi | document | 200 image/jpeg | UNESCO |
| 524 | Buddhist Monuments at Sanchi | document | 200 image/webp | — |
| 335 | Nanda Devi and Valley of Flowers National Parks | empty | no URL | — |
| 250 | Great Living Chola Temples | empty | no URL | — |
| 244 | Elephanta Caves | document | 200 image/jpeg | UNESCO |
| 452 | Sundarbans National Park | empty | no URL | — |
| 239 | Group of Monuments at Pattadakal | document | 200 image/webp | — |
| 234 | Churches and Convents of Goa | document | 200 image/jpeg | UNESCO |
| 255 | Fatehpur Sikri | document | 200 image/webp | M & G Therin-Weise |
| 241 | Group of Monuments at Hampi | document | 200 image/jpeg | UNESCO |
| 240 | Khajuraho Group of Monuments | document | 200 image/webp | Aneta Ribarska |
| 337 | Kaziranga National Park | document | 200 image/webp | M & G Therin-Weise |
| 340 | Keoladeo National Park | document | 200 image/webp | M & G Therin-Weise |
| 338 | Manas Wildlife Sanctuary | document | 200 image/jpeg | UNESCO |
| 249 | Group of Monuments at Mahabalipuram | document | 200 image/webp | — |
| 246 | Sun Temple, Konârak | document | 200 image/webp | OUR PLACE The World Heritage Collection |
| 242 | Ajanta Caves | document | 200 image/webp | Bruno Poppe |
| 251 | Agra Fort | document | 200 image/webp | Limes.Media/Tim Schnarr |
| 243 | Ellora Caves | document | 200 image/webp | Bruno Poppe |
| 252 | Taj Mahal | document | 200 image/webp | M & G Therin-Weise |

## Records with no image value

- 335 — Nanda Devi and Valley of Flowers National Parks
- 250 — Great Living Chola Temples
- 452 — Sundarbans National Park

## Can the browser use these URLs directly?

No. Two independent limits were observed:

1. **Cross-origin embedding** — Chrome refuses the response with
   `net::ERR_BLOCKED_BY_RESPONSE.NotSameOrigin`.
2. **Node client fingerprint** — a Node/undici fetch (what a Vite dev proxy
   would use) is answered `403 text/html` by Cloudflare, while a plain
   Python HTTP client receives `200 image/jpeg`. A proxy is therefore not a
   reliable fix either.

## UI handling

The same URLs the dataset already records are downloaded **once** by
`tools/cache_dataset_images.py`, downscaled to 1600 px and stored under
`public/unesco/<unescoId>.jpg`, so the browser loads the dataset's own
photograph from the same origin.

Display order:

1. locally cached dataset photograph (`/unesco/<id>.jpg`);
2. the previously resolved alternative photograph, if the local file is
   missing;
3. generated heritage artwork — never a broken-image icon.

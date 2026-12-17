"""
HTA UI - build-time image resolver.

Neither UNESCO dataset exposes a directly usable photograph:
  * WHC001 "Main image" values point at https://whc.unesco.org/document/<id>,
    which returns 403 to external image requests.
  * ICH001 thumbnail URLs on ich.unesco.org drop the connection.

So this script resolves a lead photograph for every catalogue record from the
public Wikipedia / Wikimedia Commons API, and stores the credit + licence link
needed to attribute it. Records with no resolvable image simply fall back to
generated artwork in the UI, which is why missing entries are not fatal.

Output: src/data/site-images.json (keyed by heritage site id)
Source datasets are never modified.

Run: python tools/fetch_site_images.py
"""

from __future__ import annotations

import json
import os
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
UI = os.path.dirname(HERE)
OUT = os.path.join(UI, "src", "data", "site-images.json")
SNAPSHOT = os.path.join(UI, "src", "data", "unesco.snapshot.json")

API = "https://en.wikipedia.org/w/api.php"
UA = "HTA-HeritageTourismAssistant/0.1 (local prototype; image metadata only)"

# Curated Tamil Nadu records: site id -> primary article title.
CURATED = {
    "tn-brihadisvara-thanjavur": "Brihadisvara Temple, Thanjavur",
    "tn-gangaikondacholapuram": "Brihadisvara Temple, Gangaikonda Cholapuram",
    "tn-darasuram-airavatesvara": "Airavatesvara Temple",
    "tn-shore-temple": "Shore Temple",
    "tn-pancha-rathas": "Pancha Rathas",
    "tn-kailasanathar-kanchipuram": "Kailasanathar Temple, Kanchipuram",
    "tn-meenakshi-madurai": "Meenakshi Temple, Madurai",
    "tn-srirangam-ranganathaswamy": "Ranganathaswamy Temple, Srirangam",
    "tn-chidambaram-nataraja": "Thillai Nataraja Temple, Chidambaram",
    "tn-vellore-fort": "Vellore Fort",
    "tn-gingee-fort": "Gingee Fort",
    "tn-fort-dansborg": "Fort Dansborg",
    "tn-thanjavur-maratha-palace": "Thanjavur Maratha Palace",
    "tn-keeladi": "Keeladi",
    "tn-poompuhar": "Poompuhar",
    "tn-point-calimere": "Point Calimere",
    "tn-gulf-of-mannar": "Gulf of Mannar Marine National Park",
    "tn-mudumalai": "Mudumalai National Park",
    "tn-dhanushkodi": "Dhanushkodi",
    "tn-bharatanatyam": "Bharatanatyam",
    "tn-therukoothu": "Therukoothu",
    "tn-karagattam": "Karagattam",
    "tn-silambam": "Silambam",
    "tn-kanchipuram-silk": "Kanchipuram silk sari",
    "tn-swamimalai-bronze": "Swamimalai",
    "tn-tanjore-painting": "Tanjore painting",
    "tn-jallikattu": "Jallikattu",
    "tn-parai-isai": "Parai",
}


def api(params: dict) -> dict:
    query = {**params, "format": "json", "formatversion": "2"}
    url = f"{API}?{urllib.parse.urlencode(query)}"

    for attempt in range(4):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(request, timeout=30) as response:
                return json.loads(response.read().decode("utf-8"))
        except Exception as exc:
            if attempt == 3:
                raise
            wait = 4 * (attempt + 1)
            print(f"     retry {attempt + 1} in {wait}s ({exc})")
            time.sleep(wait)
    return {}


def page_image(title: str) -> dict | None:
    payload = api(
        {
            "action": "query",
            "titles": title,
            "prop": "pageimages|info",
            "piprop": "thumbnail|name",
            "pithumbsize": "1600",
            "iiprop": "url",
            "redirects": "1",
        }
    )
    pages = payload.get("query", {}).get("pages", [])
    if not pages:
        return None
    page = pages[0]
    if page.get("missing"):
        return None

    thumb = page.get("thumbnail") or {}
    name = page.get("pageimage")
    if not thumb.get("source"):
        return None

    return {
        "url": thumb["source"].split("?")[0],
        "file": f"File:{name}" if name else None,
        "creditUrl": (
            f"https://commons.wikimedia.org/wiki/File:{urllib.parse.quote(name.replace(' ', '_'))}"
            if name
            else page.get("canonicalurl")
        ),
        "credit": "Photograph via Wikimedia Commons contributors",
        "licence": "See the linked file page for the exact licence",
        "article": page.get("canonicalurl"),
        "title": page.get("title") or title,
    }


def search_title(query: str) -> str | None:
    payload = api({"action": "query", "list": "search", "srsearch": query, "srlimit": "3"})
    results = payload.get("query", {}).get("search", [])
    return results[0]["title"] if results else None


def resolve(title: str) -> dict | None:
    found = page_image(title)
    if found:
        return found
    time.sleep(1.0)
    fallback = search_title(title)
    if fallback and fallback != title:
        print(f"     -> searching '{title}' resolved article '{fallback}'")
        return page_image(fallback)
    return None


def targets() -> dict[str, str]:
    """site id -> best-guess article title, curated first, then the datasets."""
    mapping = dict(CURATED)

    if os.path.isfile(SNAPSHOT):
        with open(SNAPSHOT, encoding="utf-8") as handle:
            snapshot = json.load(handle)
        for record in snapshot.get("worldHeritage", []):
            mapping.setdefault(f"whc-{record['sourceRecordId']}", record["name"])
        for record in snapshot.get("intangibleHeritage", []):
            mapping.setdefault(f"ich-{record['sourceRecordId']}", record["name"])
    else:
        print(f"warning: snapshot not found at {SNAPSHOT}")

    return mapping


def main() -> None:
    mapping = targets()
    results: dict[str, dict] = {}

    # Keep whatever a previous run already resolved, so re-runs only fill gaps.
    if os.path.isfile(OUT):
        try:
            with open(OUT, encoding="utf-8") as handle:
                previous = json.load(handle)
            for site_id, data in (previous.get("images") or {}).items():
                if site_id in mapping:
                    results[site_id] = data
            print(f"carried over {len(results)} resolved image(s)")
        except Exception as exc:
            print(f"could not read previous results: {exc}")

    misses: list[str] = []
    pending = [key for key in mapping if key not in results]
    print(f"resolving {len(pending)} of {len(mapping)} records\n")

    for index, site_id in enumerate(pending, start=1):
        title = mapping[site_id]
        try:
            data = resolve(title)
        except Exception as exc:
            print(f"[{index}/{len(pending)}] MISS {site_id}: {exc}")
            misses.append(site_id)
            time.sleep(3)
            continue

        if data:
            results[site_id] = data
            print(f"[{index}/{len(pending)}] OK   {site_id:<34} {data['title'][:46]}")
        else:
            print(f"[{index}/{len(pending)}] MISS {site_id:<34} ({title[:46]})")
            misses.append(site_id)

        time.sleep(1.1)  # stay polite to the API

    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(
            {
                "resolved": len(results),
                "missing": misses,
                "note": "Resolved at build time from the Wikipedia/Wikimedia Commons API. "
                "Each entry links to its file page for licence details.",
                "images": results,
            },
            handle,
            ensure_ascii=False,
            indent=2,
        )
    print(f"\nresolved {len(results)}/{len(mapping)} -> {OUT}")


if __name__ == "__main__":
    main()

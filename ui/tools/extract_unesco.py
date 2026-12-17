"""
HTA UI - build-time data extractor.

Reads the EXISTING, UNMODIFIED project datasets and emits a normalised JSON
snapshot that the frontend consumes. Originals are opened read-only.

Inputs (never written to):
  data/raw/whc001.csv     UNESCO World Heritage (WHC001)
  data/raw/ich001.csv     UNESCO Intangible Cultural Heritage (ICH001)
  data/processed/eg0001/eg0001_clean_v1.csv   UNESCO good-practice examples (EG0001)

Output:
  src/data/unesco.snapshot.json

Run:  python tools/extract_unesco.py --inspect    (diagnostics only)
      python tools/extract_unesco.py              (write snapshot)
"""

from __future__ import annotations

import json
import os
import sys

import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
UI = os.path.dirname(HERE)
BASE = os.path.dirname(UI)

WHC = os.path.join(BASE, "data", "raw", "whc001.csv")
ICH = os.path.join(BASE, "data", "raw", "ich001.csv")
EG = os.path.join(BASE, "data", "processed", "eg0001", "eg0001_clean_v1.csv")
OUT_DIR = os.path.join(UI, "src", "data")
OUT = os.path.join(OUT_DIR, "unesco.snapshot.json")

INSPECT = "--inspect" in sys.argv


def load(path: str) -> pd.DataFrame:
    if not os.path.isfile(path):
        sys.exit(f"missing source dataset: {path}")
    return pd.read_csv(path, dtype=str, keep_default_na=False, encoding="utf-8").fillna("")


def clean(value) -> str:
    return " ".join(str(value or "").split())


def point(raw: str):
    raw = clean(raw)
    if not raw:
        return None
    parts = [p.strip() for p in raw.split(",")]
    if len(parts) != 2:
        return None
    try:
        return [round(float(parts[0]), 6), round(float(parts[1]), 6)]
    except ValueError:
        return None


def world_heritage() -> list[dict]:
    whc = load(WHC)
    india = whc[whc["States Parties"].str.contains("India", na=False)]
    print(f"WHC001 rows={len(whc)}  India={len(india)}")
    out = []
    for _, row in india.iterrows():
        out.append(
            {
                "id": f"whc-{clean(row['ID'])}",
                "sourceDataset": "WHC001",
                "sourceRecordId": clean(row["ID"]),
                "uuid": clean(row["UUID"]),
                "name": clean(row["Name (English)"]),
                "summary": clean(row["Short description (English)"]),
                "description": clean(row["Description (English)"]),
                "yearInscribed": clean(row["Year of inscription"]),
                "inscriptionAndExtensionYears": clean(row["Inscription and extension years"]),
                "inDanger": clean(row["In danger"]).lower() in ("true", "yes", "1"),
                "areaHectares": clean(row["Area (hectares)"]),
                "criteria": clean(row["Criteria"]),
                "category": clean(row["Category"]),
                "statesParties": clean(row["States Parties"]),
                "region": clean(row["Region"]),
                "image": clean(row["Main image"]),
                "images": [u.strip() for u in clean(row["Images"]).split(",") if u.strip()],
                "imageAuthor": clean(row["Main image author"]),
                "imageCopyright": clean(row["Main image copyright"]),
                "imageCaption": clean(row["Main image caption (English)"]),
                "point": point(row["geo_point_2d"]),
                "components": clean(row["Components"]),
                "componentCount": clean(row["Number of components"]),
                "sourceUrl": "https://data.unesco.org/explore/assets/whc001/view/",
            }
        )
    return out


ISO_INDIA = "IN"


def has_india(value: str) -> bool:
    """Country column holds ISO 3166-1 alpha-2 codes, comma separated.

    'IN' must be matched as a whole token: 'TN' in this dataset is Tunisia,
    not Tamil Nadu, and substring matching would silently corrupt the filter.
    """
    return ISO_INDIA in {t.strip().upper() for t in str(value).split(",") if t.strip()}


def intangible() -> list[dict]:
    ich = load(ICH)
    col = "Countries"
    print(f"\nICH001 rows={len(ich)}")

    india = ich[ich[col].map(has_india)]
    print(f"ICH India rows={len(india)}")

    tn = ich[ich["Description EN"].str.contains("Tamil Nadu", case=False, na=False)]
    print(f"ICH rows mentioning Tamil Nadu={len(tn)}")
    for _, r in tn.iterrows():
        print(f"   TN-MENTION {clean(r['ICH Public REF'])} | {clean(r['Title EN'])[:70]} | {clean(r['Countries'])}")

    out = []
    for _, row in india.iterrows():
        out.append(
            {
                "id": f"ich-{clean(row['ICH Public REF'])}",
                "sourceDataset": "ICH001",
                "sourceRecordId": clean(row["ICH Public REF"]),
                "uuid": clean(row["UUID"]),
                "name": clean(row["Title EN"]),
                "summary": clean(row["Description EN"]),
                "yearInscribed": clean(row["Inscription Year"]),
                "typeOfElement": clean(row["Type of element EN"]),
                "countries": clean(row["Countries"]),
                "domains": clean(row["Concepts primary names"]),
                "image": clean(row.get("Main image", "")),
                "imageAuthor": clean(row.get("Main Image Author", "")),
                "imageCopyright": clean(row.get("Main Image Copyright", "")),
                "sourceUrl": "https://ich.unesco.org/en/lists",
            }
        )
    for r in sorted(out, key=lambda x: x["name"]):
        print(f"   {r['sourceRecordId']:>5} | {r['name'][:64]:<64} | {r['yearInscribed']} | {r['typeOfElement']}")
    return out


def good_practices() -> list[dict]:
    if not os.path.isfile(EG):
        print("EG0001 not found")
        return []
    eg = load(EG)
    india = eg[eg["Countries"].map(has_india)]
    print(f"\nEG0001 rows={len(eg)}  India={len(india)}")
    out = []
    for _, row in india.iterrows():
        out.append(
            {
                "id": f"eg-{clean(row['Internal ID']) or clean(row['UUID'])[:8]}",
                "sourceDataset": "EG0001",
                "name": clean(row["Title EN"]),
                "summary": clean(row["Introduction EN"]),
                "countries": clean(row["Countries"]),
                "coordinates": clean(row["Coordinates"]),
                "website": clean(row["Website"]),
                "sourceUrl": clean(row["URL"]),
            }
        )
    for r in out:
        print(f"   {r['name'][:80]}")
    return out


def main() -> None:
    whc = world_heritage()
    ich = intangible()
    eg = good_practices()

    if INSPECT:
        print("\n--inspect: no files written")
        return

    os.makedirs(OUT_DIR, exist_ok=True)
    payload = {
        "generatedFrom": {
            "whc001": "data/raw/whc001.csv",
            "ich001": "data/raw/ich001.csv",
            "eg0001": "data/processed/eg0001/eg0001_clean_v1.csv",
            "note": "Read-only extraction. Source datasets were not modified.",
        },
        "worldHeritage": whc,
        "intangibleHeritage": ich,
        "goodPractices": eg,
    }
    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
    print(f"\nwrote {OUT} ({os.path.getsize(OUT)} bytes)")


if __name__ == "__main__":
    main()

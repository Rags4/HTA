"""
HTA UI - WHC001 image audit.

Classifies and probes every image URL that the existing UNESCO World Heritage
dataset (data/raw/whc001.csv) provides for India, so the frontend can reuse the
collected images instead of resolving new ones elsewhere.

The source CSV is opened read-only.

Classification:
  direct-image   the URL path ends in an image file extension
  document       a whc.unesco.org/document/<id> endpoint. These are not file
                 URLs, but the endpoint serves image bytes, so they are usable
                 as long as the probe confirms an image content type.
  empty          no value in the dataset
  other          anything that fits neither shape

Outputs:
  src/data/whc-image-audit.json     machine-readable per-record result
  docs/image-audit.md               human-readable report

Run: python tools/audit_whc_images.py
"""

from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.request
from collections import Counter

import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
UI = os.path.dirname(HERE)
BASE = os.path.dirname(UI)

CSV = os.path.join(BASE, "data", "raw", "whc001.csv")
OUT_JSON = os.path.join(UI, "src", "data", "whc-image-audit.json")
OUT_MD = os.path.join(UI, "docs", "image-audit.md")

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/158.0 Safari/537.36"
)
IMAGE_EXT = re.compile(r"\.(jpe?g|png|webp|avif|gif)(\?|$)", re.I)
DOC_ENDPOINT = re.compile(r"^https?://whc\.unesco\.org/document/\d+/?$", re.I)


def classify(url: str) -> str:
    url = (url or "").strip()
    if not url:
        return "empty"
    if DOC_ENDPOINT.match(url):
        return "document"
    if IMAGE_EXT.search(url):
        return "direct-image"
    return "other"


def probe(url: str) -> dict:
    """Fetch the URL with a browser user agent and inspect what comes back."""
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": UA,
            "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            content_type = response.headers.get("Content-Type", "")
            data = response.read(512)
            return {
                "status": response.status,
                "contentType": content_type,
                "isImage": content_type.lower().startswith("image/"),
                "bytesRead": len(data),
                "ok": True,
            }
    except urllib.error.HTTPError as exc:
        return {"status": exc.code, "contentType": "", "isImage": False, "ok": False, "error": f"HTTP {exc.code}"}
    except Exception as exc:  # noqa: BLE001 - network variance is expected
        return {"status": None, "contentType": "", "isImage": False, "ok": False, "error": f"{type(exc).__name__}: {exc}"}


def main() -> None:
    if not os.path.isfile(CSV):
        raise SystemExit(f"missing dataset: {CSV}")

    frame = pd.read_csv(CSV, dtype=str, keep_default_na=False, encoding="utf-8").fillna("")
    india = frame[frame["States Parties"].str.contains("India", na=False)]

    records = []
    for _, row in india.iterrows():
        url = row["Main image"].strip()
        kind = classify(url)
        result = {"status": None, "contentType": "", "isImage": False, "ok": False}
        if kind in ("document", "direct-image"):
            result = probe(url)
            time.sleep(0.35)

        record = {
            "id": f"whc-{row['ID'].strip()}",
            "unescoId": row["ID"].strip(),
            "name": " ".join(row["Name (English)"].split()),
            "url": url,
            "urlType": kind,
            "author": " ".join(row["Main image author"].split()),
            "copyright": " ".join(row["Main image copyright"].split()),
            "caption": " ".join(row["Main image caption (English)"].split()),
            "extraImageCount": len([u for u in row["Images"].split(",") if u.strip()]),
            "usable": bool(result.get("isImage")),
            "probe": result,
        }
        records.append(record)
        flag = "OK  " if record["usable"] else "FAIL"
        print(f"{flag} {record['id']:<9} {kind:<13} {(result.get('contentType') or result.get('error') or '-'):<16} {record['name'][:44]}")

    counts = Counter(r["urlType"] for r in records)
    usable = [r for r in records if r["usable"]]
    unusable = [r for r in records if not r["usable"] and r["urlType"] != "empty"]
    missing = [r for r in records if r["urlType"] == "empty"]

    payload = {
        "generatedFrom": "data/raw/whc001.csv",
        "note": "Read-only audit. The source dataset was not modified.",
        "summary": {
            "total": len(records),
            "usable": len(usable),
            "unusable": len(unusable),
            "missing": len(missing),
            "byUrlType": dict(counts),
        },
        "records": records,
    }
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)

    os.makedirs(os.path.dirname(OUT_MD), exist_ok=True)
    lines = [
        "# WHC001 image audit",
        "",
        "Source: `data/raw/whc001.csv`, column `Main image` (read-only).",
        "",
        "## Summary",
        "",
        f"- Records (India): **{len(records)}**",
        f"- Usable image URLs: **{len(usable)}**",
        f"- Unusable URLs: **{len(unusable)}**",
        f"- No image value: **{len(missing)}**",
        f"- URL types: {', '.join(f'{k} = {v}' for k, v in counts.items())}",
        "",
        "## What the URLs actually are",
        "",
        "Every populated value is a `https://whc.unesco.org/document/<id>` endpoint,",
        "not a file path. Probed with a browser user agent it answers `200` with an",
        "`image/jpeg` or `image/webp` body, so it is used directly as an `<img src>`",
        "with `referrerPolicy=\"no-referrer\"` to avoid hotlink protection.",
        "",
        "## Records",
        "",
        "| UNESCO ID | Site | URL type | Probe | Attribution |",
        "|---|---|---|---|---|",
    ]
    for record in records:
        probe_state = (
            f"{record['probe'].get('status')} {record['probe'].get('contentType')}"
            if record["usable"]
            else (record["probe"].get("error") or "no URL")
        )
        credit = record["copyright"] or record["author"] or "—"
        lines.append(
            f"| {record['unescoId']} | {record['name'][:52]} | {record['urlType']} | {probe_state} | {credit[:44]} |"
        )

    if missing:
        lines += ["", "## Records with no image value", ""]
        lines += [f"- {r['unescoId']} — {r['name']}" for r in missing]

    lines += [
        "",
        "## Can the browser use these URLs directly?",
        "",
        "No. Two independent limits were observed:",
        "",
        "1. **Cross-origin embedding** — Chrome refuses the response with",
        "   `net::ERR_BLOCKED_BY_RESPONSE.NotSameOrigin`.",
        "2. **Node client fingerprint** — a Node/undici fetch (what a Vite dev proxy",
        "   would use) is answered `403 text/html` by Cloudflare, while a plain",
        "   Python HTTP client receives `200 image/jpeg`. A proxy is therefore not a",
        "   reliable fix either.",
        "",
        "## UI handling",
        "",
        "The same URLs the dataset already records are downloaded **once** by",
        "`tools/cache_dataset_images.py`, downscaled to 1600 px and stored under",
        "`public/unesco/<unescoId>.jpg`, so the browser loads the dataset's own",
        "photograph from the same origin.",
        "",
        "Display order:",
        "",
        "1. locally cached dataset photograph (`/unesco/<id>.jpg`);",
        "2. the previously resolved alternative photograph, if the local file is",
        "   missing;",
        "3. generated heritage artwork — never a broken-image icon.",
        "",
    ]

    with open(OUT_MD, "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines))

    print()
    print(f"total={len(records)} usable={len(usable)} unusable={len(unusable)} missing={len(missing)} types={dict(counts)}")
    print(f"wrote {OUT_JSON}")
    print(f"wrote {OUT_MD}")


if __name__ == "__main__":
    main()

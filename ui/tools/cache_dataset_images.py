"""
HTA UI - cache the WHC001 photographs locally.

The dataset's "Main image" values point at https://whc.unesco.org/document/<id>.
That endpoint does serve real image bytes, but it cannot be embedded by a browser
cross-origin (ERR_BLOCKED_BY_RESPONSE.NotSameOrigin) and it rejects Node/undici
clients with 403. A server-side proxy therefore does not help either.

So the images are fetched once, here, with a plain Python client, downscaled and
stored inside the app as same-origin assets. Nothing is re-collected: these are
exactly the URLs the project dataset already lists.

Outputs:
  public/unesco/<unescoId>.jpg        optimised photograph
  src/data/dataset-images.json        site id -> local path + attribution

Run: python tools/cache_dataset_images.py [--max-width 1600] [--force]
"""

from __future__ import annotations

import argparse
import io
import json
import os
import time
import urllib.request

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
UI = os.path.dirname(HERE)
AUDIT = os.path.join(UI, "src", "data", "whc-image-audit.json")
OUT_DIR = os.path.join(UI, "public", "unesco")
OUT_JSON = os.path.join(UI, "src", "data", "dataset-images.json")

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/158.0 Safari/537.36"
)


def fetch(url: str) -> bytes:
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": UA,
            "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
        },
    )
    with urllib.request.urlopen(request, timeout=45) as response:
        return response.read()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--max-width", type=int, default=1600)
    parser.add_argument("--quality", type=int, default=82)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    if not os.path.isfile(AUDIT):
        raise SystemExit(f"run tools/audit_whc_images.py first — missing {AUDIT}")

    with open(AUDIT, encoding="utf-8") as handle:
        audit = json.load(handle)

    os.makedirs(OUT_DIR, exist_ok=True)

    previous: dict[str, dict] = {}
    if os.path.isfile(OUT_JSON):
        try:
            with open(OUT_JSON, encoding="utf-8") as handle:
                previous = json.load(handle).get("images", {})
        except Exception:
            previous = {}

    images: dict[str, dict] = {}
    total_bytes = 0
    failed: list[str] = []

    for record in audit["records"]:
        if not record["usable"]:
            continue

        site_id = record["id"]
        unesco_id = record["unescoId"]
        target = os.path.join(OUT_DIR, f"{unesco_id}.jpg")
        public_path = f"/unesco/{unesco_id}.jpg"

        if os.path.isfile(target) and not args.force and site_id in previous:
            images[site_id] = previous[site_id]
            total_bytes += os.path.getsize(target)
            print(f"skip {unesco_id:>5}  already cached")
            continue

        try:
            raw = fetch(record["url"])
            with Image.open(io.BytesIO(raw)) as image:
                image = image.convert("RGB")
                if image.width > args.max_width:
                    ratio = args.max_width / image.width
                    image = image.resize((args.max_width, int(image.height * ratio)), Image.LANCZOS)
                image.save(target, "JPEG", quality=args.quality, optimize=True, progressive=True)
                width, height = image.size
        except Exception as exc:  # noqa: BLE001 - network/decoder variance is expected
            print(f"FAIL {unesco_id:>5}  {record['name'][:40]}  ({exc})")
            failed.append(site_id)
            time.sleep(1.0)
            continue

        size = os.path.getsize(target)
        total_bytes += size
        images[site_id] = {
            "src": public_path,
            "width": width,
            "height": height,
            "bytes": size,
            "author": record["author"],
            "copyright": record["copyright"],
            "caption": record["caption"],
            "datasetUrl": record["url"],
        }
        print(f"ok   {unesco_id:>5}  {size // 1024:>4} KB  {width}x{height}  {record['name'][:44]}")
        time.sleep(0.4)

    with open(OUT_JSON, "w", encoding="utf-8") as handle:
        json.dump(
            {
                "source": "data/raw/whc001.csv (column: Main image)",
                "note": "Downloaded once from the URL the dataset already records, then "
                "downscaled and stored under public/unesco so the browser can load "
                "the dataset's own photograph from the same origin.",
                "count": len(images),
                "failed": failed,
                "images": images,
            },
            handle,
            ensure_ascii=False,
            indent=2,
        )

    print()
    print(f"cached {len(images)} images, {total_bytes / (1024 * 1024):.1f} MB total -> {OUT_DIR}")
    if failed:
        print(f"failed: {', '.join(failed)}")


if __name__ == "__main__":
    main()

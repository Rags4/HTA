"""Build the OSM POI store from a Geofabrik extract.

Reads an `.osm.pbf` file, keeps **nodes** carrying tourism/amenity/transport/
heritage tags inside a rectangular bounding box, and writes a Parquet file that
DuckDB queries directly, plus a `pois.meta.json` sidecar describing exactly what
the extract is (and is not).

The rectangle is **not** a state boundary: it includes parts of Karnataka,
Andhra Pradesh, Kerala and Telangana alongside Tamil Nadu and Puducherry.

Why nodes only: resolving way geometries needs a node-location cache that would
be several GB for India, which this 16 GB laptop cannot hold. Most POIs a
traveller needs (hotels, restaurants, museums, stations, toilets, viewpoints)
are mapped as nodes; large features mapped as ways are simply not in the store,
and the endpoint says so rather than pretending otherwise.

Usage
-----
    python backend/tools/ingest_osm_pois.py \
        --input data/raw/osm/india-latest.osm.pbf \
        --output data/processed/osm/pois.parquet

Exit codes: 0 success, 2 the input file is missing or unreadable.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any, Sequence

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

# A RECTANGLE, not an administrative boundary. It spans Tamil Nadu and
# Puducherry but also parts of Karnataka (Bengaluru, Mysuru), Andhra Pradesh
# (Tirupati), Kerala (Kochi, Thiruvananthapuram) and Telangana's southern edge.
# Clipping to state outlines would need a boundary polygon, which this stage
# does not ship; the metadata says "rectangular extract" instead of guessing.
DEFAULT_BBOX = (75.5, 7.8, 80.6, 14.0)  # min_lng, min_lat, max_lng, max_lat

# Only nodes are read: resolving way geometry needs a node-location cache that
# does not fit in 16 GB of RAM (see the README).
INGESTED_OSM_TYPES = ("node",)

META_FILENAME = "pois.meta.json"

SOURCE = "openstreetmap"
LICENCE = "ODbL-1.0"
ATTRIBUTION = "© OpenStreetMap contributors"

# Tag rules, most specific first. Shops are deliberately excluded: they dominate
# the volume and are not what a heritage traveller needs nearby.
_RULES: tuple[tuple[str, frozenset[str], str], ...] = (
    ("tourism", frozenset({"hotel", "hostel", "guest_house", "motel", "resort", "apartment", "camp_site"}), "lodging"),
    ("tourism", frozenset({"museum"}), "museum"),
    ("tourism", frozenset({"attraction", "viewpoint", "artwork", "gallery"}), "attraction"),
    ("tourism", frozenset({"information"}), "information"),
    ("amenity", frozenset({"restaurant", "cafe", "fast_food", "food_court"}), "food"),
    ("amenity", frozenset({"toilets"}), "toilets"),
    ("amenity", frozenset({"parking", "parking_entrance"}), "parking"),
    ("amenity", frozenset({"bank", "atm", "bureau_de_change"}), "finance"),
    ("amenity", frozenset({"hospital", "clinic", "pharmacy", "doctors"}), "health"),
    ("amenity", frozenset({"place_of_worship"}), "worship"),
    ("amenity", frozenset({"bus_station"}), "transport.bus"),
    ("amenity", frozenset({"taxi"}), "transport.taxi"),
    ("railway", frozenset({"station", "halt", "tram_stop", "subway_entrance"}), "transport.rail"),
)

_KEEP_TAGS = (
    "name",
    "tourism",
    "amenity",
    "historic",
    "heritage",
    "railway",
    "public_transport",
    "highway",
    "opening_hours",
    "wheelchair",
    "phone",
    "website",
    "cuisine",
    "addr:city",
    "addr:street",
    "operator",
)


def classify(tags: Any) -> str | None:
    """Normalized category for an OSM node, or None when it is not a POI."""
    for key, values, category in _RULES:
        if tags.get(key) in values:
            return category

    if tags.get("highway") == "bus_stop":
        return "transport.bus"
    if tags.get("public_transport") in {"station", "platform"}:
        return "transport.station"
    historic = tags.get("historic")
    if historic and historic != "no":
        return "historic"
    if tags.get("heritage"):
        return "heritage"
    return None


def inside(bbox: tuple[float, float, float, float], lat: float, lng: float) -> bool:
    min_lng, min_lat, max_lng, max_lat = bbox
    return min_lng <= lng <= max_lng and min_lat <= lat <= max_lat


def write_meta(
    parquet_path: Path,
    *,
    bbox: Sequence[float],
    pois: int,
    named: int,
    source_file: str | None,
    source_bytes: int | None,
    built_at: str,
    reconstructed: bool = False,
) -> Path:
    """Write the sidecar the API reports as its coverage metadata."""
    meta = {
        "scope": "rectangular_extract",
        "bbox": [float(value) for value in bbox],
        "bbox_order": ["min_lng", "min_lat", "max_lng", "max_lat"],
        "osm_types": list(INGESTED_OSM_TYPES),
        "excluded_osm_types": ["way", "relation"],
        "administrative_clip": False,
        "pois": pois,
        "named": named,
        "unnamed": pois - named,
        "source": "openstreetmap",
        "source_file": source_file,
        "source_bytes": source_bytes,
        "attribution": "© OpenStreetMap contributors",
        "licence": "ODbL-1.0",
        "built_at": built_at,
        "reconstructed": reconstructed,
        "note": (
            "Node-based OpenStreetMap POIs inside a rectangle, not an "
            "administrative boundary. The rectangle spans Tamil Nadu and "
            "Puducherry plus parts of neighbouring states. Ways and relations "
            "are excluded, so this count is not the region's total POI count."
        ),
    }
    target = parquet_path.parent / META_FILENAME
    target.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return target


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Ingest OSM POIs into Parquet.")
    parser.add_argument("--input", default=str(BACKEND_ROOT.parent / "data" / "raw" / "osm" / "india-latest.osm.pbf"))
    parser.add_argument("--output", default=str(BACKEND_ROOT.parent / "data" / "processed" / "osm" / "pois.parquet"))
    parser.add_argument("--bbox", default=",".join(str(v) for v in DEFAULT_BBOX))
    parser.add_argument("--limit", type=int, default=0, help="stop after N POIs (debugging)")
    parser.add_argument(
        "--write-meta",
        action="store_true",
        help="only (re)write pois.meta.json from an existing parquet, without scanning",
    )
    args = parser.parse_args(argv)

    source = Path(args.input)
    output = Path(args.output)

    bbox = tuple(float(part) for part in args.bbox.split(","))  # type: ignore[assignment]
    if len(bbox) != 4:
        print("error: --bbox needs minLng,minLat,maxLng,maxLat", file=sys.stderr)
        return 2

    if args.write_meta:
        if not output.is_file():
            print(f"error: no parquet to describe: {output}", file=sys.stderr)
            return 2
        import pyarrow.parquet as pq
        from datetime import datetime, timezone

        table = pq.read_table(output, columns=["name"])
        total = table.num_rows
        named = total - table.column("name").null_count
        meta_path = write_meta(
            output,
            bbox=bbox,
            pois=total,
            named=named,
            source_file=source.name if source.is_file() else None,
            source_bytes=source.stat().st_size if source.is_file() else None,
            built_at=datetime.fromtimestamp(output.stat().st_mtime, timezone.utc).isoformat(),
            reconstructed=True,
        )
        print(f"wrote {meta_path} ({total:,} POIs, {named:,} named, bbox={bbox})")
        return 0

    if not source.is_file():
        print(f"error: extract not found: {source}", file=sys.stderr)
        return 2

    import osmium  # imported lazily so --help works without the package

    rows: list[tuple] = []
    stats = {"nodes": 0, "matched": 0, "unnamed": 0}

    class Handler(osmium.SimpleHandler):
        def node(self, node: Any) -> None:
            stats["nodes"] += 1
            if stats["nodes"] % 5_000_000 == 0:
                print(f"  … {stats['nodes']:,} nodes scanned, {len(rows):,} POIs", flush=True)
            tags = node.tags
            if not len(tags):
                return
            category = classify(tags)
            if category is None:
                return
            location = node.location
            if not location.valid():
                return
            lat, lng = location.lat, location.lon
            if not inside(bbox, lat, lng):
                return
            name = tags.get("name")
            if not name:
                stats["unnamed"] += 1
            kept = {key: tags.get(key) for key in _KEEP_TAGS if tags.get(key) is not None}
            rows.append(
                (
                    "node",
                    int(node.id),
                    name,
                    category,
                    round(lat, 7),
                    round(lng, 7),
                    json.dumps(kept, ensure_ascii=False),
                    SOURCE,
                    LICENCE,
                    ATTRIBUTION,
                )
            )
            stats["matched"] += 1
            if args.limit and len(rows) >= args.limit:
                raise SystemExit(0)

    print(f"reading {source} ({source.stat().st_size/1e6:.0f} MB), bbox={bbox}", flush=True)
    started = time.perf_counter()
    handler = Handler()
    try:
        handler.apply_file(str(source), locations=False)
    except SystemExit:
        pass
    elapsed = time.perf_counter() - started

    if not rows:
        print("error: no POIs matched; check the bbox", file=sys.stderr)
        return 2

    import pyarrow as pa
    import pyarrow.parquet as pq

    table = pa.table(
        {
            "osm_type": pa.array([r[0] for r in rows], pa.string()),
            "osm_id": pa.array([r[1] for r in rows], pa.int64()),
            "name": pa.array([r[2] for r in rows], pa.string()),
            "category": pa.array([r[3] for r in rows], pa.string()),
            "lat": pa.array([r[4] for r in rows], pa.float64()),
            "lng": pa.array([r[5] for r in rows], pa.float64()),
            "tags": pa.array([r[6] for r in rows], pa.string()),
            "source": pa.array([r[7] for r in rows], pa.string()),
            "licence": pa.array([r[8] for r in rows], pa.string()),
            "attribution": pa.array([r[9] for r in rows], pa.string()),
        }
    )

    output.parent.mkdir(parents=True, exist_ok=True)
    pq.write_table(table, output, compression="zstd")

    from datetime import datetime, timezone

    meta_path = write_meta(
        output,
        bbox=bbox,
        pois=len(rows),
        named=len(rows) - stats["unnamed"],
        source_file=source.name,
        source_bytes=source.stat().st_size,
        built_at=datetime.now(timezone.utc).isoformat(),
    )

    counts: dict[str, int] = {}
    for row in rows:
        counts[row[3]] = counts.get(row[3], 0) + 1

    print(f"scanned {stats['nodes']:,} nodes in {elapsed:.0f}s", flush=True)
    print(f"kept {len(rows):,} POIs ({stats['unnamed']:,} without a name)", flush=True)
    print(f"wrote {output} ({output.stat().st_size/1e6:.1f} MB)", flush=True)
    print(f"wrote {meta_path}", flush=True)
    for category, count in sorted(counts.items(), key=lambda item: -item[1]):
        print(f"  {category:<18} {count:,}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""DuckDB-backed OSM POI store.

The ingest script writes a Parquet file; DuckDB queries it directly, so there is
no second copy of the data and no server process. Distances are true haversine
metres computed in SQL, and the bounding-box prefilter keeps every query cheap
even on a laptop.

Only *declared* data is returned: no POI is generated, merged or renamed here.
"""

from __future__ import annotations

import math
import threading
from pathlib import Path
from typing import Any, Sequence

ATTRIBUTION = "© OpenStreetMap contributors"
LICENCE = "ODbL-1.0"

# Fallback metadata when no sidecar was written. The ingest defaults are a
# RECTANGLE that also covers parts of Karnataka, Andhra Pradesh, Kerala and
# Telangana — never describe it as a Tamil Nadu boundary.
DEFAULT_EXTRACT_BBOX = (75.5, 7.8, 80.6, 14.0)
_META_FILENAME = "pois.meta.json"

_EARTH_RADIUS_M = 6_371_000


class PoiStore:
    """Read-only queries over `pois.parquet`."""

    __slots__ = ("_path", "_con", "_lock", "_meta")

    def __init__(self, parquet_path: Path) -> None:
        import duckdb

        if not parquet_path.is_file():
            raise FileNotFoundError(parquet_path)

        self._path = parquet_path
        self._lock = threading.Lock()
        self._meta = _load_meta(parquet_path)
        self._con = duckdb.connect(database=":memory:")
        escaped = str(parquet_path).replace("'", "''")
        self._con.execute(
            f"CREATE OR REPLACE VIEW pois AS SELECT * FROM read_parquet('{escaped}')"
        )

    # -- metadata --------------------------------------------------------
    @property
    def path(self) -> Path:
        return self._path

    def coverage(self) -> dict[str, Any]:
        """What this dataset actually is, stated without over-claiming.

        Sourced from `pois.meta.json` when the ingest wrote one; otherwise the
        defaults describe the same rectangle and the same node-only rule.
        """
        meta = self._meta or {}
        bbox = meta.get("bbox") or list(DEFAULT_EXTRACT_BBOX)
        return {
            "scope": "rectangular_extract",
            "bbox": [float(value) for value in bbox],
            "bbox_order": ["min_lng", "min_lat", "max_lng", "max_lat"],
            "administrative_clip": False,
            "osm_types": meta.get("osm_types") or ["node"],
            "excluded_osm_types": ["way", "relation"],
            "source": "openstreetmap",
            "source_file": meta.get("source_file"),
            "built_at": meta.get("built_at"),
            "note": (
                "Node-based OpenStreetMap POIs inside a rectangle, not an "
                "administrative boundary. The rectangle spans Tamil Nadu and "
                "Puducherry plus parts of neighbouring states (Karnataka, "
                "Andhra Pradesh, Kerala). Ways and relations are excluded, so "
                "this count is not the region's total POI count."
            ),
        }

    def counts(self) -> dict[str, Any]:
        with self._lock:
            total = self._con.execute("SELECT count(*) FROM pois").fetchone()[0]
            named = self._con.execute(
                "SELECT count(*) FROM pois WHERE name IS NOT NULL"
            ).fetchone()[0]
        return {"pois": int(total), "named": int(named), "unnamed": int(total - named)}

    def categories(self) -> list[str]:
        with self._lock:
            rows = self._con.execute(
                "SELECT category, count(*) FROM pois GROUP BY 1 ORDER BY 2 DESC"
            ).fetchall()
        return [row[0] for row in rows]

    # -- queries ---------------------------------------------------------
    def nearby(
        self,
        lat: float,
        lng: float,
        radius_m: int = 5000,
        categories: Sequence[str] | None = None,
        limit: int = 25,
    ) -> list[dict[str, Any]]:
        """POIs within `radius_m`, nearest first."""
        # Bound the entire spherical search circle before exact haversine filtering.
        angle = radius_m / _EARTH_RADIUS_M
        lat_delta = math.degrees(angle)
        lng_delta = (180.0 if abs(lat) + lat_delta >= 90 else
                     math.degrees(math.asin(math.sin(angle) / math.cos(math.radians(lat)))))

        category_clause = ""
        if categories:
            placeholders = ", ".join("?" for _ in categories)
            category_clause = f" AND category IN ({placeholders})"

        sql = f"""
            SELECT * FROM (
                SELECT osm_type, osm_id, name, category, lat, lng, tags,
                       {_EARTH_RADIUS_M} * 2 * asin(sqrt(
                           power(sin(radians(? - lat) / 2), 2)
                         + cos(radians(?)) * cos(radians(lat))
                           * power(sin(radians(? - lng) / 2), 2)
                       )) AS distance_m
                FROM pois
                WHERE lat BETWEEN ? AND ?
                  AND lng BETWEEN ? AND ?
                  {category_clause}
            )
            WHERE distance_m <= ?
            ORDER BY distance_m
            LIMIT ?
        """
        # The two haversine anchors come before the bbox parameters in the SQL.
        ordered = [lat, lat, lng, lat - lat_delta, lat + lat_delta, lng - lng_delta, lng + lng_delta]
        if categories:
            ordered.extend(categories)
        ordered.extend([radius_m, limit])

        with self._lock:
            rows = self._con.execute(sql, ordered).fetchall()

        return [
            {
                "osm_type": row[0],
                "osm_id": row[1],
                "name": row[2],
                "category": row[3],
                "lat": row[4],
                "lng": row[5],
                "distance_m": round(float(row[7]), 1),
                "attributes": _safe_json(row[6]),
                "source": "openstreetmap",
                "licence": LICENCE,
                "attribution": ATTRIBUTION,
            }
            for row in rows
        ]

    def close(self) -> None:
        try:
            self._con.close()
        except Exception:  # pragma: no cover - best effort
            pass


def _load_meta(parquet_path: Path) -> dict[str, Any] | None:
    """Read the ingest sidecar if it exists; never fail the store over it."""
    import json

    sidecar = parquet_path.parent / _META_FILENAME
    if not sidecar.is_file():
        return None
    try:
        value = json.loads(sidecar.read_text(encoding="utf-8"))
        return value if isinstance(value, dict) else None
    except (OSError, ValueError):
        return None


def _safe_json(raw: Any) -> dict[str, Any]:
    import json

    if not raw:
        return {}
    try:
        value = json.loads(raw)
        return value if isinstance(value, dict) else {}
    except (TypeError, ValueError):
        return {}

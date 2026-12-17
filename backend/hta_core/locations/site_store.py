"""Heritage-site store backed by the UNESCO GeoJSON.

Reads `data/raw/whc001.geojson` **once** and keeps a compact, normalized list in
memory (≈1,273 small records). The 24 MB source document is discarded after
parsing, so the process retains kilobytes rather than the raw tree.

Rules:
  * No value is invented. A missing country, date or coordinate stays `None`.
  * Coordinates are validated; invalid ones are dropped with a reason instead of
    being silently used.
  * Records without coordinates are still returned by the API — only the map
    skips them.
  * Provenance (source record id, licence, attribution) travels with the data.
"""

from __future__ import annotations

import ast
import json
import logging
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable

logger = logging.getLogger("hta.locations")

SOURCE_NAME = "UNESCO World Heritage List (whc001)"
LICENCE = "© UNESCO World Heritage Centre — non-commercial use with attribution"
ATTRIBUTION = "Data: UNESCO World Heritage Centre · https://whc.unesco.org/en/list/"

_NULLS = {"", "none", "null", "nan"}


def _text(value: Any) -> str | None:
    """Return a clean string, or None for placeholder/null values."""
    if value is None:
        return None
    text = str(value).strip()
    if not text or text.lower() in _NULLS:
        return None
    return text


def _parse_list(value: Any) -> tuple[str, ...]:
    """Parse `"['Denmark']"` (a Python-repr string) or a real list."""
    if value is None:
        return ()
    if isinstance(value, (list, tuple)):
        return tuple(str(item).strip() for item in value if str(item).strip())
    text = str(value).strip()
    if not text or text.lower() in _NULLS:
        return ()
    if text.startswith("[") and text.endswith("]"):
        try:
            parsed = ast.literal_eval(text)
        except (ValueError, SyntaxError):
            parsed = None
        if isinstance(parsed, (list, tuple)):
            return tuple(str(item).strip() for item in parsed if str(item).strip())
        # Fallback for malformed literals.
        inner = text[1:-1]
        return tuple(part.strip().strip("'\"") for part in inner.split(",") if part.strip())
    return (text,)


def _as_int(value: Any) -> int | None:
    text = _text(value)
    if text is None:
        return None
    try:
        return int(float(text))
    except ValueError:
        return None


def _coord(value: Any) -> tuple[float, float, str]:
    """Return (lat, lng, quality). quality is 'ok' | 'invalid' | 'missing'."""
    if not isinstance(value, dict):
        return (0.0, 0.0, "missing")
    lng, lat = value.get("lon"), value.get("lat")
    if lng is None or lat is None:
        return (0.0, 0.0, "missing")
    try:
        lng_f, lat_f = float(lng), float(lat)
    except (TypeError, ValueError):
        return (0.0, 0.0, "invalid")
    if not (-180.0 <= lng_f <= 180.0 and -90.0 <= lat_f <= 90.0):
        return (0.0, 0.0, "invalid")
    if lng_f == 0.0 and lat_f == 0.0:
        return (0.0, 0.0, "invalid")
    return (lat_f, lng_f, "ok")


@dataclass(frozen=True, slots=True)
class SiteRecord:
    id: str
    name: str
    countries: tuple[str, ...]
    iso_codes: tuple[str, ...]
    region: str | None
    category: str
    lat: float | None
    lng: float | None
    coordinate_quality: str
    year_inscribed: int | None
    in_danger: bool
    components_count: int | None
    description: str | None
    image_url: str | None
    source_record_id: str
    unesco_url: str

    @property
    def country(self) -> str | None:
        return self.countries[0] if self.countries else None

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "country": self.country,
            "countries": list(self.countries),
            "iso_codes": list(self.iso_codes),
            "region": self.region,
            "category": self.category,
            "lat": self.lat,
            "lng": self.lng,
            "coordinate_quality": self.coordinate_quality,
            "year_inscribed": self.year_inscribed,
            "in_danger": self.in_danger,
            "components_count": self.components_count,
            "description": self.description,
            "image_url": self.image_url,
            "source_record_id": self.source_record_id,
            "unesco_url": self.unesco_url,
        }


def _image_url(value: Any) -> str | None:
    """Keep only http(s) image URLs that a browser can actually embed.

    The UNESCO CDN answers cross-origin requests with
    ERR_BLOCKED_BY_RESPONSE, so those URLs are dropped rather than shipped to
    the UI where they would render as broken images.
    """
    text = _text(value)
    if not text or not text.lower().startswith(("http://", "https://")):
        return None
    if "whc.unesco.org" in text or "ich.unesco.org" in text:
        return None
    return text


class SiteStore:
    """Immutable, in-memory view of the UNESCO property list."""

    __slots__ = ("_sites", "_by_id", "_source_path", "_loaded_at_bytes", "_lock")

    def __init__(self, sites: list[SiteRecord], source_path: Path, source_bytes: int) -> None:
        self._sites = tuple(sites)
        self._by_id = {site.id: site for site in sites}
        self._source_path = source_path
        self._loaded_at_bytes = source_bytes
        self._lock = threading.Lock()

    # -- loading ---------------------------------------------------------
    @classmethod
    def from_geojson(cls, path: Path) -> "SiteStore":
        raw = json.loads(path.read_text(encoding="utf-8"))
        features = raw.get("features") or []
        records: list[SiteRecord] = []

        for feature in features:
            props = (feature or {}).get("properties") or {}
            record_id = _text(props.get("id_no"))
            name = _text(props.get("name_en"))
            if not record_id or not name:
                # Cannot identify the record; skipping is safer than inventing.
                continue

            coordinates = _text_geo(feature, props)
            lat, lng, quality = _coord(coordinates)

            category = _text(props.get("category")) or "Unknown"
            year = _as_int(props.get("date_inscribed"))

            records.append(
                SiteRecord(
                    id=f"whc-{record_id}",
                    name=name,
                    countries=_parse_list(props.get("states_names")),
                    iso_codes=_parse_list(props.get("iso_codes")),
                    region=_text(props.get("region")),
                    category=category,
                    lat=lat if quality == "ok" else None,
                    lng=lng if quality == "ok" else None,
                    coordinate_quality=quality,
                    year_inscribed=year,
                    in_danger=(_text(props.get("danger")) or "").lower() == "true",
                    components_count=_as_int(props.get("components_count")),
                    description=_short_description(props),
                    image_url=_image_url(props.get("main_image_url")),
                    source_record_id=record_id,
                    unesco_url=f"https://whc.unesco.org/en/list/{record_id}/",
                )
            )

        # Free the parsed document before returning.
        size = path.stat().st_size
        del raw, features

        logger.info(
            "site store: %s records from %s (%.1f MB)",
            len(records),
            path.name,
            size / 1e6,
        )
        return cls(records, path, size)

    # -- queries ---------------------------------------------------------
    @property
    def size(self) -> int:
        return len(self._sites)

    @property
    def source_path(self) -> Path:
        return self._source_path

    def all(self) -> tuple[SiteRecord, ...]:
        return self._sites

    def get(self, site_id: str) -> SiteRecord | None:
        return self._by_id.get(site_id) or self._by_id.get(f"whc-{site_id}")

    def counts(self) -> dict[str, int]:
        with_coords = sum(1 for s in self._sites if s.coordinate_quality == "ok")
        return {
            "records": len(self._sites),
            "with_coordinates": with_coords,
            "without_coordinates": len(self._sites) - with_coords,
            "invalid_coordinates": sum(
                1 for s in self._sites if s.coordinate_quality == "invalid"
            ),
        }

    def countries(self) -> list[str]:
        names: set[str] = set()
        for site in self._sites:
            names.update(site.countries)
        return sorted(names)

    def categories(self) -> list[str]:
        return sorted({site.category for site in self._sites})

    def filter(
        self,
        *,
        country: str | None = None,
        category: str | None = None,
        bbox: tuple[float, float, float, float] | None = None,
        include_without_coordinates: bool = True,
    ) -> list[SiteRecord]:
        """Filter in one pass; 1,273 records make indexing unnecessary."""
        needle = country.strip().lower() if country else None
        wanted_category = category.strip().lower() if category else None

        results: list[SiteRecord] = []
        for site in self._sites:
            if needle and not any(needle == c.lower() for c in site.countries):
                continue
            if wanted_category and wanted_category != site.category.lower():
                continue
            if bbox is not None:
                if site.coordinate_quality != "ok":
                    continue
                min_lng, min_lat, max_lng, max_lat = bbox
                if not (
                    min_lng <= site.lng <= max_lng and min_lat <= site.lat <= max_lat
                ):
                    continue
            elif not include_without_coordinates and site.coordinate_quality != "ok":
                continue
            results.append(site)
        return results


def _short_description(props: dict[str, Any]) -> str | None:
    text = _text(props.get("short_description_en")) or _text(props.get("description_en"))
    if not text:
        return None
    text = " ".join(text.split())
    return text if len(text) <= 400 else text[:397].rstrip() + "…"


def _text_geo(feature: Any, props: dict[str, Any]) -> dict[str, Any] | None:
    """Prefer the explicit point; fall back to the first MultiPoint vertex."""
    point = props.get("geo_point_2d")
    if isinstance(point, dict) and point.get("lon") is not None:
        return point
    geometry = (feature or {}).get("geometry") or {}
    coords = geometry.get("coordinates")
    if geometry.get("type") == "MultiPoint" and isinstance(coords, list) and coords:
        first = coords[0]
        if isinstance(first, list) and len(first) >= 2:
            return {"lon": first[0], "lat": first[1]}
    if geometry.get("type") == "Point" and isinstance(coords, list) and len(coords) >= 2:
        return {"lon": coords[0], "lat": coords[1]}
    return None


# --------------------------------------------------------------------------
# Process-wide cache (loaded once per worker)
# --------------------------------------------------------------------------
_store: SiteStore | None = None
_store_lock = threading.Lock()


def load_site_store(path: Path) -> SiteStore:
    """Load (or reuse) the singleton store. Thread-safe, lazy."""
    global _store
    if _store is not None:
        return _store
    with _store_lock:
        if _store is None:
            _store = SiteStore.from_geojson(path)
        return _store


def get_loaded_store() -> SiteStore | None:
    return _store


def reset_site_store() -> None:
    """Test hook: drop the cached store."""
    global _store
    with _store_lock:
        _store = None


def iter_regions(sites: Iterable[SiteRecord]) -> list[str]:
    return sorted({s.region for s in sites if s.region})

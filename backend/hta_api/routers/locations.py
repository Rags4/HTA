"""GET /v1/locations/* — the global UNESCO heritage-site catalogue.

Read-only and served from memory. The 1,273 records are loaded once per worker;
this router never touches the RAG index, the models or the network.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status

from hta_core.errors import InvalidParameterError
from hta_core.locations import SiteStore
from hta_core.locations.poi_store import ATTRIBUTION as OSM_ATTRIBUTION
from hta_core.locations.poi_store import LICENCE as OSM_LICENCE
from hta_core.locations.poi_store import PoiStore

from ..deps import get_poi_store, get_site_store
from ..schemas import NearbyResponse, SiteModel, SitesMetaModel, SitesResponse

router = APIRouter(prefix="/v1/locations", tags=["locations"])

DEFAULT_LIMIT = 200
MAX_LIMIT = 2000


def _parse_bbox(raw: str) -> tuple[float, float, float, float]:
    """Parse `minLng,minLat,maxLng,maxLat` with strict validation."""
    parts = [part.strip() for part in raw.split(",")]
    if len(parts) != 4:
        raise InvalidParameterError(
            "bbox must be four comma-separated numbers: minLng,minLat,maxLng,maxLat."
        )
    try:
        min_lng, min_lat, max_lng, max_lat = (float(part) for part in parts)
    except ValueError as exc:
        raise InvalidParameterError(f"bbox contains a non-numeric value: {raw!r}.") from exc

    if not (-180.0 <= min_lng <= 180.0 and -180.0 <= max_lng <= 180.0):
        raise InvalidParameterError("bbox longitudes must be between -180 and 180.")
    if not (-90.0 <= min_lat <= 90.0 and -90.0 <= max_lat <= 90.0):
        raise InvalidParameterError("bbox latitudes must be between -90 and 90.")
    if min_lng > max_lng or min_lat > max_lat:
        raise InvalidParameterError("bbox minimum values must not exceed the maximum values.")
    return (min_lng, min_lat, max_lng, max_lat)


@router.get(
    "/meta",
    summary="Dataset summary used to build filter controls",
)
def locations_meta(store: SiteStore = Depends(get_site_store)) -> dict:
    """Counts, countries and categories for the whole site catalogue."""
    return {
        "counts": store.counts(),
        "countries": store.countries(),
        "categories": store.categories(),
        "source": "UNESCO World Heritage List (whc001)",
        "licence": "© UNESCO World Heritage Centre — non-commercial use with attribution",
        "attribution": "Data: UNESCO World Heritage Centre · https://whc.unesco.org/en/list/",
    }


@router.get(
    "/sites",
    response_model=SitesResponse,
    summary="List UNESCO heritage sites (global)",
    responses={
        422: {"description": "Malformed bbox, unknown category, or bad limit/offset"},
        503: {"description": "The heritage-site dataset could not be loaded"},
    },
)
def list_sites(
    country: str | None = Query(None, max_length=80, description="State Party, e.g. India"),
    category: str | None = Query(None, description="Cultural | Natural | Mixed"),
    bbox: str | None = Query(
        None, description="minLng,minLat,maxLng,maxLat — filters to sites with coordinates"
    ),
    limit: int = Query(DEFAULT_LIMIT, ge=1, le=MAX_LIMIT),
    offset: int = Query(0, ge=0),
    store: SiteStore = Depends(get_site_store),
) -> dict:
    """Filter the catalogue by country, category and/or bounding box.

    Records without coordinates are included by default so the catalogue count
    stays at 1,273; each carries `coordinate_quality` so a map can skip them.
    A bbox necessarily excludes them.
    """
    parsed_bbox = _parse_bbox(bbox) if bbox else None

    if category:
        known = {value.lower() for value in store.categories()}
        if category.lower() not in known:
            raise InvalidParameterError(
                f"Unknown category {category!r}. Known: {', '.join(store.categories())}."
            )

    matched = store.filter(country=country, category=category, bbox=parsed_bbox)
    total = len(matched)
    page = matched[offset : offset + limit]
    counts = store.counts()

    return {
        "total": total,
        "count": len(page),
        "offset": offset,
        "limit": limit,
        "sites": [site.to_dict() for site in page],
        "meta": {
            **counts,
            "returned": len(page),
            "source": "UNESCO World Heritage List (whc001)",
            "licence": "© UNESCO World Heritage Centre — non-commercial use with attribution",
            "attribution": "Data: UNESCO World Heritage Centre · https://whc.unesco.org/en/list/",
        },
    }


@router.get(
    "/sites/{site_id}",
    response_model=SiteModel,
    summary="One heritage site by id",
    responses={404: {"description": "No such site"}},
)
def get_site(site_id: str, store: SiteStore = Depends(get_site_store)) -> dict:
    site = store.get(site_id)
    if site is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Heritage site {site_id!r} is not in the catalogue.",
        )
    return site.to_dict()


@router.get(
    "/nearby",
    response_model=NearbyResponse,
    summary="Nearby POIs around a coordinate (OpenStreetMap, queried with DuckDB)",
    responses={
        422: {"description": "Coordinates out of range, or an unknown category"},
        503: {"description": "The OSM POI store has not been built"},
    },
)
def nearby_pois(
    lat: float = Query(..., ge=-90, le=90, description="WGS84 latitude"),
    lng: float = Query(..., ge=-180, le=180, description="WGS84 longitude"),
    radius_m: int = Query(5000, ge=100, le=50000, description="Search radius in metres"),
    categories: str | None = Query(
        None, description="Comma-separated category filter, e.g. food,lodging"
    ),
    limit: int = Query(25, ge=1, le=100),
    store: PoiStore = Depends(get_poi_store),
) -> dict:
    """Return real OSM POIs within `radius_m`, nearest first.

    Nothing is synthesised: if a category has no matches the response is empty
    and the UI says so. Large area features mapped as ways are not in this store
    (see `coverage`).
    """
    if lat == 0.0 and lng == 0.0:
        raise InvalidParameterError(
            "lat=0&lng=0 is not a heritage location; provide the site's coordinates."
        )

    wanted: list[str] | None = None
    if categories:
        wanted = [part.strip() for part in categories.split(",") if part.strip()]
        if wanted:
            known = set(store.categories())
            unknown = sorted({name for name in wanted if name not in known})
            if unknown:
                raise InvalidParameterError(
                    f"Unknown categories {unknown}. Known: {', '.join(sorted(known))}."
                )

    pois = store.nearby(lat, lng, radius_m, wanted, limit)
    return {
        "center": {"lat": lat, "lng": lng},
        "radius_m": radius_m,
        "count": len(pois),
        "pois": pois,
        "source": "openstreetmap",
        "licence": OSM_LICENCE,
        "attribution": OSM_ATTRIBUTION,
        "coverage": store.coverage(),
    }

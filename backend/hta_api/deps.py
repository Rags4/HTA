"""FastAPI dependencies.

The service is created once in the application lifespan and stored on
`app.state`; endpoints receive it through these dependencies. Injecting a
pre-built service (tests) is supported and skips the 18 s index load.
"""

from __future__ import annotations

from fastapi import Request

from hta_core.errors import LocationsUnavailable, ProviderUnavailable
from hta_core.locations import SiteStore
from hta_core.locations.poi_store import PoiStore
from hta_core.locations.weather import WeatherProvider
from hta_core.rag.service import RagService

from .settings import ApiSettings


def get_service(request: Request) -> RagService:
    service = getattr(request.app.state, "rag_service", None)
    if service is None:  # pragma: no cover - lifespan always sets it
        raise RuntimeError("RagService is not initialised; the app lifespan did not run.")
    return service


def get_api_settings(request: Request) -> ApiSettings:
    settings = getattr(request.app.state, "api_settings", None)
    if settings is None:  # pragma: no cover
        raise RuntimeError("ApiSettings missing from app state.")
    return settings


def get_site_store(request: Request) -> SiteStore:
    """The heritage-site store loaded at startup."""
    store = getattr(request.app.state, "site_store", None)
    if store is None:
        raise LocationsUnavailable(
            "The heritage-site dataset is not loaded. Set HTA_SITES_GEOJSON to "
            "data/raw/whc001.geojson and restart the API."
        )
    return store


def get_weather_provider(request: Request) -> WeatherProvider:
    """The Open-Meteo adapter, or a 503 when weather is disabled."""
    provider = getattr(request.app.state, "weather_provider", None)
    if provider is None:
        raise ProviderUnavailable(
            "Weather is not configured. Set HTA_WEATHER_ENABLED=true and restart the API."
        )
    return provider


def get_poi_store(request: Request) -> PoiStore:
    """The DuckDB POI store, or a 503 when the ingest has not been run."""
    store = getattr(request.app.state, "poi_store", None)
    if store is None:
        raise LocationsUnavailable(
            "The OSM POI store is unavailable. Check startup logs and verify the "
            "Parquet file and metadata using backend/ASSETS.md."
        )
    return store

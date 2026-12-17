"""GET /v1/weather — Open-Meteo forecast proxy.

The upstream key is deliberately not exposed to the browser: the UI asks this
service, which caches per rounded coordinate. Every response carries the
attribution Open-Meteo's CC-BY-4.0 licence requires, and a failure is reported
as `provider_unavailable` rather than a fabricated forecast.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from hta_core.errors import InvalidParameterError
from hta_core.locations.weather import ATTRIBUTION, WeatherProvider

from ..deps import get_weather_provider
from ..schemas import WeatherResponse

router = APIRouter(prefix="/v1", tags=["weather"])

MAX_HOURS = 24


@router.get(
    "/weather",
    response_model=WeatherResponse,
    summary="Current conditions and the next hours for a coordinate",
    responses={
        422: {"description": "lat/lng out of range, or the null island (0,0)"},
        503: {"description": "Open-Meteo unreachable, or weather disabled by configuration"},
    },
)
def get_weather(
    lat: float = Query(..., ge=-90, le=90, description="WGS84 latitude"),
    lng: float = Query(..., ge=-180, le=180, description="WGS84 longitude"),
    hours: int = Query(12, ge=1, le=MAX_HOURS, description="Forecast hours to return"),
    provider: WeatherProvider = Depends(get_weather_provider),
) -> dict:
    """Return current conditions plus an hourly outlook.

    No value is interpolated or defaulted: if Open-Meteo is unavailable the
    endpoint answers 503 and the UI shows an explicit unavailable state.
    """
    if lat == 0.0 and lng == 0.0:
        raise InvalidParameterError(
            "lat=0&lng=0 is not a heritage location; provide the site's coordinates."
        )

    snapshot, cached = provider.get(lat, lng, hours)
    payload = snapshot.to_dict()
    payload["cached"] = cached
    payload["attribution"] = ATTRIBUTION
    return payload

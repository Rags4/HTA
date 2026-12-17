"""Weather adapter for Open-Meteo.

Open-Meteo is free for non-commercial use, needs no API key and returns JSON, so
it is the only external service Stage 4.3 calls. Everything else stays local.

Design points
  * One short-lived in-memory cache (default 15 min) keyed by rounded
    coordinates, so a page view cannot hammer the upstream API.
  * The HTTP client is injectable, which is how the tests run without network.
  * Failures raise `ProviderUnavailable` and are reported honestly; no weather
    value is ever invented.
  * Every payload carries the attribution Open-Meteo's licence requires.
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass
from typing import Any, Callable

from ..errors import ProviderUnavailable

logger = logging.getLogger("hta.weather")

DEFAULT_BASE_URL = "https://api.open-meteo.com/v1/forecast"
ATTRIBUTION = "Weather by Open-Meteo (CC-BY-4.0) · https://open-meteo.com/"

# WMO weather interpretation codes → label + a stable icon key the UI can map.
_WMO: dict[int, tuple[str, str]] = {
    0: ("Clear sky", "clear"),
    1: ("Mainly clear", "mostly-clear"),
    2: ("Partly cloudy", "partly-cloudy"),
    3: ("Overcast", "cloudy"),
    45: ("Fog", "fog"),
    48: ("Depositing rime fog", "fog"),
    51: ("Light drizzle", "drizzle"),
    53: ("Moderate drizzle", "drizzle"),
    55: ("Dense drizzle", "drizzle"),
    56: ("Light freezing drizzle", "drizzle"),
    57: ("Dense freezing drizzle", "drizzle"),
    61: ("Slight rain", "rain"),
    63: ("Moderate rain", "rain"),
    65: ("Heavy rain", "rain"),
    66: ("Light freezing rain", "rain"),
    67: ("Heavy freezing rain", "rain"),
    71: ("Slight snow", "snow"),
    73: ("Moderate snow", "snow"),
    75: ("Heavy snow", "snow"),
    77: ("Snow grains", "snow"),
    80: ("Slight rain showers", "showers"),
    81: ("Moderate rain showers", "showers"),
    82: ("Violent rain showers", "showers"),
    85: ("Slight snow showers", "snow"),
    86: ("Heavy snow showers", "snow"),
    95: ("Thunderstorm", "storm"),
    96: ("Thunderstorm with slight hail", "storm"),
    99: ("Thunderstorm with heavy hail", "storm"),
}


def describe_code(code: Any) -> tuple[str, str]:
    """(label, icon) for a WMO code; unknown codes stay explicit."""
    try:
        value = int(code)
    except (TypeError, ValueError):
        return ("Unknown conditions", "unknown")
    return _WMO.get(value, (f"Unclassified conditions ({value})", "unknown"))


@dataclass(frozen=True, slots=True)
class WeatherSnapshot:
    lat: float
    lng: float
    timezone: str | None
    observed_at: str | None
    current: dict[str, Any]
    hourly: tuple[dict[str, Any], ...]
    attribution: str = ATTRIBUTION

    def to_dict(self) -> dict[str, Any]:
        return {
            "lat": self.lat,
            "lng": self.lng,
            "timezone": self.timezone,
            "observed_at": self.observed_at,
            "current": self.current,
            "hourly": list(self.hourly),
            "attribution": self.attribution,
            "source": "open-meteo",
        }


def _round_key(lat: float, lng: float, hours: int) -> str:
    # ~1.1 km at 2 decimals: close enough for a forecast, coarse enough to cache.
    return f"{round(lat, 2):.2f},{round(lng, 2):.2f},{hours}"


class WeatherProvider:
    """Open-Meteo client with a small TTL cache."""

    __slots__ = (
        "_base_url", "_timeout", "_ttl", "_client", "_own_client",
        "_cache", "_lock", "_clock", "_max_entries",
    )

    def __init__(
        self,
        *,
        base_url: str = DEFAULT_BASE_URL,
        timeout: float = 6.0,
        ttl_seconds: float = 900.0,
        client: Any | None = None,
        clock: Callable[[], float] = time.monotonic,
        max_entries: int = 512,
    ) -> None:
        self._base_url = base_url
        self._timeout = timeout
        self._ttl = ttl_seconds
        self._client = client
        self._own_client = client is None
        self._cache: dict[str, tuple[float, WeatherSnapshot]] = {}
        self._lock = threading.Lock()
        self._clock = clock
        self._max_entries = max_entries

    # -- client ----------------------------------------------------------
    def _http(self) -> Any:
        if self._client is None:
            import httpx

            self._client = httpx.Client(timeout=self._timeout, follow_redirects=True)
        return self._client

    def close(self) -> None:
        if self._own_client and self._client is not None:
            try:
                self._client.close()
            except Exception:  # pragma: no cover - best effort
                pass
        self._client = None

    # -- public ----------------------------------------------------------
    def get(self, lat: float, lng: float, hours: int = 12) -> tuple[WeatherSnapshot, bool]:
        """Return (snapshot, cached). Raises ProviderUnavailable on failure."""
        key = _round_key(lat, lng, hours)
        now = self._clock()

        with self._lock:
            entry = self._cache.get(key)
            if entry is not None and entry[0] > now:
                return entry[1], True

        snapshot = self._fetch(lat, lng, hours)

        with self._lock:
            if len(self._cache) >= self._max_entries:
                oldest = min(self._cache, key=lambda item: self._cache[item][0])
                self._cache.pop(oldest, None)
            self._cache[key] = (now + self._ttl, snapshot)
        return snapshot, False

    # -- internals -------------------------------------------------------
    def _fetch(self, lat: float, lng: float, hours: int) -> WeatherSnapshot:
        params = {
            "latitude": f"{lat:.4f}",
            "longitude": f"{lng:.4f}",
            "current": (
                "temperature_2m,apparent_temperature,relative_humidity_2m,"
                "wind_speed_10m,weather_code,is_day"
            ),
            "hourly": "temperature_2m,precipitation_probability,weather_code",
            "forecast_days": "2",
            "timezone": "auto",
        }

        try:
            response = self._http().get(self._base_url, params=params)
            response.raise_for_status()
            payload = response.json()
        except ProviderUnavailable:
            raise
        except Exception as exc:  # noqa: BLE001 - any transport/parse failure is 503
            logger.warning("Open-Meteo request failed: %s", exc)
            raise ProviderUnavailable(f"Open-Meteo request failed: {exc}") from exc

        try:
            return self._parse(payload, lat, lng, hours)
        except (KeyError, TypeError, ValueError, IndexError) as exc:
            logger.warning("Open-Meteo payload could not be parsed: %s", exc)
            raise ProviderUnavailable(
                "Open-Meteo returned a payload this service could not read."
            ) from exc

    def _parse(self, payload: Any, lat: float, lng: float, hours: int) -> WeatherSnapshot:
        if not isinstance(payload, dict):
            raise ValueError("payload is not an object")

        current_raw = payload.get("current")
        if not isinstance(current_raw, dict) or current_raw.get("temperature_2m") is None:
            # A payload without current conditions is not a forecast. Refuse it
            # rather than returning a snapshot full of nulls.
            raise ValueError("payload has no usable 'current' block")

        code = current_raw.get("weather_code")
        label, icon = describe_code(code)

        current = {
            "time": current_raw.get("time"),
            "temperature_c": _num(current_raw.get("temperature_2m")),
            "apparent_c": _num(current_raw.get("apparent_temperature")),
            "humidity_pct": _num(current_raw.get("relative_humidity_2m")),
            "wind_kmh": _num(current_raw.get("wind_speed_10m")),
            "is_day": bool(current_raw.get("is_day", 1)),
            "weather_code": int(code) if isinstance(code, (int, float)) else None,
            "condition": label,
            "icon": icon,
        }

        hourly_raw = payload.get("hourly") or {}
        times = hourly_raw.get("time") or []
        temps = hourly_raw.get("temperature_2m") or []
        probs = hourly_raw.get("precipitation_probability") or []
        codes = hourly_raw.get("weather_code") or []

        now_iso = current.get("time")
        start = 0
        if isinstance(now_iso, str):
            for index, stamp in enumerate(times):
                if isinstance(stamp, str) and stamp >= now_iso:
                    start = index
                    break

        hourly: list[dict[str, Any]] = []
        for offset in range(start, min(start + hours, len(times))):
            hour_code = codes[offset] if offset < len(codes) else None
            hour_label, hour_icon = describe_code(hour_code)
            hourly.append(
                {
                    "time": times[offset],
                    "temperature_c": _num(temps[offset]) if offset < len(temps) else None,
                    "precipitation_probability": (
                        _num(probs[offset]) if offset < len(probs) else None
                    ),
                    "weather_code": (
                        int(hour_code) if isinstance(hour_code, (int, float)) else None
                    ),
                    "condition": hour_label,
                    "icon": hour_icon,
                }
            )

        return WeatherSnapshot(
            lat=lat,
            lng=lng,
            timezone=payload.get("timezone"),
            observed_at=current.get("time"),
            current=current,
            hourly=tuple(hourly),
        )


def _num(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return round(float(value), 1)
    except (TypeError, ValueError):
        return None

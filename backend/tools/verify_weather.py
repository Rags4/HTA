"""Stage 4.3 verification: Open-Meteo adapter, cache and /v1/weather.

Runs fully offline by injecting an httpx MockTransport, so the suite is
deterministic and safe to run in CI. `--live` additionally performs one real
Open-Meteo request (needs internet).

Usage
-----
    python backend/tools/verify_weather.py
    python backend/tools/verify_weather.py --live

Exit codes: 0 all checks passed, 1 a check failed, 2 harness could not run.
"""

from __future__ import annotations

import argparse
import sys
import traceback
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Sequence

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import httpx  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from hta_api.main import create_app  # noqa: E402
from hta_api.settings import load_api_settings  # noqa: E402
from hta_core.errors import ProviderUnavailable  # noqa: E402
from hta_core.locations.weather import WeatherProvider, describe_code  # noqa: E402
from hta_core.rag.service import RagService  # noqa: E402

def _hourly_times(count: int = 24, start_hour: int = 13) -> list[str]:
    stamps = []
    for offset in range(count):
        hour = (start_hour + offset) % 24
        stamps.append(f"2026-12-12T{hour:02d}:00")
    return stamps


_HOURS = _hourly_times()

PAYLOAD = {
    "latitude": 10.7828,
    "longitude": 79.1318,
    "timezone": "Asia/Kolkata",
    "current": {
        "time": "2026-12-12T14:00",
        "temperature_2m": 31.2,
        "apparent_temperature": 34.5,
        "relative_humidity_2m": 65,
        "wind_speed_10m": 12.4,
        "weather_code": 2,
        "is_day": 1,
    },
    "hourly": {
        "time": _HOURS,
        "temperature_2m": [30.0 + (index % 5) for index in range(len(_HOURS))],
        "precipitation_probability": [index for index in range(len(_HOURS))],
        "weather_code": [index % 4 for index in range(len(_HOURS))],
    },
}


@dataclass(slots=True)
class Check:
    name: str
    passed: bool
    detail: str = ""


class Runner:
    def __init__(self) -> None:
        self.checks: list[Check] = []

    def run(self, name: str, fn: Callable[[], str]) -> bool:
        try:
            detail = fn()
            check = Check(name, True, detail)
        except AssertionError as exc:
            check = Check(name, False, f"ASSERT: {exc}")
        except Exception as exc:  # noqa: BLE001
            check = Check(name, False, f"{type(exc).__name__}: {exc}")
        self.checks.append(check)
        print(f"  {'PASS' if check.passed else 'FAIL'}  {name:<52} {check.detail}", flush=True)
        return check.passed

    def summary(self) -> tuple[int, int]:
        return sum(1 for c in self.checks if c.passed), len(self.checks)


class Clock:
    def __init__(self, start: float = 1000.0) -> None:
        self.now = start

    def __call__(self) -> float:
        return self.now


def make_provider(handler: Callable[[httpx.Request], httpx.Response], clock: Clock, ttl: float = 900.0):
    client = httpx.Client(transport=httpx.MockTransport(handler))
    return WeatherProvider(client=client, clock=clock, ttl_seconds=ttl)


def run_offline(runner: Runner) -> None:
    def mapping() -> str:
        assert describe_code(0) == ("Clear sky", "clear")
        assert describe_code(61) == ("Slight rain", "rain")
        assert describe_code(95)[1] == "storm"
        label, icon = describe_code(1234)
        assert icon == "unknown" and "1234" in label, (label, icon)
        return "known codes mapped; unknown code stays explicit"

    runner.run("WMO code mapping", mapping)

    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        assert request.url.params.get("latitude") is not None
        return httpx.Response(200, json=PAYLOAD)

    clock = Clock()

    def parsing() -> str:
        provider = make_provider(handler, clock)
        snapshot, cached = provider.get(10.7828, 79.1318, hours=2)
        assert cached is False, "first call must not be cached"
        assert snapshot.current["condition"] == "Partly cloudy", snapshot.current
        assert snapshot.current["icon"] == "partly-cloudy"
        assert snapshot.current["temperature_c"] == 31.2
        assert snapshot.timezone == "Asia/Kolkata"
        assert len(snapshot.hourly) == 2, len(snapshot.hourly)
        assert snapshot.hourly[0]["time"] == "2026-12-12T14:00", snapshot.hourly[0]
        assert "open-meteo.com" in snapshot.attribution
        return (
            f"{snapshot.current['temperature_c']}°C {snapshot.current['condition']}, "
            f"{len(snapshot.hourly)} hourly entries"
        )

    runner.run("parse a canned Open-Meteo payload", parsing)

    def caching() -> str:
        before = calls["n"]
        provider = make_provider(handler, clock)
        provider.get(10.7828, 79.1318, hours=2)
        first = calls["n"]
        snapshot, cached = provider.get(10.7828, 79.1318, hours=2)
        second = calls["n"]
        assert cached is True, "second call must be served from cache"
        assert first == second == before + 1, (before, first, second)
        return f"1 upstream call for 2 requests (calls={second - before})"

    runner.run("cache serves repeat requests", caching)

    def expiry() -> str:
        clock2 = Clock()
        provider = make_provider(handler, clock2, ttl=60.0)
        local_calls = {"n": 0}

        def counting(request: httpx.Request) -> httpx.Response:
            local_calls["n"] += 1
            return httpx.Response(200, json=PAYLOAD)

        provider._client = httpx.Client(transport=httpx.MockTransport(counting))  # noqa: SLF001
        provider.get(1.0, 1.0, 2)
        clock2.now += 61
        provider.get(1.0, 1.0, 2)
        assert local_calls["n"] == 2, local_calls
        return "refetches after the TTL expires"

    runner.run("cache respects TTL", expiry)

    def http_error() -> str:
        provider = make_provider(lambda request: httpx.Response(500, json={"error": "boom"}), clock)
        try:
            provider.get(5.0, 5.0, 2)
        except ProviderUnavailable:
            return "HTTP 500 -> ProviderUnavailable"
        raise AssertionError("expected ProviderUnavailable")

    runner.run("upstream HTTP error is a provider failure", http_error)

    def network_error() -> str:
        def boom(request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("no network", request=request)

        provider = make_provider(boom, clock)
        try:
            provider.get(6.0, 6.0, 2)
        except ProviderUnavailable:
            return "connection failure -> ProviderUnavailable"
        raise AssertionError("expected ProviderUnavailable")

    runner.run("network failure is a provider failure", network_error)

    def malformed() -> str:
        provider = make_provider(lambda request: httpx.Response(200, json={"oops": True}), clock)
        try:
            provider.get(7.0, 7.0, 2)
        except ProviderUnavailable:
            return "malformed payload -> ProviderUnavailable"
        raise AssertionError("expected ProviderUnavailable")

    runner.run("malformed payload is rejected", malformed)


def run_api(runner: Runner, service: RagService) -> None:
    api = load_api_settings()
    clock = Clock()
    provider = make_provider(lambda request: httpx.Response(200, json=PAYLOAD), clock)
    app = create_app(api_settings=api, service=service, weather_provider=provider)

    with TestClient(app) as client:
        def ok() -> str:
            response = client.get("/v1/weather", params={"lat": 10.7828, "lng": 79.1318})
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["current"]["condition"] == "Partly cloudy", body
            assert body["cached"] is False, body["cached"]
            assert body["attribution"].startswith("Weather by Open-Meteo")
            assert len(body["hourly"]) == 12, len(body["hourly"])
            return f"{body['current']['temperature_c']}°C, {len(body['hourly'])} hours, cached={body['cached']}"

        runner.run("GET /v1/weather returns a snapshot", ok)

        def cached_flag() -> str:
            body = client.get("/v1/weather", params={"lat": 10.7828, "lng": 79.1318}).json()
            assert body["cached"] is True, body["cached"]
            return "second request reports cached=true"

        runner.run("GET /v1/weather reports cache hits", cached_flag)

        def null_island() -> str:
            response = client.get("/v1/weather", params={"lat": 0, "lng": 0})
            assert response.status_code == 422, response.status_code
            assert response.json()["error"]["code"] == "invalid_parameter", response.text
            return "lat=0&lng=0 -> 422 invalid_parameter"

        runner.run("null island rejected", null_island)

        def out_of_range() -> str:
            response = client.get("/v1/weather", params={"lat": 200, "lng": 10})
            assert response.status_code == 422, response.status_code
            return f"lat=200 -> 422 {response.json()['error']['code']}"

        runner.run("out-of-range latitude rejected", out_of_range)

        def hours_bounds() -> str:
            response = client.get("/v1/weather", params={"lat": 10, "lng": 79, "hours": 99})
            assert response.status_code == 422, response.status_code
            return "hours=99 -> 422"

        runner.run("hours bounded to 1..24", hours_bounds)

    def failure() -> str:
        broken = make_provider(lambda request: httpx.Response(503), Clock())
        app2 = create_app(api_settings=api, service=service, weather_provider=broken)
        with TestClient(app2) as client2:
            response = client2.get("/v1/weather", params={"lat": 10, "lng": 79})
            assert response.status_code == 503, response.status_code
            assert response.json()["error"]["code"] == "provider_unavailable", response.text
            assert response.headers.get("retry-after") == "30"
            return "503 provider_unavailable with Retry-After"

    runner.run("provider failure surfaces as 503", failure)

    def disabled() -> str:
        app3 = create_app(api_settings=api, service=service, weather_provider=None)
        # Force the disabled path regardless of the environment default.
        original = service.settings.weather_enabled
        try:
            object.__setattr__(service.settings, "weather_enabled", False)
            with TestClient(app3) as client3:
                response = client3.get("/v1/weather", params={"lat": 10, "lng": 79})
                assert response.status_code == 503, response.status_code
                assert response.json()["error"]["code"] == "provider_unavailable"
        finally:
            object.__setattr__(service.settings, "weather_enabled", original)
        return "weather disabled -> 503 provider_unavailable"

    runner.run("disabled weather reports 503", disabled)


def run_live(runner: Runner) -> None:
    def live() -> str:
        provider = WeatherProvider(timeout=10.0)
        try:
            snapshot, cached = provider.get(10.7828, 79.1318, hours=3)
        finally:
            provider.close()
        current = snapshot.current
        assert current["condition"], "no condition"
        assert current["temperature_c"] is not None, "no temperature"
        return (
            f"live: {current['temperature_c']}°C {current['condition']} "
            f"({snapshot.timezone}, cached={cached})"
        )

    runner.run("LIVE Open-Meteo request", live)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify the weather adapter and endpoint.")
    parser.add_argument("--live", action="store_true", help="also call the real Open-Meteo API")
    args = parser.parse_args(argv)

    runner = Runner()
    try:
        run_offline(runner)
        service = RagService.from_settings()
        run_api(runner, service)
        if args.live:
            run_live(runner)
    except Exception:  # pragma: no cover
        print("error: the harness could not run", file=sys.stderr)
        traceback.print_exc()
        return 2

    passed, total = runner.summary()
    print(f"\n=== {passed}/{total} weather checks passed ===")
    return 0 if passed == total else 1


if __name__ == "__main__":
    raise SystemExit(main())

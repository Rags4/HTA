"""Stage 4.4 verification: OSM POI store and /v1/locations/nearby.

Requires the ingest to have run:
    python backend/tools/ingest_osm_pois.py

Exit codes: 0 all checks passed, 1 a check failed, 2 harness could not run
(including "the POI store has not been built").
"""

from __future__ import annotations

import argparse
import math
import statistics
import sys
import time
import traceback
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Sequence

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from fastapi.testclient import TestClient  # noqa: E402

from hta_api.main import create_app  # noqa: E402
from hta_api.settings import load_api_settings  # noqa: E402
from hta_core.config import load_settings  # noqa: E402
from hta_core.locations.poi_store import PoiStore  # noqa: E402
from hta_core.rag.service import RagService  # noqa: E402

# Thanjavur (Brihadisvara Temple).
LAT, LNG = 10.7828, 79.1318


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


def run_store(runner: Runner, store: PoiStore) -> None:
    def counts() -> str:
        info = store.counts()
        assert info["pois"] > 0, info
        assert info["named"] > 0, info
        return f"{info['pois']:,} POIs ({info['named']:,} named)"

    runner.run("store opens with data", counts)

    def categories() -> str:
        found = store.categories()
        for expected in ("food", "lodging", "attraction", "transport.rail"):
            assert expected in found, f"{expected} missing from {found}"
        return ", ".join(found[:6])

    runner.run("expected categories present", categories)

    def nearby() -> str:
        started = time.perf_counter()
        pois = store.nearby(LAT, LNG, 5000, None, 25)
        elapsed = (time.perf_counter() - started) * 1000
        assert pois, "no POIs within 5 km of Thanjavur"
        distances = [p["distance_m"] for p in pois]
        assert distances == sorted(distances), "results are not ordered by distance"
        assert all(d <= 5000 for d in distances), max(distances)
        assert all(p["attribution"] for p in pois), "missing attribution"
        return f"{len(pois)} POIs, nearest {distances[0]:.0f} m, {elapsed:.0f} ms"

    runner.run("nearby returns ordered results", nearby)

    def radius() -> str:
        small = store.nearby(LAT, LNG, 300, None, 100)
        large = store.nearby(LAT, LNG, 5000, None, 100)
        assert len(small) <= len(large), (len(small), len(large))
        assert all(p["distance_m"] <= 300 for p in small), "result beyond the radius"
        return f"300 m -> {len(small)} POIs; 5000 m -> {len(large)} POIs"

    runner.run("radius narrows the result set", radius)

    def radius_edge() -> str:
        poi = store.nearby(LAT, LNG, 5000, None, 1)[0]
        for distance in (999.5, 1000.5):
            lat = poi["lat"] + math.degrees(distance / 6_371_000)
            found = store.nearby(lat, poi["lng"], 1000, [poi["category"]], 100)
            matches = [p for p in found if p["osm_id"] == poi["osm_id"]]
            assert bool(matches) == (distance < 1000), distance
            if matches:
                assert matches[0]["distance_m"] == distance
        return "999.5 m included, 1000.5 m excluded"

    runner.run("one kilometre boundary", radius_edge)

    def category_filter() -> str:
        pois = store.nearby(LAT, LNG, 8000, ["food"], 10)
        assert pois, "no food POIs near Thanjavur"
        assert all(p["category"] == "food" for p in pois), {p["category"] for p in pois}
        return f"{len(pois)} food POIs, nearest {pois[0]['distance_m']:.0f} m"

    runner.run("category filter applies", category_filter)

    def coverage_meta() -> str:
        coverage = store.coverage()
        assert coverage["scope"] == "rectangular_extract", coverage
        assert coverage["administrative_clip"] is False, coverage
        assert coverage["osm_types"] == ["node"], coverage
        assert coverage["excluded_osm_types"] == ["way", "relation"], coverage
        assert len(coverage["bbox"]) == 4, coverage
        assert "not an administrative boundary" in coverage["note"], coverage["note"]
        return f"bbox={coverage['bbox']}, node-only, administrative_clip=false"

    runner.run("coverage metadata: rectangle + node-only", coverage_meta)

    def not_state_clipped() -> str:
        # The extract is a rectangle, so non-Tamil-Nadu POIs are present by
        # design. This guards against anyone re-describing it as TN-only.
        bengaluru = store.nearby(12.9716, 77.5946, 5000, None, 3)
        assert bengaluru, "expected POIs near Bengaluru inside the rectangular extract"
        coverage = store.coverage()
        assert coverage["bbox"][0] <= 77.5946 <= coverage["bbox"][2], coverage["bbox"]
        return f"{len(bengaluru)} POIs near Bengaluru (Karnataka) confirm the rectangle"

    runner.run("extract is not clipped to Tamil Nadu", not_state_clipped)

    def timing() -> str:
        samples = []
        for _ in range(5):
            started = time.perf_counter()
            store.nearby(LAT, LNG, 5000, None, 25)
            samples.append((time.perf_counter() - started) * 1000)
        return f"median {statistics.median(samples):.0f} ms over 5 queries"

    runner.run("query latency", timing)


def run_api(runner: Runner, service: RagService) -> None:
    api = load_api_settings()
    app = create_app(api_settings=api, service=service)

    with TestClient(app) as client:
        def ok() -> str:
            response = client.get(
                "/v1/locations/nearby", params={"lat": LAT, "lng": LNG, "radius_m": 5000}
            )
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["count"] > 0, body
            assert body["source"] == "openstreetmap"
            assert body["licence"] == "ODbL-1.0"
            assert "OpenStreetMap" in body["attribution"]
            first = body["pois"][0]
            assert first["distance_m"] <= body["radius_m"]
            coverage = body["coverage"]
            assert isinstance(coverage, dict), coverage
            assert coverage["administrative_clip"] is False, coverage
            assert coverage["osm_types"] == ["node"], coverage
            assert coverage["scope"] == "rectangular_extract", coverage
            return f"{body['count']} POIs, nearest {body['pois'][0]['distance_m']:.0f} m, coverage=rectangle"

        runner.run("GET /v1/locations/nearby", ok)

        def filtered() -> str:
            response = client.get(
                "/v1/locations/nearby",
                params={"lat": LAT, "lng": LNG, "radius_m": 8000, "categories": "food,lodging"},
            )
            assert response.status_code == 200, response.text
            body = response.json()
            assert all(p["category"] in {"food", "lodging"} for p in body["pois"])
            return f"{body['count']} POIs in {sorted({p['category'] for p in body['pois']})}"

        runner.run("GET /v1/locations/nearby?categories", filtered)

        def null_island() -> str:
            response = client.get("/v1/locations/nearby", params={"lat": 0, "lng": 0})
            assert response.status_code == 422, response.status_code
            assert response.json()["error"]["code"] == "invalid_parameter", response.text
            return "lat=0&lng=0 -> 422 invalid_parameter"

        runner.run("null island rejected", null_island)

        def bad_category() -> str:
            response = client.get(
                "/v1/locations/nearby",
                params={"lat": LAT, "lng": LNG, "categories": "nightclub"},
            )
            assert response.status_code == 422, response.status_code
            assert response.json()["error"]["code"] == "invalid_parameter", response.text
            return "unknown category -> 422 invalid_parameter"

        runner.run("unknown category rejected", bad_category)

        def bad_radius() -> str:
            response = client.get(
                "/v1/locations/nearby", params={"lat": LAT, "lng": LNG, "radius_m": 999999}
            )
            assert response.status_code == 422, response.status_code
            return "radius_m=999999 -> 422"

        runner.run("radius bounded", bad_radius)

    def missing_store() -> str:
        original = service.settings.osm_pois_path
        try:
            object.__setattr__(service.settings, "osm_pois_path", Path("/nonexistent/pois.parquet"))
            app2 = create_app(api_settings=api, service=service)
            with TestClient(app2) as client2:
                response = client2.get("/v1/locations/nearby", params={"lat": LAT, "lng": LNG})
                assert response.status_code == 503, response.status_code
                assert response.json()["error"]["code"] == "locations_unavailable", response.text
        finally:
            object.__setattr__(service.settings, "osm_pois_path", original)
        return "missing store -> 503 locations_unavailable"

    runner.run("unbuilt store reports 503", missing_store)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify the OSM POI store.")
    parser.add_argument("--path", default="", help="override the parquet path")
    args = parser.parse_args(argv)

    settings = load_settings()
    path = Path(args.path) if args.path else settings.osm_pois_path
    if not path.is_file():
        print(f"error: POI store not built: {path}", file=sys.stderr)
        print("run: python backend/tools/ingest_osm_pois.py", file=sys.stderr)
        return 2

    runner = Runner()
    try:
        store = PoiStore(path)
        print(f"store: {path.name} ({path.stat().st_size/1e6:.1f} MB)")
        run_store(runner, store)
        service = RagService.from_settings(settings)
        run_api(runner, service)
        store.close()
    except Exception:  # pragma: no cover
        print("error: the harness could not run", file=sys.stderr)
        traceback.print_exc()
        return 2

    passed, total = runner.summary()
    print(f"\n=== {passed}/{total} POI checks passed ===")
    return 0 if passed == total else 1


if __name__ == "__main__":
    raise SystemExit(main())

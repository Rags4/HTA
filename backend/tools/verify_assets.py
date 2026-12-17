"""Test startup and failure isolation using an explicit snapshot directory."""
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from hta_api.main import create_app
from hta_core.assets import INDEX, MAPPING, POIS, SITES
from hta_core.errors import ConfigurationError


def check(root: Path) -> None:
    paths = {
        "HTA_FAISS_INDEX": str(root / INDEX),
        "HTA_FAISS_MAPPING": str(root / MAPPING),
        "HTA_SITES_GEOJSON": str(root / SITES),
        "HTA_OSM_POIS": str(root / POIS),
        "HTA_WARMUP": "false",
    }
    nearby = "/v1/locations/nearby?lat=10.78&lng=79.13&limit=2"
    with patch.dict(os.environ, paths), TemporaryDirectory() as folder:
        with TestClient(create_app()) as client:
            assert client.get("/health").json()["index"]["vectors"] == 10330
            assert client.get("/v1/locations/sites?limit=1").json()["total"] == 1273
            assert client.get(nearby).json()["count"] == 2
            result = client.post("/v1/assistant/query", json={
                "mode": "retrieval", "question": "Great Living Chola Temples",
            })
            assert result.status_code == 200 and result.json()["sources"]
            print("PASS restored index, catalogue, nearby query and live embedding retrieval")
        bad = Path(folder) / "broken"
        for key in ("HTA_FAISS_MAPPING", "HTA_FAISS_INDEX"):
            with patch.dict(os.environ, {key: str(bad)}):
                try:
                    with TestClient(create_app()):
                        raise AssertionError(f"Accepted invalid {key}")
                except ConfigurationError as error:
                    assert str(bad) in str(error)
                    print("PASS", error)
            bad.write_bytes(b"invalid snapshot")
        with patch.dict(os.environ, {"HTA_OSM_POIS": str(bad)}):
            with TestClient(create_app()) as client:
                assert client.get(nearby).status_code == 503
                assert client.get("/v1/locations/sites?limit=1").status_code == 200
                assert client.get("/health").json()["index"]["vectors"] == 10330
                print("PASS damaged POI store isolated")


if __name__ == "__main__":
    check(Path(sys.argv[1]).resolve(strict=True))

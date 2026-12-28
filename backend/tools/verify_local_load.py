"""Local, authenticated, in-process concurrency smoke test. No hosted inference."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
import secrets
from time import perf_counter
from unittest.mock import patch

from fastapi.testclient import TestClient


def main():
    users = {name: secrets.token_urlsafe(32) for name in ("one", "two")}
    with patch.dict(os.environ, HTA_USER_TOKENS=json.dumps(users), HTA_API_HOST="127.0.0.1",
                    HTA_CORS_ORIGINS="https://hta-theta.vercel.app", HTA_WARMUP="false",
                    HTA_LLM_PROVIDER="ollama", HTA_GROUNDING_STRICT="true"):
        from hta_api.main import create_app
        app = create_app()

        def send(i):
            key = users["one" if i % 2 else "two"]
            headers = {"Authorization": "Bearer " + key}
            start = perf_counter()
            if i % 4 < 2:
                result = client.get("/v1/locations/sites?limit=1", headers=headers)
                result.raise_for_status()
                assert result.json()["total"] == 1273
            else:
                result = client.post("/v1/assistant/query", headers=headers, json={
                    "question": "Tell me about Mahabalipuram", "mode": "retrieval"})
                result.raise_for_status()
                assert result.json()["sources"][0]["unesco_id"] == "249"
            return round(1000 * (perf_counter() - start))

        with TestClient(app) as client:
            headers = {"Authorization": "Bearer " + users["one"]}
            assert client.get("/health").status_code == 401
            origin = os.environ["HTA_CORS_ORIGINS"]
            for site, expected in [(origin, 200), ("https://untrusted.example.org", 400)]:
                preflight = client.options("/v1/assistant/stream", headers={
                    "Origin": site, "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "authorization,content-type"})
                assert preflight.status_code == expected
            headers["Origin"] = origin
            health = client.get("/health", headers=headers).json()
            assert health["status"] == "ok" and not any(k.endswith("_path") for k in health["index"])
            with ThreadPoolExecutor(4) as pool:
                durations = sorted(pool.map(send, range(24)))
            print("24 successful requests, concurrency 4, p95 ms", durations[22])
            response = client.post("/v1/assistant/stream", headers=headers, json={
                "question": "Tell me about Mahabalipuram", "mode": "retrieval"})
            assert response.headers["access-control-allow-origin"] == origin
            assert "event: sources" in response.text and "event: done" in response.text
            assert "event: error" not in response.text
            print("Authenticated retrieval SSE passed")


if __name__ == "__main__":
    main()

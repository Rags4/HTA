"""CPU-only smoke test for the built HTA image. Never contacts a model provider."""
import json
import os
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

BASE = "http://127.0.0.1:8010"


def request(path, data=None):
    req = Request(BASE + path, headers={"Authorization": "Bearer " + os.environ["HTA_ACCESS_TOKEN"], "Content-Type": "application/json"},
                  data=json.dumps(data).encode() if data else None)
    with urlopen(req, timeout=15) as response:
        assert response.status == 200
        return response.read().decode()


def main():
    for _ in range(60):
        try:
            health = json.loads(request("/health"))
            break
        except URLError:
            time.sleep(1)
    else:
        raise RuntimeError("No API startup")
    try:
        with urlopen(BASE + "/health", timeout=5):
            raise AssertionError("Anonymous health request succeeded")
    except HTTPError as exc:
        assert exc.code == 401
    assert health["status"] == "ok" and health["grounding"]["strict"], health
    assert health["index"]["vectors"] == 10330 and health["index"]["dimension"] == 1024
    assert json.loads(request("/v1/locations/sites?limit=1"))["total"] == 1273
    assert json.loads(request("/v1/locations/nearby?lat=10.78&lng=79.13&limit=2"))["count"] == 2
    question = {"question": "Tell me about Mahabalipuram", "mode": "retrieval"}
    response = json.loads(request("/v1/assistant/query", question))
    assert response.get("answer") is None and response["sources"][0]["unesco_id"] == "249", response
    stream = request("/v1/assistant/stream", question)
    assert "event: sources" in stream and "event: done" in stream and "event: error" not in stream
    print("PASS startup, strict health, FAISS, sites, POIs, retrieval and SSE with fixture embeddings")


if __name__ == "__main__":
    main()

import pytest
from fastapi.testclient import TestClient
from fastapi.responses import StreamingResponse

from hta_api.main import create_app
from hta_core.gpu import MANIFEST, verify_gpu


def test_pilot(monkeypatch):
    origin = "https://pilot.example.org"
    monkeypatch.setenv("HTA_API_HOST", "0.0.0.0")
    monkeypatch.setenv("HTA_CORS_ORIGINS", origin)
    for name in ("HTA_ACCESS_TOKEN", "RUNPOD_SECRET_HTA_ACCESS_TOKEN"):
        monkeypatch.delenv(name, raising=False)
    with pytest.raises(RuntimeError):
        create_app()
    token = "x" * 43
    monkeypatch.setenv("RUNPOD_SECRET_HTA_ACCESS_TOKEN", token)
    app = create_app()

    @app.get("/fixture")
    def fixture():
        return StreamingResponse(iter(["data: ok"]), media_type="text/event-stream")

    client = TestClient(app)
    assert client.get("/health").status_code == 401
    assert client.post("/v1/assistant/query", headers={"Authorization": "Bearer wrong"}).status_code == 401
    for site, code in [(origin, 200), ("https://other.example.org", 400)]:
        assert client.options("/fixture", headers={"Origin": site, "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization"}).status_code == code
    client.headers.update({"Authorization": "Bearer " + token})
    assert client.get("/docs").status_code == 404
    for _ in range(59):
        result = client.get("/fixture")
        assert result.text == "data: ok" and "no-store" in result.headers["cache-control"]
    assert client.get("/fixture").status_code == 429


def test_weights():
    models = [dict(name=k, digest=v, size_vram=100) for k, v in MANIFEST["models"].items()]
    calls = []

    def rpc(endpoint, body=None):
        calls.append(endpoint)
        return {"models": models, "embeddings": [[0]*1024]}

    verify_gpu(["bge-m3", "qwen3:8b"], rpc)
    assert calls == ["tags", "embed", "generate", "ps"]
    calls.clear()
    verify_gpu(["bge-m3"], rpc)
    assert "generate" not in calls
    models[0]["size_vram"] = 0
    with pytest.raises(RuntimeError, match="residency"):
        verify_gpu(["bge-m3"], rpc)
    models[0]["digest"] = "wrong"
    with pytest.raises(RuntimeError, match="manifest"):
        verify_gpu(["bge-m3"], rpc)


def test_individuals(monkeypatch):
    import json
    from concurrent.futures import ThreadPoolExecutor
    from fastapi import Request
    from hta_api import access

    monkeypatch.setenv("HTA_API_HOST", "0.0.0.0")
    monkeypatch.setenv("HTA_CORS_ORIGINS", "https://pilot.example.org")
    for key in ("HTA_ACCESS_TOKEN", "RUNPOD_SECRET_HTA_ACCESS_TOKEN"):
        monkeypatch.delenv(key, raising=False)
    users = {"alice": "a"*43, "bob": "b"*43}
    for bad in ["{}", "invalid", json.dumps(dict(users, bob=users["alice"]))]:
        monkeypatch.setenv("HTA_USER_TOKENS", bad)
        with pytest.raises(RuntimeError):
            create_app()
    monkeypatch.setenv("HTA_USER_TOKENS", json.dumps(users))
    app = create_app()

    @app.post("/fixture")
    async def fixture(request: Request):
        return [request.state.identity, len(await request.body())]

    alice = {"Authorization": "Bearer " + users["alice"]}
    bob = {"Authorization": "Bearer " + users["bob"]}
    # Exercise the shared limiter without starting the models.
    client = TestClient(app)
    assert client.post("/fixture", headers=bob, content=iter([b"x"*65536,b"y"])).status_code == 413
    assert client.post("/fixture", headers=bob, content=b"ok").json() == ["bob", 2]
    assert client.post("/fixture", headers=list(alice.items())+list(bob.items())).status_code == 401
    with ThreadPoolExecutor(8) as pool:
        results = list(pool.map(lambda _: client.post("/fixture", headers=alice).status_code, range(72)))
    assert results.count(200) == 60 and results.count(429) == 12
    assert client.post("/fixture", headers=bob).status_code == 200
    monkeypatch.setenv("HTA_USER_TOKENS", json.dumps({"bob": users["bob"]}))
    assert TestClient(create_app()).get("/health", headers=alice).status_code == 401


def test_monitor(tmp_path):
    from pathlib import Path
    import runpy

    probe = runpy.run_path(str(Path(__file__).resolve().parents[2] / "deploy/runpod/healthcheck.py"))
    change = probe["transition"]
    state = tmp_path / "pilot.state"
    assert change(state, "ok") is None
    assert change(state, "degraded") == "alert"
    assert change(state, "degraded") is None
    assert change(state, "ok") == "recovered"
    assert change(state, "ok") is None
    with pytest.raises(ValueError):
        change(tmp_path / ".env", "degraded")

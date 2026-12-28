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

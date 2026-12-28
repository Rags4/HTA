"""Verify approved Ollama manifests before warming GPU models."""
import json
from urllib.request import Request, urlopen

from .assets import MANIFEST


def rpc(endpoint, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = Request("http://127.0.0.1:11434/api/" + endpoint, data=data,
                  headers={"Content-Type": "application/json"})
    with urlopen(req, timeout=180) as response:
        return json.load(response)


def verify_gpu(models, call=rpc):
    names = [m if ":" in m else m + ":latest" for m in models]
    installed = {m["name"]: m["digest"] for m in call("tags")["models"]}
    for name in names:
        if name not in MANIFEST["models"] or installed.get(name) != MANIFEST["models"][name]:
            raise RuntimeError(f"Unexpected Ollama manifest for {name}")
    for i, name in enumerate(names):
        params = {"model": name, "keep_alive": "15m"}
        if i == 0:
            vectors = call("embed", dict(params, input="India"))["embeddings"]
            if len(vectors[0]) != 1024:
                raise RuntimeError("Invalid embedding dimension")
        else:
            call("generate", dict(params, stream=False, prompt=""))
    resident = {m["name"]: m for m in call("ps")["models"]}
    for name in names:
        model = resident.get(name, {})
        if model.get("digest") != installed[name] or model.get("size_vram", 0) <= 0:
            raise RuntimeError(f"GPU residency check failed for {name}")
        print("Verified GPU model", name, model["size_vram"], "VRAM bytes")

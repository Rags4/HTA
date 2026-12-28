"""Validate offline against a downloaded Runpod REST v2 OpenAPI JSON file."""
from pathlib import Path
import json
import sys

from jsonschema import Draft202012Validator

here = Path(__file__).resolve().parent
spec = json.loads(Path(sys.argv[1]).read_text("utf-8-sig"))
template = json.loads((here / "template.v2.json").read_text("utf-8-sig"))
mounts = json.loads((here / "pod-storage.example.json").read_text("utf-8-sig"))["mounts"]
from plan import plan
pod = plan(template["env"]["HTA_CORS_ORIGINS"], template["image"].split("@")[1], "US-TEST-1", "testvolume", "NVIDIA GeForce RTX 4090")
assert pod["ports"] == ["8010/http"] and pod["env"]["HTA_REQUIRE_GPU"] == "true"
for name, obj in (("CreatePodRequest", pod), ("CreateTemplateRequest", template), ("Mounts", mounts)):
    schema = {"components": spec["components"], "$ref": "#/components/schemas/" + name}
    Draft202012Validator(schema).validate(obj)
    print(name, "schema passed")
env = template["env"]
assert not template["public"] and not template["ports"] and not template["serverless"]
assert not template["startSsh"] and not template["startJupyter"]
assert env["HTA_CORS_ORIGINS"] == "https://hta-theta.vercel.app"
for config in (env, pod["env"]):
    assert {k:v for k,v in config.items() if "KEY" in k or "TOKEN" in k} == {
        "HTA_ACCESS_TOKEN": "{{ RUNPOD_SECRET_HTA_ACCESS_TOKEN }}"}
assert env["OLLAMA_HOST"] == "http://127.0.0.1:11434"
assert env["OLLAMA_MODELS"] == mounts["network"][0]["path"] + "/ollama"
assert env["HTA_MODEL_LOAD_MODE"] in ("auto", "preloaded")
assert env["HTA_GROUNDING_STRICT"] == "true"
assert template["image"].startswith("ghcr.io/rags4/hta-api@sha256:")
print("Private template safety and storage checks passed. Placeholders still require replacement.")

for origin, digest in [
    ("https://untrusted.example.org", template["image"].split("@")[1]),
    (env["HTA_CORS_ORIGINS"], "sha256:" + "0"*64),
]:
    try:
        plan(origin, digest, "TEST", "testvolume", "testgpu")
    except ValueError:
        continue
    raise RuntimeError("Unexpected origin or image accepted")
print("Origin and image pin checks passed")

"""Local Phase A inventory. Run from backend with python -m tools.inventory_phase_a."""
import hashlib
import json
import os
from urllib.request import urlopen
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path

import faiss
import duckdb
from packaging.requirements import Requirement

from hta_core.assets import MANIFEST, INDEX, MAPPING, SITES, POIS, META
from hta_core.config import project_root
from hta_core.rag.cross_encoder import CACHE, FILES


def main():
    root = project_root()
    store = Path(os.getenv("OLLAMA_MODELS") or Path.home() / ".ollama/models")
    records, problems = {}, []

    def check(path, group, expected=None, size=None, required=True):
        path = path.resolve()
        if str(path) in records:
            return records[str(path)]["ok"]
        actual = digest = None
        if path.is_file():
            actual = path.stat().st_size
            with path.open("rb") as f:
                digest = hashlib.file_digest(f, "sha256").hexdigest()
        ok = digest is not None and (expected is None or expected == digest) and (size is None or size == actual)
        records[str(path)] = dict(group=group, bytes=actual, sha256=digest, expected=expected, ok=ok)
        if not ok and required:
            problems.append(str(path))
        return ok

    for key, ref in MANIFEST["files"].items():
        runtime = key in (INDEX, MAPPING, SITES, POIS, META)
        check(root / key, "runtime" if runtime else "rebuild", ref["sha256"], ref["bytes"], runtime)
    for name in ("backend/assets.json", "backend/requirements.txt", "data/raw/whc001.csv"):
        check(root / name, "reference", required=name.startswith("backend"))
    with urlopen("http://127.0.0.1:11434/api/tags", timeout=10) as response:
        tags = {m["name"]: m["digest"] for m in json.load(response)["models"]}
    for tag, expected in MANIFEST["models"].items():
        if tags.get(tag) != expected:
            problems.append(tag)
        name, revision = tag.split(":")
        path = store / "manifests/registry.ollama.ai/library" / name / revision
        if check(path, tag):
            manifest = json.loads(path.read_bytes())
            for blob in [manifest["config"], *manifest["layers"]]:
                digest = blob["digest"].removeprefix("sha256:")
                check(store / "blobs" / ("sha256-" + digest), tag, digest, blob["size"])
    for name, digest in FILES.items():
        check(CACHE / Path(name).name, "optional reranker", digest, required=False)
    deps = {}
    for line in (root / "backend/requirements.txt").read_text().splitlines():
        if line.strip() and not line.startswith("#"):
            req = Requirement(line)
            try:
                deps[line] = version(req.name)
            except PackageNotFoundError:
                deps[line] = "missing"
                if req.name != "pytest":
                    problems.append(line)
                continue
            if deps[line] not in req.specifier:
                problems.append(line)
    stats = {}
    if not problems:
        idx = faiss.read_index(str(root / INDEX))
        rows = json.loads((root / MAPPING).read_bytes())
        stats = dict(vectors=idx.ntotal, dimension=idx.d, mapping=len(rows),
                     properties=len(json.loads((root / SITES).read_bytes())["features"]),
                     pois=duckdb.read_parquet(str(root / POIS)).count("*").fetchall()[0][0])
        if idx.ntotal != len(rows) or idx.d != 1024:
            problems.append("FAISS alignment")
    report = root / "backend/reports/phase-a-inventory.json"
    report.parent.mkdir(exist_ok=True)
    report.write_text(json.dumps(dict(models={k: tags.get(k) for k in MANIFEST["models"]}, files=records, versions=deps, stats=stats, problems=problems), indent=2))
    print(report, stats, problems, flush=True)
    for group in sorted({r["group"] for r in records.values()}):
        print(group, sum(r["bytes"] or 0 for r in records.values() if r["group"] == group))
    raise SystemExit(bool(problems))


if __name__ == "__main__":
    main()

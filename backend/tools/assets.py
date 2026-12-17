"""Validate, back up or restore the frozen HTA dataset without changing the source."""
import argparse
import json
from pathlib import Path
import shutil
import sys
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from hta_core.assets import EXPORT, INDEX, MANIFEST, MAPPING, META, POIS, SITES, verify_file
from hta_core.config import project_root
from hta_core.locations.poi_store import PoiStore


def audit(root: Path) -> None:
    import faiss
    import numpy as np

    for key in MANIFEST["files"]:
        verify_file(key, root / key)
        print("SHA-256 OK", key, flush=True)
    index = faiss.read_index(str(root / INDEX))
    rows = json.loads((root / MAPPING).read_text("utf8"))
    sites = json.loads((root / SITES).read_text("utf8"))["features"]
    if index.d != 1024 or index.ntotal != len(rows) or len(rows) != 10330:
        raise ValueError("Unexpected FAISS shape or mapping size")
    if len({row["chunk_id"] for row in rows}) != len(rows):
        raise ValueError("Duplicate chunk IDs")
    ids = {str(site["properties"]["id_no"]) for site in sites}
    if len(ids) != 1273 or ids != {str(r["metadata"]["source_record_id"]) for r in rows}:
        raise ValueError("GeoJSON property IDs differ from mapping")
    with (root / EXPORT).open(encoding="utf8") as stream:
        for i, (row, line) in enumerate(zip(rows, stream, strict=True)):
            record = json.loads(line)
            if any(row[k] != record[k] for k in ("chunk_id", "text", "metadata")):
                raise ValueError(f"Mapping mismatch at row {i}")
            vector = np.asarray(record["embedding"], dtype="float32")
            if record["embedding_model"] != "bge-m3" or vector.shape != (1024,):
                raise ValueError(f"Invalid embedding at row {i}")
            if not np.allclose(index.reconstruct(i), vector, atol=1e-7, rtol=1e-6):
                raise ValueError(f"FAISS vector mismatch at row {i}")
    print(f"Aligned {len(rows)} vectors and passages across {len(ids)} properties")
    meta = json.loads((root / META).read_text("utf8"))
    store = PoiStore(root / POIS)
    try:
        counts = store.counts()
        if any(meta[k] != value for k, value in counts.items()):
            raise ValueError("POI metadata disagrees with Parquet")
        print("POI counts verified", counts)
    finally:
        store.close()


def rebuild(source: Path, destination: Path) -> None:
    """Recreate the frozen pair from exported embeddings without calling Ollama."""
    import faiss
    import numpy as np

    verify_file(EXPORT, source / EXPORT)
    rows = []
    vectors = np.empty((10330, 1024), dtype="float32")
    with (source / EXPORT).open(encoding="utf8") as stream:
        for vector, line in zip(vectors, stream, strict=True):
            record = json.loads(line)
            vector[:] = record["embedding"]
            rows.append({k: record[k] for k in ("chunk_id", "text", "metadata")})
    faiss.normalize_L2(vectors)
    index = faiss.IndexFlatIP(vectors.shape[1])
    index.add(vectors)
    (destination / INDEX).parent.mkdir(parents=True)
    faiss.write_index(index, str(destination / INDEX))
    (destination / MAPPING).write_text(json.dumps(rows, ensure_ascii=False), encoding="utf8")
    for key in (INDEX, MAPPING):
        verify_file(key, destination / key)


def copy_snapshot(source: Path, destination: Path, rebuild_only: bool = False) -> None:
    if destination.exists():
        raise FileExistsError(f"Choose a new destination: {destination}")
    destination.parent.mkdir(parents=True, exist_ok=True)
    # A private TemporaryDirectory retains owner-only ACLs after rename on
    # Windows. Inherit the destination parent's permissions instead.
    stage = destination.with_name(f".{destination.name}-{uuid4().hex}.tmpdir")
    stage.mkdir()
    try:
        if rebuild_only:
            rebuild(source, stage)
        else:
            for key in MANIFEST["files"]:
                target = stage / key
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source / key, target)
            audit(stage)
        stage.rename(destination)
    except BaseException:
        shutil.rmtree(stage)
        raise
    print("Verified snapshot:", destination)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["verify", "backup", "restore", "rebuild-rag"])
    parser.add_argument("--source", type=Path, default=project_root())
    parser.add_argument("--destination", type=Path)
    args = parser.parse_args()
    if args.action == "verify":
        audit(args.source)
    elif args.destination:
        copy_snapshot(args.source, args.destination, args.action == "rebuild-rag")
    else:
        parser.error("choose a new --destination")

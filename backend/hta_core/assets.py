"""Integrity checks for the frozen HTA dataset release."""
import hashlib
import json
from pathlib import Path

from .config import Settings
from .errors import ConfigurationError

MANIFEST = json.loads(Path(__file__).parents[1].joinpath("assets.json").read_text("utf8"))
RAG = "data/processed/whc001_rag_documents/whc001_"
INDEX = RAG + "faiss.index"
MAPPING = RAG + "faiss_mapping.json"
EXPORT = RAG + "rag_embeddings.jsonl"
SITES = "data/raw/whc001.geojson"
POIS = "data/processed/osm/pois.parquet"
META = "data/processed/osm/pois.meta.json"


def verify_file(key: str, path: Path) -> None:
    expected = MANIFEST["files"][key]
    if not path.is_file():
        raise ConfigurationError(f"Missing {path}. See backend/ASSETS.md for recovery.")
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if digest != expected["sha256"] or path.stat().st_size != expected["bytes"]:
        raise ConfigurationError(f"Snapshot mismatch for {path}. Restore from a verified backup (backend/ASSETS.md).")


def verify_rag(settings: Settings) -> None:
    if settings.embed_model not in {"bge-m3", "bge-m3:latest"} or settings.embedding_dim != 1024:
        raise ConfigurationError("Frozen WHC001 vectors require bge-m3 at 1024 dimensions.")
    verify_file(INDEX, settings.index_path)
    verify_file(MAPPING, settings.mapping_path)

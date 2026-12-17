"""Load and validate the existing FAISS index and its mapping.

Design rules for this module:

* Read-only. The index is opened with `faiss.read_index` and the mapping with
  `json.load`; there is no code path here that writes to either file.
* Loaded once. Construction is expensive (40 MB index, 10,330 mapping rows), so
  callers build one `IndexStore` and reuse it.
* Fail loudly. Every assumption the retrieval code depends on is asserted at
  load time, with a message naming the file and the observed value.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Sequence

from ..config import Settings
from ..deps import require_module
from ..errors import IndexIntegrityError

_REQUIRED_ROW_KEYS = ("chunk_id", "text", "metadata")


class IndexStore:
    """In-memory FAISS index plus its parallel chunk mapping."""

    __slots__ = ("_settings", "_faiss", "_index", "_mapping", "_chunk_ids")

    def __init__(
        self,
        settings: Settings,
        faiss_module: Any,
        index: Any,
        mapping: list[dict[str, Any]],
        chunk_ids: tuple[str, ...],
    ) -> None:
        self._settings = settings
        self._faiss = faiss_module
        self._index = index
        self._mapping = mapping
        self._chunk_ids = chunk_ids

    # -- construction -----------------------------------------------------
    @classmethod
    def load(cls, settings: Settings) -> "IndexStore":
        """Read index + mapping from disk and verify they are consistent."""
        settings.validate()
        faiss = require_module("faiss")

        try:
            index = faiss.read_index(str(settings.index_path))
        except Exception as exc:  # faiss raises bare RuntimeError on bad input
            raise IndexIntegrityError(
                f"Could not read FAISS index {settings.index_path}: {exc}"
            ) from exc

        try:
            with open(settings.mapping_path, "r", encoding="utf-8") as handle:
                mapping = json.load(handle)
        except json.JSONDecodeError as exc:
            raise IndexIntegrityError(
                f"Mapping file is not valid JSON: {settings.mapping_path} "
                f"(line {exc.lineno}, column {exc.colno})"
            ) from exc

        if not isinstance(mapping, list):
            raise IndexIntegrityError(
                f"Mapping must be a JSON list, got {type(mapping).__name__}: "
                f"{settings.mapping_path}"
            )

        dimension = int(getattr(index, "d", 0))
        if dimension != settings.embedding_dim:
            raise IndexIntegrityError(
                f"Index dimension is {dimension}, expected {settings.embedding_dim}. "
                f"Check HTA_EMBEDDING_DIM against {settings.index_path}."
            )

        total = int(getattr(index, "ntotal", 0))
        if total != len(mapping):
            raise IndexIntegrityError(
                f"Index holds {total} vectors but the mapping has {len(mapping)} rows. "
                f"The index and mapping are from different builds."
            )

        chunk_ids = cls._validate_rows(mapping, settings.mapping_path)

        return cls(settings, faiss, index, mapping, chunk_ids)

    @staticmethod
    def _validate_rows(mapping: Sequence[Any], path: Path) -> tuple[str, ...]:
        chunk_ids: list[str] = []
        seen: set[str] = set()
        for position, row in enumerate(mapping):
            if not isinstance(row, dict):
                raise IndexIntegrityError(
                    f"Mapping row {position} is {type(row).__name__}, expected object ({path})."
                )
            missing = [key for key in _REQUIRED_ROW_KEYS if key not in row]
            if missing:
                raise IndexIntegrityError(
                    f"Mapping row {position} is missing {missing} ({path})."
                )
            if not isinstance(row["metadata"], dict):
                raise IndexIntegrityError(
                    f"Mapping row {position} has a non-object 'metadata' ({path})."
                )
            chunk_id = str(row["chunk_id"]).strip()
            if not chunk_id:
                raise IndexIntegrityError(f"Mapping row {position} has an empty chunk_id ({path}).")
            if chunk_id in seen:
                raise IndexIntegrityError(f"Duplicate chunk_id {chunk_id!r} in {path}.")
            seen.add(chunk_id)
            chunk_ids.append(chunk_id)
        if not chunk_ids:
            raise IndexIntegrityError(f"Mapping is empty: {path}")
        return tuple(chunk_ids)

    # -- introspection ----------------------------------------------------
    @property
    def size(self) -> int:
        return len(self._mapping)

    @property
    def dimension(self) -> int:
        return int(getattr(self._index, "d", self._settings.embedding_dim))

    @property
    def chunk_ids(self) -> tuple[str, ...]:
        return self._chunk_ids

    def row(self, position: int) -> dict[str, Any]:
        """Mapping row for a FAISS result position."""
        if position < 0 or position >= len(self._mapping):
            raise IndexError(f"FAISS returned position {position}, outside the mapping.")
        return self._mapping[position]

    def unesco_ids(self) -> set[str]:
        """Every UNESCO property ID represented in the corpus."""
        found: set[str] = set()
        for row in self._mapping:
            meta = row["metadata"]
            value = meta.get("parent_source_record_id") or meta.get("source_record_id")
            if value is not None and str(value).strip():
                found.add(str(value).strip())
        return found

    def describe(self) -> dict[str, Any]:
        """Small dict for health endpoints and logs."""
        return {
            "index_path": str(self._settings.index_path),
            "mapping_path": str(self._settings.mapping_path),
            "vectors": self.size,
            "dimension": self.dimension,
            "documents": len(self.unesco_ids()),
        }

    # -- search primitives ------------------------------------------------
    def normalize_l2(self, vectors: Any) -> None:
        """In-place L2 normalisation, so inner product == cosine similarity."""
        self._faiss.normalize_L2(vectors)

    def search(self, query_vector: Any, top_k: int) -> tuple[Any, Any]:
        """Return (scores, positions) for the nearest `top_k` vectors."""
        return self._index.search(query_vector, top_k)

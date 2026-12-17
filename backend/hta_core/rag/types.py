"""Value objects for the RAG layer.

These shapes are the frozen contract for Task 1. The FastAPI response models in
the next phase will serialise these directly, so field names are deliberately
stable and JSON-friendly.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Mapping

_SOURCE_MARKER = re.compile(r"\[Source\s+(\d+)\]")


def _as_text(value: object) -> str | None:
    """Normalise a metadata value to a non-empty string, or None."""
    if value is None:
        return None
    text = str(value).strip()
    return text or None


@dataclass(frozen=True, slots=True)
class RetrievedChunk:
    """One retrieved passage, joined from FAISS score + mapping row."""

    chunk_id: str
    text: str
    score: float
    metadata: Mapping[str, Any]

    @property
    def unesco_id(self) -> str | None:
        """UNESCO property ID this chunk belongs to.

        The mapping stores `parent_source_record_id` as a string and
        `source_record_id` as an int; both are normalised to a string here so
        callers never have to care which one is present.
        """
        return _as_text(self.metadata.get("parent_source_record_id")) or _as_text(
            self.metadata.get("source_record_id")
        )

    @property
    def site_name(self) -> str | None:
        return _as_text(self.metadata.get("name_en"))

    @property
    def country(self) -> str | None:
        return _as_text(self.metadata.get("country_or_state_as_listed"))

    @property
    def category(self) -> str | None:
        return _as_text(self.metadata.get("category"))

    def to_dict(self) -> dict[str, Any]:
        return {
            "chunk_id": self.chunk_id,
            "score": round(self.score, 6),
            "unesco_id": self.unesco_id,
            "site_name": self.site_name,
            "country": self.country,
            "category": self.category,
            "text": self.text,
        }


@dataclass(frozen=True, slots=True)
class Citation:
    """A source the answer is allowed to cite as [Source N]."""

    chunk_id: str
    unesco_id: str | None
    site_name: str | None
    score: float

    def to_dict(self) -> dict[str, Any]:
        return {
            "chunk_id": self.chunk_id,
            "unesco_id": self.unesco_id,
            "site_name": self.site_name,
            "score": round(self.score, 6),
        }


@dataclass(frozen=True, slots=True)
class Answer:
    """Grounded answer plus the sources it may cite."""

    answer: str
    citations: list[Citation] = field(default_factory=list)
    language: str = "en"
    model: str = ""
    grounded: bool = False
    latency_ms: int = 0

    @property
    def cited_sources(self) -> list[int]:
        """Source numbers actually referenced in the answer text, sorted.

        The prompt asks the model to cite `[Source N]`. This is a convenience
        for verification only: it does not influence the answer.
        """
        found = {int(match) for match in _SOURCE_MARKER.findall(self.answer)}
        return sorted(found)

    def to_dict(self) -> dict[str, Any]:
        return {
            "answer": self.answer,
            "citations": [c.to_dict() for c in self.citations],
            "language": self.language,
            "model": self.model,
            "grounded": self.grounded,
            "latency_ms": self.latency_ms,
        }

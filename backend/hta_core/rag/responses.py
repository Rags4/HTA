"""HTTP-ready response shapes for the dual-mode assistant.

These dataclasses are the frozen contract for Stage 6: `to_dict()` output is
exactly what the FastAPI layer will serialise, so the API can be wired without
reshaping anything here.

Retrieval mode returns `answer: None` and the verbatim chunk text in `sources`;
AI mode returns `answer` populated and the same `sources` it was allowed to cite.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Sequence

from .types import RetrievedChunk

SCORE_LABEL = "technical relevance score (not a confidence percentage)"


@dataclass(frozen=True, slots=True)
class SourceItem:
    """One retrieved passage, ready for display."""

    rank: int
    chunk_id: str
    unesco_id: str | None
    site_name: str | None
    country: str | None
    category: str | None
    score: float
    text: str

    @property
    def score_label(self) -> str:
        """Reminder that a score is relevance, never a confidence percentage."""
        return SCORE_LABEL

    @staticmethod
    def from_chunk(rank: int, chunk: RetrievedChunk) -> "SourceItem":
        return SourceItem(
            rank=rank,
            chunk_id=chunk.chunk_id,
            unesco_id=chunk.unesco_id,
            site_name=chunk.site_name,
            country=chunk.country,
            category=chunk.category,
            score=float(chunk.score),
            text=chunk.text,
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "rank": self.rank,
            "chunk_id": self.chunk_id,
            "unesco_id": self.unesco_id,
            "site_name": self.site_name,
            "country": self.country,
            "category": self.category,
            "score": round(self.score, 6),
            "score_label": SCORE_LABEL,
            "text": self.text,
        }


@dataclass(frozen=True, slots=True)
class AnswerPayload:
    """Generated answer plus its grounding verdict."""

    text: str
    grounded: bool
    model: str
    grounding: dict[str, Any]
    cited_sources: tuple[int, ...] = ()
    withheld: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "text": self.text,
            "grounded": self.grounded,
            "model": self.model,
            "cited_sources": list(self.cited_sources),
            "withheld": self.withheld,
            "grounding": self.grounding,
        }


@dataclass(frozen=True, slots=True)
class QueryResponse:
    """Unified envelope for both response modes."""

    mode: str
    question: str
    language: str
    detail: str
    sources: Sequence[SourceItem] = field(default_factory=tuple)
    answer: AnswerPayload | None = None
    meta: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "mode": self.mode,
            "question": self.question,
            "language": self.language,
            "detail": self.detail,
            "answer": self.answer.to_dict() if self.answer else None,
            "sources": [item.to_dict() for item in self.sources],
            "meta": self.meta,
        }

"""Vector retrieval over the pre-built index.

Mirrors the behaviour validated in `notebooks/hta-rag-clean.ipynb`:

    embed(question) -> L2 normalise -> IndexFlatIP.search -> join mapping

`IndexFlatIP` on normalised vectors is cosine similarity, which is what the
existing index was built for. Scores are therefore in [-1, 1] and higher is
better.
"""

from __future__ import annotations

import re

from ..errors import InvalidQuestionError, RagUnavailable
from .cross_encoder import CrossEncoder
from .embedder import OllamaEmbedder
from .index_store import IndexStore
from .rerank import category_request, overview_subject, site_passages
from .types import RetrievedChunk

# Words that appear in many heritage-site names and would match almost any
# question, so they must not trigger the lexical boost.
_GENERIC_NAME_TOKENS = frozenset(
    {
        "world", "heritage", "site", "sites", "cultural", "natural", "mixed",
        "national", "park", "parks", "temple", "temples", "city", "ancient",
        "area", "areas", "complex", "monument", "monuments", "ensemble",
        "archaeological", "landscape", "property", "properties", "historic",
        "historical", "centre", "center", "region", "valley", "mountain",
        "mountains", "island", "islands", "forest", "reserve", "the", "and",
        "of", "in", "de", "la", "del", "el", "les", "des", "san", "santa",
        "great", "upper", "lower", "north", "south", "east", "west",
    }
)


class Retriever:
    """Question -> top-k grounded passages."""

    __slots__ = ("_store", "_embedder", "_default_top_k", "_max_per_property", "_lexical_boost", "_encoder")

    def __init__(
        self,
        store: IndexStore,
        embedder: OllamaEmbedder,
        default_top_k: int = 5,
        max_per_property: int = 2,
        lexical_boost: bool = True,
        neural_rerank: bool = False,
    ) -> None:
        if default_top_k < 1:
            raise ValueError("default_top_k must be at least 1")
        if max_per_property < 1:
            raise ValueError("max_per_property must be at least 1")
        self._encoder = CrossEncoder() if neural_rerank else None
        self._store = store
        self._embedder = embedder
        self._default_top_k = default_top_k
        self._max_per_property = max_per_property
        self._lexical_boost = lexical_boost

    @property
    def store(self) -> IndexStore:
        return self._store

    @property
    def reranker_status(self) -> str:
        return self._encoder.status if self._encoder else "off"

    @staticmethod
    def _name_match_rank(lowered_question: str, chunk: RetrievedChunk) -> int:
        """0 when the question names this chunk's property, 1 otherwise."""
        name = (chunk.site_name or "").strip().lower()
        if not name:
            return 1
        if name in lowered_question:
            return 0
        for token in re.split(r"[^\w]+", name):
            if (
                len(token) >= 6
                and token not in _GENERIC_NAME_TOKENS
                and token in lowered_question
            ):
                return 0
        return 1

    def retrieve(
        self,
        question: str,
        top_k: int | None = None,
        max_per_property: int | None = None,
    ) -> list[RetrievedChunk]:
        """Rank passages by intent, preserving raw cosine scores for display."""
        text = (question or "").strip()
        if not text:
            raise InvalidQuestionError("Question must be a non-empty string.")

        requested = self._default_top_k if top_k is None else int(top_k)
        if requested < 1:
            raise InvalidQuestionError(f"top_k must be at least 1, got {requested}.")

        cap = self._max_per_property if max_per_property is None else int(max_per_property)
        if cap < 1:
            raise InvalidQuestionError(f"max_per_property must be at least 1, got {cap}.")

        # Search a wider candidate pool so diversity does not cost relevance.
        candidate_limit = min(max(requested * 5, requested), self._store.size)
        subject = overview_subject(text)
        category = category_request(text)
        # A description or category may be entirely absent from the nearest 25.
        if subject or category:
            candidate_limit = self._store.size
        query_vector = self._embedder.embed_query(text)

        if query_vector.shape[1] != self._store.dimension:
            raise RagUnavailable(
                f"Query vector has {query_vector.shape[1]} dimensions but the index has "
                f"{self._store.dimension}."
            )

        self._store.normalize_l2(query_vector)
        scores, positions = self._store.search(query_vector, candidate_limit)

        pool: list[RetrievedChunk] = []
        for score, position in zip(scores[0], positions[0]):
            index = int(position)
            if index < 0:  # faiss pads with -1 when the index is smaller than k
                continue
            row = self._store.row(index)
            pool.append(
                RetrievedChunk(
                    chunk_id=str(row["chunk_id"]),
                    text=str(row["text"]),
                    score=float(score),
                    metadata=row["metadata"],
                )
            )

        if subject:
            focused = site_passages(pool, subject, _GENERIC_NAME_TOKENS)
            if focused:
                # Keep the overview first. Rank only supporting historical passages.
                limit = min(requested, cap)
                if self._encoder and limit > 1:
                    focused[1:7] = self._encoder.rank(text, focused[1:7])
                return focused[:limit]
            # Keep the normal candidate window for unresolved or compound questions.
            pool = pool[:requested * 5]
        if category:
            pool = [row for row in pool if (row.category or "").casefold() == category]
            cap = 1

        # IndexFlatIP already returns descending order; the explicit sort keeps
        # the contract independent of the index type. With the lexical boost on,
        # a chunk whose property the question names moves ahead of the rest and
        # the remaining chunks follow by score. Cosine scores are never altered.
        lowered = text.lower()
        if self._lexical_boost:
            def order_key(item: RetrievedChunk) -> tuple[int, float]:
                return (self._name_match_rank(lowered, item), -item.score)
        else:
            def order_key(item: RetrievedChunk) -> tuple[float, ...]:
                return (-item.score,)

        pool.sort(key=order_key)

        selected: list[RetrievedChunk] = []
        overflow: list[RetrievedChunk] = []
        per_property: dict[str, int] = {}

        shortlist = max(requested, 6) if self._encoder else requested
        for chunk in pool:
            key = chunk.unesco_id or chunk.chunk_id
            if per_property.get(key, 0) < cap:
                per_property[key] = per_property.get(key, 0) + 1
                selected.append(chunk)
                if len(selected) == shortlist:
                    break
            else:
                overflow.append(chunk)

        if not category and len(selected) < requested:
            for chunk in overflow:
                selected.append(chunk)
                if len(selected) == shortlist:
                    break

        selected.sort(key=order_key)
        if self._encoder:
            # Rerank a bounded, diversified shortlist. Retain the lexical priority tier.
            selected[:6] = self._encoder.rank(text, selected[:6])
            if self._lexical_boost:
                selected.sort(key=lambda row: self._name_match_rank(lowered, row))
        return selected[:requested]

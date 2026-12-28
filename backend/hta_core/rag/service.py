"""RagService — the single entry point used by the CLI today and FastAPI later.

Two customer-selectable modes share one retrieval engine:

    service.query(question, mode="ai")         -> QueryResponse (answer + sources)
    service.query(question, mode="retrieval")  -> QueryResponse (sources only)

`retrieve()` and `answer()` keep their Stage 1 signatures so the Stage 4 harness
and any existing caller continue to work unchanged.

Construction loads the FAISS index once. The index and mapping are opened
read-only; no method here writes to disk.
"""

from __future__ import annotations

import re
import time
from dataclasses import replace
from typing import Any, Iterator

from ..config import Settings, load_settings
from ..errors import InvalidQuestionError, QuestionTooLongError
from .answerer import Answerer
from .hosted import HostedAnswerer
from .embedder import OllamaEmbedder
from .localized import blocked_reply, grounding_claim, localized_reply, resolve
from .grounding import WITHHELD_ANSWER_TEXT, validate_grounding
from .index_store import IndexStore
from .modes import DetailLevel, ResponseMode
from .responses import AnswerPayload, QueryResponse, SourceItem
from .retriever import Retriever
from .types import Answer, Citation, RetrievedChunk


# How long a `/health` payload may be reused before the model probes re-run.
HEALTH_CACHE_TTL_SECONDS = 5.0


_MISSING_TERM = (
    "I couldn't find that term in the retrieved passages. "
    "Can you give a related heritage site or another spelling?"
)


def _clarification(question: str, language: str, results: list[RetrievedChunk]) -> str | None:
    """A stateless request cannot resolve a bare site reference."""
    if language.lower().split("-")[0] != "en":
        return None
    # A stateless assistant cannot infer local rules from a building type.
    visit = re.fullmatch(
        r"(?:what (?:should|do) I (?:know|need to know|wear)|any tips) before visiting "
        r"(?:a|the|this|that) (temple|mosque|church|shrine|monastery)[?.!]*",
        question.strip(), re.I,
    )
    if visit:
        return f"Which {visit[1].lower()} are you visiting? Please share its name or location."
    # Skip generation for single-term definitions with no matching evidence.
    term = re.fullmatch(r"(?:what is|define) (?:an? |the )?([a-zA-Z]{4,})[?.!]*", question.strip(), re.I)
    if term and not any(
        re.search(rf"\b{term[1]}\b", f"{item.site_name} {item.country} {item.category} {item.text}", re.I)
        for item in results
    ):
        return _MISSING_TERM
    match = re.fullmatch(
        r"(?:when was|who (?:built|founded)|where is|how old is|tell me about)\s+"
        r"(?:the|this|that)\s+(temple|fort|palace|monument|church|site|mosque|castle)"
        r"(?:\s+(?:built|completed|constructed|founded|located))?[?.!]*",
        question.strip(), re.I,
    )
    if match:
        return f"Which {match[1].lower()} do you mean? Please share its name or location."
    return None


class RagService:
    """Facade over index, embedder, retriever, answerer and grounding."""

    __slots__ = ("_settings", "_store", "_embedder", "_retriever", "_answerer", "_health_cache")

    def __init__(
        self,
        settings: Settings,
        store: IndexStore,
        embedder: OllamaEmbedder,
        retriever: Retriever,
        answerer: Answerer,
    ) -> None:
        self._settings = settings
        self._store = store
        self._embedder = embedder
        self._retriever = retriever
        self._answerer = answerer
        self._health_cache: tuple[float, dict[str, Any]] | None = None

    @classmethod
    def from_settings(
        cls,
        settings: Settings | None = None,
        *,
        store: IndexStore | None = None,
        embedder: OllamaEmbedder | None = None,
        answerer: Answerer | None = None,
    ) -> "RagService":
        """Build the service, loading the index unless one is injected."""
        resolved = settings or load_settings()
        resolved.validate()

        index_store = store or IndexStore.load(resolved)
        embedder_impl = embedder or OllamaEmbedder(resolved)
        answerer_impl = answerer or (HostedAnswerer(resolved) if resolved.llm_provider == "openai" else Answerer(resolved))

        retriever = Retriever(
            index_store,
            embedder_impl,
            resolved.default_top_k,
            resolved.max_chunks_per_property,
            resolved.lexical_name_boost,
            neural_rerank=resolved.neural_rerank,
        )
        return cls(resolved, index_store, embedder_impl, retriever, answerer_impl)

    # -- introspection ----------------------------------------------------
    @property
    def settings(self) -> Settings:
        return self._settings

    @property
    def store(self) -> IndexStore:
        return self._store

    def retrieve(self, question: str, top_k: int | None = None) -> list[RetrievedChunk]:
        """Top-k grounded passages for a question (no generation)."""
        return self._retriever.retrieve(self._validate_question(question), top_k=top_k)

    def describe(self) -> dict[str, Any]:
        """Static description of what is loaded (no network calls)."""
        return {
            **self._store.describe(),
            "reranker": self._retriever.reranker_status,
            "embed_model": self._settings.embed_model,
            "chat_model": self._settings.chat_model,
            "ollama_host": self._settings.ollama_host,
            "default_top_k": self._settings.default_top_k,
            "max_question_chars": self._settings.max_question_chars,
            "grounding_strict": self._settings.grounding_strict,
        }

    def health(self) -> dict[str, Any]:
        """Readiness payload exposed at GET /health.

        The two model probes are network calls, so the payload is cached for a
        few seconds. That keeps steady-state healthchecks sub-millisecond even
        when Ollama is unreachable, while still noticing recovery within
        `HEALTH_CACHE_TTL_SECONDS`.
        """
        now = time.monotonic()
        if self._health_cache is not None:
            cached_at, cached_payload = self._health_cache
            if (now - cached_at) < HEALTH_CACHE_TTL_SECONDS:
                return cached_payload

        payload = {
            "index": self._store.describe(),
            "models": {
                "embed": self._embedder.check(),
                "chat": self._answerer.probe_model(),
            },
            "modes": [ResponseMode.AI.value, ResponseMode.RETRIEVAL.value],
            "limits": {
                "max_question_chars": self._settings.max_question_chars,
                "max_chunks_per_property": self._settings.max_chunks_per_property,
                "lexical_name_boost": self._settings.lexical_name_boost,
            },
            "grounding": {
                "strict": self._settings.grounding_strict,
                "min_coverage": self._settings.grounding_min_coverage,
                "min_entity_support": self._settings.grounding_min_entity_support,
            },
        }
        self._health_cache = (now, payload)
        return payload

    def warmup(self) -> dict[str, Any]:
        """Load the chat model without answering a question.

        Used by the optional startup warm-up (`HTA_WARMUP=true`). Best-effort:
        it reports failure instead of raising, so a cold or unavailable model
        can never prevent the API from starting.
        """
        started = time.perf_counter()
        try:
            self._answerer.ensure_model()
        except Exception as exc:  # noqa: BLE001 - reported, never raised
            return {
                "ok": False,
                "ms": 0,
                "total_ms": int((time.perf_counter() - started) * 1000),
                "detail": f"{type(exc).__name__}: {exc}",
            }

        elapsed = self._answerer.warm()
        return {
            "ok": elapsed >= 0,
            "ms": max(elapsed, 0),
            "total_ms": int((time.perf_counter() - started) * 1000),
            "detail": None if elapsed >= 0 else "generation failed during warm-up",
        }

    # -- request handling -------------------------------------------------
    def _check_claim(self, key, intent, language, results, text, fact, answer):
        claim = fact[1] if fact else grounding_claim(key, intent, language, results, answer)
        report = validate_grounding(
            claim or answer, results, text,
            min_coverage=self._settings.grounding_min_coverage,
            min_entity_support=self._settings.grounding_min_entity_support,
        )
        if not claim and answer:
            return replace(report, status="warning", is_grounded=False,
                           flags=(*report.flags, "localized_claim_mismatch"))
        return report

    def query(
        self,
        question: str,
        mode: str | ResponseMode = ResponseMode.AI,
        language: str = "en",
        detail: str | DetailLevel = DetailLevel.SHORT,
        top_k: int | None = None,
    ) -> QueryResponse:
        """Single dispatcher for both response modes."""
        parsed_mode = ResponseMode.parse(mode)
        parsed_detail = DetailLevel.parse(detail)
        text = self._validate_question(question)

        started = time.perf_counter()
        key, intent = resolve(text, language)
        results = self._retriever.retrieve(key, top_k=top_k)
        retrieval_ms = int((time.perf_counter() - started) * 1000)

        sources = tuple(
            SourceItem.from_chunk(rank, chunk) for rank, chunk in enumerate(results, start=1)
        )
        meta: dict[str, Any] = {
            "top_k": top_k if top_k is not None else self._settings.default_top_k,
            "retrieved": len(sources),
            "distinct_properties": len({s.unesco_id for s in sources if s.unesco_id}),
            "latency_ms": {"retrieval": retrieval_ms, "generation": 0, "total": retrieval_ms},
            "index": {
                "vectors": self._store.size,
                "dimension": self._store.dimension,
                "documents": len(self._store.unesco_ids()),
            },
        }

        # ---- Mode 2: retrieval only. The chat model is never touched. ----
        if parsed_mode is ResponseMode.RETRIEVAL:
            meta["llm_called"] = False
            return QueryResponse(
                mode=parsed_mode.value,
                question=text,
                language=language,
                detail=parsed_detail.value,
                sources=sources,
                answer=None,
                meta=meta,
            )

        # ---- Mode 1: AI-generated answer --------------------------------
        clarification = _clarification(text, language, results)
        fact = localized_reply(key, intent, language, results)
        if fact:
            composed = Answer(answer=fact[0], language=language, model="catalogue")
        elif clarification:
            composed = Answer(answer=clarification, language=language, model="clarification")
        else:
            self._answerer.ensure_model()
            composed = self._answerer.compose(text, results, language, parsed_detail.value)
        report = self._check_claim(key, intent, language, results, text, fact, composed.answer)

        withheld = False
        answer_text = composed.answer
        if clarification:
            flag = "insufficient_context" if clarification == _MISSING_TERM else "ambiguous_site"
            report = replace(report, status="insufficient", flags=(flag,), is_grounded=False)
        elif self._settings.grounding_strict and not report.is_grounded:
            withheld = True
            report = replace(report, status="blocked", withheld=True)
            answer_text = blocked_reply(language, WITHHELD_ANSWER_TEXT)

        generation_ms = composed.latency_ms
        meta["latency_ms"] = {
            "retrieval": retrieval_ms,
            "generation": generation_ms,
            "total": retrieval_ms + generation_ms,
        }
        meta["llm_called"] = bool(results) and not (clarification or fact)
        meta["model"] = composed.model or self._settings.chat_model

        return QueryResponse(
            mode=parsed_mode.value,
            question=text,
            language=language,
            detail=parsed_detail.value,
            sources=sources,
            answer=AnswerPayload(
                text=answer_text,
                grounded=report.is_grounded,
                model=composed.model or self._settings.chat_model,
                grounding=report.to_dict(),
                cited_sources=report.cited_sources,
                withheld=withheld,
            ),
            meta=meta,
        )

    # -- streaming (Stage 6-B) --------------------------------------------
    def ensure_capable(self, mode: str | ResponseMode = ResponseMode.AI) -> None:
        """Raise when the requested mode cannot be served.

        Only AI mode has a precondition (the chat model). Called before a
        response body starts, so the API answers 503 JSON instead of opening a
        stream whose first event could only be an error.
        """
        if ResponseMode.parse(mode) is ResponseMode.AI:
            self._answerer.ensure_model()

    def validate_request(
        self,
        question: str,
        mode: str | ResponseMode = ResponseMode.AI,
        detail: str | DetailLevel = DetailLevel.SHORT,
    ) -> tuple[ResponseMode, DetailLevel, str]:
        """Parse and validate a request without doing any work.

        Exposed so the streaming endpoint can fail fast with a 422 *before* the
        response body starts, instead of emitting an in-band error event.
        """
        return ResponseMode.parse(mode), DetailLevel.parse(detail), self._validate_question(question)

    def stream_answer(
        self,
        question: str,
        mode: str | ResponseMode = ResponseMode.AI,
        language: str = "en",
        detail: str | DetailLevel = DetailLevel.SHORT,
        top_k: int | None = None,
    ) -> Iterator[dict[str, Any]]:
        """Yield `{"event": ..., "data": ...}` dicts for server-sent events.

        Event order: `meta` → `sources` → (`delta`*) → `grounding` → `done`.
        Retrieval mode emits `meta`, `sources`, `done` and never touches the LLM.

        With `HTA_GROUNDING_STRICT=true` the deltas are held back until the
        verdict is known, so an ungrounded answer can still be withheld; that
        trade-off costs time-to-first-token and is documented in the README.
        """
        parsed_mode, parsed_detail, text = self.validate_request(question, mode, detail)
        top_k = top_k if top_k is not None else self._settings.default_top_k

        started = time.perf_counter()
        key, intent = resolve(text, language)
        results = self._retriever.retrieve(key, top_k=top_k)
        retrieval_ms = int((time.perf_counter() - started) * 1000)

        sources = tuple(
            SourceItem.from_chunk(rank, chunk) for rank, chunk in enumerate(results, start=1)
        )
        clarification = _clarification(text, language, results) if parsed_mode is ResponseMode.AI else None
        fact = localized_reply(key, intent, language, results) if parsed_mode is ResponseMode.AI else None
        direct = fact[0] if fact else clarification
        yield {
            "event": "meta",
            "data": {
                "mode": parsed_mode.value,
                "question": text,
                "language": language,
                "detail": parsed_detail.value,
                "top_k": top_k,
                "llm_called": parsed_mode is ResponseMode.AI and not direct,
                "index": {
                    "vectors": self._store.size,
                    "dimension": self._store.dimension,
                    "documents": len(self._store.unesco_ids()),
                },
            },
        }
        yield {
            "event": "sources",
            "data": {
                "sources": [item.to_dict() for item in sources],
                "retrieved": len(sources),
                "distinct_properties": len({s.unesco_id for s in sources if s.unesco_id}),
                "latency_ms": {"retrieval": retrieval_ms},
            },
        }

        if parsed_mode is ResponseMode.RETRIEVAL:
            yield {
                "event": "done",
                "data": {
                    "latency_ms": {"retrieval": retrieval_ms, "generation": 0, "total": retrieval_ms},
                    "llm_called": False,
                    "grounded": None,
                    "withheld": False,
                    "model": None,
                },
            }
            return

        if not direct:
            self._answerer.ensure_model()
        generation_started = time.perf_counter()
        parts: list[str] = []
        emit_deltas = not self._settings.grounding_strict

        stream = (direct,) if direct else self._answerer.compose_stream(
            text, results, language, parsed_detail.value
        )
        for delta in stream:
            parts.append(delta)
            if emit_deltas:
                yield {"event": "delta", "data": {"text": delta}}

        answer_text = "".join(parts).strip()
        generation_ms = int((time.perf_counter() - generation_started) * 1000)
        report = self._check_claim(key, intent, language, results, text, fact, answer_text)

        withheld = False
        if clarification:
            flag = "insufficient_context" if clarification == _MISSING_TERM else "ambiguous_site"
            report = replace(report, status="insufficient", flags=(flag,), is_grounded=False)
        if not emit_deltas and (report.is_grounded or clarification):
            yield {"event": "delta", "data": {"text": answer_text}}
        elif not emit_deltas:
            withheld = True
            report = replace(report, status="blocked", withheld=True)
            answer_text = blocked_reply(language, WITHHELD_ANSWER_TEXT)
            yield {"event": "delta", "data": {"text": answer_text}}

        yield {"event": "grounding", "data": report.to_dict()}
        yield {
            "event": "done",
            "data": {
                "latency_ms": {
                    "retrieval": retrieval_ms,
                    "generation": generation_ms,
                    "total": retrieval_ms + generation_ms,
                },
                "llm_called": not direct,
                "grounded": report.is_grounded,
                "withheld": withheld,
                "model": "catalogue" if fact else ("clarification" if clarification else self._settings.chat_model),
                "chars": len(answer_text),
            },
        }

    def answer(
        self,
        question: str,
        language: str = "en",
        top_k: int | None = None,
        detail: str = DetailLevel.SHORT.value,
    ) -> Answer:
        """Stage 1 compatible wrapper around the AI mode."""
        response = self.query(
            question,
            mode=ResponseMode.AI,
            language=language,
            detail=detail,
            top_k=top_k,
        )
        payload = response.answer
        if payload is None:  # pragma: no cover - AI mode always sets it
            raise InvalidQuestionError("AI mode returned no answer payload.")
        return Answer(
            answer=payload.text,
            citations=[
                Citation(
                    chunk_id=source.chunk_id,
                    unesco_id=source.unesco_id,
                    site_name=source.site_name,
                    score=source.score,
                )
                for source in response.sources
            ],
            language=language,
            model=payload.model,
            grounded=payload.grounded,
            latency_ms=int(response.meta.get("latency_ms", {}).get("total", 0)),
        )

    # -- validation -------------------------------------------------------
    def _validate_question(self, question: str) -> str:
        text = (question or "").strip()
        if not text:
            raise InvalidQuestionError("Question must be a non-empty string.")
        limit = self._settings.max_question_chars
        if len(text) > limit:
            raise QuestionTooLongError(
                f"Question is {len(text)} characters; the limit is {limit}. "
                "Shorten it or raise HTA_MAX_QUESTION_CHARS."
            )
        return text

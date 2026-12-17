"""Stage 5 verification: both response modes, grounding, negatives, regression.

Sections
--------
1  grounding  : deterministic unit checks of the validator (no network)
2  retrieval  : mode="retrieval" over the 10 golden queries, with a poisoned
                answerer to prove the LLM is never called
3  ai         : mode="ai" over the same 10 queries (needs qwen3:8b)
4  negative   : invalid mode, empty/long question, missing chat model, dead
                Ollama, irrelevant query, shared-engine equality, strict mode

The index is loaded once and reused by every section, which is also the
"one shared retrieval engine" requirement.

Usage
-----
    python backend/tools/verify_modes.py                 # everything
    python backend/tools/verify_modes.py --only retrieval,grounding,negative
    python backend/tools/verify_modes.py --only ai --limit 3
    python backend/tools/verify_modes.py --json

Exit codes: 0 all checks passed, 1 a check failed, 2 harness could not run.
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
import traceback
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Sequence

BACKEND_ROOT = Path(__file__).resolve().parents[1]
TOOLS_ROOT = Path(__file__).resolve().parent
for entry in (str(BACKEND_ROOT), str(TOOLS_ROOT)):
    if entry not in sys.path:
        sys.path.insert(0, entry)

from hta_core.config import Settings, load_settings  # noqa: E402
from hta_core.errors import (  # noqa: E402
    ChatModelUnavailable,
    HtaError,
    InvalidModeError,
    InvalidQuestionError,
    QuestionTooLongError,
    RagUnavailable,
)
from hta_core.rag.answerer import Answerer  # noqa: E402
from hta_core.rag.embedder import OllamaEmbedder  # noqa: E402
from hta_core.rag.grounding import WITHHELD_ANSWER_TEXT, validate_grounding  # noqa: E402
from hta_core.rag.index_store import IndexStore  # noqa: E402
from hta_core.rag.responses import QueryResponse  # noqa: E402
from hta_core.rag.retriever import Retriever  # noqa: E402
from hta_core.rag.service import RagService  # noqa: E402
from hta_core.rag.types import RetrievedChunk  # noqa: E402
from verify_rag import GOLDEN_CASES  # noqa: E402  (single source of fixtures)

SECTIONS = ("grounding", "retrieval", "ai", "negative")


# --------------------------------------------------------------------------
# result collection
# --------------------------------------------------------------------------
@dataclass(slots=True)
class Check:
    section: str
    name: str
    passed: bool
    detail: str = ""


class Runner:
    def __init__(self) -> None:
        self.checks: list[Check] = []
        self.rows: list[dict[str, Any]] = []

    def record(self, section: str, name: str, fn: Callable[[], str]) -> bool:
        try:
            detail = fn()
            check = Check(section, name, True, detail)
        except AssertionError as exc:
            check = Check(section, name, False, f"ASSERT: {exc}")
        except Exception as exc:  # noqa: BLE001 - surfaced in the report
            check = Check(section, name, False, f"{type(exc).__name__}: {exc}")
        self.checks.append(check)
        # Printed immediately and flushed: a 10-answer AI run takes tens of
        # minutes, so progress must be visible rather than buffered to the end.
        mark = "PASS" if check.passed else "FAIL"
        print(f"  {mark}  [{section}] {name:<52} {check.detail}", flush=True)
        return check.passed

    def expect_raises(self, section: str, name: str, exc_type: type, fn: Callable[[], Any]) -> bool:
        try:
            fn()
        except exc_type as exc:
            check = Check(section, name, True, f"raised {type(exc).__name__}")
        except Exception as exc:  # noqa: BLE001
            check = Check(section, name, False, f"wrong error: {type(exc).__name__}: {exc}")
        else:
            check = Check(section, name, False, "no error raised")
        self.checks.append(check)
        mark = "PASS" if check.passed else "FAIL"
        print(f"  {mark}  [{section}] {name:<52} {check.detail}", flush=True)
        return check.passed

    def summary(self, section: str) -> tuple[int, int]:
        rows = [c for c in self.checks if c.section == section]
        return sum(1 for c in rows if c.passed), len(rows)


# --------------------------------------------------------------------------
# fixtures and fakes
# --------------------------------------------------------------------------
SAMPLE_CHUNKS = [
    RetrievedChunk(
        chunk_id="250_chunk_0001",
        text=(
            "Heritage Site: Great Living Chola Temples. The site includes three great "
            "11th- and 12th-century temples: the Brihadisvara Temple at Thanjavur, the "
            "Brihadisvara Temple at Gangaikondacholisvaram and the Airavatesvara Temple "
            "at Darasuram. The temple of Gangaikondacholisvaram, built by Rajendra I, "
            "was completed in 1035."
        ),
        score=0.91,
        metadata={
            "name_en": "Great Living Chola Temples",
            "parent_source_record_id": "250",
            "country_or_state_as_listed": "India",
            "category": "Cultural",
        },
    )
]


class PoisonAnswerer:
    """Raises if anything tries to generate. Proves retrieval mode is LLM-free."""

    called = 0

    def compose(self, *args: Any, **kwargs: Any) -> Any:
        PoisonAnswerer.called += 1
        raise AssertionError("LLM was invoked but must not be in retrieval mode")

    def ensure_model(self) -> None:
        PoisonAnswerer.called += 1
        raise AssertionError("ensure_model called in retrieval mode")

    def probe_model(self) -> dict[str, Any]:
        return {"available": False, "model": "poisoned", "installed": []}

    @property
    def model(self) -> str:
        return "poisoned"


class FixedAnswerer:
    """Returns a predetermined answer text; used to test strict withholding."""

    def __init__(self, text: str) -> None:
        self._text = text

    def compose_stream(self, *args: Any):
        yield self._text

    def compose(self, question: str, results: Sequence[RetrievedChunk], language: str, detail: str) -> Any:
        from hta_core.rag.types import Answer

        return Answer(answer=self._text, citations=[], language=language, model="fake", grounded=False)

    def ensure_model(self) -> None:
        return None

    def probe_model(self) -> dict[str, Any]:
        return {"available": True, "model": "fake", "installed": ["fake"]}

    @property
    def model(self) -> str:
        return "fake"


class FixedEmbedder:
    """Deterministic 1024-d vector, so a service can run without Ollama."""

    def __init__(self, dimension: int = 1024) -> None:
        self._dim = dimension

    def embed_query(self, text: str) -> Any:
        import numpy as np

        vector = np.ones((1, self._dim), dtype=np.float32)
        return np.ascontiguousarray(vector / np.linalg.norm(vector))

    def check(self) -> dict[str, Any]:
        return {"reachable": True, "host": "fake", "models": []}


def clone_service(base: RagService, settings: Settings, *, answerer: Any = None) -> RagService:
    """New service reusing the already-loaded store (no second index load)."""
    store = base.store
    embedder = OllamaEmbedder(settings)
    answerer_impl = answerer if answerer is not None else Answerer(settings)
    return RagService(
        settings,
        store,
        embedder,
        Retriever(store, embedder, settings.default_top_k),
        answerer_impl,
    )


# --------------------------------------------------------------------------
# 1. grounding unit checks (no network)
# --------------------------------------------------------------------------
def run_grounding(runner: Runner) -> None:
    def verbatim() -> str:
        report = validate_grounding(
            "The Brihadisvara Temple at Thanjavur is one of the three temples; the "
            "temple at Gangaikondacholisvaram was completed in 1035 [Source 1].",
            SAMPLE_CHUNKS,
            "Which temples are in the Chola group?",
        )
        assert report.is_grounded, f"expected grounded, flags={report.flags}"
        assert report.unsupported_numbers == (), report.unsupported_numbers
        return f"grounded, coverage={report.coverage:.2f}, entities={report.entity_support:.2f}"

    def fabricated_year() -> str:
        report = validate_grounding(
            "The Brihadisvara Temple at Thanjavur was completed in 1699 [Source 1].",
            SAMPLE_CHUNKS,
            "When was the temple completed?",
        )
        assert not report.is_grounded, "fabricated year must not be grounded"
        assert "1699" in report.unsupported_numbers, report.unsupported_numbers
        assert "unsupported_numeric" in report.flags, report.flags
        return f"flags={list(report.flags)} numbers={list(report.unsupported_numbers)}"

    def missing_citation() -> str:
        report = validate_grounding(
            "The Brihadisvara Temple at Thanjavur was completed in 1035.",
            SAMPLE_CHUNKS,
            "When was the temple completed?",
        )
        assert "no_citation" in report.flags, report.flags
        assert not report.is_grounded
        return f"flags={list(report.flags)}"

    def invalid_citation() -> str:
        report = validate_grounding(
            "The Brihadisvara Temple was completed in 1035 [Source 9].",
            SAMPLE_CHUNKS,
            "When was the temple completed?",
        )
        assert report.invalid_citations == (9,), report.invalid_citations
        assert "invalid_citation" in report.flags, report.flags
        return f"invalid={report.invalid_citations}"

    def insufficient() -> str:
        report = validate_grounding(
            "I could not find relevant information in the heritage dataset.",
            SAMPLE_CHUNKS,
            "What is the capital of France?",
        )
        assert report.status == "insufficient", report.status
        assert not report.is_grounded
        return f"status={report.status}"

    def empty_answer() -> str:
        report = validate_grounding("", SAMPLE_CHUNKS, "anything")
        assert report.status == "empty", report.status
        return f"status={report.status}"

    def no_context() -> str:
        report = validate_grounding("Some answer [Source 1].", [], "anything")
        assert report.status == "no_context", report.status
        return f"status={report.status}"

    def cited_date() -> str:
        report = validate_grounding(
            "The temple was completed in 1035, as asked about 1035 [Source 1].",
            SAMPLE_CHUNKS,
            "Was the temple completed in 1035?",
        )
        assert "unsupported_numeric" not in report.flags, report.flags
        return "date supported by the cited passage"

    def unsupported_dates() -> str:
        other = RetrievedChunk("extra", "The temple was completed in 1999.", 0.3, {})
        for year in ("1999", "103", "1997"):
            report = validate_grounding(
                f"The temple was completed in {year} [Source 1].",
                [*SAMPLE_CHUNKS, other], "Was it completed in 1997?",
            )
            assert year in report.unsupported_numbers, report
        return "uncited evidence, partial year and false premise rejected"

    def metadata_only() -> str:
        report = validate_grounding("India [Source 1]", SAMPLE_CHUNKS, "Which country?")
        assert report.is_grounded, report
        assert not validate_grounding("[Source 1].", SAMPLE_CHUNKS, "").is_grounded
        named = RetrievedChunk("extra", "Rock carvings", 0.8, {
            "name_en": "Rock Carvings in Tanum", "country_or_state_as_listed": "Sweden",
        })
        answer = "The Rock Carvings in Tanum World Heritage property is in Sweden [Source 1]."
        assert validate_grounding(answer, [named], "").is_grounded
        assert not validate_grounding(answer.replace("Sweden", "Norway"), [named], "").is_grounded
        return "catalogue field accepted, empty citation rejected"

    runner.record("grounding", "verbatim answer is grounded", verbatim)
    runner.record("grounding", "fabricated year is flagged", fabricated_year)
    runner.record("grounding", "missing citation is flagged", missing_citation)
    runner.record("grounding", "out-of-range citation is flagged", invalid_citation)
    runner.record("grounding", "insufficient-context answer", insufficient)
    runner.record("grounding", "empty answer", empty_answer)
    runner.record("grounding", "no retrieved context", no_context)
    runner.record("grounding", "date supported by source", cited_date)
    runner.record("grounding", "unsupported dates", unsupported_dates)
    runner.record("grounding", "catalogue metadata", metadata_only)


# --------------------------------------------------------------------------
# 2. retrieval mode
# --------------------------------------------------------------------------
def run_retrieval(
    runner: Runner, service: RagService, top_k: int, limit: int | None, offset: int = 0
) -> None:
    cases = GOLDEN_CASES[offset : offset + limit if limit else None]
    ls = Statistics()

    for case in cases:
        def one(case_id: int = case.case_id) -> str:
            golden = next(c for c in GOLDEN_CASES if c.case_id == case_id)
            started = time.perf_counter()
            response = service.query(golden.question, mode="retrieval", top_k=top_k)
            elapsed = int((time.perf_counter() - started) * 1000)
            ls.add(elapsed)

            assert response.answer is None, "retrieval mode returned an answer"
            assert response.mode == "retrieval", response.mode
            assert response.sources, "no sources returned"
            assert response.meta["llm_called"] is False, "meta says LLM was called"
            assert response.sources[0].score_label.startswith("technical relevance"), "score label"

            rank = next(
                (s.rank for s in response.sources if s.unesco_id == golden.expected_unesco_id),
                None,
            )
            assert rank is not None, (
                f"expected {golden.expected_unesco_id} not in top-{top_k}; "
                f"got {[s.unesco_id for s in response.sources]}"
            )

            runner.rows.append(
                {
                    "section": "retrieval",
                    "case": golden.case_id,
                    "expected": golden.expected_unesco_id,
                    "rank": rank,
                    "score": round(response.sources[0].score, 4),
                    "sources": len(response.sources),
                    "ms": elapsed,
                }
            )
            return (
                f"rank #{rank}, top={response.sources[0].score:.3f}, "
                f"{len(response.sources)} sources, {elapsed} ms"
            )

        runner.record("retrieval", f"case {case.case_id} ({case.expected_unesco_id})", one)

    # LLM must not be reachable from this path at all
    def poisoned() -> str:
        PoisonAnswerer.called = 0
        poisoned_service = clone_service(service, service.settings, answerer=PoisonAnswerer())
        response = poisoned_service.query(GOLDEN_CASES[0].question, mode="retrieval", top_k=top_k)
        assert response.sources, "no sources"
        assert PoisonAnswerer.called == 0, "answerer was touched in retrieval mode"
        return f"{len(response.sources)} sources, answerer calls = 0"

    runner.record("retrieval", "LLM never invoked (poisoned answerer)", poisoned)

    def original_text() -> str:
        response = service.query(GOLDEN_CASES[0].question, mode="retrieval", top_k=top_k)
        chunks = service.retrieve(GOLDEN_CASES[0].question, top_k=top_k)
        assert len(response.sources) == len(chunks), "source count differs from retriever"
        for source, chunk in zip(response.sources, chunks):
            assert source.text == chunk.text, f"text altered for {source.chunk_id}"
            assert source.chunk_id == chunk.chunk_id, "chunk order changed"
        return f"{len(chunks)} chunks byte-identical"

    runner.record("retrieval", "original chunk text preserved", original_text)


# --------------------------------------------------------------------------
# 3. AI mode
# --------------------------------------------------------------------------
def run_ai(
    runner: Runner, service: RagService, top_k: int, limit: int | None, offset: int = 0
) -> None:
    cases = GOLDEN_CASES[offset : offset + limit if limit else None]
    ls = Statistics()

    def warmup() -> str:
        started = time.perf_counter()
        service.query(cases[0].question, mode="ai", top_k=top_k)
        return f"model warm-up {int((time.perf_counter() - started) * 1000)} ms"

    if not runner.record("ai", "model warm-up", warmup):
        return

    for case in cases:
        def one(case_id: int = case.case_id) -> str:
            golden = next(c for c in GOLDEN_CASES if c.case_id == case_id)
            started = time.perf_counter()
            response = service.query(golden.question, mode="ai", top_k=top_k)
            elapsed = int((time.perf_counter() - started) * 1000)
            ls.add(elapsed)

            assert response.answer is not None, "AI mode returned no answer"
            payload = response.answer
            assert payload.text.strip(), "empty answer text"
            assert payload.grounding["status"] in {
                "grounded",
                "warning",
                "insufficient",
                "no_context",
            }, payload.grounding["status"]
            assert payload.model, "model name missing"
            assert response.meta["llm_called"] is True, "meta says LLM was not called"

            rank = next(
                (s.rank for s in response.sources if s.unesco_id == golden.expected_unesco_id),
                None,
            )
            assert rank is not None, f"expected {golden.expected_unesco_id} not retrieved"

            grounded = payload.grounded
            flags = payload.grounding["flags"]
            assert (not grounded) or (
                "no_citation" not in flags and "invalid_citation" not in flags
            ), f"grounded=True with citation flags {flags}"

            runner.rows.append(
                {
                    "section": "ai",
                    "case": golden.case_id,
                    "expected": golden.expected_unesco_id,
                    "rank": rank,
                    "grounded": grounded,
                    "flags": flags,
                    "chars": len(payload.text),
                    "ms": elapsed,
                    "answer": payload.text[:220],
                }
            )
            return (
                f"rank #{rank}, grounded={grounded}, flags={flags}, "
                f"{len(payload.text)} chars, {elapsed} ms"
            )

        runner.record("ai", f"case {case.case_id} ({case.expected_unesco_id})", one)


# --------------------------------------------------------------------------
# 4. negative and cross-cutting checks
# --------------------------------------------------------------------------
def run_negative(runner: Runner, service: RagService, top_k: int) -> None:
    base = service.settings

    runner.expect_raises(
        "negative",
        "invalid mode is rejected",
        InvalidModeError,
        lambda: service.query("anything", mode="summary"),
    )
    runner.expect_raises(
        "negative",
        "empty question is rejected",
        InvalidQuestionError,
        lambda: service.query("   ", mode="retrieval"),
    )
    long_question = "Chola temple " * 300  # ~3,600 chars > 2,000 default
    runner.expect_raises(
        "negative",
        "over-long question is rejected",
        QuestionTooLongError,
        lambda: service.query(long_question, mode="retrieval"),
    )
    runner.expect_raises(
        "negative",
        "empty question (AI mode) is rejected",
        InvalidQuestionError,
        lambda: service.query("", mode="ai"),
    )

    # --- chat model missing: AI fails, retrieval still works ---------------
    def missing_chat_model() -> str:
        bogus = base.with_overrides(chat_model="definitely-not-installed:1b")
        cloned = clone_service(service, bogus)
        try:
            cloned.query(GOLDEN_CASES[0].question, mode="ai", top_k=top_k)
        except ChatModelUnavailable as exc:
            pass
        else:
            raise AssertionError("AI mode did not reject a missing chat model")
        fallback = cloned.query(GOLDEN_CASES[0].question, mode="retrieval", top_k=top_k)
        assert fallback.sources, "retrieval mode failed when chat model missing"
        return f"AI raised ChatModelUnavailable; retrieval returned {len(fallback.sources)} sources"

    runner.record("negative", "missing chat model: AI fails, retrieval works", missing_chat_model)

    # --- Ollama unreachable: both modes fail with RagUnavailable -----------
    def dead_ollama() -> str:
        dead = base.with_overrides(ollama_host="http://127.0.0.1:9")
        cloned = clone_service(service, dead)
        outcomes = []
        for mode in ("retrieval", "ai"):
            try:
                cloned.query(GOLDEN_CASES[0].question, mode=mode, top_k=top_k)
            except RagUnavailable:
                outcomes.append(mode)
            else:
                raise AssertionError(f"{mode} did not raise RagUnavailable with dead Ollama")
        return f"RagUnavailable raised for {outcomes}"

    runner.record("negative", "Ollama unreachable: both modes fail cleanly", dead_ollama)

    # --- irrelevant question: no crash, low relevance ----------------------
    def irrelevant() -> str:
        question = "quantum chromodynamics and neutrino oscillation in stellar cores"
        response = service.query(question, mode="retrieval", top_k=top_k)
        assert response.sources, "retrieval returned nothing"
        top = response.sources[0].score
        assert -1.0 <= top <= 1.0, f"score out of range: {top}"
        return f"top relevance {top:.3f} (low is expected), {len(response.sources)} sources"

    runner.record("negative", "irrelevant question degrades gracefully", irrelevant)

    # --- shared engine: both modes see identical chunks --------------------
    def shared_engine() -> str:
        question = GOLDEN_CASES[0].question
        only = service.query(question, mode="retrieval", top_k=top_k)
        # FixedAnswerer keeps this check LLM-free while still exercising the
        # AI code path, so the comparison is about retrieval, not generation.
        ai_service = clone_service(service, service.settings, answerer=FixedAnswerer("stub"))
        ai = ai_service.query(question, mode="ai", top_k=top_k)
        assert [s.chunk_id for s in only.sources] == [s.chunk_id for s in ai.sources], (
            "the two modes used different retrieval results"
        )
        return f"{len(only.sources)} identical chunk_ids across modes"

    runner.record("negative", "both modes share one retrieval result", shared_engine)

    # --- strict grounding withholding -------------------------------------
    def strict_withholds() -> str:
        strict = base.with_overrides(grounding_strict=True)
        fake_answer = "The Brihadisvara Temple was completed in 1699 by an unknown king."
        store = service.store
        embedder = FixedEmbedder()
        strict_service = RagService(
            strict,
            store,
            embedder,
            Retriever(store, embedder, strict.default_top_k),
            FixedAnswerer(fake_answer),
        )
        response = strict_service.query("When was the Brihadisvara Temple completed?", mode="ai", top_k=top_k)
        payload = response.answer
        assert payload is not None, "no payload"
        assert payload.withheld is True, "strict mode did not withhold"
        assert payload.text == WITHHELD_ANSWER_TEXT, "withheld text not used"
        assert payload.grounding["status"] == "blocked", payload.grounding["status"]
        return "ungrounded answer withheld, status=blocked"

    runner.record("negative", "grounding_strict=true withholds ungrounded answer", strict_withholds)

    def stream_checks() -> str:
        from unittest.mock import patch
        for strict in (True, False):
            cfg = base.with_overrides(grounding_strict=strict)
            embedder = FixedEmbedder()
            retriever = Retriever(service.store, embedder, cfg.default_top_k)
            answer = "India [Source 1]."
            svc = RagService(cfg, service.store, embedder, retriever, FixedAnswerer(answer))
            with patch.object(Retriever, "retrieve", return_value=SAMPLE_CHUNKS):
                question = "When was the temple built?"
                response = svc.query(question)
                assert response.answer and response.answer.text.startswith("Which temple")
                assert not response.meta["llm_called"]
                for q, expected in [(question, response.answer.text), ("Which country is Thanjavur in?", answer)]:
                    events = list(svc.stream_answer(q))
                    assert [e["data"]["text"] for e in events if e["event"] == "delta"] == [expected]
                    assert events[-1]["data"]["llm_called"] == (q != question)
        return "clarification and supported answer each emitted exactly once"

    runner.record("negative", "clarification and strict streaming", stream_checks)

    # --- strict=false is advisory: text preserved, never blocked ----------
    def advisory_mode() -> str:
        advisory = base.with_overrides(grounding_strict=False)
        fake_answer = "The Brihadisvara Temple was completed in 1699 by an unknown king."
        store = service.store
        embedder = FixedEmbedder()
        svc = RagService(
            advisory,
            store,
            embedder,
            Retriever(store, embedder, advisory.default_top_k),
            FixedAnswerer(fake_answer),
        )
        response = svc.query("When was the Brihadisvara Temple completed?", mode="ai", top_k=top_k)
        payload = response.answer
        assert payload is not None
        assert payload.withheld is False, "advisory mode must not withhold"
        assert payload.text == fake_answer, "advisory mode must not rewrite the answer"
        assert payload.grounded is False, "ungrounded answer reported as grounded"
        assert "unsupported_numeric" in payload.grounding["flags"], payload.grounding["flags"]
        return "text preserved, grounded=false, flags reported, nothing blocked"

    runner.record("negative", "grounding_strict=false is advisory only", advisory_mode)


# --------------------------------------------------------------------------
# statistics helper
# --------------------------------------------------------------------------
class Statistics:
    def __init__(self) -> None:
        self.values: list[int] = []

    def add(self, value: int) -> None:
        self.values.append(value)

    def summary(self) -> str:
        if not self.values:
            return "n/a"
        return (
            f"median {int(statistics.median(self.values))} ms, "
            f"min {min(self.values)} ms, max {max(self.values)} ms"
        )


# --------------------------------------------------------------------------
# reporting
# --------------------------------------------------------------------------
def print_checks(runner: Runner, section: str) -> tuple[int, int]:
    rows = [c for c in runner.checks if c.section == section]
    passed, total = sum(1 for c in rows if c.passed), len(rows)
    print(f"\n--- {section}: {passed}/{total} passed ---", flush=True)
    for check in rows:
        if not check.passed:
            print(f"  FAILED: {check.name} -> {check.detail}", flush=True)
    return passed, total


def print_rows(runner: Runner, section: str) -> None:
    rows = [r for r in runner.rows if r["section"] == section]
    if not rows:
        return
    if section == "retrieval":
        print(f"\n{'#':>2}  {'EXPECT':>6} {'RANK':>5} {'SCORE':>6} {'SRC':>4} {'MS':>6}")
        for row in rows:
            print(
                f"{row['case']:>2}  {row['expected']:>6} {row['rank']:>5} "
                f"{row['score']:>6.3f} {row['sources']:>4} {row['ms']:>6}"
            )
    elif section == "ai":
        print(f"\n{'#':>2}  {'EXPECT':>6} {'RANK':>5} {'GROUND':>6} {'CHARS':>6} {'MS':>6}  FLAGS")
        for row in rows:
            print(
                f"{row['case']:>2}  {row['expected']:>6} {row['rank']:>5} "
                f"{str(row['grounded']):>6} {row['chars']:>6} {row['ms']:>6}  "
                f"{','.join(row['flags']) or '-'}"
            )


def as_json(runner: Runner, meta: dict[str, Any], exit_code: int) -> str:
    return json.dumps(
        {
            "exit_code": exit_code,
            "meta": meta,
            "checks": [
                {"section": c.section, "name": c.name, "passed": c.passed, "detail": c.detail}
                for c in runner.checks
            ],
            "rows": runner.rows,
        },
        indent=2,
        ensure_ascii=False,
    )


# --------------------------------------------------------------------------
# main
# --------------------------------------------------------------------------
def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify both HTA response modes.")
    parser.add_argument("--only", default="all", help="comma list: grounding,retrieval,ai,negative")
    parser.add_argument("--top-k", type=int, default=5)
    parser.add_argument("--limit", type=int, default=0, help="limit golden cases (0 = all)")
    parser.add_argument("--offset", type=int, default=0, help="skip N golden cases first")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)

    selected = (
        set(SECTIONS) if args.only.strip().lower() == "all"
        else {s.strip().lower() for s in args.only.split(",") if s.strip()}
    )
    unknown = selected - set(SECTIONS)
    if unknown:
        print(f"error: unknown section(s): {sorted(unknown)}", file=sys.stderr)
        return 2

    runner = Runner()
    limit = args.limit or None
    started = time.perf_counter()

    try:
        if "grounding" in selected:
            run_grounding(runner)

        service: RagService | None = None
        if selected & {"retrieval", "ai", "negative"}:
            service = RagService.from_settings(load_settings())
            if "retrieval" in selected:
                run_retrieval(runner, service, args.top_k, limit, args.offset)
            if "negative" in selected:
                run_negative(runner, service, args.top_k)
            if "ai" in selected:
                run_ai(runner, service, args.top_k, limit, args.offset)
    except HtaError as exc:
        print(f"error: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2
    except Exception:  # pragma: no cover
        print("error: unexpected failure in the harness", file=sys.stderr)
        traceback.print_exc()
        return 2

    meta = {
        "elapsed_ms": int((time.perf_counter() - started) * 1000),
        "sections": sorted(selected),
        "top_k": args.top_k,
        "index": service.describe() if service else None,
    }

    total_pass = 0
    total = 0
    for section in SECTIONS:
        if section in selected:
            p, t = print_checks(runner, section)
            total_pass += p
            total += t
            print_rows(runner, section)

    print(f"\n=== TOTAL {total_pass}/{total} checks passed in {meta['elapsed_ms']} ms ===")
    exit_code = 0 if total_pass == total else 1
    if args.json:
        print(as_json(runner, meta, exit_code))
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())

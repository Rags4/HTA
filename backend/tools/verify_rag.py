"""Golden-query verification for the HTA RAG index.

Runs ten fixed questions against the existing FAISS index and reports, for each
one, whether the expected UNESCO property appears in the top-k retrieved chunks.

This is a *read-only* harness. It loads the index and mapping, embeds ten
questions through Ollama, prints a table and exits. It never writes to the RAG
directory and never rebuilds anything.

Usage
-----
    python backend/tools/verify_rag.py
    python backend/tools/verify_rag.py --top-k 5
    python backend/tools/verify_rag.py --json

Exit codes
----------
    0  every valid case passed (expected UNESCO ID found in the top-k)
    1  at least one case missed
    2  the harness could not run (config, missing dependency, Ollama down,
       or a fixture whose expected ID is not present in the corpus)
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
from typing import Sequence

# Allow `python backend/tools/verify_rag.py` from any working directory.
BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from hta_core.config import load_settings  # noqa: E402
from hta_core.errors import HtaError  # noqa: E402
from hta_core.rag import RagService  # noqa: E402
from hta_core.rag.index_store import IndexStore  # noqa: E402
from hta_core.rag.types import RetrievedChunk  # noqa: E402


@dataclass(frozen=True, slots=True)
class GoldenCase:
    """One fixed question with the UNESCO property it must retrieve."""

    case_id: int
    question: str
    expected_unesco_id: str
    expected_site: str
    reason: str = ""


GOLDEN_CASES: tuple[GoldenCase, ...] = (
    GoldenCase(
        1,
        "Which temples make up the Great Living Chola Temples World Heritage property?",
        "250",
        "Great Living Chola Temples",
        "Tamil Nadu; multi-component property",
    ),
    GoldenCase(
        2,
        "When was the Taj Mahal built and who commissioned it?",
        "252",
        "Taj Mahal",
        "global icon; checks factual grounding",
    ),
    GoldenCase(
        3,
        "What monuments are protected at Mahabalipuram?",
        "249",
        "Group of Monuments at Mahabalipuram",
        "Tamil Nadu; Pallava rock-cut",
    ),
    GoldenCase(
        4,
        "Why are the Western Ghats listed as natural heritage?",
        "1342",
        "Western Ghats",
        "natural heritage; biodiversity criteria",
    ),
    GoldenCase(
        5,
        "Which mountain railway in Tamil Nadu is part of the Mountain Railways of India?",
        "944",
        "Mountain Railways of India",
        "Tamil Nadu; serial property",
    ),
    GoldenCase(
        6,
        "Describe the Ellora Caves and their rock-cut architecture.",
        "243",
        "Ellora Caves",
        "architecture intent",
    ),
    GoldenCase(
        7,
        "What is Angkor in Cambodia known for?",
        "668",
        "Angkor",
        "non-India coverage",
    ),
    GoldenCase(
        8,
        "Tell me about the Inca city of Machu Picchu.",
        "274",
        "Machu Picchu",
        "non-India coverage",
    ),
    GoldenCase(
        9,
        "What does the Auschwitz Birkenau site commemorate?",
        "31",
        "Auschwitz Birkenau",
        "sensitive site; memory heritage",
    ),
    GoldenCase(
        10,
        "Why is the Great Barrier Reef a World Heritage site?",
        "154",
        "Great Barrier Reef",
        "natural heritage; marine",
    ),
)


@dataclass(slots=True)
class CaseResult:
    case: GoldenCase
    status: str  # PASS | MISS | INVALID
    rank: int | None
    top_score: float | None
    distinct_documents: int
    retrieved_ids: list[str]
    retrieved_names: list[str]
    latency_ms: int
    message: str = ""


def _rank_of(results: Sequence[RetrievedChunk], expected_id: str) -> int | None:
    for position, item in enumerate(results, start=1):
        if item.unesco_id == expected_id:
            return position
    return None


def _distinct_documents(results: Sequence[RetrievedChunk]) -> int:
    return len({item.unesco_id for item in results if item.unesco_id})


def run(cases: Sequence[GoldenCase], top_k: int) -> tuple[list[CaseResult], dict]:
    """Execute every case and return (results, metadata)."""
    settings = load_settings()
    started = time.perf_counter()
    service = RagService.from_settings(settings)
    load_ms = int((time.perf_counter() - started) * 1000)

    corpus_ids = service.store.unesco_ids()
    metadata = {
        "index": service.describe(),
        "index_load_ms": load_ms,
        "corpus_documents": len(corpus_ids),
        "top_k": top_k,
    }

    results: list[CaseResult] = []
    for case in cases:
        if case.expected_unesco_id not in corpus_ids:
            results.append(
                CaseResult(
                    case=case,
                    status="INVALID",
                    rank=None,
                    top_score=None,
                    distinct_documents=0,
                    retrieved_ids=[],
                    retrieved_names=[],
                    latency_ms=0,
                    message=(
                        f"expected UNESCO ID {case.expected_unesco_id} is not present "
                        f"in the index corpus — fix the fixture, not the retriever"
                    ),
                )
            )
            continue

        begin = time.perf_counter()
        try:
            chunks = service.retrieve(case.question, top_k=top_k)
        except HtaError as exc:
            results.append(
                CaseResult(
                    case=case,
                    status="MISS",
                    rank=None,
                    top_score=None,
                    distinct_documents=0,
                    retrieved_ids=[],
                    retrieved_names=[],
                    latency_ms=int((time.perf_counter() - begin) * 1000),
                    message=f"{type(exc).__name__}: {exc}",
                )
            )
            continue
        elapsed = int((time.perf_counter() - begin) * 1000)

        rank = _rank_of(chunks, case.expected_unesco_id)
        results.append(
            CaseResult(
                case=case,
                status="PASS" if rank is not None else "MISS",
                rank=rank,
                top_score=chunks[0].score if chunks else None,
                distinct_documents=_distinct_documents(chunks),
                retrieved_ids=[item.unesco_id or "?" for item in chunks],
                retrieved_names=[item.site_name or "?" for item in chunks],
                latency_ms=elapsed,
            )
        )

    return results, metadata


def _print_table(results: Sequence[CaseResult], top_k: int) -> None:
    header = f"{'#':>2}  {'STATUS':<7} {'EXPECT':>6} {'RANK':>5} {'SCORE':>6} {'DOCS':>4} {'MS':>5}  QUESTION"
    print(header)
    print("-" * len(header))
    for result in results:
        rank = f"#{result.rank}" if result.rank else "—"
        score = f"{result.top_score:.3f}" if result.top_score is not None else "—"
        print(
            f"{result.case.case_id:>2}  {result.status:<7} {result.case.expected_unesco_id:>6} "
            f"{rank:>5} {score:>6} {result.distinct_documents:>4} {result.latency_ms:>5}  "
            f"{result.case.question[:64]}"
        )
        if result.status != "PASS":
            if result.retrieved_names:
                print(f"    returned: {', '.join(result.retrieved_names[:top_k])}")
            if result.message:
                print(f"    {result.message}")


def _summarise(results: Sequence[CaseResult], metadata: dict, top_k: int, *, verbose: bool) -> int:
    """Print the summary and return the process exit code."""
    valid = [r for r in results if r.status != "INVALID"]
    passed = [r for r in valid if r.status == "PASS"]
    invalid = [r for r in results if r.status == "INVALID"]
    latencies = [r.latency_ms for r in valid if r.latency_ms]

    if verbose:
        index = metadata["index"]
        print()
        print(
            f"index: {index['vectors']} vectors, dim {index['dimension']}, "
            f"{index['documents']} UNESCO properties, loaded in {metadata['index_load_ms']} ms"
        )
        print(f"top_k: {top_k}")
        if latencies:
            print(
                f"retrieval latency: median {int(statistics.median(latencies))} ms, "
                f"max {max(latencies)} ms (includes the Ollama embedding call)"
            )
        print(
            f"pass: {len(passed)}/{len(valid)}"
            + (f"  (invalid fixtures: {len(invalid)})" if invalid else "")
        )

    if invalid:
        for result in invalid:
            print(f"  INVALID case {result.case.case_id}: {result.message}", file=sys.stderr)
        return 2
    if len(passed) != len(valid):
        misses = [r.case.case_id for r in valid if r.status != "PASS"]
        print(f"  missed cases: {misses}", file=sys.stderr)
        return 1
    return 0


def _as_json(results: Sequence[CaseResult], metadata: dict, exit_code: int) -> str:
    return json.dumps(
        {
            "exit_code": exit_code,
            "metadata": metadata,
            "cases": [
                {
                    "case_id": r.case.case_id,
                    "question": r.case.question,
                    "expected_unesco_id": r.case.expected_unesco_id,
                    "expected_site": r.case.expected_site,
                    "status": r.status,
                    "rank": r.rank,
                    "top_score": r.top_score,
                    "distinct_documents": r.distinct_documents,
                    "retrieved_ids": r.retrieved_ids,
                    "retrieved_names": r.retrieved_names,
                    "latency_ms": r.latency_ms,
                    "message": r.message,
                }
                for r in results
            ],
        },
        indent=2,
        ensure_ascii=False,
    )


def check_index() -> int:
    """Load and validate the index + mapping only. No Ollama, no network.

    Useful as a post-install smoke test: proves faiss can read the existing
    file and that the mapping still lines up, before any model is involved.
    """
    settings = load_settings()
    started = time.perf_counter()
    store = IndexStore.load(settings)
    elapsed_ms = int((time.perf_counter() - started) * 1000)

    description = store.describe()
    description["load_ms"] = elapsed_ms
    description["unique_chunk_ids"] = len(set(store.chunk_ids))
    print(json.dumps(description, indent=2))

    problems = 0
    if description["vectors"] != description["unique_chunk_ids"]:
        print("error: duplicate chunk ids in the mapping", file=sys.stderr)
        problems += 1
    if description["dimension"] != settings.embedding_dim:
        print("error: dimension mismatch", file=sys.stderr)
        problems += 1
    if problems == 0:
        print("index OK: read-only load succeeded, no rebuild performed")
    return 0 if problems == 0 else 2


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify the HTA RAG index with golden queries.")
    parser.add_argument("--top-k", type=int, default=5, help="passages to retrieve per question")
    parser.add_argument("--json", action="store_true", help="emit a JSON report on stdout")
    parser.add_argument(
        "--check-index",
        action="store_true",
        help="only load and validate the index + mapping, then exit (no Ollama needed)",
    )
    args = parser.parse_args(argv)

    if args.check_index:
        try:
            return check_index()
        except HtaError as exc:
            print(f"error: {type(exc).__name__}: {exc}", file=sys.stderr)
            return 2
        except Exception:  # pragma: no cover - unexpected failure
            print("error: unexpected failure while loading the index", file=sys.stderr)
            traceback.print_exc()
            return 2

    if args.top_k < 1:
        print("error: --top-k must be at least 1", file=sys.stderr)
        return 2

    try:
        results, metadata = run(GOLDEN_CASES, args.top_k)
    except HtaError as exc:
        print(f"error: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2
    except Exception:  # pragma: no cover - unexpected failure, keep it readable
        print("error: unexpected failure while verifying the RAG index", file=sys.stderr)
        traceback.print_exc()
        return 2

    if not args.json:
        _print_table(results, args.top_k)
    exit_code = _summarise(results, metadata, args.top_k, verbose=not args.json)
    if args.json:
        print(_as_json(results, metadata, exit_code))
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())

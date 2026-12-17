"""Factual-accuracy evaluation for the HTA assistant.

Scores a golden Q/A set along four independent axes, because "grounded" alone
is not accuracy:

    hit@1 / hit@k   the expected UNESCO property is in the retrieved sources
    grounding       the answer passed the deterministic grounding check
    citation        every [Source N] maps to a real source, and at least one
                    cited source belongs to the expected property
    facts           the answer contains the expected country/category string

The 40-question set (`backend/evaluation/golden_qa.jsonl`) is derived strictly
from corpus metadata — country and category come from the frozen mapping, not
from an author's memory — plus the 10 topical queries from `verify_rag.py`.

Generation is 40 s–5 min per answer on this CPU, so AI mode is opt-in and
limited. Retrieval mode is fast and covers the whole set.

Usage
-----
    python backend/tools/evaluate_accuracy.py                 # retrieval, all 40
    python backend/tools/evaluate_accuracy.py --ai --limit 3  # sample AI answers
    python backend/tools/evaluate_accuracy.py --json

Exit codes: 0 thresholds met, 1 below threshold, 2 harness could not run.
"""

from __future__ import annotations

import argparse
import json
import re
import statistics
import sys
import time
import traceback
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Sequence

BACKEND_ROOT = Path(__file__).resolve().parents[1]
TOOLS_ROOT = Path(__file__).resolve().parent
for entry in (str(BACKEND_ROOT), str(TOOLS_ROOT)):
    if entry not in sys.path:
        sys.path.insert(0, entry)

from hta_core.errors import HtaError  # noqa: E402
from hta_core.rag.service import RagService  # noqa: E402

DATASET = BACKEND_ROOT / "evaluation" / "golden_qa.jsonl"
CITATION_RE = re.compile(r"\[Source\s+(\d+)\]")

# A retrieval set that misses the right property more than this is not usable.
MIN_HIT_RATE = 0.95


@dataclass(slots=True)
class Case:
    id: str
    kind: str
    question: str
    expected_unesco_id: str
    must_contain: list[str]
    notes: str = ""


@dataclass(slots=True)
class Result:
    case: Case
    rank: int | None
    distinct: int
    sources: list[str]
    answer: str | None = None
    grounded: bool | None = None
    citation_valid: bool | None = None
    citation_supports: bool | None = None
    fact_ok: bool | None = None
    ms: int = 0
    chunks: tuple[str, ...] = ()
    flags: tuple[str, ...] = ()


def load_cases(path: Path) -> list[Case]:
    cases: list[Case] = []
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            cases.append(
                Case(
                    id=row["id"],
                    kind=row.get("kind", "topic"),
                    question=row["question"],
                    expected_unesco_id=str(row["expected_unesco_id"]),
                    must_contain=list(row.get("must_contain") or []),
                    notes=row.get("notes", ""),
                )
            )
    return cases


def evaluate_retrieval(service: RagService, cases: Sequence[Case], top_k: int) -> list[Result]:
    results: list[Result] = []
    for case in cases:
        started = time.perf_counter()
        response = service.query(case.question, mode="retrieval", top_k=top_k)
        elapsed = int((time.perf_counter() - started) * 1000)
        ids = [s.unesco_id for s in response.sources]
        rank = next(
            (i for i, uid in enumerate(ids, start=1) if uid == case.expected_unesco_id), None
        )
        results.append(
            Result(
                case=case,
                rank=rank,
                distinct=len({u for u in ids if u}),
                sources=[u or "?" for u in ids],
                chunks=tuple(s.chunk_id for s in response.sources),
                ms=elapsed,
            )
        )
        print(
            f"  {case.id} [{case.kind:<8}] rank={str(rank):>4} distinct={len({u for u in ids if u})} "
            f"{elapsed:>5} ms  {case.question[:52]}",
            flush=True,
        )
    return results


def evaluate_ai(
    service: RagService, cases: Sequence[Case], top_k: int, limit: int
) -> list[Result]:
    results: list[Result] = []
    subset = cases[:limit] if limit else cases
    for case in subset:
        started = time.perf_counter()
        try:
            response = service.query(case.question, mode="ai", top_k=top_k)
        except HtaError as exc:
            print(f"  {case.id} [{case.kind}] SKIPPED: {type(exc).__name__}: {exc}", flush=True)
            continue
        elapsed = int((time.perf_counter() - started) * 1000)

        payload = response.answer
        if payload is None:  # pragma: no cover - AI mode always sets it
            continue

        ids = [s.unesco_id for s in response.sources]
        rank = next(
            (i for i, uid in enumerate(ids, start=1) if uid == case.expected_unesco_id), None
        )
        text = payload.text
        lower = text.lower()

        cited = [int(n) for n in CITATION_RE.findall(text)]
        ranks = {s.rank for s in response.sources}
        citation_valid = bool(cited) and all(n in ranks for n in cited)
        citation_supports = any(
            s.unesco_id == case.expected_unesco_id and s.rank in cited for s in response.sources
        )

        fact_ok: bool | None
        if case.must_contain:
            fact_ok = all(re.search(r"(?<!\w)" + re.escape(term.lower()) + r"(?!\w)", lower)
                          for term in case.must_contain)
        else:
            fact_ok = None

        results.append(
            Result(
                case=case,
                rank=rank,
                distinct=len({u for u in ids if u}),
                sources=[u or "?" for u in ids],
                answer=text,
                chunks=tuple(s.chunk_id for s in response.sources),
                flags=tuple(payload.grounding["flags"]),
                grounded=payload.grounded,
                citation_valid=citation_valid,
                citation_supports=citation_supports,
                fact_ok=fact_ok,
                ms=elapsed,
            )
        )
        print(
            f"  {case.id} [{case.kind:<8}] rank={str(rank):>4} grounded={payload.grounded} "
            f"cite_ok={citation_valid} cite_supports={citation_supports} fact={fact_ok} "
            f"{elapsed:>6} ms {text!r}",
            flush=True,
        )
    return results


def summarise(results: Sequence[Result], with_ai: bool) -> dict[str, Any]:
    n = len(results)
    if n == 0:
        return {"n": 0}

    hits1 = sum(1 for r in results if r.rank == 1)
    hitsk = sum(1 for r in results if r.rank is not None)
    mrr = sum(1.0 / r.rank for r in results if r.rank) / n
    distinct = statistics.mean(r.distinct for r in results) if n else 0.0

    summary: dict[str, Any] = {
        "n": n,
        "hit_at_1": round(hits1 / n, 4),
        "hit_at_k": round(hitsk / n, 4),
        "mrr": round(mrr, 4),
        "avg_distinct_properties": round(distinct, 2),
        "latency_median_ms": int(statistics.median(r.ms for r in results)),
    }

    if with_ai:
        answered = [r for r in results if r.answer is not None]
        if answered:
            fact_cases = [r for r in answered if r.fact_ok is not None]
            summary.update(
                {
                    "ai_answered": len(answered),
                    "grounded_rate": round(
                        sum(1 for r in answered if r.grounded) / len(answered), 4
                    ),
                    "citation_valid_rate": round(
                        sum(1 for r in answered if r.citation_valid) / len(answered), 4
                    ),
                    "citation_supports_rate": round(
                        sum(1 for r in answered if r.citation_supports) / len(answered), 4
                    ),
                    "fact_cases": len(fact_cases),
                    "fact_ok_rate": (
                        round(sum(1 for r in fact_cases if r.fact_ok) / len(fact_cases), 4)
                        if fact_cases
                        else None
                    ),
                }
            )
    return summary


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Score the HTA golden Q/A set.")
    parser.add_argument("--dataset", default=str(DATASET))
    parser.add_argument("--ai", action="store_true", help="also generate answers (slow)")
    parser.add_argument("--limit", type=int, default=0, help="limit AI mode to N questions")
    parser.add_argument("--top-k", type=int, default=5)
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--report", type=Path, help="write a standalone UTF-8 JSON report")
    args = parser.parse_args(argv)
    if args.limit < 0:
        parser.error("--limit must be nonnegative")

    dataset = Path(args.dataset)
    if not dataset.is_file():
        print(f"error: dataset not found: {dataset}", file=sys.stderr)
        return 2

    started = time.perf_counter()
    try:
        cases = load_cases(dataset)
        if not cases:
            print("error: dataset is empty", file=sys.stderr)
            return 2
        print(f"loaded {len(cases)} questions from {dataset.name}", flush=True)
        service = RagService.from_settings()
        print(f"index: {service.store.size} vectors, dim {service.store.dimension}", flush=True)

        print("\n-- retrieval --", flush=True)
        results = evaluate_retrieval(service, cases, args.top_k)
        retrieval = summarise(results, False)
        retrieval_ms = {r.case.id: r.ms for r in results}

        if args.ai:
            print("\n-- generated answers --", flush=True)
            ai_results = evaluate_ai(service, cases, args.top_k, args.limit)
            by_id = {r.case.id: r for r in results}
            for r in ai_results:
                by_id[r.case.id] = r
            results = [by_id[c.id] for c in cases if c.id in by_id]
    except HtaError as exc:
        print(f"error: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2
    except Exception:  # pragma: no cover
        print("error: evaluation harness failed", file=sys.stderr)
        traceback.print_exc()
        return 2

    summary = summarise(results, args.ai)
    elapsed = int((time.perf_counter() - started) * 1000)

    print("\n=== SUMMARY ===")
    for key, value in summary.items():
        print(f"  {key:<26} {value}")
    print(f"  {'wall_ms':<26} {elapsed}")

    failures = [r for r in results if r.rank is None]
    if failures:
        print("\n  retrieval misses:")
        for r in failures:
            print(f"    {r.case.id} expected {r.case.expected_unesco_id}, got {r.sources}")

    pass_retrieval = retrieval["hit_at_k"] >= MIN_HIT_RATE and retrieval["hit_at_1"] >= 0.90
    print(f"\n  retrieval threshold (hit@k >= {MIN_HIT_RATE}): {'PASS' if pass_retrieval else 'FAIL'}")

    requested = len(cases[:args.limit or None]) if args.ai else 0
    passed = pass_retrieval and (not args.ai or (
        summary.get("ai_answered", 0) == requested
        and summary.get("citation_valid_rate") == 1
        and summary.get("citation_supports_rate", 0) >= 0.95
        and (not summary.get("fact_cases") or summary["fact_ok_rate"] >= 0.95)
    ))
    exit_code = 0 if passed else 1
    if args.json or args.report:
        report = json.dumps(
                {
                    "retrieval": retrieval,
                    "retrieval_ms": retrieval_ms,
                    "top_k": args.top_k,
                    "model": service.settings.chat_model,
                    "ai_requested": requested,
                    "exit_code": exit_code,
                    "summary": summary,
                    "results": [
                        {
                            "id": r.case.id,
                            "question": r.case.question,
                            "expected": r.case.must_contain,
                            "expected_id": r.case.expected_unesco_id,
                            "chunks": r.chunks,
                            "flags": r.flags,
                            "kind": r.case.kind,
                            "rank": r.rank,
                            "distinct": r.distinct,
                            "grounded": r.grounded,
                            "citation_valid": r.citation_valid,
                            "citation_supports": r.citation_supports,
                            "fact_ok": r.fact_ok,
                            "ms": r.ms,
                            "answer": r.answer,
                        }
                        for r in results
                    ],
                },
                indent=2,
                ensure_ascii=False,
            )
        if args.report:
            args.report.write_text(report + "\n", encoding="utf8")
        if args.json:
            print(report)
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())

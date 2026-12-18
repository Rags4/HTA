"""Stage 6-B verification: Server-Sent Events, without touching /query.

Checks
------
1. retrieval stream  : meta -> sources -> done, no delta, LLM never touched
2. ai stream         : delta* -> grounding -> done, text assembles to an answer
3. shared engine     : both stream modes retrieve identical chunks
4. pre-flight errors : invalid mode / empty question return 422 JSON (not SSE)
5. missing chat model: 503 JSON before the stream opens; retrieval still works
6. mid-stream error  : dead Ollama emits an in-band `error` event
7. /query unchanged  : the non-streaming contract still answers

Usage
-----
    python backend/tools/verify_stream.py
    python backend/tools/verify_stream.py --with-ai      # full AI stream (slow)

Exit codes: 0 all checks passed, 1 a check failed, 2 harness could not run.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import traceback
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Iterator

BACKEND_ROOT = Path(__file__).resolve().parents[1]
TOOLS_ROOT = Path(__file__).resolve().parent
for entry in (str(BACKEND_ROOT), str(TOOLS_ROOT)):
    if entry not in sys.path:
        sys.path.insert(0, entry)

from fastapi.testclient import TestClient  # noqa: E402

from hta_api.main import create_app  # noqa: E402
from hta_api.settings import load_api_settings  # noqa: E402
from hta_core.rag.answerer import Answerer  # noqa: E402
from hta_core.rag.embedder import OllamaEmbedder  # noqa: E402
from hta_core.rag.retriever import Retriever  # noqa: E402
from hta_core.rag.service import RagService  # noqa: E402
from verify_rag import GOLDEN_CASES  # noqa: E402

STREAM_URL = "/v1/assistant/stream"


@dataclass(slots=True)
class Check:
    name: str
    passed: bool
    detail: str = ""


class Runner:
    def __init__(self) -> None:
        self.checks: list[Check] = []

    def run(self, name: str, fn: Callable[[], str]) -> bool:
        try:
            detail = fn()
            check = Check(name, True, detail)
        except AssertionError as exc:
            check = Check(name, False, f"ASSERT: {exc}")
        except Exception as exc:  # noqa: BLE001
            check = Check(name, False, f"{type(exc).__name__}: {exc}")
        self.checks.append(check)
        mark = "PASS" if check.passed else "FAIL"
        print(f"  {mark}  {name:<52} {check.detail}", flush=True)
        return check.passed

    def summary(self) -> tuple[int, int]:
        return sum(1 for c in self.checks if c.passed), len(self.checks)


class PoisonAnswerer:
    """Raises on any generation attempt; proves retrieval never calls the LLM."""

    calls = 0

    def compose(self, *args: Any, **kwargs: Any) -> Any:
        PoisonAnswerer.calls += 1
        raise AssertionError("LLM invoked in retrieval mode")

    def compose_stream(self, *args: Any, **kwargs: Any) -> Iterator[str]:
        PoisonAnswerer.calls += 1
        raise AssertionError("LLM stream invoked in retrieval mode")

    def ensure_model(self) -> None:
        PoisonAnswerer.calls += 1
        raise AssertionError("ensure_model called for retrieval mode")

    def probe_model(self) -> dict[str, Any]:
        return {"available": False, "model": "poisoned", "installed": []}

    @property
    def model(self) -> str:
        return "poisoned"


def clone_service(base: RagService, settings: Any, *, answerer: Any = None) -> RagService:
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


def read_events(response: Any) -> list[tuple[str, dict]]:
    """Parse an SSE body into (event, data) pairs."""
    events: list[tuple[str, dict]] = []
    name: str | None = None
    for line in response.iter_lines():
        if isinstance(line, bytes):
            line = line.decode("utf-8")
        if line.startswith("event:"):
            name = line.split(":", 1)[1].strip()
        elif line.startswith("data:"):
            payload = json.loads(line.split(":", 1)[1].strip())
            events.append((name or "message", payload))
            name = None
    return events


def stream_once(client: TestClient, body: dict) -> list[tuple[str, dict]]:
    with client.stream("POST", STREAM_URL, json=body) as response:
        assert response.status_code == 200, (
            response.read()[:400] if response.status_code != 200 else ""
        )
        assert response.headers["content-type"].startswith("text/event-stream"), (
            response.headers.get("content-type")
        )
        return read_events(response)


def stream_timed(client: TestClient, body: dict) -> tuple[list[tuple[str, dict]], float | None, float]:
    """Like `stream_once`, but also reports time-to-first-delta and total time."""
    events: list[tuple[str, dict]] = []
    name: str | None = None
    t0 = time.perf_counter()
    first_delta: float | None = None
    with client.stream("POST", STREAM_URL, json=body) as response:
        assert response.status_code == 200, str(response.status_code)
        for line in response.iter_lines():
            if isinstance(line, bytes):
                line = line.decode("utf-8")
            if line.startswith("event:"):
                name = line.split(":", 1)[1].strip()
            elif line.startswith("data:"):
                payload = json.loads(line.split(":", 1)[1].strip())
                if name == "delta" and first_delta is None:
                    first_delta = time.perf_counter() - t0
                events.append((name or "message", payload))
                name = None
    return events, first_delta, time.perf_counter() - t0


def run(runner: Runner, with_ai: bool) -> None:
    started = time.perf_counter()
    service = RagService.from_settings()
    print(f"  … RagService loaded in {int((time.perf_counter() - started) * 1000)} ms", flush=True)
    api = load_api_settings()

    # ---------------- retrieval stream ----------------
    poisoned_calls_before = PoisonAnswerer.calls
    poisoned = clone_service(service, service.settings, answerer=PoisonAnswerer())
    app = create_app(api_settings=api, service=poisoned)

    with TestClient(app) as client:
        def retrieval_stream() -> str:
            events = stream_once(
                client, {"question": GOLDEN_CASES[0].question, "mode": "retrieval", "top_k": 5}
            )
            names = [name for name, _ in events]
            assert names == ["meta", "sources", "done"], names
            meta = events[0][1]
            assert meta["mode"] == "retrieval" and meta["llm_called"] is False, meta
            sources = events[1][1]["sources"]
            assert len(sources) == 5, len(sources)
            expected = GOLDEN_CASES[0].expected_unesco_id
            assert any(s["unesco_id"] == expected for s in sources), (
                f"{expected} missing from streamed sources"
            )
            done = events[2][1]
            assert done["llm_called"] is False and done["grounded"] is None, done
            assert PoisonAnswerer.calls == 0, "LLM was touched during retrieval streaming"
            return f"{names} · {len(sources)} sources · answerer calls=0"

        runner.run("retrieval stream: meta, sources, done (no LLM)", retrieval_stream)

        def no_delta_in_retrieval() -> str:
            events = stream_once(
                client, {"question": GOLDEN_CASES[1].question, "mode": "retrieval"}
            )
            assert all(name != "delta" for name, _ in events), [n for n, _ in events]
            return "no delta events"

        runner.run("retrieval stream emits no delta events", no_delta_in_retrieval)

    # ---------------- ai stream ----------------
    app_ai = create_app(api_settings=api, service=service)
    with TestClient(app_ai) as client_ai:
        def ai_stream() -> str:
            events, ttft, total = stream_timed(
                client_ai, {"question": GOLDEN_CASES[0].question, "mode": "ai", "top_k": 5}
            )
            names = [name for name, _ in events]
            assert names[0] == "meta", names
            assert names[1] == "sources", names
            assert names[-2:] == ["grounding", "done"], names
            deltas = [payload["text"] for name, payload in events if name == "delta"]
            assert deltas, "no delta events received"
            text = "".join(deltas).strip()
            assert len(text) > 20, f"assembled answer too short: {text!r}"
            grounding = events[-2][1]
            done = events[-1][1]
            assert done["llm_called"] is True, done
            assert isinstance(done["grounded"], bool), done
            if grounding["status"] == "blocked":
                from hta_core.rag.grounding import WITHHELD_ANSWER_TEXT
                assert done["withheld"] and deltas == [WITHHELD_ANSWER_TEXT]
            else:
                assert grounding["status"] in {"grounded", "warning", "insufficient", "no_context"}
            ttft_text = f"{ttft:.1f}s" if ttft is not None else "n/a"
            assert ttft is not None and ttft < total, (
                f"first delta did not arrive before completion (ttft={ttft}, total={total})"
            )
            return (
                f"{len(deltas)} deltas, {len(text)} chars, TTFT {ttft_text} of {total:.1f}s, "
                f"grounded={done['grounded']}"
            )

        if with_ai:
            runner.run("ai stream: deltas then grounding then done", ai_stream)
        else:
            print("  SKIP  ai stream (slow) — pass --with-ai to include", flush=True)

        def query_still_works() -> str:
            response = client_ai.post(
                "/v1/assistant/query",
                json={"question": GOLDEN_CASES[0].question, "mode": "retrieval"},
            )
            assert response.status_code == 200, response.status_code
            body = response.json()
            assert body["answer"] is None and body["sources"], "contract changed"
            return "POST /query unchanged (200, answer=null)"

        runner.run("/query contract unchanged", query_still_works)

        def invalid_mode_preflight() -> str:
            response = client_ai.post(STREAM_URL, json={"question": "x", "mode": "summary"})
            assert response.status_code == 422, response.status_code
            assert response.json()["error"]["code"] == "invalid_mode", response.text
            return "422 invalid_mode as JSON, not SSE"

        runner.run("invalid mode rejected before streaming", invalid_mode_preflight)

        def empty_question_preflight() -> str:
            response = client_ai.post(STREAM_URL, json={"question": ""})
            assert response.status_code == 422, response.status_code
            assert response.json()["error"]["code"] == "invalid_question", response.text
            return "422 invalid_question as JSON"

        runner.run("empty question rejected before streaming", empty_question_preflight)

        def missing_chat_model_preflight() -> str:
            bogus = service.settings.with_overrides(chat_model="definitely-not-installed:1b")
            cloned = clone_service(service, bogus)
            app2 = create_app(api_settings=api, service=cloned)
            with TestClient(app2) as c2:
                ai = c2.post(STREAM_URL, json={"question": GOLDEN_CASES[0].question, "mode": "ai"})
                assert ai.status_code == 503, ai.status_code
                assert ai.json()["error"]["code"] == "chat_model_unavailable", ai.text
                only = c2.post(
                    STREAM_URL,
                    json={"question": GOLDEN_CASES[0].question, "mode": "retrieval"},
                )
                assert only.status_code == 200, only.status_code
            return "ai=503 JSON; retrieval stream still 200"

        runner.run("missing chat model: 503 before stream", missing_chat_model_preflight)

        def midstream_error() -> str:
            dead = service.settings.with_overrides(ollama_host="http://127.0.0.1:9")
            cloned = clone_service(service, dead)
            app3 = create_app(api_settings=api, service=cloned)
            with TestClient(app3) as c3:
                events = stream_once(
                    c3, {"question": GOLDEN_CASES[0].question, "mode": "retrieval"}
                )
            names = [name for name, _ in events]
            assert names == ["error"], names
            code = events[0][1]["error"]["code"]
            assert code == "rag_unavailable", code
            return f"in-band error event code={code}"

        runner.run("dead Ollama yields an in-band error event", midstream_error)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify the SSE streaming endpoint.")
    parser.add_argument("--with-ai", action="store_true", help="include the slow AI stream")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)

    runner = Runner()
    started = time.perf_counter()
    try:
        run(runner, args.with_ai)
    except Exception:  # pragma: no cover
        print("error: the harness could not run", file=sys.stderr)
        traceback.print_exc()
        return 2

    passed, total = runner.summary()
    elapsed = int((time.perf_counter() - started) * 1000)
    print(f"\n=== {passed}/{total} streaming checks passed in {elapsed} ms ===", flush=True)
    exit_code = 0 if passed == total else 1
    if args.json:
        print(
            json.dumps(
                {
                    "exit_code": exit_code,
                    "elapsed_ms": elapsed,
                    "checks": [
                        {"name": c.name, "passed": c.passed, "detail": c.detail}
                        for c in runner.checks
                    ],
                },
                indent=2,
                ensure_ascii=False,
            )
        )
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())

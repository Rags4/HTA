"""External HTTP verification of the Stage 6-B SSE endpoint.

Differs from `tools/verify_stream.py` in transport only:

* `verify_stream.py` drives the app **in-process** through TestClient.
* this script drives a **running server** over real HTTP with `httpx.Client.stream()`,
  timestamping every SSE record so progressive delivery can be proven.

Fixtures are reused (`GOLDEN_CASES` from `verify_rag`), not redefined.

Usage
-----
    python backend/tools/verify_external_stream.py --base-url http://127.0.0.1:8010 --cold
    python backend/tools/verify_external_stream.py --base-url http://127.0.0.1:8010 --skip-ai
    python backend/tools/verify_external_stream.py --base-url http://127.0.0.1:8011 --errors-only

Exit codes: 0 all checks passed, 1 a check failed, 2 harness could not run.
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Sequence

import httpx

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from verify_rag import GOLDEN_CASES  # noqa: E402  (shared fixtures)

STREAM_PATH = "/v1/assistant/stream"
QUERY_PATH = "/v1/assistant/query"

ALLOWED_GROUNDING = {"grounded", "warning", "insufficient", "no_context", "blocked"}


# --------------------------------------------------------------------------
# SSE transport
# --------------------------------------------------------------------------
@dataclass(slots=True)
class SseEvent:
    name: str
    data: dict[str, Any]
    at: float  # seconds since the request started


@dataclass(slots=True)
class StreamResult:
    status: int
    content_type: str
    events: list[SseEvent] = field(default_factory=list)
    error_body: dict[str, Any] | None = None
    total: float = 0.0

    @property
    def sequence(self) -> list[str]:
        return [event.name for event in self.events]

    def first(self, name: str) -> SseEvent | None:
        return next((event for event in self.events if event.name == name), None)

    def all_of(self, name: str) -> list[SseEvent]:
        return [event for event in self.events if event.name == name]


def stream_request(
    base_url: str, payload: dict[str, Any], timeout: float = 900.0
) -> StreamResult:
    """POST the streaming endpoint and timestamp every SSE record."""
    url = f"{base_url.rstrip('/')}{STREAM_PATH}"
    started = time.perf_counter()
    events: list[SseEvent] = []
    with httpx.Client(timeout=timeout) as client:
        with client.stream("POST", url, json=payload) as response:
            status = response.status_code
            content_type = response.headers.get("content-type", "")
            if status != 200 or "text/event-stream" not in content_type:
                raw = response.read()
                try:
                    body = json.loads(raw.decode("utf-8")) if raw else None
                except json.JSONDecodeError:
                    body = {"raw": raw[:400].decode("utf-8", "replace")}
                return StreamResult(status, content_type, [], body, time.perf_counter() - started)

            name: str | None = None
            for line in response.iter_lines():
                if not line:
                    continue
                if line.startswith("event:"):
                    name = line.split(":", 1)[1].strip()
                elif line.startswith("data:"):
                    payload_text = line.split(":", 1)[1].strip()
                    try:
                        data = json.loads(payload_text)
                    except json.JSONDecodeError:
                        data = {"raw": payload_text}
                    events.append(SseEvent(name or "message", data, time.perf_counter() - started))
                    name = None
    return StreamResult(status, content_type, events, None, time.perf_counter() - started)


# --------------------------------------------------------------------------
# reporting helpers
# --------------------------------------------------------------------------
@dataclass(slots=True)
class Check:
    name: str
    passed: bool
    detail: str = ""


class Runner:
    def __init__(self) -> None:
        self.checks: list[Check] = []

    def run(self, name: str, fn: Any) -> bool:
        try:
            detail = fn()
            check = Check(name, True, detail)
        except AssertionError as exc:
            check = Check(name, False, f"ASSERT: {exc}")
        except Exception as exc:  # noqa: BLE001
            check = Check(name, False, f"{type(exc).__name__}: {exc}")
        self.checks.append(check)
        print(f"  {'PASS' if check.passed else 'FAIL'}  {name:<50} {check.detail}", flush=True)
        return check.passed

    def summary(self) -> tuple[int, int]:
        return sum(1 for c in self.checks if c.passed), len(self.checks)


def describe_events(result: StreamResult) -> str:
    return " → ".join(result.sequence) if result.sequence else f"(no events, HTTP {result.status})"


def error_code(payload: dict[str, Any] | None) -> str | None:
    if not payload:
        return None
    error = payload.get("error")
    return error.get("code") if isinstance(error, dict) else None


# --------------------------------------------------------------------------
# Ollama control (safe: unload only, never delete or download)
# --------------------------------------------------------------------------
def ollama_base(host: str) -> str:
    return host.rstrip("/")


def loaded_models(host: str) -> list[str]:
    with httpx.Client(timeout=15.0) as client:
        response = client.get(f"{ollama_base(host)}/api/ps")
        response.raise_for_status()
        return [m.get("name", "") for m in response.json().get("models", [])]


def unload_model(host: str, model: str) -> list[str]:
    """Ask Ollama to evict the model with keep_alive=0 (supported control)."""
    with httpx.Client(timeout=120.0) as client:
        client.post(
            f"{ollama_base(host)}/api/generate",
            json={"model": model, "keep_alive": 0},
        )
    return loaded_models(host)


# --------------------------------------------------------------------------
# tests
# --------------------------------------------------------------------------
def test_retrieval_order(runner: Runner, base: str) -> None:
    def order() -> str:
        result = stream_request(
            base, {"question": GOLDEN_CASES[0].question, "mode": "retrieval", "top_k": 5}
        )
        assert result.status == 200, f"HTTP {result.status}: {result.error_body}"
        assert "text/event-stream" in result.content_type, result.content_type
        assert result.sequence == ["meta", "sources", "done"], describe_events(result)
        meta = result.first("meta")
        sources = result.first("sources")
        done = result.first("done")
        assert meta and meta.data["mode"] == "retrieval", meta.data if meta else None
        assert meta.data["llm_called"] is False, meta.data
        payload = sources.data["sources"] if sources else []
        assert len(payload) == 5, len(payload)
        assert any(
            s.get("unesco_id") == GOLDEN_CASES[0].expected_unesco_id for s in payload
        ), [s.get("unesco_id") for s in payload]
        assert done and done.data["llm_called"] is False, done.data if done else None
        assert done.data["grounded"] is None, done.data
        return f"{describe_events(result)} · {len(payload)} sources · llm_called=false"

    runner.run("retrieval: meta → sources → done", order)

    def no_llm_events() -> str:
        result = stream_request(
            base, {"question": GOLDEN_CASES[1].question, "mode": "retrieval", "top_k": 3}
        )
        names = set(result.sequence)
        assert "delta" not in names, names
        assert "grounding" not in names, names
        return f"no delta/grounding · {describe_events(result)}"

    runner.run("retrieval: no delta, no grounding", no_llm_events)


def test_ai_order(runner: Runner, base: str, label: str, expect_cold: bool) -> StreamResult | None:
    holder: dict[str, StreamResult] = {}

    def order() -> str:
        result = stream_request(
            base, {"question": GOLDEN_CASES[0].question, "mode": "ai", "top_k": 5}
        )
        holder["r"] = result
        assert result.status == 200, f"HTTP {result.status}: {result.error_body}"
        assert "text/event-stream" in result.content_type, result.content_type

        names = result.sequence
        assert names[0] == "meta", names
        assert names[1] == "sources", names
        assert names[-2:] == ["grounding", "done"], names
        assert "delta" in names, names

        meta = result.first("meta")
        sources = result.first("sources")
        first_delta = result.first("delta")
        grounding = result.first("grounding")
        done = result.first("done")
        assert meta and sources and first_delta and grounding and done

        assert meta.at < sources.at <= first_delta.at, (
            f"meta={meta.at:.2f}s sources={sources.at:.2f}s delta={first_delta.at:.2f}s"
        )
        assert first_delta.at < grounding.at, (
            f"delta={first_delta.at:.2f}s grounding={grounding.at:.2f}s"
        )
        assert grounding.at < done.at, f"grounding={grounding.at:.2f}s done={done.at:.2f}s"

        deltas = result.all_of("delta")
        text = "".join(d.data.get("text", "") for d in deltas).strip()
        assert len(text) > 20, f"assembled answer too short ({len(text)} chars)"
        assert done.data["chars"] == len(text), (
            f"done.chars={done.data['chars']} assembled={len(text)}"
        )
        assert done.data["grounded"] == grounding.data["grounded"], (
            f"done.grounded={done.data['grounded']} grounding.grounded={grounding.data['grounded']}"
        )
        assert grounding.data["status"] in ALLOWED_GROUNDING, grounding.data["status"]
        assert done.data["llm_called"] is True, done.data

        ttft = first_delta.at
        return (
            f"{len(deltas)} deltas · first event {meta.at:.2f}s · sources {sources.at:.2f}s · "
            f"TTFT {ttft:.1f}s · total {result.total:.1f}s · {len(text)} chars · "
            f"grounded={done.data['grounded']}"
        )

    runner.run(f"{label}: meta → sources → delta* → grounding → done", order)
    return holder.get("r")


def test_delivery(runner: Runner, result: StreamResult, strict: bool) -> None:
    if strict:
        def buffered() -> str:
            assert len(result.all_of("delta")) == 1
            done = result.first("done").data
            assert done["withheld"] == (not done["grounded"]), done
            return "one checked response"
        runner.run("strict mode buffers generated text", buffered)
        return

    def progressive() -> str:
        deltas = result.all_of("delta")
        assert len(deltas) >= 2, f"only {len(deltas)} delta event(s)"
        times = [d.at for d in deltas]
        gaps = [b - a for a, b in zip(times, times[1:])]
        span = times[-1] - times[0]
        distinct = len({round(t, 3) for t in times})
        assert distinct >= 2, "all deltas share one timestamp"
        assert span > 0.2, f"deltas arrived within {span:.3f}s — looks buffered"
        return (
            f"{len(deltas)} deltas over {span:.1f}s · gaps median "
            f"{statistics.median(gaps):.2f}s max {max(gaps):.2f}s"
        )

    runner.run("deltas arrive progressively (not buffered)", progressive)


def test_errors(runner: Runner, base: str) -> None:
    def invalid_mode() -> str:
        result = stream_request(base, {"question": "x", "mode": "summary"})
        assert result.status == 422, f"HTTP {result.status}"
        assert "text/event-stream" not in result.content_type, result.content_type
        code = error_code(result.error_body)
        assert code == "invalid_mode", code
        return f"HTTP 422 {code} (JSON, no stream)"

    runner.run("invalid mode → 422 before SSE", invalid_mode)

    def empty_question() -> str:
        result = stream_request(base, {"question": "", "mode": "ai"})
        assert result.status == 422, f"HTTP {result.status}"
        code = error_code(result.error_body)
        assert code == "invalid_question", code
        return f"HTTP 422 {code}"

    runner.run("empty question → 422 before SSE", empty_question)

    def unavailable_is_clean() -> str:
        """Accepts either chat-model-missing or Ollama-down, and requires JSON."""
        result = stream_request(base, {"question": GOLDEN_CASES[0].question, "mode": "ai"})
        if result.status == 200:
            return "not applicable on this server (model available)"
        assert result.status == 503, f"expected 503, got {result.status}"
        assert "text/event-stream" not in result.content_type, result.content_type
        code = error_code(result.error_body)
        assert code in {"chat_model_unavailable", "rag_unavailable"}, code
        return f"HTTP 503 {code} (JSON, no stream)"

    runner.run("unavailable dependency → 503 before SSE", unavailable_is_clean)

    def retrieval_error_event() -> str:
        """Ollama-down server: the stream opens, then the failure arrives in-band."""
        result = stream_request(base, {"question": GOLDEN_CASES[0].question, "mode": "retrieval"})
        if result.status != 200:
            assert result.status == 503, f"expected 200+error event or 503, got {result.status}"
            code = error_code(result.error_body)
            assert code in {"rag_unavailable", "chat_model_unavailable"}, code
            return f"HTTP 503 {code} (failed before the stream opened)"

        errors = result.all_of("error")
        if not errors:
            return "not applicable on this server (Ollama reachable)"
        assert result.sequence[-1] == "error", describe_events(result)
        code = errors[0].data.get("error", {}).get("code")
        assert code == "rag_unavailable", code
        return f"in-band SSE error event code={code} · {describe_events(result)}"

    runner.run("midstream failure surfaces as an SSE error event", retrieval_error_event)


# --------------------------------------------------------------------------
# main
# --------------------------------------------------------------------------
def main(argv: Sequence[str] | None = None) -> int:
    # Redirected Windows streams may use cp1252, which cannot print arrows.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="backslashreplace")
    parser = argparse.ArgumentParser(description="External SSE verification over HTTP.")
    parser.add_argument("--base-url", default="http://127.0.0.1:8010")
    parser.add_argument("--ollama", default="http://127.0.0.1:11434")
    parser.add_argument("--chat-model", default="qwen3:8b")
    parser.add_argument("--cold", action="store_true", help="unload the chat model first (keep_alive=0)")
    parser.add_argument("--skip-ai", action="store_true", help="skip the AI stream (fast run)")
    parser.add_argument("--errors-only", action="store_true", help="run only the error scenarios")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)

    runner = Runner()
    base = args.base_url.rstrip("/")
    started = time.perf_counter()

    print(f"=== TARGET {base} ===", flush=True)

    # -- preflight -------------------------------------------------------
    try:
        with httpx.Client(timeout=30.0) as client:
            health = client.get(f"{base}/health")
            health.raise_for_status()
            info = health.json()
        print(
            f"  /health: status={info.get('status')} vectors={info['index']['vectors']} "
            f"embed_present={info['models']['embed'].get('embed_model_present')} "
            f"chat_available={info['models']['chat'].get('available')}",
            flush=True,
        )
        print(f"  grounding: {info.get('grounding')}", flush=True)
    except Exception as exc:  # noqa: BLE001
        print(f"error: cannot reach {base}/health — {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2

    try:
        if args.errors_only:
            test_errors(runner, base)
        else:
            test_retrieval_order(runner, base)
            test_errors(runner, base)

            if not args.skip_ai:
                print("\n=== COLD RUN ===", flush=True)
                if args.cold:
                    before = loaded_models(args.ollama)
                    after = unload_model(args.ollama, args.chat_model)
                    print(f"  loaded before={before} after unload={after}", flush=True)
                    if after:
                        print(f"  WARNING: model still resident: {after}", flush=True)

                cold = test_ai_order(runner, base, "AI cold", expect_cold=True)
                if cold is not None:
                    test_delivery(runner, cold, info["grounding"]["strict"])
                    print("\n=== WARM RUN (model kept loaded) ===", flush=True)
                    warm = test_ai_order(runner, base, "AI warm", expect_cold=False)
                    if warm is not None:
                        test_delivery(runner, warm, info["grounding"]["strict"])
                        cold_ttft = cold.first("delta").at if cold.first("delta") else None
                        warm_ttft = warm.first("delta").at if warm.first("delta") else None
                        if cold_ttft is not None and warm_ttft is not None:
                            print(
                                f"\n  TTFT cold={cold_ttft:.1f}s warm={warm_ttft:.1f}s "
                                f"(speed-up {cold_ttft / max(warm_ttft, 0.001):.1f}x) · "
                                f"total cold={cold.total:.1f}s warm={warm.total:.1f}s",
                                flush=True,
                            )
    except httpx.HTTPError as exc:
        print(f"error: HTTP failure — {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2

    passed, total = runner.summary()
    elapsed = int((time.perf_counter() - started) * 1000)
    print(f"\n=== {passed}/{total} external checks passed in {elapsed} ms ===", flush=True)

    exit_code = 0 if passed == total else 1
    if args.json:
        print(
            json.dumps(
                {
                    "exit_code": exit_code,
                    "target": base,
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

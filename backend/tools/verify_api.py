"""Stage 6-A API verification.

Two modes:

    in-process (default)  FastAPI TestClient against an injected RagService.
                          Covers status codes, contracts, error mapping, CORS.
    live (--live URL)     HTTP probes against a running uvicorn process.

The index is loaded once and shared by every check, which also proves the
"one RagService / one IndexStore" requirement.

Usage
-----
    python backend/tools/verify_api.py
    python backend/tools/verify_api.py --with-ai          # adds one slow AI call
    python backend/tools/verify_api.py --live http://127.0.0.1:8010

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
from typing import Any, Callable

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
from verify_rag import GOLDEN_CASES  # noqa: E402  (single source of fixtures)

ALLOWED_ORIGIN = "http://127.0.0.1:5183"
DISALLOWED_ORIGIN = "http://evil.example"

CONTRACT_KEYS = {"mode", "question", "language", "detail", "answer", "sources", "meta"}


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
        print(f"  {mark}  {name:<56} {check.detail}", flush=True)
        return check.passed

    def summary(self) -> tuple[int, int]:
        return sum(1 for c in self.checks if c.passed), len(self.checks)


def clone_service(base: RagService, settings: Any) -> RagService:
    """New service reusing the loaded store, with overridden settings."""
    store = base.store
    embedder = OllamaEmbedder(settings)
    answerer = Answerer(settings)
    return RagService(
        settings,
        store,
        embedder,
        Retriever(store, embedder, settings.default_top_k),
        answerer,
    )


def error_code(response: Any) -> str:
    payload = response.json()
    assert "error" in payload, f"missing error envelope: {payload}"
    return payload["error"]["code"]


# --------------------------------------------------------------------------
# model-name matching unit checks (no network, no index)
# --------------------------------------------------------------------------
class _FakeListClient:
    """Stands in for ollama.Client, returning a fixed model listing."""

    def __init__(self, names: list[str]) -> None:
        self._names = names

    def list(self) -> dict[str, Any]:
        return {"models": [{"name": name} for name in self._names]}


def run_model_name_unit_checks(runner: Runner) -> None:
    """Cover the tag normalisation that `/health` depends on.

    Ollama exposes an untagged pull as `<name>:latest`, which is why a raw
    string comparison reported `embed_model_present: false` for a usable model.
    """
    from hta_core.config import load_settings
    from hta_core.rag.embedder import OllamaEmbedder

    base = load_settings()

    def probe(installed: list[str], configured: str) -> dict[str, Any]:
        settings = base.with_overrides(embed_model=configured)
        return OllamaEmbedder(settings, client=_FakeListClient(installed)).check()

    def untagged_matches_tagged() -> str:
        result = probe(["bge-m3:latest"], "bge-m3")
        assert result["embed_model_present"] is True, result
        return "configured 'bge-m3' vs installed 'bge-m3:latest' -> True"

    def tagged_matches_itself() -> str:
        result = probe(["bge-m3:latest"], "bge-m3:latest")
        assert result["embed_model_present"] is True, result
        return "configured 'bge-m3:latest' vs itself -> True"

    def other_model_matches_itself() -> str:
        result = probe(["qwen3:8b", "bge-m3:latest"], "qwen3:8b")
        assert result["embed_model_present"] is True, result
        return "configured 'qwen3:8b' vs itself -> True"

    def missing_model_is_false() -> str:
        result = probe(["qwen3:8b"], "bge-m3")
        assert result["embed_model_present"] is False, result
        return "configured 'bge-m3' vs ['qwen3:8b'] -> False"

    def originals_preserved() -> str:
        result = probe(["qwen3:8b", "bge-m3:latest"], "bge-m3")
        assert result["models"] == ["qwen3:8b", "bge-m3:latest"], result["models"]
        return f"models list preserved verbatim: {result['models']}"

    runner.run("model-name: bge-m3 matches bge-m3:latest", untagged_matches_tagged)
    runner.run("model-name: bge-m3:latest matches itself", tagged_matches_itself)
    runner.run("model-name: qwen3:8b matches itself", other_model_matches_itself)
    runner.run("model-name: genuinely missing model -> False", missing_model_is_false)
    runner.run("model-name: original names preserved", originals_preserved)


# --------------------------------------------------------------------------
# in-process suite
# --------------------------------------------------------------------------
def run_in_process(runner: Runner, with_ai: bool) -> None:
    # Runs before the index load: pure logic, no network, no FAISS.
    run_model_name_unit_checks(runner)

    started = time.perf_counter()
    service = RagService.from_settings()
    load_ms = int((time.perf_counter() - started) * 1000)
    print(f"  … RagService loaded in {load_ms} ms", flush=True)

    api = load_api_settings()
    app = create_app(api_settings=api, service=service)

    with TestClient(app) as client:
        def health() -> str:
            response = client.get("/health")
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["status"] == "ok", body["status"]
            assert body["index"]["vectors"] == 10330, body["index"]
            assert body["index"]["dimension"] == 1024, body["index"]
            assert body["modes"] == ["ai", "retrieval"], body["modes"]
            assert body["models"]["chat"]["available"] is True, body["models"]["chat"]
            embed = body["models"]["embed"]
            assert embed["reachable"] is True, embed
            assert embed["embed_model_present"] is True, (
                f"embed_model_present should be true for a working bge-m3: {embed}"
            )
            assert "bge-m3:latest" in embed["models"], embed["models"]
            return (
                f"status={body['status']}, vectors={body['index']['vectors']}, "
                f"embed_present={embed['embed_model_present']}"
            )

        runner.run("GET /health returns ok", health)

        def missing_embedding() -> str:
            from unittest.mock import patch
            from copy import deepcopy

            payload = deepcopy(service.health())
            payload["models"]["embed"].update(reachable=True, embed_model_present=False)
            payload["models"]["chat"]["available"] = True
            with patch.object(RagService, "health", return_value=payload):
                assert client.get("/health").json()["status"] == "degraded"
            assert client.get("/health").json()["status"] == "ok"
            return "degraded then recovered"

        runner.run("Missing embedding model despite reachable Ollama", missing_embedding)

        def retrieval_mode() -> str:
            ranks = []
            for case in GOLDEN_CASES[:3]:
                response = client.post(
                    "/v1/assistant/query",
                    json={"question": case.question, "mode": "retrieval", "top_k": 5},
                )
                assert response.status_code == 200, response.text
                body = response.json()
                assert body["answer"] is None, "retrieval mode returned an answer"
                assert body["mode"] == "retrieval"
                assert body["meta"]["llm_called"] is False
                assert len(body["sources"]) == 5, len(body["sources"])
                # Diversity: one property must not fill the whole result set.
                assert body["meta"]["distinct_properties"] >= 2, (
                    f"results collapsed onto {body['meta']['distinct_properties']} property(ies): "
                    f"{[s['unesco_id'] for s in body['sources']]}"
                )
                rank = next(
                    (s["rank"] for s in body["sources"] if s["unesco_id"] == case.expected_unesco_id),
                    None,
                )
                assert rank is not None, f"{case.expected_unesco_id} not in sources"
                ranks.append(rank)
            return f"3 queries, ranks {ranks}, answer=null"

        runner.run("POST query mode=retrieval (3 cases)", retrieval_mode)

        def named_property_rank1() -> str:
            """A question that names a property must retrieve it first."""
            response = client.post(
                "/v1/assistant/query",
                json={
                    "question": (
                        "Is the Ancient City of Polonnaruwa World Heritage property "
                        "cultural, natural or mixed heritage?"
                    ),
                    "mode": "retrieval",
                },
            )
            assert response.status_code == 200, response.text
            body = response.json()
            first = body["sources"][0]
            assert first["unesco_id"] == "201", (
                f"expected Polonnaruwa (201) at rank 1, got {first['unesco_id']} "
                f"{first['site_name']} — lexical name boost regressed"
            )
            return f"rank #1 = {first['site_name']} (score {first['score']})"

        runner.run("named property ranks #1 (lexical boost)", named_property_rank1)

        def locations_global() -> str:
            response = client.get("/v1/locations/sites", params={"limit": 5})
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["total"] == 1273, body["total"]
            assert body["meta"]["records"] == 1273
            assert body["meta"]["with_coordinates"] == 1271, body["meta"]
            assert body["meta"]["without_coordinates"] == 2, body["meta"]
            return (
                f"total={body['total']} mapped={body['meta']['with_coordinates']} "
                f"unmapped={body['meta']['without_coordinates']}"
            )

        runner.run("locations: 1273 records (1271 mapped)", locations_global)

        def locations_country() -> str:
            counts = {}
            for name in ("India", "France", "China"):
                response = client.get(
                    "/v1/locations/sites", params={"country": name, "limit": 1}
                )
                assert response.status_code == 200, response.text
                counts[name] = response.json()["total"]
            assert all(value > 0 for value in counts.values()), counts
            return f"India={counts['India']} France={counts['France']} China={counts['China']}"

        runner.run("locations: country filter (3 countries)", locations_country)

        def locations_category() -> str:
            natural = client.get(
                "/v1/locations/sites", params={"category": "Natural", "limit": 1}
            ).json()["total"]
            cultural = client.get(
                "/v1/locations/sites", params={"category": "Cultural", "limit": 1}
            ).json()["total"]
            mixed = client.get(
                "/v1/locations/sites", params={"category": "Mixed", "limit": 1}
            ).json()["total"]
            assert natural >= 200, natural
            assert cultural >= 900, cultural
            assert mixed >= 30, mixed
            return f"Natural={natural} Cultural={cultural} Mixed={mixed}"

        runner.run("locations: category filter", locations_category)

        def locations_bbox() -> str:
            response = client.get(
                "/v1/locations/sites", params={"bbox": "76,8,80.5,13.5", "limit": 500}
            )
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["total"] >= 1, body["total"]
            assert all(site["coordinate_quality"] == "ok" for site in body["sites"])
            return f"bbox Tamil Nadu -> {body['total']} sites, all with coordinates"

        runner.run("locations: bbox filter", locations_bbox)

        def locations_errors() -> str:
            bad_bbox = client.get("/v1/locations/sites", params={"bbox": "1,2,3"})
            assert bad_bbox.status_code == 422, bad_bbox.status_code
            assert error_code(bad_bbox) == "invalid_parameter", bad_bbox.text
            bad_cat = client.get("/v1/locations/sites", params={"category": "Industrial"})
            assert bad_cat.status_code == 422, bad_cat.status_code
            assert error_code(bad_cat) == "invalid_parameter", bad_cat.text
            missing = client.get("/v1/locations/sites/whc-999999")
            assert missing.status_code == 404, missing.status_code
            assert error_code(missing) == "not_found", missing.text
            return "422 invalid_parameter (bbox, category) · 404 not_found"

        runner.run("locations: error envelope", locations_errors)

        def locations_one_site() -> str:
            response = client.get("/v1/locations/sites/whc-250")
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["country"] == "India", body["country"]
            assert body["category"] == "Cultural", body["category"]
            return f"whc-250 -> {body['name']} ({body['country']})"

        runner.run("locations: single site by id", locations_one_site)

        def contract() -> str:
            response = client.post(
                "/v1/assistant/query",
                json={"question": GOLDEN_CASES[0].question, "mode": "retrieval"},
            )
            body = response.json()
            assert set(body.keys()) == CONTRACT_KEYS, f"{sorted(body)} != {sorted(CONTRACT_KEYS)}"
            assert set(body["sources"][0].keys()) >= {
                "rank", "chunk_id", "unesco_id", "site_name", "score", "score_label", "text"
            }, body["sources"][0].keys()
            return "envelope keys match Stage 5 to_dict()"

        runner.run("response contract preserved", contract)

        def invalid_mode() -> str:
            response = client.post("/v1/assistant/query", json={"question": "x", "mode": "summary"})
            assert response.status_code == 422, response.status_code
            code = error_code(response)
            assert code == "invalid_mode", code
            return f"422 {code}"

        runner.run("invalid mode -> 422 invalid_mode", invalid_mode)

        def empty_question() -> str:
            response = client.post("/v1/assistant/query", json={"question": ""})
            assert response.status_code == 422, response.status_code
            code = error_code(response)
            assert code == "invalid_question", code
            return f"422 {code}"

        runner.run("empty question -> 422 invalid_question", empty_question)

        def long_question() -> str:
            response = client.post(
                "/v1/assistant/query", json={"question": "Chola temple " * 300, "mode": "retrieval"}
            )
            assert response.status_code == 422, response.status_code
            code = error_code(response)
            assert code == "question_too_long", code
            return f"422 {code}"

        runner.run("over-long question -> 422 question_too_long", long_question)

        def malformed_json() -> str:
            response = client.post(
                "/v1/assistant/query",
                content="{not json",
                headers={"Content-Type": "application/json"},
            )
            assert response.status_code == 422, response.status_code
            return f"422 {error_code(response)}"

        runner.run("malformed JSON -> 422", malformed_json)

        def extra_field() -> str:
            response = client.post(
                "/v1/assistant/query",
                json={"question": "x", "mode": "retrieval", "nonsense": 1},
            )
            assert response.status_code == 422, response.status_code
            return f"422 {error_code(response)}"

        runner.run("unknown field -> 422 validation_error", extra_field)

        def bad_top_k() -> str:
            response = client.post(
                "/v1/assistant/query", json={"question": "x", "mode": "retrieval", "top_k": 99}
            )
            assert response.status_code == 422, response.status_code
            return f"422 {error_code(response)}"

        runner.run("top_k out of range -> 422", bad_top_k)

        def not_found() -> str:
            response = client.get("/nope")
            assert response.status_code == 404, response.status_code
            code = error_code(response)
            assert code == "not_found", code
            return f"404 {code} (documented envelope)"

        runner.run("unknown path -> 404 not_found", not_found)

        def method_not_allowed() -> str:
            response = client.get("/v1/assistant/query")
            assert response.status_code == 405, response.status_code
            code = error_code(response)
            assert code == "method_not_allowed", code
            return f"405 {code}"

        runner.run("wrong method -> 405 method_not_allowed", method_not_allowed)

        def openapi() -> str:
            response = client.get("/openapi.json")
            assert response.status_code == 200, response.status_code
            paths = response.json()["paths"]
            assert "/health" in paths and "/v1/assistant/query" in paths, list(paths)
            return f"paths={sorted(paths)}"

        runner.run("GET /openapi.json documents both endpoints", openapi)

        def docs_page() -> str:
            response = client.get("/docs")
            assert response.status_code == 200, response.status_code
            assert "swagger" in response.text.lower(), "unexpected /docs body"
            return "200 swagger HTML"

        runner.run("GET /docs serves Swagger UI", docs_page)

        def cors_allowed() -> str:
            response = client.options(
                "/v1/assistant/query",
                headers={
                    "Origin": ALLOWED_ORIGIN,
                    "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "content-type",
                },
            )
            assert response.status_code == 200, response.status_code
            allow = response.headers.get("access-control-allow-origin")
            assert allow == ALLOWED_ORIGIN, allow
            return f"allow-origin={allow}"

        runner.run("CORS preflight from React origin allowed", cors_allowed)

        def cors_denied() -> str:
            response = client.options(
                "/v1/assistant/query",
                headers={"Origin": DISALLOWED_ORIGIN, "Access-Control-Request-Method": "POST"},
            )
            assert "access-control-allow-origin" not in response.headers, (
                "disallowed origin was granted CORS"
            )
            return f"status={response.status_code}, no allow-origin header"

        runner.run("CORS preflight from unknown origin denied", cors_denied)

        if with_ai:
            def ai_mode() -> str:
                started_ai = time.perf_counter()
                response = client.post(
                    "/v1/assistant/query",
                    json={"question": GOLDEN_CASES[0].question, "mode": "ai", "top_k": 5},
                )
                elapsed = time.perf_counter() - started_ai
                assert response.status_code == 200, response.text
                body = response.json()
                assert body["answer"] is not None, "ai mode returned no answer"
                assert body["answer"]["text"].strip(), "empty answer"
                assert isinstance(body["answer"]["grounding"], dict), "grounding missing"
                assert body["meta"]["llm_called"] is True
                return (
                    f"{len(body['answer']['text'])} chars, grounded="
                    f"{body['answer']['grounded']}, {elapsed:.1f}s"
                )

            runner.run("POST query mode=ai (slow)", ai_mode)

    # -- separate app: chat model missing ----------------------------------
    def missing_chat_model() -> str:
        bogus = service.settings.with_overrides(chat_model="definitely-not-installed:1b")
        cloned = clone_service(service, bogus)
        app2 = create_app(api_settings=api, service=cloned)
        with TestClient(app2) as client2:
            ai = client2.post(
                "/v1/assistant/query",
                json={"question": GOLDEN_CASES[0].question, "mode": "ai"},
            )
            assert ai.status_code == 503, ai.status_code
            code = error_code(ai)
            assert code == "chat_model_unavailable", code
            assert ai.headers.get("retry-after") == "30", ai.headers

            only = client2.post(
                "/v1/assistant/query",
                json={"question": GOLDEN_CASES[0].question, "mode": "retrieval"},
            )
            assert only.status_code == 200, only.text
            assert only.json()["answer"] is None
            return f"ai=503 {code}; retrieval=200 with {len(only.json()['sources'])} sources"

    runner.run("missing chat model: ai 503, retrieval still works", missing_chat_model)

    # -- separate app: Ollama unreachable ----------------------------------
    def dead_ollama() -> str:
        dead = service.settings.with_overrides(ollama_host="http://127.0.0.1:9")
        cloned = clone_service(service, dead)
        app3 = create_app(api_settings=api, service=cloned)
        with TestClient(app3) as client3:
            codes = []
            for mode in ("retrieval", "ai"):
                response = client3.post(
                    "/v1/assistant/query",
                    json={"question": GOLDEN_CASES[0].question, "mode": mode},
                )
                assert response.status_code == 503, f"{mode}: {response.status_code}"
                code = error_code(response)
                assert code == "rag_unavailable", code
                codes.append(code)
            return f"both modes 503 {codes[0]}"

    runner.run("Ollama unreachable: both modes 503", dead_ollama)


# --------------------------------------------------------------------------
# live HTTP suite
# --------------------------------------------------------------------------
def run_live(runner: Runner, base_url: str) -> None:
    import httpx

    with httpx.Client(base_url=base_url, timeout=300.0) as client:
        def live_health() -> str:
            response = client.get("/health")
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["status"] == "ok" and body["models"]["embed"]["embed_model_present"], body
            return f"status={body['status']}, vectors={body['index']['vectors']}"

        runner.run("LIVE GET /health", live_health)

        def live_retrieval() -> str:
            response = client.post(
                "/v1/assistant/query",
                json={"question": GOLDEN_CASES[0].question, "mode": "retrieval", "top_k": 5},
            )
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["answer"] is None
            assert body["sources"], "no sources"
            return f"{len(body['sources'])} sources, top score {body['sources'][0]['score']}"

        runner.run("LIVE POST query mode=retrieval", live_retrieval)

        def live_openapi() -> str:
            response = client.get("/openapi.json")
            assert response.status_code == 200, response.status_code
            return f"paths={sorted(response.json()['paths'])}"

        runner.run("LIVE GET /openapi.json", live_openapi)

        def live_docs() -> str:
            response = client.get("/docs")
            assert response.status_code == 200, response.status_code
            return "200 swagger HTML"

        runner.run("LIVE GET /docs", live_docs)

        def live_cors() -> str:
            response = client.options(
                "/v1/assistant/query",
                headers={
                    "Origin": ALLOWED_ORIGIN,
                    "Access-Control-Request-Method": "POST",
                },
            )
            allow = response.headers.get("access-control-allow-origin")
            assert allow == ALLOWED_ORIGIN, allow
            return f"allow-origin={allow}"

        runner.run("LIVE CORS preflight", live_cors)


# --------------------------------------------------------------------------
def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify the HTA HTTP API.")
    parser.add_argument("--with-ai", action="store_true", help="include one slow AI generation")
    parser.add_argument("--live", default="", help="base URL of a running server, e.g. http://127.0.0.1:8010")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)

    runner = Runner()
    started = time.perf_counter()

    try:
        if args.live:
            run_live(runner, args.live.rstrip("/"))
        else:
            run_in_process(runner, args.with_ai)
    except Exception:  # pragma: no cover - harness-level failure
        print("error: the harness could not run", file=sys.stderr)
        traceback.print_exc()
        return 2

    passed, total = runner.summary()
    elapsed = int((time.perf_counter() - started) * 1000)
    print(f"\n=== {passed}/{total} API checks passed in {elapsed} ms ===", flush=True)

    exit_code = 0 if passed == total else 1
    if args.json:
        print(
            json.dumps(
                {
                    "exit_code": exit_code,
                    "elapsed_ms": elapsed,
                    "mode": "live" if args.live else "in-process",
                    "checks": [
                        {"name": c.name, "passed": c.passed, "detail": c.detail} for c in runner.checks
                    ],
                },
                indent=2,
                ensure_ascii=False,
            )
        )
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())

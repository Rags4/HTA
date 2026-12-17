"""POST /v1/assistant/query — the dual-mode entry point.

Mode dispatch happens inside `RagService.query()`; this router only validates
transport concerns and applies a concurrency guard so that several long AI
generations cannot exhaust the threadpool or the model host.
"""

from __future__ import annotations

import json
import logging
import queue
import threading
from typing import Iterator

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from hta_core.errors import HtaError, RagUnavailable
from hta_core.rag.service import RagService

from ..deps import get_service
from ..errors import describe_error
from ..schemas import ErrorResponse, QueryRequest, QueryResponseModel

logger = logging.getLogger("hta.api.assistant")

router = APIRouter(prefix="/v1/assistant", tags=["assistant"])

# How long an AI request may wait for a generation slot before giving up.
# Must exceed the worst-case generation on this hardware (measured up to ~300 s);
# at 120 s a third concurrent question failed with 503 although it would have
# succeeded.
AI_QUEUE_TIMEOUT_SECONDS = 600

# SSE responses must not be buffered by a proxy, or deltas arrive in one burst.
STREAM_HEADERS = {
    "Cache-Control": "no-cache",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
}


@router.post(
    "/query",
    response_model=QueryResponseModel,
    summary="Ask the assistant in AI or retrieval-only mode",
    responses={
        422: {"model": ErrorResponse, "description": "Invalid question, mode or detail level"},
        503: {
            "model": ErrorResponse,
            "description": "Ollama unreachable, chat model missing, or all generation slots busy",
        },
    },
)
def query(
    payload: QueryRequest,
    request: Request,
    service: RagService = Depends(get_service),
) -> dict:
    """Return retrieved sources, and — in AI mode only — a generated answer.

    Sync endpoint on purpose: `RagService.query()` performs blocking work (FAISS
    search, HTTP calls to Ollama), so FastAPI runs it in the threadpool instead
    of on the event loop.
    """
    request.state.mode = payload.mode

    if payload.mode != "ai":
        # Retrieval mode never touches the chat model, so no slot is needed.
        return service.query(
            question=payload.question,
            mode=payload.mode,
            language=payload.language,
            detail=payload.detail,
            top_k=payload.top_k,
        ).to_dict()

    semaphore = getattr(request.app.state, "ai_semaphore", None)
    if semaphore is None:  # pragma: no cover - lifespan always creates it
        return service.query(
            question=payload.question,
            mode=payload.mode,
            language=payload.language,
            detail=payload.detail,
            top_k=payload.top_k,
        ).to_dict()

    acquired = semaphore.acquire(timeout=AI_QUEUE_TIMEOUT_SECONDS)
    if not acquired:
        raise RagUnavailable(
            "All answer-generation slots are busy. Retry shortly, or use "
            "mode='retrieval' which returns immediately."
        )
    try:
        return service.query(
            question=payload.question,
            mode=payload.mode,
            language=payload.language,
            detail=payload.detail,
            top_k=payload.top_k,
        ).to_dict()
    finally:
        semaphore.release()


def _sse(event: str, data: dict) -> str:
    """Format one server-sent event."""
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


SSE_HEARTBEAT_SECONDS = 10.0


def _with_heartbeat(source: Iterator[str], interval: float = SSE_HEARTBEAT_SECONDS) -> Iterator[str]:
    """Re-emit `source` while sending an SSE comment during silent gaps.

    The first token can take minutes on CPU (model load + prefill), and a
    reverse proxy with a 60 s idle timeout would otherwise cut the connection.
    A comment line (`: keep-alive`) is ignored by every SSE client, so the
    event contract is unchanged.

    The generator is drained on a worker thread; if the client disconnects the
    consumer stops, and the daemon producer finishes its current generation.
    """
    events: "queue.Queue[object]" = queue.Queue()
    finished = object()

    def produce() -> None:
        try:
            for item in source:
                events.put(item)
        except BaseException as exc:  # noqa: BLE001 - re-raised on the consumer side
            events.put(exc)
        finally:
            events.put(finished)

    threading.Thread(target=produce, daemon=True, name="hta-sse-producer").start()

    while True:
        try:
            item = events.get(timeout=interval)
        except queue.Empty:
            yield ": keep-alive\n\n"
            continue
        if item is finished:
            return
        if isinstance(item, BaseException):
            raise item
        yield item  # type: ignore[misc]


@router.post(
    "/stream",
    summary="Ask the assistant and stream the response as Server-Sent Events",
    response_class=StreamingResponse,
    responses={
        200: {
            "content": {"text/event-stream": {}},
            "description": "Event stream: meta, sources, delta*, grounding, done — or error",
        },
        422: {"model": ErrorResponse, "description": "Invalid question, mode or detail level"},
        503: {"model": ErrorResponse, "description": "Ollama unreachable or chat model missing"},
    },
)
def stream(
    payload: QueryRequest,
    request: Request,
    service: RagService = Depends(get_service),
) -> StreamingResponse:
    """Stream a response so a slow CPU generation never times out a client.

    `POST /v1/assistant/query` remains the non-streaming contract; this endpoint
    is additive. Event order:

        meta → sources → (delta*) → grounding → done

    Retrieval mode emits `meta`, `sources`, `done` and never calls the LLM.
    Validation and model availability are checked *before* the body starts, so
    those failures still return a normal JSON error with the documented status.
    """
    request.state.mode = payload.mode
    service.validate_request(payload.question, payload.mode, payload.detail)
    service.ensure_capable(payload.mode)

    def event_source() -> Iterator[str]:
        semaphore = getattr(request.app.state, "ai_semaphore", None)
        acquired = False
        if payload.mode == "ai" and semaphore is not None:
            acquired = semaphore.acquire(timeout=AI_QUEUE_TIMEOUT_SECONDS)
            if not acquired:
                exc = RagUnavailable(
                    "All answer-generation slots are busy. Retry shortly, or use "
                    "mode='retrieval' which returns immediately."
                )
                _, envelope = describe_error(exc, payload.mode)
                yield _sse("error", envelope)
                return
        try:
            for event in service.stream_answer(
                question=payload.question,
                mode=payload.mode,
                language=payload.language,
                detail=payload.detail,
                top_k=payload.top_k,
            ):
                yield _sse(event["event"], event["data"])
        except HtaError as exc:
            # The body has already started; report in-band rather than truncate.
            _, envelope = describe_error(exc, payload.mode)
            yield _sse("error", envelope)
        except Exception:  # pragma: no cover - defensive
            logger.exception("Unhandled error while streaming")
            yield _sse(
                "error",
                {
                    "error": {
                        "code": "internal_error",
                        "message": "The service could not complete the request.",
                        "retryable": False,
                        "mode": payload.mode,
                    }
                },
            )
        finally:
            if acquired:
                semaphore.release()

    return StreamingResponse(
        _with_heartbeat(event_source()),
        media_type="text/event-stream",
        headers=STREAM_HEADERS,
    )

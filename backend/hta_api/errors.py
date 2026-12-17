"""HTTP error mapping.

Every failure is rendered as one envelope:

    {"error": {"code": "...", "message": "...", "retryable": bool, "mode": "..."}}

The mapping table is the contract documented in the Stage 6 plan; ordering
matters because several exceptions are subclasses of one another
(`QuestionTooLongError` < `InvalidQuestionError`, `ChatModelUnavailable` <
`RagUnavailable`), so the most specific type must be tested first.
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from hta_core.errors import (
    ChatModelUnavailable,
    ConfigurationError,
    HtaError,
    IndexIntegrityError,
    InvalidModeError,
    InvalidParameterError,
    InvalidQuestionError,
    LocationsUnavailable,
    MissingDependencyError,
    ProviderUnavailable,
    QuestionTooLongError,
    RagUnavailable,
)

logger = logging.getLogger("hta.api.errors")

# Starlette 1.10 renamed this constant; the old name only raises a warning.
UNPROCESSABLE = getattr(status, "HTTP_422_UNPROCESSABLE_CONTENT", 422)

# (exception type, http status, code, retryable) — most specific first.
_MAP: tuple[tuple[type[BaseException], int, str, bool], ...] = (
    (QuestionTooLongError, UNPROCESSABLE, "question_too_long", False),
    (InvalidQuestionError, UNPROCESSABLE, "invalid_question", False),
    (InvalidModeError, UNPROCESSABLE, "invalid_mode", False),
    (InvalidParameterError, UNPROCESSABLE, "invalid_parameter", False),
    (ChatModelUnavailable, status.HTTP_503_SERVICE_UNAVAILABLE, "chat_model_unavailable", True),
    (LocationsUnavailable, status.HTTP_503_SERVICE_UNAVAILABLE, "locations_unavailable", True),
    (ProviderUnavailable, status.HTTP_503_SERVICE_UNAVAILABLE, "provider_unavailable", True),
    (RagUnavailable, status.HTTP_503_SERVICE_UNAVAILABLE, "rag_unavailable", True),
    (IndexIntegrityError, status.HTTP_500_INTERNAL_SERVER_ERROR, "internal_error", False),
    (ConfigurationError, status.HTTP_500_INTERNAL_SERVER_ERROR, "internal_error", False),
    (MissingDependencyError, status.HTTP_500_INTERNAL_SERVER_ERROR, "internal_error", False),
)


def _envelope(code: str, message: str, retryable: bool, mode: str | None) -> dict[str, Any]:
    return {"error": {"code": code, "message": message, "retryable": retryable, "mode": mode}}


def _mode_of(request: Request) -> str | None:
    return getattr(request.state, "mode", None)


def describe_error(exc: BaseException, mode: str | None = None) -> tuple[int, dict[str, Any]]:
    """Map an exception to `(http_status, envelope)`.

    Shared by the exception handler and by the SSE endpoint, which reports
    errors in-band once the response body has started.
    """
    for exc_type, http_status, code, retryable in _MAP:
        if isinstance(exc, exc_type):
            break
    else:  # pragma: no cover - every HtaError maps
        http_status, code, retryable = 500, "internal_error", False

    message = str(exc)
    if http_status == status.HTTP_500_INTERNAL_SERVER_ERROR:
        # Genuinely unexpected: keep internals in the log, not the response.
        message = "The service could not complete the request."
    return http_status, _envelope(code, message, retryable, mode)


def install_error_handlers(app: FastAPI) -> None:
    """Register the HtaError, validation and catch-all handlers."""

    @app.exception_handler(HtaError)
    async def handle_hta_error(request: Request, exc: HtaError) -> JSONResponse:
        http_status, content = describe_error(exc, _mode_of(request))

        if http_status == status.HTTP_500_INTERNAL_SERVER_ERROR:
            logger.exception("HTA error on %s %s", request.method, request.url.path)
        elif http_status == status.HTTP_503_SERVICE_UNAVAILABLE:
            # Operationally expected (model missing / Ollama down / busy): the
            # message is actionable, so it is preserved; no traceback.
            logger.warning("%s on %s: %s", content["error"]["code"], request.url.path, exc)
        else:
            logger.info("%s on %s: %s", content["error"]["code"], request.url.path, exc)

        headers = {"Retry-After": "30"} if http_status == status.HTTP_503_SERVICE_UNAVAILABLE else None
        return JSONResponse(status_code=http_status, content=content, headers=headers)

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(
        request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        """Keep framework-level 404/405 inside the documented error envelope.

        Without this, FastAPI answers unknown paths with `{"detail": "Not Found"}`,
        which breaks every client that reads `error.code`.
        """
        codes = {
            400: "bad_request",
            401: "unauthorized",
            403: "forbidden",
            404: "not_found",
            405: "method_not_allowed",
            409: "conflict",
            413: "payload_too_large",
        }
        code = codes.get(exc.status_code, "http_error")
        detail = exc.detail if isinstance(exc.detail, str) else "Request failed."
        return JSONResponse(
            status_code=exc.status_code,
            content=_envelope(code, detail, False, _mode_of(request)),
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        errors = exc.errors()
        locations = {str(part) for error in errors for part in error.get("loc", ())}
        if "mode" in locations or "detail" in locations:
            code = "invalid_mode"
        elif "question" in locations:
            code = "invalid_question"
        else:
            code = "validation_error"

        first = errors[0] if errors else {}
        message = first.get("msg") or "Request validation failed."
        location = ".".join(str(part) for part in first.get("loc", ()) if part != "body")
        if location:
            message = f"{location}: {message}"

        return JSONResponse(
            status_code=UNPROCESSABLE,
            content=_envelope(code, message, False, _mode_of(request)),
        )

    @app.exception_handler(Exception)
    async def handle_unexpected(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content=_envelope(
                "internal_error", "The service could not complete the request.", False, _mode_of(request)
            ),
        )

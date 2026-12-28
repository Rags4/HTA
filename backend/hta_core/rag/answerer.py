"""Grounded answer composition via Ollama chat.

Contract (frozen for Stage 1-5):

    compose(question, results, language, detail) -> Answer

The model is only ever given retrieved context plus the user question. If
retrieval returns nothing, no model call is made and the caller gets the same
"could not find" reply the notebook produced.

`Answer.grounded` is deliberately left False here: the trustworthy verdict is
computed by `hta_core.rag.grounding` in the service layer, against the context
that produced this answer.
"""

from __future__ import annotations

import time
from typing import Any, Iterator, Sequence

from ..config import Settings
from ..deps import require_module
from ..errors import ChatModelUnavailable, RagUnavailable
from .prompt import NO_CONTEXT_REPLY, build_prompt
from .types import Answer, Citation, RetrievedChunk


# Availability probes must fail fast; generation keeps Ollama's default timeout
# so a cold model load (up to ~110 s) is never cut off.
PROBE_TIMEOUT_SECONDS = 0.75


class Answerer:
    """Turn retrieved chunks into a cited answer."""

    __slots__ = ("_settings", "_client", "_installed_models", "_probe_client")

    def __init__(self, settings: Settings, client: Any | None = None) -> None:
        self._settings = settings
        self._installed_models: list[str] | None = None
        if client is not None:
            self._client = client
            return
        ollama = require_module("ollama")
        self._client = ollama.Client(host=settings.ollama_host)
        # Short-timeout client for availability probes only; generation keeps
        # the default so a cold model load is never cut off.
        try:
            self._probe_client = ollama.Client(
                host=settings.ollama_host, timeout=PROBE_TIMEOUT_SECONDS
            )
        except Exception:  # pragma: no cover - older client without timeout kwarg
            self._probe_client = None

    @property
    def model(self) -> str:
        return self._settings.chat_model

    # -- availability -----------------------------------------------------
    def probe_model(self, *, refresh: bool = False) -> dict[str, Any]:
        """Return {"available": bool, "model": str, "installed": [names]}.

        Never raises: used by health checks and by `ensure_model`.
        """
        if self._installed_models is None or refresh:
            try:
                client = self._probe_client or self._client
                listing = client.list()
            except Exception as exc:  # noqa: BLE001 - reported, not raised
                return {
                    "available": False,
                    "model": self._settings.chat_model,
                    "installed": [],
                    "error": f"{type(exc).__name__}: {exc}",
                }
            self._installed_models = _extract_model_names(listing)

        installed = self._installed_models or []
        normalised = {_normalise_tag(name) for name in installed}
        available = _normalise_tag(self._settings.chat_model) in normalised
        return {
            "available": available,
            "model": self._settings.chat_model,
            "installed": installed,
        }

    def ensure_model(self) -> None:
        """Fail fast, with an actionable message, when the chat model is absent."""
        info = self.probe_model()
        if info.get("available"):
            return
        installed = info.get("installed") or []
        detail = (
            f"Installed models: {', '.join(installed)}."
            if installed
            else info.get("error", "No models reported by the Ollama server.")
        )
        raise ChatModelUnavailable(
            f"Chat model '{self._settings.chat_model}' is not available on "
            f"{self._settings.ollama_host}. {detail} Retrieval-only mode still works."
        )

    # -- generation -------------------------------------------------------
    def compose(
        self,
        question: str,
        results: Sequence[RetrievedChunk],
        language: str = "en",
        detail: str = "short",
    ) -> Answer:
        """Build an Answer for a question and its retrieved chunks."""
        citations = [
            Citation(
                chunk_id=item.chunk_id,
                unesco_id=item.unesco_id,
                site_name=item.site_name,
                score=item.score,
            )
            for item in results
        ]

        if not results:
            return Answer(
                answer=NO_CONTEXT_REPLY,
                citations=[],
                language=language,
                model=self.model,
                grounded=False,
                latency_ms=0,
            )

        prompt = build_prompt(question, results, language, detail)
        started = time.perf_counter()
        content = self._chat(prompt, max_tokens=self._max_tokens(detail))
        elapsed_ms = int((time.perf_counter() - started) * 1000)

        if not content.strip():
            raise RagUnavailable(
                f"Ollama returned an empty completion from '{self._settings.chat_model}'."
            )

        return Answer(
            answer=content.strip(),
            citations=citations,
            language=language,
            model=self.model,
            grounded=False,
            latency_ms=elapsed_ms,
        )

    # -- streaming --------------------------------------------------------
    def compose_stream(
        self,
        question: str,
        results: Sequence[RetrievedChunk],
        language: str = "en",
        detail: str = "short",
    ) -> Iterator[str]:
        """Yield answer text deltas; the caller concatenates them.

        Used by the SSE endpoint so a slow CPU generation (≈1.9 tok/s) can be
        rendered progressively instead of blocking for minutes. Grounding is
        still computed on the complete text by the service.
        """
        if not results:
            yield NO_CONTEXT_REPLY
            return

        prompt = build_prompt(question, results, language, detail)
        messages = [{"role": "user", "content": prompt}]

        stream = self._open_stream(messages, max_tokens=self._max_tokens(detail))
        try:
            for chunk in stream:
                delta = _extract_content(chunk)
                if delta:
                    yield delta
        except RagUnavailable:
            raise
        except Exception as exc:  # connection dropped mid-generation
            raise _translate_chat_error(exc, self._settings) from exc

    def _max_tokens(self, detail: str) -> int:
        """Output cap for this detail level (bounds generation time)."""
        if (detail or "").strip().lower() == "detailed":
            return self._settings.max_output_tokens_detailed
        return self._settings.max_output_tokens_short

    def warm(self) -> int:
        """Load the chat model with a 1-token generation.

        Returns elapsed milliseconds, or -1 when the warm-up failed. Best-effort
        by design: a failed warm-up must never break API startup.
        """
        started = time.perf_counter()
        try:
            self._chat("Reply with: ok", max_tokens=1)
        except Exception:  # noqa: BLE001 - warm-up is optional
            return -1
        return int((time.perf_counter() - started) * 1000)

    def _open_stream(
        self, messages: list[dict[str, str]], max_tokens: int | None = None
    ) -> Any:
        """Start a streaming completion, tolerating clients without `think`."""
        kwargs: dict[str, Any] = {
            "model": self._settings.chat_model,
            "messages": messages,
            "think": False,
            "stream": True,
        }
        if max_tokens:
            kwargs["options"] = {"num_predict": max_tokens}
        try:
            return self._client.chat(**kwargs)
        except TypeError:
            kwargs.pop("think", None)
            try:
                return self._client.chat(**kwargs)
            except Exception as exc:
                raise _translate_chat_error(exc, self._settings) from exc
        except Exception as exc:
            raise _translate_chat_error(exc, self._settings) from exc

    def _chat(self, prompt: str, max_tokens: int | None = None) -> str:
        messages = [{"role": "user", "content": prompt}]
        kwargs: dict[str, Any] = {
            "model": self._settings.chat_model,
            "messages": messages,
            "think": False,
        }
        if max_tokens:
            kwargs["options"] = {"num_predict": max_tokens}
        try:
            response = self._client.chat(**kwargs)
        except TypeError:
            # Older/newer clients may not accept `think`; the notebook used it
            # to stop qwen3 emitting a reasoning block, so try once without it.
            response = self._chat_without_think(messages, max_tokens)
        except Exception as exc:
            raise _translate_chat_error(exc, self._settings) from exc
        return _extract_content(response)

    def _chat_without_think(
        self, messages: list[dict[str, str]], max_tokens: int | None = None
    ) -> Any:
        kwargs: dict[str, Any] = {
            "model": self._settings.chat_model,
            "messages": messages,
        }
        if max_tokens:
            kwargs["options"] = {"num_predict": max_tokens}
        try:
            return self._client.chat(**kwargs)
        except Exception as exc:
            raise _translate_chat_error(exc, self._settings) from exc


def _normalise_tag(name: str) -> str:
    """'qwen3' -> 'qwen3:latest'; 'qwen3:8b' unchanged."""
    value = (name or "").strip()
    return value if ":" in value else f"{value}:latest"


def _translate_chat_error(exc: Exception, settings: Settings) -> Exception:
    """Map an Ollama 404 (model missing) to ChatModelUnavailable."""
    status = getattr(exc, "status_code", None)
    text = str(exc).lower()
    if status == 404 or "not found" in text or "no such model" in text:
        return ChatModelUnavailable(
            f"Chat model '{settings.chat_model}' is not available on "
            f"{settings.ollama_host}. Retrieval-only mode still works. ({exc})"
        )
    return RagUnavailable(
        f"Chat request to Ollama failed at {settings.ollama_host}. "
        f"Is the server running and is '{settings.chat_model}' pulled? ({exc})"
    )


def _extract_content(response: Any) -> str:
    """Read the assistant message from a typed response or a plain dict."""
    if isinstance(response, dict):
        message = response.get("message") or {}
        return str(message.get("content") or "")
    message = getattr(response, "message", None)
    if message is None:
        return ""
    content = getattr(message, "content", None)
    if content is None and isinstance(message, dict):
        content = message.get("content")
    return str(content or "")


def _extract_model_names(listing: Any) -> list[str]:
    """Normalise `ollama.list()` into a list of model names."""
    raw = listing.get("models") if isinstance(listing, dict) else getattr(listing, "models", None)
    names: list[str] = []
    for item in raw or []:
        if isinstance(item, dict):
            name = item.get("model") or item.get("name")
        else:
            name = getattr(item, "model", None) or getattr(item, "name", None)
        if name:
            names.append(str(name))
    return names

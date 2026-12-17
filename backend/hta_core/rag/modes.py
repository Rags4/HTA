"""Response-mode vocabulary for the HTA assistant.

Two customer-selectable modes share one retrieval engine:

    ResponseMode.AI         -> retrieve, then generate with qwen3:8b
    ResponseMode.RETRIEVAL  -> retrieve and return the original chunks, no LLM

Values are part of the API contract and must stay stable: the frontend selector
sends "ai" or "retrieval" verbatim.
"""

from __future__ import annotations

from enum import Enum

from ..errors import InvalidModeError

DEFAULT_MODE_NAME = "ai"
DEFAULT_DETAIL_NAME = "short"


class ResponseMode(str, Enum):
    """How the retrieved context is turned into a response."""

    AI = "ai"
    RETRIEVAL = "retrieval"

    @classmethod
    def parse(cls, value: object) -> "ResponseMode":
        """Parse a request value. Unknown values fail loudly (422 later)."""
        if value is None:
            return cls(DEFAULT_MODE_NAME)
        if isinstance(value, cls):
            return value
        text = str(value).strip().lower()
        if not text:
            return cls(DEFAULT_MODE_NAME)
        try:
            return cls(text)
        except ValueError as exc:
            allowed = ", ".join(repr(member.value) for member in cls)
            raise InvalidModeError(
                f"Unknown response mode {value!r}. Allowed values: {allowed}."
            ) from exc

    @property
    def uses_llm(self) -> bool:
        """True only for the mode that may call the chat model."""
        return self is ResponseMode.AI


class DetailLevel(str, Enum):
    """Answer length requested by the caller (ignored by retrieval mode)."""

    SHORT = "short"
    DETAILED = "detailed"

    @classmethod
    def parse(cls, value: object) -> "DetailLevel":
        if value is None:
            return cls(DEFAULT_DETAIL_NAME)
        if isinstance(value, cls):
            return value
        text = str(value).strip().lower()
        if not text:
            return cls(DEFAULT_DETAIL_NAME)
        try:
            return cls(text)
        except ValueError as exc:
            allowed = ", ".join(repr(member.value) for member in cls)
            raise InvalidModeError(
                f"Unknown detail level {value!r}. Allowed values: {allowed}."
            ) from exc

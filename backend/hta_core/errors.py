"""Exception hierarchy for the HTA backend.

Every failure the RAG layer can produce is one of these, so callers (a CLI today,
FastAPI later) can map them to HTTP status codes without guessing:

    ConfigurationError   -> 500 (deployment problem, not the caller's fault)
    MissingDependency    -> 500 (environment not provisioned)
    IndexIntegrityError  -> 500 (assets corrupt or mismatched)
    RagUnavailable       -> 503 (Ollama down / model missing -> retryable)
    InvalidQuestion      -> 422 (caller error)
"""

from __future__ import annotations


class HtaError(Exception):
    """Base class for all HTA backend errors."""


class ConfigurationError(HtaError):
    """Configuration is missing or points at a path that does not exist."""


class MissingDependencyError(HtaError):
    """An optional runtime dependency is not installed in this environment."""


class IndexIntegrityError(HtaError):
    """The FAISS index and its mapping are inconsistent or unreadable."""


class RagUnavailable(HtaError):
    """The retrieval/generation backend (Ollama) is unreachable or unhelpful."""


class InvalidQuestionError(HtaError, ValueError):
    """The caller supplied an empty or unusable question."""


class QuestionTooLongError(InvalidQuestionError):
    """The question exceeds the configured character limit."""


class InvalidModeError(HtaError, ValueError):
    """The caller supplied an unknown response mode or detail level."""


class InvalidParameterError(HtaError, ValueError):
    """A query parameter is present but malformed (e.g. a bad bbox)."""


class LocationsUnavailable(HtaError):
    """The heritage-site dataset could not be loaded, so location APIs are down."""


class ProviderUnavailable(HtaError):
    """An external data provider (weather, POIs) failed or is not configured."""


class ChatModelUnavailable(RagUnavailable):
    """The chat model is not installed, so only retrieval mode can be served.

    Distinct from RagUnavailable on purpose: the API can answer 503 with a
    machine-readable code and the UI can disable the "AI answer" option while
    keeping "Retrieved information only" available.
    """

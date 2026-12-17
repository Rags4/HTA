"""Query embedding through Ollama.

Only *query* text is embedded here. The corpus vectors already exist in the
index and are never recomputed or re-uploaded by this service.
"""

from __future__ import annotations

from typing import Any

from ..config import Settings
from ..deps import require_module
from ..errors import RagUnavailable

# /health must never hang on a dead daemon. The probe client uses this short
# timeout; the embedding client keeps Ollama's default so a cold model load
# (up to ~110 s) is never cut off.
PROBE_TIMEOUT_SECONDS = 0.75


class OllamaEmbedder:
    """Thin wrapper over `ollama.embed` with dimension and error checking."""

    __slots__ = ("_settings", "_client", "_probe_client")

    def __init__(self, settings: Settings, client: Any | None = None) -> None:
        self._settings = settings
        self._probe_client = None
        if client is not None:
            self._client = client
            return

        ollama = require_module("ollama")
        try:
            self._client = ollama.Client(host=settings.ollama_host)
        except Exception as exc:  # pragma: no cover - defensive
            raise RagUnavailable(
                f"Could not create an Ollama client for {settings.ollama_host}: {exc}"
            ) from exc

        try:
            self._probe_client = ollama.Client(
                host=settings.ollama_host, timeout=PROBE_TIMEOUT_SECONDS
            )
        except Exception:  # pragma: no cover - older client without timeout kwarg
            self._probe_client = None

    @property
    def model(self) -> str:
        return self._settings.embed_model

    def embed_query(self, text: str) -> Any:
        """Embed one question and return a (1, dim) float32 C-contiguous array."""
        np = require_module("numpy")
        question = (text or "").strip()
        if not question:
            raise ValueError("Cannot embed an empty question.")

        keep_alive = (self._settings.embed_keep_alive or "").strip()
        model = self._settings.embed_model
        try:
            if keep_alive:
                try:
                    response = self._client.embed(
                        model=model, input=question, keep_alive=keep_alive
                    )
                except TypeError:
                    # Older ollama clients may not accept keep_alive on embed.
                    response = self._client.embed(model=model, input=question)
            else:
                response = self._client.embed(model=model, input=question)
        except Exception as exc:
            raise RagUnavailable(
                f"Embedding request to Ollama failed at {self._settings.ollama_host}. "
                f"Is the server running and is '{self._settings.embed_model}' pulled? ({exc})"
            ) from exc

        vectors = _extract_embeddings(response)
        if not vectors:
            raise RagUnavailable(
                f"Ollama returned no embedding for model '{self._settings.embed_model}'."
            )

        vector = np.asarray(vectors[0], dtype=np.float32)
        if vector.ndim != 1:
            raise RagUnavailable(f"Unexpected embedding shape from Ollama: {vector.shape}")
        if vector.shape[0] != self._settings.embedding_dim:
            raise RagUnavailable(
                f"Embedding dimension {vector.shape[0]} does not match the configured "
                f"{self._settings.embedding_dim}. The model and the index disagree."
            )
        if not np.all(np.isfinite(vector)):
            raise RagUnavailable("Ollama returned a non-finite embedding.")

        return np.ascontiguousarray(vector.reshape(1, -1))

    def check(self) -> dict[str, Any]:
        """Lightweight reachability probe used by health checks.

        Ollama reports an untagged pull as `<name>:latest`, so comparing the
        configured name directly against that list produces a false negative for
        a perfectly usable model (configured `bge-m3`, installed `bge-m3:latest`).
        Both sides are normalised before matching; the `models` list itself
        keeps the original names exactly as Ollama reported them.
        """
        try:
            # Short-timeout client: a dead daemon must not stall /health.
            client = self._probe_client or self._client
            listing = client.list()
        except Exception as exc:
            return {"reachable": False, "host": self._settings.ollama_host, "error": str(exc)}
        models = _extract_model_names(listing)
        installed = {_normalise_tag(name) for name in models}
        return {
            "reachable": True,
            "host": self._settings.ollama_host,
            "embed_model_present": (
                _normalise_tag(self._settings.embed_model) in installed if models else None
            ),
            "models": models,
        }


def _extract_embeddings(response: Any) -> list[list[float]]:
    """Read `.embeddings` from either the typed response or a plain dict."""
    if isinstance(response, dict):
        value = response.get("embeddings")
    else:
        value = getattr(response, "embeddings", None)
    return [list(item) for item in value] if value else []


def _normalise_tag(name: str) -> str:
    """'bge-m3' -> 'bge-m3:latest'; 'qwen3:8b' unchanged."""
    value = (name or "").strip()
    return value if ":" in value else f"{value}:latest"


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

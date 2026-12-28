"""GET /health.

Deliberately cheap and honest: it reports what the service can actually do.
`status` is "degraded" when the chat model is unavailable (retrieval still
works) or Ollama is unreachable.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends

from hta_core.rag.service import RagService

from .. import __version__
from ..deps import get_service
from ..schemas import HealthModel

router = APIRouter(tags=["system"])


@router.get(
    "/health",
    response_model=HealthModel,
    summary="Service readiness",
    responses={503: {"description": "Never returned: health always answers 200 with a status field."}},
)
def health(service: RagService = Depends(get_service)) -> dict:
    """Return index statistics, model availability and active limits.

    Declared as a sync endpoint so FastAPI runs it in the threadpool: the Ollama
    probe is a blocking call.
    """
    payload = service.health()
    payload = dict(payload)
    payload["index"] = {k: v for k, v in payload.get("index", {}).items() if not k.endswith("_path")}
    models = payload.get("models", {})
    embed = models.get("embed", {})
    embed_ok = embed.get("reachable") and embed.get("embed_model_present")
    chat_ok = bool(models.get("chat", {}).get("available"))

    return {
        "status": "ok" if (embed_ok and chat_ok) else "degraded",
        "version": __version__,
        **payload,
    }

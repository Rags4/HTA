"""HTA HTTP API (Stage 6-A).

A thin FastAPI layer over the existing `hta_core.rag.RagService`. It adds no
retrieval or generation logic of its own: one shared `IndexStore`, one service,
loaded once during application lifespan.
"""

from __future__ import annotations

__all__ = ["__version__"]

__version__ = "0.1.0"

"""RAG subsystem: retrieve grounded chunks from the existing index and answer.

Public surface:

    from hta_core.rag import RagService
    service = RagService.from_settings()
    service.retrieve("Which Chola temples are in Thanjavur?", top_k=5)
    service.answer("Which Chola temples are in Thanjavur?", language="en")

The index and mapping are opened read-only and are never rewritten.
"""

from __future__ import annotations

from .answerer import Answerer
from .embedder import OllamaEmbedder
from .index_store import IndexStore
from .retriever import Retriever
from .service import RagService
from .types import Answer, Citation, RetrievedChunk

__all__ = [
    "Answer",
    "Answerer",
    "Citation",
    "IndexStore",
    "OllamaEmbedder",
    "RagService",
    "RetrievedChunk",
    "Retriever",
]

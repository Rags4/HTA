"""HTA backend core package.

Read-only domain layer for the Heritage Tourism Assistant. Task 1 scope is the
RAG component only: load the existing FAISS index, retrieve grounded chunks and
compose a cited answer. No HTTP layer yet.
"""

from __future__ import annotations

__all__ = ["__version__"]

__version__ = "0.1.0"

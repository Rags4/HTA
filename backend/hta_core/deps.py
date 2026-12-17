"""Lazy imports for heavy or optional dependencies.

The RAG modules import `faiss`, `numpy` and `ollama` only when they are actually
used. That keeps two things true:

* the package can be imported (and syntax-checked) on a machine where those
  wheels are not installed yet, and
* a missing dependency produces one actionable message instead of an
  ImportError traceback in the middle of a request.
"""

from __future__ import annotations

import importlib
from types import ModuleType

from .errors import MissingDependencyError

_INSTALL_HINTS: dict[str, str] = {
    "faiss": "pip install faiss-cpu==1.16.1",
    "numpy": "pip install numpy==2.4.6",
    "ollama": "pip install ollama==0.6.5",
}


def require_module(name: str) -> ModuleType:
    """Import `name`, or raise MissingDependencyError with an install hint."""
    try:
        return importlib.import_module(name)
    except ImportError as exc:  # pragma: no cover - depends on environment
        hint = _INSTALL_HINTS.get(name, f"pip install {name}")
        raise MissingDependencyError(
            f"Missing dependency '{name}' in this Python environment. "
            f"Install it with: {hint}"
        ) from exc


def module_available(name: str) -> bool:
    """Return True when `name` can be imported, without raising."""
    try:
        importlib.import_module(name)
    except ImportError:
        return False
    return True

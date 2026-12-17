"""`python -m hta_api` — run the API with a single Uvicorn worker.

One worker is deliberate: each worker would load its own 40 MB FAISS index and
~17 MB mapping, and the model host is the real bottleneck. Scale out later with
a shared service or a process manager if needed.
"""

from __future__ import annotations

import logging
import sys

import uvicorn

from .settings import load_api_settings


def main(argv: list[str] | None = None) -> int:
    settings = load_api_settings()
    # Uvicorn configures its own loggers only; without this, application logs
    # (warm-up outcome, health warnings) are silently dropped.
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
    )
    uvicorn.run(
        "hta_api.main:app",
        host=settings.host,
        port=settings.port,
        workers=1,
        log_level="info",
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

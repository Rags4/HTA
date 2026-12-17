"""API-layer settings.

Kept separate from `hta_core.config.Settings` on purpose: the core owns model and
index configuration, the API owns transport concerns (bind address, CORS, docs,
concurrency). Nothing here changes retrieval behaviour.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Mapping

HOST_ENV = "HTA_API_HOST"
PORT_ENV = "HTA_API_PORT"
CORS_ENV = "HTA_CORS_ORIGINS"
DOCS_ENV = "HTA_API_DOCS"
CONCURRENCY_ENV = "HTA_MAX_CONCURRENT_AI"

# The Vite dev server the existing React frontend runs on.
DEFAULT_ORIGINS = ("http://127.0.0.1:5183", "http://localhost:5183")


@dataclass(frozen=True, slots=True)
class ApiSettings:
    """Transport-level configuration."""

    host: str = "127.0.0.1"
    port: int = 8010
    cors_origins: tuple[str, ...] = DEFAULT_ORIGINS
    docs_enabled: bool = True
    max_concurrent_ai: int = 2

    def validate(self) -> "ApiSettings":
        if not 1 <= self.port <= 65535:
            raise ValueError(f"{PORT_ENV} must be a valid port, got {self.port}")
        if not self.cors_origins:
            raise ValueError(f"{CORS_ENV} must list at least one origin")
        if self.max_concurrent_ai < 1:
            raise ValueError(f"{CONCURRENCY_ENV} must be at least 1")
        for origin in self.cors_origins:
            if not origin.startswith(("http://", "https://")):
                raise ValueError(f"{CORS_ENV} entry must be an origin, got {origin!r}")
        return self


def load_api_settings(env: Mapping[str, str] | None = None) -> ApiSettings:
    """Read API settings from the environment (or an explicit mapping)."""
    source = os.environ if env is None else env

    raw_origins = (source.get(CORS_ENV) or "").strip()
    origins = (
        tuple(part.strip() for part in raw_origins.split(",") if part.strip())
        if raw_origins
        else DEFAULT_ORIGINS
    )

    return ApiSettings(
        host=(source.get(HOST_ENV) or "127.0.0.1").strip(),
        port=_as_int(source.get(PORT_ENV), 8010, PORT_ENV),
        cors_origins=origins,
        docs_enabled=_as_bool(source.get(DOCS_ENV), True),
        max_concurrent_ai=_as_int(source.get(CONCURRENCY_ENV), 2, CONCURRENCY_ENV),
    ).validate()


def _as_int(raw: str | None, default: int, name: str) -> int:
    if raw is None or not str(raw).strip():
        return default
    try:
        return int(str(raw).strip())
    except ValueError as exc:
        raise ValueError(f"{name} must be an integer, got {raw!r}") from exc


def _as_bool(raw: str | None, default: bool) -> bool:
    if raw is None or not str(raw).strip():
        return default
    return str(raw).strip().lower() in ("1", "true", "yes", "on")

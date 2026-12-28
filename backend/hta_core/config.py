"""Runtime configuration for the HTA backend.

All values come from environment variables with safe defaults, so the module
works from a plain shell, a `.env` loader (later phase) or a test fixture.

The RAG assets are treated as an immutable input: this module resolves and
validates their paths, and nothing in the backend writes to them.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, replace, field
from urllib.parse import urlsplit
from pathlib import Path
from typing import Mapping

from .errors import ConfigurationError

RAG_DIR_ENV = "HTA_RAG_DIR"
INDEX_ENV = "HTA_FAISS_INDEX"
MAPPING_ENV = "HTA_FAISS_MAPPING"
SITES_ENV = "HTA_SITES_GEOJSON"
HOST_ENV = "OLLAMA_HOST"
EMBED_ENV = "HTA_EMBED_MODEL"
CHAT_ENV = "HTA_CHAT_MODEL"
DIM_ENV = "HTA_EMBEDDING_DIM"
TOP_K_ENV = "HTA_TOP_K"
MAX_QUESTION_ENV = "HTA_MAX_QUESTION_CHARS"
GROUNDING_COVERAGE_ENV = "HTA_GROUNDING_MIN_COVERAGE"
GROUNDING_ENTITY_ENV = "HTA_GROUNDING_MIN_ENTITY_SUPPORT"
GROUNDING_STRICT_ENV = "HTA_GROUNDING_STRICT"
MAX_OUTPUT_SHORT_ENV = "HTA_MAX_OUTPUT_TOKENS_SHORT"
MAX_OUTPUT_DETAILED_ENV = "HTA_MAX_OUTPUT_TOKENS_DETAILED"
EMBED_KEEP_ALIVE_ENV = "HTA_EMBED_KEEP_ALIVE"
WARMUP_ENV = "HTA_WARMUP"
MAX_PER_PROPERTY_ENV = "HTA_MAX_CHUNKS_PER_PROPERTY"
LEXICAL_BOOST_ENV = "HTA_LEXICAL_NAME_BOOST"
WEATHER_ENABLED_ENV = "HTA_WEATHER_ENABLED"
WEATHER_TTL_ENV = "HTA_WEATHER_TTL_SECONDS"
WEATHER_TIMEOUT_ENV = "HTA_WEATHER_TIMEOUT_SECONDS"
WEATHER_BASE_ENV = "HTA_WEATHER_BASE_URL"
OSM_POIS_ENV = "HTA_OSM_POIS"


def _as_bool(raw: str | None, default: bool) -> bool:
    if raw is None or not str(raw).strip():
        return default
    value = str(raw).strip().lower()
    if value in ("0", "false", "no", "off"):
        return False
    return default or value in ("1", "true", "yes", "on")


def _as_float(raw: str | None, default: float, name: str) -> float:
    if raw is None or not str(raw).strip():
        return default
    try:
        return float(str(raw).strip())
    except ValueError as exc:
        raise ConfigurationError(f"{name} must be a number, got {raw!r}") from exc

INDEX_FILENAME = "whc001_faiss.index"
MAPPING_FILENAME = "whc001_faiss_mapping.json"
DEFAULT_RAG_SUBDIR = Path("data") / "processed" / "whc001_rag_documents"


def project_root() -> Path:
    """Repository root, derived from this file's location (backend/hta_core/)."""
    return Path(__file__).resolve().parents[2]


@dataclass(frozen=True, slots=True)
class Settings:
    """Resolved, validated runtime settings."""

    rag_dir: Path
    index_path: Path
    mapping_path: Path
    """UNESCO GeoJSON used by the location APIs (1,273 properties)."""
    sites_geojson_path: Path
    ollama_host: str = "http://127.0.0.1:11434"
    embed_model: str = "bge-m3"
    chat_model: str = "qwen3:8b"
    llm_provider: str = "ollama"
    hosted_url: str = ""
    hosted_key: str = field(default="", repr=False)
    embedding_dim: int = 1024
    default_top_k: int = 5
    # --- Stage 5: dual response modes + grounding -------------------------
    max_question_chars: int = 2000
    grounding_min_coverage: float = 0.55
    grounding_min_entity_support: float = 0.85
    """HTA_GROUNDING_STRICT.

    False = advisory: grounding checks always run and are reported,
    but the answer is never withheld or rewritten and a request never fails
    because of grounding. True (default) = blocking: an ungrounded answer is replaced by
    a safe notice and grounding.status becomes "blocked". See
    hta_core/rag/grounding.py for the full contract.
    """
    grounding_strict: bool = True

    # --- Stage 6-C follow-ups ---------------------------------------------
    # Bounds generation time: at ~1.4-1.9 tokens/s an uncapped "short" answer
    # has run to 450 tokens (~225 s). Short replies use a tighter CPU budget. Both caps
    # bound generation work.
    max_output_tokens_short: int = 128
    max_output_tokens_detailed: int = 384
    """Per-request `keep_alive` for the embedding model.

    The chat model is pinned for 8 h by the Ollama server setting; pinning
    bge-m3 for the same 8 h wastes ~1.2 GB of RAM on a 16 GB machine. An empty
    string means "use the server default".
    """
    embed_keep_alive: str = "15m"
    """Load the chat model in the background at API startup (HTA_WARMUP=true)."""
    warmup_on_start: bool = False
    """At most this many chunks from the same UNESCO property in one result set.

    Without it, `top_k=5` could return five passages of a single site. The
    retriever backfills when the corpus cannot supply enough distinct
    properties, so recall is never reduced below `top_k`.
    """
    max_chunks_per_property: int = 2
    """Promote chunks whose property name the question mentions.

    Fixes exact-name misses where a cosine-only ranking puts the named site
    outside the top-k (e.g. "Ancient City of Polonnaruwa" ranked 15th). Scores
    are unchanged; only the ordering moves.
    """
    lexical_name_boost: bool = True
    neural_rerank: bool = False

    # --- Stage 4.3: weather (Open-Meteo) ----------------------------------
    weather_enabled: bool = True
    weather_ttl_seconds: int = 900
    weather_timeout_seconds: float = 6.0
    weather_base_url: str = "https://api.open-meteo.com/v1/forecast"

    # --- Stage 4.4: OSM POIs ---------------------------------------------
    """Parquet produced by tools/ingest_osm_pois.py; queried by DuckDB."""
    osm_pois_path: Path = Path("data/processed/osm/pois.parquet")

    def validate(self) -> "Settings":
        """Fail fast, with the resolved absolute paths in the message."""
        if not self.index_path.is_file():
            raise ConfigurationError(
                f"FAISS index not found: {self.index_path}. "
                f"Set {INDEX_ENV} or {RAG_DIR_ENV} to the folder holding "
                f"{INDEX_FILENAME}."
            )
        if not self.mapping_path.is_file():
            raise ConfigurationError(
                f"FAISS mapping not found: {self.mapping_path}. "
                f"Set {MAPPING_ENV} or {RAG_DIR_ENV} to the folder holding "
                f"{MAPPING_FILENAME}."
            )
        if self.embedding_dim <= 0:
            raise ConfigurationError(f"{DIM_ENV} must be positive, got {self.embedding_dim}.")
        if self.default_top_k <= 0:
            raise ConfigurationError(f"{TOP_K_ENV} must be positive, got {self.default_top_k}.")
        if self.llm_provider not in {"ollama", "openai"}:
            raise ConfigurationError("HTA_LLM_PROVIDER must be ollama or openai.")
        if self.llm_provider == "openai":
            url = urlsplit(self.hosted_url)
            if (url.scheme != "https" or not url.hostname or url.username is not None
                    or url.query or url.fragment or not self.hosted_key.strip()):
                raise ConfigurationError("Hosted chat needs an HTTPS HTA_LLM_BASE_URL and HTA_LLM_API_KEY.")
        if not self.chat_model.strip():
            raise ConfigurationError(f"{CHAT_ENV} must not be empty.")
        if not self.embed_model.strip():
            raise ConfigurationError(f"{EMBED_ENV} must not be empty.")
        if self.max_question_chars < 32:
            raise ConfigurationError(
                f"{MAX_QUESTION_ENV} must be at least 32, got {self.max_question_chars}."
            )
        for name, value in (
            (GROUNDING_COVERAGE_ENV, self.grounding_min_coverage),
            (GROUNDING_ENTITY_ENV, self.grounding_min_entity_support),
        ):
            if not 0.0 <= value <= 1.0:
                raise ConfigurationError(f"{name} must be between 0 and 1, got {value}.")
        if self.max_output_tokens_short < 32:
            raise ConfigurationError(
                f"{MAX_OUTPUT_SHORT_ENV} must be at least 32, got {self.max_output_tokens_short}."
            )
        if self.max_output_tokens_detailed < self.max_output_tokens_short:
            raise ConfigurationError(
                f"{MAX_OUTPUT_DETAILED_ENV} ({self.max_output_tokens_detailed}) must be >= "
                f"{MAX_OUTPUT_SHORT_ENV} ({self.max_output_tokens_short})."
            )
        if self.max_chunks_per_property < 1:
            raise ConfigurationError(
                f"{MAX_PER_PROPERTY_ENV} must be at least 1, got {self.max_chunks_per_property}."
            )
        if self.weather_ttl_seconds < 0:
            raise ConfigurationError(f"{WEATHER_TTL_ENV} must not be negative.")
        if self.weather_timeout_seconds <= 0:
            raise ConfigurationError(f"{WEATHER_TIMEOUT_ENV} must be positive.")
        if not self.weather_base_url.startswith(("http://", "https://")):
            raise ConfigurationError(f"{WEATHER_BASE_ENV} must be an http(s) URL.")
        return self

    def with_overrides(self, **kwargs: object) -> "Settings":
        """Return a copy with selected fields replaced (used by tests)."""
        return replace(self, **kwargs)  # type: ignore[arg-type]


def load_settings(env: Mapping[str, str] | None = None) -> Settings:
    """Build Settings from the process environment (or an explicit mapping)."""
    source = os.environ if env is None else env
    provider = source.get("HTA_LLM_PROVIDER", "ollama").strip().lower()
    root = project_root()

    raw_dir = (source.get(RAG_DIR_ENV) or "").strip()
    rag_dir = Path(raw_dir).expanduser() if raw_dir else root / DEFAULT_RAG_SUBDIR

    raw_index = (source.get(INDEX_ENV) or "").strip()
    index_path = Path(raw_index).expanduser() if raw_index else rag_dir / INDEX_FILENAME

    raw_mapping = (source.get(MAPPING_ENV) or "").strip()
    mapping_path = (
        Path(raw_mapping).expanduser() if raw_mapping else rag_dir / MAPPING_FILENAME
    )

    raw_sites = (source.get(SITES_ENV) or "").strip()
    sites_path = (
        Path(raw_sites).expanduser()
        if raw_sites
        else root / "data" / "raw" / "whc001.geojson"
    )

    raw_pois = (source.get(OSM_POIS_ENV) or "").strip()
    pois_path = (
        Path(raw_pois).expanduser()
        if raw_pois
        else root / "data" / "processed" / "osm" / "pois.parquet"
    )

    return Settings(
        rag_dir=rag_dir,
        index_path=index_path,
        mapping_path=mapping_path,
        sites_geojson_path=sites_path,
        osm_pois_path=pois_path,
        ollama_host=(source.get(HOST_ENV) or "http://127.0.0.1:11434").strip().rstrip("/"),
        embed_model=(source.get(EMBED_ENV) or "bge-m3").strip(),
        llm_provider=provider,
        hosted_url=source.get("HTA_LLM_BASE_URL", "").strip().rstrip("/"),
        hosted_key=source.get("HTA_LLM_API_KEY", "").strip(),
        chat_model=(source.get(CHAT_ENV) or ("qwen3:8b" if provider == "ollama" else "")).strip(),
        embedding_dim=_as_int(source.get(DIM_ENV), 1024, DIM_ENV),
        default_top_k=_as_int(source.get(TOP_K_ENV), 5, TOP_K_ENV),
        max_question_chars=_as_int(source.get(MAX_QUESTION_ENV), 2000, MAX_QUESTION_ENV),
        grounding_min_coverage=_as_float(
            source.get(GROUNDING_COVERAGE_ENV), 0.55, GROUNDING_COVERAGE_ENV
        ),
        grounding_min_entity_support=_as_float(
            source.get(GROUNDING_ENTITY_ENV), 0.85, GROUNDING_ENTITY_ENV
        ),
        grounding_strict=_as_bool(source.get(GROUNDING_STRICT_ENV), True),
        max_output_tokens_short=_as_int(
            source.get(MAX_OUTPUT_SHORT_ENV), 128, MAX_OUTPUT_SHORT_ENV
        ),
        max_output_tokens_detailed=_as_int(
            source.get(MAX_OUTPUT_DETAILED_ENV), 384, MAX_OUTPUT_DETAILED_ENV
        ),
        embed_keep_alive=(source.get(EMBED_KEEP_ALIVE_ENV) or "15m").strip(),
        warmup_on_start=_as_bool(source.get(WARMUP_ENV), False),
        max_chunks_per_property=_as_int(
            source.get(MAX_PER_PROPERTY_ENV), 2, MAX_PER_PROPERTY_ENV
        ),
        neural_rerank=_as_bool(source.get("HTA_NEURAL_RERANK"), False),
        lexical_name_boost=_as_bool(source.get(LEXICAL_BOOST_ENV), True),
        weather_enabled=_as_bool(source.get(WEATHER_ENABLED_ENV), True),
        weather_ttl_seconds=_as_int(source.get(WEATHER_TTL_ENV), 900, WEATHER_TTL_ENV),
        weather_timeout_seconds=_as_float(
            source.get(WEATHER_TIMEOUT_ENV), 6.0, WEATHER_TIMEOUT_ENV
        ),
        weather_base_url=(
            source.get(WEATHER_BASE_ENV) or "https://api.open-meteo.com/v1/forecast"
        ).strip(),
    )


def _as_int(raw: str | None, default: int, name: str) -> int:
    if raw is None or not str(raw).strip():
        return default
    try:
        return int(str(raw).strip())
    except ValueError as exc:
        raise ConfigurationError(f"{name} must be an integer, got {raw!r}") from exc

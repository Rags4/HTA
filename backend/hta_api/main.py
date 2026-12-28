"""FastAPI application factory.

One application, one `RagService`, one `IndexStore`. The index is loaded once
during lifespan (≈1.2 s warm, ≈18 s cold) and reused by every request.

Run:

    cd backend
    python -m hta_api

or:

    python -m uvicorn hta_api.main:app --host 127.0.0.1 --port 8010 --workers 1
"""

from __future__ import annotations

from collections import deque
import os
import re
import secrets
import time
from fastapi.responses import JSONResponse
import logging
import threading
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool

from hta_core import __version__ as core_version
from hta_core.assets import META, POIS, SITES, verify_file, verify_rag
from hta_core.config import load_settings
from hta_core.locations import load_site_store
from hta_core.locations.poi_store import PoiStore
from hta_core.locations.weather import WeatherProvider
from hta_core.rag.service import RagService

from . import __version__
from .errors import install_error_handlers
from .routers import assistant, health, locations, weather
from .settings import ApiSettings, load_api_settings

logger = logging.getLogger("hta.api")

DESCRIPTION = """
Heritage Tourism Assistant API.

Two response modes share one retrieval engine:

* **ai** — retrieve UNESCO passages, then generate a grounded answer with `qwen3:8b`.
* **retrieval** — return the original retrieved passages and never call the LLM.

Answers in `ai` mode carry a deterministic grounding report. It is a lexical
tripwire (unsupported numbers, unknown names, missing citations), **not** a
guarantee of factual correctness.
"""


def _run_warmup(service: RagService) -> None:
    """Background model warm-up; logs the outcome and never raises."""
    result = service.warmup()
    if result.get("ok"):
        logger.info("Model warm-up finished in %s ms.", result.get("total_ms"))
    else:
        logger.warning("Model warm-up did not complete: %s", result.get("detail"))


def create_app(
    api_settings: ApiSettings | None = None,
    service: RagService | None = None,
    weather_provider: WeatherProvider | None = None,
) -> FastAPI:
    """Build the application.

    `service` is normally None; tests pass a pre-built service to skip the index
    load. The same instance is then shared by every request.
    """
    settings = (api_settings or load_api_settings()).validate()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if service is not None:
            app.state.rag_service = service
            logger.info("Using injected RagService (%s vectors).", service.store.size)
        else:
            logger.info("Loading RAG service (index + mapping)…")
            core = load_settings()
            await run_in_threadpool(verify_rag, core)
            app.state.rag_service = await run_in_threadpool(RagService.from_settings, core)
            logger.info("RAG service ready (%s vectors).", app.state.rag_service.store.size)

        app.state.ai_semaphore = threading.BoundedSemaphore(settings.max_concurrent_ai)

        # Global heritage-site catalogue (1,273 UNESCO properties). A failure
        # here must not stop the assistant from serving, so it is downgraded to
        # a logged warning and /v1/locations answers 503.
        try:
            if service is None:
                await run_in_threadpool(verify_file, SITES, app.state.rag_service.settings.sites_geojson_path)
            app.state.site_store = await run_in_threadpool(
                load_site_store, app.state.rag_service.settings.sites_geojson_path
            )
            logger.info(
                "Heritage-site store ready (%s records).", app.state.site_store.size
            )
        except Exception:  # noqa: BLE001 - degraded, not fatal
            logger.exception(
                "Could not load the heritage-site dataset; /v1/locations will answer 503."
            )
            app.state.site_store = None

        # OSM POI store (DuckDB over Parquet). Optional: the assistant and the
        # site catalogue work without it.
        core_settings = app.state.rag_service.settings
        try:
            if core_settings.osm_pois_path.is_file():
                if service is None:
                    await run_in_threadpool(verify_file, POIS, core_settings.osm_pois_path)
                    await run_in_threadpool(verify_file, META, core_settings.osm_pois_path.with_name("pois.meta.json"))
                app.state.poi_store = PoiStore(core_settings.osm_pois_path)
                logger.info("OSM POI store ready: %s", app.state.poi_store.counts())
            else:
                app.state.poi_store = None
                logger.info(
                    "OSM POI store not built (%s missing); /v1/locations/nearby will answer 503.",
                    core_settings.osm_pois_path,
                )
        except Exception:  # noqa: BLE001 - degraded, not fatal
            logger.exception(
                "Could not open the OSM POI store; /v1/locations/nearby will answer 503."
            )
            app.state.poi_store = None

        # Weather adapter (Open-Meteo). An injected provider wins, which is how
        # tests avoid the network.
        if weather_provider is not None:
            app.state.weather_provider = weather_provider
        elif core_settings.weather_enabled:
            app.state.weather_provider = WeatherProvider(
                base_url=core_settings.weather_base_url,
                timeout=core_settings.weather_timeout_seconds,
                ttl_seconds=float(core_settings.weather_ttl_seconds),
            )
            logger.info("Weather provider ready (Open-Meteo, cache %ss).", core_settings.weather_ttl_seconds)
        else:
            app.state.weather_provider = None
            logger.info("Weather provider disabled (HTA_WEATHER_ENABLED=false).")

        # Optional warm-up: runs in the background so startup is never blocked
        # by a ~110 s model load.
        if app.state.rag_service.settings.warmup_on_start:
            threading.Thread(
                target=_run_warmup,
                args=(app.state.rag_service,),
                daemon=True,
                name="hta-warmup",
            ).start()

        try:
            yield
        finally:
            app.state.rag_service = None
            app.state.ai_semaphore = None
            app.state.site_store = None
            provider = getattr(app.state, "weather_provider", None)
            if provider is not None:
                provider.close()
            app.state.weather_provider = None
            poi_store = getattr(app.state, "poi_store", None)
            if poi_store is not None:
                poi_store.close()
            app.state.poi_store = None
            logger.info("RAG service released.")

    token = os.getenv("RUNPOD_SECRET_HTA_ACCESS_TOKEN") or os.getenv("HTA_ACCESS_TOKEN")
    if token or settings.host not in ("localhost", "127.0.0.1", "::1"):
        if not re.fullmatch("[A-Za-z0-9_-]{43,128}", token or "") or token == os.getenv("HTA_LLM_API_KEY"):
            raise RuntimeError("A separate random 32-byte URL-safe pilot token is required")
        if len(settings.cors_origins) != 1 or not re.fullmatch(
                r"https://[a-z0-9-]+(?:[.][a-z0-9-]+)+", settings.cors_origins[0]):
            raise RuntimeError("One HTTPS pilot origin required")
    app = FastAPI(
        title="HTA — Heritage Tourism Assistant API",
        description=DESCRIPTION,
        version=f"api {__version__} · core {core_version}",
        lifespan=lifespan,
        docs_url="/docs" if settings.docs_enabled and not token else None,
        redoc_url=None,
        openapi_url="/openapi.json" if settings.docs_enabled and not token else None,
    )

    app.state.api_settings = settings
    if token:
        # One shared pilot, one worker. CORS wraps this guard for preflight.
        calls = deque()

        @app.middleware("http")
        async def pilot(request, call_next):
            auth = request.headers.get("authorization", "").encode()
            if not secrets.compare_digest(auth, ("Bearer " + token).encode()):
                return JSONResponse({"detail": "Unauthorized"}, 401, headers={"WWW-Authenticate": "Bearer"})
            now = time.monotonic()
            while calls and now - calls[0] >= 60:
                calls.popleft()
            if len(calls) >= 60:
                return JSONResponse({"detail": "Pilot limit reached"}, 429, headers={"Retry-After": "60"})
            calls.append(now)
            response = await call_next(request)
            response.headers["Cache-Control"] = "private, no-store"
            return response


    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Accept", "Authorization"],
        expose_headers=[],
        max_age=600,
    )

    install_error_handlers(app)

    app.include_router(health.router)
    app.include_router(assistant.router)
    app.include_router(locations.router)
    app.include_router(weather.router)
    return app


app = create_app()

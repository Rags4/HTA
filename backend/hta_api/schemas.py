"""Pydantic models mirroring the Stage 5 response contract.

These exist for validation and OpenAPI documentation. They are configured with
`extra="allow"` so that a future additive field in `QueryResponse.to_dict()`
passes through instead of being silently dropped by the response model.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

ResponseMode = Literal["ai", "retrieval"]
DetailLevel = Literal["short", "detailed"]


class QueryRequest(BaseModel):
    """Body of POST /v1/assistant/query."""

    model_config = ConfigDict(extra="forbid")

    question: str = Field(
        min_length=1,
        description="Natural-language question about heritage sites.",
        examples=["Which temples make up the Great Living Chola Temples?"],
    )
    mode: ResponseMode = Field(
        default="ai",
        description="'ai' generates an answer with qwen3:8b; 'retrieval' returns the original chunks.",
    )
    language: str = Field(default="en", min_length=2, max_length=8, examples=["en", "ta", "hi"])
    detail: DetailLevel = Field(default="short", description="Answer length; ignored in retrieval mode.")
    top_k: int = Field(default=5, ge=1, le=20, description="Passages to retrieve.")


class GroundingModel(BaseModel):
    model_config = ConfigDict(extra="allow")

    status: str
    grounded: bool
    coverage: float
    entity_support: float
    unsupported_numbers: list[str] = Field(default_factory=list)
    invalid_citations: list[int] = Field(default_factory=list)
    cited_sources: list[int] = Field(default_factory=list)
    flags: list[str] = Field(default_factory=list)
    thresholds: dict[str, float] = Field(default_factory=dict)
    withheld: bool = False
    limitations: str | None = None


class AnswerModel(BaseModel):
    model_config = ConfigDict(extra="allow")

    text: str
    grounded: bool
    model: str
    cited_sources: list[int] = Field(default_factory=list)
    withheld: bool = False
    grounding: GroundingModel


class SourceModel(BaseModel):
    model_config = ConfigDict(extra="allow")

    rank: int
    chunk_id: str
    unesco_id: str | None = None
    site_name: str | None = None
    country: str | None = None
    category: str | None = None
    score: float
    score_label: str
    text: str


class QueryResponseModel(BaseModel):
    """Unified envelope; `answer` is null in retrieval mode."""

    model_config = ConfigDict(extra="allow")

    mode: str
    question: str
    language: str
    detail: str
    answer: AnswerModel | None = None
    sources: list[SourceModel] = Field(default_factory=list)
    meta: dict[str, Any] = Field(default_factory=dict)


class ModelsHealthModel(BaseModel):
    model_config = ConfigDict(extra="allow")

    embed: dict[str, Any] = Field(default_factory=dict)
    chat: dict[str, Any] = Field(default_factory=dict)


class HealthModel(BaseModel):
    """GET /health. `status` is "degraded" when the chat model is missing."""

    model_config = ConfigDict(extra="allow")

    status: Literal["ok", "degraded"]
    version: str
    index: dict[str, Any] = Field(default_factory=dict)
    models: ModelsHealthModel
    modes: list[str] = Field(default_factory=list)
    limits: dict[str, Any] = Field(default_factory=dict)
    grounding: dict[str, Any] = Field(default_factory=dict)


class ErrorDetail(BaseModel):
    code: str
    message: str
    retryable: bool = False
    mode: str | None = None


class ErrorResponse(BaseModel):
    """Uniform error envelope for every non-2xx response."""

    error: ErrorDetail


# --------------------------------------------------------------------------
# Locations (Stage 4.2)
# --------------------------------------------------------------------------


class SiteModel(BaseModel):
    """One UNESCO property from the global catalogue."""

    model_config = ConfigDict(extra="allow")

    id: str
    name: str
    country: str | None = None
    countries: list[str] = Field(default_factory=list)
    iso_codes: list[str] = Field(default_factory=list)
    region: str | None = None
    category: str
    lat: float | None = None
    lng: float | None = None
    coordinate_quality: str
    year_inscribed: int | None = None
    in_danger: bool = False
    components_count: int | None = None
    description: str | None = None
    image_url: str | None = None
    source_record_id: str
    unesco_url: str


class SitesMetaModel(BaseModel):
    model_config = ConfigDict(extra="allow")

    records: int
    returned: int
    with_coordinates: int
    without_coordinates: int
    invalid_coordinates: int
    source: str
    licence: str
    attribution: str


class SitesResponse(BaseModel):
    total: int
    count: int
    offset: int
    limit: int
    sites: list[SiteModel] = Field(default_factory=list)
    meta: SitesMetaModel


# --------------------------------------------------------------------------
# Weather (Stage 4.3)
# --------------------------------------------------------------------------


class WeatherCurrentModel(BaseModel):
    model_config = ConfigDict(extra="allow")

    time: str | None = None
    temperature_c: float | None = None
    apparent_c: float | None = None
    humidity_pct: float | None = None
    wind_kmh: float | None = None
    is_day: bool = True
    weather_code: int | None = None
    condition: str
    icon: str


class WeatherHourModel(BaseModel):
    model_config = ConfigDict(extra="allow")

    time: str | None = None
    temperature_c: float | None = None
    precipitation_probability: float | None = None
    weather_code: int | None = None
    condition: str
    icon: str


class WeatherResponse(BaseModel):
    model_config = ConfigDict(extra="allow")

    lat: float
    lng: float
    timezone: str | None = None
    observed_at: str | None = None
    current: WeatherCurrentModel
    hourly: list[WeatherHourModel] = Field(default_factory=list)
    attribution: str
    source: str
    cached: bool


# --------------------------------------------------------------------------
# Nearby POIs (Stage 4.4)
# --------------------------------------------------------------------------


class PoiModel(BaseModel):
    model_config = ConfigDict(extra="allow")

    osm_type: str
    osm_id: int
    name: str | None = None
    category: str
    lat: float
    lng: float
    distance_m: float
    attributes: dict[str, Any] = Field(default_factory=dict)
    source: str
    licence: str
    attribution: str


class CoverageModel(BaseModel):
    """What the POI dataset actually covers — a rectangle, nodes only."""

    model_config = ConfigDict(extra="allow")

    scope: str
    bbox: list[float]
    bbox_order: list[str] = Field(default_factory=list)
    administrative_clip: bool
    osm_types: list[str] = Field(default_factory=list)
    excluded_osm_types: list[str] = Field(default_factory=list)
    source: str
    source_file: str | None = None
    built_at: str | None = None
    note: str


class NearbyResponse(BaseModel):
    model_config = ConfigDict(extra="allow")

    center: dict[str, float]
    radius_m: int
    count: int
    pois: list[PoiModel] = Field(default_factory=list)
    source: str
    licence: str
    attribution: str
    coverage: CoverageModel

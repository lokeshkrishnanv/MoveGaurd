"""Typed service settings (pydantic-settings).

Every variable is documented in `services/api/.env.example`. Values come from the process environment
and, for local development, from `services/api/.env` (read relative to the working directory).
Empty values are ignored so `KEY=` in a `.env` file means "use the default".
"""

from __future__ import annotations

import json
import os
import re
from functools import cached_property
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

from app import __version__

SERVICE_ROOT = Path(__file__).resolve().parents[1]
"""`services/api` (the directory that holds `app/`)."""

DEFAULT_CORE_DATA_DIR = "../../packages/core/data"
"""Relative to SERVICE_ROOT: the shared JSON data written by packages/core."""

API_VERSION = __version__

_ORIGIN_RE = re.compile(r"^https?://(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?)(:\d{1,5})?$")
_RATE_RE = re.compile(r"^\s*(\d{1,7})\s*/\s*(second|minute|hour|day)s?\s*$", re.IGNORECASE)
_WINDOWS = {"second": 1.0, "minute": 60.0, "hour": 3600.0, "day": 86400.0}
_DEV_ORIGINS = ["http://localhost:5174", "http://127.0.0.1:5174"]


class RateLimit(BaseModel):
    """`limit` requests per sliding window of `window_s` seconds."""

    model_config = ConfigDict(frozen=True)

    limit: int = Field(ge=1)
    window_s: float = Field(gt=0)

    @classmethod
    def parse(cls, value: Any) -> RateLimit:
        if isinstance(value, RateLimit):
            return value
        if isinstance(value, dict):
            return cls.model_validate(value)
        match = _RATE_RE.match(str(value))
        if not match:
            raise ValueError('rate limits look like "120/minute" (units: second, minute, hour, day)')
        return cls(limit=int(match.group(1)), window_s=_WINDOWS[match.group(2).lower()])

    def __str__(self) -> str:
        unit = {v: k for k, v in _WINDOWS.items()}.get(self.window_s)
        return f"{self.limit}/{unit}" if unit else f"{self.limit}/{self.window_s:g}s"


class VoiceOption(BaseModel):
    """One allow-listed ElevenLabs voice: provider id + label shown to users."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(pattern=r"^[A-Za-z0-9]{1,64}$")
    label: str = Field(min_length=1, max_length=60)


RateLimitSetting = Annotated[RateLimit, NoDecode]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        env_ignore_empty=True,
        extra="ignore",
        case_sensitive=False,
    )

    # ---- runtime -------------------------------------------------------------------------------
    environment: Literal["development", "test", "staging", "production"] = "development"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    # ---- Firebase (Auth token verification + Firestore through the Admin SDK) -------------------
    firebase_project_id: str | None = Field(default=None, pattern=r"^[a-z0-9-]{4,40}$")
    google_application_credentials: str | None = None
    token_clock_skew_s: int = Field(default=10, ge=0, le=60)
    recent_auth_max_age_s: int = Field(default=600, ge=60, le=3600)

    # ---- HTTP ------------------------------------------------------------------------------------
    allowed_origins: Annotated[list[str], NoDecode] = Field(default_factory=list)
    max_body_bytes: int = Field(default=65_536, ge=1_024, le=10_485_760)
    max_assessment_bytes: int = Field(default=1_572_864, ge=65_536, le=10_485_760)
    gzip_minimum_bytes: int = Field(default=1_024, ge=0)
    trust_proxy_headers: bool | None = None
    trusted_proxy_hops: int = Field(default=1, ge=1, le=5)

    # ---- rate limits (sliding windows) ----------------------------------------------------------
    rate_limit_enabled: bool = True
    rate_limit_user: RateLimitSetting = RateLimit(limit=120, window_s=60)
    rate_limit_assessments: RateLimitSetting = RateLimit(limit=20, window_s=3600)
    rate_limit_tts: RateLimitSetting = RateLimit(limit=60, window_s=60)
    rate_limit_claim: RateLimitSetting = RateLimit(limit=10, window_s=3600)
    rate_limit_passports: RateLimitSetting = RateLimit(limit=20, window_s=86400)
    rate_limit_routine_logs: RateLimitSetting = RateLimit(limit=30, window_s=86400)
    rate_limit_ip: RateLimitSetting = RateLimit(limit=60, window_s=60)
    rate_limit_auth_failures: RateLimitSetting = RateLimit(limit=30, window_s=60)

    # ---- explanations (Gemini) -------------------------------------------------------------------
    gemini_api_key: SecretStr | None = None
    gemini_model: str = Field(default="gemini-3.5-flash-lite", pattern=r"^[A-Za-z0-9._-]{1,80}$")
    gemini_timeout_ms: int = Field(default=12_000, ge=1_000, le=60_000)

    # ---- voice output (ElevenLabs) ---------------------------------------------------------------
    elevenlabs_api_key: SecretStr | None = None
    elevenlabs_model_id: str = Field(default="eleven_flash_v2_5", pattern=r"^[A-Za-z0-9._-]{1,80}$")
    elevenlabs_voices: Annotated[list[VoiceOption], NoDecode] = Field(default_factory=list)
    elevenlabs_output_format: str = Field(default="mp3_44100_128", pattern=r"^mp3_\d{5}_\d{2,3}$")
    elevenlabs_base_url: str = Field(default="https://api.elevenlabs.io", pattern=r"^https://[A-Za-z0-9.-]+$")
    elevenlabs_timeout_s: float = Field(default=15.0, gt=0, le=60)
    tts_cache_entries: int = Field(default=256, ge=0, le=10_000)

    # ---- data and models -------------------------------------------------------------------------
    core_data_dir: Path = Path(DEFAULT_CORE_DATA_DIR)
    risk_model_path: str | None = None

    # ---- product limits --------------------------------------------------------------------------
    passport_max_active: int = Field(default=20, ge=1, le=200)
    passport_max_stored: int = Field(default=50, ge=2, le=500)
    passport_retention_days: int = Field(default=30, ge=1, le=365)

    # ---------------------------------------------------------------------------- validators ----

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def _parse_origins(cls, value: Any) -> list[str]:
        if value is None:
            return []
        items = value.split(",") if isinstance(value, str) else list(value)
        origins: list[str] = []
        for raw in items:
            origin = str(raw).strip().rstrip("/")
            if not origin:
                continue
            if "*" in origin:
                raise ValueError("ALLOWED_ORIGINS must list exact origins; wildcards are not allowed")
            if not _ORIGIN_RE.match(origin):
                raise ValueError("ALLOWED_ORIGINS entries must look like https://app.example.com (no path)")
            if origin not in origins:
                origins.append(origin)
        return origins

    @field_validator("elevenlabs_voices", mode="before")
    @classmethod
    def _parse_voices(cls, value: Any) -> Any:
        if isinstance(value, str):
            try:
                value = json.loads(value)
            except json.JSONDecodeError as exc:
                raise ValueError('ELEVENLABS_VOICES must be JSON like [{"id": "...", "label": "..."}]') from exc
        if value is not None and not isinstance(value, list):
            raise ValueError("ELEVENLABS_VOICES must be a JSON array")
        return value or []

    @field_validator(
        "rate_limit_user",
        "rate_limit_assessments",
        "rate_limit_tts",
        "rate_limit_claim",
        "rate_limit_passports",
        "rate_limit_routine_logs",
        "rate_limit_ip",
        "rate_limit_auth_failures",
        mode="before",
    )
    @classmethod
    def _parse_rate(cls, value: Any) -> RateLimit:
        return RateLimit.parse(value)

    @field_validator("core_data_dir", mode="after")
    @classmethod
    def _resolve_data_dir(cls, value: Path) -> Path:
        return value if value.is_absolute() else (SERVICE_ROOT / value).resolve()

    @model_validator(mode="after")
    def _check_voices_unique(self) -> Settings:
        ids = [v.id for v in self.elevenlabs_voices]
        if len(ids) != len(set(ids)):
            raise ValueError("ELEVENLABS_VOICES contains duplicate voice ids")
        return self

    @model_validator(mode="after")
    def _check_passport_limits(self) -> Settings:
        if self.passport_max_stored <= self.passport_max_active:
            raise ValueError("PASSPORT_MAX_STORED must be larger than PASSPORT_MAX_ACTIVE")
        return self

    # ---------------------------------------------------------------------------- derived -------

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def firebase_configured(self) -> bool:
        return bool(self.firebase_project_id)

    @property
    def gemini_configured(self) -> bool:
        return self.gemini_api_key is not None and bool(self.gemini_api_key.get_secret_value().strip())

    @property
    def tts_configured(self) -> bool:
        key = self.elevenlabs_api_key
        return key is not None and bool(key.get_secret_value().strip()) and bool(self.elevenlabs_voices)

    @cached_property
    def cors_origins(self) -> list[str]:
        """Exact origins allowed by CORS. Development falls back to the local app dev server."""
        if self.allowed_origins:
            return list(self.allowed_origins)
        return list(_DEV_ORIGINS) if self.environment in ("development", "test") else []

    @property
    def trust_proxy(self) -> bool:
        """Honour X-Forwarded-For/-Proto. Default: only on Cloud Run (K_SERVICE is set by the platform,
        and every request reaches the container through Google's front end, which appends the client IP)."""
        if self.trust_proxy_headers is not None:
            return self.trust_proxy_headers
        return bool(os.environ.get("K_SERVICE"))

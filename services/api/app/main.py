"""MoveGuard API application factory.

Run with `uvicorn app.main:app`. The module attribute `app` is created lazily on first access (PEP 562), so
importing this module (for example in tests, which call `create_app(...)` with their own settings and fakes) has
no side effects.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import httpx
from fastapi import FastAPI
from starlette.middleware.cors import CORSMiddleware
from starlette.middleware.gzip import GZipMiddleware

from app import __version__
from app.accounts import AccountAdmin, FirebaseAccountAdmin
from app.auth import FirebaseTokenVerifier, TokenVerifier
from app.config import Settings
from app.container import Container
from app.core_data import CoreData
from app.errors import install_exception_handlers
from app.explain.gemini import ExplanationGenerator
from app.explain.service import Explainer
from app.firebase import assert_no_emulators_in_production
from app.middleware import (
    AccessLogMiddleware,
    BodyLimitMiddleware,
    RequestIdMiddleware,
    SecurityHeadersMiddleware,
    UnhandledErrorMiddleware,
)
from app.observability import configure_logging
from app.ratelimit import RateLimitBackend, RateLimiter
from app.risk.model import RiskModel, load_risk_model
from app.routes import ROUTERS
from app.store.base import Store
from app.timeutil import Clock, utc_now
from app.tts.elevenlabs import TtsService

log = logging.getLogger("moveguard.app")

_FROM_SETTINGS: Any = object()

CORS_METHODS = ["GET", "POST", "PUT", "DELETE"]
CORS_HEADERS = ["Authorization", "Content-Type", "X-Request-ID"]
CORS_EXPOSE = ["Retry-After", "X-Request-ID", "Content-Disposition"]


def _default_store(settings: Settings) -> Store:
    if settings.firebase_configured:
        from app.store.firestore import FirestoreStore

        return FirestoreStore(settings)
    from app.store.firestore import UnconfiguredStore

    return UnconfiguredStore()  # type: ignore[return-value]


def _log_startup(container: Container) -> None:
    settings = container.settings
    log.info(
        "startup",
        extra={
            "event": "startup",
            "version": __version__,
            "environment": settings.environment,
            "configured": {
                "firebase": settings.firebase_configured,
                "explanations": container.explainer.provider,
                "tts": container.tts.provider,
                "riskModel": container.risk_model is not None,
                "coreData": container.core_data.status(),
                "corsOrigins": len(settings.cors_origins),
                "trustProxy": settings.trust_proxy,
                "trustedProxyHops": settings.trusted_proxy_hops,
            },
        },
    )
    if settings.is_production and not settings.allowed_origins:
        log.warning("cors_origins_missing", extra={"event": "cors_origins_missing"})
    if not settings.firebase_configured:
        log.warning("firebase_not_configured", extra={"event": "firebase_not_configured"})


def create_app(
    settings: Settings | None = None,
    *,
    store: Store | None = None,
    verifier: TokenVerifier | None = None,
    accounts: AccountAdmin | None = None,
    rate_limit_backend: RateLimitBackend | None = None,
    risk_model: RiskModel | None = _FROM_SETTINGS,
    explanation_generator: ExplanationGenerator | None = None,
    tts_transport: httpx.BaseTransport | None = None,
    clock: Clock | None = None,
) -> FastAPI:
    settings = settings or Settings()
    configure_logging(settings.log_level)
    assert_no_emulators_in_production(settings)
    core_data = CoreData(settings.core_data_dir)
    container = Container(
        settings=settings,
        store=store if store is not None else _default_store(settings),
        verifier=verifier or FirebaseTokenVerifier(settings),
        accounts=accounts or FirebaseAccountAdmin(settings),
        limiter=RateLimiter(rate_limit_backend, enabled=settings.rate_limit_enabled),
        core_data=core_data,
        risk_model=load_risk_model(settings.risk_model_path) if risk_model is _FROM_SETTINGS else risk_model,
        explainer=Explainer(settings, core_data, explanation_generator),
        tts=TtsService(settings, core_data, transport=tts_transport),
        clock=clock or utc_now,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        _log_startup(container)
        try:
            yield
        finally:
            container.close()

    app = FastAPI(
        title="MoveGuard API",
        version=__version__,
        docs_url=None,  # the API's CSP (default-src 'none') would block an interactive docs page anyway
        redoc_url=None,
        swagger_ui_oauth2_redirect_url=None,
        openapi_url=None if settings.is_production else "/v1/openapi.json",
        redirect_slashes=False,
        lifespan=lifespan,
    )
    app.state.container = container
    install_exception_handlers(app)
    for router in ROUTERS:
        app.include_router(router)

    # Each add_middleware wraps the previous ones, so this list runs innermost → outermost. Effective order for a
    # request: RequestId → SecurityHeaders → AccessLog → CORS → GZip → BodyLimit → UnhandledError → routes.
    app.add_middleware(UnhandledErrorMiddleware)
    app.add_middleware(
        BodyLimitMiddleware,
        default_limit=settings.max_body_bytes,
        route_limits={("POST", "/v1/assessments"): settings.max_assessment_bytes},
    )
    app.add_middleware(
        GZipMiddleware,
        minimum_size=settings.gzip_minimum_bytes,
        exclude_content_types=("text/event-stream", "audio/mpeg"),
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=CORS_METHODS,
        allow_headers=CORS_HEADERS,
        expose_headers=CORS_EXPOSE,
        allow_credentials=False,
        max_age=600,
    )
    app.add_middleware(AccessLogMiddleware)
    app.add_middleware(SecurityHeadersMiddleware, trust_proxy=settings.trust_proxy)
    app.add_middleware(RequestIdMiddleware)
    return app


_app: FastAPI | None = None


def __getattr__(name: str) -> Any:
    if name == "app":
        global _app
        if _app is None:
            _app = create_app()
        return _app
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")

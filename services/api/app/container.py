"""Per-application service container, stored on `app.state.container` and injected with `get_container`.

Tests build an app with `create_app(settings, store=InMemoryStore(), verifier=FakeVerifier(), ...)` and/or use
FastAPI dependency overrides (`require_user`, `get_container`).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING, Any

from starlette.requests import Request

from app.config import Settings
from app.timeutil import Clock

if TYPE_CHECKING:
    from app.accounts import AccountAdmin
    from app.auth import TokenVerifier
    from app.core_data import CoreData
    from app.explain.service import Explainer
    from app.ratelimit import RateLimiter
    from app.risk.model import RiskModel
    from app.store.base import Store
    from app.tts.elevenlabs import TtsService


@dataclass
class Container:
    settings: Settings
    store: Store
    verifier: TokenVerifier
    accounts: AccountAdmin
    limiter: RateLimiter
    core_data: CoreData
    risk_model: RiskModel | None
    explainer: Explainer
    tts: TtsService
    clock: Clock

    def now(self) -> datetime:
        return self.clock()

    def close(self) -> None:
        for resource in (self.tts, self.explainer):
            closer: Any = getattr(resource, "close", None)
            if callable(closer):
                closer()


def get_container(request: Request) -> Container:
    return request.app.state.container

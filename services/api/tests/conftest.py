from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.analysis import baseline, pipeline, replay
from app.config import Settings
from app.explain import templates
from app.main import create_app
from app.planner import planner
from app.risk import heuristic
from app.store import InMemoryStore
from tests import helpers


@pytest.fixture
def parity_fakes(monkeypatch: pytest.MonkeyPatch) -> None:
    """Replace the api-parity stub modules with simple deterministic fakes."""
    monkeypatch.setattr(pipeline, "analyze", helpers.fake_analyze)
    monkeypatch.setattr(heuristic, "score_heuristic", helpers.fake_score)
    monkeypatch.setattr(templates, "build_template_explanation", helpers.fake_template)
    monkeypatch.setattr(baseline, "compare_to_baseline", helpers.fake_compare)
    monkeypatch.setattr(replay, "build_replay", helpers.fake_replay)
    monkeypatch.setattr(planner, "plan_routine", helpers.fake_plan_routine)
    monkeypatch.setattr(planner, "build_assigned_routine", helpers.fake_build_assigned_routine)
    monkeypatch.setattr(planner, "compute_adherence", helpers.fake_compute_adherence)


@pytest.fixture
def data_dir(tmp_path: Path) -> Path:
    directory = tmp_path / "core-data"
    helpers.write_core_data(directory)
    return directory


@pytest.fixture
def make_settings(data_dir: Path) -> Callable[..., Settings]:
    def build(**overrides: Any) -> Settings:
        values: dict[str, Any] = {
            "environment": "test",
            "log_level": "WARNING",
            "firebase_project_id": "demo-moveguard",
            "allowed_origins": "http://localhost:5174",
            "core_data_dir": data_dir,
            "gemini_api_key": None,
            "elevenlabs_api_key": None,
            "risk_model_path": None,
            "trust_proxy_headers": False,
        }
        values.update(overrides)
        return Settings(_env_file=None, **values)

    return build


class Harness:
    def __init__(self, app: FastAPI, store: InMemoryStore, clock: helpers.FakeClock, accounts: helpers.FakeAccounts) -> None:
        self.app = app
        self.store = store
        self.clock = clock
        self.accounts = accounts
        self.client = TestClient(app, raise_server_exceptions=False)


@pytest.fixture
def make_harness(make_settings: Callable[..., Settings]) -> Callable[..., Harness]:
    def build(settings: Settings | None = None, **app_kwargs: Any) -> Harness:
        clock = helpers.FakeClock()
        store = InMemoryStore()
        accounts = helpers.FakeAccounts()
        app = create_app(
            settings or make_settings(),
            store=store,
            verifier=app_kwargs.pop("verifier", helpers.FakeVerifier(clock)),
            accounts=accounts,
            clock=clock,
            **app_kwargs,
        )
        return Harness(app, store, clock, accounts)

    return build


@pytest.fixture
def harness(make_harness: Callable[..., Harness], parity_fakes: None) -> Harness:
    return make_harness()


@pytest.fixture
def client(harness: Harness) -> TestClient:
    return harness.client

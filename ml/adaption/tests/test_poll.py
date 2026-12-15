"""The poller survives transient network errors (the run keeps training server-side) but not auth errors."""
from __future__ import annotations

import types

import httpx
import pytest
from adaption import APIConnectionError, AuthenticationError

from uiprmd_adaption import adaption_client as ac


class FakeRun:
    def __init__(self, status):
        self.status, self.iterations_completed, self.max_iterations = status, 1.0, 2.0
        self.best_win_rate, self.download_available = 0.8, status == "succeeded"

    def model_dump(self, mode="json"):
        return {"id": "r1", "status": self.status, "best_win_rate": self.best_win_rate}


def make_client(outcomes):
    it = iter(outcomes)

    def get(run_id):
        nxt = next(it)
        if isinstance(nxt, Exception):
            raise nxt
        return nxt

    return types.SimpleNamespace(autoscientist=types.SimpleNamespace(get=get))


@pytest.fixture
def no_disk(monkeypatch):
    monkeypatch.setattr(ac, "save_record", lambda record, *a, **k: None)


def test_poll_retries_connection_errors(no_disk):
    req = httpx.Request("GET", "https://example.invalid")
    client = make_client([APIConnectionError(request=req), FakeRun("running"), FakeRun("succeeded")])
    logs = []
    record = ac.poll(client, {"run": {"id": "r1"}}, interval_s=0, max_wait_s=60, log=logs.append)
    assert record["run"]["status"] == "succeeded"
    assert any("poll error (APIConnectionError)" in line for line in logs)


def test_poll_does_not_swallow_auth_errors(no_disk):
    req = httpx.Request("GET", "https://example.invalid")
    err = AuthenticationError("bad key", response=httpx.Response(401, request=req), body=None)
    with pytest.raises(AuthenticationError):
        ac.poll(make_client([err]), {"run": {"id": "r1"}}, interval_s=0, max_wait_s=60, log=lambda s: None)

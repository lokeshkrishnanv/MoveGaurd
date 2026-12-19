"""Security headers, error envelope, body limits (declared and streamed), CORS, no value echo, start-up guards."""

from __future__ import annotations

import asyncio
import json
import logging

import pytest

from app.main import create_app
from app.middleware.body_limit import BodyLimitMiddleware
from app.store import InMemoryStore
from tests.helpers import FakeAccounts, auth, submission

EXPECTED_HEADERS = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
}


def test_security_headers_on_success_and_error(client):
    for response in (client.get("/v1/health"), client.get("/v1/does-not-exist"), client.get("/v1/me")):
        for name, value in EXPECTED_HEADERS.items():
            assert response.headers[name] == value
        assert "permissions-policy" in response.headers
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["x-request-id"]
    assert "strict-transport-security" not in client.get("/v1/health").headers


def test_hsts_only_behind_trusted_https_proxy(make_harness, make_settings, parity_fakes):
    trusted = make_harness(make_settings(trust_proxy_headers=True)).client
    assert "strict-transport-security" in trusted.get("/v1/health", headers={"X-Forwarded-Proto": "https"}).headers
    untrusted = make_harness(make_settings(trust_proxy_headers=False)).client
    assert "strict-transport-security" not in untrusted.get("/v1/health", headers={"X-Forwarded-Proto": "https"}).headers


def test_authenticated_responses_are_not_cacheable(client):
    response = client.get("/v1/exercises", headers=auth("athlete_a"))
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"


def test_unhandled_error_is_generic_envelope_without_stack_trace(harness, caplog):
    def explode() -> None:
        raise RuntimeError("secret-detail-from-internals")

    harness.app.add_api_route("/v1/explode", explode)
    with caplog.at_level(logging.ERROR):
        response = harness.client.get("/v1/explode")
    assert response.status_code == 500
    body = response.json()
    assert body["error"]["code"] == "internal"
    assert body["error"]["requestId"] == response.headers["x-request-id"]
    assert "Traceback" not in response.text and "secret-detail" not in response.text
    assert all("secret-detail" not in record.getMessage() for record in caplog.records)
    assert response.headers["x-content-type-options"] == "nosniff"


def test_not_found_and_method_not_allowed_use_envelope(client):
    assert client.get("/v1/nothing-here").json()["error"]["code"] == "not_found"
    response = client.put("/v1/health")
    assert response.status_code == 405
    assert response.json()["error"]["code"] == "method_not_allowed"


def test_declared_body_over_limit_is_rejected_before_parsing(client):
    response = client.put(
        "/v1/me/profile", content=b"{" + b" " * 70_000 + b"}", headers={**auth("athlete_a"), "content-type": "application/json"}
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "payload_too_large"


def test_assessment_route_allows_larger_bodies_but_still_limits(client):
    body = json.dumps(submission(frames=120)).encode()
    assert 65_536 < len(body) < 1_572_864
    ok = client.post("/v1/assessments", content=body, headers={**auth("athlete_a"), "content-type": "application/json"})
    assert ok.status_code == 201
    too_big = client.post(
        "/v1/assessments", content=b"[" + b"0," * 800_000 + b"0]", headers={**auth("athlete_a"), "content-type": "application/json"}
    )
    assert too_big.status_code == 413


def test_streamed_body_without_length_is_cut_off_while_streaming():
    """Chunked upload with no Content-Length: 413 as soon as the running total passes the limit."""
    consumed = 0
    sent: list[dict] = []

    async def receive() -> dict:
        nonlocal consumed
        consumed += 1
        return {"type": "http.request", "body": b"x" * 1024, "more_body": consumed < 1000}

    async def send(message: dict) -> None:
        sent.append(message)

    async def app(scope, receive_, send_) -> None:  # pragma: no cover - must not be reached
        raise AssertionError("the application must not see an oversized body")

    middleware = BodyLimitMiddleware(app, default_limit=4096, route_limits={})
    scope = {"type": "http", "method": "POST", "path": "/v1/me/profile", "headers": [], "state": {}}
    asyncio.run(middleware(scope, receive, send))
    assert sent[0]["status"] == 413
    assert consumed == 5  # stopped right after crossing 4 KiB, not after reading all 1000 chunks
    assert json.loads(sent[1]["body"])["error"]["code"] == "payload_too_large"


def test_validation_errors_never_echo_submitted_values(client):
    payload = submission()
    payload["protocolVersion"] = "SECRET VALUE!"
    payload["frames"]["landmarks"][1] = [987.654] * 132
    payload["video"]["fpsEstimate"] = "123456"
    response = client.post("/v1/assessments", json=payload, headers=auth("athlete_a"))
    assert response.status_code == 422
    body = response.json()["error"]
    assert body["code"] == "validation_error"
    assert {d["path"] for d in body["details"]} >= {"protocolVersion", "frames.landmarks", "video.fpsEstimate"}
    assert all(set(d) == {"path", "issue"} for d in body["details"])
    assert "SECRET" not in response.text and "987.654" not in response.text and "123456" not in response.text


@pytest.mark.parametrize(
    ("variable", "environment", "k_service"),
    [
        ("FIREBASE_AUTH_EMULATOR_HOST", "production", None),
        ("FIRESTORE_EMULATOR_HOST", "production", None),
        ("FIREBASE_AUTH_EMULATOR_HOST", "staging", "moveguard-api"),  # any Cloud Run service counts as production
    ],
)
def test_refuses_to_start_in_production_with_firebase_emulator_variables(
    make_settings, monkeypatch, variable, environment, k_service
):
    """With FIREBASE_AUTH_EMULATOR_HOST the Admin SDK accepts unsigned, expired tokens with any uid and claims."""
    monkeypatch.setenv(variable, "127.0.0.1:9099")
    if k_service:
        monkeypatch.setenv("K_SERVICE", k_service)
    else:
        monkeypatch.delenv("K_SERVICE", raising=False)
    settings = make_settings(environment=environment, allowed_origins="https://app.example.test")
    with pytest.raises(RuntimeError, match=variable):
        create_app(settings, store=InMemoryStore(), accounts=FakeAccounts())


def test_emulator_variables_are_allowed_for_local_development(make_settings, monkeypatch):
    monkeypatch.setenv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099")
    monkeypatch.delenv("K_SERVICE", raising=False)
    for environment in ("development", "test"):
        create_app(make_settings(environment=environment), store=InMemoryStore(), accounts=FakeAccounts())


def test_cors_allows_only_configured_origins(client):
    preflight = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type"}
    allowed = client.options("/v1/assessments", headers={"Origin": "http://localhost:5174", **preflight})
    assert allowed.headers.get("access-control-allow-origin") == "http://localhost:5174"
    denied = client.options("/v1/assessments", headers={"Origin": "https://evil.example", **preflight})
    assert "access-control-allow-origin" not in denied.headers

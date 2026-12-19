"""Authentication (401/503), roles, recent-auth, Firebase error mapping and rate limiting."""

from __future__ import annotations

import pytest
from firebase_admin import auth as fb_auth
from google.auth.exceptions import DefaultCredentialsError

from app import auth as app_auth
from app.auth import FirebaseTokenVerifier, principal_from_claims
from app.errors import NotConfigured, ServiceUnavailable, Unauthenticated
from tests.helpers import auth, token


def test_missing_malformed_and_invalid_tokens_are_401(client):
    for headers in ({}, {"Authorization": "Basic abc"}, {"Authorization": "Bearer short"}, {"Authorization": f"Bearer {token('nobody')}"}):
        response = client.get("/v1/me", headers=headers)
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "unauthenticated"


def test_firebase_not_configured_returns_503_and_never_bypasses(make_harness, make_settings, parity_fakes):
    settings = make_settings(firebase_project_id=None)
    harness = make_harness(settings, verifier=FirebaseTokenVerifier(settings))
    for method, path in (("get", "/v1/me"), ("get", "/v1/assessments"), ("get", "/v1/clinician/athletes")):
        response = getattr(harness.client, method)(path, headers=auth("athlete_a"))
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "not_configured"
    assert harness.client.get("/v1/capabilities").json()["auth"] == {"configured": False}


def test_me_reflects_verified_claims(client):
    body = client.get("/v1/me", headers=auth("athlete_a")).json()
    assert body == {"uid": "athleteA", "email": "a@example.test", "emailVerified": True, "role": "athlete", "clinicianVerified": False, "profile": None}
    clinician = client.get("/v1/me", headers=auth("clinician_1")).json()
    assert clinician["role"] == "clinician" and clinician["clinicianVerified"] is True


@pytest.mark.parametrize("name", ["athlete_a", "clinician_unverified"])
def test_clinician_endpoints_reject_athletes_and_unverified_clinicians(client, name):
    for method, path, body in (
        ("get", "/v1/clinician/athletes", None),
        ("post", "/v1/shared/claim", {"token": "A" * 43}),
    ):
        response = client.request(method.upper(), path, json=body, headers=auth(name))
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "forbidden"
    assert client.get("/v1/clinician/athletes", headers=auth("clinician_1")).status_code == 200


def test_role_claims_require_both_role_and_verification():
    assert principal_from_claims({"uid": "u1", "clinicianVerified": True}).role == "athlete"
    assert principal_from_claims({"uid": "u1", "clinicianVerified": True}).clinician_verified is False
    unverified = principal_from_claims({"uid": "u1", "role": "clinician", "clinicianVerified": "true"})
    assert unverified.role == "clinician" and not unverified.is_verified_clinician
    with pytest.raises(Unauthenticated):
        principal_from_claims({"email": "x@example.test"})


@pytest.mark.parametrize(
    ("raised", "expected"),
    [
        (fb_auth.ExpiredIdTokenError("expired", None), Unauthenticated),
        (fb_auth.RevokedIdTokenError("revoked"), Unauthenticated),
        (fb_auth.InvalidIdTokenError("bad"), Unauthenticated),
        (fb_auth.UserDisabledError("disabled"), Unauthenticated),
        (ValueError("illegal"), Unauthenticated),
        (fb_auth.CertificateFetchError("certs", None), ServiceUnavailable),
        (DefaultCredentialsError("no adc"), NotConfigured),
    ],
)
def test_firebase_errors_are_mapped(make_settings, monkeypatch, raised, expected):
    seen: dict = {}

    def fake_verify(id_token, app=None, check_revoked=False, clock_skew_seconds=0):
        seen.update(check_revoked=check_revoked, skew=clock_skew_seconds)
        raise raised

    monkeypatch.setattr(app_auth, "get_firebase_app", lambda settings: object())
    monkeypatch.setattr(fb_auth, "verify_id_token", fake_verify)
    with pytest.raises(expected):
        FirebaseTokenVerifier(make_settings()).verify("x" * 40)
    assert seen["check_revoked"] is True and 0 < seen["skew"] <= 60


def test_repeated_auth_failures_are_rate_limited_per_ip(make_harness, make_settings, parity_fakes):
    harness = make_harness(make_settings(rate_limit_auth_failures="3/minute"))
    statuses = [harness.client.get("/v1/me", headers={"Authorization": f"Bearer {token('nobody')}"}).status_code for _ in range(4)]
    assert statuses == [401, 401, 401, 429]
    limited = harness.client.get("/v1/me", headers={"Authorization": f"Bearer {token('nobody')}"})
    assert limited.status_code == 429 and int(limited.headers["retry-after"]) >= 1
    # The budget only ever answers failed verifications: a valid token from the same address still works.
    assert harness.client.get("/v1/me", headers=auth("athlete_a")).status_code == 200


# ---------------------------------------------------------------- client address behind proxies

LB_IP = "34.120.10.20"  # forwarding-rule address of the external load balancer, the same for every request
ATTACKER_IP = "198.51.100.7"
VICTIM_IP = "203.0.113.9"


def via_lb(client_ip: str, headers: dict[str, str] | None = None) -> dict[str, str]:
    """What reaches the container through the load balancer: it appends "<client>,<load balancer>"."""
    return {"X-Forwarded-For": f"{client_ip},{LB_IP}", **(headers or {})}


@pytest.mark.parametrize("hops", [1, 2])
def test_failed_tokens_never_lock_out_valid_tokens(make_harness, make_settings, parity_fakes, hops):
    """With hops 1 behind the load balancer (misconfigured) every client shares the balancer's address; even then
    tokenless requests cannot lock out signed-in users, because valid tokens are verified before any IP budget."""
    harness = make_harness(make_settings(trust_proxy_headers=True, trusted_proxy_hops=hops))
    client, verifier = harness.client, harness.app.state.container.verifier
    for _ in range(30):  # no account, no token: the whole default failure budget
        assert client.get("/v1/me", headers=via_lb(ATTACKER_IP)).status_code == 401
    assert client.get("/v1/me", headers=via_lb(ATTACKER_IP)).status_code == 429

    calls_before = verifier.calls
    for victim_ip, who, path in (
        (VICTIM_IP, "athlete_a", "/v1/me"),
        ("192.0.2.44", "athlete_b", "/v1/assessments"),
        ("2001:db8::77", "clinician_1", "/v1/clinician/athletes"),
        (ATTACKER_IP, "athlete_b", "/v1/me"),  # a neighbour behind the attacker's own NAT address
    ):
        assert client.get(path, headers=via_lb(victim_ip, auth(who))).status_code == 200, (who, hops)
    assert verifier.calls == calls_before + 4


def test_with_two_hops_each_client_behind_the_load_balancer_has_its_own_budget(make_harness, make_settings, parity_fakes):
    harness = make_harness(make_settings(trust_proxy_headers=True, trusted_proxy_hops=2))
    client = harness.client
    for _ in range(30):
        client.get("/v1/me", headers=via_lb(ATTACKER_IP))
    assert client.get("/v1/me", headers=via_lb(ATTACKER_IP)).status_code == 429
    # Another client's failed request is still an ordinary 401: the attacker's budget is theirs alone.
    assert client.get("/v1/me", headers=via_lb(VICTIM_IP)).status_code == 401
    # The public per-IP budget is per visitor too: 61 different visitors in one minute are all served.
    statuses = [client.get("/v1/capabilities", headers=via_lb(f"198.18.0.{i + 1}")).status_code for i in range(61)]
    assert statuses == [200] * 61


def test_client_ip_uses_the_configured_hop_and_falls_back_to_the_nearest_proxy(make_settings, caplog):
    from starlette.requests import Request

    from app import ratelimit

    def ip_for(forwarded: str | None, hops: int) -> str:
        headers = [(b"x-forwarded-for", forwarded.encode())] if forwarded is not None else []
        scope = {"type": "http", "headers": headers, "client": ("10.0.0.1", 1234)}
        return ratelimit.client_ip(Request(scope), make_settings(trust_proxy_headers=True, trusted_proxy_hops=hops))

    # Entries left of the trusted ones were written by the client and are ignored.
    assert ip_for(f"6.6.6.6, {VICTIM_IP}", 1) == VICTIM_IP
    assert ip_for(f"6.6.6.6, {VICTIM_IP}, {LB_IP}", 2) == VICTIM_IP
    # Fewer entries than configured hops: the right-most (nearest proxy) entry, never a client-written one,
    # and a single warning.
    ratelimit._short_chain_warned = False
    with caplog.at_level("WARNING", logger="moveguard.ratelimit"):
        assert ip_for(VICTIM_IP, 2) == VICTIM_IP
        assert ip_for(VICTIM_IP, 2) == VICTIM_IP
    assert [r.getMessage() for r in caplog.records] == ["proxy_chain_shorter_than_configured"]
    # Unusable header: the TCP peer.
    assert ip_for("not-an-ip", 1) == "10.0.0.1"
    assert ip_for(None, 1) == "10.0.0.1"


def test_per_user_rate_limit_returns_429_with_retry_after(make_harness, make_settings, parity_fakes):
    harness = make_harness(make_settings(rate_limit_user="3/minute"))
    statuses = [harness.client.get("/v1/me", headers=auth("athlete_a")).status_code for _ in range(4)]
    assert statuses == [200, 200, 200, 429]
    limited = harness.client.get("/v1/me", headers=auth("athlete_a"))
    assert limited.json()["error"]["code"] == "rate_limited"
    assert 1 <= int(limited.headers["retry-after"]) <= 60
    assert harness.client.get("/v1/me", headers=auth("athlete_b")).status_code == 200  # keyed by uid


def test_public_endpoints_are_rate_limited_per_ip(make_harness, make_settings, parity_fakes):
    harness = make_harness(make_settings(rate_limit_ip="2/minute"))
    statuses = [harness.client.get("/v1/capabilities").status_code for _ in range(3)]
    assert statuses == [200, 200, 429]
    assert harness.client.get("/v1/health").status_code == 200  # health checks are never limited

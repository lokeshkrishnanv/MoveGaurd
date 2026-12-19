"""Rate limits cannot be reset by key churn, IPv6 clients share one budget per /64, and the large assessment body is
parsed off the event loop (finding "rate-limit-evict-and-multiply")."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from app.config import RateLimit
from app.errors import RateLimited
from app.ratelimit import InMemorySlidingWindow, RateLimiter, ip_rate_key
from app.schemas.assessments import AssessmentSubmissionIn
from tests.helpers import auth, submission


def test_distinct_addresses_cannot_evict_a_users_hourly_assessment_budget():
    now = [1_000.0]
    limiter = RateLimiter(clock=lambda: now[0])  # the default backend: 20,000 keys per bucket
    hourly = RateLimit(limit=20, window_s=3600)  # RATE_LIMIT_ASSESSMENTS default
    for _ in range(20):
        limiter.check("assessments", "attackerUid", hourly)
    with pytest.raises(RateLimited):
        limiter.check("assessments", "attackerUid", hourly)

    failures = RateLimit(limit=30, window_s=60)
    for i in range(20_001):  # one failed sign-in from each of 20,001 addresses (each its own /64)
        limiter.ensure_budget("auth_failures", f"2001:db8:{i:x}::/64", failures)
        limiter.record("auth_failures", f"2001:db8:{i:x}::/64", failures)
        now[0] += 0.001
    with pytest.raises(RateLimited):
        limiter.check("assessments", "attackerUid", hourly)


def test_checking_a_budget_never_creates_keys():
    backend = InMemorySlidingWindow()
    limiter = RateLimiter(backend, clock=lambda: 1.0)
    for i in range(100):
        limiter.ensure_budget("auth_failures", f"198.51.100.{i}", RateLimit(limit=3, window_s=60))
    assert backend.key_count("auth_failures") == 0
    limiter.record("auth_failures", "198.51.100.1", RateLimit(limit=3, window_s=60))
    assert backend.key_count("auth_failures") == 1


def test_tokenless_requests_from_many_addresses_do_not_reset_a_users_limit(make_harness, make_settings, parity_fakes):
    # Same code path through the API with the key store scaled from 20,000 to 50 keys per bucket.
    harness = make_harness(
        make_settings(trust_proxy_headers=True, rate_limit_assessments="2/hour"),
        rate_limit_backend=InMemorySlidingWindow(max_keys=50),
    )
    client = harness.client
    statuses = [client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).status_code for _ in range(3)]
    assert statuses == [201, 201, 429]
    for i in range(60):  # cheap tokenless requests from 60 different addresses
        assert client.get("/v1/me", headers={"X-Forwarded-For": f"198.51.100.{i}"}).status_code == 401
    assert client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).status_code == 429


def test_ipv6_clients_share_one_budget_per_64(make_harness, make_settings, parity_fakes):
    harness = make_harness(make_settings(trust_proxy_headers=True, rate_limit_ip="3/minute"))
    client = harness.client
    same_64 = [client.get("/v1/capabilities", headers={"X-Forwarded-For": f"2001:db8:1:2::{i:x}"}).status_code for i in range(4)]
    assert same_64 == [200, 200, 200, 429]
    assert client.get("/v1/capabilities", headers={"X-Forwarded-For": "2001:db8:1:3::1"}).status_code == 200
    assert ip_rate_key("2001:db8:1:2:aaaa:bbbb:cccc:1") == "2001:db8:1:2::/64"
    assert ip_rate_key("::ffff:198.51.100.7") == "198.51.100.7"
    assert ip_rate_key("198.51.100.7") == "198.51.100.7"
    assert ip_rate_key("unknown") == "unknown"


def test_the_assessment_body_is_parsed_off_the_event_loop(harness, monkeypatch):
    seen: dict[str, Any] = {}
    original = AssessmentSubmissionIn.model_validate_json.__func__

    def spy(cls: type[AssessmentSubmissionIn], raw: bytes, *args: Any, **kwargs: Any) -> AssessmentSubmissionIn:
        try:
            asyncio.get_running_loop()
            seen["on_event_loop"] = True
        except RuntimeError:  # a threadpool worker has no running loop
            seen["on_event_loop"] = False
        return original(cls, raw, *args, **kwargs)

    monkeypatch.setattr(AssessmentSubmissionIn, "model_validate_json", classmethod(spy))
    response = harness.client.post("/v1/assessments", json=submission(frames=120), headers=auth("athlete_a"))
    assert response.status_code == 201
    assert seen == {"on_event_loop": False}

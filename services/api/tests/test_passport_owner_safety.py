"""A share cannot be planted in an account by whoever briefly controls it (finding
"passport-survives-account-recovery").

Creating a Risk Passport needs a verified email address (a pre-registered account cannot share) and a recent sign-in
(an old or stolen session cannot share), and the owner can revoke every share at once, for example after
recovering the account. Revoking all needs no recent sign-in because it only removes access.
"""

from __future__ import annotations

from typing import Any

from app.errors import Unauthenticated
from tests import helpers
from tests.helpers import auth, submission

EVERYTHING = {"displayName": True, "activityContexts": True, "experienceLevel": True}
SHARE_ALL = {"scope": "all", "assessmentIds": [], "include": EVERYTHING, "expiresInDays": 90}
VICTIM_UID = "victimUid000000000000000001"
PREHIJACK = "mallory-prehijack-session-token"  # session on an account registered with someone else's address
OWNER = "victim-session-after-password-reset"  # the real owner after recovering the account (same uid)


class Verifier(helpers.FakeVerifier):
    def __init__(self, clock: helpers.FakeClock) -> None:
        super().__init__(clock)
        self.revoked: set[str] = set()

    def verify(self, raw: str) -> dict[str, Any]:
        if raw in self.revoked:
            raise Unauthenticated()
        now = int(self.clock().timestamp())
        if raw == PREHIJACK:
            return {"uid": VICTIM_UID, "email": "victim@example.test", "email_verified": False, "auth_time": now - 60}
        if raw == OWNER:
            return {"uid": VICTIM_UID, "email": "victim@example.test", "email_verified": True, "auth_time": now - 60}
        return super().verify(raw)


def bearer(raw: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {raw}"}


def test_an_account_with_an_unverified_address_cannot_share(make_harness, parity_fakes):
    clock = helpers.FakeClock()
    harness = make_harness(verifier=Verifier(clock))
    response = harness.client.post("/v1/passports", json=SHARE_ALL, headers=bearer(PREHIJACK))
    assert response.status_code == 403 and response.json()["error"]["code"] == "email_verification_required"
    assert harness.store.grants == {}
    # The same account works normally otherwise, and shares once its owner has verified the address.
    assert harness.client.get("/v1/me", headers=bearer(PREHIJACK)).status_code == 200
    assert harness.client.post("/v1/passports", json=SHARE_ALL, headers=bearer(OWNER)).status_code == 201


def test_sharing_needs_a_recent_sign_in(harness):
    stale = harness.client.post("/v1/passports", json=SHARE_ALL, headers=auth("athlete_a_stale"))  # 2-hour-old sign-in
    assert stale.status_code == 401 and stale.json()["error"]["code"] == "reauth_required"
    assert harness.client.post("/v1/passports", json=SHARE_ALL, headers=auth("athlete_a")).status_code == 201


def test_a_stale_sign_in_does_not_use_up_the_daily_share_budget(make_harness, make_settings, parity_fakes):
    # With a budget of one share a day, the refused stale attempt must leave that one share available.
    client = make_harness(make_settings(rate_limit_passports="1/day")).client
    stale = client.post("/v1/passports", json=SHARE_ALL, headers=auth("athlete_a_stale"))
    assert stale.status_code == 401 and stale.json()["error"]["code"] == "reauth_required"
    assert client.post("/v1/passports", json=SHARE_ALL, headers=auth("athlete_a")).status_code == 201
    assert client.post("/v1/passports", json=SHARE_ALL, headers=auth("athlete_a")).status_code == 429


def test_the_owner_can_revoke_every_share_at_once(harness):
    client, store = harness.client, harness.store
    client.post("/v1/assessments", json=submission(), headers=auth("athlete_a"))
    claimed = client.post("/v1/passports", json=SHARE_ALL, headers=auth("athlete_a")).json()
    client.post("/v1/passports", json=SHARE_ALL, headers=auth("athlete_a"))
    assert client.post("/v1/shared/claim", json={"token": claimed["token"]}, headers=auth("clinician_1")).status_code == 200
    base = f"/v1/clinician/athletes/{claimed['id']}"
    assert client.post(f"{base}/notes", json={"text": "Note"}, headers=auth("clinician_1")).status_code == 201

    # A recent sign-in is not needed to remove access.
    response = client.post("/v1/passports/revoke-all", headers=auth("athlete_a_stale"))
    assert response.status_code == 200 and response.json() == {"revoked": 2}
    assert [g["status"] for g in client.get("/v1/passports", headers=auth("athlete_a")).json()["items"]] == ["revoked", "revoked"]
    assert client.get(f"{base}/report", headers=auth("clinician_1")).status_code == 410
    assert store.count_notes(claimed["id"]) == 0
    assert client.post("/v1/shared/claim", json={"token": claimed["token"]}, headers=auth("clinician_2")).status_code == 410
    # Idempotent; other users' shares are untouched.
    assert client.post("/v1/passports/revoke-all", headers=auth("athlete_a")).json() == {"revoked": 0}
    assert client.post("/v1/passports/revoke-all", headers=auth("athlete_b")).json() == {"revoked": 0}

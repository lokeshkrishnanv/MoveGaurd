"""Account deletion removes what a user stored as a clinician and cannot leave orphaned data behind (finding
"deletion-retains-clinician-data").

- A clinician's deletion revokes and unbinds the shares bound to them and deletes their notes; reviews they wrote
  stay with the athlete without any reference to them. Their export lists the notes and reviews they wrote.
- Notes on a revoked share are deleted with the revocation.
- Requests that race the deletion with a still-valid token cannot leave data behind: the deletion sweeps again
  after the sign-in account is gone.
"""

from __future__ import annotations

import json
from typing import Any

from fastapi.testclient import TestClient

from app.main import create_app
from app.store import InMemoryStore
from tests import helpers
from tests.helpers import auth, submission
from tests.test_sharing import PROFILE

NOTE = "Suspected patellofemoral pain; refer to sports medicine."
ALL = {"scope": "all", "assessmentIds": [], "include": {"displayName": True, "activityContexts": False, "experienceLevel": False}, "expiresInDays": 7}
DELETE = {"confirm": "DELETE"}


def share_and_engage(client: TestClient) -> tuple[dict[str, Any], dict[str, Any]]:
    assessment = client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    grant = client.post("/v1/passports", json=ALL, headers=auth("athlete_a")).json()
    assert client.post("/v1/shared/claim", json={"token": grant["token"]}, headers=auth("clinician_1")).status_code == 200
    base = f"/v1/clinician/athletes/{grant['id']}"
    assert client.post(f"{base}/notes", json={"text": NOTE}, headers=auth("clinician_1")).status_code == 201
    review = {"decision": "override", "overrideCategory": "low", "rationale": "Reviewed on a video call."}
    assert client.post(f"{base}/assessments/{assessment['id']}/review", json=review, headers=auth("clinician_1")).status_code == 201
    return assessment, grant


def test_clinician_export_lists_what_they_wrote(harness):
    assessment, grant = share_and_engage(harness.client)
    export = harness.client.get("/v1/me/export", headers=auth("clinician_1")).json()
    assert [(n["grantId"], n["text"]) for n in export["clinicianNotes"]] == [(grant["id"], NOTE)]
    [review] = export["clinicianReviews"]
    assert review["grantId"] == grant["id"] and review["assessmentId"] == assessment["id"]
    assert review["rationale"] == "Reviewed on a video call." and "clinicianUid" not in review
    athlete_export = harness.client.get("/v1/me/export", headers=auth("athlete_a")).json()
    assert athlete_export["clinicianNotes"] == [] and NOTE not in json.dumps(athlete_export)


def test_clinician_deletion_releases_their_shares_and_deletes_their_notes(harness):
    client, store = harness.client, harness.store
    assessment, grant = share_and_engage(client)

    deleted = client.request("DELETE", "/v1/me", json=DELETE, headers=auth("clinician_1"))
    assert deleted.status_code == 200 and deleted.json() == {"deleted": True}
    assert harness.accounts.deleted == ["clinician1"]

    stored = store.get_grant(grant["id"])
    assert stored["clinicianUid"] is None and stored["status"] == "revoked"
    assert store.count_notes(grant["id"]) == 0
    assert "clinician1" not in json.dumps(store.grants) + json.dumps(store.reviews) + json.dumps(store.notes)
    # The review stays part of the athlete's record, with nothing that points to the deleted account.
    view = client.get(f"/v1/assessments/{assessment['id']}", headers=auth("athlete_a")).json()
    assert view["review"]["rationale"] == "Reviewed on a video call."
    listed = client.get("/v1/passports", headers=auth("athlete_a")).json()["items"]
    assert listed[0]["status"] == "revoked" and listed[0]["claimed"] is True


def test_notes_on_a_revoked_grant_are_deleted_with_it(harness):
    client, store = harness.client, harness.store
    _, grant = share_and_engage(client)
    assert client.post(f"/v1/passports/{grant['id']}/revoke", headers=auth("athlete_a")).status_code == 200
    assert client.get(f"/v1/clinician/athletes/{grant['id']}/notes", headers=auth("clinician_1")).status_code == 410
    assert store.list_notes(grant["id"], limit=10) == []


class RacingAccounts:
    """`auth.delete_user` runs between the two deletion passes; a second tab's requests with the same, still valid
    token land exactly then."""

    def __init__(self, race: Any) -> None:
        self.deleted: list[str] = []
        self.race = race

    def delete_user(self, uid: str) -> None:
        self.race()
        self.deleted.append(uid)


def racing_app(make_settings, race_factory):
    clock = helpers.FakeClock()
    store = InMemoryStore()
    holder: dict[str, Any] = {}
    accounts = RacingAccounts(lambda: race_factory(holder["tab"]))
    app = create_app(make_settings(), store=store, verifier=helpers.FakeVerifier(clock), accounts=accounts, clock=clock)
    holder["tab"] = TestClient(app, raise_server_exceptions=False)
    return TestClient(app, raise_server_exceptions=False), store, accounts


def test_requests_racing_an_athletes_deletion_leave_nothing_behind(make_settings, parity_fakes):
    def race(tab: TestClient) -> None:
        assert tab.put("/v1/me/profile", json=PROFILE, headers=auth("athlete_a")).status_code == 200
        assert tab.post("/v1/passports", json=ALL, headers=auth("athlete_a")).status_code == 201

    client, store, accounts = racing_app(make_settings, race)
    client.post("/v1/assessments", json=submission(), headers=auth("athlete_a"))
    response = client.request("DELETE", "/v1/me", json=DELETE, headers=auth("athlete_a"))
    assert response.status_code == 200 and accounts.deleted == ["athleteA"]
    assert store.get_user("athleteA") is None
    assert store.list_grants_for_owner("athleteA", limit=10) == []
    assert store.list_assessments("athleteA", limit=10) == []


def test_a_note_racing_a_clinicians_deletion_is_removed(make_settings, parity_fakes):
    state: dict[str, Any] = {}

    def race(tab: TestClient) -> None:
        # The clinician's other tab passed its checks before the share was released and writes now.
        tab.app.state.container.store.add_note(state["grant"], {"id": "late", "createdAt": "2026-12-15T09:00:00.000Z", "text": "late"})

    client, store, _ = racing_app(make_settings, race)
    _, grant = share_and_engage(client)
    state["grant"] = grant["id"]
    assert client.request("DELETE", "/v1/me", json=DELETE, headers=auth("clinician_1")).status_code == 200
    assert store.count_notes(grant["id"]) == 0


def test_a_share_racing_an_owners_deletion_leaves_no_orphaned_notes(make_settings, parity_fakes):
    state: dict[str, Any] = {}

    def race(tab: TestClient) -> None:
        tab.app.state.container.store.add_note(state["grant"], {"id": "late", "createdAt": "2026-12-15T09:00:00.000Z", "text": "late"})

    client, store, _ = racing_app(make_settings, race)
    _, grant = share_and_engage(client)
    state["grant"] = grant["id"]
    assert client.request("DELETE", "/v1/me", json=DELETE, headers=auth("athlete_a")).status_code == 200
    assert store.get_grant(grant["id"]) is None and store.count_notes(grant["id"]) == 0

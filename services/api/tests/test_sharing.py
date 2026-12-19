"""Risk Passport: create → claim → read → second clinician 403 → revoke → 410, plus clinician tools."""

from __future__ import annotations

import hashlib

from tests.helpers import auth, submission

PROFILE = {
    "displayName": "Sam Runner",
    "activityContexts": ["running"],
    "experienceLevel": "regular",
    "units": "metric",
    "reassessmentIntervalDays": 28,
    "consents": {"termsVersion": "2026-12", "privacyVersion": "2026-12", "acceptedAt": "2026-12-01T10:00:00Z"},
}


def setup_share(client, *, scope="selected", days=7):
    client.put("/v1/me/profile", json=PROFILE, headers=auth("athlete_a"))
    shared = client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    private = client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    body = {
        "scope": scope,
        "assessmentIds": [shared["id"]] if scope == "selected" else [],
        "include": {"displayName": True, "activityContexts": False, "experienceLevel": True},
        "expiresInDays": days,
        "label": "For my physio",
    }
    created = client.post("/v1/passports", json=body, headers=auth("athlete_a"))
    assert created.status_code == 201
    return created.json(), shared, private


def test_full_passport_lifecycle(harness):
    client = harness.client
    grant, shared, private = setup_share(client)
    token = grant["token"]
    assert len(token) == 43 and grant["status"] == "active" and grant["claimed"] is False
    # Only the hash is stored; it doubles as the grant id. The token is never returned again.
    assert grant["id"] == hashlib.sha256(token.encode()).hexdigest()
    assert token not in str(harness.store.grants)
    listed = client.get("/v1/passports", headers=auth("athlete_a")).json()["items"]
    assert len(listed) == 1 and "token" not in listed[0]

    claim = client.post("/v1/shared/claim", json={"token": token}, headers=auth("clinician_1"))
    assert claim.status_code == 200 and claim.json() == {"grantId": grant["id"]}
    assert client.post("/v1/shared/claim", json={"token": token}, headers=auth("clinician_1")).status_code == 200  # idempotent

    athletes = client.get("/v1/clinician/athletes", headers=auth("clinician_1")).json()["items"]
    assert athletes[0]["athleteLabel"] == "Sam Runner" and athletes[0]["assessmentCount"] == 1
    assert athletes[0]["latest"]["id"] == shared["id"]

    report = client.get(f"/v1/clinician/athletes/{grant['id']}/report", headers=auth("clinician_1"))
    assert report.status_code == 200
    data = report.json()
    assert data["subject"] == {"displayName": "Sam Runner", "experienceLevel": "regular"}
    assert [a["id"] for a in data["assessments"]] == [shared["id"]]
    assert data["assessments"][0]["tags"] == [{"id": "knee_valgus", "label": "Knee moving inward", "side": "left"}]
    assert "Not a diagnosis" in data["notice"]
    assert "athleteA" not in report.text and "a@example.test" not in report.text

    base = f"/v1/clinician/athletes/{grant['id']}"
    assert client.get(f"{base}/assessments/{shared['id']}", headers=auth("clinician_1")).status_code == 200
    assert client.get(f"{base}/assessments/{private['id']}", headers=auth("clinician_1")).status_code == 404

    second = client.post("/v1/shared/claim", json={"token": token}, headers=auth("clinician_2"))
    assert second.status_code == 403
    assert client.get(f"{base}/report", headers=auth("clinician_2")).status_code == 403

    owner_view = client.get(f"/v1/passports/{grant['id']}/report", headers=auth("athlete_a")).json()
    assert {k: v for k, v in owner_view.items() if k != "generatedAt"} == {k: v for k, v in data.items() if k != "generatedAt"}
    assert client.get(f"/v1/passports/{grant['id']}/report", headers=auth("athlete_b")).status_code == 404

    revoked = client.post(f"/v1/passports/{grant['id']}/revoke", headers=auth("athlete_a"))
    assert revoked.status_code == 200 and revoked.json()["status"] == "revoked"
    assert client.get(f"{base}/report", headers=auth("clinician_1")).status_code == 410
    assert client.post("/v1/shared/claim", json={"token": token}, headers=auth("clinician_1")).status_code == 410
    assert client.get("/v1/clinician/athletes", headers=auth("clinician_1")).json() == {"items": []}


def test_expired_grant_is_gone(harness):
    grant, _, _ = setup_share(harness.client, days=1)
    harness.clock.advance(days=1, seconds=1)
    response = harness.client.post("/v1/shared/claim", json={"token": grant["token"]}, headers=auth("clinician_1"))
    assert response.status_code == 410 and response.json()["error"]["code"] == "gone"
    assert harness.client.get("/v1/passports", headers=auth("athlete_a")).json()["items"][0]["status"] == "expired"


def test_unknown_token_and_foreign_assessments(client):
    assert client.post("/v1/shared/claim", json={"token": "B" * 43}, headers=auth("clinician_1")).status_code == 404
    assert client.post("/v1/shared/claim", json={"token": "short"}, headers=auth("clinician_1")).status_code == 422
    other = client.post("/v1/assessments", json=submission(), headers=auth("athlete_b")).json()
    body = {"scope": "selected", "assessmentIds": [other["id"]], "include": {"displayName": False, "activityContexts": False, "experienceLevel": False}, "expiresInDays": 7}
    response = client.post("/v1/passports", json=body, headers=auth("athlete_a"))
    assert response.status_code == 422 and response.json()["error"]["details"][0]["path"] == "assessmentIds.0"
    assert client.post(f"/v1/passports/{'0' * 64}/revoke", headers=auth("athlete_a")).status_code == 404


def test_clinician_notes_routine_and_review(harness):
    client = harness.client
    grant, shared, _ = setup_share(client, scope="all")
    client.post("/v1/shared/claim", json={"token": grant["token"]}, headers=auth("clinician_1"))
    base = f"/v1/clinician/athletes/{grant['id']}"

    note = client.post(f"{base}/notes", json={"text": "  Watch the left knee.\nRecheck in 4 weeks. "}, headers=auth("clinician_1"))
    assert note.status_code == 201 and note.json()["text"] == "Watch the left knee.\nRecheck in 4 weeks."
    assert [n["id"] for n in client.get(f"{base}/notes", headers=auth("clinician_1")).json()["items"]] == [note.json()["id"]]
    assert client.post(f"{base}/notes", json={"text": "x" * 2001}, headers=auth("clinician_1")).status_code == 422

    unknown = client.post(f"{base}/routine", json={"exerciseIds": ["nordic_curl"]}, headers=auth("clinician_1"))
    assert unknown.status_code == 422
    plan = client.post(f"{base}/routine", json={"exerciseIds": ["glute_bridge"], "note": "Twice a week."}, headers=auth("clinician_1"))
    assert plan.status_code == 201 and plan.json()["source"] == "clinician"
    current = client.get("/v1/routines/current", headers=auth("athlete_a")).json()
    assert current["id"] == plan.json()["id"] and current["assignedByLabel"] == "Assigned by your physiotherapist"

    missing_category = client.post(f"{base}/assessments/{shared['id']}/review", json={"decision": "override", "rationale": "Looks fine."}, headers=auth("clinician_1"))
    assert missing_category.status_code == 422
    review = client.post(
        f"{base}/assessments/{shared['id']}/review",
        json={"decision": "override", "overrideCategory": "low", "rationale": "Movement looked controlled on video call."},
        headers=auth("clinician_1"),
    )
    assert review.status_code == 201 and review.json()["reviewerLabel"] == "Your physiotherapist"
    assert "clinicianUid" not in review.json()
    athlete_view = client.get(f"/v1/assessments/{shared['id']}", headers=auth("athlete_a")).json()
    assert athlete_view["review"]["overrideCategory"] == "low"
    assert athlete_view["risk"]["category"] == "moderate"  # the original result is never mutated
    assert client.get(f"{base}/report", headers=auth("clinician_1")).json()["reviews"][0]["id"] == review.json()["id"]


def test_reviews_reach_the_athlete_without_internal_fields(harness):
    """The stored review keeps grantId/clinicianUid for the API's own use; no response shows them, and
    firestore.rules deny every direct client read (firebase/tests), so the athlete cannot read the raw document."""
    client = harness.client
    grant, shared, _ = setup_share(client, scope="all")
    client.post("/v1/shared/claim", json={"token": grant["token"]}, headers=auth("clinician_1"))
    created = client.post(
        f"/v1/clinician/athletes/{grant['id']}/assessments/{shared['id']}/review",
        json={"decision": "agree", "rationale": "Looks controlled."},
        headers=auth("clinician_1"),
    )
    assert created.status_code == 201
    stored = harness.store.list_reviews("athleteA", limit=10)
    assert stored and stored[0]["grantId"] == grant["id"] and "clinicianUid" not in stored[0]

    owner_view = client.get(f"/v1/assessments/{shared['id']}", headers=auth("athlete_a")).json()
    export = client.get("/v1/me/export", headers=auth("athlete_a")).json()
    report = client.get(f"/v1/passports/{grant['id']}/report", headers=auth("athlete_a")).json()
    views = [created.json(), owner_view["review"], *export["reviews"], *report["reviews"]]
    assert len(views) == 4
    for review in views:
        assert not {"clinicianUid", "grantId"} & review.keys()
        assert "clinician1" not in str(review)


def test_active_grant_limit(make_harness, make_settings, parity_fakes):
    harness = make_harness(make_settings(passport_max_active=1))
    setup_share(harness.client)
    body = {"scope": "all", "assessmentIds": [], "include": {"displayName": False, "activityContexts": False, "experienceLevel": False}, "expiresInDays": 3}
    response = harness.client.post("/v1/passports", json=body, headers=auth("athlete_a"))
    assert response.status_code == 409 and response.json()["error"]["code"] == "conflict"

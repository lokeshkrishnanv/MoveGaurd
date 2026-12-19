"""The app's cloud client against this API (finding "api-contract-parity"): each request below is sent exactly as
apps/app/src/services/data/cloud/CloudRepository.ts sends it (path, query bounds, body), and each response must carry
the fields the client's response schemas require (apps/app/src/services/api/schemas.ts), so a change on either side
that would make cloud mode fail shows up here.
"""

from __future__ import annotations

import re
import uuid
from typing import Any

from tests.helpers import auth, submission
from tests.test_sharing import PROFILE

# Client constants (CloudRepository.ts, passportContract.ts).
MAX_ASSESSMENT_PAGE = 50
ROUTINE_LOG_PAGE = 200
SHARE_LIST_PAGE_MAX = 50
REPORT_LOG_DAYS = 365
ISO = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$")
TOKEN = re.compile(r"^[A-Za-z0-9_-]{43}$")


def has(doc: dict[str, Any], *keys: str) -> None:
    missing = [k for k in keys if k not in doc]
    assert not missing, f"missing {missing} in {sorted(doc)}"


def test_owner_requests_match_the_cloud_client(harness):
    client = harness.client
    assert client.put("/v1/me/profile", json=PROFILE, headers=auth("athlete_a")).status_code == 200
    records = [client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json() for _ in range(3)]
    for record in records:
        has(record, "id", "clientSessionId", "type", "view", "protocolVersion", "createdAt", "startedAt", "completedAt", "status")
        has(record, "features", "risk", "explanation", "replay", "painReported")
        has(record["explanation"], "source", "summary", "observations", "nextSteps", "disclaimer")

    # listAssessments: limit clamped to 1..50, then nextCursor.
    page = client.get(f"/v1/assessments?limit={MAX_ASSESSMENT_PAGE}", headers=auth("athlete_a"))
    assert page.status_code == 200 and set(page.json()) == {"items", "nextCursor"}
    for item in page.json()["items"]:
        has(item, "id", "type", "view", "createdAt", "status", "risk", "tagIds")
    assert client.get("/v1/assessments?limit=1", headers=auth("athlete_a")).json()["nextCursor"]

    # logRoutine, then listRoutineLogs({days}) and buildOwnReport's listRoutineLogs({days: 365}).
    routine_id = records[0]["routineId"]
    log = {
        "clientLogId": str(uuid.uuid4()),
        "startedAt": "2026-12-15T08:00:00.000Z",
        "completedAt": "2026-12-15T08:06:00.000Z",
        "status": "completed",
        "items": [{"exerciseId": "glute_bridge", "setsCompleted": 2, "skipped": False}],
    }
    created = client.post(f"/v1/routines/{routine_id}/logs", json=log, headers=auth("athlete_a"))
    assert created.status_code == 201
    has(created.json(), "id", "routineId", "clientLogId", "startedAt", "status")
    for days in (60, 29, REPORT_LOG_DAYS):
        logs = client.get(f"/v1/routines/logs?days={days}&limit={ROUTINE_LOG_PAGE}", headers=auth("athlete_a"))
        assert logs.status_code == 200 and set(logs.json()) == {"items", "nextCursor"}
        for entry in logs.json()["items"]:
            has(entry, "id", "routineId", "clientLogId", "startedAt", "status")
    assert client.get(f"/v1/routines/logs?limit={ROUTINE_LOG_PAGE}", headers=auth("athlete_a")).status_code == 200

    adherence = client.get("/v1/adherence?days=28", headers=auth("athlete_a"))
    assert adherence.status_code == 200
    has(adherence.json(), "days", "plannedSessions", "completedSessions", "partialSessions", "streakDays", "byDay")

    # createPassport: exactly passportCreateBody's fields, every include flag explicit.
    body = {
        "scope": "selected",
        "assessmentIds": [records[0]["id"], records[1]["id"]],
        "include": {"displayName": True, "activityContexts": False, "experienceLevel": False, "replay": True, "painReported": False},
        "expiresInDays": 7,
        "label": "Dr Lee, knee",
    }
    grant = client.post("/v1/passports", json=body, headers=auth("athlete_a"))
    assert grant.status_code == 201
    created_grant = grant.json()
    has(created_grant, "id", "createdAt", "expiresAt", "status", "scope", "assessmentIds", "include", "claimed", "token")
    assert TOKEN.match(created_grant["token"]) and created_grant["include"] == body["include"]

    listed = client.get(f"/v1/passports?limit={SHARE_LIST_PAGE_MAX}", headers=auth("athlete_a"))
    assert listed.status_code == 200
    for item in listed.json()["items"]:
        has(item, "id", "createdAt", "expiresAt", "status", "scope", "assessmentIds", "include", "claimed")
        assert "token" not in item and all(isinstance(v, bool) for v in item["include"].values())

    report = client.get(f"/v1/passports/{created_grant['id']}/report", headers=auth("athlete_a")).json()
    has(report, "generatedAt", "subject", "assessments", "progress", "routines", "reviews", "notice")

    revoked = client.post(f"/v1/passports/{created_grant['id']}/revoke", headers=auth("athlete_a")).json()
    assert revoked["status"] == "revoked"
    assert set(client.post("/v1/passports/revoke-all", headers=auth("athlete_a")).json()) == {"revoked"}


def test_clinician_requests_match_the_cloud_client(harness):
    client = harness.client
    record = client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    body = {"scope": "selected", "assessmentIds": [record["id"]], "include": {"displayName": False, "activityContexts": False, "experienceLevel": False}, "expiresInDays": 7}
    grant = client.post("/v1/passports", json=body, headers=auth("athlete_a")).json()
    claim = client.post("/v1/shared/claim", json={"token": grant["token"]}, headers=auth("clinician_1"))
    assert claim.json() == {"grantId": grant["id"]}

    athletes = client.get("/v1/clinician/athletes", headers=auth("clinician_1")).json()["items"]
    has(athletes[0], "grantId", "athleteLabel", "status", "assessmentCount")
    base = f"/v1/clinician/athletes/{grant['id']}"
    has(client.get(f"{base}/report", headers=auth("clinician_1")).json(), "generatedAt", "assessments", "routines", "reviews", "notice")

    # getClinicianAssessment: clinicianAssessmentSchema, never the fields only the owner sees.
    seen = client.get(f"{base}/assessments/{record['id']}", headers=auth("clinician_1")).json()
    has(seen, "id", "type", "view", "createdAt", "status", "features", "risk", "explanation")
    has(seen["features"], "analysisVersion", "metrics", "tracking")
    has(seen["explanation"], "source", "summary", "observations", "disclaimer")
    assert not {"clientSessionId", "startedAt", "completedAt", "replay", "painReported"} & set(seen)

    # reviewAssessment: the body as sent, a complete ClinicianReview back.
    review = client.post(
        f"{base}/assessments/{record['id']}/review",
        json={"decision": "override", "overrideCategory": "low", "rationale": "Controlled on review."},
        headers=auth("clinician_1"),
    )
    assert review.status_code == 201
    has(review.json(), "id", "assessmentId", "createdAt", "decision", "overrideCategory", "rationale", "reviewerLabel")
    assert ISO.match(review.json()["createdAt"])

    # assignRoutine: exercise ids in order and the trimmed note (or none), a RoutinePlan back.
    for payload in ({"exerciseIds": ["single_leg_balance", "glute_bridge"], "note": "Every other day."}, {"exerciseIds": ["glute_bridge"]}):
        plan = client.post(f"{base}/routine", json=payload, headers=auth("clinician_1"))
        assert plan.status_code == 201
        has(plan.json(), "id", "createdAt", "source", "totalSec", "items")
        assert plan.json()["source"] == "clinician"

    note = client.post(f"{base}/notes", json={"text": "Check again in four weeks."}, headers=auth("clinician_1"))
    assert note.status_code == 201 and set(note.json()) == {"id", "createdAt", "text"}
    assert [n["id"] for n in client.get(f"{base}/notes", headers=auth("clinician_1")).json()["items"]] == [note.json()["id"]]

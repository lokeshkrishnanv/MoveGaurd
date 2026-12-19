"""Profile, export, account deletion, baselines, routines, logs and adherence."""

from __future__ import annotations

import uuid

from tests.helpers import auth, submission
from tests.test_sharing import PROFILE


def test_profile_round_trip_and_validation(client):
    saved = client.put("/v1/me/profile", json={**PROFILE, "attribution": {"utm_source": "landing"}}, headers=auth("athlete_a"))
    assert saved.status_code == 200
    assert saved.json()["consents"]["acceptedAt"] == "2026-12-01T10:00:00.000Z"
    assert client.get("/v1/me", headers=auth("athlete_a")).json()["profile"]["displayName"] == "Sam Runner"
    for bad in (
        {**PROFILE, "displayName": "x" * 61},
        {**PROFILE, "activityContexts": ["running", "running"]},
        {**PROFILE, "reassessmentIntervalDays": 3},
        {**PROFILE, "attribution": {"utm_evil": "x"}},
        {**PROFILE, "role": "clinician"},
    ):
        assert client.put("/v1/me/profile", json=bad, headers=auth("athlete_a")).status_code == 422


def test_export_contains_user_data_but_no_tokens(client):
    client.put("/v1/me/profile", json=PROFILE, headers=auth("athlete_a"))
    record = client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    grant = client.post(
        "/v1/passports",
        json={"scope": "all", "assessmentIds": [], "include": {"displayName": True, "activityContexts": True, "experienceLevel": True}, "expiresInDays": 5},
        headers=auth("athlete_a"),
    ).json()
    response = client.get("/v1/me/export", headers=auth("athlete_a"))
    assert response.status_code == 200
    assert response.headers["content-disposition"].startswith("attachment;")
    data = response.json()
    assert data["format"] == "moveguard-export-v1" and data["profile"]["displayName"] == "Sam Runner"
    assert [a["id"] for a in data["assessments"]] == [record["id"]] and "replay" in data["assessments"][0]
    assert data["passports"][0]["id"] == grant["id"] and grant["token"] not in response.text
    assert len(data["routines"]) == 1


def test_delete_account_requires_recent_auth_and_confirmation(harness):
    client = harness.client
    client.put("/v1/me/profile", json=PROFILE, headers=auth("athlete_a"))
    client.post("/v1/assessments", json=submission(), headers=auth("athlete_a"))
    client.post(
        "/v1/passports",
        json={"scope": "all", "assessmentIds": [], "include": {"displayName": True, "activityContexts": False, "experienceLevel": False}, "expiresInDays": 5},
        headers=auth("athlete_a"),
    )
    stale = client.request("DELETE", "/v1/me", json={"confirm": "DELETE"}, headers=auth("athlete_a_stale"))
    assert stale.status_code == 401 and stale.json()["error"]["code"] == "reauth_required"
    for body in ({"confirm": "delete"}, {}, {"confirm": "DELETE", "extra": 1}):
        assert client.request("DELETE", "/v1/me", json=body, headers=auth("athlete_a")).status_code == 422
    assert harness.accounts.deleted == []

    done = client.request("DELETE", "/v1/me", json={"confirm": "DELETE"}, headers=auth("athlete_a"))
    assert done.status_code == 200 and done.json() == {"deleted": True}
    assert harness.accounts.deleted == ["athleteA"]
    assert harness.store.get_user("athleteA") is None and harness.store.list_assessments("athleteA", limit=10) == []
    assert harness.store.list_grants_for_owner("athleteA", limit=10) == []


def test_baselines_rules_and_comparison(harness):
    client = harness.client
    first = client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    retake = client.post("/v1/assessments", json=submission(null_frames=True), headers=auth("athlete_a")).json()
    other = client.post("/v1/assessments", json=submission(), headers=auth("athlete_b")).json()

    assert client.put("/v1/baselines/squat", json={"assessmentId": retake["id"]}, headers=auth("athlete_a")).status_code == 409
    assert client.put("/v1/baselines/running", json={"assessmentId": first["id"]}, headers=auth("athlete_a")).status_code == 422
    assert client.put("/v1/baselines/squat", json={"assessmentId": other["id"]}, headers=auth("athlete_a")).status_code == 404
    assert client.put("/v1/baselines/hopping", json={"assessmentId": first["id"]}, headers=auth("athlete_a")).status_code == 422
    item = client.put("/v1/baselines/squat", json={"assessmentId": first["id"]}, headers=auth("athlete_a")).json()
    assert item == {"type": "squat", "assessmentId": first["id"], "setAt": "2026-12-15T09:00:00.000Z"}

    harness.clock.advance(days=14)
    later = client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    assert later["baselineComparison"]["baselineAssessmentId"] == first["id"]
    assert later["baselineComparison"]["scoreDelta"] == 0
    assert client.delete("/v1/baselines/squat", headers=auth("athlete_a")).status_code == 204
    assert client.get("/v1/baselines", headers=auth("athlete_a")).json() == {"items": []}


def test_routines_logs_and_adherence(client):
    record = client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    plan = client.post("/v1/routines", json={"assessmentId": record["id"]}, headers=auth("athlete_a"))
    assert plan.status_code == 201 and plan.json()["id"] == record["routineId"]
    pained = client.post("/v1/assessments", json=submission(pain=True), headers=auth("athlete_a")).json()
    assert client.post("/v1/routines", json={"assessmentId": pained["id"]}, headers=auth("athlete_a")).status_code == 409

    log = {
        "clientLogId": str(uuid.uuid4()),
        "startedAt": "2026-12-15T08:00:00Z",
        "completedAt": "2026-12-15T08:06:00Z",
        "status": "completed",
        "items": [{"exerciseId": "glute_bridge", "setsCompleted": 2, "skipped": False}],
    }
    url = f"/v1/routines/{record['routineId']}/logs"
    first = client.post(url, json=log, headers=auth("athlete_a"))
    again = client.post(url, json=log, headers=auth("athlete_a"))
    assert (first.status_code, again.status_code) == (201, 200) and first.json() == again.json()
    assert first.json()["routineId"] == record["routineId"]
    bad_item = {**log, "clientLogId": str(uuid.uuid4()), "items": [{"exerciseId": "nordic_curl", "setsCompleted": 1, "skipped": False}]}
    assert client.post(url, json=bad_item, headers=auth("athlete_a")).status_code == 422
    assert client.post("/v1/routines/unknown-routine/logs", json=log, headers=auth("athlete_a")).status_code == 404
    assert client.post(url, json=log, headers=auth("athlete_b")).status_code == 404

    summary = client.get("/v1/adherence?days=7", headers=auth("athlete_a")).json()
    assert summary["days"] == 7 and summary["completedSessions"] == 1
    assert client.get("/v1/adherence?days=0", headers=auth("athlete_a")).status_code == 422


# ------------------------------------------------------------------------------- GET /v1/routines/logs


def _log(started_at: str, status: str = "completed") -> dict:
    return {
        "clientLogId": str(uuid.uuid4()),
        "startedAt": started_at,
        "completedAt": None if status == "skipped" else started_at,
        "status": status,
        "items": [{"exerciseId": "glute_bridge", "setsCompleted": 0 if status == "skipped" else 2, "skipped": status == "skipped"}],
    }


def _seed_logs(client, who: str, started: list[str]) -> list[dict]:
    record = client.post("/v1/assessments", json=submission(), headers=auth(who)).json()
    url = f"/v1/routines/{record['routineId']}/logs"
    out = []
    for when in started:
        response = client.post(url, json=_log(when), headers=auth(who))
        assert response.status_code == 201, response.text
        out.append(response.json())
    return out


def test_routine_logs_are_listed_newest_first_for_the_owner_only(harness):
    client = harness.client
    # The clock is 2026-12-15T09:00Z; one log is a year old.
    mine = _seed_logs(client, "athlete_a", ["2025-12-01T08:00:00Z", "2026-12-10T08:00:00Z", "2026-12-14T18:30:00Z"])
    _seed_logs(client, "athlete_b", ["2026-12-14T07:00:00Z"])

    response = client.get("/v1/routines/logs", headers=auth("athlete_a"))
    assert response.status_code == 200
    data = response.json()
    assert [entry["id"] for entry in data["items"]] == [mine[2]["id"], mine[1]["id"], mine[0]["id"]]
    assert data["nextCursor"] is None
    # Exactly the RoutineLog shape that POST returned, including an unfinished session's null completedAt.
    assert data["items"][0] == mine[2]
    assert set(data["items"][0]) == {"id", "routineId", "clientLogId", "startedAt", "completedAt", "status", "items"}
    assert "athleteB" not in response.text

    other = client.get("/v1/routines/logs", headers=auth("athlete_b")).json()["items"]
    assert len(other) == 1 and other[0]["id"] not in {entry["id"] for entry in mine}
    assert client.get("/v1/routines/logs").status_code == 401


def test_routine_logs_respect_the_day_window(harness):
    client = harness.client
    mine = _seed_logs(client, "athlete_a", ["2025-12-01T08:00:00Z", "2026-12-10T08:00:00Z", "2026-12-14T18:30:00Z"])
    week = client.get("/v1/routines/logs?days=7", headers=auth("athlete_a")).json()["items"]
    assert [entry["id"] for entry in week] == [mine[2]["id"], mine[1]["id"]]
    day = client.get("/v1/routines/logs?days=1", headers=auth("athlete_a")).json()["items"]
    assert [entry["id"] for entry in day] == [mine[2]["id"]]
    year = client.get("/v1/routines/logs?days=365", headers=auth("athlete_a")).json()["items"]
    assert len(year) == 2  # the log from 2025-12-01 started more than 365 days ago


def test_routine_logs_are_paginated_and_bounded(make_harness, make_settings, parity_fakes):
    harness = make_harness(make_settings(rate_limit_enabled=False))
    client = harness.client
    # Two logs share a start time, so the cursor has to break the tie by id without skipping or repeating one.
    started = ["2026-12-01T08:00:00Z", "2026-12-02T08:00:00Z", "2026-12-02T08:00:00Z", "2026-12-03T08:00:00Z", "2026-12-04T08:00:00Z"]
    mine = _seed_logs(client, "athlete_a", started)
    expected = [entry["id"] for entry in sorted(mine, key=lambda e: (e["startedAt"], e["id"]), reverse=True)]

    seen, cursor, pages = [], None, 0
    while True:
        url = "/v1/routines/logs?limit=2" + (f"&cursor={cursor}" if cursor else "")
        page = client.get(url, headers=auth("athlete_a")).json()
        assert len(page["items"]) <= 2
        seen += [entry["id"] for entry in page["items"]]
        pages += 1
        cursor = page["nextCursor"]
        if cursor is None:
            break
    assert seen == expected and pages == 3

    for bad in ("days=0", "days=366", "limit=0", "limit=201", "cursor=not-a-cursor", "days=abc"):
        response = client.get(f"/v1/routines/logs?{bad}", headers=auth("athlete_a"))
        assert response.status_code == 422, bad
        assert response.json()["error"]["code"] == "validation_error"
    # A cursor from another listing cannot reach someone else's logs: it only positions within the caller's own.
    other_page = client.get("/v1/routines/logs?limit=1", headers=auth("athlete_a")).json()
    foreign = client.get(f"/v1/routines/logs?cursor={other_page['nextCursor']}", headers=auth("athlete_b")).json()
    assert foreign == {"items": [], "nextCursor": None}

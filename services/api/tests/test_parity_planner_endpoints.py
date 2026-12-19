"""Cloud-mode endpoints with the real ports: scoring (`app.risk.heuristic`), template explanations
(`app.explain.templates`), the planner, clinician-assigned routines and adherence (`app.planner.planner`).

Only the movement analysis, replay and baseline comparison (another module) are replaced: the analysis returns a
parity fixture's features, so the expected risk is the fixture's. Nothing here answers 503 any more.
"""

from __future__ import annotations

import uuid
from typing import Any

import pytest

from app.analysis import baseline, pipeline, replay
from app.core_data import CoreData
from app.explain.templates import build_template_explanation
from app.planner import planner
from app.risk import data
from app.risk.heuristic import score_heuristic
from tests import helpers
from tests.helpers import auth, submission
from tests.test_parity_risk import CORE_DATA, fixture, fixture_features

NO_SUBJECT = {"displayName": False, "activityContexts": False, "experienceLevel": False}


@pytest.fixture
def ports(make_harness, make_settings, monkeypatch):
    """A harness on the repository's core data whose analysis returns the fixture named in `analysed`."""
    analysed: dict[str, str] = {}

    def analyze(sub: dict[str, Any]) -> dict[str, Any]:
        return fixture_features(analysed.get(sub["clientSessionId"], "squat_valgus_left"))

    monkeypatch.setattr(pipeline, "analyze", analyze)
    monkeypatch.setattr(replay, "build_replay", helpers.fake_replay)
    monkeypatch.setattr(baseline, "compare_to_baseline", helpers.fake_compare)
    data.use_core_data(CoreData(CORE_DATA))
    harness = make_harness(make_settings(core_data_dir=CORE_DATA))
    harness.analysed = analysed
    yield harness
    data.use_core_data(None)


def assess(harness, name: str, *, pain: bool = False) -> dict[str, Any]:
    session = str(uuid.uuid4())
    harness.analysed[session] = name
    response = harness.client.post("/v1/assessments", json=submission(session_id=session, pain=pain), headers=auth("athlete_a"))
    assert response.status_code == 201, response.text
    return response.json()


def log_body(routine: dict[str, Any], started_at: str = "2026-12-15T08:00:00Z") -> dict[str, Any]:
    return {
        "clientLogId": str(uuid.uuid4()),
        "startedAt": started_at,
        "completedAt": started_at,
        "status": "completed",
        "items": [{"exerciseId": routine["items"][-1]["exerciseId"], "setsCompleted": 2, "skipped": False}],
    }


def test_an_assessment_is_scored_explained_and_planned(ports):
    record = assess(ports, "squat_valgus_left")
    features = fixture_features("squat_valgus_left")
    expected_risk = fixture("squat_valgus_left")[0]["risk"]

    risk = record["risk"]
    assert risk == score_heuristic(features)
    for key in ("status", "score", "category"):
        assert risk[key] == expected_risk[key]
    assert record["explanation"] == build_template_explanation(features, risk, False)

    plan = planner.plan_routine(risk["tags"], False, None, ports.clock(), record["id"], record["id"])["plan"]
    assert record["routineId"] == plan["id"]
    current = ports.client.get("/v1/routines/current", headers=auth("athlete_a"))
    assert current.status_code == 200 and current.json() == plan
    assert [item["reason"] for item in plan["items"]][:3] == ["warm_up", "knee_valgus", "asymmetry"]

    again = ports.client.post("/v1/routines", json={"assessmentId": record["id"]}, headers=auth("athlete_a"))
    assert again.status_code == 201 and again.json() == plan  # same seed, same clock


def test_logged_sessions_count_toward_adherence(ports):
    record = assess(ports, "squat_valgus_left")
    routine = ports.client.get("/v1/routines/current", headers=auth("athlete_a")).json()
    url = f"/v1/routines/{record['routineId']}/logs"
    for started in ("2026-12-15T08:00:00Z", "2026-12-14T19:00:00Z", "2026-12-12T07:00:00Z"):
        assert ports.client.post(url, json=log_body(routine, started), headers=auth("athlete_a")).status_code == 201

    response = ports.client.get("/v1/adherence?days=7", headers=auth("athlete_a"))
    assert response.status_code == 200
    summary = response.json()
    assert summary["days"] == 7 and summary["plannedSessions"] == 7
    assert (summary["completedSessions"], summary["partialSessions"], summary["streakDays"]) == (3, 0, 2)
    assert [day["date"] for day in summary["byDay"]] == [f"2026-12-{d:02d}" for d in range(9, 16)]


def test_pain_withholds_the_routine_and_leads_with_a_professional(ports):
    record = assess(ports, "squat_valgus_left", pain=True)
    assert "routineId" not in record
    assert record["explanation"]["nextSteps"][0].startswith("Because you reported pain")
    refused = ports.client.post("/v1/routines", json={"assessmentId": record["id"]}, headers=auth("athlete_a"))
    assert refused.status_code == 409


def test_a_low_confidence_recording_asks_for_a_retake(ports):
    record = assess(ports, "low_confidence_dropouts")
    assert record["status"] == "retake_required" and "routineId" not in record
    assert record["risk"]["retakeReasons"] == ["low_confidence"] and "score" not in record["risk"]
    assert record["explanation"]["summary"].startswith("We could not produce a reliable result from this squat recording.")


def test_a_clinician_assigns_a_routine_and_the_report_shows_adherence(ports):
    client = ports.client
    record = assess(ports, "squat_clean")
    body = {"scope": "selected", "assessmentIds": [record["id"]], "include": NO_SUBJECT, "expiresInDays": 7}
    grant = client.post("/v1/passports", json=body, headers=auth("athlete_a")).json()
    assert client.post("/v1/shared/claim", json={"token": grant["token"]}, headers=auth("clinician_1")).status_code == 200
    base = f"/v1/clinician/athletes/{grant['id']}"

    body = {"exerciseIds": ["single_leg_balance", "glute_bridge"], "note": " Slow and steady. "}
    assigned = client.post(f"{base}/routine", json=body, headers=auth("clinician_1"))
    assert assigned.status_code == 201, assigned.text
    plan = assigned.json()
    expected = planner.build_assigned_routine(["single_leg_balance", "glute_bridge"], "Slow and steady.", ports.clock())
    set_by_the_service = ("id", "assignedByLabel")
    assert {k: v for k, v in plan.items() if k not in set_by_the_service} == {
        k: v for k, v in expected.items() if k not in set_by_the_service
    }
    assert plan["source"] == "clinician" and plan["totalSec"] == plan["targetSec"] == 105 + 100

    current = client.get("/v1/routines/current", headers=auth("athlete_a")).json()
    assert current["id"] == plan["id"]
    assert client.post(f"/v1/routines/{plan['id']}/logs", json=log_body(current), headers=auth("athlete_a")).status_code == 201
    report = client.get(f"{base}/report", headers=auth("clinician_1"))
    assert report.status_code == 200 and report.json()["routines"]["adherence28d"] == round(1 / 28, 2)

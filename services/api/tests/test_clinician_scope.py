"""A clinician sees only what the athlete shared (finding "clinician-out-of-scope-baseline-leak").

`GET /v1/clinician/athletes/{grant}/assessments/{id}` returns a projection of the shared record: no `routineId`,
and the baseline comparison only when its baseline assessment is shared under the same grant. Otherwise the
comparison would reveal an unshared assessment's id, date, measurements and (through `scoreDelta`) its score.

`compare_like_core` transcribes packages/core/src/analysis/baseline.ts (the contract the api-parity port
implements); measurements and scores depend on the submission so a leak would be attributable.
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from app.analysis import baseline, pipeline
from app.risk import heuristic
from tests import helpers
from tests.helpers import auth, submission

NO_SUBJECT = {"displayName": False, "activityContexts": False, "experienceLevel": False}


def compare_like_core(
    current: dict[str, Any], current_score: int | None, reference: dict[str, Any], thresholds: dict[str, Any] | None = None
) -> dict[str, Any]:
    out: dict[str, Any] = {"baselineAssessmentId": reference["assessmentId"], "baselineDate": reference["date"], "items": []}
    previous = {(m["id"], m.get("side")): m for m in reference["features"]["metrics"]}
    for metric in current["metrics"]:
        prev = previous.get((metric["id"], metric.get("side")))
        if metric.get("value") is None or prev is None or prev.get("value") is None:
            continue
        item = {"metricId": metric["id"], "unit": metric["unit"], "baseline": prev["value"], "current": metric["value"]}
        item.update({"delta": metric["value"] - prev["value"], "direction": "stable"})
        if metric.get("side"):
            item["side"] = metric["side"]
        out["items"].append(item)
    if current_score is not None and reference.get("score") is not None:
        out["scoreDelta"] = current_score - reference["score"]
    return out


def analyze_by_frames(sub: dict[str, Any]) -> dict[str, Any]:
    features = helpers.fake_analyze(sub)
    for metric in features["metrics"]:
        if metric["value"] is not None:
            metric["value"] = round(metric["value"] + len(sub["frames"]["t"]), 2)
    return features


def score_by_frames(features: dict[str, Any]) -> dict[str, Any]:
    risk = helpers.fake_score(features)
    if risk["status"] == "scored":
        risk["score"] = 30 + features["tracking"]["frameCount"]
    return risk


@pytest.fixture
def baseline_and_later(harness, monkeypatch):
    """athlete_a: a baseline squat P (6 frames), then 30 days later a squat S (10 frames) compared against it."""
    monkeypatch.setattr(pipeline, "analyze", analyze_by_frames)
    monkeypatch.setattr(heuristic, "score_heuristic", score_by_frames)
    monkeypatch.setattr(baseline, "compare_to_baseline", compare_like_core)
    client = harness.client
    private = client.post("/v1/assessments", json=submission(frames=6), headers=auth("athlete_a")).json()
    assert client.put("/v1/baselines/squat", json={"assessmentId": private["id"]}, headers=auth("athlete_a")).status_code == 200
    harness.clock.advance(days=30)
    shared = client.post("/v1/assessments", json=submission(frames=10), headers=auth("athlete_a")).json()
    assert shared["baselineComparison"]["baselineAssessmentId"] == private["id"] and "routineId" in shared
    return client, private, shared


def shared_view(client, ids: list[str], scope: str = "selected") -> dict[str, Any]:
    body = {"scope": scope, "assessmentIds": ids if scope == "selected" else [], "include": NO_SUBJECT, "expiresInDays": 7}
    grant = client.post("/v1/passports", json=body, headers=auth("athlete_a")).json()
    assert client.post("/v1/shared/claim", json={"token": grant["token"]}, headers=auth("clinician_1")).status_code == 200
    return grant


def test_an_unshared_baseline_never_reaches_the_clinician(baseline_and_later):
    client, private, shared = baseline_and_later
    grant = shared_view(client, [shared["id"]])
    base = f"/v1/clinician/athletes/{grant['id']}"
    assert client.get(f"{base}/assessments/{private['id']}", headers=auth("clinician_1")).status_code == 404

    response = client.get(f"{base}/assessments/{shared['id']}", headers=auth("clinician_1"))
    assert response.status_code == 200
    record = response.json()
    assert private["id"] not in response.text
    assert "baselineComparison" not in record and "routineId" not in record
    # The shared assessment's own result is complete; its replay is shared only when the share includes it.
    assert record["id"] == shared["id"] and record["risk"] == shared["risk"]
    assert record["features"]["metrics"] == shared["features"]["metrics"] and "replay" not in record
    # The athlete's own view still has the comparison.
    owner_view = client.get(f"/v1/assessments/{shared['id']}", headers=auth("athlete_a")).json()
    assert owner_view["baselineComparison"]["baselineAssessmentId"] == private["id"]


@pytest.mark.parametrize("scope", ["selected", "all"])
def test_the_comparison_is_kept_when_the_baseline_is_shared_too(baseline_and_later, scope):
    client, private, shared = baseline_and_later
    grant = shared_view(client, [shared["id"], private["id"]], scope=scope)
    record = client.get(f"/v1/clinician/athletes/{grant['id']}/assessments/{shared['id']}", headers=auth("clinician_1")).json()
    assert record["baselineComparison"]["baselineAssessmentId"] == private["id"]
    assert "routineId" not in record
    assert json.dumps(record["baselineComparison"]["scoreDelta"]) == json.dumps(shared["risk"]["score"] - private["risk"]["score"])

"""Assessment creation pipeline, idempotency, isolation, validation and reads."""

from __future__ import annotations

import logging

from app.analysis import baseline, pipeline
from app.risk.model import ModelPrediction
from app.schemas.common import ERROR_TAG_IDS
from app.services.assessments import _log_parity
from tests import helpers
from tests.helpers import auth, submission


def create(client, name="athlete_a", **kwargs):
    return client.post("/v1/assessments", json=submission(**kwargs), headers=auth(name))


def test_create_returns_full_record_and_plans_routine(client):
    response = create(client)
    assert response.status_code == 201
    record = response.json()
    assert record["status"] == "completed"
    assert record["risk"]["source"] == "heuristic-dev" and record["risk"]["score"] == 42
    assert record["explanation"]["source"] == "template"
    assert set(record) >= {"id", "clientSessionId", "features", "risk", "explanation", "replay", "createdAt", "startedAt", "completedAt"}
    assert record["createdAt"] == "2026-12-15T09:00:00.000Z"
    current = client.get("/v1/routines/current", headers=auth("athlete_a")).json()
    assert record["routineId"] == current["id"] and current["sourceAssessmentId"] == record["id"]


def test_replay_with_same_client_session_id_is_idempotent(harness):
    payload = submission()
    first = harness.client.post("/v1/assessments", json=payload, headers=auth("athlete_a"))
    harness.clock.advance(minutes=5)
    again = harness.client.post("/v1/assessments", json=payload, headers=auth("athlete_a"))
    assert (first.status_code, again.status_code) == (201, 200)
    assert again.json() == first.json()
    assert len(harness.store.assessments["athleteA"]) == 1
    # The same clientSessionId from another user is a different resource.
    other = harness.client.post("/v1/assessments", json=payload, headers=auth("athlete_b"))
    assert other.status_code == 201 and other.json()["id"] != first.json()["id"]


def test_users_cannot_read_or_delete_each_others_assessments(client):
    record = create(client).json()
    for method in ("GET", "DELETE"):
        response = client.request(method, f"/v1/assessments/{record['id']}", headers=auth("athlete_b"))
        assert response.status_code == 404
    assert client.get("/v1/assessments", headers=auth("athlete_b")).json() == {"items": [], "nextCursor": None}
    assert client.get(f"/v1/assessments/{record['id']}", headers=auth("athlete_a")).status_code == 200


def test_validation_rejects_bad_landmarks_time_and_frame_count(client):
    out_of_range = submission()
    out_of_range["frames"]["landmarks"][2] = [0.5, 0.5, 0.0, 1.5] * 33  # visibility > 1
    unordered = submission()
    unordered["frames"]["t"][3] = unordered["frames"]["t"][2]
    too_many = submission(frames=3601, null_frames=True)
    short_frame = submission()
    short_frame["frames"]["landmarks"][0] = [0.5] * 131
    cases = {
        "frames.landmarks": out_of_range,
        "frames.t": unordered,
    }
    for path, payload in cases.items():
        response = client.post("/v1/assessments", json=payload, headers=auth("athlete_a"))
        assert response.status_code == 422, path
        assert path in {d["path"] for d in response.json()["error"]["details"]}
    for payload in (too_many, short_frame):
        response = client.post("/v1/assessments", json=payload, headers=auth("athlete_a"))
        assert response.status_code == 422
        assert any(d["path"].startswith("frames") for d in response.json()["error"]["details"])


def test_requires_json_content_type(client):
    response = client.post(
        "/v1/assessments", content=b"{}", headers={**auth("athlete_a"), "content-type": "text/plain"}
    )
    assert response.status_code == 422
    assert response.json()["error"]["details"] == [{"path": "body", "issue": "Send the body as application/json."}]


def test_pain_reported_withholds_routine_and_leads_with_professional(client):
    record = create(client, pain=True).json()
    assert "routineId" not in record
    assert record["painReported"] is True
    assert "healthcare professional" in record["explanation"]["nextSteps"][0]
    assert client.get("/v1/routines/current", headers=auth("athlete_a")).status_code == 404


def test_low_confidence_is_stored_as_retake_required(client):
    record = create(client, null_frames=True).json()
    assert record["status"] == "retake_required"
    assert record["risk"]["status"] == "retake_required" and "score" not in record["risk"]
    assert "routineId" not in record


def test_list_paginates_newest_first(harness):
    ids = []
    for _ in range(3):
        ids.append(harness.client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()["id"])
        harness.clock.advance(minutes=1)
    page1 = harness.client.get("/v1/assessments?limit=2", headers=auth("athlete_a")).json()
    assert [i["id"] for i in page1["items"]] == ids[::-1][:2]
    assert page1["items"][0]["tagIds"] == ["knee_valgus"] and page1["items"][0]["risk"]["category"] == "moderate"
    page2 = harness.client.get(f"/v1/assessments?limit=2&cursor={page1['nextCursor']}", headers=auth("athlete_a")).json()
    assert [i["id"] for i in page2["items"]] == [ids[0]] and page2["nextCursor"] is None
    bad = harness.client.get("/v1/assessments?cursor=not-a-cursor", headers=auth("athlete_a"))
    assert bad.status_code == 422 and bad.json()["error"]["details"][0]["path"] == "cursor"


def test_delete_removes_record_and_dependent_baseline(client):
    record = create(client).json()
    assert client.put("/v1/baselines/squat", json={"assessmentId": record["id"]}, headers=auth("athlete_a")).status_code == 200
    assert client.delete(f"/v1/assessments/{record['id']}", headers=auth("athlete_a")).status_code == 204
    assert client.get(f"/v1/assessments/{record['id']}", headers=auth("athlete_a")).status_code == 404
    assert client.get("/v1/baselines", headers=auth("athlete_a")).json() == {"items": []}


def test_analysis_unavailable_is_honest_503(make_harness, monkeypatch):
    # A server without the analysis port: the module raises NotImplementedError, as the stub did.
    def unavailable(_submission):
        raise NotImplementedError

    monkeypatch.setattr(pipeline, "analyze", unavailable)
    harness = make_harness()
    response = harness.client.post("/v1/assessments", json=submission(), headers=auth("athlete_a"))
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "not_configured"
    assert harness.store.assessments["athleteA"] == {}


def test_baseline_comparison_uses_the_configured_thresholds(harness, monkeypatch):
    seen = []

    def recording(current, current_score, reference, thresholds=None):
        seen.append(thresholds)
        return helpers.fake_compare(current, current_score, reference, thresholds)

    monkeypatch.setattr(baseline, "compare_to_baseline", recording)
    client = harness.client
    first = create(client).json()
    assert client.put("/v1/baselines/squat", json={"assessmentId": first["id"]}, headers=auth("athlete_a")).status_code == 200
    harness.clock.advance(days=7)
    assert create(client).json()["baselineComparison"]["baselineAssessmentId"] == first["id"]
    assert seen == [harness.app.state.container.core_data.thresholds()]


def test_parity_logging_uses_the_unit_tolerance_for_deceleration(caplog):
    # tl_per_s2 has its own tolerance (0.01, like the other length units) instead of 5 % of the value.
    client = {"metrics": [{"id": "landing_deceleration", "value": 2.05, "unit": "tl_per_s2"}]}
    server = {"metrics": [{"id": "landing_deceleration", "value": 2.0, "unit": "tl_per_s2"}]}
    with caplog.at_level(logging.INFO, logger="moveguard.assessments"):
        _log_parity(client, server)
    [record] = [r for r in caplog.records if r.getMessage() == "parity"]
    assert (record.compared, record.mismatched) == (1, 1)


def test_assessment_rate_limit(make_harness, make_settings, parity_fakes):
    harness = make_harness(make_settings(rate_limit_assessments="2/hour"))
    statuses = [harness.client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).status_code for _ in range(3)]
    assert statuses == [201, 201, 429]


class FakeModel:
    version = "test-model-1"

    def __init__(self) -> None:
        self.windows = 0

    def predict(self, window):
        assert window.shape == (1, 60, 33, 4)
        self.windows += 1
        tags = {tag: 0.0 for tag in ERROR_TAG_IDS}
        tags["knee_valgus"] = 0.7
        return ModelPrediction(class_probs=(0.2, 0.5, 0.3), tag_probs=tags, calibrated_confidence=0.85)


def test_trained_model_is_used_when_loaded(make_harness, parity_fakes):
    model = FakeModel()
    harness = make_harness(risk_model=model)
    assert harness.client.get("/v1/capabilities").json()["riskModel"] == {"available": True, "version": "test-model-1"}
    payload = submission(frames=150)
    pose = [0.5, 0.5, 0.0, 0.9] * 33
    for index, y in ((11, 0.3), (12, 0.3), (23, 0.6), (24, 0.6)):
        pose[index * 4 + 1] = y
    payload["frames"]["landmarks"] = [pose for _ in payload["frames"]["t"]]
    record = harness.client.post("/v1/assessments", json=payload, headers=auth("athlete_a")).json()
    assert model.windows == 1
    risk = record["risk"]
    assert risk["source"] == "model" and risk["modelVersion"] == "test-model-1"
    assert risk["score"] == 55 and risk["category"] == "moderate"  # round(100 * (0.5*0.5 + 0.3))
    assert risk["confidence"] == 0.85 and risk["tags"][0]["id"] == "knee_valgus"

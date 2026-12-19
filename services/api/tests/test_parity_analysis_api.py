"""POST /v1/assessments end to end with real TypeScript-generated fixtures and no parity fakes: validation, NumPy/SciPy
analysis, the development heuristic, template explanation, baseline comparison, replay and storage. The stored
measurements must match what the TypeScript core computed for the same submission (ANALYSIS_SPEC §14).
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import pytest

from tests.conftest import Harness
from tests.helpers import auth
from tests.test_parity_analysis import (
    FIXTURE_NAMES,
    FIXTURES,
    REPO,
    assert_json_safe,
    fixture,
    metric_mismatches,
    tracking_mismatches,
)

REAL_DATA = REPO / "packages" / "core" / "data"


def needs(*names: str) -> None:
    missing = [n for n in names if n not in FIXTURE_NAMES]
    if missing:
        pytest.skip(f"fixtures not present: {missing}")


def post(harness: Harness, name: str) -> Any:
    body = (FIXTURES / f"{name}.submission.json").read_bytes()
    headers = {**auth("athlete_a"), "content-type": "application/json"}
    return harness.client.post("/v1/assessments", content=body, headers=headers)


@pytest.fixture
def real(make_harness: Callable[..., Harness], make_settings: Callable[..., Any]) -> Harness:
    """The API with the shared data of packages/core and every processing module real."""
    return make_harness(make_settings(core_data_dir=REAL_DATA))


def test_a_fixture_is_analysed_scored_and_stored(real: Harness) -> None:
    needs("squat_valgus_left")
    response = post(real, "squat_valgus_left")
    assert response.status_code == 201, response.text
    record = response.json()
    _, expected = fixture("squat_valgus_left")
    features = record["features"]
    problems = metric_mismatches(features["metrics"], expected["metrics"])
    problems += tracking_mismatches(features["tracking"], expected["tracking"])
    assert not problems, "\n".join(problems)
    assert features["analysisVersion"] == expected["meta"]["analysisVersion"]
    assert record["status"] == "completed" and record["risk"]["status"] == expected["risk"]["status"] == "scored"
    assert abs(record["risk"]["score"] - expected["risk"]["score"]) <= 1
    assert record["risk"]["category"] == expected["risk"]["category"]
    assert sorted({t["id"] for t in record["risk"]["tags"]}) == expected["risk"]["tagIds"]
    replay = record["replay"]
    assert 0 < len(replay["t"]) == len(replay["landmarks"]) <= 900 and replay["keyFrames"]
    assert {k["kind"] for k in replay["keyFrames"]} >= {"bottom", "peak_knee_in"}
    assert_json_safe(record)
    # Stored as returned, and the same session again is the same record.
    assert real.client.get(f"/v1/assessments/{record['id']}", headers=auth("athlete_a")).json() == record
    again = post(real, "squat_valgus_left")
    assert again.status_code == 200 and again.json() == record


def test_a_low_confidence_recording_needs_a_retake(real: Harness) -> None:
    needs("low_confidence_dropouts")
    response = post(real, "low_confidence_dropouts")
    assert response.status_code == 201, response.text
    record = response.json()
    assert record["features"]["tracking"]["confidenceLevel"] == "low"
    assert record["status"] == "retake_required" and record["risk"]["status"] == "retake_required"
    assert "low_confidence" in record["risk"]["retakeReasons"] and "score" not in record["risk"]
    assert "routineId" not in record and "baselineComparison" not in record


def test_a_later_assessment_is_compared_with_the_chosen_baseline(real: Harness) -> None:
    needs("squat_clean", "squat_valgus_left")
    first = post(real, "squat_clean").json()
    response = real.client.put("/v1/baselines/squat", json={"assessmentId": first["id"]}, headers=auth("athlete_a"))
    assert response.status_code == 200
    later = post(real, "squat_valgus_left").json()
    comparison = later["baselineComparison"]
    assert comparison["baselineAssessmentId"] == first["id"] and comparison["baselineDate"] == first["createdAt"]
    assert comparison["scoreDelta"] == later["risk"]["score"] - first["risk"]["score"]
    items = {(i["metricId"], i.get("side")): i for i in comparison["items"]}
    # The left knee moves inward in the later squat (scored threshold), knee flexion is a comparison-only entry.
    assert items[("knee_in_angle_peak", "left")]["direction"] == "worsened"
    assert ("knee_flexion_peak", "left") in items
    for item in comparison["items"]:
        assert item["delta"] == pytest.approx(item["current"] - item["baseline"])

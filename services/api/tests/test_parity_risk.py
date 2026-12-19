"""Risk heuristic parity with packages/core (ANALYSIS_SPEC §9, §14).

- Acceptance: for every packages/core/fixtures/<name>.expected.json, the expected metrics and tracking scored by
  `app.risk.heuristic` give the expected risk: identical status, category and tag set, score ±1 (and, stricter, the
  same tags with sides, severities within 1e-4 of the 6-decimal fixture values, and the same retake reasons).
- Oracle: every case of tests/data/planner/heuristic.json (written by the TypeScript implementation, see
  tests/data/planner/generate.test.ts) gives exactly the TypeScript `RiskResult`.
"""

from __future__ import annotations

import copy
import json
import math
from functools import cache
from pathlib import Path
from typing import Any

import pytest

from app.core_data import CoreData
from app.errors import NotConfigured
from app.risk import data
from app.risk.data import Threshold
from app.risk.heuristic import (
    LIMITATIONS_HEURISTIC,
    category_for_score,
    concern_for,
    score_heuristic,
)

REPO = Path(__file__).resolve().parents[3]
CORE_DATA = REPO / "packages" / "core" / "data"
FIXTURES = REPO / "packages" / "core" / "fixtures"
ORACLE = Path(__file__).resolve().parent / "data" / "planner"
FIXTURE_NAMES = sorted(p.name.removesuffix(".expected.json") for p in FIXTURES.glob("*.expected.json"))


def load_oracle(name: str) -> dict[str, Any]:
    return json.loads((ORACLE / name).read_text(encoding="utf-8"))


@cache
def fixture(name: str) -> tuple[dict[str, Any], dict[str, Any]]:
    """(expected.json, the submission's type and view) of a parity fixture."""
    expected = json.loads((FIXTURES / f"{name}.expected.json").read_text(encoding="utf-8"))
    submission = json.loads((FIXTURES / f"{name}.submission.json").read_text(encoding="utf-8"))
    return expected, {"type": submission["type"], "view": submission["view"]}


def fixture_features(name: str) -> dict[str, Any]:
    """The fixture as a FeatureSet: its expected metrics and tracking are the scoring inputs (ANALYSIS_SPEC §14).

    The file does not store the analysis `failure`; it is rebuilt with the analysis rule
    (packages/core/src/analysis/features.ts): no valid reps → `no_valid_reps`, as the TypeScript oracle does.
    """
    expected, submission = fixture(name)
    features: dict[str, Any] = {
        "analysisVersion": expected["meta"]["analysisVersion"],
        "assessmentType": submission["type"],
        "view": submission["view"],
        "metrics": expected["metrics"],
        "reps": expected.get("reps", []),
        "tracking": expected["tracking"],
        "scale": None,
    }
    if expected["tracking"]["validReps"] == 0:
        features["failure"] = {"reason": "no_valid_reps", "message": "No complete repetitions were detected in this recording."}
    return copy.deepcopy(features)


HEURISTIC = load_oracle("heuristic.json")


@pytest.fixture(autouse=True, scope="module")
def repository_core_data():
    """Score with the repository's packages/core/data, whatever CORE_DATA_DIR the environment sets."""
    data.use_core_data(CoreData(CORE_DATA))
    yield
    data.use_core_data(None)


# ------------------------------------------------------------------------------------ acceptance


def test_every_fixture_is_covered():
    assert len(FIXTURE_NAMES) >= 9
    assert {c["fixture"] for c in HEURISTIC["cases"] if "fixture" in c} == set(FIXTURE_NAMES)


@pytest.mark.parametrize("name", FIXTURE_NAMES)
def test_fixture_risk_matches_the_expected_risk(name):
    expected = fixture(name)[0]["risk"]
    risk = score_heuristic(fixture_features(name))

    assert risk["status"] == expected["status"]
    assert risk.get("category") == expected.get("category")
    assert sorted({t["id"] for t in risk["tags"]}) == expected["tagIds"]
    if "score" in expected:
        assert abs(risk["score"] - expected["score"]) <= 1
    else:
        assert "score" not in risk
    # Stricter than ANALYSIS_SPEC §14: the same tags with sides in the same order, and the same retake reasons.
    assert [(t["id"], t.get("side")) for t in risk["tags"]] == [(t["id"], t.get("side")) for t in expected["tags"]]
    for got, want in zip(risk["tags"], expected["tags"], strict=True):
        assert got["severity"] == pytest.approx(want["severity"], abs=1e-4)
    assert risk.get("retakeReasons") == expected.get("retakeReasons")
    assert risk["source"] == "heuristic-dev" and risk["limitations"] == list(LIMITATIONS_HEURISTIC)
    assert risk["modelVersion"] == fixture(name)[0]["meta"]["thresholdsVersion"]


# ---------------------------------------------------------------------------------------- oracle


def test_oracle_was_generated_from_the_same_data():
    assert HEURISTIC["meta"]["thresholdsVersion"] == data.thresholds().version


@pytest.mark.parametrize("case", HEURISTIC["cases"], ids=lambda c: c["name"])
def test_heuristic_matches_typescript(case):
    features = fixture_features(case["fixture"]) if "fixture" in case else copy.deepcopy(case["features"])
    assert score_heuristic(features) == case["expected"]


# ------------------------------------------------------------------------------------ unit rules


def threshold(polarity: str, start: float, full: float) -> Threshold:
    return Threshold("m", ("squat",), polarity, start, full, 1.0, "knee_valgus")


def test_concern_for_both_polarities():
    assert concern_for(threshold("higher_is_worse", 8, 20), 14) == pytest.approx(0.5)
    assert concern_for(threshold("lower_is_worse", 55, 30), 25) == 1
    assert concern_for(threshold("lower_is_worse", 55, 30), 60) == 0
    at_full = concern_for(threshold("higher_is_worse", 8, 20), 20)
    assert at_full == 1 and isinstance(at_full, int)  # written to JSON as 1, like the TypeScript port


@pytest.mark.parametrize(
    ("score", "category"),
    [(0, "low"), (34, "low"), (35, "moderate"), (64, "moderate"), (65, "elevated"), (100, "elevated")],
)
def test_category_boundaries(score, category):
    assert category_for_score(score) == category


def jump(metrics: list[dict[str, Any]], **tracking: Any) -> dict[str, Any]:
    base = {"detectedView": "frontal", "confidence": 0.9, "confidenceLevel": "high"}
    return {"assessmentType": "jump_landing", "view": "frontal", "metrics": metrics, "tracking": {**base, **tracking}}


def test_non_finite_values_never_count():
    metrics = [
        {"id": "knee_in_angle_peak", "side": "left", "value": math.nan, "unit": "deg"},
        {"id": "knee_flexion_excursion", "side": "left", "value": math.inf, "unit": "deg"},
        {"id": "time_to_stabilize", "value": 0.5, "unit": "s"},
        {"id": "landing_contact_asymmetry", "value": 0.01, "unit": "s"},
    ]
    risk = score_heuristic(jump(metrics))
    assert risk["status"] == "retake_required" and risk["retakeReasons"] == ["insufficient_metrics"]
    assert "score" not in risk and risk["tags"] == []


def write_data(tmp_path: Path, thresholds: Any) -> CoreData:
    directory = tmp_path / "data"
    directory.mkdir()
    for name in ("exercises.json", "error_tags.json"):
        (directory / name).write_text((CORE_DATA / name).read_text(encoding="utf-8"), encoding="utf-8")
    (directory / "thresholds.json").write_text(json.dumps(thresholds), encoding="utf-8")
    return CoreData(directory)


@pytest.mark.parametrize(
    "change",
    [
        {"polarity": "sideways"},
        {"concernStart": 20},  # equal to concernFull: the concern would divide by zero
        {"weight": 0},
        {"weight": "1"},
        {"tag": "made_up_tag"},
        {"types": "squat"},
    ],
)
def test_malformed_thresholds_are_not_configured(tmp_path, change):
    file = json.loads((CORE_DATA / "thresholds.json").read_text(encoding="utf-8"))
    file["thresholds"][0].update(change)
    data.use_core_data(write_data(tmp_path, file))
    try:
        with pytest.raises(NotConfigured):
            score_heuristic(jump([]))
    finally:
        data.use_core_data(CoreData(CORE_DATA))


def test_missing_thresholds_are_not_configured(tmp_path):
    data.use_core_data(CoreData(tmp_path / "nothing-here"))
    try:
        with pytest.raises(NotConfigured):
            score_heuristic(jump([]))
    finally:
        data.use_core_data(CoreData(CORE_DATA))

"""Baseline comparison (ANALYSIS_SPEC §8, packages/core/src/analysis/baseline.ts) and the `comparisons` list of
thresholds.json that it reads through app.core_data. TypeScript parity on analysed fixtures is in
tests/test_parity_analysis_variants.py; these tests pin the rules one by one.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from app.analysis.baseline import compare_to_baseline
from app.config import Settings
from app.core_data import CoreData, _parse_thresholds, shared_core_data, use_shared_core_data
from app.errors import NotConfigured
from tests.test_parity_analysis import REPO

REAL_THRESHOLDS = REPO / "packages" / "core" / "data" / "thresholds.json"

TABLE: dict[str, Any] = {
    "thresholds": [
        {"metricId": "knee_in_angle_peak", "types": ["squat"], "polarity": "higher_is_worse", "mdc": 3},
        {"metricId": "squat_depth", "types": ["squat"], "polarity": "lower_is_worse", "mdc": 0.03},
    ],
    "comparisons": [
        {"metricId": "knee_flexion_peak", "types": ["squat"], "polarity": "lower_is_worse", "mdc": 5},
        # A scoring entry for the same metric and type wins over a comparison-only one.
        {"metricId": "knee_in_angle_peak", "types": ["squat"], "polarity": "lower_is_worse", "mdc": 100},
    ],
}


def metric(metric_id: str, value: float | None, unit: str = "deg", side: str | None = None) -> dict[str, Any]:
    m: dict[str, Any] = {"id": metric_id, "value": value, "unit": unit}
    if side:
        m["side"] = side
    if value is None:
        m["reason"] = "insufficient_tracking"
    return m


def features(*metrics: dict[str, Any], kind: str = "squat", view: str = "frontal") -> dict[str, Any]:
    return {"assessmentType": kind, "view": view, "metrics": list(metrics)}


def reference(base: dict[str, Any], score: Any = 40) -> dict[str, Any]:
    return {"assessmentId": "base-1", "date": "2026-12-01T09:00:00.000Z", "features": base, "score": score}


def directions(result: dict[str, Any]) -> list[tuple[str, str | None, str]]:
    return [(i["metricId"], i.get("side"), i["direction"]) for i in result["items"]]


def test_directions_follow_polarity_and_mdc() -> None:
    current = features(
        metric("knee_in_angle_peak", 12.0, side="left"),
        metric("knee_in_angle_peak", 4.0, side="right"),
        metric("squat_depth", 0.20, "ll"),
        metric("knee_flexion_peak", 90.0, side="left"),
        metric("knee_flexion_peak", 102.0, side="right"),
    )
    base = features(
        metric("knee_in_angle_peak", 9.0, side="left"),  # +3: exactly the mdc is a change
        metric("knee_in_angle_peak", 6.5, side="right"),  # −2.5: within the mdc
        metric("squat_depth", 0.25, "ll"),  # −0.05 on a lower-is-worse metric
        metric("knee_flexion_peak", 96.0, side="left"),
        metric("knee_flexion_peak", 95.0, side="right"),
    )
    result = compare_to_baseline(current, 50, reference(base), TABLE)
    assert directions(result) == [
        ("knee_in_angle_peak", "left", "worsened"),
        ("knee_in_angle_peak", "right", "stable"),
        ("squat_depth", None, "worsened"),
        ("knee_flexion_peak", "left", "worsened"),
        ("knee_flexion_peak", "right", "improved"),
    ]
    first = result["items"][0]
    assert first == {
        "metricId": "knee_in_angle_peak",
        "unit": "deg",
        "baseline": 9.0,
        "current": 12.0,
        "delta": 3.0,
        "direction": "worsened",
        "side": "left",
    }
    assert result["baselineAssessmentId"] == "base-1" and result["baselineDate"] == "2026-12-01T09:00:00.000Z"
    assert result["scoreDelta"] == 10


def test_only_measured_metrics_with_a_rule_are_compared() -> None:
    current = features(
        metric("knee_in_angle_peak", None, side="left"),
        metric("knee_in_angle_peak", 5.0, side="right"),
        metric("time_to_stabilize", 0.9, "s"),  # no scoring or comparison entry
        metric("squat_depth", 0.2, "ll"),
    )
    base = features(metric("knee_in_angle_peak", 5.0, side="left"), metric("time_to_stabilize", 0.5, "s"))
    result = compare_to_baseline(current, None, reference(base), TABLE)
    assert result["items"] == [] and "scoreDelta" not in result


@pytest.mark.parametrize(
    ("change", "score"),
    [({"assessmentType": "jump_landing"}, 40), ({"view": "sagittal"}, 40)],
)
def test_other_type_or_view_is_not_compared(change: dict[str, str], score: int) -> None:
    current = features(metric("squat_depth", 0.2, "ll"))
    base = {**features(metric("squat_depth", 0.3, "ll")), **change}
    result = compare_to_baseline(current, 50, reference(base, score), TABLE)
    assert result == {"baselineAssessmentId": "base-1", "baselineDate": "2026-12-01T09:00:00.000Z", "items": []}


@pytest.mark.parametrize(("current_score", "baseline_score"), [(50, None), (None, 40), (50, True), (50, "40")])
def test_score_delta_needs_two_numeric_scores(current_score: Any, baseline_score: Any) -> None:
    same = features(metric("squat_depth", 0.2, "ll"))
    assert "scoreDelta" not in compare_to_baseline(same, current_score, reference(same, baseline_score), TABLE)


def test_real_thresholds_follow_the_spec() -> None:
    table = _parse_thresholds(json.loads(REAL_THRESHOLDS.read_text(encoding="utf-8")))

    def direction(kind: str, metric_id: str, unit: str, now: float, before: float, side: str | None = None) -> list:
        result = compare_to_baseline(
            features(metric(metric_id, now, unit, side), kind=kind),
            None,
            reference(features(metric(metric_id, before, unit, side), kind=kind)),
            table,
        )
        return [i["direction"] for i in result["items"]]

    # Movement range (comparison-only entries): less is worse, mdc 5° / 0.03 LL.
    assert direction("squat", "knee_flexion_peak", "deg", 90, 96, "left") == ["worsened"]
    assert direction("jump_landing", "knee_flexion_peak", "deg", 100, 96, "right") == ["stable"]
    assert direction("single_leg_squat", "squat_depth", "ll", 0.30, 0.26) == ["improved"]
    assert direction("running", "knee_flexion_at_strike", "deg", 14, 20, "left") == ["worsened"]
    # Running knee_flexion_peak (swing phase) has no agreed direction and is not compared.
    assert direction("running", "knee_flexion_peak", "deg", 80, 100, "left") == []
    # v2 consistency and drift where they are not scored.
    assert direction("single_leg_squat", "movement_consistency", "percent", 70, 80, "left") == ["worsened"]
    assert direction("running", "movement_consistency", "percent", 75, 80) == ["stable"]
    assert direction("jump_landing", "form_drift_trunk", "deg", 4, 1) == ["worsened"]
    assert direction("single_leg_squat", "form_drift_depth", "ll", 0.0, 0.05, "right") == ["improved"]
    # A scored metric uses its scoring threshold.
    assert direction("squat", "knee_in_angle_peak", "deg", 10, 6, "left") == ["worsened"]


def test_a_malformed_rule_is_never_guessed() -> None:
    table = {"thresholds": [{"metricId": "squat_depth", "types": ["squat"], "polarity": "sideways", "mdc": 0.03}]}
    same = features(metric("squat_depth", 0.2, "ll"))
    with pytest.raises(NotConfigured):
        compare_to_baseline(same, 50, reference(same), table)


# ------------------------------------------------------------------------------------------- thresholds data


def write_thresholds(directory: Path, data: Any) -> CoreData:
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "thresholds.json").write_text(json.dumps(data), encoding="utf-8")
    return CoreData(directory)


def test_thresholds_keep_the_comparison_list() -> None:
    table = _parse_thresholds(json.loads(REAL_THRESHOLDS.read_text(encoding="utf-8")))
    ids = {c["metricId"] for c in table["comparisons"]}
    assert {"knee_flexion_peak", "squat_depth", "knee_flexion_at_strike", "movement_consistency"} <= ids
    assert all(c["polarity"] in ("higher_is_worse", "lower_is_worse") and c["mdc"] >= 0 for c in table["comparisons"])
    legacy = _parse_thresholds({"version": "v", "thresholds": [{"metricId": "squat_depth"}]})
    assert legacy["comparisons"] == []


@pytest.mark.parametrize(
    "comparisons",
    [
        "nope",
        [{"types": ["squat"], "polarity": "lower_is_worse", "mdc": 1}],
        [{"metricId": "squat_depth", "types": "squat", "polarity": "lower_is_worse", "mdc": 1}],
        [{"metricId": "squat_depth", "types": ["squat"], "polarity": "up", "mdc": 1}],
        [{"metricId": "squat_depth", "types": ["squat"], "polarity": "lower_is_worse", "mdc": -1}],
        [{"metricId": "squat_depth", "types": ["squat"], "polarity": "lower_is_worse", "mdc": True}],
    ],
)
def test_a_malformed_comparison_list_makes_thresholds_unavailable(tmp_path: Path, comparisons: Any) -> None:
    table = {"version": "v", "thresholds": [{"metricId": "squat_depth"}], "comparisons": comparisons}
    data = write_thresholds(tmp_path, table)
    with pytest.raises(NotConfigured):
        data.thresholds()


@pytest.fixture
def shared_data(tmp_path: Path) -> Iterator[CoreData]:
    data = write_thresholds(tmp_path / "shared", TABLE)
    use_shared_core_data(data)
    try:
        yield data
    finally:
        use_shared_core_data(None)


def test_default_thresholds_come_from_the_shared_core_data(shared_data: CoreData) -> None:
    assert shared_core_data() is shared_data
    current = features(metric("knee_flexion_peak", 90.0, side="left"))
    base = features(metric("knee_flexion_peak", 96.0, side="left"))
    result = compare_to_baseline(current, None, reference(base))  # no table passed: the shared data
    assert directions(result) == [("knee_flexion_peak", "left", "worsened")]


def test_the_shared_core_data_reads_the_configured_directory() -> None:
    use_shared_core_data(None)
    assert shared_core_data().data_dir == Settings().core_data_dir
    assert shared_core_data() is shared_core_data()

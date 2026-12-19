"""Server analysis parity with the TypeScript core on every packages/core/fixtures scenario (ANALYSIS_SPEC §14).

`<name>.submission.json` is the API `AssessmentSubmission` wire format and `<name>.expected.json` holds what the
TypeScript implementation computed from it (values rounded to 6 decimals). The fixtures are read at test time, so a
regenerated or added fixture (`MG_WRITE_FIXTURES=1 npx vitest run packages/core/src/fixtures.gen.test.ts`) is picked
up automatically. Tolerances are those of §14: angles ±0.5°, ratios ±0.01, LL/TL ±0.01, seconds ±0.034,
percent ±1, spm ±1; statuses, null reasons, methods and the set of metrics must be identical. The risk part of the
expected files is covered by the heuristic's own tests.
"""

from __future__ import annotations

import json
import math
from functools import cache
from pathlib import Path
from typing import Any

import pytest

from app.analysis.pipeline import analyze

REPO = Path(__file__).resolve().parents[3]
FIXTURES = REPO / "packages" / "core" / "fixtures"
FIXTURE_NAMES = sorted(p.name.removesuffix(".submission.json") for p in FIXTURES.glob("*.submission.json"))

UNIT_TOLERANCE = {
    "deg": 0.5,
    "ratio": 0.01,
    "hw": 0.01,
    "ll": 0.01,
    "tl_per_s2": 0.01,
    "s": 0.034,
    "percent": 1.0,
    "spm": 1.0,
}
"""ANALYSIS_SPEC §14 per metric unit (hip widths and TL/s² are ratios of body lengths like LL and TL)."""

TRACKING_TOLERANCE = {
    "frameCount": 0.0,
    "durationMs": 34.0,
    "validFrameRatio": 0.01,
    "meanVisibility": 0.01,
    "lowerLimbVisibility": 0.01,
    "longestGapMs": 34.0,
    "jitter": 0.01,
    "viewScore": 0.0,
    "validReps": 0.0,
    "requiredReps": 0.0,
    "confidence": 0.01,
}
"""Tracking fields: counts exact, times ±34 ms (seconds ±0.034), ratios and scores ±0.01; strings identical."""

TRACKING_EXACT = ("detectedView", "confidenceLevel")


def _close(actual: Any, expected: Any, tolerance: float) -> bool:
    if expected is None or actual is None:
        return actual is expected
    return abs(float(actual) - float(expected)) <= tolerance + 1e-9


def metric_mismatches(actual: list[dict[str, Any]], expected: list[dict[str, Any]]) -> list[str]:
    """Differences between two `MetricValue` lists beyond the §14 tolerances (empty when they match)."""
    problems: list[str] = []
    order = [(m["id"], m.get("side")) for m in actual]
    wanted = [(m["id"], m.get("side")) for m in expected]
    if order != wanted:
        return [f"metric ids/sides differ: {order} != {wanted}"]
    for got, exp in zip(actual, expected, strict=True):
        key = f"{exp['id']}{'/' + exp['side'] if exp.get('side') else ''}"
        if set(got) != set(exp):
            problems.append(f"{key}: fields {sorted(got)} != {sorted(exp)}")
            continue
        for field in ("unit", "reason", "method"):
            if got.get(field) != exp.get(field):
                problems.append(f"{key}: {field} {got.get(field)!r} != {exp.get(field)!r}")
        tolerance = UNIT_TOLERANCE[exp["unit"]]
        if not _close(got["value"], exp["value"], tolerance):
            problems.append(f"{key}: value {got['value']!r} != {exp['value']!r} (±{tolerance})")
        if "perRep" in exp:
            got_reps, exp_reps = got["perRep"], exp["perRep"]
            if len(got_reps) != len(exp_reps) or not all(
                _close(a, b, tolerance) for a, b in zip(got_reps, exp_reps, strict=True)
            ):
                problems.append(f"{key}: perRep {got_reps!r} != {exp_reps!r} (±{tolerance})")
    return problems


def tracking_mismatches(actual: dict[str, Any], expected: dict[str, Any]) -> list[str]:
    problems: list[str] = []
    if set(actual) != set(expected):
        return [f"tracking fields {sorted(actual)} != {sorted(expected)}"]
    for field in TRACKING_EXACT:
        if actual[field] != expected[field]:
            problems.append(f"tracking.{field}: {actual[field]!r} != {expected[field]!r}")
    for field, tolerance in TRACKING_TOLERANCE.items():
        if not _close(actual[field], expected[field], tolerance):
            problems.append(f"tracking.{field}: {actual[field]!r} != {expected[field]!r} (±{tolerance})")
    return problems


def assert_json_safe(value: Any, path: str = "$") -> None:
    """Plain JSON types only (no NumPy scalars, which neither JSON responses nor Firestore accept) and no NaN."""
    if isinstance(value, dict):
        for key, item in value.items():
            assert isinstance(key, str), f"{path}: key {key!r}"
            assert_json_safe(item, f"{path}.{key}")
    elif isinstance(value, list):
        for i, item in enumerate(value):
            assert_json_safe(item, f"{path}[{i}]")
    elif isinstance(value, float):
        assert type(value) is float and math.isfinite(value), f"{path}: {value!r}"
    else:
        assert value is None or type(value) in (str, int, bool), f"{path}: {type(value).__name__}"


@cache
def fixture(name: str) -> tuple[dict[str, Any], dict[str, Any]]:
    submission = json.loads((FIXTURES / f"{name}.submission.json").read_text(encoding="utf-8"))
    expected = json.loads((FIXTURES / f"{name}.expected.json").read_text(encoding="utf-8"))
    return submission, expected


@cache
def analysed(name: str) -> dict[str, Any]:
    return analyze(fixture(name)[0])


def test_the_fixtures_are_present() -> None:
    assert FIXTURE_NAMES, f"no parity fixtures in {FIXTURES}"
    for name in FIXTURE_NAMES:
        assert (FIXTURES / f"{name}.expected.json").is_file(), f"{name}.expected.json is missing"


@pytest.mark.parametrize("name", FIXTURE_NAMES)
def test_metrics_match_typescript(name: str) -> None:
    problems = metric_mismatches(analysed(name)["metrics"], fixture(name)[1]["metrics"])
    assert not problems, "\n".join(problems)


@pytest.mark.parametrize("name", FIXTURE_NAMES)
def test_tracking_matches_typescript(name: str) -> None:
    problems = tracking_mismatches(analysed(name)["tracking"], fixture(name)[1]["tracking"])
    assert not problems, "\n".join(problems)


REP_FIXTURE_NAMES = [n for n in FIXTURE_NAMES if "reps" in fixture(n)[1]]
"""Fixtures whose expected file lists every segmented rep as `{valid, invalidReason?}` (ANALYSIS_SPEC §14, v3)."""


@pytest.mark.parametrize("name", REP_FIXTURE_NAMES)
def test_rep_validity_matches_typescript(name: str) -> None:
    got = [
        {"valid": r["valid"], **({"invalidReason": r["invalidReason"]} if "invalidReason" in r else {})}
        for r in analysed(name)["reps"]
    ]
    assert got == fixture(name)[1]["reps"]


@pytest.mark.parametrize("name", FIXTURE_NAMES)
def test_feature_set_shape(name: str) -> None:
    submission, expected = fixture(name)
    features = analysed(name)
    assert features["analysisVersion"] == expected["meta"]["analysisVersion"]
    assert features["assessmentType"] == submission["type"] and features["view"] == submission["view"]
    allowed = {"analysisVersion", "assessmentType", "view", "metrics", "reps", "tracking", "scale", "failure"}
    assert set(features) <= allowed
    assert set(features["scale"]) == {"torsoLengthPx", "legLengthPx", "hipWidthPx"}
    valid = [r for r in features["reps"] if r["valid"]]
    assert len(valid) == features["tracking"]["validReps"]
    if features["tracking"]["validReps"] == 0:
        assert features["failure"]["reason"] == "no_valid_reps"
    else:
        assert "failure" not in features
    assert_json_safe(features)
    # Unavailable measurements are null with a reason, never invented.
    for metric in features["metrics"]:
        assert (metric["value"] is None) == ("reason" in metric), metric

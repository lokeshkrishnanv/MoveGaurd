"""Building blocks of the server analysis against the NumPy/SciPy definitions in ANALYSIS_SPEC §3, §6 and §15, and
the robustness of `analyze` on malformed input (it never raises and never invents values).

The implementation keeps the TypeScript arithmetic order where the TypeScript code spells one out, so both sides
produce the same numbers; these tests pin that this order is still the SciPy/NumPy operation the spec names.
"""

from __future__ import annotations

import copy
import json
import math

import numpy as np
import pytest
from scipy.ndimage import maximum_filter1d, minimum_filter1d
from scipy.signal import savgol_filter

from app.analysis.pipeline import analyze
from app.analysis.replay import REPLAY_MAX_FRAMES, _js_round, build_replay
from app.analysis.segment import _height_above_floor, detect_floor_flights
from app.analysis.signal import (
    gradient,
    js_hypot,
    median_of,
    percentile,
    savgol_runs,
    sliding_extreme,
    std_of,
    window_max,
    window_mean,
    window_min,
)
from tests.test_parity_analysis import FIXTURE_NAMES, assert_json_safe, fixture

RNG = np.random.default_rng(20261219)


def _series_with_gaps(n: int = 400) -> np.ndarray:
    x = np.cumsum(RNG.normal(size=n)) * 3 + 500
    # Finite runs of 20, 19, 5 (shorter than the window), 38, 54, 143 and 60 samples.
    for start, length in ((20, 1), (40, 5), (50, 2), (90, 6), (150, 7), (300, 40)):
        x[start : start + length] = np.nan
    return x


def test_savgol_runs_is_scipy_savgol_filter_on_each_finite_run() -> None:
    x = _series_with_gaps()
    out = savgol_runs(x)
    finite = np.isfinite(x)
    assert np.array_equal(np.isfinite(out), finite)
    edges = np.flatnonzero(np.diff(np.concatenate(([0], finite.astype(int), [0]))))
    runs = list(zip(edges[::2], edges[1::2] - 1, strict=True))
    assert any(b - a + 1 < 7 for a, b in runs) and any(b - a + 1 >= 7 for a, b in runs)
    for a, b in runs:
        run = x[a : b + 1]
        if run.size >= 7:
            np.testing.assert_allclose(out[a : b + 1], savgol_filter(run, 7, 2, mode="nearest"), rtol=0, atol=1e-9)
        else:
            assert np.array_equal(out[a : b + 1], run), "runs shorter than the window stay unsmoothed"


def test_savgol_runs_keeps_a_constant_and_a_line() -> None:
    np.testing.assert_allclose(savgol_runs(np.full(9, 3.25)), np.full(9, 3.25), rtol=0, atol=1e-12)
    line = np.arange(12, dtype=float) * 0.5
    np.testing.assert_allclose(savgol_runs(line)[3:-3], line[3:-3], atol=1e-12)
    assert np.isnan(savgol_runs(np.array([np.inf, 1.0]))[0])


def test_percentile_median_and_std_follow_numpy() -> None:
    values = RNG.normal(size=101)
    values[[3, 50]] = np.nan
    finite = values[np.isfinite(values)]
    for q in (0, 10, 37.5, 90, 100):
        assert percentile(values, q) == pytest.approx(np.percentile(finite, q), abs=1e-12)
    assert median_of(values) == np.median(finite)
    assert median_of([1.0, None, 4.0, 2.0, 3.0]) == 2.5
    assert std_of(finite) == pytest.approx(np.std(finite), rel=1e-12)  # ddof = 0
    assert math.isnan(percentile([np.nan], 10)) and math.isnan(median_of([])) and math.isnan(std_of([]))


def test_gradient_is_numpy_gradient_with_nan_propagation() -> None:
    s = np.array([0.0, 1.0, 4.0, np.nan, 16.0, 25.0, 36.0])
    expected = np.gradient(s, 1 / 30, edge_order=1)
    np.testing.assert_array_equal(np.isnan(gradient(s, 1 / 30)), np.isnan(expected))
    np.testing.assert_allclose(gradient(s, 1 / 30), expected, equal_nan=True)
    assert np.isnan(gradient(np.array([1.0]), 1 / 30)).all()


def test_js_hypot_matches_hypot_with_javascript_special_cases() -> None:
    a, b, c = RNG.normal(size=(3, 1000)) * 100
    np.testing.assert_allclose(js_hypot(a, b), np.hypot(a, b), rtol=1e-15)
    np.testing.assert_allclose(js_hypot(a, b, c), np.sqrt(a * a + b * b + c * c), rtol=1e-14)
    special = js_hypot(np.array([0.0, np.nan, np.nan, np.inf, -3.0]), np.array([0.0, 1.0, np.inf, np.nan, 4.0]))
    assert special[0] == 0 and math.isnan(special[1]) and special[2] == math.inf and special[3] == math.inf
    assert special[4] == 5


def test_sliding_extreme_is_a_clamped_window_ignoring_nan() -> None:
    s = _series_with_gaps(80)
    for half, kind in ((4, "max"), (9, "min")):
        out = sliding_extreme(s, half, kind)
        for k in range(s.size):
            window = s[max(0, k - half) : k + half + 1]
            window = window[np.isfinite(window)]
            expected = (window.max() if kind == "max" else window.min()) if window.size else np.nan
            assert out[k] == expected or (math.isnan(out[k]) and math.isnan(expected))
    finite = np.nan_to_num(s, nan=0.0)
    np.testing.assert_array_equal(sliding_extreme(finite, 4, "max"), maximum_filter1d(finite, 9, mode="nearest"))
    np.testing.assert_array_equal(sliding_extreme(finite, 9, "min"), minimum_filter1d(finite, 19, mode="nearest"))


def test_windows_need_seventy_percent_coverage_and_take_the_first_maximum() -> None:
    s = np.array([1.0, 5.0, np.nan, 5.0, 2.0, np.nan, np.nan, np.nan, np.nan, np.nan])
    assert window_max(s, 0, 4) == (5.0, 1)
    assert window_min(s, 0, 4) == 1.0 and window_mean(s, 0, 4) == pytest.approx(13 / 4)
    assert window_max(s, 0, 9) is None  # 4 of 10 finite
    assert window_max(np.array([1.0] * 7 + [np.nan] * 3), 0, 9) == (1.0, 0)  # exactly 70 %
    assert window_max(s, -5, 1) == (5.0, 1) and window_max(s, 4, 2) is None


def test_floor_height_is_the_two_sided_local_floor() -> None:
    """v3 squat-family floor (ANALYSIS_SPEC §6): min(max Y[k−30 … k−1], max Y[k+1 … k+30]) over finite samples."""
    for _ in range(10):
        n = int(RNG.integers(1, 120))
        y = RNG.normal(size=n) * 20 + 300
        y[RNG.random(n) < 0.1] = np.nan
        got = _height_above_floor(y, 50.0)
        for k in range(n):
            before = max((v for v in y[max(0, k - 30) : k] if np.isfinite(v)), default=-np.inf)
            after = max((v for v in y[k + 1 : k + 31] if np.isfinite(v)), default=-np.inf)
            floor = after if before == -np.inf else before if after == -np.inf else min(before, after)
            expected = (floor - y[k]) / 50.0
            assert got[k] == expected or (np.isnan(got[k]) and np.isnan(expected))


def test_floor_flights_are_both_feet_up_for_3_to_24_samples() -> None:
    ground = np.full(200, 500.0)
    left, right = ground.copy(), ground.copy()
    for start, length in ((20, 2), (60, 3), (100, 24), (150, 25)):
        left[start : start + length] -= 20  # 0.2 LL up
        right[start : start + length] -= 20
    right[61] = 500.0  # one foot down breaks that run into two short ones
    flights = detect_floor_flights(left, right, 100.0)
    assert [(f.start, f.end) for f in flights] == [(100, 123)]
    assert detect_floor_flights(np.zeros(0), np.zeros(0), 100.0) == []


def test_math_round_semantics_of_the_replay() -> None:
    values = np.array([0.5, 1.5, 2.5, -0.5, -1.5, -2.5, 0.49999999999999994, 2.4999])
    assert _js_round(values).tolist() == [1, 2, 3, 0, -1, -2, 0, 2]


# ------------------------------------------------------------------------------------------- robustness

SQUAT = "squat_clean" if "squat_clean" in FIXTURE_NAMES else FIXTURE_NAMES[0]


def _submission() -> dict:
    return copy.deepcopy(fixture(SQUAT)[0])


def test_malformed_frames_count_as_missing_never_as_errors() -> None:
    sub = _submission()
    landmarks = sub["frames"]["landmarks"]
    landmarks[5] = landmarks[5][:131]
    landmarks[6] = [True] * 132
    landmarks[7] = ["0.5"] * 132
    sub["frames"]["world"][8] = "not a frame"
    features = analyze(sub)
    assert features["tracking"]["frameCount"] == len(sub["frames"]["t"])
    assert features["tracking"]["validFrameRatio"] < 1
    assert_json_safe(features)


def test_unusable_sessions_are_honest_failures() -> None:
    sub = _submission()
    sub["frames"]["landmarks"] = [None] * len(sub["frames"]["t"])
    features = analyze(sub)
    assert features["failure"]["reason"] == "insufficient_tracking" and features["scale"] is None
    assert features["metrics"]
    assert all(m["value"] is None and m["reason"] == "insufficient_tracking" for m in features["metrics"])
    assert features["tracking"]["confidenceLevel"] == "low"

    unknown = _submission()
    unknown["type"] = "handstand"
    result = analyze(unknown)
    assert result["metrics"] == [] and result["failure"]["reason"] == "insufficient_tracking"

    for broken in ({}, {"type": "squat", "frames": "nope"}, {"type": "squat", "frames": {"t": [0, "x", None]}}):
        result = analyze(broken)
        assert result["failure"]["reason"] == "insufficient_tracking"
        assert_json_safe(result)


def test_out_of_order_timestamps_are_dropped_not_reordered() -> None:
    sub = _submission()
    t = sub["frames"]["t"]
    t[10] = t[9]  # duplicate
    t[20] = t[19] - 5  # backwards
    features = analyze(sub)
    assert features["tracking"]["frameCount"] == len(t) - 2


def test_replay_limits_and_rounding() -> None:
    sub = _submission()
    sub["frames"]["landmarks"][0] = None
    replay = build_replay(sub, analyze(sub))
    assert_json_safe(replay)
    assert replay["landmarks"][0] is None and replay["t"][0] == sub["frames"]["t"][0]
    assert len(replay["t"]) == len(replay["landmarks"]) <= REPLAY_MAX_FRAMES and replay["fps"] <= 30
    row = replay["landmarks"][1]
    assert len(row) == 132 and all(v == round(v, 4) for v in row) and all(v == round(v, 2) for v in row[3::4])
    assert replay["video"] == {k: sub["video"][k] for k in ("width", "height", "mirrored")}
    # A long session is thinned to at most 900 frames.
    long = _submission()
    n = len(long["frames"]["t"])
    frames = long["frames"]
    for key in ("t", "landmarks", "world"):
        frames[key] = [*frames[key], *frames[key], *frames[key]]
    frames["t"] = [i * 33.4 for i in range(3 * n)]
    thinned = build_replay(long, {"assessmentType": "squat", "reps": [], "metrics": []})
    assert len(thinned["t"]) <= REPLAY_MAX_FRAMES and thinned["fps"] < 30 and thinned["keyFrames"] == []


def test_key_frames_are_thinned_to_24_keeping_peak_knee_in() -> None:
    reps = []
    for i in range(40):
        t0 = i * 1000.0
        events = {"bottomT": t0 + 450, "peakKneeInLeftT": t0 + 400, "peakKneeInRightT": t0 + 410}
        reps.append({"index": i, "startT": t0, "endT": t0 + 900, "events": events, "valid": True})
    per_rep = [float(i % 7) for i in range(40)]
    features = {
        "assessmentType": "squat",
        "reps": reps,
        "metrics": [
            {"id": "knee_in_angle_peak", "side": "left", "value": 3.0, "unit": "deg", "perRep": per_rep},
            {"id": "knee_in_angle_peak", "side": "right", "value": 3.0, "unit": "deg", "perRep": [None] * 40},
        ],
    }
    frames = build_replay(_submission(), features)["keyFrames"]
    assert len(frames) == 24
    assert [k for k in frames if k["kind"] == "peak_knee_in"] == [
        {"t": 6400.0, "label": "Peak knee-in (left knee)", "kind": "peak_knee_in", "side": "left"}
    ]
    assert [k["t"] for k in frames] == sorted(k["t"] for k in frames)


def test_feature_sets_survive_a_json_round_trip_unchanged() -> None:
    features = analyze(_submission())
    assert json.loads(json.dumps(features, allow_nan=False)) == features

"""Parity with the TypeScript core beyond what packages/core/fixtures exercise.

`VARIANTS` derives submissions from the fixtures to reach code paths the fixtures never take: the 2D knee-flexion
fallback (no world landmarks), view mismatches and a side-on squat, glitch removal, tracking gaps over 200 ms,
15 fps input, truncated sessions, sessions that cannot be analysed, image-space stance detection, an unknown running
direction and a mirrored runner. For these and for the fixtures themselves, the expected `FeatureSet` (including
`reps` and their events, which the fixture files do not hold), a replay summary and baseline comparisons were produced
by the TypeScript implementation (tests/data/analysis/oracle.ts) and stored in tests/data/analysis/ts_oracle.json.

Regenerate after a change to packages/core/src/analysis, packages/core/data/thresholds.json or the fixtures (needs
Node and the repository's node_modules):

    cd services/api && .venv/Scripts/python -m tests.test_parity_analysis_variants --regenerate

Each stored case records digests of the fixture it came from (and of thresholds.json for the comparisons). When
those inputs have changed since, the case is skipped as stale with a note to regenerate, instead of failing on data
that no longer describes the TypeScript implementation; tests/test_parity_analysis.py still checks every fixture.
"""

from __future__ import annotations

import hashlib
import json
import math
import subprocess
import sys
import tempfile
from collections.abc import Callable
from functools import cache
from pathlib import Path
from typing import Any

import pytest

from app.analysis.baseline import compare_to_baseline
from app.analysis.pipeline import analyze
from app.analysis.replay import build_replay
from app.core_data import _parse_thresholds
from tests.test_parity_analysis import (
    FIXTURE_NAMES,
    FIXTURES,
    REPO,
    UNIT_TOLERANCE,
    assert_json_safe,
    metric_mismatches,
    tracking_mismatches,
)

DATA_DIR = Path(__file__).resolve().parent / "data" / "analysis"
ORACLE = DATA_DIR / "oracle.ts"
DATA_FILE = DATA_DIR / "ts_oracle.json"
THRESHOLDS_FILE = REPO / "packages" / "core" / "data" / "thresholds.json"
TIME_TOLERANCE_MS = 34.0
"""Event and key-frame times: ANALYSIS_SPEC §14 seconds ±0.034."""

Submission = dict[str, Any]
Transform = Callable[[Submission], None]

# ------------------------------------------------------------------------------------------- transforms


def drop_world(sub: Submission) -> None:
    sub["frames"]["world"] = None


def protocol_view(view: str) -> Transform:
    def apply(sub: Submission) -> None:
        sub["view"] = view

    return apply


def assessment_type(kind: str) -> Transform:
    def apply(sub: Submission) -> None:
        sub["type"] = kind

    return apply


def _keep_frames(sub: Submission, keep: list[int]) -> None:
    frames = sub["frames"]
    for key in ("t", "landmarks", "world"):
        if frames[key] is not None:
            frames[key] = [frames[key][i] for i in keep]


def truncate(count: int) -> Transform:
    def apply(sub: Submission) -> None:
        _keep_frames(sub, list(range(min(count, len(sub["frames"]["t"])))))

    return apply


def decimate(step: int) -> Transform:
    """Drop every `step`-th frame (15 fps from 30 fps for step 2)."""

    def apply(sub: Submission) -> None:
        _keep_frames(sub, [i for i in range(len(sub["frames"]["t"])) if i % step != 1])

    return apply


def no_landmarks(sub: Submission) -> None:
    sub["frames"]["landmarks"] = [None for _ in sub["frames"]["t"]]


def invalid_video(sub: Submission) -> None:
    sub["video"]["width"] = 0


def glitch(every: int, landmark: int, dx: float) -> Transform:
    """Move one landmark sideways in single frames (a tracking glitch its neighbours do not follow)."""

    def apply(sub: Submission) -> None:
        for i, frame in enumerate(sub["frames"]["landmarks"]):
            if frame is not None and i % every == every // 2:
                frame[landmark * 4] = round(frame[landmark * 4] + dx, 5)

    return apply


def gaps(every: int, length: int) -> Transform:
    """`length` frames without a pose at the end of every `every` frames (over 200 ms for 8 frames)."""

    def apply(sub: Submission) -> None:
        frames = sub["frames"]
        for i in range(len(frames["t"])):
            if i % every >= every - length:
                frames["landmarks"][i] = None
                if frames["world"] is not None:
                    frames["world"][i] = None

    return apply


def mirror_x(sub: Submission) -> None:
    """Mirror the scene left-right (image x → 1 − x, world x → −x): a runner going the other way."""
    for frame in sub["frames"]["landmarks"]:
        if frame is not None:
            for j in range(33):
                frame[j * 4] = round(1 - frame[j * 4], 5)
    for frame in sub["frames"]["world"] or []:
        if frame is not None:
            for j in range(33):
                frame[j * 4] = -frame[j * 4]


def side_on(factor: float) -> Transform:
    """Compress image x around the mid-hip of each frame, so the body projects like a side-on (sagittal) view."""

    def apply(sub: Submission) -> None:
        for frame in sub["frames"]["landmarks"]:
            if frame is not None:
                cx = (frame[23 * 4] + frame[24 * 4]) / 2
                for j in range(33):
                    frame[j * 4] = round(cx + (frame[j * 4] - cx) * factor, 5)

    return apply


def lift_free_foot(dy: float) -> Transform:
    """Raise the ankle, heel and toe of the higher foot in the image, so the stance side shows in image space."""

    def apply(sub: Submission) -> None:
        for frame in sub["frames"]["landmarks"]:
            if frame is not None:
                left_higher = frame[27 * 4 + 1] < frame[28 * 4 + 1]
                for j in (27, 29, 31) if left_higher else (28, 30, 32):
                    frame[j * 4 + 1] = round(frame[j * 4 + 1] - dy, 5)

    return apply


def no_direction(sub: Submission) -> None:
    """Nose and both ears at the same x: the running direction cannot be told."""
    for frame in sub["frames"]["landmarks"]:
        if frame is not None:
            frame[0] = frame[7 * 4]
            frame[8 * 4] = frame[7 * 4]


VARIANTS: dict[str, tuple[str, list[Transform]]] = {
    "squat_clean__noworld": ("squat_clean", [drop_world]),
    "squat_clean__sagittal": ("squat_clean", [protocol_view("sagittal")]),
    "squat_clean__side_on": ("squat_clean", [side_on(0.15), protocol_view("sagittal")]),
    "squat_valgus_left__side_on_noworld": ("squat_valgus_left", [side_on(0.15), protocol_view("sagittal"), drop_world]),
    "squat_valgus_left__glitch": ("squat_valgus_left", [glitch(37, 25, 0.2), glitch(53, 28, -0.15)]),
    "squat_clean__decimated": ("squat_clean", [decimate(2)]),
    "squat_clean__gaps": ("squat_clean", [gaps(60, 8)]),
    "squat_fatigue_drift__trunc": ("squat_fatigue_drift", [truncate(150)]),
    "squat_clean__nolandmarks": ("squat_clean", [no_landmarks]),
    "squat_clean__badvideo": ("squat_clean", [invalid_video]),
    "low_confidence_dropouts__noworld": ("low_confidence_dropouts", [drop_world]),
    "jump_soft__noworld": ("jump_soft", [drop_world]),
    "jump_stiff_valgus_right__sagittal": ("jump_stiff_valgus_right", [protocol_view("sagittal")]),
    "jump_soft__trunc": ("jump_soft", [truncate(200)]),
    "jump_soft__gaps": ("jump_soft", [gaps(45, 7)]),
    "single_leg_left_valgus__noworld": ("single_leg_left_valgus", [drop_world]),
    "single_leg_left_valgus__noworld_lifted": ("single_leg_left_valgus", [drop_world, lift_free_foot(0.04)]),
    "single_leg_drift_left__sagittal": ("single_leg_drift_left", [protocol_view("sagittal")]),
    "running_overstride__noworld": ("running_overstride", [drop_world]),
    "running_overstride__frontal": ("running_overstride", [protocol_view("frontal")]),
    "running_overstride__trunc": ("running_overstride", [truncate(100)]),
    "running_overstride__as_squat": ("running_overstride", [assessment_type("squat")]),
    "running_overstride__mirrored": ("running_overstride", [mirror_x]),
    "running_overstride__gaps": ("running_overstride", [gaps(50, 8)]),
    "running_overstride__no_direction": ("running_overstride", [no_direction]),
}

COMPARISONS: list[tuple[str, str, int | None, int | None]] = [
    # (current, baseline, current score, baseline score)
    ("squat_valgus_left", "squat_clean", 30, 0),
    ("squat_fatigue_drift", "squat_clean", 5, 0),
    ("jump_stiff_valgus_right", "jump_soft", 40, 0),
    ("single_leg_drift_left", "single_leg_left_valgus", 4, 27),
    ("single_leg_left_valgus__noworld_lifted", "single_leg_left_valgus", 27, 27),
    ("running_overstride__mirrored", "running_overstride", 16, None),
    ("running_overstride__noworld", "running_overstride", None, 16),
    ("squat_valgus_left__side_on_noworld", "squat_clean__side_on", 20, 10),
    ("squat_clean__sagittal", "squat_clean", 0, 0),
    ("jump_soft", "squat_clean", 0, 0),
]

# ------------------------------------------------------------------------------------------- inputs


def _base(case: str) -> str:
    return VARIANTS[case][0] if case in VARIANTS else case


@cache
def _fixture_text(name: str) -> str:
    return (FIXTURES / f"{name}.submission.json").read_text(encoding="utf-8")


def build_submission(case: str) -> Submission:
    """The submission of a case: a fixture, or a fixture with a variant's transforms applied (fresh copy)."""
    submission = json.loads(_fixture_text(_base(case)))
    for transform in VARIANTS[case][1] if case in VARIANTS else []:
        transform(submission)
    return submission


def _digest(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def fixture_digests(name: str) -> dict[str, str]:
    """Digests of a fixture's submission and of the TypeScript analysis results in its expected file."""
    submission = (FIXTURES / f"{name}.submission.json").read_bytes().replace(b"\r\n", b"\n").strip()
    expected = json.loads((FIXTURES / f"{name}.expected.json").read_text(encoding="utf-8"))
    analysis = json.dumps({"metrics": expected["metrics"], "tracking": expected["tracking"]}, sort_keys=True)
    return {"submission": hashlib.sha256(submission).hexdigest()[:16], "analysis": _digest(analysis)}


@cache
def thresholds() -> dict[str, Any]:
    return _parse_thresholds(json.loads(THRESHOLDS_FILE.read_text(encoding="utf-8")))


def thresholds_digest() -> str:
    data = thresholds()
    return _digest(json.dumps({"thresholds": data["thresholds"], "comparisons": data["comparisons"]}, sort_keys=True))


@cache
def stored() -> dict[str, Any]:
    return json.loads(DATA_FILE.read_text(encoding="utf-8"))


def _require_current(case: str) -> None:
    base = _base(case)
    if base not in FIXTURE_NAMES:
        pytest.skip(f"fixture {base} no longer exists; regenerate {DATA_FILE.name}")
    if stored()["fixtures"].get(base) != fixture_digests(base):
        pytest.skip(f"fixture {base} changed since {DATA_FILE.name} was generated; regenerate it (module docstring)")


@cache
def analysed(case: str) -> dict[str, Any]:
    return analyze(build_submission(case))


# ------------------------------------------------------------------------------------------- comparisons


def _near(actual: Any, expected: Any, tolerance: float) -> bool:
    if isinstance(expected, (int, float)) and not isinstance(expected, bool):
        return isinstance(actual, (int, float)) and abs(actual - expected) <= tolerance + 1e-9
    return actual == expected


def reps_mismatches(actual: list[dict[str, Any]], expected: list[dict[str, Any]]) -> list[str]:
    if len(actual) != len(expected):
        return [f"{len(actual)} reps != {len(expected)}"]
    problems: list[str] = []
    for got, exp in zip(actual, expected, strict=True):
        if set(got) != set(exp) or set(got["events"]) != set(exp["events"]):
            fields = f"{sorted(got)}/{sorted(got['events'])} != {sorted(exp)}/{sorted(exp['events'])}"
            problems.append(f"rep {exp['index']}: fields {fields}")
            continue
        for field in ("index", "valid", "side", "invalidReason"):
            if got.get(field) != exp.get(field):
                problems.append(f"rep {exp['index']}: {field} {got.get(field)!r} != {exp.get(field)!r}")
        times = [("startT", got["startT"], exp["startT"]), ("endT", got["endT"], exp["endT"])]
        times += [(k, got["events"][k], v) for k, v in exp["events"].items()]
        for field, a, b in times:
            if not _near(a, b, TIME_TOLERANCE_MS):
                problems.append(f"rep {exp['index']}: {field} {a!r} != {b!r}")
    return problems


def replay_summary(replay: dict[str, Any]) -> dict[str, Any]:
    """The checked parts of a replay: frame selection, null frames, two packed rows and every key frame."""
    rows = replay["landmarks"]
    present = [i for i, row in enumerate(rows) if row is not None]
    sample = sorted({present[0], present[len(present) // 2]}) if present else []
    return {
        "fps": replay["fps"],
        "count": len(replay["t"]),
        "t": replay["t"][::30],
        "nullRows": [i for i, row in enumerate(rows) if row is None],
        "rows": {str(i): rows[i] for i in sample},
        "keyFrames": replay["keyFrames"],
        "video": replay["video"],
    }


def replay_mismatches(actual: dict[str, Any], expected: dict[str, Any]) -> list[str]:
    problems: list[str] = []
    for field in ("fps", "count", "t", "nullRows", "rows", "video"):
        if actual[field] != expected[field]:
            problems.append(f"replay.{field} differs: {str(actual[field])[:200]} != {str(expected[field])[:200]}")
    got, exp = actual["keyFrames"], expected["keyFrames"]
    if [(k["kind"], k["label"], k.get("side")) for k in got] != [(k["kind"], k["label"], k.get("side")) for k in exp]:
        problems.append(f"replay.keyFrames {got} != {exp}")
    elif not all(_near(a["t"], b["t"], TIME_TOLERANCE_MS) for a, b in zip(got, exp, strict=True)):
        problems.append(f"replay.keyFrames times {[k['t'] for k in got]} != {[k['t'] for k in exp]}")
    return problems


def comparison_mismatches(actual: dict[str, Any], expected: dict[str, Any]) -> list[str]:
    problems: list[str] = []
    for field in ("baselineAssessmentId", "baselineDate", "scoreDelta"):
        if actual.get(field) != expected.get(field):
            problems.append(f"{field} {actual.get(field)!r} != {expected.get(field)!r}")
    keys = ("metricId", "side", "unit", "direction")
    got_items = [tuple(i.get(k) for k in keys) for i in actual["items"]]
    exp_items = [tuple(i.get(k) for k in keys) for i in expected["items"]]
    if got_items != exp_items:
        return [*problems, f"items {got_items} != {exp_items}"]
    for got, exp in zip(actual["items"], expected["items"], strict=True):
        tolerance = UNIT_TOLERANCE[exp["unit"]]
        for field in ("baseline", "current", "delta"):
            if not _near(got[field], exp[field], tolerance):
                problems.append(f"{exp['metricId']}/{exp.get('side')}: {field} {got[field]!r} != {exp[field]!r}")
    return problems


# ------------------------------------------------------------------------------------------- tests

CASES = list(stored()["cases"]) if DATA_FILE.is_file() else []


def test_oracle_data_covers_every_case() -> None:
    data = stored()
    assert set(data["cases"]) >= set(VARIANTS), "regenerate ts_oracle.json: a variant has no TypeScript result"
    assert all(_base(case) in data["fixtures"] for case in data["cases"])


@pytest.mark.parametrize("case", CASES)
def test_features_match_typescript(case: str) -> None:
    _require_current(case)
    expected = stored()["cases"][case]["features"]
    features = analysed(case)
    problems = metric_mismatches(features["metrics"], expected["metrics"])
    problems += tracking_mismatches(features["tracking"], expected["tracking"])
    problems += reps_mismatches(features["reps"], expected["reps"])
    for field in ("analysisVersion", "assessmentType", "view", "failure"):
        if features.get(field) != expected.get(field):
            problems.append(f"{field} {features.get(field)!r} != {expected.get(field)!r}")
    scale, expected_scale = features["scale"], expected["scale"]
    if (scale is None) != (expected_scale is None) or (
        scale is not None and any(not _near(scale[k], expected_scale[k], 0.01) for k in expected_scale)
    ):
        problems.append(f"scale {scale!r} != {expected_scale!r}")
    assert not problems, "\n".join(problems)
    assert_json_safe(features)


@pytest.mark.parametrize("case", CASES)
def test_replay_matches_typescript(case: str) -> None:
    _require_current(case)
    replay = build_replay(build_submission(case), analysed(case))
    assert_json_safe(replay)
    problems = replay_mismatches(replay_summary(replay), stored()["cases"][case]["replay"])
    assert not problems, "\n".join(problems)


@pytest.mark.parametrize("pair", [f"{c}|{b}" for c, b, _, _ in COMPARISONS])
def test_baseline_comparison_matches_typescript(pair: str) -> None:
    entry = next((c for c in stored()["comparisons"] if f"{c['current']}|{c['baseline']}" == pair), None)
    assert entry is not None, f"regenerate ts_oracle.json: no TypeScript result for {pair}"
    if stored()["thresholds"] != thresholds_digest():
        pytest.skip(f"thresholds.json changed since {DATA_FILE.name} was generated; regenerate it")
    for case in (entry["current"], entry["baseline"]):
        _require_current(case)
    reference = {
        "assessmentId": f"baseline-{entry['baseline']}",
        "date": "2026-12-01T09:00:00.000Z",
        "features": analysed(entry["baseline"]),
        "score": entry["baselineScore"],
    }
    result = compare_to_baseline(analysed(entry["current"]), entry["currentScore"], reference, thresholds())
    assert_json_safe(result)
    problems = comparison_mismatches(result, entry["result"])
    assert not problems, "\n".join(problems)


# ------------------------------------------------------------------------------------------- regeneration


def _round6(value: Any) -> Any:
    if isinstance(value, float):
        return round(value, 6) + 0.0 if math.isfinite(value) else value
    if isinstance(value, dict):
        return {k: _round6(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_round6(v) for v in value]
    return value


def regenerate() -> None:
    """Run the TypeScript oracle on every case and rewrite ts_oracle.json."""
    cases = [*FIXTURE_NAMES, *VARIANTS]
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        job: dict[str, Any] = {"cases": [], "comparisons": []}
        for case in cases:
            path = work / f"{case}.json"
            path.write_text(json.dumps(build_submission(case)), encoding="utf-8")
            job["cases"].append({"name": case, "path": str(path)})
        for current, baseline, current_score, baseline_score in COMPARISONS:
            pair = {"current": current, "baseline": baseline}
            job["comparisons"].append({**pair, "currentScore": current_score, "baselineScore": baseline_score})
        (work / "job.json").write_text(json.dumps(job), encoding="utf-8")
        bundle = work / "oracle.mjs"
        rolldown = REPO / "node_modules" / "rolldown" / "bin" / "cli.mjs"
        build = ["node", str(rolldown), str(ORACLE), "--file", str(bundle), "--platform", "node", "--format", "esm"]
        run = ["node", str(bundle), str(work / "job.json"), str(work / "out.json")]
        subprocess.run(build, check=True, cwd=REPO)  # noqa: S603, S607 - fixed developer command
        subprocess.run(run, check=True)  # noqa: S603, S607 - fixed developer command
        raw = json.loads((work / "out.json").read_text(encoding="utf-8"))
    data = {
        "note": "TypeScript results for tests/test_parity_analysis_variants.py (generated; see its docstring).",
        "fixtures": {name: fixture_digests(name) for name in FIXTURE_NAMES},
        "thresholds": thresholds_digest(),
        "cases": {
            case: {
                "base": _base(case),
                "features": _round6(raw["cases"][case]["features"]),
                "replay": _round6(replay_summary(raw["cases"][case]["replay"])),
            }
            for case in cases
        },
        "comparisons": _round6(raw["comparisons"]),
    }
    DATA_FILE.write_text(_dump(data), encoding="utf-8")
    print(f"wrote {DATA_FILE} ({DATA_FILE.stat().st_size // 1024} KiB, {len(cases)} cases)")


def _dump(data: dict[str, Any]) -> str:
    """JSON with one case or comparison per line: compact, and a regenerated file still diffs per case."""

    def compact(value: Any) -> str:
        return json.dumps(value, separators=(",", ":"))

    cases = ",\n".join(f"  {compact(name)}: {compact(case)}" for name, case in data["cases"].items())
    comparisons = ",\n".join(f"  {compact(entry)}" for entry in data["comparisons"])
    head = ",\n".join(f" {compact(k)}: {compact(data[k])}" for k in ("note", "fixtures", "thresholds"))
    return f'{{\n{head},\n "cases": {{\n{cases}\n }},\n "comparisons": [\n{comparisons}\n ]\n}}\n'


if __name__ == "__main__":
    if sys.argv[1:] != ["--regenerate"]:
        sys.exit("usage: python -m tests.test_parity_analysis_variants --regenerate")
    regenerate()

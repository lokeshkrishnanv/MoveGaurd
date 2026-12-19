"""Planner and clinician-assigned routine parity with packages/core/src/exercises (PLANNER_RULES_VERSION planner-v1).

Every case of tests/data/planner/planner.json and assigned.json (written by the TypeScript `planRoutine` and
`buildAssignedRoutine`, see tests/data/planner/generate.test.ts) gives exactly the same result from
`app.planner.planner`, seeded ids included: the tags of every parity fixture at each experience level with and
without pain, every tag alone and in pairs and runs, targets, exclusions, tag cleaning, seeds and input errors.

Harmonised on purpose: a TypeScript `sourceAssessmentId: null` (kept as null there) is the same as no id, because
Python callers pass None for "no id" (the generator removes it before calling the TypeScript planner).
"""

from __future__ import annotations

import copy
import json
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from app.core_data import CoreData
from app.errors import NotConfigured
from app.planner import planner
from app.planner.library import planner_library
from app.risk import data
from tests.test_parity_risk import CORE_DATA, FIXTURE_NAMES, load_oracle

PLANNER = load_oracle("planner.json")
ASSIGNED = load_oracle("assigned.json")
UUID4 = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
NOW = datetime(2026, 12, 15, 8, 30, tzinfo=UTC)


@pytest.fixture(autouse=True, scope="module")
def repository_core_data():
    data.use_core_data(CoreData(CORE_DATA))
    yield
    data.use_core_data(None)


def instant(text: str) -> datetime:
    return datetime.fromisoformat(text)


def run_planner(spec: dict[str, Any]) -> dict[str, Any]:
    options: dict[str, Any] = {}
    if "targetSec" in spec:
        options["target_sec"] = spec["targetSec"]
    if "excludeExerciseIds" in spec:
        options["exclude_exercise_ids"] = copy.deepcopy(spec["excludeExerciseIds"])
    return planner.plan_routine(
        copy.deepcopy(spec.get("tags")),
        spec["painReported"],
        spec.get("experienceLevel"),
        instant(spec["now"]),
        spec.get("seed"),
        spec.get("sourceAssessmentId"),
        **options,
    )


def without_random_id(result: dict[str, Any], expected: dict[str, Any]) -> dict[str, Any]:
    """The TypeScript oracle writes `id: null` where the plan has a random UUID (no seed or no id given)."""
    plan = result.get("plan", result)
    target = expected.get("plan", expected)
    if isinstance(target, dict) and target.get("id", "") is None:
        assert UUID4.fullmatch(plan["id"]), plan["id"]
        plan["id"] = None
    return result


def test_oracle_was_generated_from_the_same_library():
    assert PLANNER["meta"]["libraryVersion"] == planner_library().version
    assert PLANNER["meta"]["plannerRulesVersion"] == planner.PLANNER_RULES_VERSION


def test_every_fixture_level_and_pain_combination_is_covered():
    names = {c["name"] for c in PLANNER["cases"]}
    for name in FIXTURE_NAMES:
        for level in ("new", "regular", "competitive", "no_level"):
            assert {f"fixture_{name}_{level}", f"fixture_{name}_{level}_pain"} <= names


@pytest.mark.parametrize("case", PLANNER["cases"], ids=lambda c: c["name"])
def test_plan_routine_matches_typescript(case):
    expected = case["expected"]
    if "error" in expected:
        with pytest.raises(planner.RoutineInputError) as error:
            run_planner(case["input"])
        assert error.value.code == expected["error"]
        return
    assert without_random_id(run_planner(case["input"]), expected) == expected


@pytest.mark.parametrize("case", ASSIGNED["cases"], ids=lambda c: c["name"])
def test_build_assigned_routine_matches_typescript(case):
    spec, expected = case["input"], case["expected"]

    def run() -> dict[str, Any]:
        ids = copy.deepcopy(spec["exerciseIds"])
        return planner.build_assigned_routine(ids, spec.get("note"), instant(spec["now"]), plan_id=spec.get("id"))

    if "error" in expected:
        with pytest.raises(planner.RoutineInputError) as error:
            run()
        assert error.value.code == expected["error"]
        assert isinstance(error.value, ValueError)  # what services.clinician catches
        return
    assert without_random_id(run(), expected) == expected


# ------------------------------------------------------------------------------------ unit rules


def test_pain_withholds_the_routine_before_anything_else():
    result = planner.plan_routine([{"id": "knee_valgus", "severity": 0.9}], True, None, NOW, "s", None, target_sec=30)
    assert result == {"status": "withheld", "withheldReason": planner.PLANNER_WITHHELD_REASON}


@pytest.mark.parametrize("target", [float("nan"), float("inf"), 119.99, None])
def test_target_validation(target):
    if target is None:
        assert planner.plan_routine([], False, None, NOW, "s", None, target_sec=target)["plan"]["targetSec"] == 360
        return
    with pytest.raises(planner.RoutineInputError) as error:
        planner.plan_routine([], False, None, NOW, "s", None, target_sec=target)
    assert error.value.code == "invalid_target"


def test_seeded_ids_are_stable_and_unseeded_ids_are_random():
    first = planner.plan_routine([], False, None, NOW, "a-1", None)["plan"]
    assert planner.plan_routine([], False, None, NOW, "a-1", None)["plan"] == first
    assert planner.plan_routine([], False, None, NOW, "a-2", None)["plan"]["id"] != first["id"]
    one = planner.plan_routine([], False, None, NOW, None, None)["plan"]
    two = planner.plan_routine([], False, None, NOW, None, None)["plan"]
    assert one["id"] != two["id"] and UUID4.fullmatch(one["id"]) and {**one, "id": ""} == {**two, "id": ""}


def test_a_naive_clock_is_read_as_utc_and_exclusions_may_be_any_collection():
    naive = planner.plan_routine([], False, None, datetime(2026, 12, 15, 8, 30), "s", None, exclude_exercise_ids={"dead_bug"})
    assert naive["plan"]["createdAt"] == "2026-12-15T08:30:00.000Z"
    assert "calf_raise" in [item["exerciseId"] for item in naive["plan"]["items"]]


def test_every_plan_stays_within_the_target_and_uses_library_exercises_only():
    library = planner_library()
    for case in PLANNER["cases"]:
        plan = case["expected"].get("plan")
        if not plan:
            continue
        assert plan["totalSec"] <= plan["targetSec"] + planner.PLANNER_TOLERANCE_SEC
        assert len(plan["items"]) <= planner.PLANNER_MAX_ITEMS
        assert all(item["exerciseId"] in library.by_id for item in plan["items"])


def library_dir(tmp_path: Path, edit) -> CoreData:
    directory = tmp_path / "data"
    directory.mkdir()
    for name in ("thresholds.json", "error_tags.json", "cues.json", "exercises.json"):
        (directory / name).write_text((CORE_DATA / name).read_text(encoding="utf-8"), encoding="utf-8")
    library = json.loads((CORE_DATA / "exercises.json").read_text(encoding="utf-8"))
    edit(library["exercises"])
    (directory / "exercises.json").write_text(json.dumps(library), encoding="utf-8")
    return CoreData(directory)


def first_dosage(exercises: list[dict[str, Any]]) -> dict[str, Any]:
    return exercises[1]["dosage"]


@pytest.mark.parametrize(
    "edit",
    [
        lambda ex: first_dosage(ex).update(sets=0),
        lambda ex: first_dosage(ex).update(sets=1.5),
        lambda ex: first_dosage(ex).update(holdSec=20),  # both reps and holdSec
        lambda ex: first_dosage(ex).pop("reps"),  # neither
        lambda ex: first_dosage(ex).update(perSide="yes"),
        lambda ex: first_dosage(ex).update(restSec=-1),
        lambda ex: first_dosage(ex).update(secPerRep=0),
        lambda ex: ex[1].update(level="advanced"),
        lambda ex: ex[1].update(targets=["knee_valgus", "knee_valgus"]),
        lambda ex: ex[1].update(targets=["made_up"]),
        lambda ex: ex.pop(0),  # no warm-up exercise
    ],
)
def test_a_malformed_library_is_not_configured(tmp_path, edit):
    data.use_core_data(library_dir(tmp_path, edit))
    try:
        with pytest.raises(NotConfigured):
            planner.plan_routine([], False, None, NOW, "s", None)
    finally:
        data.use_core_data(CoreData(CORE_DATA))


def test_a_missing_library_is_not_configured(tmp_path):
    data.use_core_data(CoreData(tmp_path / "nothing-here"))
    try:
        with pytest.raises(NotConfigured):
            planner.build_assigned_routine(["glute_bridge"], None, NOW)
    finally:
        data.use_core_data(CoreData(CORE_DATA))

"""The vetted exercise library as the planner uses it (`exercises.json` + `error_tags.json`, shared with
packages/core/src/exercises/library.ts and planner.ts).

The planner only ever selects exercises from this library at their library dosage. The fields it computes with
are checked like the TypeScript loader checks them (dosage, level, targets); a library that fails the checks makes
the planner answer `503 not_configured` instead of building a routine from a broken entry.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from types import MappingProxyType
from typing import Any

from app.risk.data import EXERCISES_MESSAGE, core_data, invalid, is_finite_number, memo
from app.schemas.common import ERROR_TAG_IDS

LEVELS = ("beginner", "intermediate")


@dataclass(frozen=True)
class Dosage:
    """Library dosage. Exactly one of `reps` and `hold_sec` is set; numbers keep their JSON values."""

    sets: int
    reps: int | None
    hold_sec: int | float | None
    per_side: bool
    rest_sec: int | float
    sec_per_rep: int | float


@dataclass(frozen=True)
class LibraryExercise:
    id: str
    level: str
    targets: tuple[str, ...]
    dosage: Dosage


@dataclass(frozen=True)
class PlannerLibrary:
    version: str
    exercises: tuple[LibraryExercise, ...]
    by_id: Mapping[str, LibraryExercise]
    candidates: Mapping[str, tuple[LibraryExercise, ...]]
    """Ordered candidates per tag: the tag's `exerciseTargets` (library ids only, without repeats), then every
    other exercise whose `targets` contains the tag, by the tag's position in those targets, then library order."""


def _plain(value: int | float) -> int | float:
    """A whole float as an int, so it is written to JSON as the TypeScript port writes it (2, not 2.0)."""
    return int(value) if isinstance(value, float) and value.is_integer() else value


def _whole(value: Any) -> bool:
    return is_finite_number(value) and float(value).is_integer()


def _exercise(raw: dict[str, Any], path: str) -> LibraryExercise:
    def fail(field: str) -> Exception:
        return invalid(EXERCISES_MESSAGE, "exercise_library_invalid", f"{path}.{field}")

    targets = raw.get("targets")
    if not isinstance(targets, list) or not all(t in ERROR_TAG_IDS for t in targets):
        raise fail("targets")
    if len(set(targets)) != len(targets):
        raise fail("targets")
    if raw.get("level") not in LEVELS:
        raise fail("level")
    d = raw.get("dosage")
    if not isinstance(d, dict):
        raise fail("dosage")
    if not _whole(d.get("sets")) or d["sets"] < 1:
        raise fail("dosage.sets")
    has_reps, has_hold = "reps" in d, "holdSec" in d
    if has_reps == has_hold:
        raise fail("dosage")
    if has_reps and (not _whole(d["reps"]) or d["reps"] < 1):
        raise fail("dosage.reps")
    if has_hold and (not is_finite_number(d["holdSec"]) or d["holdSec"] <= 0):
        raise fail("dosage.holdSec")
    if not isinstance(d.get("perSide"), bool):
        raise fail("dosage.perSide")
    if not is_finite_number(d.get("restSec")) or d["restSec"] < 0:
        raise fail("dosage.restSec")
    if not is_finite_number(d.get("secPerRep")) or d["secPerRep"] <= 0:
        raise fail("dosage.secPerRep")
    dosage = Dosage(
        sets=int(d["sets"]),
        reps=int(d["reps"]) if has_reps else None,
        hold_sec=_plain(d["holdSec"]) if has_hold else None,
        per_side=d["perSide"],
        rest_sec=_plain(d["restSec"]),
        sec_per_rep=_plain(d["secPerRep"]),
    )
    return LibraryExercise(id=raw["id"], level=raw["level"], targets=tuple(targets), dosage=dosage)


def _build(source: Any, tags: Mapping[str, dict[str, Any]]) -> PlannerLibrary:
    exercises = tuple(_exercise(raw, f"exercises[{i}]({raw['id']})") for i, raw in enumerate(source.items))
    by_id = {ex.id: ex for ex in exercises}
    priority: dict[str, list[str]] = {}
    for tag_id, entry in tags.items():
        targets = entry.get("exerciseTargets")
        if tag_id not in ERROR_TAG_IDS or not isinstance(targets, list):
            continue
        ids = [t for t in targets if isinstance(t, str) and t in by_id]
        priority[tag_id] = list(dict.fromkeys(ids))
    candidates: dict[str, tuple[LibraryExercise, ...]] = {}
    for tag_id in ERROR_TAG_IDS:
        primary = priority.get(tag_id, [])
        others = [(ex.targets.index(tag_id), index, ex) for index, ex in enumerate(exercises) if tag_id in ex.targets]
        extra = sorted((c for c in others if c[2].id not in primary), key=lambda c: (c[0], c[1]))
        candidates[tag_id] = tuple([by_id[i] for i in primary] + [ex for _, _, ex in extra])
    return PlannerLibrary(
        version=source.version,
        exercises=exercises,
        by_id=MappingProxyType(by_id),
        candidates=MappingProxyType(candidates),
    )


def planner_library() -> PlannerLibrary:
    """The validated library with per-tag candidates (raises `NotConfigured` when unavailable or malformed)."""
    data = core_data()
    source = data.exercises()
    tags = data.error_tags()
    return memo("planner_library", (source, tags), lambda: _build(source, tags))

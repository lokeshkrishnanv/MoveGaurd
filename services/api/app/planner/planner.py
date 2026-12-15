"""Routine planner, clinician-assigned routines and adherence. Stub: implemented by api-parity (moveguard_core).

Rules: packages/core/src/exercises (PLANNER_RULES_VERSION "planner-v1"); only exercises from the vetted library.
"""

from __future__ import annotations

from datetime import datetime


def plan_routine(
    tags: list[dict],
    pain_reported: bool,
    experience_level: str | None,
    now: datetime,
    seed: str | None,
    source_assessment_id: str | None,
) -> dict:
    """Plan a six-minute routine from `MovementTag` dicts. Returns a `PlannerResult` dict
    (`{"status": "withheld", "withheldReason": ...}` when pain was reported)."""
    raise NotImplementedError("planner.plan_routine is implemented by api-parity")


def build_assigned_routine(exercise_ids: list[str], note: str | None, now: datetime) -> dict:
    """Clinician-assigned `RoutinePlan` dict (`source: "clinician"`). Raises `ValueError` on unknown ids."""
    raise NotImplementedError("planner.build_assigned_routine is implemented by api-parity")


def compute_adherence(logs: list[dict], days: int, now: datetime) -> dict:
    """`AdherenceSummary` dict over the last `days` UTC days from `RoutineLog` dicts."""
    raise NotImplementedError("planner.compute_adherence is implemented by api-parity")

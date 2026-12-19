"""Baselines, routines, routine logs and adherence.

Routine planning and adherence come from the planner module (`app.planner.planner`, a port of
packages/core/src/exercises). When it cannot run on a server, the request answers an honest `503 not_configured` and
nothing is stored.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import timedelta
from typing import Any, TypeVar

from app.auth import Principal
from app.container import Container
from app.errors import Conflict, NotConfigured, NotFound, ValidationFailed
from app.ids import decode_cursor, derived_id, encode_cursor
from app.planner import planner
from app.schemas.requests import RoutineLogIn
from app.store.base import Doc
from app.timeutil import iso

T = TypeVar("T")
log = logging.getLogger("moveguard.routines")

MAX_ADHERENCE_LOGS = 4000
"""Logs read for an adherence summary (at most 366 days; logging is rate limited per user and day)."""

TIME_ZONE_MAX = 64
TIME_ZONE_PATTERN = r"^(?:[A-Za-z][A-Za-z0-9_+/-]{0,63}|[+-][0-9]{2}(?::?[0-9]{2})?)$"
"""GET /v1/adherence `timeZone`: an IANA zone name ("Europe/London") or a ±HH:MM offset, as browsers report them."""

LOG_PAGE_DEFAULT = 100
LOG_PAGE_MAX = 200
LOG_DAYS_MAX = 365
"""GET /v1/routines/logs: `limit` 1..LOG_PAGE_MAX (default LOG_PAGE_DEFAULT), optional `days` 1..LOG_DAYS_MAX."""

ROUTINE_LOG_FIELDS = ("id", "routineId", "clientLogId", "startedAt", "completedAt", "status", "items")
PLANNER_UNAVAILABLE = "Routine planning is not available on this server yet."


def call_planner(fn: Callable[..., T], *args: Any) -> T:
    """Calls a planner function. One that is not implemented on this server answers 503 `not_configured` with a
    message that names routine planning; other `NotConfigured` errors (such as a missing exercise library) keep their
    own message."""
    try:
        return fn(*args)
    except NotImplementedError:
        detail = f"{fn.__module__}.{getattr(fn, '__name__', '?')}"
        log.error("parity_unavailable", extra={"event": "parity_unavailable", "detail": detail})
        raise NotConfigured(PLANNER_UNAVAILABLE) from None


def public_log(entry: Doc) -> Doc:
    """`RoutineLog` as stored (`completedAt` stays null for a session that was not finished)."""
    return {k: entry[k] for k in ROUTINE_LOG_FIELDS if k in entry}


# ------------------------------------------------------------------------------------ baselines


def list_baselines(container: Container, principal: Principal) -> Doc:
    items = [
        {"type": b["type"], "assessmentId": b["assessmentId"], "setAt": b["setAt"]}
        for b in container.store.list_baselines(principal.uid)
    ]
    return {"items": items}


def set_baseline(container: Container, principal: Principal, assessment_type: str, assessment_id: str) -> Doc:
    record = container.store.get_assessment(principal.uid, assessment_id, include_replay=False)
    if record is None:
        raise NotFound("We could not find that assessment.")
    if record["type"] != assessment_type:
        raise ValidationFailed.at("assessmentId", "The assessment is of a different type.")
    if record["status"] != "completed" or (record.get("risk") or {}).get("status") != "scored":
        raise Conflict("Only a scored assessment can be used as a baseline.")
    baseline = {"type": assessment_type, "assessmentId": assessment_id, "setAt": iso(container.now())}
    container.store.put_baseline(principal.uid, baseline)
    return baseline


def delete_baseline(container: Container, principal: Principal, assessment_type: str) -> None:
    container.store.delete_baseline(principal.uid, assessment_type)


# ------------------------------------------------------------------------------------- routines


def current_routine(container: Container, principal: Principal) -> Doc:
    plan = container.store.get_current_routine(principal.uid)
    if plan is None:
        raise NotFound("There is no current routine yet. Complete an assessment to get one.")
    return plan


def plan_from_assessment(container: Container, principal: Principal, assessment_id: str) -> Doc:
    uid = principal.uid
    record = container.store.get_assessment(uid, assessment_id, include_replay=False)
    if record is None:
        raise NotFound("We could not find that assessment.")
    risk = record.get("risk") or {}
    if record["status"] != "completed" or risk.get("status") != "scored":
        raise Conflict("This assessment needs to be repeated before a routine can be planned from it.")
    profile = (container.store.get_user(uid) or {}).get("profile") or {}
    # planner.plan_routine(tags, pain_reported, experience_level, now, seed, source_assessment_id): the stored
    # MovementTag dicts, the stored pain answer (the planner withholds a routine when it is true), the profile's
    # experience level (None plans for "new"), and the assessment id as both the seed and the source.
    result = call_planner(
        planner.plan_routine,
        risk.get("tags") or [],
        bool(record.get("painReported")),
        profile.get("experienceLevel"),
        container.now(),
        assessment_id,
        assessment_id,
    )
    if result.get("status") != "planned" or not result.get("plan"):
        raise Conflict(
            str(result.get("withheldReason") or "A routine is not created when pain was reported. Please speak to a qualified healthcare professional first.")
        )
    plan = result["plan"]
    container.store.save_routine(uid, plan, make_current=True)
    return plan


def log_routine(container: Container, principal: Principal, routine_id: str, body: RoutineLogIn) -> tuple[Doc, bool]:
    uid = principal.uid
    routine = container.store.get_routine(uid, routine_id)
    if routine is None:
        raise NotFound("We could not find that routine.")
    known = {item.get("exerciseId") for item in routine.get("items") or []}
    data = body.wire(exclude_none=False)
    data["clientLogId"] = data["clientLogId"].lower()
    for index, item in enumerate(data["items"]):
        if item["exerciseId"] not in known:
            raise ValidationFailed.at(f"items.{index}.exerciseId", "This exercise is not part of the routine.")
    entry: Doc = {"id": derived_id("routine-log", uid, data["clientLogId"]), "routineId": routine_id, **data}
    stored, created = container.store.create_routine_log(uid, entry)
    return public_log(stored), created


def list_logs(container: Container, principal: Principal, *, days: int | None, limit: int, cursor: str | None) -> Doc:
    """The caller's own routine logs, newest first, one page of at most `limit`. With `days`, only logs that started
    in the last `days` × 24 hours; without it, logs of any age (follow `nextCursor` for older pages)."""
    after = decode_cursor(cursor) if cursor else None
    since = iso(container.now() - timedelta(days=days)) if days is not None else None
    logs = container.store.list_routine_logs_page(principal.uid, since_iso=since, limit=limit + 1, after=after)
    next_cursor = None
    if len(logs) > limit:
        logs = logs[:limit]
        next_cursor = encode_cursor(logs[-1]["startedAt"], logs[-1]["id"])
    return {"items": [public_log(entry) for entry in logs], "nextCursor": next_cursor}


def adherence(container: Container, principal: Principal, days: int, time_zone: str | None = None) -> Doc:
    """planner.compute_adherence(logs, days, now, time_zone): the caller's `RoutineLog` dicts from the window plus one
    day (a calendar day in any zone starts at most 24 hours before the current instant's day does), the window length,
    the server clock and the person's time zone. Days are calendar days in `time_zone` (an IANA name or a ±HH:MM
    offset); without one, or with one this server does not know, they are UTC days."""
    now = container.now()
    since = iso(now - timedelta(days=days + 1))
    logs = container.store.list_routine_logs(principal.uid, since, limit=MAX_ADHERENCE_LOGS)
    return call_planner(planner.compute_adherence, logs, days, now, time_zone)

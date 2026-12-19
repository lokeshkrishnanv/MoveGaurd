"""Baselines, routines, routine logs and adherence."""

from __future__ import annotations

from datetime import timedelta

from app.auth import Principal
from app.container import Container
from app.errors import Conflict, NotFound, ValidationFailed
from app.ids import derived_id
from app.parity import call_parity
from app.planner import planner
from app.schemas.requests import RoutineLogIn
from app.store.base import Doc
from app.timeutil import iso

MAX_ADHERENCE_LOGS = 4000
"""Logs read for an adherence summary (at most 366 days; logging is rate limited per user and day)."""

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
    result = call_parity(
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
    return container.store.create_routine_log(uid, entry)


def adherence(container: Container, principal: Principal, days: int) -> Doc:
    now = container.now()
    since = iso(now - timedelta(days=days + 1))
    logs = container.store.list_routine_logs(principal.uid, since, limit=MAX_ADHERENCE_LOGS)
    return call_parity(planner.compute_adherence, logs, days, now)

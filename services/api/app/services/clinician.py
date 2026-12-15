"""Clinician access to shared data. Every call re-checks the grant: bound to the caller, not revoked, not expired,
and (for assessment-level calls) the assessment within the grant's scope. Callers are already verified clinicians
(`require_verified_clinician`)."""

from __future__ import annotations

import logging

from app.auth import Principal
from app.container import Container
from app.errors import Forbidden, Gone, NotFound, ValidationFailed
from app.ids import new_id
from app.parity import call_parity
from app.planner import planner
from app.schemas.requests import AssignRoutineIn, NoteIn, ReviewIn
from app.services.assessments import public_review, with_review
from app.services.passports import effective_status
from app.services.reports import build_report, in_scope, scoped_summaries, subject_of
from app.store.base import Doc
from app.timeutil import iso

log = logging.getLogger("moveguard.clinician")

REVIEWER_LABEL = "Your physiotherapist"


def bound_grant(container: Container, principal: Principal, grant_id: str) -> Doc:
    grant = container.store.get_grant(grant_id)
    if grant is None:
        raise NotFound()
    if grant.get("clinicianUid") != principal.uid:
        raise Forbidden("This shared record is not available to you.")
    if effective_status(grant, iso(container.now())) != "active":
        raise Gone()
    return grant


def _athlete_label(container: Container, grant: Doc) -> str:
    profile = (container.store.get_user(grant["ownerUid"]) or {}).get("profile") or {}
    name = subject_of(profile, grant.get("include") or {}).get("displayName")
    return str(name) if name else f"Athlete {grant['id'][:6].upper()}"


def list_athletes(container: Container, principal: Principal) -> Doc:
    now_iso = iso(container.now())
    items = []
    for grant in container.store.list_grants_for_clinician(principal.uid):
        if effective_status(grant, now_iso) != "active":
            continue
        summaries = scoped_summaries(container, grant)
        items.append(
            {
                "grantId": grant["id"],
                "athleteLabel": _athlete_label(container, grant),
                "sharedAt": grant["createdAt"],
                "expiresAt": grant["expiresAt"],
                "status": "active",
                "latest": summaries[0] if summaries else None,
                "assessmentCount": len(summaries),
            }
        )
    return {"items": items}


def athlete_report(container: Container, principal: Principal, grant_id: str) -> Doc:
    grant = bound_grant(container, principal, grant_id)
    report = build_report(container, grant)
    container.store.update_grant(grant_id, {"lastViewedAt": report["generatedAt"]})
    return report


def _scoped_record(container: Container, grant: Doc, assessment_id: str) -> Doc:
    if not in_scope(grant, assessment_id):
        raise NotFound()
    record = container.store.get_assessment(grant["ownerUid"], assessment_id)
    if record is None:
        raise NotFound()
    return record


def athlete_assessment(container: Container, principal: Principal, grant_id: str, assessment_id: str) -> Doc:
    grant = bound_grant(container, principal, grant_id)
    record = _scoped_record(container, grant, assessment_id)
    return with_review(container, grant["ownerUid"], record)


def list_notes(container: Container, principal: Principal, grant_id: str) -> Doc:
    bound_grant(container, principal, grant_id)
    notes = [{"id": n["id"], "createdAt": n["createdAt"], "text": n["text"]} for n in container.store.list_notes(grant_id)]
    return {"items": notes}


def add_note(container: Container, principal: Principal, grant_id: str, body: NoteIn) -> Doc:
    bound_grant(container, principal, grant_id)
    note = {"id": new_id(), "createdAt": iso(container.now()), "text": body.text}
    container.store.add_note(grant_id, note)
    return note


def assign_routine(container: Container, principal: Principal, grant_id: str, body: AssignRoutineIn) -> Doc:
    grant = bound_grant(container, principal, grant_id)
    library = container.core_data.exercises()
    for index, exercise_id in enumerate(body.exercise_ids):
        if exercise_id not in library.by_id:
            raise ValidationFailed.at(f"exerciseIds.{index}", "Unknown exercise.")
    try:
        plan = call_parity(planner.build_assigned_routine, list(body.exercise_ids), body.note, container.now())
    except ValueError:
        raise ValidationFailed.at("exerciseIds", "Unknown exercise.") from None
    container.store.save_routine(grant["ownerUid"], plan, make_current=True)
    log.info("routine_assigned", extra={"event": "routine_assigned"})
    return plan


def review_assessment(
    container: Container, principal: Principal, grant_id: str, assessment_id: str, body: ReviewIn
) -> Doc:
    grant = bound_grant(container, principal, grant_id)
    _scoped_record(container, grant, assessment_id)
    review: Doc = {
        "id": new_id(),
        "assessmentId": assessment_id,
        "createdAt": iso(container.now()),
        "decision": body.decision,
        "rationale": body.rationale,
        "reviewerLabel": REVIEWER_LABEL,
        "grantId": grant_id,
        "clinicianUid": principal.uid,
    }
    if body.override_category is not None:
        review["overrideCategory"] = body.override_category
    container.store.add_review(grant["ownerUid"], review)
    log.info("review_added", extra={"event": "review_added"})
    return public_review(review)

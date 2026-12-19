"""Clinician access to shared data. Every call re-checks the grant: bound to the caller, not revoked, not expired,
and (for assessment-level calls) the assessment within the grant's scope. Callers are already verified clinicians
(`require_verified_clinician`).

What a clinician can write into an athlete's account is bounded: one review per grant and assessment (a later
review replaces it), one assigned routine per grant (a later assignment replaces it) and at most
`MAX_NOTES_PER_GRANT` notes per grant.
"""

from __future__ import annotations

import logging

from app.auth import Principal
from app.container import Container
from app.errors import Conflict, Forbidden, Gone, NotFound, ValidationFailed
from app.ids import derived_id, new_id
from app.planner import planner
from app.professions import assigned_by_label, reviewer_label
from app.schemas.requests import AssignRoutineIn, NoteIn, ReviewIn
from app.services import reports
from app.services.assessments import MAX_REVIEWS_PER_ASSESSMENT, public_review
from app.services.passports import effective_status, include_of
from app.services.reports import build_report, in_scope, scoped_assessments, subject_of
from app.services.routines import call_planner
from app.store.base import Doc, summary_of
from app.timeutil import iso

log = logging.getLogger("moveguard.clinician")

MAX_ATHLETES = 200
MAX_NOTES_PER_GRANT = 200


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


def _shared_overview(container: Container, grant: Doc) -> tuple[Doc | None, int]:
    """Latest in-scope assessment summary and the number of in-scope assessments (as in the report), with a
    count aggregation and one summary read for scope "all" rather than reading every assessment."""
    owner = grant["ownerUid"]
    if grant.get("scope") == "all":
        latest = container.store.list_assessment_summaries(owner, 1, None)
        count = min(container.store.count_assessments(owner), reports.MAX_REPORT_ASSESSMENTS)
        return (latest[0] if latest else None), count
    records = scoped_assessments(container, grant)
    return (summary_of(records[0]) if records else None), len(records)


def list_athletes(container: Container, principal: Principal) -> Doc:
    """Active grants bound to the caller: at most `MAX_ATHLETES`, newest first."""
    now_iso = iso(container.now())
    items = []
    for grant in container.store.list_active_grants_for_clinician(principal.uid, now_iso, limit=MAX_ATHLETES):
        if effective_status(grant, now_iso) != "active":
            continue
        latest, count = _shared_overview(container, grant)
        items.append(
            {
                "grantId": grant["id"],
                "athleteLabel": _athlete_label(container, grant),
                "sharedAt": grant["createdAt"],
                "expiresAt": grant["expiresAt"],
                "status": "active",
                "latest": latest,
                "assessmentCount": count,
            }
        )
    return {"items": items}


def athlete_report(container: Container, principal: Principal, grant_id: str) -> Doc:
    grant = bound_grant(container, principal, grant_id)
    report = build_report(container, grant)
    container.store.update_grant(grant_id, {"lastViewedAt": report["generatedAt"]})
    return report


def _scoped_record(container: Container, grant: Doc, assessment_id: str, *, include_replay: bool = False) -> Doc:
    """An in-scope record of the grant owner (the replay is read only when asked for)."""
    if not in_scope(grant, assessment_id):
        raise NotFound()
    record = container.store.get_assessment(grant["ownerUid"], assessment_id, include_replay=include_replay)
    if record is None:
        raise NotFound()
    return record


CLINICIAN_RECORD_FIELDS = ("id", "type", "view", "createdAt", "status", "risk")
CLINICIAN_FEATURE_FIELDS = ("analysisVersion", "assessmentType", "view", "metrics", "tracking", "failure")
CLINICIAN_EXPLANATION_FIELDS = ("source", "summary", "observations", "disclaimer")


def clinician_record(grant: Doc, record: Doc) -> Doc:
    """What a clinician sees of one shared assessment (an allow-list): its date, type, view and status, the result
    (`risk`), the measurements and tracking summary (`features.metrics`, `features.tracking`), and the explanation
    without its next steps (they are the athlete's own instructions and say whether pain was reported).

    The movement replay and the pain answer are added only when the share includes them (`include.replay`,
    `include.painReported`, off by default). Never included: the record's client session id, the exact recording
    start and end times, the protocol version, rep timings and body-scale measurements. Nothing that refers to
    records outside the share either: `routineId` (the athlete's routine) is left out, and the baseline comparison
    is kept only when its baseline assessment is shared under the same grant, because it carries the baseline's id,
    date, measurements and (through `scoreDelta`) its score."""
    include = include_of(grant)
    out = {k: record[k] for k in CLINICIAN_RECORD_FIELDS if k in record}
    features = record.get("features") or {}
    out["features"] = {k: features[k] for k in CLINICIAN_FEATURE_FIELDS if k in features}
    explanation = record.get("explanation") or {}
    out["explanation"] = {k: explanation[k] for k in CLINICIAN_EXPLANATION_FIELDS if k in explanation}
    if include["replay"] and record.get("replay") is not None:
        out["replay"] = record["replay"]
    if include["painReported"] and "painReported" in record:
        out["painReported"] = bool(record["painReported"])
    comparison = record.get("baselineComparison")
    if isinstance(comparison, dict) and in_scope(grant, str(comparison.get("baselineAssessmentId") or "")):
        out["baselineComparison"] = comparison
    return out


def _grant_review(container: Container, grant: Doc, assessment_id: str) -> Doc | None:
    """The review written under this grant (one per grant and assessment), if any. Bounded read."""
    owner = grant["ownerUid"]
    reviews = container.store.list_reviews(owner, assessment_ids=[assessment_id], limit=MAX_REVIEWS_PER_ASSESSMENT)
    own = [r for r in reviews if r.get("grantId") == grant["id"]]
    return public_review(own[-1]) if own else None


def athlete_assessment(container: Container, principal: Principal, grant_id: str, assessment_id: str) -> Doc:
    """One shared assessment for the bound clinician. `review` is the review written under this share (the caller's
    own); every review of the shared assessments is listed in the report."""
    grant = bound_grant(container, principal, grant_id)
    record = _scoped_record(container, grant, assessment_id, include_replay=include_of(grant)["replay"])
    out = clinician_record(grant, record)
    review = _grant_review(container, grant, assessment_id)
    if review is not None:
        out["review"] = review
    return out


def list_notes(container: Container, principal: Principal, grant_id: str) -> Doc:
    bound_grant(container, principal, grant_id)
    stored = container.store.list_notes(grant_id, limit=MAX_NOTES_PER_GRANT)
    return {"items": [{"id": n["id"], "createdAt": n["createdAt"], "text": n["text"]} for n in stored]}


def add_note(container: Container, principal: Principal, grant_id: str, body: NoteIn) -> Doc:
    bound_grant(container, principal, grant_id)
    if container.store.count_notes(grant_id) >= MAX_NOTES_PER_GRANT:
        raise Conflict(f"This shared record already has {MAX_NOTES_PER_GRANT} notes, the most it can hold.")
    note = {"id": new_id(), "createdAt": iso(container.now()), "text": body.text}
    container.store.add_note(grant_id, note)
    return note


def assign_routine(container: Container, principal: Principal, grant_id: str, body: AssignRoutineIn) -> Doc:
    """Access, scope and the exercise ids are checked first, so those answers do not depend on the planner. Until
    the planner is available the answer is 503 `not_configured` and nothing is stored."""
    grant = bound_grant(container, principal, grant_id)
    library = container.core_data.exercises()
    for index, exercise_id in enumerate(body.exercise_ids):
        if exercise_id not in library.by_id:
            raise ValidationFailed.at(f"exerciseIds.{index}", "Unknown exercise.")
    try:
        # planner.build_assigned_routine(exercise_ids, note, now): 1 to 8 unique library ids in the clinician's
        # order, the note already trimmed (None when there is none) and the server clock.
        plan = call_planner(planner.build_assigned_routine, list(body.exercise_ids), body.note, container.now())
    except ValueError as exc:
        # The planner's input errors carry a `code`; the note limit counts UTF-16 units, like the app.
        if getattr(exc, "code", None) == "note_too_long":
            raise ValidationFailed.at("note", "Must be at most 500 characters.") from None
        raise ValidationFailed.at("exerciseIds", "Unknown exercise.") from None
    # One assigned routine per grant: a later assignment replaces the earlier one instead of adding another.
    plan["id"] = "assigned-" + derived_id("assigned-routine", grant["id"])
    # Name a profession only when one was verified and recorded for this clinician.
    plan["assignedByLabel"] = assigned_by_label(principal.clinician_profession)
    container.store.save_routine(grant["ownerUid"], plan, make_current=True)
    log.info("routine_assigned", extra={"event": "routine_assigned"})
    return plan


def review_assessment(
    container: Container, principal: Principal, grant_id: str, assessment_id: str, body: ReviewIn
) -> Doc:
    grant = bound_grant(container, principal, grant_id)
    _scoped_record(container, grant, assessment_id)
    # One review per grant and assessment: the id is derived from both, so a later review replaces the earlier
    # one. `grantId` is internal (never returned); the reviewer's uid is not stored with the athlete's data.
    review: Doc = {
        "id": derived_id("review", grant_id, assessment_id),
        "assessmentId": assessment_id,
        "createdAt": iso(container.now()),
        "decision": body.decision,
        "rationale": body.rationale,
        "reviewerLabel": reviewer_label(principal.clinician_profession),
        "grantId": grant_id,
    }
    if body.override_category is not None:
        review["overrideCategory"] = body.override_category
    container.store.add_review(grant["ownerUid"], review)
    log.info("review_added", extra={"event": "review_added"})
    return public_review(review)

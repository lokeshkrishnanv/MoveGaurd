"""Assessment processing and reads (docs/API.md "Assessments").

Creation pipeline: validate (schemas) → analyze (NumPy/SciPy, api-parity) → risk (trained model if loaded, else
the development heuristic; low confidence → retake) → explanation (Gemini validated, else templates) → baseline
comparison → routine (unless pain or retake) → replay → store (idempotent on clientSessionId per user).
"""

from __future__ import annotations

import logging
from typing import Any

from app.analysis import baseline as baseline_mod
from app.analysis import pipeline, replay
from app.auth import Principal
from app.container import Container
from app.errors import NotFound
from app.ids import decode_cursor, derived_id, encode_cursor
from app.parity import call_parity, finite_json
from app.planner import planner
from app.risk import heuristic
from app.risk.model import score_with_model
from app.schemas.assessments import AssessmentSubmissionIn
from app.store.base import Doc
from app.timeutil import iso

log = logging.getLogger("moveguard.assessments")

# ANALYSIS_SPEC §14 tolerances per unit, used only to count client/server mismatches for parity logging.
_TOLERANCE = {"deg": 0.5, "ratio": 0.01, "ll": 0.01, "hw": 0.01, "tl_per_s2": 0.01, "s": 0.034, "percent": 1.0, "spm": 1.0}

REVIEW_PUBLIC_FIELDS = ("id", "assessmentId", "createdAt", "decision", "overrideCategory", "rationale", "reviewerLabel")
MAX_REVIEWS_PER_ASSESSMENT = 50


def public_review(review: Doc) -> Doc:
    return {k: review[k] for k in REVIEW_PUBLIC_FIELDS if review.get(k) is not None}


def assessment_id_for(uid: str, client_session_id: str) -> str:
    return derived_id("assessment", uid, client_session_id)


def _log_parity(client: dict[str, Any] | None, server: dict[str, Any]) -> None:
    if not client:
        return
    server_values = {(m["id"], m.get("side")): m for m in server.get("metrics") or []}
    compared = mismatched = missing = 0
    for metric in client.get("metrics") or []:
        other = server_values.get((metric["id"], metric.get("side")))
        if other is None or (metric.get("value") is None) != (other.get("value") is None):
            missing += 1
            continue
        if metric.get("value") is None:
            continue
        compared += 1
        tolerance = _TOLERANCE.get(metric.get("unit"), max(0.05 * abs(float(other["value"])), 0.01))
        if abs(float(metric["value"]) - float(other["value"])) > tolerance + 1e-9:
            mismatched += 1
    log.info("parity", extra={"event": "parity", "compared": compared, "mismatched": mismatched, "missing": missing})


def _score(container: Container, submission: dict[str, Any], features: dict[str, Any]) -> dict[str, Any]:
    tracking = features.get("tracking") or {}
    reliable = tracking.get("confidenceLevel") != "low" and not features.get("failure")
    if container.risk_model is not None and reliable:
        risk = score_with_model(container.risk_model, submission, features)
        if risk is not None:
            return risk
    return call_parity(heuristic.score_heuristic, features)


def _baseline_comparison(container: Container, uid: str, features: dict[str, Any], risk: dict[str, Any]) -> Doc | None:
    if risk.get("status") != "scored":
        return None
    baseline = container.store.get_baseline(uid, features["assessmentType"])
    if baseline is None:
        return None
    base = container.store.get_assessment(uid, baseline["assessmentId"], include_replay=False)
    if base is None or base.get("view") != features.get("view") or base.get("status") != "completed":
        return None
    reference = {
        "assessmentId": base["id"],
        "date": base["createdAt"],
        "features": base["features"],
        "score": (base.get("risk") or {}).get("score"),
    }
    # The configured thresholds (scoring thresholds and the comparison-only list) give each metric's polarity and MDC.
    return call_parity(
        baseline_mod.compare_to_baseline, features, risk.get("score"), reference, thresholds=container.core_data.thresholds()
    )


def _plan(container: Container, uid: str, assessment_id: str, risk: dict[str, Any], pain: bool) -> Doc | None:
    if pain or risk.get("status") != "scored":
        return None
    profile = (container.store.get_user(uid) or {}).get("profile") or {}
    result = call_parity(
        planner.plan_routine,
        risk.get("tags") or [],
        False,
        profile.get("experienceLevel"),
        container.now(),
        assessment_id,
        assessment_id,
    )
    return result.get("plan") if result.get("status") == "planned" else None


def create_assessment(container: Container, principal: Principal, body: AssessmentSubmissionIn) -> tuple[Doc, bool]:
    uid = principal.uid
    submission = body.to_submission_dict()
    assessment_id = assessment_id_for(uid, submission["clientSessionId"])
    existing = container.store.get_assessment(uid, assessment_id)
    if existing is not None:
        return with_review(container, uid, existing), False

    features = finite_json(call_parity(pipeline.analyze, submission))
    _log_parity(submission.get("clientFeatures"), features)
    risk = finite_json(_score(container, submission, features))
    pain = bool(submission["painReported"])
    explanation = container.explainer.explain(features, risk, pain)
    comparison = _baseline_comparison(container, uid, features, risk)
    routine = _plan(container, uid, assessment_id, risk, pain)
    replay_data = finite_json(call_parity(replay.build_replay, submission, features))

    record: Doc = {
        "id": assessment_id,
        "clientSessionId": submission["clientSessionId"],
        "type": submission["type"],
        "view": submission["view"],
        "protocolVersion": submission["protocolVersion"],
        "createdAt": iso(container.now()),
        "startedAt": submission["startedAt"],
        "completedAt": submission["completedAt"],
        "status": "completed" if risk.get("status") == "scored" else "retake_required",
        "features": features,
        "risk": risk,
        "explanation": explanation,
        "replay": replay_data,
        "painReported": pain,
    }
    if comparison is not None:
        record["baselineComparison"] = finite_json(comparison)
    if routine is not None:
        record["routineId"] = routine["id"]
    stored, created = container.store.create_assessment(uid, record, routine)
    log.info(
        "assessment_processed",
        extra={"event": "assessment_processed", "outcome": "created" if created else "replayed", "source": risk.get("source")},
    )
    return with_review(container, uid, stored), created


def with_review(container: Container, uid: str, record: Doc) -> Doc:
    """Attach the latest clinician review (one per grant and assessment is stored; reads stay bounded)."""
    reviews = container.store.list_reviews(uid, assessment_ids=[record["id"]], limit=MAX_REVIEWS_PER_ASSESSMENT)
    if reviews:
        record["review"] = public_review(reviews[-1])
    return record


def list_summaries(container: Container, principal: Principal, limit: int, cursor: str | None) -> Doc:
    after = decode_cursor(cursor) if cursor else None
    items = container.store.list_assessment_summaries(principal.uid, limit + 1, after)
    next_cursor = None
    if len(items) > limit:
        items = items[:limit]
        next_cursor = encode_cursor(items[-1]["createdAt"], items[-1]["id"])
    return {"items": items, "nextCursor": next_cursor}


def get_assessment(container: Container, principal: Principal, assessment_id: str) -> Doc:
    record = container.store.get_assessment(principal.uid, assessment_id)
    if record is None:
        raise NotFound()
    return with_review(container, principal.uid, record)


def delete_assessment(container: Container, principal: Principal, assessment_id: str) -> None:
    if not container.store.delete_assessment(principal.uid, assessment_id):
        raise NotFound()

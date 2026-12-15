"""`PassportReport` builder: exactly what a clinician sees for a grant (the owner previews the same document).

Built only from the owner's stored data and limited by the grant: assessments in scope, subject fields only as
allowed by `include`, never the email or uid.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from app.container import Container
from app.planner import planner
from app.schemas.common import ASSESSMENT_TYPES
from app.services.assessments import public_review
from app.store.base import Doc, summary_of
from app.timeutil import iso

NOTICE = (
    "Screening summary. Not a diagnosis. Results come from a camera-based movement screen and are not an "
    "injury probability."
)
MAX_REPORT_ASSESSMENTS = 100
RISK_FIELDS = ("status", "score", "category", "confidence", "confidenceLevel", "source", "limitations")


def in_scope(grant: Doc, assessment_id: str) -> bool:
    return grant.get("scope") == "all" or assessment_id in (grant.get("assessmentIds") or [])


def scoped_assessments(container: Container, grant: Doc) -> list[Doc]:
    """In-scope records of the grant owner (without replay), newest first."""
    owner = grant["ownerUid"]
    if grant.get("scope") == "all":
        records = container.store.list_assessments(owner)
    else:
        found = (container.store.get_assessment(owner, aid, include_replay=False) for aid in grant.get("assessmentIds") or [])
        records = sorted((r for r in found if r is not None), key=lambda r: (r["createdAt"], r["id"]), reverse=True)
    return records[:MAX_REPORT_ASSESSMENTS]


def scoped_summaries(container: Container, grant: Doc) -> list[Doc]:
    owner = grant["ownerUid"]
    if grant.get("scope") == "all":
        return container.store.list_assessment_summaries(owner, MAX_REPORT_ASSESSMENTS, None)
    return [summary_of(r) for r in scoped_assessments(container, grant)]


def subject_of(profile: Doc, include: Doc) -> Doc:
    subject: Doc = {}
    for field in ("displayName", "activityContexts", "experienceLevel"):
        if include.get(field) and profile.get(field) is not None:
            subject[field] = profile[field]
    return subject


def _item(container: Container, record: Doc) -> Doc:
    risk = record.get("risk") or {}
    metrics = [
        {k: v for k, v in metric.items() if k != "perRep"}
        for metric in (record.get("features") or {}).get("metrics") or []
        if metric.get("value") is not None
    ]
    tags = []
    for tag in risk.get("tags") or []:
        entry = {"id": tag["id"], "label": container.core_data.tag_label(tag["id"])}
        if tag.get("side"):
            entry["side"] = tag["side"]
        tags.append(entry)
    return {
        "id": record["id"],
        "type": record["type"],
        "view": record["view"],
        "createdAt": record["createdAt"],
        "risk": {k: risk[k] for k in RISK_FIELDS if k in risk},
        "keyMeasurements": metrics,
        "tags": tags,
        "explanationSummary": str((record.get("explanation") or {}).get("summary", "")),
    }


def _progress(records: list[Doc]) -> list[Doc]:
    grouped: dict[str, dict[str, Any]] = {}
    for record in sorted(records, key=lambda r: r["createdAt"]):
        entry = grouped.setdefault(record["type"], {"count": 0, "scored": []})
        entry["count"] += 1
        risk = record.get("risk") or {}
        if record.get("status") == "completed" and isinstance(risk.get("score"), (int, float)):
            entry["scored"].append((record["createdAt"], risk["score"]))
    out: list[Doc] = []
    for kind in ASSESSMENT_TYPES:
        if kind not in grouped:
            continue
        entry = grouped[kind]
        item: Doc = {"type": kind, "count": entry["count"]}
        scored = entry["scored"]
        if scored:
            (first_at, first), (latest_at, latest) = scored[0], scored[-1]
            item.update({"firstScore": first, "latestScore": latest, "firstAt": first_at, "latestAt": latest_at})
            if len(scored) >= 2:
                item["deltaScore"] = latest - first
        out.append(item)
    return out


def _routines(container: Container, owner: str) -> Doc:
    now = container.now()
    logs = container.store.list_routine_logs(owner)
    completed = [entry for entry in logs if entry.get("status") == "completed"]
    out: Doc = {"completedSessions": len(completed)}
    last = max((entry.get("completedAt") or entry["startedAt"] for entry in completed), default=None)
    if last:
        out["lastCompletedAt"] = last
    since = iso(now - timedelta(days=29))
    try:
        summary = planner.compute_adherence([e for e in logs if e["startedAt"] >= since], 28, now)
    except NotImplementedError:
        return out  # optional field; omitted until the planner module is available
    planned = summary.get("plannedSessions") or 0
    if planned:
        out["adherence28d"] = round(float(summary.get("completedSessions", 0)) / planned, 2)
    return out


def build_report(container: Container, grant: Doc) -> Doc:
    owner = grant["ownerUid"]
    profile = (container.store.get_user(owner) or {}).get("profile") or {}
    records = scoped_assessments(container, grant)
    ids = {r["id"] for r in records}
    reviews = [public_review(r) for r in container.store.list_reviews(owner) if r.get("assessmentId") in ids]
    return {
        "generatedAt": iso(container.now()),
        "subject": subject_of(profile, grant.get("include") or {}),
        "assessments": [_item(container, r) for r in records],
        "progress": {"byType": _progress(records)},
        "routines": _routines(container, owner),
        "reviews": reviews,
        "notice": NOTICE,
    }

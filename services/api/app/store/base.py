"""Persistence contract.

The store is deliberately dumb: it keeps camelCase documents shaped like the core types and enforces only
storage-level invariants (idempotent creates, the passport claim transaction). Every authorization decision
(ownership, grant binding, scope, expiry for reads) is made by the service layer before the store is called, and
owner ids always come from the verified token, never from the client.

Implementations: `InMemoryStore` (tests) and `FirestoreStore` (Admin SDK; layout in docs/API.md).
All methods are synchronous; routes run them in the threadpool.
"""

from __future__ import annotations

from enum import StrEnum
from typing import Any, Protocol

Doc = dict[str, Any]


class ClaimOutcome(StrEnum):
    OK = "ok"
    NOT_FOUND = "not_found"
    GONE = "gone"
    FORBIDDEN = "forbidden"


def summary_of(record: Doc) -> Doc:
    """`AssessmentSummary` projection of an `AssessmentRecord`."""
    risk = record.get("risk") or {}
    tag_ids: list[str] = []
    for tag in risk.get("tags") or []:
        if tag.get("id") not in tag_ids:
            tag_ids.append(tag.get("id"))
    summary_risk = {k: risk[k] for k in ("status", "score", "category", "confidenceLevel", "confidence", "source") if k in risk}
    return {
        "id": record["id"],
        "type": record["type"],
        "view": record["view"],
        "createdAt": record["createdAt"],
        "status": record["status"],
        "risk": summary_risk,
        "tagIds": tag_ids,
    }


def claim_decision(grant: Doc | None, clinician_uid: str, now_iso: str) -> ClaimOutcome:
    """Pure claim rule shared by both stores: first verified clinician wins; revoked or expired grants are gone."""
    if grant is None:
        return ClaimOutcome.NOT_FOUND
    if grant.get("status") == "revoked" or str(grant.get("expiresAt", "")) <= now_iso:
        return ClaimOutcome.GONE
    bound = grant.get("clinicianUid")
    if bound and bound != clinician_uid:
        return ClaimOutcome.FORBIDDEN
    return ClaimOutcome.OK


class Store(Protocol):
    # ---- users ----------------------------------------------------------------------------------
    def get_user(self, uid: str) -> Doc | None: ...
    def save_profile(self, uid: str, profile: Doc, now_iso: str) -> None: ...

    # ---- assessments ----------------------------------------------------------------------------
    def get_assessment(self, uid: str, assessment_id: str, *, include_replay: bool = True) -> Doc | None: ...
    def create_assessment(self, uid: str, record: Doc, routine: Doc | None) -> tuple[Doc, bool]:
        """Atomically store the record (and its routine, made current) unless a record with the same id exists.
        Returns `(stored_record, created)`; on a replay the existing record is returned and nothing is written."""
        ...

    def list_assessment_summaries(self, uid: str, limit: int, after: tuple[str, str] | None) -> list[Doc]:
        """Newest first (`createdAt`, then id), at most `limit` items, strictly after the cursor position."""
        ...

    def list_assessments(self, uid: str, *, include_replay: bool = False) -> list[Doc]: ...
    def delete_assessment(self, uid: str, assessment_id: str) -> bool:
        """Deletes the record, its replay, baselines pointing at it and reviews about it."""
        ...

    # ---- baselines ------------------------------------------------------------------------------
    def list_baselines(self, uid: str) -> list[Doc]: ...
    def get_baseline(self, uid: str, assessment_type: str) -> Doc | None: ...
    def put_baseline(self, uid: str, baseline: Doc) -> None: ...
    def delete_baseline(self, uid: str, assessment_type: str) -> bool: ...

    # ---- routines -------------------------------------------------------------------------------
    def save_routine(self, uid: str, plan: Doc, *, make_current: bool) -> None: ...
    def get_routine(self, uid: str, routine_id: str) -> Doc | None: ...
    def get_current_routine(self, uid: str) -> Doc | None: ...
    def list_routines(self, uid: str) -> list[Doc]: ...
    def create_routine_log(self, uid: str, log: Doc) -> tuple[Doc, bool]: ...
    def list_routine_logs(self, uid: str, since_iso: str | None = None) -> list[Doc]: ...

    # ---- clinician reviews (stored under the athlete) -------------------------------------------
    def add_review(self, uid: str, review: Doc) -> None: ...
    def list_reviews(self, uid: str, assessment_id: str | None = None) -> list[Doc]:
        """Oldest first."""
        ...

    # ---- passports ------------------------------------------------------------------------------
    def create_grant(self, grant: Doc) -> None: ...
    def get_grant(self, grant_id: str) -> Doc | None: ...
    def list_grants_for_owner(self, owner_uid: str) -> list[Doc]: ...
    def list_grants_for_clinician(self, clinician_uid: str) -> list[Doc]: ...
    def update_grant(self, grant_id: str, fields: Doc) -> Doc | None: ...
    def claim_grant(self, grant_id: str, clinician_uid: str, now_iso: str) -> tuple[ClaimOutcome, Doc | None]:
        """Transactional `claim_decision` + bind (`clinicianUid`, `claimedAt`) on first claim."""
        ...

    def add_note(self, grant_id: str, note: Doc) -> None: ...
    def list_notes(self, grant_id: str) -> list[Doc]: ...

    # ---- account --------------------------------------------------------------------------------
    def revoke_grants_for_owner(self, owner_uid: str, now_iso: str) -> int: ...
    def delete_user_data(self, uid: str) -> None:
        """Deletes `users/{uid}/**` and every passport (with notes) owned by the user. Idempotent."""
        ...

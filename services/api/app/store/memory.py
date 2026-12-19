"""Thread-safe in-memory `Store` for tests and local experiments. Documents are deep-copied on the way in and
out so callers can never mutate stored state by accident (mirrors real persistence semantics)."""

from __future__ import annotations

import copy
import threading
from collections import defaultdict
from collections.abc import Iterator, Sequence
from typing import Any

from app.store.base import MAX_IN_VALUES, ClaimOutcome, Doc, claim_decision, summary_of


def _copy(doc: Any) -> Any:
    return copy.deepcopy(doc)


class InMemoryStore:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.users: dict[str, Doc] = {}
        self.assessments: dict[str, dict[str, Doc]] = defaultdict(dict)
        self.baselines: dict[str, dict[str, Doc]] = defaultdict(dict)
        self.routines: dict[str, dict[str, Doc]] = defaultdict(dict)
        self.routine_logs: dict[str, dict[str, Doc]] = defaultdict(dict)
        self.reviews: dict[str, dict[str, Doc]] = defaultdict(dict)
        self.grants: dict[str, Doc] = {}
        self.notes: dict[str, dict[str, Doc]] = defaultdict(dict)

    # ---- users ----------------------------------------------------------------------------------
    def get_user(self, uid: str) -> Doc | None:
        with self._lock:
            return _copy(self.users.get(uid))

    def save_profile(self, uid: str, profile: Doc, now_iso: str) -> None:
        with self._lock:
            user = self.users.setdefault(uid, {"createdAt": now_iso})
            user["profile"] = _copy(profile)
            user["updatedAt"] = now_iso

    # ---- assessments ----------------------------------------------------------------------------
    def get_assessment(self, uid: str, assessment_id: str, *, include_replay: bool = True) -> Doc | None:
        with self._lock:
            record = self.assessments[uid].get(assessment_id)
            if record is None:
                return None
            out = _copy(record)
            if not include_replay:
                out.pop("replay", None)
            return out

    def create_assessment(self, uid: str, record: Doc, routine: Doc | None) -> tuple[Doc, bool]:
        with self._lock:
            existing = self.assessments[uid].get(record["id"])
            if existing is not None:
                return _copy(existing), False
            self.assessments[uid][record["id"]] = _copy(record)
            if routine is not None:
                self.save_routine(uid, routine, make_current=True)
            return _copy(record), True

    def list_assessment_summaries(self, uid: str, limit: int, after: tuple[str, str] | None) -> list[Doc]:
        with self._lock:
            ordered = sorted(self.assessments[uid].values(), key=lambda r: (r["createdAt"], r["id"]), reverse=True)
            if after is not None:
                ordered = [r for r in ordered if (r["createdAt"], r["id"]) < after]
            return [summary_of(r) for r in ordered[:limit]]

    def list_assessments(self, uid: str, *, limit: int, include_replay: bool = False) -> list[Doc]:
        with self._lock:
            ordered = sorted(self.assessments[uid].values(), key=lambda r: (r["createdAt"], r["id"]), reverse=True)
            out = [_copy(r) for r in ordered[:limit]]
        if not include_replay:
            for record in out:
                record.pop("replay", None)
        return out

    def iter_assessments(self, uid: str, *, include_replay: bool = False, page_size: int = 20) -> Iterator[Doc]:
        with self._lock:
            ordered = sorted(self.assessments[uid].values(), key=lambda r: (r["createdAt"], r["id"]), reverse=True)
            ids = [r["id"] for r in ordered]
        for assessment_id in ids:
            record = self.get_assessment(uid, assessment_id, include_replay=include_replay)
            if record is not None:
                yield record

    def count_assessments(self, uid: str) -> int:
        with self._lock:
            return len(self.assessments[uid])

    def delete_assessment(self, uid: str, assessment_id: str) -> bool:
        with self._lock:
            if self.assessments[uid].pop(assessment_id, None) is None:
                return False
            for kind, baseline in list(self.baselines[uid].items()):
                if baseline.get("assessmentId") == assessment_id:
                    del self.baselines[uid][kind]
            for review_id, review in list(self.reviews[uid].items()):
                if review.get("assessmentId") == assessment_id:
                    del self.reviews[uid][review_id]
            return True

    # ---- baselines ------------------------------------------------------------------------------
    def list_baselines(self, uid: str) -> list[Doc]:
        with self._lock:
            return [_copy(b) for _, b in sorted(self.baselines[uid].items())]

    def get_baseline(self, uid: str, assessment_type: str) -> Doc | None:
        with self._lock:
            return _copy(self.baselines[uid].get(assessment_type))

    def put_baseline(self, uid: str, baseline: Doc) -> None:
        with self._lock:
            self.baselines[uid][baseline["type"]] = _copy(baseline)

    def delete_baseline(self, uid: str, assessment_type: str) -> bool:
        with self._lock:
            return self.baselines[uid].pop(assessment_type, None) is not None

    # ---- routines -------------------------------------------------------------------------------
    def save_routine(self, uid: str, plan: Doc, *, make_current: bool) -> None:
        with self._lock:
            self.routines[uid][plan["id"]] = _copy(plan)
            if make_current:
                self.users.setdefault(uid, {})["currentRoutineId"] = plan["id"]

    def get_routine(self, uid: str, routine_id: str) -> Doc | None:
        with self._lock:
            return _copy(self.routines[uid].get(routine_id))

    def get_current_routine(self, uid: str) -> Doc | None:
        with self._lock:
            current = (self.users.get(uid) or {}).get("currentRoutineId")
            return _copy(self.routines[uid].get(current)) if current else None

    def iter_routines(self, uid: str, *, page_size: int = 100) -> Iterator[Doc]:
        with self._lock:
            routines = [_copy(r) for r in self.routines[uid].values()]
        yield from sorted(routines, key=lambda r: r["createdAt"], reverse=True)

    def create_routine_log(self, uid: str, log: Doc) -> tuple[Doc, bool]:
        with self._lock:
            existing = self.routine_logs[uid].get(log["id"])
            if existing is not None:
                return _copy(existing), False
            self.routine_logs[uid][log["id"]] = _copy(log)
            return _copy(log), True

    def list_routine_logs(self, uid: str, since_iso: str | None = None, *, limit: int) -> list[Doc]:
        with self._lock:
            logs = [_copy(entry) for entry in self.routine_logs[uid].values()]
        if since_iso is not None:
            logs = [entry for entry in logs if entry["startedAt"] >= since_iso]
        newest = sorted(logs, key=lambda entry: (entry["startedAt"], entry["id"]), reverse=True)[:limit]
        return newest[::-1]

    def list_routine_logs_page(
        self, uid: str, *, since_iso: str | None = None, limit: int, after: tuple[str, str] | None = None
    ) -> list[Doc]:
        with self._lock:
            logs = [_copy(entry) for entry in self.routine_logs[uid].values()]
        if since_iso is not None:
            logs = [entry for entry in logs if entry["startedAt"] >= since_iso]
        ordered = sorted(logs, key=lambda entry: (entry["startedAt"], entry["id"]), reverse=True)
        if after is not None:
            ordered = [entry for entry in ordered if (entry["startedAt"], entry["id"]) < after]
        return ordered[:limit]

    def iter_routine_logs(self, uid: str, *, page_size: int = 500) -> Iterator[Doc]:
        with self._lock:
            logs = [_copy(entry) for entry in self.routine_logs[uid].values()]
        yield from sorted(logs, key=lambda entry: (entry["startedAt"], entry["id"]))

    # ---- reviews --------------------------------------------------------------------------------
    def add_review(self, uid: str, review: Doc) -> None:
        with self._lock:
            self.reviews[uid][review["id"]] = _copy(review)

    def list_reviews(self, uid: str, *, assessment_ids: Sequence[str] | None = None, limit: int) -> list[Doc]:
        if assessment_ids is not None and len(assessment_ids) > MAX_IN_VALUES:
            raise ValueError(f"at most {MAX_IN_VALUES} assessment ids")
        with self._lock:
            reviews = [_copy(r) for r in self.reviews[uid].values()]
        if assessment_ids is not None:
            wanted = set(assessment_ids)
            reviews = [r for r in reviews if r.get("assessmentId") in wanted]
        newest = sorted(reviews, key=lambda r: (r["createdAt"], r["id"]), reverse=True)[:limit]
        return newest[::-1]

    def iter_reviews(self, uid: str, *, page_size: int = 200) -> Iterator[Doc]:
        with self._lock:
            reviews = [_copy(r) for r in self.reviews[uid].values()]
        yield from sorted(reviews, key=lambda r: (r["createdAt"], r["id"]))

    def list_reviews_for_grant(self, owner_uid: str, grant_id: str, *, limit: int) -> list[Doc]:
        with self._lock:
            reviews = [_copy(r) for r in self.reviews[owner_uid].values() if r.get("grantId") == grant_id]
        return sorted(reviews, key=lambda r: (r["createdAt"], r["id"]))[:limit]

    # ---- passports ------------------------------------------------------------------------------
    def create_grant(self, grant: Doc) -> None:
        with self._lock:
            if grant["id"] in self.grants:
                raise ValueError("grant already exists")
            self.grants[grant["id"]] = _copy(grant)

    def get_grant(self, grant_id: str) -> Doc | None:
        with self._lock:
            return _copy(self.grants.get(grant_id))

    def list_grants_for_owner(self, owner_uid: str, *, limit: int, after: tuple[str, str] | None = None) -> list[Doc]:
        with self._lock:
            grants = [_copy(g) for g in self.grants.values() if g.get("ownerUid") == owner_uid]
        ordered = sorted(grants, key=lambda g: (g["createdAt"], g["id"]), reverse=True)
        if after is not None:
            ordered = [g for g in ordered if (g["createdAt"], g["id"]) < after]
        return ordered[:limit]

    def count_active_grants_for_owner(self, owner_uid: str, now_iso: str) -> int:
        with self._lock:
            return sum(
                1
                for g in self.grants.values()
                if g.get("ownerUid") == owner_uid
                and g.get("status") == "active"
                and str(g.get("expiresAt", "")) > now_iso
            )

    def list_active_grants_for_clinician(self, clinician_uid: str, now_iso: str, *, limit: int) -> list[Doc]:
        with self._lock:
            grants = [
                _copy(g)
                for g in self.grants.values()
                if g.get("clinicianUid") == clinician_uid
                and g.get("status") == "active"
                and str(g.get("expiresAt", "")) > now_iso
            ]
        # Firestore returns the matches in expiresAt order (the range-filtered field) before the limit applies.
        bounded = sorted(grants, key=lambda g: (g["expiresAt"], g["id"]))[:limit]
        return sorted(bounded, key=lambda g: (g["createdAt"], g["id"]), reverse=True)

    def update_grant(self, grant_id: str, fields: Doc) -> Doc | None:
        with self._lock:
            grant = self.grants.get(grant_id)
            if grant is None:
                return None
            grant.update(_copy(fields))
            return _copy(grant)

    def claim_grant(self, grant_id: str, clinician_uid: str, now_iso: str) -> tuple[ClaimOutcome, Doc | None]:
        with self._lock:
            grant = self.grants.get(grant_id)
            outcome = claim_decision(grant, clinician_uid, now_iso)
            if outcome is ClaimOutcome.OK and grant is not None and not grant.get("clinicianUid"):
                grant["clinicianUid"] = clinician_uid
                grant["claimedAt"] = now_iso
            return outcome, _copy(grant)

    def iter_grants_for_clinician(self, clinician_uid: str, *, page_size: int = 100) -> Iterator[Doc]:
        with self._lock:
            grants = [_copy(g) for g in self.grants.values() if g.get("clinicianUid") == clinician_uid]
        yield from sorted(grants, key=lambda g: g["id"])

    def release_clinician_grants(self, clinician_uid: str, now_iso: str) -> list[str]:
        with self._lock:
            released = []
            for grant_id, grant in self.grants.items():
                if grant.get("clinicianUid") != clinician_uid:
                    continue
                self.notes.pop(grant_id, None)
                if grant.get("status") != "revoked":
                    grant["status"] = "revoked"
                    grant["revokedAt"] = now_iso
                grant["clinicianUid"] = None
                released.append(grant_id)
            return sorted(released)

    def delete_grants(self, grant_ids: Sequence[str]) -> None:
        with self._lock:
            for grant_id in grant_ids:
                self.grants.pop(grant_id, None)
                self.notes.pop(grant_id, None)

    def add_note(self, grant_id: str, note: Doc) -> None:
        with self._lock:
            self.notes[grant_id][note["id"]] = _copy(note)

    def list_notes(self, grant_id: str, *, limit: int) -> list[Doc]:
        with self._lock:
            notes = [_copy(n) for n in self.notes[grant_id].values()]
        newest = sorted(notes, key=lambda n: (n["createdAt"], n["id"]), reverse=True)[:limit]
        return newest[::-1]

    def count_notes(self, grant_id: str) -> int:
        with self._lock:
            return len(self.notes.get(grant_id) or {})

    def delete_notes(self, grant_id: str) -> None:
        with self._lock:
            self.notes.pop(grant_id, None)

    # ---- account --------------------------------------------------------------------------------
    def revoke_grants_for_owner(self, owner_uid: str, now_iso: str) -> int:
        with self._lock:
            count = 0
            for grant in self.grants.values():
                if grant.get("ownerUid") == owner_uid and grant.get("status") != "revoked":
                    grant["status"] = "revoked"
                    grant["revokedAt"] = now_iso
                    count += 1
            return count

    def delete_user_data(self, uid: str) -> None:
        with self._lock:
            self.users.pop(uid, None)
            for collection in (self.assessments, self.baselines, self.routines, self.routine_logs, self.reviews):
                collection.pop(uid, None)
            for grant_id in [gid for gid, g in self.grants.items() if g.get("ownerUid") == uid]:
                self.grants.pop(grant_id, None)
                self.notes.pop(grant_id, None)

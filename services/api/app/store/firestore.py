"""Firestore implementation of `Store` (Admin SDK, server-side only).

Layout (docs/API.md):
    users/{uid}                                   profile, createdAt, updatedAt, currentRoutineId
    users/{uid}/assessments/{assessmentId}        {id, clientSessionId, type, view, createdAt, status, summary,
                                                   record (AssessmentRecord without replay), replayChunks}
    users/{uid}/assessments/{assessmentId}/replay/{i}   zlib-compressed JSON chunks of ReplayData
    users/{uid}/baselines/{type}
    users/{uid}/routines/{routineId}              RoutinePlan
    users/{uid}/routineLogs/{logId}
    users/{uid}/reviews/{reviewId}                ClinicianReview (+ grantId, internal; id derived from grant and
                                                   assessment, so a later review replaces the earlier one)
    passports/{sha256(token)}                     grant
    passports/{grantId}/notes/{noteId}            ClinicianNote

Why the replay is stored separately: Firestore forbids arrays that directly contain arrays (replay landmarks are
frames of 132 numbers) and limits documents to 1 MiB, so the replay is compressed and chunked.
Raw submission frames are never stored.

Every query is bounded: listings carry a limit, counts use count() aggregations, and iterations (the export)
read one page at a time with document cursors. The composite indexes these queries need are declared in
firebase/firestore.indexes.json.
"""

from __future__ import annotations

import contextlib
import functools
import json
import logging
import zlib
from collections.abc import Callable, Iterator, Sequence
from typing import Any, TypeVar

from app.config import Settings
from app.errors import NotConfigured, ServiceUnavailable
from app.firebase import firestore_client
from app.store.base import MAX_IN_VALUES, ClaimOutcome, Doc, claim_decision, summary_of

log = logging.getLogger("moveguard.store")

REPLAY_CHUNK_BYTES = 900_000
T = TypeVar("T")


def encode_replay(replay: Doc) -> list[bytes]:
    raw = json.dumps(replay, separators=(",", ":"), allow_nan=False).encode("utf-8")
    packed = zlib.compress(raw, 6)
    return [packed[i : i + REPLAY_CHUNK_BYTES] for i in range(0, len(packed), REPLAY_CHUNK_BYTES)] or [b""]


def decode_replay(chunks: list[bytes]) -> Doc:
    return json.loads(zlib.decompress(b"".join(chunks)).decode("utf-8"))


@contextlib.contextmanager
def _infrastructure_errors(operation: str) -> Iterator[None]:
    """Map infrastructure failures to safe API errors (no upstream details leave the service)."""
    from google.api_core import exceptions as gexc
    from google.auth.exceptions import DefaultCredentialsError

    try:
        yield
    except DefaultCredentialsError:
        log.error("firestore_credentials_missing", extra={"event": "firestore_credentials_missing"})
        raise NotConfigured("Data storage is not configured on this server.") from None
    except (gexc.GoogleAPICallError, gexc.RetryError) as exc:
        log.error(
            "firestore_error", extra={"event": "firestore_error", "error": type(exc).__name__, "detail": operation}
        )
        raise ServiceUnavailable() from None


def _guarded(method: Callable[..., T]) -> Callable[..., T]:
    @functools.wraps(method)
    def wrapper(*args: Any, **kwargs: Any) -> T:
        with _infrastructure_errors(method.__name__):
            return method(*args, **kwargs)

    return wrapper


def _guarded_iter(method: Callable[..., Iterator[T]]) -> Callable[..., Iterator[T]]:
    """`_guarded` for generators: errors raised while the caller iterates are mapped as well."""

    @functools.wraps(method)
    def wrapper(*args: Any, **kwargs: Any) -> Iterator[T]:
        with _infrastructure_errors(method.__name__):
            yield from method(*args, **kwargs)

    return wrapper


def _pages(query: Any, page_size: int) -> Iterator[list[Any]]:
    """Every document of an ordered `query`, `page_size` at a time. Snapshot cursors include the document name,
    so documents with equal sort values are neither skipped nor repeated at page boundaries."""
    last = None
    while True:
        page = query.limit(page_size)
        if last is not None:
            page = page.start_after(last)
        snaps = list(page.stream())
        if snaps:
            yield snaps
        if len(snaps) < page_size:
            return
        last = snaps[-1]


def _count(query: Any) -> int:
    """count() aggregation: billed as one read per 1,000 matching index entries, no documents transferred."""
    results = query.count(alias="n").get()
    return int(results[0][0].value) if results and results[0] else 0


class FirestoreStore:
    def __init__(self, settings: Settings, client: Any | None = None) -> None:
        self._settings = settings
        self._client = client

    @property
    def db(self) -> Any:
        if self._client is None:
            self._client = firestore_client(self._settings)
        return self._client

    # ---- refs -----------------------------------------------------------------------------------
    def _user(self, uid: str) -> Any:
        return self.db.collection("users").document(uid)

    def _sub(self, uid: str, name: str) -> Any:
        return self._user(uid).collection(name)

    def _grants(self) -> Any:
        return self.db.collection("passports")

    def _notes(self, grant_id: str) -> Any:
        return self._grants().document(grant_id).collection("notes")

    @staticmethod
    def _desc() -> str:
        from google.cloud.firestore import Query

        return Query.DESCENDING

    @staticmethod
    def _cmp(field: str, op: str, value: Any) -> Any:
        from google.cloud.firestore import FieldFilter

        return FieldFilter(field, op, value)

    @classmethod
    def _eq(cls, field: str, value: Any) -> Any:
        return cls._cmp(field, "==", value)

    # ---- users ----------------------------------------------------------------------------------
    @_guarded
    def get_user(self, uid: str) -> Doc | None:
        snap = self._user(uid).get()
        return snap.to_dict() if snap.exists else None

    @_guarded
    def save_profile(self, uid: str, profile: Doc, now_iso: str) -> None:
        ref = self._user(uid)
        if ref.get().exists:
            ref.update({"profile": profile, "updatedAt": now_iso})
        else:
            ref.set({"profile": profile, "createdAt": now_iso, "updatedAt": now_iso}, merge=True)

    # ---- assessments ----------------------------------------------------------------------------
    def _read_record(self, snap: Any, include_replay: bool) -> Doc:
        data = snap.to_dict() or {}
        record = dict(data.get("record") or {})
        if include_replay:
            chunks = [
                bytes(c.to_dict().get("data") or b"")
                for c in snap.reference.collection("replay").order_by("i").stream()
            ]
            if chunks:
                record["replay"] = decode_replay(chunks)
        return record

    @_guarded
    def get_assessment(self, uid: str, assessment_id: str, *, include_replay: bool = True) -> Doc | None:
        snap = self._sub(uid, "assessments").document(assessment_id).get()
        return self._read_record(snap, include_replay) if snap.exists else None

    @_guarded
    def create_assessment(self, uid: str, record: Doc, routine: Doc | None) -> tuple[Doc, bool]:
        from google.api_core import exceptions as gexc

        ref = self._sub(uid, "assessments").document(record["id"])
        body = {k: v for k, v in record.items() if k != "replay"}
        chunks = encode_replay(record.get("replay") or {})
        batch = self.db.batch()
        batch.create(
            ref,
            {
                "id": record["id"],
                "clientSessionId": record["clientSessionId"],
                "type": record["type"],
                "view": record["view"],
                "createdAt": record["createdAt"],
                "status": record["status"],
                "summary": summary_of(record),
                "record": body,
                "replayChunks": len(chunks),
                "replayEncoding": "zlib+json",
            },
        )
        for index, chunk in enumerate(chunks):
            batch.set(ref.collection("replay").document(str(index)), {"i": index, "data": chunk})
        if routine is not None:
            batch.set(self._sub(uid, "routines").document(routine["id"]), routine)
            batch.set(self._user(uid), {"currentRoutineId": routine["id"]}, merge=True)
        try:
            batch.commit()
        except gexc.Conflict:  # AlreadyExists: an earlier submission with the same clientSessionId won
            existing = self.get_assessment(uid, record["id"])
            if existing is None:
                raise
            return existing, False
        return record, True

    @_guarded
    def list_assessment_summaries(self, uid: str, limit: int, after: tuple[str, str] | None) -> list[Doc]:
        query = self._sub(uid, "assessments").order_by("createdAt", direction=self._desc())
        if after is not None:
            # createdAt has millisecond precision and assessments are rate limited per user, so ties at a page
            # boundary are practically impossible; the in-memory store also breaks ties by id.
            query = query.start_after({"createdAt": after[0]})
        query = query.select(["summary"]).limit(limit)
        return [snap.to_dict()["summary"] for snap in query.stream()]

    @_guarded
    def list_assessments(self, uid: str, *, limit: int, include_replay: bool = False) -> list[Doc]:
        query = self._sub(uid, "assessments").order_by("createdAt", direction=self._desc()).limit(limit)
        return [self._read_record(snap, include_replay) for snap in query.stream()]

    @_guarded_iter
    def iter_assessments(self, uid: str, *, include_replay: bool = False, page_size: int = 20) -> Iterator[Doc]:
        query = self._sub(uid, "assessments").order_by("createdAt", direction=self._desc())
        for page in _pages(query, page_size):
            for snap in page:
                yield self._read_record(snap, include_replay)

    @_guarded
    def count_assessments(self, uid: str) -> int:
        return _count(self._sub(uid, "assessments"))

    @_guarded
    def delete_assessment(self, uid: str, assessment_id: str) -> bool:
        ref = self._sub(uid, "assessments").document(assessment_id)
        if not ref.get().exists:
            return False
        self.db.recursive_delete(ref)
        batch = self.db.batch()
        for snap in self._sub(uid, "baselines").where(filter=self._eq("assessmentId", assessment_id)).stream():
            batch.delete(snap.reference)
        for snap in self._sub(uid, "reviews").where(filter=self._eq("assessmentId", assessment_id)).stream():
            batch.delete(snap.reference)
        batch.commit()
        return True

    # ---- baselines ------------------------------------------------------------------------------
    @_guarded
    def list_baselines(self, uid: str) -> list[Doc]:
        # Document ids are assessment types, so there is at most one per type; the limit is a backstop.
        items = [snap.to_dict() for snap in self._sub(uid, "baselines").limit(50).stream()]
        return sorted(items, key=lambda b: b["type"])

    @_guarded
    def get_baseline(self, uid: str, assessment_type: str) -> Doc | None:
        snap = self._sub(uid, "baselines").document(assessment_type).get()
        return snap.to_dict() if snap.exists else None

    @_guarded
    def put_baseline(self, uid: str, baseline: Doc) -> None:
        self._sub(uid, "baselines").document(baseline["type"]).set(baseline)

    @_guarded
    def delete_baseline(self, uid: str, assessment_type: str) -> bool:
        ref = self._sub(uid, "baselines").document(assessment_type)
        existed = ref.get().exists
        ref.delete()
        return existed

    # ---- routines -------------------------------------------------------------------------------
    @_guarded
    def save_routine(self, uid: str, plan: Doc, *, make_current: bool) -> None:
        batch = self.db.batch()
        batch.set(self._sub(uid, "routines").document(plan["id"]), plan)
        if make_current:
            batch.set(self._user(uid), {"currentRoutineId": plan["id"]}, merge=True)
        batch.commit()

    @_guarded
    def get_routine(self, uid: str, routine_id: str) -> Doc | None:
        snap = self._sub(uid, "routines").document(routine_id).get()
        return snap.to_dict() if snap.exists else None

    @_guarded
    def get_current_routine(self, uid: str) -> Doc | None:
        user = self._user(uid).get()
        current = (user.to_dict() or {}).get("currentRoutineId") if user.exists else None
        return self.get_routine(uid, current) if current else None

    @_guarded_iter
    def iter_routines(self, uid: str, *, page_size: int = 100) -> Iterator[Doc]:
        query = self._sub(uid, "routines").order_by("createdAt", direction=self._desc())
        for page in _pages(query, page_size):
            for snap in page:
                yield snap.to_dict()

    @_guarded
    def create_routine_log(self, uid: str, log_doc: Doc) -> tuple[Doc, bool]:
        from google.api_core import exceptions as gexc

        ref = self._sub(uid, "routineLogs").document(log_doc["id"])
        try:
            ref.create(log_doc)
        except gexc.Conflict:
            snap = ref.get()
            if not snap.exists:
                raise
            return snap.to_dict(), False
        return log_doc, True

    @_guarded
    def list_routine_logs(self, uid: str, since_iso: str | None = None, *, limit: int) -> list[Doc]:
        query = self._sub(uid, "routineLogs")
        if since_iso is not None:
            query = query.where(filter=self._cmp("startedAt", ">=", since_iso))
        query = query.order_by("startedAt", direction=self._desc()).limit(limit)
        return [snap.to_dict() for snap in query.stream()][::-1]

    @_guarded
    def list_routine_logs_page(
        self, uid: str, *, since_iso: str | None = None, limit: int, after: tuple[str, str] | None = None
    ) -> list[Doc]:
        # The single-field index on startedAt serves this query (range filter and order on the same field); the
        # document name breaks ties in the same direction, so a page boundary never skips or repeats a log.
        query = self._sub(uid, "routineLogs")
        if since_iso is not None:
            query = query.where(filter=self._cmp("startedAt", ">=", since_iso))
        query = query.order_by("startedAt", direction=self._desc()).order_by("__name__", direction=self._desc())
        if after is not None:
            query = query.start_after({"startedAt": after[0], "__name__": after[1]})
        return [snap.to_dict() for snap in query.limit(limit).stream()]

    @_guarded_iter
    def iter_routine_logs(self, uid: str, *, page_size: int = 500) -> Iterator[Doc]:
        for page in _pages(self._sub(uid, "routineLogs").order_by("startedAt"), page_size):
            for snap in page:
                yield snap.to_dict()

    # ---- reviews --------------------------------------------------------------------------------
    @_guarded
    def add_review(self, uid: str, review: Doc) -> None:
        self._sub(uid, "reviews").document(review["id"]).set(review)

    @_guarded
    def list_reviews(self, uid: str, *, assessment_ids: Sequence[str] | None = None, limit: int) -> list[Doc]:
        query = self._sub(uid, "reviews")
        if assessment_ids is not None:
            if not assessment_ids:
                return []
            if len(assessment_ids) > MAX_IN_VALUES:
                raise ValueError(f"at most {MAX_IN_VALUES} assessment ids")
            query = query.where(filter=self._cmp("assessmentId", "in", list(assessment_ids)))
        query = query.order_by("createdAt", direction=self._desc()).limit(limit)
        reviews = [snap.to_dict() for snap in query.stream()]
        return sorted(reviews, key=lambda r: (r["createdAt"], r["id"]))

    @_guarded_iter
    def iter_reviews(self, uid: str, *, page_size: int = 200) -> Iterator[Doc]:
        for page in _pages(self._sub(uid, "reviews").order_by("createdAt"), page_size):
            for snap in page:
                yield snap.to_dict()

    @_guarded
    def list_reviews_for_grant(self, owner_uid: str, grant_id: str, *, limit: int) -> list[Doc]:
        query = self._sub(owner_uid, "reviews").where(filter=self._eq("grantId", grant_id)).limit(limit)
        return sorted((snap.to_dict() for snap in query.stream()), key=lambda r: (r["createdAt"], r["id"]))

    # ---- passports ------------------------------------------------------------------------------
    @_guarded
    def create_grant(self, grant: Doc) -> None:
        self._grants().document(grant["id"]).create(grant)

    @_guarded
    def get_grant(self, grant_id: str) -> Doc | None:
        snap = self._grants().document(grant_id).get()
        return snap.to_dict() if snap.exists else None

    def _owner_grants(self, owner_uid: str) -> Any:
        # Index: passports (ownerUid ASC, createdAt DESC); the trailing __name__ order follows the last direction.
        return (
            self._grants()
            .where(filter=self._eq("ownerUid", owner_uid))
            .order_by("createdAt", direction=self._desc())
            .order_by("__name__", direction=self._desc())
        )

    @_guarded
    def list_grants_for_owner(self, owner_uid: str, *, limit: int, after: tuple[str, str] | None = None) -> list[Doc]:
        query = self._owner_grants(owner_uid)
        if after is not None:
            query = query.start_after({"createdAt": after[0], "__name__": after[1]})
        return [s.to_dict() for s in query.limit(limit).stream()]

    @_guarded
    def count_active_grants_for_owner(self, owner_uid: str, now_iso: str) -> int:
        # Index: passports (ownerUid ASC, status ASC, expiresAt ASC). expiresAt is an ISO-8601 string, which
        # orders like the time it represents.
        query = (
            self._grants()
            .where(filter=self._eq("ownerUid", owner_uid))
            .where(filter=self._eq("status", "active"))
            .where(filter=self._cmp("expiresAt", ">", now_iso))
        )
        return _count(query)

    @_guarded
    def list_active_grants_for_clinician(self, clinician_uid: str, now_iso: str, *, limit: int) -> list[Doc]:
        # Index: passports (clinicianUid ASC, status ASC, expiresAt ASC).
        query = (
            self._grants()
            .where(filter=self._eq("clinicianUid", clinician_uid))
            .where(filter=self._eq("status", "active"))
            .where(filter=self._cmp("expiresAt", ">", now_iso))
            .limit(limit)
        )
        grants = [s.to_dict() for s in query.stream()]
        return sorted(grants, key=lambda g: (g["createdAt"], g["id"]), reverse=True)

    @_guarded
    def update_grant(self, grant_id: str, fields: Doc) -> Doc | None:
        from google.api_core import exceptions as gexc

        ref = self._grants().document(grant_id)
        try:
            ref.update(fields)
        except gexc.NotFound:
            return None
        snap = ref.get()
        return snap.to_dict() if snap.exists else None

    @_guarded
    def claim_grant(self, grant_id: str, clinician_uid: str, now_iso: str) -> tuple[ClaimOutcome, Doc | None]:
        from google.cloud.firestore import transactional

        ref = self._grants().document(grant_id)

        @transactional
        def run(transaction: Any) -> tuple[ClaimOutcome, Doc | None]:
            # Reads before writes; no side effects (the function may be retried).
            snap = ref.get(transaction=transaction)
            grant = snap.to_dict() if snap.exists else None
            outcome = claim_decision(grant, clinician_uid, now_iso)
            if outcome is ClaimOutcome.OK and grant is not None and not grant.get("clinicianUid"):
                transaction.update(ref, {"clinicianUid": clinician_uid, "claimedAt": now_iso})
                grant = {**grant, "clinicianUid": clinician_uid, "claimedAt": now_iso}
            return outcome, grant

        return run(self.db.transaction())

    @_guarded_iter
    def iter_grants_for_clinician(self, clinician_uid: str, *, page_size: int = 100) -> Iterator[Doc]:
        query = self._grants().where(filter=self._eq("clinicianUid", clinician_uid)).order_by("__name__")
        for page in _pages(query, page_size):
            for snap in page:
                yield snap.to_dict()

    @_guarded
    def release_clinician_grants(self, clinician_uid: str, now_iso: str) -> list[str]:
        released: list[str] = []
        bound = self._grants().where(filter=self._eq("clinicianUid", clinician_uid)).limit(200)
        while True:  # each round unbinds what it read, so the next round starts from the remaining grants
            snaps = list(bound.stream())
            for snap in snaps:
                grant = snap.to_dict() or {}
                self.db.recursive_delete(snap.reference.collection("notes"))
                fields: Doc = {"clinicianUid": None}
                if grant.get("status") != "revoked":
                    fields.update({"status": "revoked", "revokedAt": now_iso})
                snap.reference.update(fields)
                released.append(snap.id)
            if len(snaps) < 200:
                return sorted(released)

    @_guarded
    def delete_grants(self, grant_ids: Sequence[str]) -> None:
        for grant_id in grant_ids:
            self.db.recursive_delete(self._grants().document(grant_id))  # the grant and its notes

    @_guarded
    def add_note(self, grant_id: str, note: Doc) -> None:
        self._notes(grant_id).document(note["id"]).set(note)

    @_guarded
    def list_notes(self, grant_id: str, *, limit: int) -> list[Doc]:
        query = self._notes(grant_id).order_by("createdAt", direction=self._desc()).limit(limit)
        return [s.to_dict() for s in query.stream()][::-1]

    @_guarded
    def count_notes(self, grant_id: str) -> int:
        return _count(self._notes(grant_id))

    @_guarded
    def delete_notes(self, grant_id: str) -> None:
        self.db.recursive_delete(self._notes(grant_id))

    # ---- account --------------------------------------------------------------------------------
    @_guarded
    def revoke_grants_for_owner(self, owner_uid: str, now_iso: str) -> int:
        count = 0
        for page in _pages(self._owner_grants(owner_uid), 200):
            batch = self.db.batch()
            changed = 0
            for snap in page:
                if (snap.to_dict() or {}).get("status") != "revoked":
                    batch.update(snap.reference, {"status": "revoked", "revokedAt": now_iso})
                    changed += 1
            if changed:
                batch.commit()
                count += changed
        return count

    @_guarded
    def delete_user_data(self, uid: str) -> None:
        self.db.recursive_delete(self._user(uid))
        owned = self._grants().where(filter=self._eq("ownerUid", uid)).limit(200)
        while True:  # each round deletes what it read, so the next round starts from the remaining grants
            snaps = list(owned.stream())
            for snap in snaps:
                self.db.recursive_delete(snap.reference)
            if len(snaps) < 200:
                return


class UnconfiguredStore:
    """Placeholder when Firebase is not configured. Authenticated routes already answer 503 before reaching
    the store; this guards any other path so data can never silently go to an unintended place."""

    def __getattr__(self, name: str) -> Any:
        def unavailable(*_args: Any, **_kwargs: Any) -> Any:
            raise NotConfigured("Data storage is not configured on this server.")

        return unavailable

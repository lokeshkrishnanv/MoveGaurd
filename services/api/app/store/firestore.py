"""Firestore implementation of `Store` (Admin SDK, server-side only).

Layout (docs/API.md):
    users/{uid}                                   profile, createdAt, updatedAt, currentRoutineId
    users/{uid}/assessments/{assessmentId}        {id, clientSessionId, type, view, createdAt, status, summary,
                                                   record (AssessmentRecord without replay), replayChunks}
    users/{uid}/assessments/{assessmentId}/replay/{i}   zlib-compressed JSON chunks of ReplayData
    users/{uid}/baselines/{type}
    users/{uid}/routines/{routineId}              RoutinePlan
    users/{uid}/routineLogs/{logId}
    users/{uid}/reviews/{reviewId}                ClinicianReview (+ grantId, clinicianUid; internal)
    passports/{sha256(token)}                     grant
    passports/{grantId}/notes/{noteId}            ClinicianNote

Why the replay is stored separately: Firestore forbids arrays that directly contain arrays (replay landmarks are
frames of 132 numbers) and limits documents to 1 MiB, so the replay is compressed and chunked.
Raw submission frames are never stored. No composite indexes are needed: multi-field orderings are done in
memory on small per-user result sets.
"""

from __future__ import annotations

import functools
import json
import logging
import zlib
from collections.abc import Callable
from typing import Any, TypeVar

from app.config import Settings
from app.errors import NotConfigured, ServiceUnavailable
from app.firebase import firestore_client
from app.store.base import ClaimOutcome, Doc, claim_decision, summary_of

log = logging.getLogger("moveguard.store")

REPLAY_CHUNK_BYTES = 900_000
T = TypeVar("T")


def encode_replay(replay: Doc) -> list[bytes]:
    raw = json.dumps(replay, separators=(",", ":"), allow_nan=False).encode("utf-8")
    packed = zlib.compress(raw, 6)
    return [packed[i : i + REPLAY_CHUNK_BYTES] for i in range(0, len(packed), REPLAY_CHUNK_BYTES)] or [b""]


def decode_replay(chunks: list[bytes]) -> Doc:
    return json.loads(zlib.decompress(b"".join(chunks)).decode("utf-8"))


def _guarded(method: Callable[..., T]) -> Callable[..., T]:
    """Map infrastructure failures to safe API errors (no upstream details leave the service)."""

    @functools.wraps(method)
    def wrapper(*args: Any, **kwargs: Any) -> T:
        from google.api_core import exceptions as gexc
        from google.auth.exceptions import DefaultCredentialsError

        try:
            return method(*args, **kwargs)
        except DefaultCredentialsError:
            log.error("firestore_credentials_missing", extra={"event": "firestore_credentials_missing"})
            raise NotConfigured("Data storage is not configured on this server.") from None
        except (gexc.GoogleAPICallError, gexc.RetryError) as exc:
            log.error(
                "firestore_error",
                extra={"event": "firestore_error", "error": type(exc).__name__, "detail": method.__name__},
            )
            raise ServiceUnavailable() from None

    return wrapper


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

    @staticmethod
    def _desc() -> str:
        from google.cloud.firestore import Query

        return Query.DESCENDING

    @staticmethod
    def _eq(field: str, value: Any) -> Any:
        from google.cloud.firestore import FieldFilter

        return FieldFilter(field, "==", value)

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
    def list_assessments(self, uid: str, *, include_replay: bool = False) -> list[Doc]:
        query = self._sub(uid, "assessments").order_by("createdAt", direction=self._desc())
        return [self._read_record(snap, include_replay) for snap in query.stream()]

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
        items = [snap.to_dict() for snap in self._sub(uid, "baselines").stream()]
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

    @_guarded
    def list_routines(self, uid: str) -> list[Doc]:
        query = self._sub(uid, "routines").order_by("createdAt", direction=self._desc())
        return [snap.to_dict() for snap in query.stream()]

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
    def list_routine_logs(self, uid: str, since_iso: str | None = None) -> list[Doc]:
        query = self._sub(uid, "routineLogs")
        if since_iso is not None:
            from google.cloud.firestore import FieldFilter

            query = query.where(filter=FieldFilter("startedAt", ">=", since_iso))
        logs = [snap.to_dict() for snap in query.order_by("startedAt").stream()]
        return logs

    # ---- reviews --------------------------------------------------------------------------------
    @_guarded
    def add_review(self, uid: str, review: Doc) -> None:
        self._sub(uid, "reviews").document(review["id"]).set(review)

    @_guarded
    def list_reviews(self, uid: str, assessment_id: str | None = None) -> list[Doc]:
        query = self._sub(uid, "reviews")
        if assessment_id is not None:
            query = query.where(filter=self._eq("assessmentId", assessment_id))
        reviews = [snap.to_dict() for snap in query.stream()]
        return sorted(reviews, key=lambda r: (r["createdAt"], r["id"]))

    # ---- passports ------------------------------------------------------------------------------
    @_guarded
    def create_grant(self, grant: Doc) -> None:
        self._grants().document(grant["id"]).create(grant)

    @_guarded
    def get_grant(self, grant_id: str) -> Doc | None:
        snap = self._grants().document(grant_id).get()
        return snap.to_dict() if snap.exists else None

    @_guarded
    def list_grants_for_owner(self, owner_uid: str) -> list[Doc]:
        grants = [s.to_dict() for s in self._grants().where(filter=self._eq("ownerUid", owner_uid)).stream()]
        return sorted(grants, key=lambda g: g["createdAt"], reverse=True)

    @_guarded
    def list_grants_for_clinician(self, clinician_uid: str) -> list[Doc]:
        grants = [s.to_dict() for s in self._grants().where(filter=self._eq("clinicianUid", clinician_uid)).stream()]
        return sorted(grants, key=lambda g: g["createdAt"], reverse=True)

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

    @_guarded
    def add_note(self, grant_id: str, note: Doc) -> None:
        self._grants().document(grant_id).collection("notes").document(note["id"]).set(note)

    @_guarded
    def list_notes(self, grant_id: str) -> list[Doc]:
        notes = [s.to_dict() for s in self._grants().document(grant_id).collection("notes").stream()]
        return sorted(notes, key=lambda n: (n["createdAt"], n["id"]))

    # ---- account --------------------------------------------------------------------------------
    @_guarded
    def revoke_grants_for_owner(self, owner_uid: str, now_iso: str) -> int:
        count = 0
        batch = self.db.batch()
        for snap in self._grants().where(filter=self._eq("ownerUid", owner_uid)).stream():
            if (snap.to_dict() or {}).get("status") != "revoked":
                batch.update(snap.reference, {"status": "revoked", "revokedAt": now_iso})
                count += 1
        if count:
            batch.commit()
        return count

    @_guarded
    def delete_user_data(self, uid: str) -> None:
        self.db.recursive_delete(self._user(uid))
        for snap in self._grants().where(filter=self._eq("ownerUid", uid)).stream():
            self.db.recursive_delete(snap.reference)


class UnconfiguredStore:
    """Placeholder when Firebase is not configured. Authenticated routes already answer 503 before reaching
    the store; this guards any other path so data can never silently go to an unintended place."""

    def __getattr__(self, name: str) -> Any:
        def unavailable(*_args: Any, **_kwargs: Any) -> Any:
            raise NotConfigured("Data storage is not configured on this server.")

        return unavailable

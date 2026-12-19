"""Account endpoints: identity, profile, data export and account deletion."""

from __future__ import annotations

import json
import logging
from collections.abc import Iterable, Iterator
from typing import Any

from app.auth import Principal
from app.container import Container
from app.errors import ApiError
from app.schemas.requests import ProfileIn
from app.services.assessments import public_review
from app.services.clinician import MAX_NOTES_PER_GRANT
from app.services.passports import public_grant
from app.store.base import Doc
from app.timeutil import iso

log = logging.getLogger("moveguard.account")

EXPORT_FORMAT = "moveguard-export-v1"
EXPORT_ASSESSMENT_PAGE = 10
"""Assessments (with decompressed replays, up to a few MB each) held in memory at a time while exporting."""
MAX_REVIEWS_PER_GRANT = 500


def me(container: Container, principal: Principal) -> Doc:
    user = container.store.get_user(principal.uid) or {}
    return {
        "uid": principal.uid,
        "email": principal.email,
        "emailVerified": principal.email_verified,
        "role": principal.role,
        "clinicianVerified": principal.is_verified_clinician,
        "profile": user.get("profile"),
    }


def save_profile(container: Container, principal: Principal, body: ProfileIn) -> Doc:
    profile = body.wire()
    container.store.save_profile(principal.uid, profile, iso(container.now()))
    return profile


def _json(value: Any) -> bytes:
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")


def _array(key: str, items: Iterable[Any]) -> Iterator[bytes]:
    yield b"," + _json(key) + b":["
    for index, item in enumerate(items):
        yield (b"," if index else b"") + _json(item)
    yield b"]"


def _owner_grants(container: Container, uid: str) -> Iterator[Doc]:
    after: tuple[str, str] | None = None
    while True:
        page = container.store.list_grants_for_owner(uid, limit=container.settings.passport_max_stored, after=after)
        yield from page
        if len(page) < container.settings.passport_max_stored:
            return
        after = (page[-1]["createdAt"], page[-1]["id"])


def _clinician_notes(container: Container, uid: str) -> Iterator[Doc]:
    for grant in container.store.iter_grants_for_clinician(uid):
        for note in container.store.list_notes(grant["id"], limit=MAX_NOTES_PER_GRANT):
            yield {"grantId": grant["id"], "id": note["id"], "createdAt": note["createdAt"], "text": note["text"]}


def _clinician_reviews(container: Container, uid: str) -> Iterator[Doc]:
    for grant in container.store.iter_grants_for_clinician(uid):
        reviews = container.store.list_reviews_for_grant(grant["ownerUid"], grant["id"], limit=MAX_REVIEWS_PER_GRANT)
        for review in reviews:
            yield {"grantId": grant["id"], **public_review(review)}


def export_data(container: Container, principal: Principal) -> tuple[str, Iterator[bytes]]:
    """Everything stored about the user, in API shapes, as one JSON document produced in chunks: collections are
    read one page at a time, so memory stays bounded however much the user has stored. Returns `(exportedAt,
    chunks)`; the small parts are read before the first chunk, so most failures are still ordinary error responses.

    Clinician notes written ABOUT the user are the clinician's working notes and are not part of the athlete's
    export; clinician reviews (shown to the athlete) are. What the user wrote AS a clinician on shares still bound
    to them is included under `clinicianNotes` and `clinicianReviews`."""
    uid = principal.uid
    store = container.store
    now_iso = iso(container.now())
    user = store.get_user(uid) or {}
    head = {
        "format": EXPORT_FORMAT,
        "exportedAt": now_iso,
        "account": {
            "uid": uid,
            "email": principal.email,
            "emailVerified": principal.email_verified,
            "role": principal.role,
            "clinicianVerified": principal.is_verified_clinician,
            "createdAt": user.get("createdAt"),
        },
        "profile": user.get("profile"),
        "baselines": store.list_baselines(uid),
        "currentRoutineId": user.get("currentRoutineId"),
    }

    def chunks() -> Iterator[bytes]:
        yield _json(head)[:-1]  # the object stays open for the collections below
        assessments = store.iter_assessments(uid, include_replay=True, page_size=EXPORT_ASSESSMENT_PAGE)
        yield from _array("assessments", assessments)
        yield from _array("routines", store.iter_routines(uid))
        yield from _array("routineLogs", store.iter_routine_logs(uid))
        yield from _array("reviews", (public_review(r) for r in store.iter_reviews(uid)))
        yield from _array("passports", (public_grant(g, now_iso) for g in _owner_grants(container, uid)))
        yield from _array("clinicianNotes", _clinician_notes(container, uid))
        yield from _array("clinicianReviews", _clinician_reviews(container, uid))
        yield b"}"

    return now_iso, chunks()


def _erase(container: Container, uid: str, now_iso: str) -> tuple[list[str], list[str]]:
    """Revoke the user's passports (access stops at once), release the shares bound to them as a clinician (their
    notes are deleted; reviews they wrote stay with the athlete without any reference to them), then delete
    `users/{uid}/**` and the user's passports with their notes. Returns (owned grant ids, released grant ids)."""
    store = container.store
    owned = [g["id"] for g in _owner_grants(container, uid)]
    store.revoke_grants_for_owner(uid, now_iso)
    released = store.release_clinician_grants(uid, now_iso)
    store.delete_user_data(uid)
    return owned, released


def delete_account(container: Container, principal: Principal) -> Doc:
    """Delete everything stored about and by the user, then the sign-in account, then sweep once more.

    Every step is idempotent: while the sign-in account exists the user can retry a partially failed deletion.
    Once it is deleted no new request can authenticate as the user (tokens are verified with revocation checks),
    and the final sweep removes what a concurrent request with a still-valid token wrote in the meantime:
    recreated user data or shares, notes added under the user's deleted shares, notes on shares they released."""
    uid = principal.uid
    now_iso = iso(container.now())
    owned, released = _erase(container, uid, now_iso)
    container.accounts.delete_user(uid)
    try:
        _erase(container, uid, now_iso)
        container.store.delete_grants(owned)  # notes written under deleted shares by a racing request
        for grant_id in released:
            container.store.delete_notes(grant_id)
    except ApiError as exc:
        # The account and its data are deleted; only writes that raced the deletion could remain.
        log.error("account_deletion_sweep_failed", extra={"event": "account_deletion_sweep_failed", "error": exc.code})
    log.info("account_deleted", extra={"event": "account_deleted"})
    return {"deleted": True}

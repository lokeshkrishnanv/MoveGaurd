"""Account endpoints: identity, profile, data export and account deletion."""

from __future__ import annotations

import logging

from app.auth import Principal
from app.container import Container
from app.schemas.requests import ProfileIn
from app.services.assessments import public_review
from app.services.passports import public_grant
from app.store.base import Doc
from app.timeutil import iso

log = logging.getLogger("moveguard.account")

EXPORT_FORMAT = "moveguard-export-v1"


def me(container: Container, principal: Principal) -> Doc:
    user = container.store.get_user(principal.uid) or {}
    return {
        "uid": principal.uid,
        "email": principal.email,
        "emailVerified": principal.email_verified,
        "role": principal.role,
        "clinicianVerified": principal.clinician_verified,
        "profile": user.get("profile"),
    }


def save_profile(container: Container, principal: Principal, body: ProfileIn) -> Doc:
    profile = body.wire()
    container.store.save_profile(principal.uid, profile, iso(container.now()))
    return profile


def export_data(container: Container, principal: Principal) -> Doc:
    """Everything stored about the user, in API shapes. Clinician notes are the clinician's working notes and are
    not part of the athlete's export; clinician reviews (shown to the athlete) are included."""
    uid = principal.uid
    store = container.store
    now_iso = iso(container.now())
    user = store.get_user(uid) or {}
    reviews = [public_review(r) for r in store.list_reviews(uid)]
    assessments = store.list_assessments(uid, include_replay=True)
    return {
        "format": EXPORT_FORMAT,
        "exportedAt": now_iso,
        "account": {
            "uid": uid,
            "email": principal.email,
            "emailVerified": principal.email_verified,
            "role": principal.role,
            "clinicianVerified": principal.clinician_verified,
            "createdAt": user.get("createdAt"),
        },
        "profile": user.get("profile"),
        "assessments": assessments,
        "baselines": store.list_baselines(uid),
        "routines": store.list_routines(uid),
        "currentRoutineId": user.get("currentRoutineId"),
        "routineLogs": store.list_routine_logs(uid),
        "reviews": reviews,
        "passports": [public_grant(g, now_iso) for g in store.list_grants_for_owner(uid)],
    }


def delete_account(container: Container, principal: Principal) -> Doc:
    """Revoke passports first (access stops immediately), then delete stored data, then the sign-in account.
    Every step is idempotent, so a retry completes a partially failed deletion."""
    uid = principal.uid
    now_iso = iso(container.now())
    container.store.revoke_grants_for_owner(uid, now_iso)
    container.store.delete_user_data(uid)
    container.accounts.delete_user(uid)
    log.info("account_deleted", extra={"event": "account_deleted"})
    return {"deleted": True}

"""Risk Passport grants (owner side) and the clinician claim.

Tokens are 32 random bytes (base64url), returned once at creation; only `sha256(token)` is stored and doubles as
the grant id. The share link is built by the client with the token in the URL fragment, so it never reaches
server logs. Claims are bound in a transaction: the first verified clinician wins; others get 403; revoked or
expired grants are 410.
"""

from __future__ import annotations

import logging
from datetime import timedelta

from app.auth import Principal
from app.container import Container
from app.errors import Conflict, Forbidden, Gone, NotFound, ValidationFailed
from app.ids import new_passport_token, token_hash
from app.schemas.requests import PassportCreateIn
from app.store.base import ClaimOutcome, Doc
from app.timeutil import iso

log = logging.getLogger("moveguard.passports")

GRANT_PUBLIC_FIELDS = ("id", "createdAt", "expiresAt", "scope", "assessmentIds", "include", "label", "lastViewedAt")


def effective_status(grant: Doc, now_iso: str) -> str:
    if grant.get("status") == "revoked":
        return "revoked"
    return "expired" if str(grant.get("expiresAt", "")) <= now_iso else "active"


def public_grant(grant: Doc, now_iso: str, token: str | None = None) -> Doc:
    """`PassportGrant` (never the owner or clinician uid; the token only at creation)."""
    out = {k: grant[k] for k in GRANT_PUBLIC_FIELDS if grant.get(k) is not None}
    out["status"] = effective_status(grant, now_iso)
    out["claimed"] = bool(grant.get("clinicianUid"))
    if token is not None:
        out["token"] = token
    return out


def create_passport(container: Container, principal: Principal, body: PassportCreateIn) -> Doc:
    store, uid = container.store, principal.uid
    now = container.now()
    now_iso = iso(now)
    active = [g for g in store.list_grants_for_owner(uid) if effective_status(g, now_iso) == "active"]
    if len(active) >= container.settings.passport_max_active:
        raise Conflict("You have reached the maximum number of active share links. Revoke one before creating another.")
    ids = list(body.assessment_ids) if body.scope == "selected" else []
    for index, assessment_id in enumerate(ids):
        if store.get_assessment(uid, assessment_id, include_replay=False) is None:
            raise ValidationFailed.at(f"assessmentIds.{index}", "Unknown assessment.")
    token = new_passport_token()
    grant: Doc = {
        "id": token_hash(token),
        "ownerUid": uid,
        "createdAt": now_iso,
        "expiresAt": iso(now + timedelta(days=body.expires_in_days)),
        "status": "active",
        "scope": body.scope,
        "assessmentIds": ids,
        "include": body.include.wire(),
        "clinicianUid": None,
        "claimedAt": None,
        "lastViewedAt": None,
        "revokedAt": None,
    }
    if body.label:
        grant["label"] = body.label
    store.create_grant(grant)
    log.info("passport_created", extra={"event": "passport_created"})
    return public_grant(grant, now_iso, token=token)


def list_passports(container: Container, principal: Principal) -> Doc:
    now_iso = iso(container.now())
    return {"items": [public_grant(g, now_iso) for g in container.store.list_grants_for_owner(principal.uid)]}


def owner_grant(container: Container, principal: Principal, grant_id: str) -> Doc:
    grant = container.store.get_grant(grant_id)
    if grant is None or grant.get("ownerUid") != principal.uid:
        raise NotFound()
    return grant


def revoke_passport(container: Container, principal: Principal, grant_id: str) -> Doc:
    grant = owner_grant(container, principal, grant_id)
    now_iso = iso(container.now())
    if grant.get("status") != "revoked":
        grant = container.store.update_grant(grant_id, {"status": "revoked", "revokedAt": now_iso}) or grant
        log.info("passport_revoked", extra={"event": "passport_revoked"})
    return public_grant(grant, now_iso)


def claim_passport(container: Container, principal: Principal, token: str) -> Doc:
    grant_id = token_hash(token)
    outcome, _grant = container.store.claim_grant(grant_id, principal.uid, iso(container.now()))
    log.info("passport_claim", extra={"event": "passport_claim", "outcome": outcome.value})
    if outcome is ClaimOutcome.NOT_FOUND:
        raise NotFound("This share link is not valid.")
    if outcome is ClaimOutcome.GONE:
        raise Gone()
    if outcome is ClaimOutcome.FORBIDDEN:
        raise Forbidden("This share link has already been opened by another clinician.")
    return {"grantId": grant_id}

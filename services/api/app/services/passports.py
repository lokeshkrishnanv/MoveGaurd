"""Risk Passport grants (owner side) and the clinician claim.

Tokens are 32 random bytes (base64url), returned once at creation; only `sha256(token)` is stored and doubles as
the grant id. The share link is built by the client with the token in the URL fragment, so it never reaches
server logs. Claims are bound in a transaction: the first verified clinician wins; others get 403; revoked or
expired grants are 410.

Creating a grant needs a verified email address and a recent sign-in (see the route), so a briefly controlled or
pre-registered account cannot quietly share its future data. Owners can revoke every grant at once.

Bounds: at most `PASSPORT_MAX_ACTIVE` active grants per owner (revoked and expired ones do not count) and at most
`PASSPORT_MAX_STORED` grants kept per owner. Creating a grant deletes, with their notes, the owner's revoked or
expired grants that ended more than `PASSPORT_RETENTION_DAYS` ago and the oldest ones beyond the stored cap, so
every listing of an owner's grants is bounded. Revoking a grant deletes its clinician notes at once.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta

from app.auth import Principal
from app.container import Container
from app.errors import Conflict, Forbidden, Gone, NotFound, ValidationFailed
from app.ids import decode_cursor, encode_cursor, new_passport_token, token_hash
from app.schemas.requests import PassportCreateIn
from app.store.base import ClaimOutcome, Doc
from app.timeutil import iso

log = logging.getLogger("moveguard.passports")

GRANT_PUBLIC_FIELDS = ("id", "createdAt", "expiresAt", "scope", "assessmentIds", "label", "claimedAt", "lastViewedAt")
INCLUDE_FLAGS = ("displayName", "activityContexts", "experienceLevel", "replay", "painReported")
"""`PassportInclude`. Grants stored before a flag existed lack it, which means it is off."""
LIST_PAGE_MAX = 50


def effective_status(grant: Doc, now_iso: str) -> str:
    if grant.get("status") == "revoked":
        return "revoked"
    return "expired" if str(grant.get("expiresAt", "")) <= now_iso else "active"


def include_of(grant: Doc) -> dict[str, bool]:
    """Every include flag of a grant; only an explicit stored `true` counts as on."""
    stored = grant.get("include") or {}
    return {flag: stored.get(flag) is True for flag in INCLUDE_FLAGS}


def public_grant(grant: Doc, now_iso: str, token: str | None = None) -> Doc:
    """`PassportGrant` (never the owner or clinician uid; the token only at creation). `claimedAt` and
    `lastViewedAt` tell the owner when a clinician opened the link and last read the report."""
    out = {k: grant[k] for k in GRANT_PUBLIC_FIELDS if grant.get(k) is not None}
    out["include"] = include_of(grant)
    out["status"] = effective_status(grant, now_iso)
    out["claimed"] = bool(grant.get("clinicianUid") or grant.get("claimedAt"))
    if token is not None:
        out["token"] = token
    return out


def _ended_at(grant: Doc) -> str:
    return str(grant.get("revokedAt") or grant.get("expiresAt") or "")


def prune_owner_grants(container: Container, owner_uid: str, now: datetime) -> list[str]:
    """Delete (with notes) the owner's inactive grants that ended before the retention cutoff, and the oldest
    inactive ones so that a new grant fits under `PASSPORT_MAX_STORED`. Reads at most that many grants."""
    settings = container.settings
    now_iso = iso(now)
    grants = container.store.list_grants_for_owner(owner_uid, limit=settings.passport_max_stored)  # newest first
    inactive = [g for g in grants if effective_status(g, now_iso) != "active"]
    cutoff = iso(now - timedelta(days=settings.passport_retention_days))
    doomed = [g["id"] for g in inactive if _ended_at(g) <= cutoff]
    for grant in reversed(inactive):  # oldest first
        if len(grants) - len(doomed) < settings.passport_max_stored:
            break
        if grant["id"] not in doomed:
            doomed.append(grant["id"])
    if doomed:
        container.store.delete_grants(doomed)
        log.info("passports_pruned", extra={"event": "passports_pruned", "count": len(doomed)})
    return doomed


def create_passport(container: Container, principal: Principal, body: PassportCreateIn) -> Doc:
    store, uid, settings = container.store, principal.uid, container.settings
    now = container.now()
    now_iso = iso(now)
    if store.count_active_grants_for_owner(uid, now_iso) >= settings.passport_max_active:
        raise Conflict("You have reached the maximum number of active share links. Revoke one before creating another.")
    ids = list(body.assessment_ids) if body.scope == "selected" else []
    for index, assessment_id in enumerate(ids):
        if store.get_assessment(uid, assessment_id, include_replay=False) is None:
            raise ValidationFailed.at(f"assessmentIds.{index}", "Unknown assessment.")
    prune_owner_grants(container, uid, now)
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


def list_passports(
    container: Container, principal: Principal, limit: int = LIST_PAGE_MAX, cursor: str | None = None
) -> Doc:
    """Newest first, one page. The stored cap keeps an owner's grants within one default page."""
    now_iso = iso(container.now())
    after = decode_cursor(cursor) if cursor else None
    grants = container.store.list_grants_for_owner(principal.uid, limit=limit + 1, after=after)
    next_cursor = None
    if len(grants) > limit:
        grants = grants[:limit]
        next_cursor = encode_cursor(grants[-1]["createdAt"], grants[-1]["id"])
    return {"items": [public_grant(g, now_iso) for g in grants], "nextCursor": next_cursor}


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
    # Nobody can read a revoked grant's notes again, so they are not kept (idempotent for retries).
    container.store.delete_notes(grant_id)
    return public_grant(grant, now_iso)


def revoke_all_passports(container: Container, principal: Principal) -> Doc:
    """Revoke every grant the owner has (for example after recovering the account) and delete their notes."""
    now_iso = iso(container.now())
    grants: list[Doc] = []
    after: tuple[str, str] | None = None
    while True:
        page = container.store.list_grants_for_owner(principal.uid, limit=LIST_PAGE_MAX, after=after)
        grants.extend(page)
        if len(page) < LIST_PAGE_MAX:
            break
        after = (page[-1]["createdAt"], page[-1]["id"])
    active = sum(1 for g in grants if effective_status(g, now_iso) == "active")
    container.store.revoke_grants_for_owner(principal.uid, now_iso)
    for grant in grants:
        container.store.delete_notes(grant["id"])
    log.info("passports_revoked_all", extra={"event": "passports_revoked_all", "count": active})
    return {"revoked": active}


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

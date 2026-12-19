"""Authentication and authorization dependencies.

`Authorization: Bearer <Firebase ID token>` is verified with the Admin SDK (`check_revoked=True`) in a
threadpool. Roles come only from custom claims (`role: "clinician"` + `clinicianVerified: true`, set by
`scripts/set_clinician_claims.py` after manual verification) and count only with a verified email address. If
Firebase is not configured, every authenticated endpoint answers `503 not_configured`: there is no bypass and no
development backdoor (the app refuses to start in production with Firebase emulator variables set).
"""

from __future__ import annotations

import logging
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any, Literal, Protocol

from fastapi import Depends, Request
from starlette.concurrency import run_in_threadpool

from app.config import Settings
from app.container import Container, get_container
from app.errors import (
    EmailVerificationRequired,
    Forbidden,
    NotConfigured,
    ReauthRequired,
    ServiceUnavailable,
    Unauthenticated,
)
from app.firebase import get_firebase_app
from app.professions import PROFESSION_LABELS
from app.ratelimit import client_rate_key

log = logging.getLogger("moveguard.auth")

_BEARER = re.compile(r"^[Bb]earer[ ]+([A-Za-z0-9_\-.=]{20,4096})[ ]*$")
_UID = re.compile(r"^[A-Za-z0-9_-]{1,128}$")


@dataclass(frozen=True, slots=True)
class Principal:
    uid: str
    email: str | None
    email_verified: bool
    role: Literal["athlete", "clinician"]
    clinician_verified: bool
    auth_time: int | None
    clinician_profession: str | None = None
    """Profession recorded at verification (`clinicianProfession` claim, from app.professions), or None."""

    @property
    def is_verified_clinician(self) -> bool:
        """Both clinician claims AND a verified email address. The claims are granted to one account whose
        verified address the operator confirmed (scripts/set_clinician_claims.py); an account whose address was
        never proven could belong to someone who signed up with a clinician's address."""
        return self.role == "clinician" and self.clinician_verified and self.email_verified


def principal_from_claims(claims: dict[str, Any]) -> Principal:
    uid = claims.get("uid") or claims.get("sub")
    if not isinstance(uid, str) or not _UID.match(uid):
        raise Unauthenticated()
    role: Literal["athlete", "clinician"] = "clinician" if claims.get("role") == "clinician" else "athlete"
    auth_time = claims.get("auth_time")
    email = claims.get("email")
    clinician_verified = role == "clinician" and claims.get("clinicianVerified") is True
    profession = claims.get("clinicianProfession")
    return Principal(
        uid=uid,
        email=email if isinstance(email, str) else None,
        email_verified=claims.get("email_verified") is True,
        role=role,
        clinician_verified=clinician_verified,
        auth_time=int(auth_time) if isinstance(auth_time, (int, float)) and not isinstance(auth_time, bool) else None,
        clinician_profession=(
            profession if clinician_verified and isinstance(profession, str) and profession in PROFESSION_LABELS else None
        ),
    )


class TokenVerifier(Protocol):
    @property
    def configured(self) -> bool: ...

    def verify(self, token: str) -> dict[str, Any]:
        """Return the verified claims or raise an `ApiError` (401/503). Blocking; run in a threadpool."""
        ...


class FirebaseTokenVerifier:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    @property
    def configured(self) -> bool:
        return self._settings.firebase_configured

    def verify(self, token: str) -> dict[str, Any]:
        from firebase_admin import auth
        from firebase_admin import exceptions as fb_exc
        from google.auth.exceptions import DefaultCredentialsError

        try:
            app = get_firebase_app(self._settings)
        except (ValueError, OSError):  # unreadable credentials file
            log.error("firebase_init_failed", extra={"event": "firebase_init_failed"})
            raise NotConfigured("Accounts are not configured on this server.") from None
        try:
            return auth.verify_id_token(
                token, app=app, check_revoked=True, clock_skew_seconds=self._settings.token_clock_skew_s
            )
        except (ValueError, auth.InvalidIdTokenError, auth.UserDisabledError, auth.UserNotFoundError):
            # InvalidIdTokenError covers expired and revoked tokens (subclasses).
            raise Unauthenticated() from None
        except auth.CertificateFetchError:
            log.error("auth_certificates_unavailable", extra={"event": "auth_certificates_unavailable"})
            raise ServiceUnavailable() from None
        except DefaultCredentialsError:
            log.error("firebase_credentials_missing", extra={"event": "firebase_credentials_missing"})
            raise NotConfigured("Accounts are not configured on this server.") from None
        except fb_exc.FirebaseError as exc:
            log.error("auth_unavailable", extra={"event": "auth_unavailable", "error": type(exc).__name__})
            raise ServiceUnavailable() from None


def bearer_token(request: Request) -> str | None:
    header = request.headers.get("authorization")
    if not header:
        return None
    match = _BEARER.match(header)
    return match.group(1) if match else None


async def require_user(request: Request, container: Container = Depends(get_container)) -> Principal:
    """Verify the bearer token, then apply the per-user limit.

    The token is verified before anything keyed by IP address, so a valid token is never refused because of
    other requests from the same address (a shared NAT, or every client at once when a load balancer's hops are
    misconfigured). Only failed verifications are counted per client IP: once an address has used up its
    failure budget, further failures from it get `429` instead of `401`.
    """
    settings = container.settings
    if not container.verifier.configured:
        raise NotConfigured("Accounts are not configured on this server.")
    token = bearer_token(request)
    try:
        if token is None:
            raise Unauthenticated()
        claims = await run_in_threadpool(container.verifier.verify, token)
        principal = principal_from_claims(claims)
    except Unauthenticated:
        ip = client_rate_key(request, settings)
        container.limiter.ensure_budget("auth_failures", ip, settings.rate_limit_auth_failures)
        container.limiter.record("auth_failures", ip, settings.rate_limit_auth_failures)
        raise
    container.limiter.check("user", principal.uid, settings.rate_limit_user)
    request.state.uid = principal.uid
    return principal


async def require_verified_email(principal: Principal = Depends(require_user)) -> Principal:
    """The account's email address is proven. Required before an account can share its data: otherwise someone who
    signed up with another person's address could attach a share to the account before its owner recovers it."""
    if not principal.email_verified:
        raise EmailVerificationRequired()
    return principal


async def require_verified_clinician(principal: Principal = Depends(require_user)) -> Principal:
    if not principal.is_verified_clinician:
        raise Forbidden("This area is only available to verified clinicians.")
    return principal


def require_recent_auth(max_age_s: int | None = None) -> Callable[..., Awaitable[Principal]]:
    """The token's `auth_time` (last real sign-in, not token refresh) must be recent; otherwise `reauth_required`
    and the client asks the user to re-enter their password."""

    async def dependency(
        principal: Principal = Depends(require_user), container: Container = Depends(get_container)
    ) -> Principal:
        max_age = max_age_s or container.settings.recent_auth_max_age_s
        now = container.now().timestamp()
        if principal.auth_time is None or now - principal.auth_time > max_age or principal.auth_time > now + 300:
            raise ReauthRequired()
        return principal

    return dependency


def user_rate_limit(
    bucket: Literal["assessments", "tts", "claim", "passports", "routine_logs"],
) -> Callable[..., Awaitable[None]]:
    """Extra per-route limit on top of the general per-user limit applied in `require_user`."""

    async def dependency(
        principal: Principal = Depends(require_user), container: Container = Depends(get_container)
    ) -> None:
        container.limiter.check(bucket, principal.uid, getattr(container.settings, f"rate_limit_{bucket}"))

    return dependency


async def public_rate_limit(request: Request, container: Container = Depends(get_container)) -> None:
    container.limiter.check("ip", client_rate_key(request, container.settings), container.settings.rate_limit_ip)

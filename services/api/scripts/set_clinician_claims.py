"""Grant, revoke or show the verified-clinician custom claims of a Firebase user.

Run by hand by an operator AFTER the manual verification described in services/api/README.md ("Clinician
verification"). This tool never runs automatically and is not reachable through the API.

    cd services/api
    .venv/Scripts/python scripts/set_clinician_claims.py show   --email <address>     # look the account up first
    .venv/Scripts/python scripts/set_clinician_claims.py grant  --uid <uid> --email <confirmed address> \
        --profession physiotherapist --verified-by "<operator name>" \
        --registration "<professional body and registration number>"
    .venv/Scripts/python scripts/set_clinician_claims.py revoke --uid <uid> --verified-by "<operator name>"

`grant` binds the role to exactly one account: the uid from `show` and the email address the operator confirmed
with the registered professional through contact details taken from the register (never details the applicant
supplied). It refuses when the account's address is a different one, is not verified, or the account is disabled.
`--profession` (optional, from a fixed list) is recorded only after checking that the registration is for that
profession; without it the athlete sees "Your clinician".

Requires FIREBASE_PROJECT_ID and Admin credentials (GOOGLE_APPLICATION_CREDENTIALS or ADC), read from the
environment or services/api/.env. Custom claims are merged (other claims are kept). After a change the user's
refresh tokens are revoked so the new role applies at their next sign-in; the API verifies tokens with
`check_revoked=True` and is the only way to MoveGuard data, so it refuses older tokens immediately.

Every command prints one JSON record. For grant and revoke it is the audit record (account identity, action,
operator, registration reference, UTC time and, for grant, a re-verification date): store it in the clinician
verification register. Names and registration numbers are deliberately NOT written into the token claims (claims
travel with every request).
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.professions import PROFESSION_LABELS  # noqa: E402

CLINICIAN_KEYS = ("role", "clinicianVerified", "clinicianProfession")
REVERIFY_AFTER = timedelta(days=365)


def build_claims(existing: dict[str, Any] | None, *, grant: bool, profession: str | None = None) -> dict[str, Any]:
    """Merged custom claims for a grant or a revocation; unrelated claims are preserved."""
    claims = {k: v for k, v in (existing or {}).items() if k not in CLINICIAN_KEYS}
    if grant:
        claims.update({"role": "clinician", "clinicianVerified": True})
        if profession:
            claims["clinicianProfession"] = profession
    return claims


def _iso(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def _iso_ms(ms: Any) -> str | None:
    if isinstance(ms, bool) or not isinstance(ms, (int, float)) or ms <= 0:
        return None
    return _iso(datetime.fromtimestamp(ms / 1000, UTC))


def identity(user: Any) -> dict[str, Any]:
    """What the operator must see before trusting an account: whose address it is, whether that address was
    proven, how the account signs in and how old it is."""
    metadata = getattr(user, "user_metadata", None)
    providers = {getattr(p, "provider_id", None) for p in getattr(user, "provider_data", None) or []}
    return {
        "uid": user.uid,
        "email": getattr(user, "email", None),
        "emailVerified": getattr(user, "email_verified", False) is True,
        "disabled": getattr(user, "disabled", False) is True,
        "providers": sorted(p for p in providers if isinstance(p, str)),
        "accountCreatedAt": _iso_ms(getattr(metadata, "creation_timestamp", None)),
        "lastSignInAt": _iso_ms(getattr(metadata, "last_sign_in_timestamp", None)),
    }


def same_address(a: str | None, b: str | None) -> bool:
    return bool(a) and bool(b) and str(a).strip().casefold() == str(b).strip().casefold()


def grant_refusal(account: dict[str, Any], confirmed_email: str) -> str | None:
    """Why this account must not receive clinician claims, or None."""
    if not same_address(account["email"], confirmed_email):
        return "The account's email address is not the address you confirmed with the clinician."
    if not account["emailVerified"]:
        return (
            "The account's email address is not verified, so the account may belong to someone else. Ask the "
            "clinician to verify it with the link sent at sign-up, then run grant again."
        )
    if account["disabled"]:
        return "The account is disabled."
    return None


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("action", choices=("grant", "revoke", "show"))
    parser.add_argument("--uid", help="the account's uid (required for grant; look it up with show --email)")
    parser.add_argument("--email", help="the verified address you confirmed with the clinician (required for grant)")
    parser.add_argument(
        "--profession", choices=sorted(PROFESSION_LABELS), help="profession of the checked registration"
    )
    parser.add_argument("--verified-by", help="operator who checked the registration (required for grant/revoke)")
    parser.add_argument("--registration", help="professional body and registration number that was checked")
    parser.add_argument("--dry-run", action="store_true", help="show what would change without writing")
    return parser


def _usage_error(args: argparse.Namespace) -> str | None:
    if not args.uid and not args.email:
        return "Give --uid or --email."
    if args.action != "show" and not args.verified_by:
        return "--verified-by is required for grant and revoke"
    if args.action == "grant":
        if not args.registration:
            return "--registration is required for grant (record what was verified)"
        if not (args.uid and args.email):
            return (
                "grant needs both --uid and --email: the account you looked up with show, and the verified address "
                "you confirmed with the clinician through contact details from the register"
            )
    elif args.profession:
        return "--profession is only used with grant"
    return None


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    problem = _usage_error(args)
    if problem:
        print(problem, file=sys.stderr)
        return 2

    from firebase_admin import auth

    from app.config import Settings
    from app.firebase import get_firebase_app

    settings = Settings()
    if not settings.firebase_configured:
        print("FIREBASE_PROJECT_ID is not set", file=sys.stderr)
        return 2
    app = get_firebase_app(settings)
    try:
        user = auth.get_user(args.uid, app=app) if args.uid else auth.get_user_by_email(args.email, app=app)
    except auth.UserNotFoundError:
        print("No such user", file=sys.stderr)
        return 1

    account = identity(user)
    current = dict(user.custom_claims or {})
    if args.uid and args.email and not same_address(account["email"], args.email) and args.action != "grant":
        print("--uid and --email belong to different accounts", file=sys.stderr)
        return 1
    if args.action == "show":
        print(json.dumps({**account, "claims": {k: current.get(k) for k in CLINICIAN_KEYS}}))
        return 0

    granting = args.action == "grant"
    if granting:
        refusal = grant_refusal(account, args.email)
        if refusal is not None:
            print(f"Refused: {refusal}", file=sys.stderr)
            print(json.dumps({**account, "action": "grant", "refused": refusal}))
            return 1

    claims = build_claims(current, grant=granting, profession=args.profession)
    now = datetime.now(UTC)
    record = {
        **account,
        "action": args.action,
        "verifiedBy": args.verified_by,
        "registration": args.registration,
        "profession": args.profession if granting else None,
        "at": _iso(now),
        "reverifyBy": _iso(now + REVERIFY_AFTER) if granting else None,
        "dryRun": args.dry_run,
        "claims": {k: claims.get(k) for k in CLINICIAN_KEYS},
    }
    if not args.dry_run:
        auth.set_custom_user_claims(user.uid, claims or None, app=app)
        auth.revoke_refresh_tokens(user.uid, app=app)
    print(json.dumps(record))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

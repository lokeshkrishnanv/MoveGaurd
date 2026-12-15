"""Grant, revoke or show the verified-clinician custom claims of a Firebase user.

Run by hand by an operator AFTER the manual verification described in services/api/README.md ("Clinician
verification"). This tool never runs automatically and is not reachable through the API.

    cd services/api
    .venv/Scripts/python scripts/set_clinician_claims.py grant  --uid <uid>  --verified-by "<operator name>" \
        --registration "<professional body and registration number>"
    .venv/Scripts/python scripts/set_clinician_claims.py grant  --email <address> --verified-by "<operator name>" ...
    .venv/Scripts/python scripts/set_clinician_claims.py revoke --uid <uid> --verified-by "<operator name>"
    .venv/Scripts/python scripts/set_clinician_claims.py show   --uid <uid>

Requires FIREBASE_PROJECT_ID and Admin credentials (GOOGLE_APPLICATION_CREDENTIALS or ADC), read from the
environment or services/api/.env. Custom claims are merged (other claims are kept). After a change the user's
refresh tokens are revoked so the new role applies at their next sign-in; the API verifies tokens with
`check_revoked=True`, so older tokens stop working immediately.

The command prints one JSON audit record (uid, action, operator, registration reference, UTC time). Store it in
the clinician verification register. Names and registration numbers are deliberately NOT written into the token
claims (claims travel with every request).
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

CLINICIAN_KEYS = ("role", "clinicianVerified")


def build_claims(existing: dict[str, Any] | None, *, grant: bool) -> dict[str, Any]:
    """Merged custom claims for a grant or a revocation; unrelated claims are preserved."""
    claims = {k: v for k, v in (existing or {}).items() if k not in CLINICIAN_KEYS}
    if grant:
        claims.update({"role": "clinician", "clinicianVerified": True})
    return claims


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("action", choices=("grant", "revoke", "show"))
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--uid")
    target.add_argument("--email")
    parser.add_argument("--verified-by", help="operator who checked the registration (required for grant/revoke)")
    parser.add_argument("--registration", help="professional body and registration number that was checked")
    parser.add_argument("--dry-run", action="store_true", help="show what would change without writing")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    if args.action != "show" and not args.verified_by:
        print("--verified-by is required for grant and revoke", file=sys.stderr)
        return 2
    if args.action == "grant" and not args.registration:
        print("--registration is required for grant (record what was verified)", file=sys.stderr)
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

    current = dict(user.custom_claims or {})
    if args.action == "show":
        print(json.dumps({"uid": user.uid, "claims": {k: current.get(k) for k in CLINICIAN_KEYS}}))
        return 0

    claims = build_claims(current, grant=args.action == "grant")
    record = {
        "uid": user.uid,
        "action": args.action,
        "verifiedBy": args.verified_by,
        "registration": args.registration,
        "at": datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z"),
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

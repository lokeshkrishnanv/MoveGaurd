"""Identifiers, passport tokens and opaque pagination cursors."""

from __future__ import annotations

import base64
import binascii
import hashlib
import json
import re
import secrets
import uuid

from app.errors import ValidationFailed

ID_PATTERN = r"^[A-Za-z0-9_-]{1,64}$"
_ID_RE = re.compile(ID_PATTERN)
_ISO_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$")


def new_id() -> str:
    return uuid.uuid4().hex


def derived_id(*parts: str) -> str:
    """Deterministic id for idempotency keys (e.g. uid + clientSessionId → assessment id)."""
    digest = hashlib.sha256("\x1f".join(parts).encode("utf-8")).hexdigest()
    return digest[:32]


def new_passport_token() -> str:
    """32 random bytes, base64url without padding (43 characters). Shown to the owner exactly once."""
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    """Only this digest is stored (as the grant document id); the token itself never is."""
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def is_valid_id(value: str) -> bool:
    return bool(_ID_RE.match(value))


def encode_cursor(created_at: str, doc_id: str) -> str:
    raw = json.dumps([created_at, doc_id], separators=(",", ":")).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def decode_cursor(cursor: str) -> tuple[str, str]:
    invalid = ValidationFailed.at("cursor", "Invalid cursor.")
    if len(cursor) > 200:
        raise invalid
    try:
        padded = cursor + "=" * (-len(cursor) % 4)
        value = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")))
    except (ValueError, binascii.Error, UnicodeError):
        raise invalid from None
    if (
        not isinstance(value, list)
        or len(value) != 2
        or not all(isinstance(v, str) for v in value)
        or not _ISO_RE.match(value[0])
        or not _ID_RE.match(value[1])
    ):
        raise invalid
    return value[0], value[1]

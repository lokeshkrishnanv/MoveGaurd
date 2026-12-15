"""Firebase Auth user administration used by account deletion (`DELETE /v1/me`)."""

from __future__ import annotations

import logging
from typing import Protocol

from app.config import Settings
from app.errors import NotConfigured, ServiceUnavailable
from app.firebase import get_firebase_app

log = logging.getLogger("moveguard.accounts")


class AccountAdmin(Protocol):
    def delete_user(self, uid: str) -> None:
        """Delete the sign-in account. Idempotent: an already deleted user is not an error."""
        ...


class FirebaseAccountAdmin:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def delete_user(self, uid: str) -> None:
        from firebase_admin import auth
        from firebase_admin import exceptions as fb_exc
        from google.auth.exceptions import DefaultCredentialsError

        app = get_firebase_app(self._settings)
        try:
            auth.delete_user(uid, app=app)
        except auth.UserNotFoundError:
            return
        except DefaultCredentialsError:
            raise NotConfigured("Accounts are not configured on this server.") from None
        except fb_exc.FirebaseError as exc:
            log.error("auth_delete_failed", extra={"event": "auth_delete_failed", "error": type(exc).__name__})
            raise ServiceUnavailable() from None

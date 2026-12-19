"""Firebase Admin SDK initialisation (lazy, once per process).

Credentials: on Cloud Run leave `GOOGLE_APPLICATION_CREDENTIALS` unset and the service account is used through
Application Default Credentials. Locally, point it at a service-account JSON key file (never commit it) or run
`gcloud auth application-default login`. Missing credentials surface on first use as
`google.auth.exceptions.DefaultCredentialsError`, which callers map to `503 not_configured`.
"""

from __future__ import annotations

import logging
import os
import threading
from collections.abc import Mapping
from typing import Any

from app.config import Settings
from app.errors import NotConfigured

log = logging.getLogger("moveguard.firebase")
_lock = threading.Lock()

EMULATOR_VARIABLES = (
    "FIREBASE_AUTH_EMULATOR_HOST",
    "FIRESTORE_EMULATOR_HOST",
    "FIREBASE_DATABASE_EMULATOR_HOST",
    "FIREBASE_STORAGE_EMULATOR_HOST",
    "FIREBASE_EMULATOR_HUB",
)
"""Process environment variables that switch the Admin SDK to local emulators. With
FIREBASE_AUTH_EMULATOR_HOST set, `verify_id_token` accepts unsigned, expired tokens with any uid and claims."""


def assert_no_emulators_in_production(settings: Settings, environ: Mapping[str, str] | None = None) -> None:
    """Refuse to start a production service (ENVIRONMENT=production, or any Cloud Run service: K_SERVICE is set)
    while a Firebase emulator variable is present in the process environment."""
    env = os.environ if environ is None else environ
    if not (settings.is_production or env.get("K_SERVICE")):
        return
    present = sorted(name for name in EMULATOR_VARIABLES if env.get(name))
    if present:
        log.critical(
            "emulator_settings_in_production",
            extra={"event": "emulator_settings_in_production", "detail": ",".join(present)},
        )
        raise RuntimeError(
            f"Refusing to start: {', '.join(present)} must not be set in production. With Firebase emulator "
            "variables the Admin SDK skips ID token signature checks and talks to local emulators."
        )


def get_firebase_app(settings: Settings) -> Any:
    if not settings.firebase_configured:
        raise NotConfigured("Accounts are not configured on this server.")
    import firebase_admin
    from firebase_admin import credentials

    with _lock:
        try:
            return firebase_admin.get_app()
        except ValueError:
            pass
        credential = None
        if settings.google_application_credentials:
            credential = credentials.Certificate(settings.google_application_credentials)
        app = firebase_admin.initialize_app(credential=credential, options={"projectId": settings.firebase_project_id})
        log.info("firebase_initialised", extra={"event": "firebase_initialised", "configured": True})
        return app


def firestore_client(settings: Settings) -> Any:
    from firebase_admin import firestore

    return firestore.client(app=get_firebase_app(settings))

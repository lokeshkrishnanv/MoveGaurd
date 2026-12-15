"""Firebase Admin SDK initialisation (lazy, once per process).

Credentials: on Cloud Run leave `GOOGLE_APPLICATION_CREDENTIALS` unset and the service account is used through
Application Default Credentials. Locally, point it at a service-account JSON key file (never commit it) or run
`gcloud auth application-default login`. Missing credentials surface on first use as
`google.auth.exceptions.DefaultCredentialsError`, which callers map to `503 not_configured`.
"""

from __future__ import annotations

import logging
import threading
from typing import Any

from app.config import Settings
from app.errors import NotConfigured

log = logging.getLogger("moveguard.firebase")
_lock = threading.Lock()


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

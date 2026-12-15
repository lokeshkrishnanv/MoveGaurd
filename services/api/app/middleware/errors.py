"""Last line of defence: any exception that escapes the routes becomes a generic `500 internal` envelope.

The exception is logged as its type and code locations only (no message, no locals, no request data), and it is
not re-raised, so the server does not print a traceback with possibly sensitive values either.
"""

from __future__ import annotations

import logging

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.errors import ApiError, error_body

log = logging.getLogger("moveguard.errors")


class UnhandledErrorMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        response_started = False

        async def tracking_send(message: Message) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, receive, tracking_send)
        except Exception as exc:  # noqa: BLE001 - this is the global safety net
            log.error("unhandled_exception", exc_info=exc, extra={"event": "unhandled_exception"})
            if response_started:
                return
            request_id = str(scope.get("state", {}).get("request_id", "unknown"))
            response = JSONResponse(error_body(ApiError.code, ApiError.default_message, request_id), status_code=500)
            await response(scope, receive, send)

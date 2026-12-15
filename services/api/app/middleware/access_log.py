"""One structured log line per request: method, route template (never the raw path or query), status, latency."""

from __future__ import annotations

import logging
import time

from starlette.types import ASGIApp, Message, Receive, Scope, Send

log = logging.getLogger("moveguard.access")


class AccessLogMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = time.perf_counter()
        status = 500

        async def send_capturing_status(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = int(message["status"])
            await send(message)

        try:
            await self.app(scope, receive, send_capturing_status)
        finally:
            route = scope.get("route")
            template = getattr(route, "path", None) or "unmatched"
            level = logging.ERROR if status >= 500 else logging.INFO
            log.log(
                level,
                "request",
                extra={
                    "event": "request",
                    "method": scope.get("method", ""),
                    "route": template,
                    "status": status,
                    "latencyMs": round((time.perf_counter() - started) * 1000, 1),
                },
            )

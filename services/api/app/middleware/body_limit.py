"""Request body size limit, enforced while the body streams in and before anything parses it.

- A declared `Content-Length` above the limit is rejected immediately (the body is never read).
- Otherwise the body is read chunk by chunk and counted; as soon as the running total exceeds the limit
  the request is answered with `413 payload_too_large` (chunked uploads without a length are covered).
- Accepted bodies are replayed to the application unchanged.

Per-route limits: `POST /v1/assessments` allows `MAX_ASSESSMENT_BYTES`; every other route `MAX_BODY_BYTES`.
"""

from __future__ import annotations

from collections.abc import Mapping

from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.errors import BadRequest, PayloadTooLarge, error_body


class BodyLimitMiddleware:
    def __init__(self, app: ASGIApp, *, default_limit: int, route_limits: Mapping[tuple[str, str], int]) -> None:
        self.app = app
        self.default_limit = default_limit
        self.route_limits = dict(route_limits)

    def limit_for(self, scope: Scope) -> int:
        path = str(scope.get("path", "/")).rstrip("/") or "/"
        return self.route_limits.get((str(scope.get("method", "GET")).upper(), path), self.default_limit)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        limit = self.limit_for(scope)
        declared = Headers(scope=scope).get("content-length")
        if declared is not None:
            try:
                declared_bytes = int(declared)
            except ValueError:
                await self._reject(scope, receive, send, BadRequest("The Content-Length header is invalid."))
                return
            if declared_bytes < 0:
                await self._reject(scope, receive, send, BadRequest("The Content-Length header is invalid."))
                return
            if declared_bytes > limit:
                await self._reject(scope, receive, send, PayloadTooLarge(_too_large_message(limit)))
                return

        chunks: list[bytes] = []
        total = 0
        more_body = True
        while more_body:
            message = await receive()
            if message["type"] == "http.disconnect":
                return  # the client went away; nothing to answer
            if message["type"] != "http.request":
                continue
            chunk = message.get("body", b"")
            total += len(chunk)
            if total > limit:
                await self._reject(scope, receive, send, PayloadTooLarge(_too_large_message(limit)))
                return
            if chunk:
                chunks.append(chunk)
            more_body = bool(message.get("more_body", False))

        body = b"".join(chunks)
        delivered = False

        async def replay() -> Message:
            nonlocal delivered
            if not delivered:
                delivered = True
                return {"type": "http.request", "body": body, "more_body": False}
            return await receive()

        await self.app(scope, replay, send)

    @staticmethod
    async def _reject(scope: Scope, receive: Receive, send: Send, error: BadRequest | PayloadTooLarge) -> None:
        request_id = str(scope.get("state", {}).get("request_id", "unknown"))
        response = JSONResponse(
            error_body(error.code, error.message, request_id),
            status_code=error.status_code,
            headers={"Connection": "close"},
        )
        await response(scope, receive, send)


def _too_large_message(limit: int) -> str:
    if limit >= 1024 * 1024:
        size = f"{limit / (1024 * 1024):.1f} MiB"
    else:
        size = f"{limit // 1024} KiB"
    return f"The request body is too large (limit {size})."

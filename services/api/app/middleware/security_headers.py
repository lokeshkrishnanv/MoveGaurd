"""Security headers on every response (including errors, CORS preflights and 413s).

`Cache-Control: no-store` is forced on responses to requests that carry credentials and is the default for
everything else unless a route explicitly allows caching (public, non-personal data only).
HSTS is sent only when the request reached us over HTTPS (directly, or per `X-Forwarded-Proto` when the
service is configured to trust its proxy).
"""

from __future__ import annotations

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

STATIC_HEADERS: tuple[tuple[str, str], ...] = (
    ("X-Content-Type-Options", "nosniff"),
    ("Referrer-Policy", "no-referrer"),
    ("X-Frame-Options", "DENY"),
    ("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"),
    (
        "Permissions-Policy",
        "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), "
        "payment=(), usb=(), interest-cohort=()",
    ),
    ("Cross-Origin-Opener-Policy", "same-origin"),
)
HSTS_VALUE = "max-age=63072000; includeSubDomains"


class SecurityHeadersMiddleware:
    def __init__(self, app: ASGIApp, *, trust_proxy: bool) -> None:
        self.app = app
        self.trust_proxy = trust_proxy

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        request_headers = Headers(scope=scope)
        has_credentials = "authorization" in request_headers
        https = scope.get("scheme") == "https"
        if not https and self.trust_proxy:
            forwarded = request_headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
            https = forwarded == "https"

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                for name, value in STATIC_HEADERS:
                    headers[name] = value
                if https:
                    headers["Strict-Transport-Security"] = HSTS_VALUE
                if has_credentials or "cache-control" not in headers:
                    headers["Cache-Control"] = "no-store"
            await send(message)

        await self.app(scope, receive, send_with_headers)

"""Pure ASGI middleware (no BaseHTTPMiddleware, so request bodies stream and scopes are shared).

Order, outermost first (see app.main.create_app): RequestId → SecurityHeaders → AccessLog → CORS → GZip →
BodyLimit → UnhandledError → FastAPI exception handling → routes.
"""

from app.middleware.access_log import AccessLogMiddleware
from app.middleware.body_limit import BodyLimitMiddleware
from app.middleware.errors import UnhandledErrorMiddleware
from app.middleware.request_id import RequestIdMiddleware
from app.middleware.security_headers import SecurityHeadersMiddleware

__all__ = [
    "AccessLogMiddleware",
    "BodyLimitMiddleware",
    "RequestIdMiddleware",
    "SecurityHeadersMiddleware",
    "UnhandledErrorMiddleware",
]

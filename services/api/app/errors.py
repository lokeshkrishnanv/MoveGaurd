"""Error model and global exception handlers.

Every error leaves the API as the documented envelope:
`{"error": {"code": "<snake_case>", "message": "<safe text>", "requestId": "<id>"}}` (+ `details` for 422).
Messages are fixed, human-readable texts. Input values, stack traces, tokens and upstream bodies are never
included. Validation details list only a `path` and an `issue`.
"""

from __future__ import annotations

import logging
import re
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("moveguard.errors")


class ApiError(Exception):
    status_code: int = 500
    code: str = "internal"
    default_message: str = "Something went wrong on our side. Please try again."

    def __init__(
        self,
        message: str | None = None,
        *,
        details: list[dict[str, str]] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        self.message = message or self.default_message
        super().__init__(self.message)
        self.details = details
        self.headers = headers or {}


class BadRequest(ApiError):
    status_code, code, default_message = 400, "bad_request", "The request could not be understood."


class Unauthenticated(ApiError):
    status_code, code, default_message = 401, "unauthenticated", "Please sign in to continue."


class ReauthRequired(ApiError):
    status_code, code, default_message = (
        401,
        "reauth_required",
        "Please confirm your password again to continue with this action.",
    )


class Forbidden(ApiError):
    status_code, code, default_message = 403, "forbidden", "You do not have access to this resource."


class EmailVerificationRequired(ApiError):
    status_code, code, default_message = (
        403,
        "email_verification_required",
        "Please verify your email address first, using the link we sent when you signed up.",
    )


class NotFound(ApiError):
    status_code, code, default_message = 404, "not_found", "We could not find what you were looking for."


class MethodNotAllowed(ApiError):
    status_code, code, default_message = 405, "method_not_allowed", "This method is not allowed here."


class Conflict(ApiError):
    status_code, code, default_message = 409, "conflict", "This request conflicts with the current state."


class Gone(ApiError):
    status_code, code, default_message = 410, "gone", "This link has expired or was revoked."


class PayloadTooLarge(ApiError):
    status_code, code, default_message = 413, "payload_too_large", "The request body is too large."


class ValidationFailed(ApiError):
    status_code, code, default_message = 422, "validation_error", "Some fields are missing or invalid."

    @classmethod
    def at(cls, path: str, issue: str, message: str | None = None) -> ValidationFailed:
        return cls(message, details=[{"path": path, "issue": issue}])


class RateLimited(ApiError):
    status_code, code, default_message = 429, "rate_limited", "Too many requests. Please wait a moment and try again."

    def __init__(self, retry_after_s: int, message: str | None = None) -> None:
        super().__init__(message, headers={"Retry-After": str(max(1, int(retry_after_s)))})
        self.retry_after_s = max(1, int(retry_after_s))


class NotConfigured(ApiError):
    status_code, code, default_message = 503, "not_configured", "This feature is not configured on this server."


class ServiceUnavailable(ApiError):
    status_code, code, default_message = (
        503,
        "service_unavailable",
        "A service we depend on is temporarily unavailable. Please try again shortly.",
    )


# ------------------------------------------------------------------------------------- envelope


def request_id_of(request: Request) -> str:
    return str(getattr(request.state, "request_id", "") or request.headers.get("x-request-id", "") or "unknown")


def error_body(code: str, message: str, request_id: str, details: list[dict[str, str]] | None = None) -> dict[str, Any]:
    error: dict[str, Any] = {"code": code, "message": message, "requestId": request_id}
    if details is not None:
        error["details"] = details
    return {"error": error}


def error_response(
    request: Request,
    status_code: int,
    code: str,
    message: str,
    *,
    details: list[dict[str, str]] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    return JSONResponse(
        error_body(code, message, request_id_of(request), details), status_code=status_code, headers=headers
    )


# ----------------------------------------------------------------------- validation details

_SAFE_SEGMENT = re.compile(r"^[A-Za-z0-9_]{1,64}$")
_MAX_DETAILS = 20

# Fixed issue texts by pydantic error type. Context values are our own constraints, never user input.
_ISSUES: dict[str, str] = {
    "missing": "Required.",
    "extra_forbidden": "Unknown field.",
    "string_type": "Must be a string.",
    "string_too_short": "Must have at least {min_length} characters.",
    "string_too_long": "Must have at most {max_length} characters.",
    "string_pattern_mismatch": "Has an invalid format.",
    "too_short": "Must have at least {min_length} items.",
    "too_long": "Must have at most {max_length} items.",
    "int_type": "Must be a whole number.",
    "int_parsing": "Must be a whole number.",
    "int_from_float": "Must be a whole number.",
    "float_type": "Must be a number.",
    "float_parsing": "Must be a number.",
    "finite_number": "Must be a finite number.",
    "bool_type": "Must be true or false.",
    "bool_parsing": "Must be true or false.",
    "greater_than": "Must be greater than {gt}.",
    "greater_than_equal": "Must be at least {ge}.",
    "less_than": "Must be less than {lt}.",
    "less_than_equal": "Must be at most {le}.",
    "literal_error": "Must be one of: {expected}.",
    "enum": "Must be one of: {expected}.",
    "list_type": "Must be a list.",
    "dict_type": "Must be an object.",
    "model_type": "Must be an object.",
    "model_attributes_type": "Must be an object.",
    "datetime_type": "Must be an ISO-8601 date-time.",
    "datetime_parsing": "Must be an ISO-8601 date-time.",
    "datetime_from_date_parsing": "Must be an ISO-8601 date-time.",
    "timezone_aware": "Must include a time zone (for example a trailing Z).",
    "uuid_type": "Must be a UUID.",
    "uuid_parsing": "Must be a UUID.",
    "uuid_version": "Must be a version 4 UUID.",
    "json_invalid": "Malformed JSON.",
    "json_type": "Must be valid JSON.",
    "set_type": "Must be a list.",
    "frozen_set_type": "Must be a list.",
}


def _path_of(loc: tuple[Any, ...] | list[Any]) -> str:
    parts = list(loc)
    if parts and parts[0] == "body":
        parts = parts[1:]
    segments = []
    for part in parts:
        if isinstance(part, int):
            segments.append(str(part))
        elif isinstance(part, str) and _SAFE_SEGMENT.match(part):
            segments.append(part)
        else:
            segments.append("*")  # e.g. a user-supplied dictionary key: never echoed
    return ".".join(segments) or "body"


def _issue_of(error: dict[str, Any]) -> str:
    kind = str(error.get("type", ""))
    if kind.startswith("mg_") or kind in ("value_error", "assertion_error"):
        # Raised by our own validators with fixed texts that never contain input values.
        msg = str(error.get("msg", ""))
        for prefix in ("Value error, ", "Assertion failed, "):
            if msg.startswith(prefix):
                msg = msg[len(prefix) :]
        return msg[:200] or "Invalid value."
    template = _ISSUES.get(kind)
    if template is None:
        return "Invalid value."
    ctx = error.get("ctx") or {}
    try:
        return template.format(**{k: v for k, v in ctx.items() if isinstance(v, (int, float, str))})
    except (KeyError, IndexError, ValueError):
        return template.split(":")[0].split("{")[0].strip() or "Invalid value."


def validation_details(errors: list[dict[str, Any]]) -> list[dict[str, str]]:
    details: list[dict[str, str]] = []
    for error in errors[:_MAX_DETAILS]:
        path = "body" if error.get("type") in ("json_invalid", "json_type") else _path_of(error.get("loc", ()))
        details.append({"path": path, "issue": _issue_of(error)})
    return details


# ----------------------------------------------------------------------------------- handlers

_HTTP_CODES: dict[int, type[ApiError]] = {
    400: BadRequest,
    401: Unauthenticated,
    403: Forbidden,
    404: NotFound,
    405: MethodNotAllowed,
    409: Conflict,
    410: Gone,
    413: PayloadTooLarge,
    422: ValidationFailed,
    429: RateLimited,
    503: ServiceUnavailable,
}


async def _api_error_handler(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, ApiError)
    return error_response(
        request, exc.status_code, exc.code, exc.message, details=exc.details, headers=exc.headers or None
    )


async def _validation_handler(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)
    details = validation_details(list(exc.errors()))
    return error_response(request, 422, ValidationFailed.code, ValidationFailed.default_message, details=details)


async def _http_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, StarletteHTTPException)
    cls = _HTTP_CODES.get(exc.status_code)
    if cls is RateLimited:
        retry = (exc.headers or {}).get("Retry-After", "60")
        return error_response(
            request, 429, RateLimited.code, RateLimited.default_message, headers={"Retry-After": str(retry)}
        )
    if cls is None:
        cls = ApiError if exc.status_code >= 500 else BadRequest
    status = exc.status_code if exc.status_code in _HTTP_CODES or exc.status_code >= 500 else 400
    headers = {"Allow": exc.headers["Allow"]} if exc.headers and "Allow" in exc.headers else None
    return error_response(request, status, cls.code, cls.default_message, headers=headers)


def install_exception_handlers(app: FastAPI) -> None:
    app.add_exception_handler(ApiError, _api_error_handler)
    app.add_exception_handler(RequestValidationError, _validation_handler)
    app.add_exception_handler(StarletteHTTPException, _http_exception_handler)

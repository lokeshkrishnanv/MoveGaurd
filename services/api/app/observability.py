"""Structured JSON logging (one object per line on stdout; Cloud Logging reads `severity` and `message`).

Rules enforced here and by callers:
- never log tokens, emails, landmark payloads, request/response bodies or Gemini prompts/outputs;
- exceptions are summarised as their type and code locations only (messages can carry input values).
"""

from __future__ import annotations

import contextvars
import json
import logging
import sys
import traceback
from datetime import UTC, datetime
from typing import Any

request_id_var: contextvars.ContextVar[str | None] = contextvars.ContextVar("request_id", default=None)

# Only these `extra=` keys are copied into the JSON line. Anything else passed by mistake is dropped.
_ALLOWED_EXTRA = frozenset(
    {
        "event",
        "method",
        "route",
        "status",
        "latencyMs",
        "bytes",
        "reason",
        "provider",
        "model",
        "outcome",
        "count",
        "compared",
        "mismatched",
        "missing",
        "file",
        "files",
        "upstreamStatus",
        "upstreamCode",
        "upstreamRequestId",
        "error",
        "bucket",
        "retryAfter",
        "source",
        "version",
        "environment",
        "configured",
        "detail",
    }
)

_STD_ATTRS = frozenset(vars(logging.LogRecord("x", 0, "x", 0, "x", None, None)).keys()) | {"message", "asctime"}


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "severity": record.levelname,
            "message": record.getMessage(),
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds").replace(
                "+00:00", "Z"
            ),
            "logger": record.name,
        }
        request_id = request_id_var.get()
        if request_id:
            payload["requestId"] = request_id
        for key, value in vars(record).items():
            if key in _STD_ATTRS or key not in _ALLOWED_EXTRA:
                continue
            payload[key] = value
        if record.exc_info and record.exc_info[0] is not None:
            payload["exception"] = exception_summary(record.exc_info[1])
        return json.dumps(payload, default=str, ensure_ascii=False)


def exception_summary(exc: BaseException | None, max_frames: int = 12) -> dict[str, Any]:
    """Type + code locations only. The exception message is deliberately omitted."""
    if exc is None:
        return {}
    frames = traceback.extract_tb(exc.__traceback__)[-max_frames:]
    return {
        "type": f"{type(exc).__module__}.{type(exc).__qualname__}",
        "frames": [f"{_short_path(f.filename)}:{f.lineno} in {f.name}" for f in frames],
    }


def _short_path(path: str) -> str:
    normalized = path.replace("\\", "/")
    for marker in ("/site-packages/", "/services/api/"):
        if marker in normalized:
            return normalized.split(marker, 1)[1]
    return normalized.rsplit("/", 2)[-1] if "/" in normalized else normalized


def configure_logging(level: str = "INFO") -> None:
    """Route the root logger (and uvicorn's) through the JSON formatter. Idempotent."""
    root = logging.getLogger()
    handler = next((h for h in root.handlers if getattr(h, "_moveguard", False)), None)
    if handler is None:
        handler = logging.StreamHandler(sys.stdout)
        handler._moveguard = True  # type: ignore[attr-defined]
        handler.setFormatter(JsonFormatter())
        root.addHandler(handler)
    root.setLevel(level)
    for name in ("uvicorn", "uvicorn.error"):
        logger = logging.getLogger(name)
        logger.handlers = []
        logger.propagate = True
    # Access logs come from our own middleware (route templates, no client IPs or query strings).
    access = logging.getLogger("uvicorn.access")
    access.handlers = []
    access.propagate = False
    access.disabled = True
    # Third-party libraries can log request details at DEBUG; keep them quiet.
    for noisy in ("httpx", "httpcore", "google", "urllib3", "google_genai"):
        logging.getLogger(noisy).setLevel(max(logging.WARNING, logging.getLevelName(level)))

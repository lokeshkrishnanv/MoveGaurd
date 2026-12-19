"""Calls into the analysis, risk, explanation and planner modules (Python ports of packages/core).

Callers pass the function looked up through its module at call time (e.g. `pipeline.analyze`), so tests can
monkeypatch the module attribute. The modules are implemented; `call_parity` remains a guard: should a function
raise `NotImplementedError` (for example in a partial build), the request gets an honest `503 not_configured`
instead of a crash or a fabricated result.
"""

from __future__ import annotations

import logging
import math
from collections.abc import Callable
from typing import Any, TypeVar

from app.errors import NotConfigured

log = logging.getLogger("moveguard.parity")
T = TypeVar("T")


def call_parity(fn: Callable[..., T], *args: Any, **kwargs: Any) -> T:
    try:
        return fn(*args, **kwargs)
    except NotImplementedError:
        log.error(
            "parity_unavailable",
            extra={"event": "parity_unavailable", "detail": f"{fn.__module__}.{getattr(fn, '__name__', '?')}"},
        )
        raise NotConfigured("Server-side movement analysis is not available on this server yet.") from None


def finite_json(value: Any) -> Any:
    """Copy of a JSON-like structure with non-finite floats replaced by None (stored data is always valid JSON)."""
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, dict):
        return {k: finite_json(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [finite_json(v) for v in value]
    return value

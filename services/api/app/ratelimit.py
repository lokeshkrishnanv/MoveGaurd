"""Sliding-window rate limiting.

Keys are `<bucket>:<uid>` for authenticated routes and `<bucket>:<client ip>` for public ones (the client IP
comes from `X-Forwarded-For` only when the service is configured to trust its proxy; see `client_ip`).
Limits come from settings (`RATE_LIMIT_*`, e.g. `120/minute`). A limited request gets `429 rate_limited` with
`Retry-After` (seconds, rounded up).

Deployment note: `InMemorySlidingWindow` is per process/instance. With N Cloud Run instances the effective limit
is up to N times the configured one. For strict global limits implement `RateLimitBackend` on a shared store
(e.g. Redis/Memorystore with a sorted set per key, or Firestore counters) and pass it to `create_app`.
"""

from __future__ import annotations

import ipaddress
import logging
import math
import threading
import time
from collections import OrderedDict, deque
from collections.abc import Callable
from typing import Protocol

from starlette.requests import Request

from app.config import RateLimit, Settings
from app.errors import RateLimited

log = logging.getLogger("moveguard.ratelimit")


class RateLimitBackend(Protocol):
    def hit(self, key: str, limit: int, window_s: float, now: float) -> float | None:
        """Atomically record a request unless the window is full. Returns seconds until a slot frees, or None."""
        ...

    def peek(self, key: str, limit: int, window_s: float, now: float) -> float | None:
        """Like `hit` but never records."""
        ...

    def add(self, key: str, window_s: float, now: float) -> None:
        """Record an event unconditionally (used for counting authentication failures)."""
        ...


class InMemorySlidingWindow:
    """Sliding-window log per key (timestamps in a deque), bounded memory via LRU eviction of idle keys."""

    def __init__(self, max_keys: int = 20_000, max_events_per_key: int = 10_000) -> None:
        self._buckets: OrderedDict[str, deque[float]] = OrderedDict()
        self._lock = threading.Lock()
        self._max_keys = max_keys
        self._max_events = max_events_per_key

    def _bucket(self, key: str, window_s: float, now: float) -> deque[float]:
        events = self._buckets.get(key)
        if events is None:
            events = deque()
            self._buckets[key] = events
            while len(self._buckets) > self._max_keys:
                self._buckets.popitem(last=False)
        else:
            self._buckets.move_to_end(key)
        horizon = now - window_s
        while events and events[0] <= horizon:
            events.popleft()
        return events

    def hit(self, key: str, limit: int, window_s: float, now: float) -> float | None:
        with self._lock:
            events = self._bucket(key, window_s, now)
            if len(events) >= limit:
                return max(0.0, events[-limit] + window_s - now)
            events.append(now)
            return None

    def peek(self, key: str, limit: int, window_s: float, now: float) -> float | None:
        with self._lock:
            events = self._bucket(key, window_s, now)
            if len(events) >= limit:
                return max(0.0, events[-limit] + window_s - now)
            return None

    def add(self, key: str, window_s: float, now: float) -> None:
        with self._lock:
            events = self._bucket(key, window_s, now)
            events.append(now)
            while len(events) > self._max_events:
                events.popleft()


class RateLimiter:
    def __init__(
        self,
        backend: RateLimitBackend | None = None,
        *,
        enabled: bool = True,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.backend: RateLimitBackend = backend or InMemorySlidingWindow()
        self.enabled = enabled
        self._clock = clock

    def check(self, bucket: str, key: str, rule: RateLimit) -> None:
        if not self.enabled:
            return
        retry = self.backend.hit(f"{bucket}:{key}", rule.limit, rule.window_s, self._clock())
        if retry is not None:
            self._limited(bucket, retry)

    def ensure_budget(self, bucket: str, key: str, rule: RateLimit) -> None:
        if not self.enabled:
            return
        retry = self.backend.peek(f"{bucket}:{key}", rule.limit, rule.window_s, self._clock())
        if retry is not None:
            self._limited(bucket, retry)

    def record(self, bucket: str, key: str, rule: RateLimit) -> None:
        if self.enabled:
            self.backend.add(f"{bucket}:{key}", rule.window_s, self._clock())

    @staticmethod
    def _limited(bucket: str, retry: float) -> None:
        retry_after = max(1, math.ceil(retry))
        log.info("rate_limited", extra={"event": "rate_limited", "bucket": bucket, "retryAfter": retry_after})
        raise RateLimited(retry_after)


def client_ip(request: Request, settings: Settings) -> str:
    """The caller's IP. `X-Forwarded-For` is honoured only behind a trusted proxy: we take the entry appended by
    the outermost trusted hop (counting from the right), which a client cannot forge."""
    if settings.trust_proxy:
        parts = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
        if parts:
            hops = settings.trusted_proxy_hops
            candidate = parts[-hops] if len(parts) >= hops else parts[0]
            try:
                return str(ipaddress.ip_address(candidate))
            except ValueError:
                pass
    return request.client.host if request.client else "unknown"

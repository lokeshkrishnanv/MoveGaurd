"""Sliding-window rate limiting.

Keys are `<bucket>:<uid>` for authenticated routes and `<bucket>:<client ip>` for public ones and failed sign-ins
(the client IP comes from `X-Forwarded-For` only when the service is configured to trust its proxy, see
`client_ip`; IPv6 clients are keyed by their /64 network, see `ip_rate_key`). Each bucket has its own bounded key
store, so churn in one bucket cannot evict another bucket's counters.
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
    """Sliding-window log per key (timestamps in a deque) with bounded memory.

    Keys are partitioned by bucket (the part before the first `:`, for example `assessments` or `auth_failures`),
    and each bucket keeps at most `max_keys` keys, evicting its own least recently used ones. A flood of new keys
    in one bucket, such as per-IP keys from many addresses, therefore never evicts another bucket's counters, such
    as a user's hourly assessment budget. `peek` never creates keys.
    """

    def __init__(self, max_keys: int = 20_000, max_events_per_key: int = 10_000) -> None:
        self._partitions: dict[str, OrderedDict[str, deque[float]]] = {}
        self._lock = threading.Lock()
        self._max_keys = max_keys
        self._max_events = max_events_per_key

    def _events(self, key: str, window_s: float, now: float, *, create: bool) -> deque[float] | None:
        partition = self._partitions.setdefault(key.split(":", 1)[0], OrderedDict())
        events = partition.get(key)
        if events is None:
            if not create:
                return None
            events = deque()
            partition[key] = events
            while len(partition) > self._max_keys:
                partition.popitem(last=False)
        else:
            partition.move_to_end(key)
        horizon = now - window_s
        while events and events[0] <= horizon:
            events.popleft()
        return events

    def hit(self, key: str, limit: int, window_s: float, now: float) -> float | None:
        with self._lock:
            events = self._events(key, window_s, now, create=True)
            assert events is not None
            if len(events) >= limit:
                return max(0.0, events[-limit] + window_s - now)
            events.append(now)
            return None

    def peek(self, key: str, limit: int, window_s: float, now: float) -> float | None:
        with self._lock:
            events = self._events(key, window_s, now, create=False)
            if events is not None and len(events) >= limit:
                return max(0.0, events[-limit] + window_s - now)
            return None

    def add(self, key: str, window_s: float, now: float) -> None:
        with self._lock:
            events = self._events(key, window_s, now, create=True)
            assert events is not None
            events.append(now)
            while len(events) > self._max_events:
                events.popleft()

    def key_count(self, bucket: str) -> int:
        with self._lock:
            return len(self._partitions.get(bucket) or ())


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


_short_chain_warned = False


def _warn_short_chain(entries: int, hops: int) -> None:
    global _short_chain_warned
    if not _short_chain_warned:
        _short_chain_warned = True
        log.warning(
            "proxy_chain_shorter_than_configured",
            extra={"event": "proxy_chain_shorter_than_configured", "count": entries, "detail": f"hops={hops}"},
        )


def client_ip(request: Request, settings: Settings) -> str:
    """The caller's IP address, the key of the per-IP rate limits.

    `X-Forwarded-For` is honoured only behind trusted proxies (`settings.trust_proxy`). Each proxy appends the
    address it received the request from, so the entry `TRUSTED_PROXY_HOPS` positions from the right is the
    address the outermost trusted proxy saw; entries further left were written by the client and are ignored.
    Cloud Run alone appends one entry (hops 1). An external Application Load Balancer in front of Cloud Run
    appends `<client>,<load balancer>` (hops 2; the service must then accept traffic only from the load
    balancer, otherwise a direct caller could prepend an entry of its choice).

    A header with fewer entries than configured did not pass every trusted proxy (for example a direct request
    while a load balancer is configured): the right-most entry, written by the nearest proxy, is used and a
    warning is logged once. Without a usable header the TCP peer address is used.
    """
    if settings.trust_proxy:
        parts = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
        if parts:
            hops = settings.trusted_proxy_hops
            if len(parts) >= hops:
                candidate = parts[-hops]
            else:
                _warn_short_chain(len(parts), hops)
                candidate = parts[-1]
            try:
                return str(ipaddress.ip_address(candidate))
            except ValueError:
                pass
    return request.client.host if request.client else "unknown"


def ip_rate_key(address: str) -> str:
    """Key for per-IP limits: IPv4 addresses as they are, IPv6 clients by their /64 network. One host usually
    controls a whole /64, so per-address keys would let it multiply its budget and churn keys at will."""
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return address
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:
            return str(ip.ipv4_mapped)
        return str(ipaddress.IPv6Network((ip, 64), strict=False))
    return str(ip)


def client_rate_key(request: Request, settings: Settings) -> str:
    return ip_rate_key(client_ip(request, settings))

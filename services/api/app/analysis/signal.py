"""Numeric building blocks with NumPy/SciPy semantics (ANALYSIS_SPEC §3.5, §3.6, §6, §15 note 6).

Mirrors packages/core/src/analysis/signal.ts. NaN marks a missing sample everywhere. Where the TypeScript code
spells out an arithmetic order (the Savitzky–Golay sums, percentile interpolation, running sums) this module uses the
same order, so both implementations produce the same smoothed coordinates and rep boundaries bit for bit; the
results equal `scipy.signal.savgol_filter(x, 7, 2, mode='nearest')` and `numpy.percentile` up to rounding (tested).
"""

from __future__ import annotations

import math
from collections.abc import Iterable
from typing import Literal

import numpy as np
from scipy.ndimage import maximum_filter1d, minimum_filter1d

from app.analysis.constants import MIN_FINITE_RATIO, SG_COEFFS, SG_HALF, SG_WINDOW

Series = np.ndarray
"""1-D float64 array on the 30 Hz grid."""

_SG = np.asarray(SG_COEFFS, dtype=np.float64)


def nan_series(n: int) -> Series:
    return np.full(n, np.nan, dtype=np.float64)


def as_series(values: Iterable[float | None] | np.ndarray) -> np.ndarray:
    """float64 array; None becomes NaN."""
    if isinstance(values, np.ndarray):
        return values.astype(np.float64, copy=False)
    return np.asarray([np.nan if v is None else v for v in values], dtype=np.float64)


def finite_values(values: Iterable[float | None] | np.ndarray) -> np.ndarray:
    """The finite values, in order (copy)."""
    arr = as_series(values)
    return arr[np.isfinite(arr)]


def run_bounds(finite: np.ndarray) -> list[tuple[int, int]]:
    """Inclusive `(start, end)` of every maximal run of True values."""
    if finite.size == 0:
        return []
    edges = np.diff(np.concatenate(([0], finite.astype(np.int8), [0])))
    starts = np.flatnonzero(edges == 1)
    ends = np.flatnonzero(edges == -1) - 1
    return [(int(a), int(b)) for a, b in zip(starts, ends, strict=True)]


def savgol_runs(values: np.ndarray) -> Series:
    """Savitzky–Golay smoothing, window 7, polyorder 2, on each contiguous finite run of length ≥ 7.

    Shorter runs are copied unchanged; non-finite samples become NaN. Inside a run this is SciPy
    `savgol_filter(run, 7, 2, mode='nearest')`: interior samples use `(-2, 3, 6, 7, 6, 3, -2) / 21` and the three
    samples at each end repeat the run's edge value, in the TypeScript summation order.
    """
    x = np.asarray(values, dtype=np.float64)
    finite = np.isfinite(x)
    out = np.where(finite, x, np.nan)
    for i, j in run_bounds(finite):
        if j - i + 1 < SG_WINDOW:
            continue
        r = x[i : j + 1]
        out[i + SG_HALF : j - SG_HALF + 1] = (
            -2 * (r[0:-6] + r[6:]) + 3 * (r[1:-5] + r[5:-1]) + 6 * (r[2:-4] + r[4:-2]) + 7 * r[3:-3]
        ) / 21
        ks = np.array([i, i + 1, i + 2, j - 2, j - 1, j])
        acc = np.zeros(ks.size, dtype=np.float64)
        for m in range(-SG_HALF, SG_HALF + 1):
            acc = acc + _SG[m + SG_HALF] * x[np.clip(ks + m, i, j)]
        out[ks] = acc
    return out


def js_hypot(*components: np.ndarray | float) -> np.ndarray:
    """Element-wise `Math.hypot` as V8 computes it (normalise by the largest magnitude, compensated sum of squares).

    Distances and torso/leg lengths then equal the TypeScript values exactly, so the body scale and every threshold
    decision built on it match. NaN when a component is NaN (and none is infinite); infinity wins over NaN.
    """
    arrays = [np.abs(np.asarray(c, dtype=np.float64)) for c in components]
    largest = arrays[0]
    any_nan = np.isnan(arrays[0])
    for a in arrays[1:]:
        largest = np.fmax(largest, a)
        any_nan = any_nan | np.isnan(a)
    with np.errstate(invalid="ignore", divide="ignore"):
        total = np.zeros_like(largest)
        compensation = np.zeros_like(largest)
        for a in arrays:
            n = a / largest
            summand = n * n - compensation
            preliminary = total + summand
            compensation = (preliminary - total) - summand
            total = preliminary
        out = np.sqrt(total) * largest
    out = np.where(largest == 0, 0.0, out)
    out = np.where(any_nan, np.nan, out)
    return np.where(largest == np.inf, np.inf, out)


def gradient(s: np.ndarray, dt: float) -> Series:
    """`numpy.gradient(s, dt, edge_order=1)`; any NaN operand yields NaN; fewer than 2 samples → all NaN."""
    arr = np.asarray(s, dtype=np.float64)
    if arr.size < 2:
        return nan_series(arr.size)
    return np.gradient(arr, dt, edge_order=1)


def seq_sum(values: np.ndarray) -> float:
    """Left-to-right sum (the TypeScript loop order); 0 for an empty array."""
    return float(np.cumsum(values)[-1]) if values.size else 0.0


def percentile(values: Iterable[float | None] | np.ndarray, q: float) -> float:
    """`numpy.percentile(values, q)` (method 'linear') over the finite values; NaN when there are none."""
    v = np.sort(finite_values(values))
    if v.size == 0:
        return math.nan
    pos = ((v.size - 1) * q) / 100
    lo = math.floor(pos)
    hi = math.ceil(pos)
    return float(v[lo] + (v[hi] - v[lo]) * (pos - lo))


def median_of(values: Iterable[float | None] | np.ndarray) -> float:
    """Median of the finite values (mean of the two middle values); NaN when empty."""
    v = np.sort(finite_values(values))
    n = v.size
    if n == 0:
        return math.nan
    m = n >> 1
    return float(v[m]) if n % 2 else float((v[m - 1] + v[m]) / 2)


def mean_of(values: Iterable[float | None] | np.ndarray) -> float:
    """Mean of the finite values; NaN when empty."""
    v = finite_values(values)
    return seq_sum(v) / v.size if v.size else math.nan


def std_of(values: Iterable[float | None] | np.ndarray) -> float:
    """Population standard deviation (ddof = 0) of the finite values; NaN when empty."""
    v = finite_values(values)
    if v.size == 0:
        return math.nan
    m = seq_sum(v) / v.size
    d = v - m
    return math.sqrt(seq_sum(d * d) / v.size)


def _clamp(s: np.ndarray, a: int, b: int) -> tuple[int, int]:
    return max(0, a), min(s.size - 1, b)


def finite_ratio(s: np.ndarray, a: int, b: int) -> float:
    """Share of finite samples in the inclusive window [a, b] (clamped to the series)."""
    lo, hi = _clamp(s, a, b)
    if hi < lo:
        return 0.0
    return int(np.count_nonzero(np.isfinite(s[lo : hi + 1]))) / (hi - lo + 1)


def has_coverage(s: np.ndarray, a: int, b: int) -> bool:
    """≥ 70 % finite samples in [a, b] (ANALYSIS_SPEC §3.7)."""
    return finite_ratio(s, a, b) >= MIN_FINITE_RATIO


def window_max(s: np.ndarray, a: int, b: int) -> tuple[float, int] | None:
    """`(value, index)` of the maximum over the finite samples of [a, b] (first index on ties); None when the window
    fails the 70 % coverage rule."""
    if not has_coverage(s, a, b):
        return None
    lo, hi = _clamp(s, a, b)
    w = s[lo : hi + 1]
    finite = np.isfinite(w)
    if not finite.any():
        return None
    k = int(np.argmax(np.where(finite, w, -np.inf)))
    return float(w[k]), lo + k


def window_min(s: np.ndarray, a: int, b: int) -> float | None:
    """Minimum over the finite samples of [a, b]; None on failed coverage."""
    if not has_coverage(s, a, b):
        return None
    lo, hi = _clamp(s, a, b)
    w = s[lo : hi + 1]
    w = w[np.isfinite(w)]
    return float(w.min()) if w.size else None


def window_mean(s: np.ndarray, a: int, b: int) -> float | None:
    """Mean over the finite samples of [a, b]; None on failed coverage."""
    if not has_coverage(s, a, b):
        return None
    lo, hi = _clamp(s, a, b)
    w = s[lo : hi + 1]
    w = w[np.isfinite(w)]
    return seq_sum(w) / w.size if w.size else None


def value_at(s: np.ndarray, k: int) -> float | None:
    """Finite sample value or None."""
    if 0 <= k < s.size and math.isfinite(s[k]):
        return float(s[k])
    return None


def sliding_extreme(s: np.ndarray, half: int, kind: Literal["max", "min"]) -> Series:
    """Sliding maximum / minimum over [k − half, k + half] with SciPy `maximum_filter1d` / `minimum_filter1d`
    (`mode='nearest'`, which repeats the edge value and so equals a window clamped to the series). NaN samples are
    ignored; NaN where the window holds no finite sample."""
    arr = np.asarray(s, dtype=np.float64)
    if arr.size == 0:
        return arr.copy()
    finite = np.isfinite(arr)
    if kind == "max":
        out = maximum_filter1d(np.where(finite, arr, -np.inf), size=2 * half + 1, mode="nearest")
    else:
        out = minimum_filter1d(np.where(finite, arr, np.inf), size=2 * half + 1, mode="nearest")
    return np.where(np.isfinite(out), out, np.nan)

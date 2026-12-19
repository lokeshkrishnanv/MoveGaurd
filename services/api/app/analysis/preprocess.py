"""Offline pre-processing (ANALYSIS_SPEC §3): usable test, body scale, glitch removal, 30 Hz resampling with the
200 ms gap rule and per-run Savitzky–Golay smoothing. Mirrors packages/core/src/analysis/preprocess.ts and works on
RAW recorded frames.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from app.analysis.constants import (
    GLITCH_JUMP_TL,
    GLITCH_MAX_DT_MS,
    GLITCH_NEIGHBOUR_TL,
    GRID_DT_MS,
    LANDMARK_COUNT,
    LANDMARK_NEIGHBOURS,
    MIN_SCALE_FRAMES,
    REQUIRED_FOR_ANALYSIS,
    RESAMPLE_MAX_GAP_MS,
    USABLE_MAX,
    USABLE_MIN,
    USABLE_VISIBILITY,
)
from app.analysis.session import Frames, Video
from app.analysis.signal import js_hypot, median_of, savgol_runs, seq_sum

N = LANDMARK_COUNT
_REQUIRED = np.asarray(REQUIRED_FOR_ANALYSIS)


def usable_mask(frames: Frames) -> np.ndarray:
    """§3.1 `(F, 33)` mask: frame present, finite, visibility ≥ 0.5 and −0.05 ≤ x, y ≤ 1.05."""
    lm = frames.image
    x, y, v = lm[..., 0], lm[..., 1], lm[..., 3]
    with np.errstate(invalid="ignore"):
        ok = (
            np.isfinite(lm).all(axis=2)
            & (v >= USABLE_VISIBILITY)
            & (x >= USABLE_MIN)
            & (x <= USABLE_MAX)
            & (y >= USABLE_MIN)
            & (y <= USABLE_MAX)
        )
    return ok & frames.has_image[:, None]


@dataclass(frozen=True)
class BodyScale:
    torso_length_px: float
    leg_length_px: float
    hip_width_px: float

    def wire(self) -> dict[str, float]:
        return {
            "torsoLengthPx": self.torso_length_px,
            "legLengthPx": self.leg_length_px,
            "hipWidthPx": self.hip_width_px,
        }


def estimate_body_scale(frames: Frames, mask: np.ndarray, video: Video) -> BodyScale | None:
    """§3.2 body scale in pixels: medians over raw frames whose needed landmarks are usable (before glitch removal).
    TL needs 11, 12, 23, 24; LL both sides' hip, knee and ankle; HW 23, 24. Each estimate needs ≥ 10 frames and a
    positive value."""
    px = frames.image[..., 0] * video.width
    py = frames.image[..., 1] * video.height

    def dist(a: int, b: int, rows: np.ndarray) -> np.ndarray:
        return js_hypot(px[rows, a] - px[rows, b], py[rows, a] - py[rows, b])

    torso_rows = mask[:, [11, 12, 23, 24]].all(axis=1)
    leg_rows = mask[:, [23, 24, 25, 26, 27, 28]].all(axis=1)
    hip_rows = mask[:, [23, 24]].all(axis=1)
    r = torso_rows
    sx, sy = (px[r, 11] + px[r, 12]) / 2, (py[r, 11] + py[r, 12]) / 2
    hx, hy = (px[r, 23] + px[r, 24]) / 2, (py[r, 23] + py[r, 24]) / 2
    tl = js_hypot(sx - hx, sy - hy)
    r = leg_rows
    ll = (dist(23, 25, r) + dist(25, 27, r) + dist(24, 26, r) + dist(26, 28, r)) / 2
    hw = dist(23, 24, hip_rows)
    if min(tl.size, ll.size, hw.size) < MIN_SCALE_FRAMES:
        return None
    scale = BodyScale(median_of(tl), median_of(ll), median_of(hw))
    if not (scale.torso_length_px > 0 and scale.leg_length_px > 0 and scale.hip_width_px > 0):
        return None
    return scale


def remove_glitches(
    frames: Frames, base_mask: np.ndarray, video: Video, torso_length_px: float
) -> tuple[np.ndarray, int]:
    """§3.3 glitch removal on raw frames, in increasing frame order. For frame i, displacements use frame i−1's mask
    AFTER removal and frame i's mask BEFORE removal; every landmark of frame i is decided before any is marked.
    Returns the cleaned mask (copy) and the number of removed (frame, landmark) samples."""
    mask = base_mask.copy()
    if frames.count < 2:
        return mask, 0
    lm = frames.image
    disp_all = js_hypot((lm[1:, :, 0] - lm[:-1, :, 0]) * video.width, (lm[1:, :, 1] - lm[:-1, :, 1]) * video.height)
    disp_all = disp_all / torso_length_px
    pair_ok = frames.has_image[1:] & frames.has_image[:-1] & ((frames.t[1:] - frames.t[:-1]) <= GLITCH_MAX_DT_MS)
    # Removal only ever clears mask entries, so frames without a large jump under the base mask can never be marked.
    both = base_mask[1:][:, _REQUIRED] & base_mask[:-1][:, _REQUIRED]
    with np.errstate(invalid="ignore"):
        candidates = pair_ok & np.any(both & (disp_all[:, _REQUIRED] > GLITCH_JUMP_TL), axis=1)
    removed = 0
    for p in np.flatnonzero(candidates).tolist():
        i = p + 1
        disp = np.where(mask[i - 1] & mask[i], disp_all[p], np.nan)
        marks: list[int] = []
        for j in REQUIRED_FOR_ANALYSIS:
            if not (disp[j] > GLITCH_JUMP_TL):
                continue
            neighbours = disp[list(LANDMARK_NEIGHBOURS[j])]
            neighbours = neighbours[np.isfinite(neighbours)]
            nbr = seq_sum(neighbours) / neighbours.size if neighbours.size else 0.0
            if nbr < GLITCH_NEIGHBOUR_TL:
                marks.append(j)
        for j in marks:
            mask[i, j] = False
            removed += 1
    return mask, removed


@dataclass(frozen=True)
class Grid:
    """Uniform 30 Hz analysis grid. Per-landmark arrays are `(33, n)`: smoothed pixel X/Y, resampled unsmoothed
    pixel X/Y (jitter), smoothed world coordinates (all NaN without world landmarks) and resampled visibility."""

    n: int
    t0: float
    t: np.ndarray
    X: np.ndarray
    Y: np.ndarray
    raw_x: np.ndarray
    raw_y: np.ndarray
    WX: np.ndarray
    WY: np.ndarray
    WZ: np.ndarray
    V: np.ndarray


def grid_length(t_first: float, t_last: float) -> int:
    """Number of grid samples covering [t_first, t_last]: floor((t_last − t_first) / (1000/30) + 1e-9) + 1."""
    if not t_last >= t_first:
        return 0
    return math.floor((t_last - t_first) / GRID_DT_MS + 1e-9) + 1


def _resample(grid_t: np.ndarray, times: np.ndarray, rows: np.ndarray, sources: list[np.ndarray]) -> list[np.ndarray]:
    """§3.4 linear resampling of one landmark: `rows` are the usable frames and `sources` their values. A grid point
    gets a value only when it lies on a usable sample or between two consecutive usable samples ≤ 200 ms apart."""
    out = [np.full(grid_t.size, np.nan) for _ in sources]
    if rows.size == 0:
        return out
    tu = times[rows]
    count = tu.size
    inside = np.flatnonzero((grid_t >= tu[0]) & (grid_t <= tu[-1]))
    if inside.size == 0:
        return out
    g = grid_t[inside]
    p = np.searchsorted(tu, g, side="right") - 1
    q = np.minimum(p + 1, count - 1)
    ta, tb = tu[p], tu[q]
    exact = ta == g
    interp = ~exact & (p + 1 < count) & (tb - ta <= RESAMPLE_MAX_GAP_MS)
    with np.errstate(invalid="ignore", divide="ignore"):
        u = (g - ta) / (tb - ta)
    for values, series in zip(sources, out, strict=True):
        va, vb = values[rows[p]], values[rows[q]]
        series[inside[exact]] = va[exact]
        series[inside[interp]] = (va + (vb - va) * u)[interp]
    return out


def build_grid(frames: Frames, mask: np.ndarray, video: Video) -> Grid | None:
    """§3.4–§3.5: resample every landmark onto the 30 Hz grid and smooth each coordinate series per finite run.
    World samples are usable when the image landmark is usable (after glitch removal) and the world landmark is
    finite."""
    if frames.count == 0:
        return None
    t0 = float(frames.t[0])
    n = grid_length(t0, float(frames.t[-1]))
    if n <= 0:
        return None
    grid_t = t0 + np.arange(n) * GRID_DT_MS
    px = frames.image[..., 0] * video.width
    py = frames.image[..., 1] * video.height
    pv = frames.image[..., 3]
    wx, wy, wz = frames.world[..., 0], frames.world[..., 1], frames.world[..., 2]
    world_ok = mask & frames.has_world[:, None] & np.isfinite(frames.world[..., :3]).all(axis=2)
    raw_x, raw_y, vis = (np.full((N, n), np.nan) for _ in range(3))
    rwx, rwy, rwz = (np.full((N, n), np.nan) for _ in range(3))
    for j in range(N):
        rows = np.flatnonzero(mask[:, j])
        raw_x[j], raw_y[j], vis[j] = _resample(grid_t, frames.t, rows, [px[:, j], py[:, j], pv[:, j]])
        rows = np.flatnonzero(world_ok[:, j])
        rwx[j], rwy[j], rwz[j] = _resample(grid_t, frames.t, rows, [wx[:, j], wy[:, j], wz[:, j]])

    def smooth(a: np.ndarray) -> np.ndarray:
        return np.stack([savgol_runs(row) for row in a])

    return Grid(
        n=n,
        t0=t0,
        t=grid_t,
        X=smooth(raw_x),
        Y=smooth(raw_y),
        raw_x=raw_x,
        raw_y=raw_y,
        WX=smooth(rwx),
        WY=smooth(rwy),
        WZ=smooth(rwz),
        V=vis,
    )


@dataclass(frozen=True)
class Prepared:
    frames: Frames
    video: Video
    base_mask: np.ndarray
    """usable mask before glitch removal"""
    mask: np.ndarray
    """usable mask after glitch removal (the base mask when no body scale is available)"""
    glitches_removed: int
    scale: BodyScale | None
    has_world: bool
    """true when at least one frame carries world landmarks"""
    grid: Grid | None
    """None when the body scale is unavailable or there are no frames"""


def prepare_frames(frames: Frames, video: Video) -> Prepared:
    """Run §3.1–§3.5 on a session's (sanitized) raw frames."""
    base_mask = usable_mask(frames)
    scale = estimate_body_scale(frames, base_mask, video)
    has_world = bool(frames.has_world.any())
    if scale is None:
        return Prepared(frames, video, base_mask, base_mask, 0, None, has_world, None)
    mask, removed = remove_glitches(frames, base_mask, video, scale.torso_length_px)
    return Prepared(frames, video, base_mask, mask, removed, scale, has_world, build_grid(frames, mask, video))

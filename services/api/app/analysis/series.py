"""Per-sample geometry series on the 30 Hz grid (ANALYSIS_SPEC §1, §7). Pixel space for 2D geometry, world
landmarks for 3D knee flexion. Every series is NaN where an input is missing. Mirrors
packages/core/src/analysis/series.ts, vectorised over the grid.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from app.analysis.constants import SIDE_LANDMARKS
from app.analysis.preprocess import Grid
from app.analysis.signal import Series, js_hypot

RAD2DEG = 180 / math.pi


def other_side(side: str) -> str:
    return "right" if side == "left" else "left"


@dataclass(frozen=True)
class MidPoints:
    """Pixel mid-hip, mid-shoulder, mid-ankle and mid-ear trajectories."""

    hip_x: Series
    hip_y: Series
    shoulder_x: Series
    shoulder_y: Series
    ankle_x: Series
    ankle_y: Series
    ear_x: Series


def mid_points(g: Grid) -> MidPoints:
    return MidPoints(
        hip_x=(g.X[23] + g.X[24]) / 2,
        hip_y=(g.Y[23] + g.Y[24]) / 2,
        shoulder_x=(g.X[11] + g.X[12]) / 2,
        shoulder_y=(g.Y[11] + g.Y[12]) / 2,
        ankle_x=(g.X[27] + g.X[28]) / 2,
        ankle_y=(g.Y[27] + g.Y[28]) / 2,
        ear_x=(g.X[7] + g.X[8]) / 2,
    )


def _clip_unit(c: np.ndarray) -> np.ndarray:
    return np.maximum(-1.0, np.minimum(1.0, c))


def knee_in(g: Grid, side: str) -> tuple[Series, Series]:
    """Signed frontal-plane knee-in angle (deg) and knee_medial_offset per sample for one side.

    The angle is between the thigh (K − H) and shank (A − K) vectors, signed by the knee's perpendicular offset from
    line H→A dotted with the medial direction (this hip → other hip); positive = knee moved inward. The offset is that
    signed perpendicular distance / |A − H|.
    """
    s = SIDE_LANDMARKS[side]
    o = SIDE_LANDMARKS[other_side(side)]
    hx, hy = g.X[s["hip"]], g.Y[s["hip"]]
    kx, ky = g.X[s["knee"]], g.Y[s["knee"]]
    ax, ay = g.X[s["ankle"]], g.Y[s["ankle"]]
    ox, oy = g.X[o["hip"]], g.Y[o["hip"]]
    with np.errstate(invalid="ignore", divide="ignore"):
        tx, ty = kx - hx, ky - hy
        ux, uy = ax - kx, ay - ky
        lt, lu = js_hypot(tx, ty), js_hypot(ux, uy)
        ex, ey = ax - hx, ay - hy
        le2 = ex * ex + ey * ey
        ok = (lt > 0) & (lu > 0) & (le2 > 0) & np.isfinite(ox + oy)
        c = _clip_unit((tx * ux + ty * uy) / (lt * lu))
        theta = np.arccos(c) * RAD2DEG
        proj = (tx * ex + ty * ey) / le2
        px, py = tx - proj * ex, ty - proj * ey
        sign = np.sign(px * (ox - hx) + py * (oy - hy))
        angle = sign * theta
        offset = (sign * js_hypot(px, py)) / np.sqrt(le2)
    return np.where(ok, angle, np.nan), np.where(ok, offset, np.nan)


def knee_flexion(g: Grid, side: str, method: str) -> Series:
    """Knee flexion `180 − angle(H − K, A − K)` from world landmarks ('3d') or pixel landmarks ('2d' fallback)."""
    s = SIDE_LANDMARKS[side]
    hip, knee, ankle = s["hip"], s["knee"], s["ankle"]
    with np.errstate(invalid="ignore", divide="ignore"):
        if method == "3d":
            ax, ay, az = g.WX[hip] - g.WX[knee], g.WY[hip] - g.WY[knee], g.WZ[hip] - g.WZ[knee]
            bx, by, bz = g.WX[ankle] - g.WX[knee], g.WY[ankle] - g.WY[knee], g.WZ[ankle] - g.WZ[knee]
            la, lb = js_hypot(ax, ay, az), js_hypot(bx, by, bz)
            dot = ax * bx + ay * by + az * bz
        else:
            ax, ay = g.X[hip] - g.X[knee], g.Y[hip] - g.Y[knee]
            bx, by = g.X[ankle] - g.X[knee], g.Y[ankle] - g.Y[knee]
            # The TypeScript 2D branch uses Math.hypot(ax, ay, 0) and adds a zero z product.
            la, lb = js_hypot(ax, ay, 0.0), js_hypot(bx, by, 0.0)
            dot = ax * bx + ay * by + 0.0 * 0.0
        ok = (la > 0) & (lb > 0)
        c = _clip_unit(dot / (la * lb))
        flex = 180 - np.arccos(c) * RAD2DEG
    return np.where(ok, flex, np.nan)


def trunk_lean(m: MidPoints) -> Series:
    """Unsigned angle (deg) between midHip→midShoulder and the image vertical (up)."""
    with np.errstate(invalid="ignore", divide="ignore"):
        vx = m.shoulder_x - m.hip_x
        vy = m.shoulder_y - m.hip_y
        length = js_hypot(vx, vy)
        lean = np.arccos(_clip_unit(-vy / length)) * RAD2DEG
    return np.where(length > 0, lean, np.nan)


def signed_forward_lean(m: MidPoints, direction: float) -> Series:
    """Trunk lean signed by the running direction: positive when the shoulders are ahead of the hips."""
    with np.errstate(invalid="ignore"):
        return trunk_lean(m) * np.sign(direction * (m.shoulder_x - m.hip_x))


def pelvic_drop(g: Grid, stance: str) -> Series:
    """Hip-line angle to horizontal (deg) for a stance side, positive when the free-side hip is lower in the image."""
    st = SIDE_LANDMARKS[stance]["hip"]
    fr = SIDE_LANDMARKS[other_side(stance)]["hip"]
    with np.errstate(invalid="ignore"):
        dx = np.abs(g.X[fr] - g.X[st])
        dy = g.Y[fr] - g.Y[st]
        ok = np.isfinite(dx + dy) & ~((dx == 0) & (dy == 0))
        angle = np.arctan2(dy, dx) * RAD2DEG
    return np.where(ok, angle, np.nan)

"""Per-episode movement-quality features from UI-PRMD Vicon episodes (vectorised NumPy/SciPy).

Inputs per episode (docs/datasets/ui_prmd.md §5.5-5.7):
- ``positions``: (T, 117) = 39 Plug-in Gait markers x (x, y, z), global lab frame, mm, z up, 100 Hz.
  A marker whose three coordinates are exactly 0 in a frame is missing in that frame.
- ``angles``: (T, 117) = 39 angle triplets, degrees. A frame where more than half of the values are
  exactly 0 is treated as missing (the defective episode has 63/117 zeros); isolated zeros are kept
  because some components (elbow y/z) are structurally zero.

Processing: missing samples are linearly interpolated when a column misses <= 20 % of its frames
(otherwise that column is unavailable and every feature using it is NaN), then a zero-lag 4th-order
Butterworth low-pass at 6 Hz is applied. Every feature definition is documented in FEATURE_DOCS and in
docs/ml/ADAPTION_MODEL.md.
"""
from __future__ import annotations

import math

import numpy as np
from scipy.signal import butter, filtfilt

from .constants import CH_HIP_L, CH_HIP_R, CH_KNEE_L, CH_KNEE_R, FS_VICON, M, MAX_MISSING_FRACTION

UP = np.array([0.0, 0.0, 1.0])
ARM_PLANE_MIN_ELEVATION = 45.0  # deg; below this the arm is not raised and its elevation plane is n/a
ASYM_FLOOR_DEG = 10.0  # deg; denominator floor so tiny ranges do not produce huge asymmetry percentages

FEATURE_DOCS: dict[str, str] = {
    "duration_s": "Episode length in seconds (frames / 100 Hz).",
    "knee_flex_range_l": "Range (max - min) of the Vicon 'Left tibia' x angle, which tracks knee flexion (dossier §7), deg.",
    "knee_flex_range_r": "Same for 'Right tibia' x, deg.",
    "hip_flex_range_l": "Range of the Vicon 'Left femur' x angle (hip-flexion-like), deg.",
    "hip_flex_range_r": "Same for 'Right femur' x, deg.",
    "knee_flex_vel_peak_l": "Peak absolute angular velocity of the left knee-flexion signal, deg/s.",
    "knee_flex_vel_peak_r": "Same for the right knee, deg/s.",
    "pelvis_drop_ll": "Vertical range of the pelvis centre (mean of LASI, RASI, LPSI, RPSI) / leg length.",
    "trunk_incl_peak": "Peak 3D angle between pelvis centre -> upper-thorax centre (mean of C7, CLAV) and vertical, deg.",
    "trunk_incl_range": "Range of that trunk inclination over the episode, deg.",
    "knee_ankle_sep_ratio": "Mediolateral distance LKNE-RKNE / LANK-RANK at the frame of peak mean knee flexion "
    "(lateral skin markers; n/a when the ankles are closer than 0.05 leg lengths, e.g. inline lunge).",
    "stance_width_ll": "Maximum mediolateral ankle-marker separation / leg length.",
    "stance_length_ll": "Maximum anteroposterior ankle-marker separation / leg length.",
    "ankle_lift_l_ll": "Vertical range of the LANK marker / leg length.",
    "ankle_lift_r_ll": "Vertical range of the RANK marker / leg length.",
    "shoulder_elev_range_l": "Range of left humerothoracic elevation: angle between LSHO->LELB and the trunk's "
    "downward axis (upper-thorax centre -> pelvis centre), deg.",
    "shoulder_elev_range_r": "Same for the right arm, deg.",
    "arm_plane_l": "Left arm elevation plane at peak elevation: 0 = forward, 90 = sideways, 180 = backward, deg "
    "(n/a when peak elevation < 45 deg).",
    "arm_plane_r": "Same for the right arm, deg.",
    "elbow_flex_mean_l": "Mean left elbow flexion: 180 - angle(LSHO-LELB, wrist centre-LELB), deg.",
    "elbow_flex_mean_r": "Same for the right elbow, deg.",
    "knee_asym_pct": "100 * |L - R| / max(mean(|L|, |R|), 10 deg) for knee-flexion range.",
    "hip_asym_pct": "Same asymmetry index for hip-flexion range.",
    "shoulder_asym_pct": "Same asymmetry index for shoulder-elevation range.",
    "ldlj": "Log dimensionless jerk (velocity-based) of the most-displaced key point among pelvis centre, "
    "ankles and wrists (higher = smoother).",
}
FEATURE_KEYS: tuple[str, ...] = tuple(FEATURE_DOCS)


# ───────────────────────────── generic helpers ─────────────────────────────

def angle_deg(u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Angle between vectors along the last axis, in degrees (NaN for zero-length or NaN vectors)."""
    u = np.asarray(u, float)
    v = np.asarray(v, float)
    with np.errstate(invalid="ignore", divide="ignore"):
        c = np.sum(u * v, axis=-1) / (np.linalg.norm(u, axis=-1) * np.linalg.norm(v, axis=-1))
    return np.degrees(np.arccos(np.clip(c, -1.0, 1.0)))


def asymmetry_pct(left: float, right: float, floor: float = ASYM_FLOOR_DEG) -> float:
    """Left/right asymmetry index in percent: 100 |L - R| / max(mean(|L|, |R|), floor)."""
    if not (math.isfinite(left) and math.isfinite(right)):
        return math.nan
    return 100.0 * abs(left - right) / max((abs(left) + abs(right)) / 2.0, floor)


def _finite_max(x: np.ndarray) -> float:
    x = np.asarray(x, float)
    return float(np.max(x)) if x.size and np.all(np.isfinite(x)) else math.nan


def _range(x: np.ndarray) -> float:
    x = np.asarray(x, float)
    return float(np.max(x) - np.min(x)) if x.size and np.all(np.isfinite(x)) else math.nan


def _percentile(x: np.ndarray, q: float) -> float:
    x = np.asarray(x, float)
    x = x[np.isfinite(x)]
    return float(np.percentile(x, q)) if x.size else math.nan


def fill_gaps(x: np.ndarray, max_missing: float = MAX_MISSING_FRACTION) -> np.ndarray:
    """Linearly interpolate NaN samples along axis 0, per column.

    Columns missing in more than ``max_missing`` of the frames (or with < 2 valid samples) become all-NaN.
    """
    x = np.asarray(x, float)
    n = x.shape[0]
    flat = x.reshape(n, -1).copy()
    miss = np.isnan(flat)
    if not miss.any():
        return flat.reshape(x.shape)
    frac = miss.mean(axis=0)
    t = np.arange(n)
    for j in np.flatnonzero(miss.any(axis=0)):  # only columns that actually have gaps
        good = ~miss[:, j]
        if frac[j] > max_missing or good.sum() < 2:
            flat[:, j] = np.nan
        else:
            flat[~good, j] = np.interp(t[~good], t[good], flat[good, j])
    return flat.reshape(x.shape)


def lowpass(x: np.ndarray, fs: float = FS_VICON, cutoff: float = 6.0, order: int = 4) -> np.ndarray:
    """Zero-lag Butterworth low-pass along axis 0; columns containing NaN are returned as NaN."""
    x = np.asarray(x, float)
    n = x.shape[0]
    b, a = butter(order, cutoff / (fs / 2.0))
    flat = x.reshape(n, -1)
    out = np.full_like(flat, np.nan)
    ok = ~np.isnan(flat).any(axis=0)
    if ok.any() and n > 1:
        padlen = min(3 * max(len(a), len(b)), n - 1)
        out[:, ok] = filtfilt(b, a, flat[:, ok], axis=0, padlen=padlen)
    return out.reshape(x.shape)


def ldlj(traj: np.ndarray, fs: float = FS_VICON) -> float:
    """Log dimensionless jerk, velocity-based form (Balasubramanian et al., 2015).

    LDLJ = -ln( (T^3 / v_peak^2) * integral |d^3x/dt^3|^2 dt ) for a (T,) or (T, D) trajectory.
    A minimum-jerk point-to-point movement gives -ln(204.8) = -5.32 regardless of amplitude or duration.
    """
    x = np.asarray(traj, float)
    x = x.reshape(x.shape[0], -1)
    if x.shape[0] < 5 or not np.all(np.isfinite(x)):
        return math.nan
    dt = 1.0 / fs
    vel = np.gradient(x, dt, axis=0, edge_order=2)
    acc = np.gradient(vel, dt, axis=0, edge_order=2)
    jerk = np.gradient(acc, dt, axis=0, edge_order=2)
    duration = (x.shape[0] - 1) * dt
    v_peak = float(np.max(np.linalg.norm(vel, axis=1)))
    if v_peak <= 0:
        return math.nan
    integral = float(np.trapezoid(np.sum(jerk**2, axis=1), dx=dt))
    if integral <= 0:
        return math.nan
    return float(-np.log(duration**3 / v_peak**2 * integral))


# ───────────────────────────── Vicon parsing helpers ─────────────────────────────

def markers_from_positions(raw: np.ndarray) -> np.ndarray:
    """(T, 117) positions -> (T, 39, 3) with exact (0, 0, 0) markers set to NaN."""
    raw = np.asarray(raw, float)
    pos = raw.reshape(raw.shape[0], -1, 3).copy()
    pos[np.all(pos == 0.0, axis=-1)] = np.nan
    return pos


def clean_angles(raw: np.ndarray) -> np.ndarray:
    """(T, 117) angles with frames that are > 50 % exact zeros set to NaN."""
    ang = np.asarray(raw, float).copy()
    ang[(ang == 0.0).mean(axis=1) > 0.5] = np.nan
    return ang


def body_frame(pos: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Per-episode horizontal mediolateral unit vector (toward the subject's left) and forward unit vector."""
    diff = pos[:, M["LASI"]] - pos[:, M["RASI"]]
    if not np.all(np.isfinite(diff)):
        nan3 = np.full(3, np.nan)
        return nan3, nan3.copy()
    ml = diff.mean(axis=0)
    ml[2] = 0.0
    norm = np.linalg.norm(ml)
    ml = ml / norm if norm > 0 else np.full(3, np.nan)
    fwd = np.cross(ml, UP)  # left x up = forward (subject faces +x with left toward +y in the lab)
    return ml, fwd


def leg_length_mm(pos: np.ndarray) -> float:
    """Mean over sides of the 95th percentile of the ASIS-to-ankle-marker distance (clinical 'true leg length')."""
    left = np.linalg.norm(pos[:, M["LASI"]] - pos[:, M["LANK"]], axis=-1)
    right = np.linalg.norm(pos[:, M["RASI"]] - pos[:, M["RANK"]], axis=-1)
    vals = [v for v in (_percentile(left, 95), _percentile(right, 95)) if math.isfinite(v)]
    return float(np.mean(vals)) if vals else math.nan


def arm_plane_deg(arm: np.ndarray, outward: np.ndarray, fwd: np.ndarray) -> float:
    """Elevation plane of an arm vector: 0 forward, 90 sideways (outward), 180 backward."""
    a_h = arm - np.dot(arm, UP) * UP
    return float(abs(np.degrees(np.arctan2(np.dot(a_h, outward), np.dot(a_h, fwd)))))


# ───────────────────────────── episode features ─────────────────────────────

def episode_features(positions: np.ndarray, angles: np.ndarray, fs: float = FS_VICON) -> dict[str, float]:
    """Compute FEATURE_KEYS for one segmented Vicon episode. Missing inputs give NaN, never invented values."""
    n = min(positions.shape[0], angles.shape[0])
    pos = lowpass(fill_gaps(markers_from_positions(positions[:n])), fs)
    ang = lowpass(fill_gaps(clean_angles(angles[:n])), fs)
    f: dict[str, float] = {k: math.nan for k in FEATURE_KEYS}
    f["duration_s"] = n / fs

    knee_l, knee_r = ang[:, CH_KNEE_L], ang[:, CH_KNEE_R]
    hip_l, hip_r = ang[:, CH_HIP_L], ang[:, CH_HIP_R]
    f["knee_flex_range_l"], f["knee_flex_range_r"] = _range(knee_l), _range(knee_r)
    f["hip_flex_range_l"], f["hip_flex_range_r"] = _range(hip_l), _range(hip_r)
    f["knee_flex_vel_peak_l"] = _finite_max(np.abs(np.gradient(knee_l, 1.0 / fs))) if n > 1 else math.nan
    f["knee_flex_vel_peak_r"] = _finite_max(np.abs(np.gradient(knee_r, 1.0 / fs))) if n > 1 else math.nan

    ll = leg_length_mm(pos)
    ml, fwd = body_frame(pos)
    pelvis = np.mean(pos[:, [M["LASI"], M["RASI"], M["LPSI"], M["RPSI"]]], axis=1)
    thorax = np.mean(pos[:, [M["C7"], M["CLAV"]]], axis=1)
    f["pelvis_drop_ll"] = _range(pelvis[:, 2]) / ll

    trunk = angle_deg(thorax - pelvis, UP)
    f["trunk_incl_peak"], f["trunk_incl_range"] = _finite_max(trunk), _range(trunk)

    ank_l, ank_r = pos[:, M["LANK"]], pos[:, M["RANK"]]
    ankle_ml = np.abs((ank_l - ank_r) @ ml)
    ankle_ap = np.abs((ank_l - ank_r) @ fwd)
    f["stance_width_ll"] = _finite_max(ankle_ml) / ll
    f["stance_length_ll"] = _finite_max(ankle_ap) / ll
    f["ankle_lift_l_ll"] = _range(ank_l[:, 2]) / ll
    f["ankle_lift_r_ll"] = _range(ank_r[:, 2]) / ll

    mean_knee = (knee_l + knee_r) / 2.0
    if np.all(np.isfinite(mean_knee)) and np.all(np.isfinite(ankle_ml)):
        k = int(np.argmax(mean_knee))
        knee_sep = abs(float((pos[k, M["LKNE"]] - pos[k, M["RKNE"]]) @ ml))
        if ankle_ml[k] >= 0.05 * ll and math.isfinite(knee_sep):
            f["knee_ankle_sep_ratio"] = knee_sep / float(ankle_ml[k])

    trunk_down = pelvis - thorax
    for side, out_sign in (("l", 1.0), ("r", -1.0)):
        s = side.upper()
        sho, elb = pos[:, M[f"{s}SHO"]], pos[:, M[f"{s}ELB"]]
        wrist = (pos[:, M[f"{s}WRA"]] + pos[:, M[f"{s}WRB"]]) / 2.0
        elev = angle_deg(elb - sho, trunk_down)
        f[f"shoulder_elev_range_{side}"] = _range(elev)
        if np.all(np.isfinite(elev)) and np.all(np.isfinite(fwd)) and float(np.max(elev)) >= ARM_PLANE_MIN_ELEVATION:
            k = int(np.argmax(elev))
            f[f"arm_plane_{side}"] = arm_plane_deg(elb[k] - sho[k], out_sign * ml, fwd)
        elbow = 180.0 - angle_deg(sho - elb, wrist - elb)
        f[f"elbow_flex_mean_{side}"] = float(np.mean(elbow)) if np.all(np.isfinite(elbow)) else math.nan

    f["knee_asym_pct"] = asymmetry_pct(f["knee_flex_range_l"], f["knee_flex_range_r"])
    f["hip_asym_pct"] = asymmetry_pct(f["hip_flex_range_l"], f["hip_flex_range_r"])
    f["shoulder_asym_pct"] = asymmetry_pct(f["shoulder_elev_range_l"], f["shoulder_elev_range_r"])

    candidates = [pelvis, ank_l, ank_r,
                  (pos[:, M["LWRA"]] + pos[:, M["LWRB"]]) / 2.0,
                  (pos[:, M["RWRA"]] + pos[:, M["RWRB"]]) / 2.0]
    extents = [float(np.linalg.norm(np.max(c, axis=0) - np.min(c, axis=0))) if np.all(np.isfinite(c)) else -1.0
               for c in candidates]
    best = int(np.argmax(extents))
    if extents[best] > 0:
        f["ldlj"] = ldlj(candidates[best], fs)
    return f

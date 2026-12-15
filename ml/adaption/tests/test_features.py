"""Feature formulas checked on tiny constructed arrays with analytically known answers."""
from __future__ import annotations

import math

import numpy as np
import pytest

from uiprmd_adaption.constants import CH_HIP_L, CH_HIP_R, CH_KNEE_L, CH_KNEE_R, M, angle_channel
from uiprmd_adaption.features import (
    angle_deg, arm_plane_deg, asymmetry_pct, clean_angles, episode_features, fill_gaps, ldlj, lowpass,
    markers_from_positions,
)


def test_channel_indices_match_dossier():
    # dossier §7: 1-based channels 58 (Left tibia x) and 61 (Right tibia x)
    assert (CH_KNEE_L + 1, CH_KNEE_R + 1) == (58, 61)
    assert (CH_HIP_L, CH_HIP_R) == (angle_channel("LFemur", "x"), angle_channel("RFemur", "x")) == (45, 48)


def test_angle_deg_basic_and_degenerate():
    u = np.array([[1, 0, 0], [1, 0, 0], [1, 0, 0], [0, 0, 0]], float)
    v = np.array([[0, 1, 0], [2, 0, 0], [-1, 0, 0], [1, 0, 0]], float)
    out = angle_deg(u, v)
    assert out[:3] == pytest.approx([90, 0, 180])
    assert math.isnan(out[3])


def test_asymmetry_index_and_floor():
    assert asymmetry_pct(100, 80) == pytest.approx(100 * 20 / 90)
    assert asymmetry_pct(2, 4) == pytest.approx(20.0)  # floor of 10 deg in the denominator
    assert math.isnan(asymmetry_pct(math.nan, 4))


def test_fill_gaps_interpolates_and_drops_mostly_missing_columns():
    x = np.array([[0.0, 1.0], [np.nan, np.nan], [2.0, np.nan], [3.0, np.nan], [4.0, np.nan]])
    out = fill_gaps(x, max_missing=0.2)
    assert out[:, 0] == pytest.approx([0, 1, 2, 3, 4])
    assert np.all(np.isnan(out[:, 1]))  # 80 % missing -> unavailable, never invented


def test_lowpass_keeps_slow_signal_and_removes_fast_noise():
    t = np.arange(0, 4, 0.01)
    slow = np.sin(2 * np.pi * 1.0 * t)
    fast = 0.5 * np.sin(2 * np.pi * 30.0 * t)
    out = lowpass(slow + fast)
    core = slice(50, -50)
    assert np.max(np.abs(out[core] - slow[core])) < 0.02


def test_ldlj_minimum_jerk_reference_and_invariance():
    def minjerk(amplitude, duration, fs=1000.0):
        tau = np.linspace(0, 1, int(duration * fs) + 1)
        return amplitude * (10 * tau**3 - 15 * tau**4 + 6 * tau**5), fs

    x, fs = minjerk(0.3, 1.0)
    ref = -math.log(204.8)  # = -ln(720 / 1.875^2)
    assert ldlj(x, fs) == pytest.approx(ref, abs=0.02)
    x2, fs2 = minjerk(3.0, 2.0)
    assert ldlj(x2, fs2) == pytest.approx(ref, abs=0.02)
    # a jerkier movement scores lower (less smooth)
    tau = np.linspace(0, 1, 1001)
    jerky = x + 0.01 * np.sin(2 * np.pi * 8 * tau)
    assert ldlj(jerky, 1000.0) < ref


def test_missing_markers_and_angle_frames():
    raw = np.ones((2, 117))
    raw[0, 3:6] = 0.0  # marker 1 missing in frame 0
    pos = markers_from_positions(raw)
    assert np.all(np.isnan(pos[0, 1])) and not np.isnan(pos[1, 1]).any()
    ang = np.ones((3, 117))
    ang[1, :70] = 0.0  # > 50 % zeros -> missing frame
    ang[2, :5] = 0.0  # isolated zeros are kept (elbow y/z are structurally 0)
    out = clean_angles(ang)
    assert np.all(np.isnan(out[1])) and out[2, 0] == 0.0


def test_arm_plane_forward_side_backward():
    fwd, left = np.array([1.0, 0, 0]), np.array([0, 1.0, 0])
    assert arm_plane_deg(np.array([1.0, 0, 0.2]), left, fwd) == pytest.approx(0)
    assert arm_plane_deg(np.array([0, 1.0, 0.5]), left, fwd) == pytest.approx(90)
    assert arm_plane_deg(np.array([-1.0, 0, -0.3]), left, fwd) == pytest.approx(180)


def _synthetic_squat(n: int = 300, drop_mm: float = 300.0, knee_peak: float = 90.0):
    """Subject facing +x, left = +y. 20 % standing at both ends, half-cosine squat in between."""
    s = np.zeros(n)
    a, b = int(0.2 * n), int(0.8 * n)
    s[a:b] = 0.5 * (1 - np.cos(2 * np.pi * np.arange(b - a) / (b - a)))  # 0 -> 1 -> 0, smooth
    pos = np.zeros((n, 39, 3))

    def put(name, xyz):
        pos[:, M[name]] = xyz

    pz = 900.0 - drop_mm * s  # pelvis height
    for name, y, x in (("LASI", 120, 60), ("RASI", -120, 60), ("LPSI", 50, -100), ("RPSI", -50, -100)):
        put(name, np.stack([np.full(n, x), np.full(n, y), pz], axis=1))
    put("C7", np.stack([np.full(n, -70.0), np.zeros(n), pz + 500], axis=1))  # thorax centre x = -20
    put("CLAV", np.stack([np.full(n, 30.0), np.zeros(n), pz + 500], axis=1))  # = pelvis centre x
    for side, sign in (("L", 1), ("R", -1)):
        put(f"{side}KNE", np.tile([50.0, sign * 150.0, 500.0], (n, 1)))
        put(f"{side}ANK", np.tile([0.0, sign * 100.0, 80.0], (n, 1)))
        put(f"{side}SHO", np.stack([np.zeros(n), np.full(n, sign * 200.0), pz + 450], axis=1))
        put(f"{side}ELB", np.stack([np.zeros(n), np.full(n, sign * 200.0), pz + 150], axis=1))
        put(f"{side}WRA", np.stack([np.zeros(n), np.full(n, sign * 210.0), pz - 100], axis=1))
        put(f"{side}WRB", np.stack([np.zeros(n), np.full(n, sign * 190.0), pz - 100], axis=1))
    for name in ("LFHD", "RFHD", "LBHD", "RBHD", "T10", "STRN", "RBAK", "LUPA", "LFRM", "LFIN", "RUPA", "RFRM",
                 "RFIN", "LTHI", "LTIB", "LHEE", "LTOE", "RTHI", "RTIB", "RHEE", "RTOE"):
        put(name, np.tile([1.0, 1.0, 1.0], (n, 1)))
    ang = np.ones((n, 117))
    ang[:, CH_KNEE_L] = knee_peak * s
    ang[:, CH_KNEE_R] = knee_peak * s
    ang[:, CH_HIP_L] = 0.8 * knee_peak * s
    ang[:, CH_HIP_R] = 0.8 * knee_peak * s
    return pos.reshape(n, 117), ang


def test_episode_features_on_constructed_squat():
    positions, angles = _synthetic_squat()
    f = episode_features(positions, angles)
    leg = math.sqrt(60**2 + 20**2 + 820**2)  # LASI -> LANK distance while standing
    assert f["duration_s"] == pytest.approx(3.0)
    assert f["knee_flex_range_l"] == pytest.approx(90, abs=1.0)
    assert f["hip_flex_range_r"] == pytest.approx(72, abs=1.0)
    assert f["knee_asym_pct"] == pytest.approx(0, abs=0.5)
    assert f["pelvis_drop_ll"] == pytest.approx(300 / leg, rel=0.01)
    assert f["knee_ankle_sep_ratio"] == pytest.approx(300 / 200)
    assert f["stance_width_ll"] == pytest.approx(200 / leg, rel=1e-4)  # filter ringing ~2e-5
    assert f["stance_length_ll"] == pytest.approx(0, abs=1e-9)
    assert f["ankle_lift_l_ll"] == pytest.approx(0, abs=1e-9)
    assert f["trunk_incl_peak"] == pytest.approx(0, abs=1e-6)  # thorax centre directly above the pelvis centre
    assert f["shoulder_elev_range_l"] == pytest.approx(0, abs=1e-6)  # arms hang along the trunk throughout
    assert math.isnan(f["arm_plane_l"])  # arm never raised >= 45 deg -> n/a
    assert f["elbow_flex_mean_r"] == pytest.approx(0, abs=0.5)  # straight arm
    assert f["knee_flex_vel_peak_l"] == pytest.approx(90 * math.pi / 1.8, rel=0.05)  # peak of a half-cosine
    assert math.isfinite(f["ldlj"])


def test_missing_ankle_marker_gives_nan_not_invented():
    positions, angles = _synthetic_squat()
    pos = positions.reshape(-1, 39, 3)
    pos[:, M["RANK"]] = 0.0  # marker absent for the whole episode
    f = episode_features(pos.reshape(-1, 117), angles)
    assert math.isnan(f["stance_width_ll"]) and math.isnan(f["knee_ankle_sep_ratio"])
    assert f["knee_flex_range_l"] == pytest.approx(90, abs=1.0)

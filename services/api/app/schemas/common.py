"""Enumerations mirrored from packages/core/src/types.ts."""

from __future__ import annotations

from typing import Literal, get_args

Side = Literal["left", "right"]
AssessmentType = Literal["jump_landing", "squat", "single_leg_squat", "running"]
CameraView = Literal["frontal", "sagittal"]
DetectedView = Literal["frontal", "sagittal", "ambiguous"]
ConfidenceLevel = Literal["high", "medium", "low"]
RiskCategory = Literal["low", "moderate", "elevated"]

MetricId = Literal[
    "knee_in_angle_peak",
    "knee_flexion_peak",
    "knee_flexion_initial_contact",
    "knee_flexion_excursion",
    "time_to_peak_flexion",
    "knee_ankle_separation_ratio",
    "knee_medial_offset",
    "trunk_lateral_lean_peak",
    "trunk_forward_lean_peak",
    "trunk_forward_lean_mean",
    "lateral_weight_shift",
    "landing_deceleration",
    "time_to_stabilize",
    "landing_contact_asymmetry",
    "squat_depth",
    "pelvic_drop_peak",
    "cadence",
    "vertical_oscillation",
    "overstride",
    "knee_flexion_at_strike",
    "step_time_asymmetry",
    "knee_in_angle_asymmetry",
    "knee_flexion_asymmetry",
    "movement_consistency",
    "form_drift_knee_in",
    "form_drift_depth",
    "form_drift_trunk",
    "form_drift_overstride",
]
MetricUnit = Literal["deg", "ratio", "percent", "s", "spm", "tl_per_s2", "ll", "hw"]
MetricReason = Literal["insufficient_tracking", "not_applicable_for_view", "not_detected", "insufficient_reps"]

ErrorTagId = Literal[
    "knee_valgus",
    "stiff_landing",
    "slow_stabilization",
    "trunk_lean",
    "asymmetry",
    "limited_range",
    "form_drift",
    "inconsistent_movement",
    "pelvic_drop",
    "overstride",
    "low_cadence",
    "vertical_oscillation",
]
RetakeReason = Literal["low_confidence", "insufficient_metrics", "insufficient_tracking", "no_valid_reps", "view_mismatch"]

ActivityContext = Literal[
    "running", "team_sport", "court_sport", "gym", "dance", "general_fitness", "returning_to_activity"
]
ExperienceLevel = Literal["new", "regular", "competitive"]

ASSESSMENT_TYPES: tuple[str, ...] = get_args(AssessmentType)
ERROR_TAG_IDS: tuple[str, ...] = get_args(ErrorTagId)
RISK_CATEGORIES: tuple[str, ...] = get_args(RiskCategory)

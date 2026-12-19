"""Human labels and value formatting for metrics: port of packages/core/src/risk/format.ts.

Numbers are formatted like JavaScript's `Number.prototype.toFixed`: rounded on the exact binary value of the
float, ties away from zero (so 14.5° is "15°", where Python's own formatting would give "14°"), and a negative
value that rounds to zero is shown without its sign.
"""

from __future__ import annotations

import math
import re
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from app.risk.data import is_number

LABELS: dict[str, str] = {
    "knee_in_angle_peak": "Knee-in angle (peak)",
    "knee_flexion_peak": "Knee bend (peak)",
    "knee_flexion_initial_contact": "Knee bend at initial contact",
    "knee_flexion_excursion": "Knee bend after contact",
    "time_to_peak_flexion": "Time to deepest knee bend",
    "knee_ankle_separation_ratio": "Knee-to-ankle width ratio",
    "knee_medial_offset": "Knee inward offset",
    "trunk_lateral_lean_peak": "Sideways trunk lean (peak)",
    "trunk_forward_lean_peak": "Forward trunk lean (peak)",
    "trunk_forward_lean_mean": "Forward trunk lean (average)",
    "lateral_weight_shift": "Sideways weight shift",
    "landing_deceleration": "Landing deceleration",
    "time_to_stabilize": "Time to settle after landing",
    "landing_contact_asymmetry": "Left-right landing timing difference",
    "squat_depth": "Squat depth",
    "pelvic_drop_peak": "Pelvic drop (peak)",
    "cadence": "Cadence",
    "vertical_oscillation": "Vertical bounce",
    "overstride": "Overstride",
    "knee_flexion_at_strike": "Knee bend at foot strike",
    "step_time_asymmetry": "Step timing difference",
    "knee_in_angle_asymmetry": "Knee-in difference between sides",
    "knee_flexion_asymmetry": "Knee bend difference between sides",
    "movement_consistency": "Movement consistency",
    "form_drift_knee_in": "Knee-in change over the set",
    "form_drift_depth": "Depth change over the set",
    "form_drift_trunk": "Trunk lean change over the set",
    "form_drift_overstride": "Overstride change over the run",
}

# Short phrase placed before a value in observations, e.g. "peak" → "(peak 14°)".
VALUE_PHRASES: dict[str, str] = {
    "knee_in_angle_peak": "peak",
    "knee_ankle_separation_ratio": "knee-to-ankle width ratio",
    "knee_flexion_excursion": "knee bend after contact",
    "knee_flexion_initial_contact": "knee bend at contact",
    "time_to_stabilize": "time to settle",
    "trunk_lateral_lean_peak": "peak sideways lean",
    "trunk_forward_lean_peak": "peak forward lean",
    "trunk_forward_lean_mean": "average forward lean",
    "knee_in_angle_asymmetry": "knee-in difference",
    "knee_flexion_asymmetry": "knee bend difference",
    "landing_contact_asymmetry": "landing timing difference",
    "lateral_weight_shift": "shift",
    "squat_depth": "depth",
    "form_drift_knee_in": "knee-in change",
    "form_drift_depth": "depth change",
    "movement_consistency": "consistency",
    "pelvic_drop_peak": "peak drop",
    "overstride": "foot ahead of hips",
    "cadence": "cadence",
    "vertical_oscillation": "bounce",
    "step_time_asymmetry": "step timing difference",
    "form_drift_overstride": "overstride change",
}

_NEGATIVE_ZERO = re.compile(r"-0(\.0+)?")


def metric_label(metric_id: Any) -> str:
    label = LABELS.get(metric_id) if isinstance(metric_id, str) else None
    return label if label is not None else str(metric_id).replace("_", " ")


def metric_value_phrase(metric_id: Any) -> str:
    phrase = VALUE_PHRASES.get(metric_id) if isinstance(metric_id, str) else None
    return phrase if phrase is not None else metric_label(metric_id).lower()


def js_number_string(value: float) -> str:
    """`String(value)` for the integers and ordinary decimals that reach text here (17 → "17", 17.0 → "17")."""
    if isinstance(value, float) and value.is_integer() and abs(value) < 1e21:
        return str(int(value))
    return str(value)


def to_fixed(value: float, digits: int) -> str:
    """JavaScript `value.toFixed(digits)` for a finite number."""
    sign = "-" if value < 0 else ""
    magnitude = abs(value)
    if magnitude >= 1e21:
        return sign + js_number_string(magnitude)
    rounded = Decimal(magnitude).quantize(Decimal(1).scaleb(-digits), rounding=ROUND_HALF_UP)
    return sign + format(rounded, "f")


def _fixed(value: float, digits: int) -> str:
    text = to_fixed(value, digits)
    return text[1:] if _NEGATIVE_ZERO.fullmatch(text) else text


def format_metric_value(value: Any, unit: Any) -> str:
    """deg → "14°"; s → "0.45 s"; percent → "72%"; spm → "168 spm"; ratios and LL/HW/TL units → 2 decimals;
    null → "Not measured"."""
    if not is_number(value) or not math.isfinite(value):
        return "Not measured"
    if unit == "deg":
        return f"{_fixed(value, 0)}°"
    if unit == "s":
        return f"{_fixed(value, 2)} s"
    if unit == "percent":
        return f"{_fixed(value, 0)}%"
    if unit == "spm":
        return f"{_fixed(value, 0)} spm"
    if unit == "ratio":
        return _fixed(value, 2)
    if unit == "ll":
        return f"{_fixed(value, 2)} leg lengths"
    if unit == "hw":
        return f"{_fixed(value, 2)} hip widths"
    if unit == "tl_per_s2":
        return f"{_fixed(value, 2)} torso lengths/s²"
    return _fixed(value, 2)

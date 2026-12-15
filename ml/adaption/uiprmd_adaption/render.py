"""Text rendering of episode features for the Adaption SFT dataset (instruction -> JSON response).

The SAME rendering is re-implemented in TypeScript in ``apps/app/api/quality-model.ts``; parity is checked
by golden fixtures (``ml/adaption/reports/render_fixtures.json``) that both test suites read.

Rules (kept deliberately simple so both languages produce byte-identical text):
- numbers use "round half away from zero" on the IEEE double value, via integer arithmetic;
- a missing value renders as ``n/a`` without its unit;
- a profile lists only its own features, in a fixed order; groups with no feature in the profile are omitted.
"""
from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass

from .constants import EXERCISES


@dataclass(frozen=True)
class Part:
    key: str
    prefix: str
    unit: str
    decimals: int


def _lr(base: str, unit: str, decimals: int) -> tuple[Part, Part]:
    return Part(f"{base}_l", "L", unit, decimals), Part(f"{base}_r", "R", unit, decimals)


DEG, DEG_S, SEC, LL, PCT = " deg", " deg/s", " s", " leg lengths", "%"

GROUPS: tuple[tuple[str, tuple[Part, ...]], ...] = (
    ("duration", (Part("duration_s", "", SEC, 1),)),
    ("knee flexion range", _lr("knee_flex_range", DEG, 0)),
    ("hip flexion range", _lr("hip_flex_range", DEG, 0)),
    ("peak knee flexion speed", _lr("knee_flex_vel_peak", DEG_S, 0)),
    ("pelvis vertical range", (Part("pelvis_drop_ll", "", LL, 2),)),
    ("trunk inclination", (Part("trunk_incl_peak", "peak", DEG, 0), Part("trunk_incl_range", "range", DEG, 0))),
    ("knee-to-ankle separation ratio at peak knee flexion", (Part("knee_ankle_sep_ratio", "", "", 2),)),
    ("max stance width", (Part("stance_width_ll", "", LL, 2),)),
    ("max stance length", (Part("stance_length_ll", "", LL, 2),)),
    ("ankle lift", (Part("ankle_lift_l_ll", "L", LL, 2), Part("ankle_lift_r_ll", "R", LL, 2))),
    ("shoulder elevation range", _lr("shoulder_elev_range", DEG, 0)),
    ("arm elevation plane", _lr("arm_plane", DEG, 0)),
    ("mean elbow flexion", _lr("elbow_flex_mean", DEG, 0)),
    ("asymmetry", (Part("knee_asym_pct", "knee", PCT, 0), Part("hip_asym_pct", "hip", PCT, 0),
                   Part("shoulder_asym_pct", "shoulder", PCT, 0))),
    ("smoothness (log dimensionless jerk)", (Part("ldlj", "", "", 1),)),
)
ALL_KEYS: tuple[str, ...] = tuple(p.key for _, parts in GROUPS for p in parts)

# Feature profiles. "camera_*" are the features a phone-camera squat analysis (MoveGuard app, MediaPipe)
# can provide; training on them lets the in-app integration send only what it really measures.
CAMERA_COMMON = ("duration_s", "knee_flex_range_l", "knee_flex_range_r", "pelvis_drop_ll", "knee_asym_pct")
PROFILES: dict[str, dict[str, object]] = {
    "full": {"title": "full motion-capture feature set", "keys": ALL_KEYS},
    "camera_front": {"title": "camera-compatible subset, front view", "keys": CAMERA_COMMON + ("knee_ankle_sep_ratio",)},
    "camera_side": {"title": "camera-compatible subset, side view", "keys": CAMERA_COMMON + ("trunk_incl_peak",)},
}
PROFILE_NAMES: tuple[str, ...] = tuple(PROFILES)

FORMS = ("correct", "incorrect")
EXERCISE_LABELS: tuple[str, ...] = tuple(EXERCISES.values())


def fmt_number(x: float | None, decimals: int) -> str:
    """Round half away from zero with integer arithmetic (identical in the TypeScript port)."""
    if x is None or not isinstance(x, (int, float)) or not math.isfinite(x):
        return "n/a"
    scaled = math.floor(abs(x) * (10**decimals) + 0.5)
    s = str(int(scaled))
    if decimals > 0:
        s = s.rjust(decimals + 1, "0")
        s = s[:-decimals] + "." + s[-decimals:]
    return "-" + s if (x < 0 and scaled != 0) else s


def render_instruction(features: dict[str, float | None], profile: str = "full") -> str:
    spec = PROFILES[profile]
    keys = set(spec["keys"])  # type: ignore[arg-type]
    groups: list[str] = []
    for label, parts in GROUPS:
        rendered = []
        for p in parts:
            if p.key not in keys:
                continue
            value = fmt_number(features.get(p.key), p.decimals)
            text = value if value == "n/a" else value + p.unit
            rendered.append(f"{p.prefix} {text}" if p.prefix else text)
        if rendered:
            groups.append(f"{label} {', '.join(rendered)}")
    return (
        "Classify the exercise and the form of this movement repetition from its features "
        f"({spec['title']}): " + "; ".join(groups) + "."
    )


def render_response(exercise_code: str, form: str) -> str:
    if form not in FORMS:
        raise ValueError(f"form must be one of {FORMS}")
    return json.dumps({"exercise": EXERCISES[exercise_code], "form": form})


_JSON_OBJECT = re.compile(r"\{[^{}]*\}")


def parse_response(text: str) -> dict[str, str] | None:
    """Parse the model's JSON label. Returns None for anything that is not a valid label pair."""
    if not isinstance(text, str):
        return None
    for match in _JSON_OBJECT.finditer(text):
        try:
            obj = json.loads(match.group(0))
        except (ValueError, TypeError):
            continue
        if isinstance(obj, dict) and obj.get("exercise") in EXERCISE_LABELS and obj.get("form") in FORMS:
            return {"exercise": obj["exercise"], "form": obj["form"]}
    return None

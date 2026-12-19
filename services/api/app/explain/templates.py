"""Template explanations (ANALYSIS_SPEC §11): port of packages/core/src/risk/explain.ts.

Grounded in the assessment type, the produced tags with sides and the measured values only, in calm,
non-diagnostic language. When pain was reported, the next steps lead with seeing a qualified healthcare
professional and say that no routine was generated. Observation templates come from `error_tags.json`.
"""

from __future__ import annotations

import math
import re
from typing import Any

from app.risk.data import error_tag, is_number
from app.risk.format import format_metric_value, js_number_string, metric_value_phrase

TYPE_LABELS: dict[str, str] = {
    "jump_landing": "jump landing",
    "squat": "squat",
    "single_leg_squat": "single-leg squat",
    "running": "running",
}

PHASES: dict[str, str] = {
    "jump_landing": "during landing",
    "squat": "during the squat",
    "single_leg_squat": "during the single-leg squat",
    "running": "while running",
}

RETAKE_TEXT: dict[str, str] = {
    "low_confidence": "Tracking confidence was too low for a reliable result.",
    "insufficient_metrics": "Too few measurements could be taken from this recording.",
    "insufficient_tracking": "Your body was not tracked clearly enough.",
    "no_valid_reps": "We could not detect enough complete repetitions.",
    "view_mismatch": "The camera angle did not match the one this assessment needs.",
}

EXPLANATION_DISCLAIMER = (
    "This is a movement screening result, not a diagnosis, and it does not predict injury. The score comes from a "
    "development heuristic that has not been clinically validated."
)
DEFAULT_RETEST_WEEKS = 4

# JavaScript's `\s` (WhiteSpace and LineTerminator), so spacing is tidied exactly as in the TypeScript port.
_WS = "[\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]"
_EMPTY_PARENS = re.compile(f"{_WS}*\\({_WS}*\\)")
_RUNS = re.compile(f"{_WS}{{2,}}")
_BEFORE_PUNCTUATION = re.compile(f"{_WS}+([.,)])")


def _capitalise(text: str) -> str:
    return text[:1].upper() + text[1:]


def _js_round(value: float) -> int:
    """`Math.round`: nearest integer, halves toward +∞."""
    floor = math.floor(value)
    return floor + 1 if value - floor >= 0.5 else floor


_MISSING = object()


def _not_null(metric: dict[str, Any]) -> bool:
    """`metric.value !== null`: a missing value is undefined, not null (it is then shown as "Not measured")."""
    return metric.get("value", _MISSING) is not None


def observation_for(tag: dict[str, Any], features: dict[str, Any]) -> dict[str, Any]:
    """Observation sentence for one tag, using the strongest contributing metric's measured value."""
    entry = error_tag(tag.get("id"))
    side = tag.get("side")
    metrics = [m for m in features.get("metrics") or [] if isinstance(m, dict)]
    value_text = ""
    for metric_id in tag.get("metricIds") or []:
        loose = next(
            (
                m
                for m in metrics
                if m.get("id") == metric_id
                and _not_null(m)
                and (m.get("side") == side or m.get("side") is None or side is None)
            ),
            None,
        )
        sided = next((m for m in metrics if m.get("id") == metric_id and m.get("side") == side and _not_null(m)), None)
        pick = sided if sided is not None else loose
        if pick is not None:
            value_text = f"{metric_value_phrase(metric_id)} {format_metric_value(pick.get('value'), pick.get('unit'))}"
            break
    no_side = entry.get("observationNoSide")
    template: str = no_side if not side and no_side else entry["observation"]
    text = (
        template.replace("{side}", str(side) if side is not None else "", 1)
        .replace("{phase}", PHASES.get(features.get("assessmentType"), ""), 1)  # type: ignore[arg-type]
        .replace("{value}", value_text, 1)
    )
    if not value_text:
        text = _EMPTY_PARENS.sub("", text, count=1)
    text = _capitalise(_BEFORE_PUNCTUATION.sub(r"\1", _RUNS.sub(" ", text)))
    observation: dict[str, Any] = {"tagId": tag.get("id"), "text": text}
    if side:
        observation["side"] = side
    return observation


def _summary(features: dict[str, Any], risk: dict[str, Any]) -> str:
    label = TYPE_LABELS.get(features.get("assessmentType"), "movement")  # type: ignore[arg-type]
    if risk.get("status") == "retake_required":
        why = [RETAKE_TEXT[r] for r in risk.get("retakeReasons") or [] if isinstance(r, str) and r in RETAKE_TEXT]
        intro = f"We could not produce a reliable result from this {label} recording."
        return " ".join([intro, *why[:2], "Please record it again."])
    score, category = risk.get("score"), risk.get("category")
    if risk.get("status") != "scored" or score is None or not category:
        return (
            f"A score is not available for this {label} assessment right now. Your measurements are still shown below."
        )
    count = len(risk.get("tags") or [])
    if count == 0:
        patterns = "No movement patterns stood out above the screening thresholds."
    elif count == 1:
        patterns = "One movement pattern stood out and is worth working on."
    else:
        patterns = f"{count} movement patterns stood out and are worth working on."
    return (
        f"Your {label} assessment scored {js_number_string(score)} out of 100 on the development screening scale, "
        f"in the {category} range. {patterns}"
    )


def _next_steps(features: dict[str, Any], risk: dict[str, Any], pain_reported: bool, retest_weeks: int) -> list[str]:
    steps: list[str] = []
    if pain_reported:
        steps.append(
            "Because you reported pain, please speak with a qualified healthcare professional, such as a "
            "physiotherapist or doctor, before relying on this result or starting new exercises."
        )
        steps.append("No exercise routine was generated for this assessment because pain was reported.")
    if risk.get("status") == "retake_required":
        reasons = risk.get("retakeReasons") or []
        if "view_mismatch" in reasons:
            steps.append(
                "Place the camera side-on to you, as shown in the setup guide."
                if features.get("view") == "sagittal"
                else "Place the camera directly in front of you, as shown in the setup guide."
            )
        if any(r in ("low_confidence", "insufficient_tracking", "insufficient_metrics") for r in reasons):
            steps.append(
                "Use good lighting, wear fitted clothing and keep your whole body in the frame from head to feet."
            )
        if "no_valid_reps" in reasons:
            steps.append("Complete the full number of repetitions at a steady, controlled pace.")
        steps.append("Record the assessment again when you are ready.")
        return steps
    steps.append(
        "Review the replay to see the highlighted moments in your movement."
        if risk.get("tags")
        else "Review the replay to see how you moved."
    )
    if not pain_reported:
        steps.append("Work through your recommended routine, which focuses on the patterns found in this assessment.")
    steps.append(f"Re-test in {retest_weeks} weeks to compare with this result.")
    return steps


def build_template_explanation(
    features: dict, risk: dict, pain_reported: bool, *, retest_weeks: float | None = None
) -> dict:
    """Grounded explanation from the produced tags and measured values only.

    Returns an `Explanation` dict with `source: "template"` and the standard disclaimer. When pain was
    reported, `nextSteps` lead with seeing a qualified healthcare professional. `retest_weeks` (default 4) is
    rounded to whole weeks.
    """
    weeks = (
        _js_round(retest_weeks)
        if is_number(retest_weeks) and math.isfinite(retest_weeks) and retest_weeks > 0  # type: ignore[arg-type]
        else DEFAULT_RETEST_WEEKS
    )
    scored = risk.get("status") == "scored"
    return {
        "source": "template",
        "summary": _summary(features, risk),
        "observations": [observation_for(tag, features) for tag in risk.get("tags") or []] if scored else [],
        "nextSteps": _next_steps(features, risk, bool(pain_reported), weeks),
        "disclaimer": EXPLANATION_DISCLAIMER,
    }

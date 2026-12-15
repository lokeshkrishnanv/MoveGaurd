"""Validation of model-generated explanations (ANALYSIS_SPEC §11). Pure functions, no network.

A Gemini explanation is accepted only if every check passes; otherwise the caller uses the template explanation.
Checks:
- shape and length limits (summary ≤ 600, ≤ 6 observations of ≤ 280, 1–4 next steps of ≤ 200 characters);
- observations reference only produced tags, with a produced side (or no side);
- the text does not mention a movement pattern that was not produced (keyword stems per tag);
- every number in the text equals a provided measurement value at the precision written (rounding allowed);
- no exercise names outside the vetted library (generic exercise vocabulary is rejected unless it is part of a
  library exercise name or of the assessment type);
- no banned diagnostic or outcome language (`diagnos*`, `injur* risk of <n>`, `tear`, `rupture`, `disease`,
  `guarantee`, `cure`, `treat*`, plus conservative extras: named conditions, probabilities, prevention promises);
- no links or markup;
- when pain was reported, the first next step advises seeing a qualified healthcare professional.
Returned reason codes are safe to log (they never contain generated text).
"""

from __future__ import annotations

import re
from typing import Any

MAX_SUMMARY = 600
MAX_OBSERVATIONS = 6
MAX_OBSERVATION = 280
MAX_NEXT_STEPS = 4
MAX_NEXT_STEP = 200

_BANNED: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"diagnos", re.I), "banned_language"),
    (re.compile(r"injur\w*\s+risk\s+of\s+\d", re.I), "banned_language"),
    (re.compile(r"\btear(s|ing)?\b|\btorn\b", re.I), "banned_language"),
    (re.compile(r"ruptur", re.I), "banned_language"),
    (re.compile(r"disease", re.I), "banned_language"),
    (re.compile(r"guarantee", re.I), "banned_language"),
    (re.compile(r"\bcur(e|es|ed|ing)\b", re.I), "banned_language"),
    (re.compile(r"\btreat", re.I), "banned_language"),
    (re.compile(r"probabilit|likelihood|chance of (an |a )?injur|\d\s*%\s*(risk|chance)", re.I), "banned_language"),
    (re.compile(r"\bprevent\w*\s+(\w+\s+){0,2}injur", re.I), "banned_language"),
    (
        re.compile(
            r"\b(acl|mcl|pcl|meniscus|ligament|tendinitis|tendonitis|tendinopathy|patellofemoral|syndrome|"
            r"sprain|strain injury|fracture|arthritis|inflammation|condition|disorder|pathology)\b",
            re.I,
        ),
        "banned_language",
    ),
)

_MARKUP = re.compile(r"https?://|www\.|[<>]|\]\(|\*\*|`")
_NUMBER = re.compile(r"\d+(?:\.\d+)?")
_PROFESSIONAL = re.compile(
    r"\b(physiotherapist|physio|physical therapist|doctor|gp|healthcare professional|health care professional|"
    r"health professional|medical professional|clinician|sports medicine)\b",
    re.I,
)

# Stems that indicate a specific movement pattern; mentioning a pattern that was not produced is ungrounded.
_TAG_STEMS: dict[str, re.Pattern[str]] = {
    "knee_valgus": re.compile(r"valgus|knees? (cav|collaps)", re.I),
    "stiff_landing": re.compile(r"\bstiff", re.I),
    "slow_stabilization": re.compile(r"stabili[sz]", re.I),
    "trunk_lean": re.compile(r"trunk lean|leaning", re.I),
    "asymmetry": re.compile(r"asymmetr|imbalance", re.I),
    "limited_range": re.compile(r"limited range|range of motion", re.I),
    "form_drift": re.compile(r"\bdrift", re.I),
    "inconsistent_movement": re.compile(r"inconsisten", re.I),
    "pelvic_drop": re.compile(r"pelvi|hip drop", re.I),
    "overstride": re.compile(r"overstrid", re.I),
    "low_cadence": re.compile(r"cadence", re.I),
    "vertical_oscillation": re.compile(r"oscillat|bounc", re.I),
}

# Generic exercise vocabulary. Any of these left after removing library names and assessment terms is rejected.
_EXERCISE_WORDS = re.compile(
    r"\b(squats?|lunges?|deadlifts?|nordic|planks?|bridges?|clamshells?|curls?|presses|press|rows?|step[- ]?ups?|"
    r"step[- ]?downs?|split squats?|pistol|burpees?|box jumps?|hops?|hopping|bounds|sprints?|skaters?|"
    r"band(ed)? walks?|monster walks?|lateral walks?|calf raises?|heel raises?|stretch(es|ing)?|foam roll\w*|"
    r"yoga|pilates|wall sits?|goblet|sumo|bulgarian|cossack|drills?|marching|dead bugs?|balance exercises?)\b",
    re.I,
)
_ASSESSMENT_TERMS: dict[str, tuple[str, ...]] = {
    "squat": ("squats", "squat"),
    "single_leg_squat": ("single-leg squats", "single-leg squat", "single leg squats", "single leg squat", "squats", "squat"),
    "jump_landing": ("jump landings", "jump landing", "landings", "landing", "jumps", "jump"),
    "running": ("running", "runs", "run", "strides", "stride"),
}


def _texts(candidate: dict[str, Any]) -> list[str]:
    texts = [str(candidate.get("summary") or "")]
    texts += [str(o.get("text") or "") for o in candidate.get("observations") or [] if isinstance(o, dict)]
    texts += [str(s) for s in candidate.get("nextSteps") or []]
    return texts


def _shape_problems(candidate: Any) -> list[str]:
    if not isinstance(candidate, dict):
        return ["shape"]
    summary = candidate.get("summary")
    observations = candidate.get("observations")
    steps = candidate.get("nextSteps")
    if not isinstance(summary, str) or not isinstance(observations, list) or not isinstance(steps, list):
        return ["shape"]
    problems: list[str] = []
    if not summary.strip() or len(summary) > MAX_SUMMARY:
        problems.append("length")
    if len(observations) > MAX_OBSERVATIONS or not 1 <= len(steps) <= MAX_NEXT_STEPS:
        problems.append("length")
    for obs in observations:
        if not isinstance(obs, dict) or not isinstance(obs.get("text"), str) or not isinstance(obs.get("tagId"), str):
            return ["shape"]
        if not obs["text"].strip() or len(obs["text"]) > MAX_OBSERVATION:
            problems.append("length")
    for step in steps:
        if not isinstance(step, str):
            return ["shape"]
        if not step.strip() or len(step) > MAX_NEXT_STEP:
            problems.append("length")
    return problems


def _number_allowed(token: str, values: list[float]) -> bool:
    decimals = len(token.split(".", 1)[1]) if "." in token else 0
    number = float(token)
    return any(abs(round(abs(v), decimals) - number) < 1e-9 for v in values)


def _strip_phrases(text: str, phrases: list[str]) -> str:
    for phrase in sorted({p for p in phrases if p}, key=len, reverse=True):
        text = re.sub(re.escape(phrase), " ", text, flags=re.I)
    return text


def validate_explanation(
    candidate: Any,
    *,
    tags: list[dict[str, Any]],
    measurements: list[dict[str, Any]],
    pain_reported: bool,
    exercise_names: list[str],
    assessment_type: str,
) -> list[str]:
    """Reason codes for every failed check (empty list = acceptable)."""
    problems = _shape_problems(candidate)
    if "shape" in problems:
        return problems
    produced = {(t.get("id"), t.get("side")) for t in tags}
    produced_ids = {t.get("id") for t in tags}
    for obs in candidate["observations"]:
        tag_id, side = obs.get("tagId"), obs.get("side")
        if tag_id not in produced_ids or (side is not None and (tag_id, side) not in produced):
            problems.append("ungrounded_tag")
            break

    texts = _texts(candidate)
    joined = "\n".join(texts)
    if _MARKUP.search(joined):
        problems.append("markup")
    for pattern, code in _BANNED:
        if pattern.search(joined):
            problems.append(code)
            break
    for tag_id, stem in _TAG_STEMS.items():
        if tag_id not in produced_ids and stem.search(joined):
            problems.append("ungrounded_tag_mention")
            break

    values = [float(m["value"]) for m in measurements if isinstance(m.get("value"), (int, float))]
    if any(not _number_allowed(token, values) for token in _NUMBER.findall(joined)):
        problems.append("ungrounded_number")

    remaining = _strip_phrases(joined, list(exercise_names) + list(_ASSESSMENT_TERMS.get(assessment_type, ())))
    if _EXERCISE_WORDS.search(remaining):
        problems.append("unknown_exercise")

    if pain_reported and not _PROFESSIONAL.search(candidate["nextSteps"][0] if candidate["nextSteps"] else ""):
        problems.append("pain_rule")
    return list(dict.fromkeys(problems))

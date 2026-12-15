"""Explanation orchestration: Gemini when configured (scored results only), validated, else templates."""

from __future__ import annotations

import logging
from typing import Any

from app.config import Settings
from app.core_data import CoreData
from app.errors import NotConfigured
from app.explain import templates
from app.explain.gemini import ExplanationGenerator, GeminiClient
from app.explain.validator import validate_explanation
from app.parity import call_parity

log = logging.getLogger("moveguard.explain")

# Decimal places sent to the model per unit; the validator accepts these values or roundings of them.
_DECIMALS = {"deg": 1, "ratio": 2, "percent": 0, "s": 2, "spm": 0, "tl_per_s2": 1, "ll": 2, "hw": 2}


def build_facts(features: dict[str, Any], risk: dict[str, Any], pain_reported: bool, core_data: CoreData) -> dict[str, Any]:
    """The only information a language model ever receives about an assessment."""
    tags = []
    for tag in risk.get("tags") or []:
        entry = {"tagId": tag["id"], "label": core_data.tag_label(tag["id"])}
        if tag.get("side"):
            entry["side"] = tag["side"]
        tags.append(entry)
    measurements = []
    for metric in features.get("metrics") or []:
        value = metric.get("value")
        if not isinstance(value, (int, float)) or isinstance(value, bool):
            continue
        entry = {"metricId": metric["id"], "value": round(float(value), _DECIMALS.get(metric.get("unit"), 2)), "unit": metric.get("unit")}
        if metric.get("side"):
            entry["side"] = metric["side"]
        measurements.append(entry)
    return {
        "assessmentType": features.get("assessmentType"),
        "view": features.get("view"),
        "painReported": pain_reported,
        "tags": tags,
        "measurements": measurements,
    }


class Explainer:
    def __init__(self, settings: Settings, core_data: CoreData, generator: ExplanationGenerator | None = None) -> None:
        self._core_data = core_data
        if generator is None and settings.gemini_configured:
            generator = GeminiClient(settings)
        self.generator = generator

    @property
    def provider(self) -> str:
        return "gemini" if self.generator is not None else "template"

    def explain(self, features: dict[str, Any], risk: dict[str, Any], pain_reported: bool) -> dict[str, Any]:
        template = call_parity(templates.build_template_explanation, features, risk, pain_reported)
        if self.generator is None or risk.get("status") != "scored":
            return template
        facts = build_facts(features, risk, pain_reported, self._core_data)
        candidate = self.generator.generate(facts)
        if candidate is None:
            return template
        try:
            exercise_names = self._core_data.exercises().names
        except NotConfigured:
            exercise_names = []
        problems = validate_explanation(
            candidate,
            tags=risk.get("tags") or [],
            measurements=facts["measurements"],
            pain_reported=pain_reported,
            exercise_names=exercise_names,
            assessment_type=str(features.get("assessmentType", "")),
        )
        if problems:
            log.info(
                "explanation_rejected",
                extra={"event": "explanation", "provider": "gemini", "outcome": "rejected", "reason": ",".join(problems)},
            )
            return template
        log.info("explanation_accepted", extra={"event": "explanation", "provider": "gemini", "outcome": "accepted"})
        observations = []
        for obs in candidate["observations"]:
            item = {"tagId": obs["tagId"], "text": obs["text"].strip()}
            if obs.get("side"):
                item["side"] = obs["side"]
            observations.append(item)
        return {
            "source": "gemini",
            "summary": candidate["summary"].strip(),
            "observations": observations,
            "nextSteps": [step.strip() for step in candidate["nextSteps"]],
            "disclaimer": template.get("disclaimer", ""),
        }

    def close(self) -> None:
        if self.generator is not None:
            self.generator.close()

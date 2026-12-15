"""Template explanations (ANALYSIS_SPEC §11). Stub: implemented by api-parity (moveguard_core)."""

from __future__ import annotations


def build_template_explanation(features: dict, risk: dict, pain_reported: bool) -> dict:
    """Grounded explanation from the produced tags and measured values only.

    Returns an `Explanation` dict with `source: "template"` and the standard disclaimer. When pain was
    reported, `nextSteps` lead with seeing a qualified healthcare professional.
    """
    raise NotImplementedError("explain.templates.build_template_explanation is implemented by api-parity")

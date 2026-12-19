"""Template explanation parity with packages/core (ANALYSIS_SPEC §11).

Every case of tests/data/planner/templates.json (written by the TypeScript `buildTemplateExplanation`, see
tests/data/planner/generate.test.ts) gives exactly the same `Explanation` from `app.explain.templates`: every parity
fixture with and without pain, every heuristic.json case, model-style tags for every observation template, retakes,
unavailable scores, and value formatting (rounding ties, negative zero, every unit).
"""

from __future__ import annotations

import copy
from typing import Any

import pytest

from app.core_data import CoreData
from app.errors import NotConfigured
from app.explain.templates import EXPLANATION_DISCLAIMER, build_template_explanation
from app.risk import data
from app.risk.format import format_metric_value, to_fixed
from app.risk.heuristic import score_heuristic
from tests.test_parity_risk import CORE_DATA, fixture_features, load_oracle

TEMPLATES = load_oracle("templates.json")
HEURISTIC = {c["name"]: c for c in load_oracle("heuristic.json")["cases"]}


@pytest.fixture(autouse=True, scope="module")
def repository_core_data():
    data.use_core_data(CoreData(CORE_DATA))
    yield
    data.use_core_data(None)


def inputs(case: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    """(features, risk) of a case: inline, a parity fixture, or a heuristic.json case and its TypeScript risk."""
    if "heuristicCase" in case:
        source = HEURISTIC[case["heuristicCase"]]
        features = fixture_features(source["fixture"]) if "fixture" in source else source["features"]
        return copy.deepcopy(features), copy.deepcopy(source["expected"])
    features = fixture_features(case["fixture"]) if "fixture" in case else case["features"]
    return copy.deepcopy(features), copy.deepcopy(case["risk"])


@pytest.mark.parametrize("case", TEMPLATES["cases"], ids=lambda c: c["name"])
def test_template_explanation_matches_typescript(case):
    features, risk = inputs(case)
    options = {"retest_weeks": case["retestWeeks"]} if "retestWeeks" in case else {}
    assert build_template_explanation(features, risk, case["painReported"], **options) == case["expected"]


def test_every_fixture_is_explained_with_and_without_pain():
    from tests.test_parity_risk import FIXTURE_NAMES

    covered = {(c["fixture"], c["painReported"]) for c in TEMPLATES["cases"] if "fixture" in c}
    assert covered == {(name, pain) for name in FIXTURE_NAMES for pain in (False, True)}


def test_the_python_risk_explains_like_the_typescript_risk():
    """End to end on the fixtures: Python heuristic → Python templates equals the TypeScript explanation."""
    for case in TEMPLATES["cases"]:
        if "fixture" not in case:
            continue
        features = fixture_features(case["fixture"])
        explanation = build_template_explanation(features, score_heuristic(features), case["painReported"])
        assert explanation == case["expected"], case["name"]


def test_pain_leads_with_a_professional_and_withholds_the_routine():
    features = fixture_features("squat_valgus_left")
    explanation = build_template_explanation(features, score_heuristic(features), True)
    assert explanation["nextSteps"][0].startswith("Because you reported pain, please speak with a qualified healthcare professional")
    assert explanation["nextSteps"][1] == "No exercise routine was generated for this assessment because pain was reported."
    assert not any("recommended routine" in step for step in explanation["nextSteps"])
    assert explanation["source"] == "template" and explanation["disclaimer"] == EXPLANATION_DISCLAIMER


@pytest.mark.parametrize(
    ("value", "digits", "text"),
    [
        (14.5, 0, "15"),  # an exact binary tie rounds up, as toFixed does (Python's format would give "14")
        (0.125, 2, "0.13"),
        (2.675, 2, "2.67"),  # 2.675 is 2.67499999… in binary
        (-2.5, 0, "-3"),
        (-0.2, 0, "-0"),
        (1e21, 2, "1e+21"),
        (0.0, 2, "0.00"),
    ],
)
def test_to_fixed_matches_javascript(value, digits, text):
    assert to_fixed(value, digits) == text


@pytest.mark.parametrize(
    ("value", "unit", "text"),
    [
        (14.4, "deg", "14°"),
        (-0.2, "deg", "0°"),
        (0.456, "s", "0.46 s"),
        (72.4, "percent", "72%"),
        (168.6, "spm", "169 spm"),
        (0.876, "ratio", "0.88"),
        (0.311, "ll", "0.31 leg lengths"),
        (0.2, "hw", "0.20 hip widths"),
        (1.5, "tl_per_s2", "1.50 torso lengths/s²"),
        (3.14159, "unknown", "3.14"),
        (None, "deg", "Not measured"),
        (float("nan"), "deg", "Not measured"),
        ("14", "deg", "Not measured"),
    ],
)
def test_format_metric_value(value, unit, text):
    assert format_metric_value(value, unit) == text


def test_a_tag_the_catalog_cannot_explain_is_not_configured():
    risk = {"status": "scored", "score": 40, "category": "moderate", "tags": [{"id": "made_up", "severity": 0.9, "metricIds": []}]}
    with pytest.raises(NotConfigured):
        build_template_explanation({"assessmentType": "squat", "view": "frontal", "metrics": []}, risk, False)

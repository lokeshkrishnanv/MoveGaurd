"""Instruction/response rendering: deterministic text, profiles, rounding rule shared with TypeScript."""
from __future__ import annotations

import json
import math
from pathlib import Path

import pytest

from uiprmd_adaption.features import FEATURE_KEYS
from uiprmd_adaption.render import (
    ALL_KEYS, PROFILES, fmt_number, parse_response, render_instruction, render_response,
)

FIXTURES = Path(__file__).resolve().parent.parent / "reports" / "render_fixtures.json"


@pytest.mark.parametrize("x,d,expected", [
    (2.5, 0, "3"), (-2.5, 0, "-3"), (0.125, 2, "0.13"), (130.5, 0, "131"), (-0.4, 0, "0"), (1.005, 2, "1.00"),
    (0.0, 2, "0.00"), (12.345, 1, "12.3"), (7, 0, "7"), (0.49999, 0, "0"), (None, 1, "n/a"), (math.nan, 1, "n/a"),
    (math.inf, 0, "n/a"),
])
def test_fmt_number_round_half_away_from_zero(x, d, expected):
    # 1.005 is 1.00499999999999989... as a double, so it correctly rounds down in BOTH languages
    assert fmt_number(x, d) == expected


def test_every_feature_is_rendered_in_the_full_profile():
    assert set(ALL_KEYS) == set(FEATURE_KEYS)
    assert set(PROFILES["full"]["keys"]) == set(FEATURE_KEYS)


def test_camera_profiles_only_list_their_features_and_na_has_no_unit():
    feats = {k: 1.0 for k in FEATURE_KEYS}
    feats["knee_ankle_sep_ratio"] = None
    front = render_instruction(feats, "camera_front")
    assert "(camera-compatible subset, front view)" in front
    assert "knee-to-ankle separation ratio at peak knee flexion n/a;" in front
    assert "hip flexion" not in front and "shoulder" not in front and "trunk" not in front
    side = render_instruction(feats, "camera_side")
    assert "trunk inclination peak 1 deg;" in side and "range" not in side.split("trunk inclination")[1].split(";")[0]
    full = render_instruction(feats, "full")
    assert full.count(";") == 14 and full.endswith(".")


def test_response_round_trip_and_strict_parsing():
    r = render_response("m01", "incorrect")
    assert json.loads(r) == {"exercise": "m01 deep squat", "form": "incorrect"}
    assert parse_response(r) == {"exercise": "m01 deep squat", "form": "incorrect"}
    assert parse_response('Sure! {"exercise": "m01 deep squat", "form": "correct"} done') == {
        "exercise": "m01 deep squat", "form": "correct"}
    assert parse_response('{"exercise": "m11 jumping", "form": "correct"}') is None
    assert parse_response('{"exercise": "m01 deep squat", "form": "good"}') is None
    assert parse_response("not json") is None
    with pytest.raises(ValueError):
        render_response("m01", "good")


def test_golden_fixtures_match_current_renderer():
    cases = json.loads(FIXTURES.read_text(encoding="utf-8"))
    assert len(cases) >= 6
    for case in cases:
        assert render_instruction(case["features"], case["profile"]) == case["instruction"], case["name"]

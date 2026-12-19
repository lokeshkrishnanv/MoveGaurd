"""TTS proxy (allow-lists, unconfigured, upstream failures, cache) and Gemini output validation."""

from __future__ import annotations

import httpx
import pytest

from app.explain.service import Explainer
from app.explain.validator import validate_explanation
from tests.helpers import auth, submission

VOICES = '[{"id": "voiceAlpha1", "label": "Calm coach"}]'


def tts_harness(make_harness, make_settings, handler):
    settings = make_settings(elevenlabs_api_key="test-eleven-key", elevenlabs_voices=VOICES)
    return make_harness(settings, tts_transport=httpx.MockTransport(handler))


def test_tts_unconfigured_returns_503(client):
    response = client.post("/v1/tts", json={"cueId": "keep_knees_aligned", "voiceId": "voiceAlpha1"}, headers=auth("athlete_a"))
    assert response.status_code == 503 and response.json()["error"]["code"] == "not_configured"
    assert client.get("/v1/tts/voices", headers=auth("athlete_a")).json() == {"provider": None, "voices": []}


def test_tts_only_catalogued_cues_and_allow_listed_voices(make_harness, make_settings, parity_fakes):
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return httpx.Response(200, content=b"ID3-audio-bytes", headers={"content-type": "audio/mpeg"})

    client = tts_harness(make_harness, make_settings, handler).client
    for body, path in (
        ({"cueId": "say_anything_i_want", "voiceId": "voiceAlpha1"}, "cueId"),
        ({"cueId": "keep_knees_aligned", "voiceId": "otherVoice9"}, "voiceId"),
        # A device-voice-only cue ("pack": false) is never synthesised, so it cannot spend credits.
        ({"cueId": "device_only_cue", "voiceId": "voiceAlpha1"}, "cueId"),
    ):
        response = client.post("/v1/tts", json=body, headers=auth("athlete_a"))
        assert response.status_code == 422 and response.json()["error"]["details"][0]["path"] == path
    assert client.post("/v1/tts", json={"cueId": "Not A Cue!", "voiceId": "voiceAlpha1"}, headers=auth("athlete_a")).status_code == 422
    assert calls == []

    for _ in range(2):
        response = client.post("/v1/tts", json={"cueId": "keep_knees_aligned", "voiceId": "voiceAlpha1"}, headers=auth("athlete_a"))
        assert response.status_code == 200
        assert response.headers["content-type"] == "audio/mpeg" and response.content == b"ID3-audio-bytes"
    assert len(calls) == 1  # second request served from the cache
    sent = calls[0]
    assert sent.url.path == "/v1/text-to-speech/voiceAlpha1" and sent.headers["xi-api-key"] == "test-eleven-key"
    assert b"Keep your knees aligned." in sent.content
    assert client.get("/v1/tts/voices", headers=auth("athlete_a")).json() == {
        "provider": "elevenlabs",
        "voices": [{"id": "voiceAlpha1", "label": "Calm coach"}],
    }


@pytest.mark.parametrize(
    "upstream",
    [
        lambda request: httpx.Response(401, json={"detail": {"code": "invalid_api_key", "message": "UPSTREAM-SECRET-BODY"}}),
        lambda request: (_ for _ in ()).throw(httpx.ConnectTimeout("timeout")),
    ],
)
def test_tts_upstream_failures_become_503_without_upstream_details(make_harness, make_settings, parity_fakes, upstream):
    client = tts_harness(make_harness, make_settings, upstream).client
    response = client.post("/v1/tts", json={"cueId": "keep_knees_aligned", "voiceId": "voiceAlpha1"}, headers=auth("athlete_a"))
    assert response.status_code == 503 and response.json()["error"]["code"] == "service_unavailable"
    assert "UPSTREAM" not in response.text and "invalid_api_key" not in response.text


# ---------------------------------------------------------------------------- Gemini validation

TAGS = [{"id": "knee_valgus", "side": "left", "severity": 0.6, "metricIds": ["knee_in_angle_peak"]}]
MEASUREMENTS = [
    {"metricId": "knee_in_angle_peak", "side": "left", "value": 12.4, "unit": "deg"},
    {"metricId": "squat_depth", "value": 0.21, "unit": "ratio"},
]
GOOD = {
    "summary": "During your squats your left knee moved inward, peaking at about 12 degrees.",
    "observations": [{"tagId": "knee_valgus", "side": "left", "text": "Your left knee moved inward by up to 12.4 degrees."}],
    "nextSteps": ["Follow the routine MoveGuard suggests, starting with the Glute bridge.", "Repeat the assessment later to compare."],
}


def check(candidate, pain=False):
    return validate_explanation(
        candidate,
        tags=TAGS,
        measurements=MEASUREMENTS,
        pain_reported=pain,
        exercise_names=["Glute bridge", "Single-leg balance"],
        assessment_type="squat",
    )


def test_grounded_explanation_is_accepted():
    assert check(GOOD) == []


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ({"summary": "Your left knee moved inward by 18 degrees."}, "ungrounded_number"),
        ({"summary": "About 3 in 10 people show this pattern."}, "ungrounded_number"),
        ({"observations": [{"tagId": "trunk_lean", "text": "Your trunk leaned."}]}, "ungrounded_tag"),
        ({"observations": [{"tagId": "knee_valgus", "side": "right", "text": "Right knee moved inward."}]}, "ungrounded_tag"),
        ({"summary": "Your pelvis dropped on the left side."}, "ungrounded_tag_mention"),
        ({"summary": "This suggests a diagnosis of patellofemoral pain."}, "banned_language"),
        ({"summary": "You may tear your ACL."}, "banned_language"),
        ({"summary": "Your injury risk of 12.4 percent is moderate."}, "banned_language"),
        ({"nextSteps": ["This routine will cure the problem."]}, "banned_language"),
        ({"nextSteps": ["Add Bulgarian split squats and Nordic curls."]}, "unknown_exercise"),
        ({"nextSteps": ["See https://example.com for more."]}, "markup"),
        ({"summary": "x" * 601}, "length"),
        ({"nextSteps": []}, "length"),
    ],
)
def test_ungrounded_or_unsafe_explanations_are_rejected(change, reason):
    assert reason in check({**GOOD, **change})


def test_pain_rule_requires_professional_first():
    assert "pain_rule" in check(GOOD, pain=True)
    with_professional = {**GOOD, "nextSteps": ["Please see a physiotherapist or doctor before exercising.", *GOOD["nextSteps"]][:4]}
    assert check(with_professional, pain=True) == []


class FakeGenerator:
    def __init__(self, output):
        self.output = output
        self.calls = 0

    def generate(self, facts):
        self.calls += 1
        assert set(facts) == {"assessmentType", "view", "painReported", "tags", "measurements"}
        return self.output

    def close(self):
        pass


def test_explainer_uses_validated_gemini_output_and_falls_back(make_harness, make_settings, parity_fakes):
    good = FakeGenerator(GOOD)
    harness = make_harness(explanation_generator=good)
    assert harness.client.get("/v1/capabilities").json()["explanations"] == {"provider": "gemini"}
    record = harness.client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    explanation = record["explanation"]
    assert explanation["source"] == "gemini" and explanation["summary"] == GOOD["summary"]
    assert explanation["disclaimer"] == "Screening indicator only. Not a diagnosis."

    bad = FakeGenerator({**GOOD, "summary": "This is a diagnosis."})
    harness = make_harness(explanation_generator=bad)
    record = harness.client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    assert record["explanation"]["source"] == "template" and bad.calls == 1

    unused = FakeGenerator(GOOD)
    harness = make_harness(explanation_generator=unused)
    record = harness.client.post("/v1/assessments", json=submission(null_frames=True), headers=auth("athlete_a")).json()
    assert record["explanation"]["source"] == "template" and unused.calls == 0  # retakes never go to Gemini


def test_explainer_without_generator_is_template(make_settings, data_dir):
    from app.core_data import CoreData

    assert Explainer(make_settings(), CoreData(data_dir)).provider == "template"

"""Admin script claim merging, configuration guards, replay storage encoding and core-data absence."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.config import Settings
from app.store import firestore as fs
from scripts.set_clinician_claims import build_claims, main
from tests.helpers import auth


def test_clinician_claims_merge_and_revoke():
    assert build_claims({"beta": True}, grant=True) == {"beta": True, "role": "clinician", "clinicianVerified": True}
    assert build_claims({"beta": True, "role": "clinician", "clinicianVerified": True}, grant=False) == {"beta": True}
    assert build_claims(None, grant=False) == {}


def test_claims_script_requires_operator_and_registration():
    assert main(["grant", "--uid", "u1"]) == 2
    assert main(["grant", "--uid", "u1", "--verified-by", "Ops"]) == 2


def test_wildcard_or_malformed_origins_are_rejected():
    for value in ("*", "https://*.example.com", "https://app.example.com/path"):
        with pytest.raises(ValidationError):
            Settings(_env_file=None, allowed_origins=value)
    assert Settings(_env_file=None, allowed_origins="https://a.example, https://b.example/").allowed_origins == [
        "https://a.example",
        "https://b.example",
    ]


def test_replay_is_compressed_and_chunked_for_firestore(monkeypatch):
    replay = {"fps": 15, "t": list(range(500)), "landmarks": [[0.123456] * 132 for _ in range(500)], "keyFrames": []}
    monkeypatch.setattr(fs, "REPLAY_CHUNK_BYTES", 1000)
    chunks = fs.encode_replay(replay)
    assert len(chunks) > 1 and all(len(c) <= 1000 for c in chunks)
    assert fs.decode_replay(chunks) == replay


def test_missing_core_data_gives_503_on_dependent_endpoints(make_harness, make_settings, parity_fakes, tmp_path):
    harness = make_harness(make_settings(core_data_dir=tmp_path / "empty"))
    response = harness.client.get("/v1/exercises")
    assert response.status_code == 503 and response.json()["error"]["code"] == "not_configured"
    assert harness.client.get("/v1/health").status_code == 200


def test_exercise_library_endpoint(client):
    body = client.get("/v1/exercises", headers=auth("athlete_a")).json()
    assert body["libraryVersion"] == "library-test" and body["reviewStatus"] == "pending_clinical_review"
    assert [e["id"] for e in body["items"]] == ["marching_warm_up", "glute_bridge", "single_leg_balance"]

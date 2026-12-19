"""Test doubles: fake token verifier, account admin, clock, parity-module fakes and payload builders."""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from app.errors import Unauthenticated
from app.timeutil import iso

START = datetime(2026, 12, 15, 9, 0, 0, tzinfo=UTC)


class FakeClock:
    def __init__(self, now: datetime = START) -> None:
        self.current = now

    def __call__(self) -> datetime:
        return self.current

    def advance(self, **delta: float) -> None:
        self.current += timedelta(**delta)


def token(name: str) -> str:
    return f"test-token-{name}-0123456789"


USERS: dict[str, dict[str, Any]] = {
    "athlete_a": {"uid": "athleteA", "email": "a@example.test", "email_verified": True},
    "athlete_b": {"uid": "athleteB", "email": "b@example.test", "email_verified": True},
    "athlete_a_stale": {"uid": "athleteA", "email": "a@example.test", "email_verified": True, "stale": True},
    # Verified physiotherapist (profession recorded at verification) and a verified clinician without a profession.
    "clinician_1": {
        "uid": "clinician1",
        "email": "c1@example.test",
        "email_verified": True,
        "role": "clinician",
        "clinicianVerified": True,
        "clinicianProfession": "physiotherapist",
    },
    "clinician_2": {"uid": "clinician2", "email": "c2@example.test", "email_verified": True, "role": "clinician", "clinicianVerified": True},
    "clinician_unverified": {"uid": "clinician3", "email": "c3@example.test", "email_verified": True, "role": "clinician", "clinicianVerified": False},
    # Clinician claims on an account whose email address was never verified (for example someone who signed up
    # with a clinician's address): never treated as a verified clinician.
    "clinician_email_unverified": {"uid": "clinician4", "email": "c4@example.test", "email_verified": False, "role": "clinician", "clinicianVerified": True},
}


class FakeVerifier:
    """Accepts `token(name)` for the users above; `auth_time` is 1 minute (or 2 hours when stale) before now."""

    configured = True

    def __init__(self, clock: FakeClock) -> None:
        self.clock = clock
        self.calls = 0

    def verify(self, raw: str) -> dict[str, Any]:
        self.calls += 1
        for name, claims in USERS.items():
            if raw == token(name):
                age = 7200 if claims.get("stale") else 60
                out = {k: v for k, v in claims.items() if k != "stale"}
                out["auth_time"] = int(self.clock().timestamp()) - age
                return out
        raise Unauthenticated()


def auth(name: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token(name)}"}


class FakeAccounts:
    def __init__(self) -> None:
        self.deleted: list[str] = []

    def delete_user(self, uid: str) -> None:
        self.deleted.append(uid)


# ------------------------------------------------------------------------------------- core data


def write_core_data(directory: Path) -> None:
    files = {
        "exercises.json": {
            "version": "library-test",
            "reviewStatus": "pending_clinical_review",
            "exercises": [
                {"id": "marching_warm_up", "name": "Marching warm-up"},
                {"id": "glute_bridge", "name": "Glute bridge"},
                {"id": "single_leg_balance", "name": "Single-leg balance"},
            ],
        },
        "cues.json": {
            "version": "cues-1",
            "cues": [
                {"id": "keep_knees_aligned", "text": "Keep your knees aligned.", "category": "form", "priority": 50},
                {"id": "device_only_cue", "text": "Rest over.", "category": "routine", "priority": 55, "pack": False},
            ],
        },
        "error_tags.json": {
            "version": "tags-test",
            "tags": [{"id": "knee_valgus", "label": "Knee moving inward", "exerciseTargets": ["glute_bridge"]}],
        },
        "thresholds.json": {
            "version": "thresholds-test",
            "status": "development_defaults_not_validated",
            "thresholds": [{"metricId": "knee_in_angle_peak", "types": ["squat"], "tag": "knee_valgus"}],
        },
    }
    directory.mkdir(parents=True, exist_ok=True)
    for name, data in files.items():
        (directory / name).write_text(json.dumps(data), encoding="utf-8")


# ---------------------------------------------------------------------------------- parity fakes


def fake_analyze(submission: dict) -> dict:
    landmarks = submission["frames"]["landmarks"]
    present = sum(1 for frame in landmarks if frame is not None)
    low = present < max(2, len(landmarks) // 2)
    t = submission["frames"]["t"]
    return {
        "analysisVersion": "analysis-v1",
        "assessmentType": submission["type"],
        "view": submission["view"],
        "metrics": [
            {"id": "knee_in_angle_peak", "side": "left", "value": 12.4, "unit": "deg", "perRep": [12.4]},
            {"id": "knee_in_angle_peak", "side": "right", "value": 6.1, "unit": "deg"},
            {"id": "squat_depth", "value": 0.21, "unit": "ratio"},
            {"id": "trunk_lateral_lean_peak", "value": None, "unit": "deg", "reason": "not_detected"},
        ],
        "reps": [{"index": 0, "startT": t[0], "endT": t[-1], "events": {"bottomT": (t[0] + t[-1]) / 2}, "valid": True}],
        "tracking": {
            "frameCount": len(t),
            "durationMs": t[-1] - t[0],
            "validFrameRatio": present / len(t),
            "meanVisibility": 0.9,
            "lowerLimbVisibility": 0.9,
            "longestGapMs": 0,
            "jitter": 0.01,
            "detectedView": submission["view"],
            "viewScore": 1,
            "validReps": 1,
            "requiredReps": 1,
            "confidence": 0.3 if low else 0.9,
            "confidenceLevel": "low" if low else "high",
        },
        "scale": {"torsoLengthPx": 200, "legLengthPx": 400, "hipWidthPx": 120},
    }


LIMITATIONS = ["Development heuristic, not clinically validated."]


def fake_score(features: dict) -> dict:
    if features["tracking"]["confidenceLevel"] == "low":
        return {
            "status": "retake_required",
            "confidence": 0.3,
            "confidenceLevel": "low",
            "tags": [],
            "source": "heuristic-dev",
            "limitations": LIMITATIONS,
            "retakeReasons": ["low_confidence"],
        }
    return {
        "status": "scored",
        "score": 42,
        "category": "moderate",
        "confidence": 0.9,
        "confidenceLevel": "high",
        "tags": [{"id": "knee_valgus", "side": "left", "severity": 0.62, "metricIds": ["knee_in_angle_peak"]}],
        "source": "heuristic-dev",
        "limitations": LIMITATIONS,
    }


def fake_template(features: dict, risk: dict, pain_reported: bool) -> dict:
    first = "Please see a qualified healthcare professional before starting new exercises."
    return {
        "source": "template",
        "summary": "Your left knee moved inward during the squat.",
        "observations": [{"tagId": "knee_valgus", "side": "left", "text": "Left knee moved inward."}],
        "nextSteps": [first] if pain_reported else ["Follow your routine for two weeks, then reassess."],
        "disclaimer": "Screening indicator only. Not a diagnosis.",
    }


def fake_compare(current: dict, current_score: int | None, baseline: dict, thresholds: dict | None = None) -> dict:
    out = {"baselineAssessmentId": baseline["assessmentId"], "baselineDate": baseline["date"], "items": []}
    if current_score is not None and baseline.get("score") is not None:
        out["scoreDelta"] = current_score - baseline["score"]
    return out


def fake_replay(submission: dict, features: dict) -> dict:
    frames = submission["frames"]
    return {
        "fps": 15,
        "t": frames["t"][:3],
        "landmarks": frames["landmarks"][:3],
        "keyFrames": [],
        "video": {k: submission["video"][k] for k in ("width", "height", "mirrored")},
    }


def _plan(plan_id: str, now: datetime, items: list[str], source: str = "planner") -> dict:
    return {
        "id": plan_id,
        "createdAt": iso(now),
        "source": source,
        "rulesVersion": "planner-v1",
        "libraryVersion": "library-test",
        "totalSec": 330,
        "targetSec": 360,
        "items": [
            {"exerciseId": e, "sets": 2, "reps": 10, "perSide": False, "restSec": 30, "estimatedSec": 110, "reason": "general"}
            for e in items
        ],
        "rationale": [{"tagId": "general", "exerciseIds": items}],
    }


def fake_plan_routine(tags, pain_reported, experience_level, now, seed, source_assessment_id) -> dict:
    if pain_reported:
        return {"status": "withheld", "withheldReason": "Please see a qualified professional before starting new exercises."}
    plan = _plan(f"routine-{seed or uuid.uuid4().hex}", now, ["marching_warm_up", "glute_bridge"])
    plan["sourceAssessmentId"] = source_assessment_id
    return {"status": "planned", "plan": plan}


def fake_build_assigned_routine(exercise_ids, note, now) -> dict:
    if any(e not in {"marching_warm_up", "glute_bridge", "single_leg_balance"} for e in exercise_ids):
        raise ValueError("unknown exercise")
    plan = _plan(f"assigned-{uuid.uuid4().hex}", now, list(exercise_ids), source="clinician")
    plan["assignedByLabel"] = "Assigned by your physiotherapist"
    if note:
        plan["note"] = note
    return plan


def fake_compute_adherence(logs, days, now, time_zone=None) -> dict:
    completed = sum(1 for entry in logs if entry["status"] == "completed")
    partial = sum(1 for entry in logs if entry["status"] == "partial")
    return {"days": days, "plannedSessions": days, "completedSessions": completed, "partialSessions": partial, "streakDays": 0, "byDay": []}


# ------------------------------------------------------------------------------------- payloads

FRAME = [0.5, 0.5, 0.0, 0.9] * 33


def submission(frames: int = 6, *, session_id: str | None = None, pain: bool = False, kind: str = "squat", null_frames: bool = False) -> dict:
    t = [round(i * 33.3, 1) for i in range(frames)]
    return {
        "clientSessionId": session_id or str(uuid.uuid4()),
        "type": kind,
        "protocolVersion": f"{kind}-v1",
        "view": "frontal",
        "startedAt": iso(START),
        "completedAt": iso(START + timedelta(seconds=30)),
        "video": {"width": 1280, "height": 720, "mirrored": True, "fpsEstimate": 30},
        "frames": {"t": t, "landmarks": [None if null_frames else FRAME for _ in t], "world": None},
        "reps": [{"index": 0, "startT": 0, "endT": t[-1], "events": {"bottomT": t[-1] / 2}, "valid": True}],
        "painReported": pain,
    }

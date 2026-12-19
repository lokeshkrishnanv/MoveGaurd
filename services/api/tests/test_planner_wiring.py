"""Planner wiring: routine creation, clinician-assigned routines, adherence and the report's adherence call the
planner module (`app.planner.planner`) with exactly the arguments its documented functions take, and while a function
is not implemented the API answers an honest `503 not_configured` and stores nothing.

The documented signatures are read when this module is imported, before any fixture replaces the functions, so the
checks follow the real module, whatever it currently implements.
"""

from __future__ import annotations

import inspect
import uuid
from datetime import datetime
from typing import Any

import pytest

from app.planner import planner
from tests.helpers import auth, submission

REAL = {name: getattr(planner, name) for name in ("plan_routine", "build_assigned_routine", "compute_adherence")}
DOCUMENTED = {name: inspect.signature(fn) for name, fn in REAL.items()}
NO_SUBJECT = {"displayName": False, "activityContexts": False, "experienceLevel": False}
LOG_KEYS = {"id", "routineId", "clientLogId", "startedAt", "completedAt", "status", "items"}


def recording(name: str, calls: list[tuple[str, dict[str, Any]]], fake: Any) -> Any:
    """Wraps a fake so every call is bound to the documented signature (a mismatch fails the request)."""

    def wrapper(*args: Any, **kwargs: Any) -> Any:
        bound = DOCUMENTED[name].bind(*args, **kwargs)
        calls.append((name, dict(bound.arguments)))
        return fake(*args, **kwargs)

    return wrapper


def unavailable(*_args: Any, **_kwargs: Any) -> Any:
    raise NotImplementedError("not implemented yet")


def is_utc(value: Any) -> bool:
    return isinstance(value, datetime) and value.utcoffset() is not None and value.utcoffset().total_seconds() == 0


def log_body(started_at: str = "2026-12-15T08:00:00Z") -> dict[str, Any]:
    return {
        "clientLogId": str(uuid.uuid4()),
        "startedAt": started_at,
        "completedAt": started_at,
        "status": "completed",
        "items": [{"exerciseId": "glute_bridge", "setsCompleted": 2, "skipped": False}],
    }


def shared_with_clinician(client) -> tuple[dict[str, Any], dict[str, Any]]:
    record = client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    body = {"scope": "selected", "assessmentIds": [record["id"]], "include": NO_SUBJECT, "expiresInDays": 7}
    grant = client.post("/v1/passports", json=body, headers=auth("athlete_a")).json()
    assert client.post("/v1/shared/claim", json={"token": grant["token"]}, headers=auth("clinician_1")).status_code == 200
    return record, grant


@pytest.fixture
def calls(monkeypatch) -> list[tuple[str, dict[str, Any]]]:
    """Records the calls made through the parity fakes (installed by the `harness` fixture)."""
    seen: list[tuple[str, dict[str, Any]]] = []
    for name in DOCUMENTED:
        monkeypatch.setattr(planner, name, recording(name, seen, getattr(planner, name)))
    return seen


def test_routine_planning_passes_the_documented_arguments(harness, calls):
    client = harness.client
    client.put(
        "/v1/me/profile",
        json={
            "displayName": "Sam",
            "activityContexts": ["running"],
            "experienceLevel": "competitive",
            "units": "metric",
            "reassessmentIntervalDays": 28,
            "consents": {"termsVersion": "1", "privacyVersion": "1", "acceptedAt": "2026-12-01T10:00:00Z"},
        },
        headers=auth("athlete_a"),
    )
    record = client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    calls.clear()
    assert client.post("/v1/routines", json={"assessmentId": record["id"]}, headers=auth("athlete_a")).status_code == 201
    [(name, args)] = calls
    assert name == "plan_routine"
    assert args["tags"] == record["risk"]["tags"] and all(isinstance(tag, dict) for tag in args["tags"])
    assert args["pain_reported"] is False and args["experience_level"] == "competitive"
    assert is_utc(args["now"]) and args["seed"] == record["id"] and args["source_assessment_id"] == record["id"]


def test_assigning_a_routine_passes_the_documented_arguments(harness, calls):
    _record, grant = shared_with_clinician(harness.client)
    calls.clear()
    body = {"exerciseIds": ["single_leg_balance", "glute_bridge"], "note": "  Slow and steady.  "}
    response = harness.client.post(f"/v1/clinician/athletes/{grant['id']}/routine", json=body, headers=auth("clinician_1"))
    assert response.status_code == 201
    [(name, args)] = calls
    assert name == "build_assigned_routine"
    assert args["exercise_ids"] == ["single_leg_balance", "glute_bridge"]  # the clinician's order
    assert args["note"] == "Slow and steady." and is_utc(args["now"])

    calls.clear()
    harness.client.post(f"/v1/clinician/athletes/{grant['id']}/routine", json={"exerciseIds": ["glute_bridge"]}, headers=auth("clinician_1"))
    assert calls[0][1]["note"] is None


def test_adherence_passes_the_documented_arguments(harness, calls):
    client = harness.client
    record = client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    url = f"/v1/routines/{record['routineId']}/logs"
    for started in ("2026-12-14T08:00:00Z", "2026-12-01T08:00:00Z", "2026-10-01T08:00:00Z"):
        assert client.post(url, json=log_body(started), headers=auth("athlete_a")).status_code == 201
    calls.clear()
    assert client.get("/v1/adherence?days=28", headers=auth("athlete_a")).status_code == 200
    [(name, args)] = calls
    assert name == "compute_adherence" and args["days"] == 28 and is_utc(args["now"])
    assert args.get("time_zone") is None  # UTC days unless the app sends a zone
    # RoutineLog dicts from the window (plus one day), not older ones.
    assert [entry["startedAt"] for entry in args["logs"]] == ["2026-12-01T08:00:00.000Z", "2026-12-14T08:00:00.000Z"]
    assert all(set(entry) == LOG_KEYS for entry in args["logs"])

    calls.clear()
    for zone, query in (("Europe/London", "Europe/London"), ("America/Argentina/Buenos_Aires", "America/Argentina/Buenos_Aires"), ("+05:30", "%2B05:30")):
        assert client.get(f"/v1/adherence?days=7&timeZone={query}", headers=auth("athlete_a")).status_code == 200
        assert calls.pop()[1]["time_zone"] == zone


def test_adherence_time_zone_is_validated(harness):
    client = harness.client
    for bad in ("not a zone", "x" * 65, "Europe/London;drop", "../../etc/passwd", "%2B5:3"):
        response = client.get(f"/v1/adherence?days=7&timeZone={bad}", headers=auth("athlete_a"))
        assert response.status_code == 422, bad
        assert response.json()["error"]["details"][0]["path"] == "query.timeZone"


def test_a_late_evening_session_counts_on_the_persons_own_day(harness, monkeypatch):
    """With the real planner: a session at 20:00 UTC on 14 December is 01:30 on 15 December in India. The clock is
    15 December 09:00 UTC, so it counts as today there (a one-day streak) and as yesterday in UTC."""
    monkeypatch.setattr(planner, "compute_adherence", REAL["compute_adherence"])
    client = harness.client
    record = client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    log = log_body("2026-12-14T20:00:00Z")
    assert client.post(f"/v1/routines/{record['routineId']}/logs", json=log, headers=auth("athlete_a")).status_code == 201

    utc = client.get("/v1/adherence?days=7", headers=auth("athlete_a")).json()
    india = client.get("/v1/adherence?days=7&timeZone=Asia/Kolkata", headers=auth("athlete_a")).json()
    unknown = client.get("/v1/adherence?days=7&timeZone=Mars/Olympus_Mons", headers=auth("athlete_a")).json()
    assert (utc["byDay"][-1], utc["byDay"][-2]["status"], utc["streakDays"]) == ({"date": "2026-12-15", "status": "none"}, "completed", 0)
    assert (india["byDay"][-1], india["streakDays"]) == ({"date": "2026-12-15", "status": "completed"}, 1)
    assert unknown == utc  # a zone this server does not know counts UTC days


def test_planner_unavailable_is_an_honest_503_and_stores_nothing(harness, monkeypatch):
    client, store = harness.client, harness.store
    record, grant = shared_with_clinician(client)
    current = client.get("/v1/routines/current", headers=auth("athlete_a")).json()
    for name in DOCUMENTED:
        monkeypatch.setattr(planner, name, unavailable)

    base = f"/v1/clinician/athletes/{grant['id']}"
    responses = [
        client.post("/v1/routines", json={"assessmentId": record["id"]}, headers=auth("athlete_a")),
        client.post(f"{base}/routine", json={"exerciseIds": ["glute_bridge"]}, headers=auth("clinician_1")),
        client.get("/v1/adherence?days=28", headers=auth("athlete_a")),
    ]
    for response in responses:
        assert response.status_code == 503
        assert response.json()["error"] == {
            "code": "not_configured",
            "message": "Routine planning is not available on this server yet.",
            "requestId": response.json()["error"]["requestId"],
        }
    # Nothing was planned or assigned: the athlete keeps the routine they had.
    assert client.get("/v1/routines/current", headers=auth("athlete_a")).json() == current
    assert [r for r in store.routines["athleteA"].values() if r["source"] == "clinician"] == []

    # Access, scope and input checks still answer first and do not depend on the planner.
    assert client.post(f"{base}/routine", json={"exerciseIds": ["nordic_curl"]}, headers=auth("clinician_1")).status_code == 422
    assert client.post(f"{base}/routine", json={"exerciseIds": ["glute_bridge"]}, headers=auth("clinician_2")).status_code == 403
    assert client.post("/v1/routines", json={"assessmentId": "missing"}, headers=auth("athlete_a")).status_code == 404

    # The report still answers, without the optional 28-day adherence it cannot compute.
    report = client.get(f"{base}/report", headers=auth("clinician_1"))
    assert report.status_code == 200 and "adherence28d" not in report.json()["routines"]

    client.post(f"/v1/passports/{grant['id']}/revoke", headers=auth("athlete_a"))
    assert client.post(f"{base}/routine", json={"exerciseIds": ["glute_bridge"]}, headers=auth("clinician_1")).status_code == 410


class _PlannerInputError(ValueError):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@pytest.mark.parametrize(("code", "path"), [("note_too_long", "note"), ("unknown_exercise", "exerciseIds"), ("duplicate", "exerciseIds")])
def test_planner_input_errors_point_at_the_right_field(harness, monkeypatch, code, path):
    """The planner counts the note in UTF-16 units (like the app), so a note the request schema accepts can still be
    too long for it; that is reported on `note`, not as an unknown exercise. Nothing is stored."""
    _record, grant = shared_with_clinician(harness.client)

    def refuse(*_args: Any, **_kwargs: Any) -> Any:
        raise _PlannerInputError(code)

    monkeypatch.setattr(planner, "build_assigned_routine", refuse)
    body = {"exerciseIds": ["glute_bridge"], "note": "😀" * 300}  # 300 code points, 600 UTF-16 units
    response = harness.client.post(f"/v1/clinician/athletes/{grant['id']}/routine", json=body, headers=auth("clinician_1"))
    assert response.status_code == 422
    assert response.json()["error"]["details"][0]["path"] == path
    assert [r for r in harness.store.routines["athleteA"].values() if r["source"] == "clinician"] == []


@pytest.mark.parametrize(
    ("name", "passed"),
    [
        ("plan_routine", ["tags", "pain_reported", "experience_level", "now", "seed", "source_assessment_id"]),
        ("build_assigned_routine", ["exercise_ids", "note", "now"]),
        ("compute_adherence", ["logs", "days", "now", "time_zone"]),
    ],
)
def test_documented_signatures_take_what_the_services_pass(name, passed):
    """The services pass these positionally; anything else the module adds must be optional."""
    params = list(DOCUMENTED[name].parameters.values())
    assert [p.name for p in params[: len(passed)]] == passed
    assert all(p.default is not inspect.Parameter.empty for p in params[len(passed) :] if p.kind not in (p.VAR_POSITIONAL, p.VAR_KEYWORD))

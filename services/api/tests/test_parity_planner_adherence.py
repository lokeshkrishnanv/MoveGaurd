"""Adherence parity with packages/core/src/exercises/adherence.ts (calendar days in a time zone, UTC by default).

Every case of tests/data/planner/adherence.json (written by the TypeScript `computeAdherence`, see
tests/data/planner/generate.test.ts) gives exactly the same summary from `app.planner.planner.compute_adherence`:
sample logs across daylight-saving changes, month and year ends and a leap day, in UTC and in other zones (IANA
names in any case, legacy aliases, `±HH:MM` offsets, unknown names), plus the packages/core unit-test scenarios.

Cases in an IANA zone need the runtime's time zone database (the system's, or the `tzdata` package). Where there is
none (Windows without `tzdata`), those cases are skipped and the function counts UTC days, as the TypeScript port
does for a zone unknown to its runtime.
"""

from __future__ import annotations

import copy
import zoneinfo
from datetime import UTC, datetime, timedelta, timezone

import pytest

from app.planner import planner
from tests.test_parity_risk import load_oracle

ADHERENCE = load_oracle("adherence.json")
LOG_SETS = ADHERENCE["logSets"]
ZONE_DATA = bool(zoneinfo.available_timezones())


def run(spec: dict) -> dict:
    logs = LOG_SETS[spec["logSet"]] if "logSet" in spec else spec["logs"]
    return planner.compute_adherence(copy.deepcopy(logs), spec["days"], datetime.fromisoformat(spec["now"]), spec.get("timeZone"))


@pytest.mark.parametrize("case", ADHERENCE["cases"], ids=lambda c: c["name"])
def test_compute_adherence_matches_typescript(case):
    if case["needsZoneData"] and not ZONE_DATA:
        pytest.skip("no IANA time zone database in this runtime (install tzdata to run the zone cases)")
    expected = case["expected"]
    if "error" in expected:
        with pytest.raises(planner.RoutineInputError) as error:
            run(case["input"])
        assert error.value.code == expected["error"]
        return
    assert run(case["input"]) == expected


def test_the_oracle_covers_zones_offsets_and_daylight_saving_changes():
    zones = {c["input"].get("timeZone") for c in ADHERENCE["cases"]}
    assert {"America/Los_Angeles", "Asia/Kolkata", "Australia/Lord_Howe", "+05:30", "Not/A_Zone", None} <= zones
    assert sum(1 for c in ADHERENCE["cases"] if not c["needsZoneData"]) >= 60  # these always run


def test_the_callers_signature_still_works():
    """`services.routines` and `services.reports` call compute_adherence(logs, days, now)."""
    now = datetime(2026, 12, 15, 10, tzinfo=UTC)
    summary = planner.compute_adherence([{"startedAt": "2026-12-15T09:00:00.000Z", "status": "completed"}], 28, now)
    assert summary["completedSessions"] == 1 and summary["streakDays"] == 1 and len(summary["byDay"]) == 28
    assert summary["byDay"][-1] == {"date": "2026-12-15", "status": "completed"}


def test_offsets_work_without_a_time_zone_database():
    """An evening session at UTC−08:00 counts on its local day; the same log counts a day later in UTC."""
    logs = [{"startedAt": "2026-12-15T05:00:00Z", "status": "completed"}]  # 21:00 on the 14th at −08:00
    now = datetime(2026, 12, 15, 6, tzinfo=UTC)
    assert planner.compute_adherence(logs, 2, now, "-08:00")["byDay"][0] == {"date": "2026-12-13", "status": "none"}
    assert planner.compute_adherence(logs, 2, now, "-08:00")["byDay"][1] == {"date": "2026-12-14", "status": "completed"}
    assert planner.compute_adherence(logs, 2, now)["byDay"][1] == {"date": "2026-12-15", "status": "completed"}


@pytest.mark.parametrize(
    ("name", "offset"),
    [
        ("+05:30", timedelta(hours=5, minutes=30)),
        ("-0800", timedelta(hours=-8)),
        ("+14", timedelta(hours=14)),
        ("\u221203:30", timedelta(hours=-3, minutes=-30)),  # with the Unicode minus sign
    ],
)
def test_offset_zone_names(name, offset):
    assert planner.resolve_time_zone(name) == timezone(offset)


@pytest.mark.parametrize("name", [None, "", "UTC", "Not/A_Zone", "+24:00", "+5:30", "../../etc/passwd", "localtime", 5])
def test_unknown_or_utc_zone_names_count_utc_days(name):
    assert planner.resolve_time_zone(name) is None


@pytest.mark.skipif(not ZONE_DATA, reason="no IANA time zone database in this runtime")
def test_zone_names_are_matched_without_regard_to_case():
    assert str(planner.resolve_time_zone("america/los_angeles")) == "America/Los_Angeles"
    assert str(planner.resolve_time_zone("ASIA/KOLKATA")) == "Asia/Kolkata"


def test_timestamps_without_an_offset_are_utc_and_bad_input_is_rejected():
    now = datetime(2026, 12, 15, 10, tzinfo=UTC)
    logs = [{"startedAt": "2026-12-15T09:00:00", "status": "completed"}, {"startedAt": "2026-12-14", "status": "partial"}]
    summary = planner.compute_adherence(logs, 2, datetime(2026, 12, 15, 10))  # a naive clock is UTC as well
    assert summary["byDay"] == [{"date": "2026-12-14", "status": "partial"}, {"date": "2026-12-15", "status": "completed"}]
    for days in (0, 367, 2.5, True, "28", None):
        with pytest.raises(planner.RoutineInputError) as error:
            planner.compute_adherence([], days, now)  # type: ignore[arg-type]
        assert error.value.code == "invalid_days"
    with pytest.raises(planner.RoutineInputError):
        planner.compute_adherence([], 7, "2026-12-15")  # type: ignore[arg-type]

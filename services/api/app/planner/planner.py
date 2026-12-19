"""Routine planner, clinician-assigned routines and adherence: port of packages/core/src/exercises/planner.ts and
adherence.ts (PLANNER_RULES_VERSION "planner-v1"). Only exercises from the vetted library, at library dosage.

plan_routine (deterministic for the same input, seed and clock):
 1. Pain reported → `{"status": "withheld", "withheldReason": ...}` (see a qualified professional first).
 2. Warm-up: the plan always starts with `marching_warm_up` at its library dosage.
 3. Targeted items. Tags are cleaned (unknown ids dropped; severity clamped to [0, 1], non-numbers → 0; the same
    id+side merged keeping the max severity) and sorted by severity (descending), id, then side (none, left,
    right). For each tag, while the plan has fewer than 5 items, the first candidate (`app.planner.library`)
    that is not in the plan, not excluded, allowed for the experience level (`new`, or no level → beginner
    exercises only) and still fits (every item at 1 set, plus this one, ≤ targetSec + 30) is added.
 4. Fill: while the plan has fewer than 5 items and totals less than targetSec − 30 at library sets, the
    foundation exercises (glute_bridge, single_leg_balance, dead_bug, calf_raise) are added if they pass 3.
 5. Timing: item seconds = sets × (reps × secPerRep, or holdSec) × (perSide ? 2 : 1) + (sets − 1) × restSec
    + 10 s transition, rounded half up. The warm-up keeps its sets; every other item gets 1..4 sets, the best of
    every combination by: total ≤ targetSec + 30 (required), total ≥ targetSec − 30, fewest sets changed from
    the library default, total closest to targetSec, then more sets on earlier items.
 6. Rationale: per cleaned tag the exercise added for it, or else the plan's exercises that are candidates for
    it; then `{"tagId": "general"}` with the fill exercises when there are any (or when there are no tags).
 7. Ids: a seeded UUID (`hashSeed` → `mulberry32` → `seededUuidV4`, as packages/core/src/util/random.ts) when a
    seed is given, else a random UUID. `createdAt` is `now`.

compute_adherence counts calendar days in a time zone (UTC by default), see its docstring.
"""

from __future__ import annotations

import functools
import itertools
import math
import re
import uuid
import zoneinfo
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta, timezone, tzinfo
from typing import Any

from app.planner.library import Dosage, LibraryExercise, planner_library
from app.risk.data import EXERCISES_MESSAGE, invalid, is_finite_number
from app.schemas.common import ERROR_TAG_IDS
from app.timeutil import iso

PLANNER_RULES_VERSION = "planner-v1"
PLANNER_DEFAULT_TARGET_SEC = 360
PLANNER_TOLERANCE_SEC = 30
PLANNER_TRANSITION_SEC = 10
PLANNER_MAX_ITEMS = 5
PLANNER_MAX_SETS = 4
PLANNER_WARM_UP_ID = "marching_warm_up"
PLANNER_FOUNDATION_IDS: tuple[str, ...] = ("glute_bridge", "single_leg_balance", "dead_bug", "calf_raise")
PLANNER_WITHHELD_REASON = (
    "You reported pain, so no exercise routine was created. Please see a qualified healthcare professional, such "
    "as a physiotherapist or doctor, before starting new exercises."
)
CLINICIAN_ASSIGNED_LABEL = "Assigned by your clinician"
"""Generic default; the API names a verified profession (for example "Assigned by your physiotherapist")."""
MAX_ASSIGNED_EXERCISES = 8
MAX_ASSIGNED_NOTE_CHARS = 500
MIN_TARGET_SEC = 120
MAX_TARGET_SEC = 1800
MAX_ADHERENCE_DAYS = 366

_SIDE_RANK = {None: 0, "left": 1, "right": 2}


class RoutineInputError(ValueError):
    """Invalid planner, assignment or adherence input. `code`: empty, too_many, duplicate, unknown_exercise,
    note_too_long, invalid_target or invalid_days."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


# ------------------------------------------------------------------------------------- helpers


def _aware(now: Any) -> datetime:
    """`now` as an aware datetime (a naive one is read as UTC)."""
    if not isinstance(now, datetime):
        raise TypeError("now must be a datetime")
    return now if now.tzinfo is not None else now.replace(tzinfo=UTC)


def _imul(a: int, b: int) -> int:
    return (a * b) & 0xFFFFFFFF


def hash_seed(text: str) -> int:
    """FNV-1a over UTF-16 code units, like `hashSeed` (JavaScript strings are UTF-16)."""
    h = 0x811C9DC5
    units = text.encode("utf-16-le", "surrogatepass")
    for i in range(0, len(units), 2):
        h ^= units[i] | (units[i + 1] << 8)
        h = _imul(h, 0x01000193)
    return h


def mulberry32(seed: int) -> Callable[[], float]:
    """The `mulberry32` generator: floats in [0, 1), the same sequence as the TypeScript port for a seed."""
    state = seed & 0xFFFFFFFF

    def generate() -> float:
        nonlocal state
        state = (state + 0x6D2B79F5) & 0xFFFFFFFF
        t = _imul(state ^ (state >> 15), state | 1)
        t ^= (t + _imul(t ^ (t >> 7), t | 61)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296

    return generate


def seeded_uuid_v4(rng: Callable[[], float]) -> str:
    data = [math.floor(rng() * 256) & 0xFF for _ in range(16)]
    data[6] = (data[6] & 0x0F) | 0x40
    data[8] = (data[8] & 0x3F) | 0x80
    text = "".join(f"{b:02x}" for b in data)
    return f"{text[:8]}-{text[8:12]}-{text[12:16]}-{text[16:20]}-{text[20:]}"


def _plan_id(seed: str | None) -> str:
    return seeded_uuid_v4(mulberry32(hash_seed(seed))) if seed is not None else str(uuid.uuid4())


def estimate_routine_item_sec(dosage: Dosage, sets: int) -> int:
    """Rule 5 item duration in whole seconds (half up) for `sets` sets, including the 10 s transition."""
    if dosage.reps is not None:
        work: int | float = dosage.reps * dosage.sec_per_rep
    else:
        work = dosage.hold_sec if dosage.hold_sec is not None else 0
    raw = sets * work * (2 if dosage.per_side else 1) + (sets - 1) * dosage.rest_sec + PLANNER_TRANSITION_SEC
    return math.floor(raw + 0.5)


def _item(ex: LibraryExercise, sets: int, reason: str) -> dict[str, Any]:
    d = ex.dosage
    item: dict[str, Any] = {"exerciseId": ex.id, "sets": sets}
    if d.reps is not None:
        item["reps"] = d.reps
    if d.hold_sec is not None:
        item["holdSec"] = d.hold_sec
    item.update(perSide=d.per_side, restSec=d.rest_sec, estimatedSec=estimate_routine_item_sec(d, sets), reason=reason)
    return item


@dataclass(frozen=True)
class _CleanTag:
    id: str
    side: str | None
    severity: float


def _clean_tags(tags: Any) -> list[_CleanTag]:
    merged: dict[tuple[str, str | None], _CleanTag] = {}
    for tag in tags if isinstance(tags, (list, tuple)) else []:
        if not isinstance(tag, dict) or tag.get("id") not in ERROR_TAG_IDS:
            continue
        side = tag.get("side") if tag.get("side") in ("left", "right") else None
        raw = tag.get("severity")
        severity = min(1, max(0, raw)) if is_finite_number(raw) else 0
        key = (tag["id"], side)
        previous = merged.get(key)
        if previous is None or severity > previous.severity:
            merged[key] = _CleanTag(tag["id"], side, severity)
    return sorted(merged.values(), key=lambda t: (-t.severity, t.id, _SIDE_RANK[t.side]))


def _choose_sets(adjustable: list[LibraryExercise], fixed_sec: int, target: float) -> list[int]:
    """Rule 5: sets for the non-warm-up items (exhaustive search over 1..PLANNER_MAX_SETS each)."""
    upper, lower = target + PLANNER_TOLERANCE_SEC, target - PLANNER_TOLERANCE_SEC
    secs = [[estimate_routine_item_sec(ex.dosage, s) for s in range(1, PLANNER_MAX_SETS + 1)] for ex in adjustable]
    best: list[int] | None = None
    best_key: tuple[float, ...] | None = None
    for combo in itertools.product(range(1, PLANNER_MAX_SETS + 1), repeat=len(adjustable)):
        total = fixed_sec
        deviation = 0
        for j, sets in enumerate(combo):
            total += secs[j][sets - 1]
            deviation += abs(sets - adjustable[j].dosage.sets)
        if total > upper:
            continue
        key = (0 if total >= lower else 1, deviation, abs(total - target), *(-s for s in combo))
        if best_key is None or key < best_key:
            best, best_key = list(combo), key
    # Selection guarantees the all-ones combination fits, so `best` is always found.
    return best if best is not None else [1] * len(adjustable)


# ----------------------------------------------------------------------------------- public API


def plan_routine(
    tags: list[dict],
    pain_reported: bool,
    experience_level: str | None,
    now: datetime,
    seed: str | None,
    source_assessment_id: str | None,
    *,
    target_sec: float | None = None,
    exclude_exercise_ids: Iterable[str] | None = None,
) -> dict:
    """Plan a six-minute routine from `MovementTag` dicts. Returns a `PlannerResult` dict
    (`{"status": "withheld", "withheldReason": ...}` when pain was reported).

    `target_sec` (default 360, allowed 120..1800, else `RoutineInputError("invalid_target")`) and
    `exclude_exercise_ids` are the TypeScript `PlannerInput.targetSec` and `excludeExerciseIds`.
    """
    if pain_reported:
        return {"status": "withheld", "withheldReason": PLANNER_WITHHELD_REASON}
    target = PLANNER_DEFAULT_TARGET_SEC if target_sec is None else target_sec
    if not is_finite_number(target) or target < MIN_TARGET_SEC or target > MAX_TARGET_SEC:
        message = f"targetSec must be between {MIN_TARGET_SEC} and {MAX_TARGET_SEC} seconds."
        raise RoutineInputError("invalid_target", message)
    if isinstance(target, float) and target.is_integer():
        target = int(target)
    created_at = iso(_aware(now))
    library = planner_library()
    warm_up = library.by_id.get(PLANNER_WARM_UP_ID)
    if warm_up is None:
        raise invalid(EXERCISES_MESSAGE, "exercise_library_invalid", f"exercises({PLANNER_WARM_UP_ID})")
    upper, lower = target + PLANNER_TOLERANCE_SEC, target - PLANNER_TOLERANCE_SEC
    beginner_only = ("new" if experience_level is None else experience_level) == "new"
    excluded = (
        {x for x in exclude_exercise_ids if isinstance(x, str)}
        if isinstance(exclude_exercise_ids, (list, tuple, set, frozenset))
        else set()
    )

    picks: list[tuple[LibraryExercise, str]] = [(warm_up, "warm_up")]
    chosen = {warm_up.id}

    def min_total() -> int:
        total = 0
        for ex, _ in picks:
            total += estimate_routine_item_sec(ex.dosage, ex.dosage.sets if ex.id == warm_up.id else 1)
        return total

    def default_total() -> int:
        total = 0
        for ex, _ in picks:
            total += estimate_routine_item_sec(ex.dosage, ex.dosage.sets)
        return total

    def allowed(ex: LibraryExercise) -> bool:
        return (
            ex.id not in chosen
            and ex.id not in excluded
            and (not beginner_only or ex.level == "beginner")
            and min_total() + estimate_routine_item_sec(ex.dosage, 1) <= upper
        )

    # Rule 3: one exercise per tag, in severity order.
    clean = _clean_tags(tags)
    added_for: dict[int, str] = {}
    for index, tag in enumerate(clean):
        if len(picks) >= PLANNER_MAX_ITEMS:
            break
        ex = next((c for c in library.candidates.get(tag.id, ()) if allowed(c)), None)
        if ex is None:
            continue
        picks.append((ex, tag.id))
        chosen.add(ex.id)
        added_for[index] = ex.id

    # Rule 4: foundation fill while the routine is still short.
    general_ids: list[str] = []
    for exercise_id in PLANNER_FOUNDATION_IDS:
        if len(picks) >= PLANNER_MAX_ITEMS or default_total() >= lower:
            break
        ex = library.by_id.get(exercise_id)
        if ex is None or not allowed(ex):
            continue
        picks.append((ex, "general"))
        chosen.add(ex.id)
        general_ids.append(ex.id)

    # Rule 5: sets.
    adjustable = [ex for ex, _ in picks[1:]]
    sets = _choose_sets(adjustable, estimate_routine_item_sec(warm_up.dosage, warm_up.dosage.sets), target)
    items = [_item(warm_up, warm_up.dosage.sets, "warm_up")]
    items += [_item(ex, sets[i], reason) for i, (ex, reason) in enumerate(picks[1:])]

    # Rule 6: rationale.
    plan_ids = [ex.id for ex, _ in picks[1:]]
    rationale: list[dict[str, Any]] = []
    for index, tag in enumerate(clean):
        added = added_for.get(index)
        candidate_ids = {c.id for c in library.candidates.get(tag.id, ())}
        entry: dict[str, Any] = {"tagId": tag.id}
        if tag.side:
            entry["side"] = tag.side
        entry["exerciseIds"] = [added] if added else [i for i in plan_ids if i in candidate_ids]
        rationale.append(entry)
    if not clean or general_ids:
        rationale.append({"tagId": "general", "exerciseIds": general_ids})

    total_sec = 0
    for item in items:
        total_sec += item["estimatedSec"]
    plan: dict[str, Any] = {"id": _plan_id(seed), "createdAt": created_at, "source": "planner"}
    if source_assessment_id is not None:
        plan["sourceAssessmentId"] = source_assessment_id
    plan.update(
        rulesVersion=PLANNER_RULES_VERSION,
        libraryVersion=library.version,
        totalSec=total_sec,
        targetSec=target,
        items=items,
        rationale=rationale,
    )
    return {"status": "planned", "plan": plan}


# JavaScript `String.prototype.trim` (WhiteSpace and LineTerminator characters).
_JS_SPACE = "\t\n\v\f\r \u00a0\u1680" + "".join(chr(c) for c in range(0x2000, 0x200B)) + "\u2028\u2029\u202f\u205f\u3000\ufeff"


def build_assigned_routine(
    exercise_ids: list[str], note: str | None, now: datetime, *, plan_id: str | None = None
) -> dict:
    """Clinician-assigned `RoutinePlan` dict (`source: "clinician"`): exactly those library exercises (1–8
    distinct ids, in the given order) at library dosage, `targetSec = totalSec`, trimmed note ≤ 500 characters
    (UTF-16 units, as in the TypeScript port). Raises `RoutineInputError` (a `ValueError`) with code `empty`,
    `too_many`, `duplicate`, `unknown_exercise` or `note_too_long`."""
    if not isinstance(exercise_ids, (list, tuple)) or len(exercise_ids) == 0:
        raise RoutineInputError("empty", "Choose at least one exercise.")
    if len(exercise_ids) > MAX_ASSIGNED_EXERCISES:
        raise RoutineInputError("too_many", f"Choose at most {MAX_ASSIGNED_EXERCISES} exercises.")
    seen = [x if isinstance(x, str) else ("object", id(x)) for x in exercise_ids]
    if len(set(seen)) != len(seen):
        raise RoutineInputError("duplicate", "Each exercise can only be added once.")
    library = planner_library()
    exercises: list[LibraryExercise] = []
    for exercise_id in exercise_ids:
        ex = library.by_id.get(exercise_id) if isinstance(exercise_id, str) else None
        if ex is None:
            raise RoutineInputError("unknown_exercise", f"Unknown exercise id: {exercise_id}")
        exercises.append(ex)
    text = note.strip(_JS_SPACE) if isinstance(note, str) else ""
    if len(text.encode("utf-16-le", "surrogatepass")) // 2 > MAX_ASSIGNED_NOTE_CHARS:
        raise RoutineInputError("note_too_long", f"The note must be at most {MAX_ASSIGNED_NOTE_CHARS} characters.")
    items = [_item(ex, ex.dosage.sets, "warm_up" if ex.id == PLANNER_WARM_UP_ID else "general") for ex in exercises]
    total_sec = 0
    for item in items:
        total_sec += item["estimatedSec"]
    plan: dict[str, Any] = {
        "id": plan_id if plan_id is not None else str(uuid.uuid4()),
        "createdAt": iso(_aware(now)),
        "source": "clinician",
        "rulesVersion": PLANNER_RULES_VERSION,
        "libraryVersion": library.version,
        "totalSec": total_sec,
        "targetSec": total_sec,
        "items": items,
        "rationale": [{"tagId": "general", "exerciseIds": list(exercise_ids)}],
    }
    if text:
        plan["note"] = text
    plan["assignedByLabel"] = CLINICIAN_ASSIGNED_LABEL
    return plan


# ------------------------------------------------------------------------------------ adherence

_EPOCH = date(1970, 1, 1)
_OFFSET_ZONE = re.compile("([+\\-\u2212])([0-9]{2})(?::?([0-9]{2}))?")
_YEAR_MONTH = re.compile("([0-9]{4})(?:-([0-9]{2}))?")
_NOT_ZONES = ("localtime", "posixrules")


@functools.cache
def _zone_keys() -> dict[str, str]:
    """IANA zone names known to this runtime, by lower-case name (zone names are matched case-insensitively)."""
    try:
        names = zoneinfo.available_timezones()
    except (OSError, ValueError):
        names = set()
    return {name.lower(): name for name in sorted(names) if name not in _NOT_ZONES}


def resolve_time_zone(name: Any) -> tzinfo | None:
    """The zone for an IANA name (any case) or a `±HH[:MM]` offset, as `Intl.DateTimeFormat` accepts them;
    None when the name is missing, `UTC`, or unknown to this runtime (callers then count UTC days)."""
    if not isinstance(name, str) or not name or name == "UTC":
        return None
    offset = _OFFSET_ZONE.fullmatch(name)
    if offset:
        hours, minutes = int(offset[2]), int(offset[3] or 0)
        if hours > 23 or minutes > 59:
            return None
        delta = timedelta(hours=hours, minutes=minutes)
        return timezone(delta if offset[1] == "+" else -delta)
    key = _zone_keys().get(name.lower())
    if key is None:
        return None
    try:
        return zoneinfo.ZoneInfo(key)
    except (zoneinfo.ZoneInfoNotFoundError, ValueError, OSError):
        return None


def _parse_instant(text: str) -> datetime | None:
    """An ISO 8601 timestamp (`YYYY`, `YYYY-MM` and date-only forms are UTC midnight, as in `Date.parse`); a time
    without an offset is read as UTC. None when it cannot be parsed."""
    try:
        short = _YEAR_MONTH.fullmatch(text)
        if short:
            return datetime(int(short[1]), int(short[2] or 1), 1, tzinfo=UTC)
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else parsed.replace(tzinfo=UTC)


def _day_index(instant: datetime, zone: tzinfo | None) -> int:
    """Calendar-day number (days since 1970-01-01) of an instant in `zone` (UTC when None)."""
    return (instant.astimezone(zone if zone is not None else UTC).date() - _EPOCH).days


def compute_adherence(logs: list[dict], days: int, now: datetime, time_zone: str | None = None) -> dict:
    """`AdherenceSummary` dict over the last `days` calendar days (1..366) from `RoutineLog` dicts.

    Days are calendar days in `time_zone` (an IANA name such as "Asia/Kolkata", any case, or a `±HH:MM` offset),
    so a late-evening or just-after-midnight session counts on the day the person did it. Without a zone, or with
    one unknown to this runtime, days are UTC calendar days.
    - Window: the `days` calendar days ending with today (the day of `now`), `byDay` oldest first.
    - A day is `completed` if any log that day is `completed`, else `partial` if any is `partial`, else `none`
      (`skipped` logs count as nothing); at most one session per day, `plannedSessions = days`.
    - `streakDays`: consecutive `completed` days ending today over every log supplied (not capped by `days`);
      0 when today has no completed session yet.
    - Logs whose `startedAt` cannot be parsed, and logs dated after today, are ignored.
    """
    whole = (isinstance(days, int) and not isinstance(days, bool)) or (isinstance(days, float) and days.is_integer())
    if not whole or not 1 <= days <= MAX_ADHERENCE_DAYS:
        raise RoutineInputError("invalid_days", f"days must be an integer between 1 and {MAX_ADHERENCE_DAYS}.")
    days = int(days)
    zone = resolve_time_zone(time_zone)
    try:
        today = _day_index(_aware(now), zone)
    except (OverflowError, TypeError, ValueError):
        raise RoutineInputError("invalid_days", "now must be a valid date.") from None

    # Best status per calendar day: 2 = completed, 1 = partial.
    status: dict[int, int] = {}
    for log in logs if isinstance(logs, (list, tuple)) else []:
        started = log.get("startedAt") if isinstance(log, dict) else None
        instant = _parse_instant(started) if isinstance(started, str) else None
        if instant is None:
            continue
        try:
            day = _day_index(instant, zone)
        except (OverflowError, ValueError):
            continue
        if day > today:
            continue
        value = 2 if log.get("status") == "completed" else 1 if log.get("status") == "partial" else 0
        if value > status.get(day, 0):
            status[day] = value

    by_day: list[dict[str, str]] = []
    completed = partial = 0
    for day in range(today - days + 1, today + 1):
        value = status.get(day, 0)
        if value == 2:
            completed += 1
        elif value == 1:
            partial += 1
        label = "completed" if value == 2 else "partial" if value == 1 else "none"
        by_day.append({"date": (_EPOCH + timedelta(days=day)).isoformat(), "status": label})

    streak = 0
    while status.get(today - streak) == 2:
        streak += 1

    return {
        "days": days,
        "plannedSessions": days,
        "completedSessions": completed,
        "partialSessions": partial,
        "streakDays": streak,
        "byDay": by_day,
    }

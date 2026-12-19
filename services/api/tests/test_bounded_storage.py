"""Bounded storage and reads (findings "unbounded-collections-full-reads" and the clinician review flood).

- Revoked and expired share links do not count toward the active cap, an owner keeps at most PASSPORT_MAX_STORED
  links (creating one prunes the oldest inactive links and their notes), creation is rate limited per day, and no
  request reads more than a bounded number of grant documents.
- A bound clinician writes at most one review per grant and assessment (later ones replace it), one assigned
  routine per grant and a capped number of notes; athlete reads of reviews are bounded.
- FirestoreStore issues bounded queries (filters, limits, count aggregations) against a fake Firestore client.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.services import clinician as clinician_service
from app.store.firestore import FirestoreStore
from tests import helpers
from tests.fake_firestore import FakeFirestore
from tests.helpers import auth, submission

NO_SUBJECT = {"displayName": False, "activityContexts": False, "experienceLevel": False}
ALL = {"scope": "all", "assessmentIds": [], "include": NO_SUBJECT, "expiresInDays": 1}


def count_calls(store: Any, name: str) -> dict[str, int]:
    """Wrap `store.<name>` to count calls and returned documents."""
    seen = {"calls": 0, "docs": 0}
    original: Callable[..., Any] = getattr(store, name)

    def counting(*args: Any, **kwargs: Any) -> Any:
        out = original(*args, **kwargs)
        seen["calls"] += 1
        seen["docs"] += len(out) if isinstance(out, list) else 0
        return out

    setattr(store, name, counting)
    return seen


def cycle(client: TestClient, who: str = "athlete_b") -> dict[str, Any]:
    created = client.post("/v1/passports", json=ALL, headers=auth(who))
    assert created.status_code == 201, created.text
    assert client.post(f"/v1/passports/{created.json()['id']}/revoke", headers=auth(who)).status_code == 200
    return created.json()


# ------------------------------------------------------------------------------------------ passports


def test_create_revoke_cycles_keep_storage_and_reads_bounded(make_harness, make_settings, parity_fakes):
    settings = make_settings(rate_limit_enabled=False)  # 200 cycles would otherwise hit the daily creation limit
    harness = make_harness(settings)
    reads = count_calls(harness.store, "list_grants_for_owner")
    for _ in range(200):  # athlete_b has no assessments at all
        cycle(harness.client)
        harness.clock.advance(seconds=1)
        mine = [g for g in harness.store.grants.values() if g["ownerUid"] == "athleteB"]
        assert len(mine) <= settings.passport_max_stored
    assert reads["calls"] == 200 and reads["docs"] <= 200 * settings.passport_max_stored  # not 19,900 (quadratic)

    reads.update(calls=0, docs=0)
    listed = harness.client.get("/v1/passports", headers=auth("athlete_b")).json()
    assert len(listed["items"]) == settings.passport_max_stored and listed["nextCursor"] is None
    assert reads["docs"] <= settings.passport_max_stored
    assert all(item["status"] == "revoked" for item in listed["items"])


def test_passport_creation_is_limited_per_day(make_harness, make_settings, parity_fakes):
    harness = make_harness(make_settings(rate_limit_passports="3/day"))
    statuses = [harness.client.post("/v1/passports", json=ALL, headers=auth("athlete_b")).status_code for _ in range(4)]
    assert statuses == [201, 201, 201, 429]


def test_only_active_unexpired_grants_count_toward_the_active_cap(make_harness, make_settings, parity_fakes):
    harness = make_harness(make_settings(passport_max_active=2, passport_max_stored=3, rate_limit_enabled=False))
    client = harness.client
    first = client.post("/v1/passports", json=ALL, headers=auth("athlete_b")).json()
    client.post("/v1/passports", json=ALL, headers=auth("athlete_b"))
    assert client.post("/v1/passports", json=ALL, headers=auth("athlete_b")).status_code == 409
    client.post(f"/v1/passports/{first['id']}/revoke", headers=auth("athlete_b"))
    assert client.post("/v1/passports", json=ALL, headers=auth("athlete_b")).status_code == 201  # revoked: freed
    harness.clock.advance(days=1, seconds=1)  # both active ones expire
    assert client.post("/v1/passports", json=ALL, headers=auth("athlete_b")).status_code == 201
    assert client.post("/v1/passports", json=ALL, headers=auth("athlete_b")).status_code == 201
    assert len([g for g in harness.store.grants.values() if g["ownerUid"] == "athleteB"]) <= 3


def test_pruning_removes_old_inactive_grants_with_their_notes(make_harness, make_settings, parity_fakes):
    harness = make_harness(make_settings(passport_retention_days=30))
    client, store = harness.client, harness.store
    client.post("/v1/assessments", json=submission(), headers=auth("athlete_a"))
    old = client.post("/v1/passports", json=ALL, headers=auth("athlete_a")).json()
    assert client.post("/v1/shared/claim", json={"token": old["token"]}, headers=auth("clinician_1")).status_code == 200
    assert client.post(f"/v1/clinician/athletes/{old['id']}/notes", json={"text": "Check hips."}, headers=auth("clinician_1")).status_code == 201
    harness.clock.advance(days=1, seconds=1)  # expired, notes unreachable but still stored
    assert store.count_notes(old["id"]) == 1
    harness.clock.advance(days=30)  # past the retention period
    client.post("/v1/passports", json=ALL, headers=auth("athlete_a"))
    assert store.get_grant(old["id"]) is None and store.count_notes(old["id"]) == 0


def test_revoking_a_grant_deletes_its_notes(harness):
    client, store = harness.client, harness.store
    client.post("/v1/assessments", json=submission(), headers=auth("athlete_a"))
    grant = client.post("/v1/passports", json=ALL, headers=auth("athlete_a")).json()
    client.post("/v1/shared/claim", json={"token": grant["token"]}, headers=auth("clinician_1"))
    client.post(f"/v1/clinician/athletes/{grant['id']}/notes", json={"text": "Note"}, headers=auth("clinician_1"))
    assert client.post(f"/v1/passports/{grant['id']}/revoke", headers=auth("athlete_a")).status_code == 200
    assert store.count_notes(grant["id"]) == 0
    listed = client.get("/v1/passports", headers=auth("athlete_a")).json()["items"]
    assert listed[0]["status"] == "revoked" and listed[0]["claimed"] is True


def test_passport_list_is_paginated(make_harness, make_settings, parity_fakes):
    harness = make_harness(make_settings(rate_limit_enabled=False))
    ids = []
    for _ in range(5):
        ids.append(cycle(harness.client)["id"])
        harness.clock.advance(minutes=1)
    page1 = harness.client.get("/v1/passports?limit=2", headers=auth("athlete_b")).json()
    page2 = harness.client.get(f"/v1/passports?limit=2&cursor={page1['nextCursor']}", headers=auth("athlete_b")).json()
    page3 = harness.client.get(f"/v1/passports?limit=2&cursor={page2['nextCursor']}", headers=auth("athlete_b")).json()
    assert [i["id"] for i in page1["items"] + page2["items"] + page3["items"]] == ids[::-1]
    assert page3["nextCursor"] is None
    assert harness.client.get("/v1/passports?limit=51", headers=auth("athlete_b")).status_code == 422


# ------------------------------------------------------------------------------- clinician writes


def test_a_clinician_writes_one_review_per_assessment_and_athlete_reads_stay_bounded(harness):
    client, store = harness.client, harness.store
    flooded = client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    other = client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    selected = {"scope": "selected", "assessmentIds": [flooded["id"]], "include": NO_SUBJECT, "expiresInDays": 7}
    grant = client.post("/v1/passports", json=selected, headers=auth("athlete_a")).json()
    assert client.post("/v1/shared/claim", json={"token": grant["token"]}, headers=auth("clinician_1")).status_code == 200

    url = f"/v1/clinician/athletes/{grant['id']}/assessments/{flooded['id']}/review"
    harness.app.state.container.limiter.enabled = False
    for i in range(240):
        body = {"decision": "override", "overrideCategory": "low", "rationale": f"Revision {i}"}
        assert client.post(url, json=body, headers=auth("clinician_1")).status_code == 201
    stored = store.list_reviews("athleteA", limit=1000)
    assert len(stored) == 1 and stored[0]["rationale"] == "Revision 239"  # later reviews replace the earlier one
    assert client.get(f"/v1/assessments/{flooded['id']}", headers=auth("athlete_a")).json()["review"]["rationale"] == "Revision 239"

    # A report for a grant that does not include the reviewed assessment asks only for its own assessments' reviews.
    asked: list[Any] = []
    original = store.list_reviews

    def recording(uid: str, **kwargs: Any) -> list[dict[str, Any]]:
        asked.append(kwargs)
        return original(uid, **kwargs)

    store.list_reviews = recording  # type: ignore[method-assign]
    unrelated = {"scope": "selected", "assessmentIds": [other["id"]], "include": NO_SUBJECT, "expiresInDays": 7}
    other_grant = client.post("/v1/passports", json=unrelated, headers=auth("athlete_a")).json()
    assert client.get(f"/v1/passports/{other_grant['id']}/report", headers=auth("athlete_a")).json()["reviews"] == []
    assert asked == [{"assessment_ids": [other["id"]], "limit": 200}]


def test_a_clinician_has_one_assigned_routine_per_grant_and_capped_notes(harness, monkeypatch):
    client, store = harness.client, harness.store
    client.post("/v1/assessments", json=submission(), headers=auth("athlete_a"))
    grant = client.post("/v1/passports", json=ALL, headers=auth("athlete_a")).json()
    client.post("/v1/shared/claim", json={"token": grant["token"]}, headers=auth("clinician_1"))
    base = f"/v1/clinician/athletes/{grant['id']}"
    plans = [
        client.post(f"{base}/routine", json={"exerciseIds": [e]}, headers=auth("clinician_1")).json()
        for e in ("glute_bridge", "single_leg_balance")
    ]
    assert plans[0]["id"] == plans[1]["id"]
    assigned = [r for r in store.routines["athleteA"].values() if r["source"] == "clinician"]
    assert len(assigned) == 1 and assigned[0]["items"][0]["exerciseId"] == "single_leg_balance"
    assert client.get("/v1/routines/current", headers=auth("athlete_a")).json()["id"] == plans[1]["id"]

    monkeypatch.setattr(clinician_service, "MAX_NOTES_PER_GRANT", 3)
    statuses = [client.post(f"{base}/notes", json={"text": f"n{i}"}, headers=auth("clinician_1")).status_code for i in range(4)]
    assert statuses == [201, 201, 201, 409]
    assert len(client.get(f"{base}/notes", headers=auth("clinician_1")).json()["items"]) == 3


def test_reports_and_athlete_lists_read_a_bounded_number_of_assessments(harness, monkeypatch):
    from app.services import reports

    monkeypatch.setattr(reports, "MAX_REPORT_ASSESSMENTS", 3)
    client, store = harness.client, harness.store
    for _ in range(5):
        client.post("/v1/assessments", json=submission(), headers=auth("athlete_a"))
        harness.clock.advance(minutes=1)
    grant = client.post("/v1/passports", json=ALL, headers=auth("athlete_a")).json()
    client.post("/v1/shared/claim", json={"token": grant["token"]}, headers=auth("clinician_1"))
    reads = count_calls(store, "list_assessments")
    report = client.get(f"/v1/clinician/athletes/{grant['id']}/report", headers=auth("clinician_1")).json()
    assert len(report["assessments"]) == 3 and reads["docs"] == 3
    summaries = count_calls(store, "list_assessment_summaries")
    athletes = client.get("/v1/clinician/athletes", headers=auth("clinician_1")).json()["items"]
    assert athletes[0]["assessmentCount"] == 3  # what the report shows
    assert summaries["docs"] == 1  # the latest summary only; the count comes from an aggregation


# ------------------------------------------------------------------------------- FirestoreStore


@pytest.fixture
def firestore_app(make_settings, parity_fakes, monkeypatch):
    import google.cloud.firestore as gcf

    monkeypatch.setattr(gcf, "transactional", lambda fn: fn)  # the fake transaction applies writes directly
    clock = helpers.FakeClock()
    db = FakeFirestore()
    settings = make_settings(rate_limit_enabled=False)
    store = FirestoreStore(settings, client=db)
    app = create_app(settings, store=store, verifier=helpers.FakeVerifier(clock), accounts=helpers.FakeAccounts(), clock=clock)
    return TestClient(app, raise_server_exceptions=False), db, clock, settings


def test_firestore_store_keeps_grant_reads_bounded(firestore_app):
    client, db, clock, settings = firestore_app
    for _ in range(60):
        db.reads = 0
        cycle(client)
        clock.advance(seconds=1)
        # count aggregation + one bounded listing for pruning + grant get on revoke and a few single-document ops
        assert db.reads <= settings.passport_max_stored + 10
    assert len(db.paths("passports/")) <= settings.passport_max_stored

    db.reads, db.queries = 0, []
    items = client.get("/v1/passports", headers=auth("athlete_b")).json()["items"]
    assert len(items) == settings.passport_max_stored and db.reads <= settings.passport_max_stored + 1
    [query] = db.queries
    assert query.limit_to == settings.passport_max_stored + 1
    assert [(f.field_path, f.op_string) for f in query.filters] == [("ownerUid", "==")]


def test_firestore_store_counts_active_grants_with_an_aggregation(firestore_app):
    client, db, _clock, _settings = firestore_app
    for _ in range(3):
        cycle(client)
    db.queries = []
    assert client.post("/v1/passports", json=ALL, headers=auth("athlete_b")).status_code == 201
    count_query = db.queries[0]
    assert [(f.field_path, f.op_string) for f in count_query.filters] == [("ownerUid", "=="), ("status", "=="), ("expiresAt", ">")]
    stored = db.docs[next(p for p in db.paths("passports/") if db.docs[p]["status"] == "active")]
    # Stored timestamps are ISO-8601 strings, as on the wire (the rules do not read them; the API compares them).
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z", stored["expiresAt"])


def test_firestore_store_export_pages_through_assessments(firestore_app, monkeypatch):
    from app.services import account

    client, db, clock, _settings = firestore_app
    monkeypatch.setattr(account, "EXPORT_ASSESSMENT_PAGE", 2)
    created = []
    for _ in range(5):
        created.append(client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()["id"])
        clock.advance(minutes=1)
    db.queries = []
    export = client.get("/v1/me/export", headers=auth("athlete_a")).json()
    assert [a["id"] for a in export["assessments"]] == created[::-1]
    assert all("replay" in a for a in export["assessments"])
    pages = [q for q in db.queries if q.collection_path == "users/athleteA/assessments"]
    assert [q.limit_to for q in pages] == [2, 2, 2]


def test_firestore_store_pages_through_routine_logs_with_bounded_queries(firestore_app):
    import uuid

    client, db, _clock, _settings = firestore_app
    record = client.post("/v1/assessments", json=submission(), headers=auth("athlete_a")).json()
    started = ["2026-12-01T08:00:00Z", "2026-12-02T08:00:00Z", "2026-12-02T08:00:00Z", "2026-12-14T08:00:00Z"]
    for when in started:
        log = {
            "clientLogId": str(uuid.uuid4()),
            "startedAt": when,
            "completedAt": when,
            "status": "completed",
            "items": [{"exerciseId": "glute_bridge", "setsCompleted": 2, "skipped": False}],
        }
        assert client.post(f"/v1/routines/{record['routineId']}/logs", json=log, headers=auth("athlete_a")).status_code == 201

    db.queries = []
    seen, cursor = [], None
    while True:
        page = client.get("/v1/routines/logs?limit=3" + (f"&cursor={cursor}" if cursor else ""), headers=auth("athlete_a")).json()
        seen += page["items"]
        cursor = page["nextCursor"]
        if cursor is None:
            break
    assert len(seen) == 4 and len({entry["id"] for entry in seen}) == 4
    assert [entry["startedAt"] for entry in seen] == sorted((entry["startedAt"] for entry in seen), reverse=True)
    queries = [q for q in db.queries if q.collection_path == "users/athleteA/routineLogs"]
    assert [q.limit_to for q in queries] == [4, 4]  # limit + 1 per page, never the whole collection
    assert all(q.orders == (("startedAt", "DESCENDING"), ("__name__", "DESCENDING")) for q in queries)

    db.queries = []
    week = client.get("/v1/routines/logs?days=7", headers=auth("athlete_a")).json()["items"]
    assert [entry["startedAt"] for entry in week] == ["2026-12-14T08:00:00.000Z"]
    [query] = [q for q in db.queries if q.collection_path == "users/athleteA/routineLogs"]
    assert [(f.field_path, f.op_string) for f in query.filters] == [("startedAt", ">=")]

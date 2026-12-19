"""Clinician verification binds the role to one proven account (findings "clinician-claim-unverified-identity" and
"clinician-verification-identity-binding").

The operator tool grants the claims only to the uid the operator looked up AND only when that account's email
address is the verified one the operator confirmed with the registered professional; the API treats clinician
claims as valid only together with a verified email address. Runs the real script against a stubbed Admin SDK.
"""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import app.config
import firebase_admin.auth as fb_auth
import pytest
from app.config import Settings
from scripts import set_clinician_claims as tool
from tests import helpers
from tests.helpers import auth

EMAIL = "jane.doe@clinic.example"
OPERATOR = ["--verified-by", "Ops on duty", "--registration", "Physio register PH123456 (Jane Doe, current)"]


def account(**overrides: Any) -> SimpleNamespace:
    values: dict[str, Any] = {
        "uid": "janeUid0001",
        "email": EMAIL,
        "email_verified": True,
        "disabled": False,
        "custom_claims": {"beta": True},
        "provider_data": [SimpleNamespace(provider_id="password")],
        "user_metadata": SimpleNamespace(creation_timestamp=1_765_000_000_000, last_sign_in_timestamp=1_766_000_000_000),
    }
    values.update(overrides)
    return SimpleNamespace(**values)


@pytest.fixture
def admin(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    """Stubbed Admin SDK: `state["user"]` is the account every lookup returns; writes are recorded."""
    state: dict[str, Any] = {"user": account(), "calls": []}

    def lookup(kind: str):
        def get(value: str, app: Any = None) -> SimpleNamespace:
            state["calls"].append((kind, value))
            return state["user"]

        return get

    monkeypatch.setattr(app.config, "Settings", lambda: Settings(_env_file=None, firebase_project_id="demo-moveguard"))
    monkeypatch.setattr("app.firebase.get_firebase_app", lambda settings: object())
    monkeypatch.setattr(fb_auth, "get_user", lookup("get_user"))
    monkeypatch.setattr(fb_auth, "get_user_by_email", lookup("get_user_by_email"))
    monkeypatch.setattr(fb_auth, "set_custom_user_claims", lambda uid, claims, app=None: state["calls"].append(("set_claims", uid, claims)))
    monkeypatch.setattr(fb_auth, "revoke_refresh_tokens", lambda uid, app=None: state["calls"].append(("revoke_tokens", uid)))
    return state


def run(capsys: pytest.CaptureFixture[str], argv: list[str]) -> tuple[int, dict[str, Any] | None, str]:
    code = tool.main(argv)
    out, err = capsys.readouterr()
    lines = [line for line in out.splitlines() if line.strip()]
    return code, (json.loads(lines[-1]) if lines else None), err


def writes(admin: dict[str, Any]) -> list[tuple[Any, ...]]:
    return [c for c in admin["calls"] if c[0] in ("set_claims", "revoke_tokens")]


# ------------------------------------------------------------------------------------ operator tool


def test_grant_refuses_an_account_whose_address_was_never_verified(admin, capsys):
    admin["user"] = account(email_verified=False)  # someone signed up with the clinician's address
    code, record, err = run(capsys, ["grant", "--uid", "janeUid0001", "--email", EMAIL, *OPERATOR])
    assert code == 1 and "not verified" in err
    assert writes(admin) == []
    assert record is not None and record["emailVerified"] is False and record["refused"]


@pytest.mark.parametrize(
    ("user", "reason"),
    [
        (account(email="someone.else@example.test"), "not the address you confirmed"),
        (account(email=None), "not the address you confirmed"),
        (account(disabled=True), "disabled"),
    ],
)
def test_grant_refuses_another_address_or_a_disabled_account(admin, capsys, user, reason):
    admin["user"] = user
    code, _, err = run(capsys, ["grant", "--uid", "janeUid0001", "--email", EMAIL, *OPERATOR])
    assert code == 1 and reason in err
    assert writes(admin) == []


@pytest.mark.parametrize("target", [["--email", EMAIL], ["--uid", "janeUid0001"]])
def test_grant_needs_both_the_looked_up_uid_and_the_confirmed_address(admin, capsys, target):
    code, record, err = run(capsys, ["grant", *target, *OPERATOR])
    assert code == 2 and "both --uid and --email" in err and record is None
    assert admin["calls"] == []  # refused before any Admin SDK call


def test_grant_binds_the_role_to_the_confirmed_account_and_records_its_identity(admin, capsys):
    code, record, _ = run(capsys, ["grant", "--uid", "janeUid0001", "--email", "Jane.Doe@Clinic.example", "--profession", "physiotherapist", *OPERATOR])
    assert code == 0
    claims = {"beta": True, "role": "clinician", "clinicianVerified": True, "clinicianProfession": "physiotherapist"}
    assert admin["calls"] == [("get_user", "janeUid0001"), ("set_claims", "janeUid0001", claims), ("revoke_tokens", "janeUid0001")]
    assert record is not None
    assert {k: record[k] for k in ("uid", "email", "emailVerified", "disabled", "providers", "accountCreatedAt")} == {
        "uid": "janeUid0001",
        "email": EMAIL,
        "emailVerified": True,
        "disabled": False,
        "providers": ["password"],
        "accountCreatedAt": "2025-12-06T05:46:40Z",
    }
    assert record["action"] == "grant" and record["profession"] == "physiotherapist" and record["reverifyBy"] > record["at"]
    assert record["claims"] == {"role": "clinician", "clinicianVerified": True, "clinicianProfession": "physiotherapist"}


def test_dry_run_and_show_display_the_identity_without_writing(admin, capsys):
    admin["user"] = account(email_verified=False)
    code, record, _ = run(capsys, ["show", "--email", EMAIL])
    assert code == 0 and record is not None
    assert record["uid"] == "janeUid0001" and record["email"] == EMAIL and record["emailVerified"] is False
    admin["user"] = account()
    code, record, _ = run(capsys, ["grant", "--uid", "janeUid0001", "--email", EMAIL, *OPERATOR, "--dry-run"])
    assert code == 0 and record is not None and record["dryRun"] is True and record["emailVerified"] is True
    assert writes(admin) == []


def test_revoke_removes_every_clinician_claim_and_needs_no_verified_address(admin, capsys):
    admin["user"] = account(email_verified=False, custom_claims={"beta": True, "role": "clinician", "clinicianVerified": True, "clinicianProfession": "osteopath"})
    code, record, _ = run(capsys, ["revoke", "--uid", "janeUid0001", "--verified-by", "Ops"])
    assert code == 0 and record is not None and record["claims"] == {"role": None, "clinicianVerified": None, "clinicianProfession": None}
    assert writes(admin) == [("set_claims", "janeUid0001", {"beta": True}), ("revoke_tokens", "janeUid0001")]
    assert run(capsys, ["revoke", "--uid", "janeUid0001", "--verified-by", "Ops", "--profession", "osteopath"])[0] == 2


def test_documented_procedure_binds_the_account_to_the_registered_person():
    readme = (Path(__file__).resolve().parents[1] / "README.md").read_text(encoding="utf-8")
    section = readme[readme.index("## Clinician verification") : readme.index("## Deploy")]
    for required in ("verified email", "contact details", "show --email", "grant --uid", "--email"):
        assert required in section, required


# ---------------------------------------------------------------------------------------------- API


def test_clinician_claims_without_a_verified_email_are_not_a_verified_clinician(harness):
    client = harness.client
    me = client.get("/v1/me", headers=auth("clinician_email_unverified")).json()
    assert me["role"] == "clinician" and me["emailVerified"] is False and me["clinicianVerified"] is False

    client.post("/v1/assessments", json=helpers.submission(), headers=auth("athlete_a"))
    body = {"scope": "all", "assessmentIds": [], "include": {"displayName": True, "activityContexts": True, "experienceLevel": True}, "expiresInDays": 7}
    grant = client.post("/v1/passports", json=body, headers=auth("athlete_a")).json()
    for method, path, payload in (
        ("POST", "/v1/shared/claim", {"token": grant["token"]}),
        ("GET", "/v1/clinician/athletes", None),
        ("GET", f"/v1/clinician/athletes/{grant['id']}/report", None),
    ):
        response = client.request(method, path, json=payload, headers=auth("clinician_email_unverified"))
        assert response.status_code == 403 and response.json()["error"]["code"] == "forbidden", path
    # The link was not consumed: the clinician the athlete meant to reach can still claim it.
    assert client.post("/v1/shared/claim", json={"token": grant["token"]}, headers=auth("clinician_1")).status_code == 200


# ------------------------------------------------------------------------------------------- labels


@pytest.mark.parametrize(
    ("clinician", "reviewer", "assigned_by"),
    [
        ("clinician_1", "Your physiotherapist", "Assigned by your physiotherapist"),  # profession recorded
        ("clinician_2", "Your clinician", "Assigned by your clinician"),  # verified, no profession recorded
    ],
)
def test_labels_name_a_profession_only_when_it_was_verified(harness, clinician, reviewer, assigned_by):
    """Finding "clinician-no-invented-credentials": athletes never see a profession nobody checked."""
    client = harness.client
    shared = client.post("/v1/assessments", json=helpers.submission(), headers=auth("athlete_a")).json()
    body = {"scope": "all", "assessmentIds": [], "include": {"displayName": False, "activityContexts": False, "experienceLevel": False}, "expiresInDays": 7}
    grant = client.post("/v1/passports", json=body, headers=auth("athlete_a")).json()
    assert client.post("/v1/shared/claim", json={"token": grant["token"]}, headers=auth(clinician)).status_code == 200
    base = f"/v1/clinician/athletes/{grant['id']}"
    review = client.post(f"{base}/assessments/{shared['id']}/review", json={"decision": "agree", "rationale": "Fine."}, headers=auth(clinician))
    assert review.json()["reviewerLabel"] == reviewer
    assert client.post(f"{base}/routine", json={"exerciseIds": ["glute_bridge"]}, headers=auth(clinician)).json()["assignedByLabel"] == assigned_by
    assert client.get("/v1/routines/current", headers=auth("athlete_a")).json()["assignedByLabel"] == assigned_by


def test_only_listed_professions_on_verified_clinicians_count():
    from app.auth import principal_from_claims

    base = {"uid": "u1", "email_verified": True, "role": "clinician", "clinicianVerified": True}
    assert principal_from_claims({**base, "clinicianProfession": "osteopath"}).clinician_profession == "osteopath"
    assert principal_from_claims({**base, "clinicianProfession": "surgeon"}).clinician_profession is None
    assert principal_from_claims({**base, "clinicianVerified": False, "clinicianProfession": "osteopath"}).clinician_profession is None

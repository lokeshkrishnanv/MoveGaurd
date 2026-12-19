"""Risk Passport (owner) and shared access (verified clinicians)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query
from fastapi.responses import JSONResponse

from app.auth import (
    Principal,
    require_recent_auth,
    require_user,
    require_verified_clinician,
    require_verified_email,
    user_rate_limit,
)
from app.container import Container, get_container
from app.schemas import AssignRoutineIn, ClaimIn, NoteIn, PassportCreateIn, ReviewIn
from app.services import clinician, passports
from app.services.reports import build_report

router = APIRouter(prefix="/v1", tags=["sharing"])

# One instance so the decorator dependency and the endpoint parameter share FastAPI's per-request cache.
_recent_auth = require_recent_auth()

GrantIdPath = Annotated[str, Path(pattern=r"^[0-9a-f]{64}$")]
AssessmentIdPath = Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{1,64}$")]

# ---------------------------------------------------------------------------------------- owner


@router.post(
    "/passports",
    # Order matters: FastAPI runs these in sequence, so a stale sign-in (reauth_required) or unverified email is
    # refused before the daily share budget is charged. The same _recent_auth callable is reused below, so FastAPI's
    # per-request dependency cache runs it once.
    dependencies=[Depends(require_verified_email), Depends(_recent_auth), Depends(user_rate_limit("passports"))],
)
def create_passport(
    body: PassportCreateIn,
    principal: Principal = Depends(_recent_auth),
    container: Container = Depends(get_container),
) -> JSONResponse:
    """Sharing needs a verified email address and a sign-in within RECENT_AUTH_MAX_AGE_S (`reauth_required`)."""
    return JSONResponse(passports.create_passport(container, principal, body), status_code=201)


@router.post("/passports/revoke-all")
def revoke_all_passports(
    principal: Principal = Depends(require_user), container: Container = Depends(get_container)
) -> JSONResponse:
    """Revoke every share link at once. Deliberately needs no recent sign-in: it only ever removes access."""
    return JSONResponse(passports.revoke_all_passports(container, principal))


@router.get("/passports")
def list_passports(
    limit: Annotated[int, Query(ge=1, le=passports.LIST_PAGE_MAX)] = passports.LIST_PAGE_MAX,
    cursor: Annotated[str | None, Query(max_length=200)] = None,
    principal: Principal = Depends(require_user),
    container: Container = Depends(get_container),
) -> JSONResponse:
    return JSONResponse(passports.list_passports(container, principal, limit, cursor))


@router.get("/passports/{grant_id}/report")
def passport_report(
    grant_id: GrantIdPath, principal: Principal = Depends(require_user), container: Container = Depends(get_container)
) -> JSONResponse:
    return JSONResponse(build_report(container, passports.owner_grant(container, principal, grant_id)))


@router.post("/passports/{grant_id}/revoke")
def revoke_passport(
    grant_id: GrantIdPath, principal: Principal = Depends(require_user), container: Container = Depends(get_container)
) -> JSONResponse:
    return JSONResponse(passports.revoke_passport(container, principal, grant_id))


# ------------------------------------------------------------------------------------ clinician

Clinician = Annotated[Principal, Depends(require_verified_clinician)]


@router.post("/shared/claim", dependencies=[Depends(user_rate_limit("claim"))])
def claim(body: ClaimIn, principal: Clinician, container: Container = Depends(get_container)) -> JSONResponse:
    return JSONResponse(passports.claim_passport(container, principal, body.token))


@router.get("/clinician/athletes")
def athletes(principal: Clinician, container: Container = Depends(get_container)) -> JSONResponse:
    return JSONResponse(clinician.list_athletes(container, principal))


@router.get("/clinician/athletes/{grant_id}/report")
def athlete_report(grant_id: GrantIdPath, principal: Clinician, container: Container = Depends(get_container)) -> JSONResponse:
    return JSONResponse(clinician.athlete_report(container, principal, grant_id))


@router.get("/clinician/athletes/{grant_id}/assessments/{assessment_id}")
def athlete_assessment(
    grant_id: GrantIdPath, assessment_id: AssessmentIdPath, principal: Clinician, container: Container = Depends(get_container)
) -> JSONResponse:
    return JSONResponse(clinician.athlete_assessment(container, principal, grant_id, assessment_id))


@router.get("/clinician/athletes/{grant_id}/notes")
def notes(grant_id: GrantIdPath, principal: Clinician, container: Container = Depends(get_container)) -> JSONResponse:
    return JSONResponse(clinician.list_notes(container, principal, grant_id))


@router.post("/clinician/athletes/{grant_id}/notes")
def add_note(
    grant_id: GrantIdPath, body: NoteIn, principal: Clinician, container: Container = Depends(get_container)
) -> JSONResponse:
    return JSONResponse(clinician.add_note(container, principal, grant_id, body), status_code=201)


@router.post("/clinician/athletes/{grant_id}/routine")
def assign_routine(
    grant_id: GrantIdPath, body: AssignRoutineIn, principal: Clinician, container: Container = Depends(get_container)
) -> JSONResponse:
    return JSONResponse(clinician.assign_routine(container, principal, grant_id, body), status_code=201)


@router.post("/clinician/athletes/{grant_id}/assessments/{assessment_id}/review")
def review(
    grant_id: GrantIdPath,
    assessment_id: AssessmentIdPath,
    body: ReviewIn,
    principal: Clinician,
    container: Container = Depends(get_container),
) -> JSONResponse:
    return JSONResponse(clinician.review_assessment(container, principal, grant_id, assessment_id, body), status_code=201)

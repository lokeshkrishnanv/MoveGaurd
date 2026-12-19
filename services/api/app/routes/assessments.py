"""Assessments and baselines."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from starlette.concurrency import run_in_threadpool

from app.auth import Principal, require_user, user_rate_limit
from app.container import Container, get_container
from app.errors import ValidationFailed
from app.ids import ID_PATTERN
from app.schemas import AssessmentRefIn, AssessmentSubmissionIn
from app.schemas.common import AssessmentType
from app.services import assessments, routines

router = APIRouter(prefix="/v1", tags=["assessments"])

AssessmentIdPath = Annotated[str, Path(pattern=ID_PATTERN)]


async def submission_body(
    request: Request,
    _principal: Principal = Depends(require_user),
    _limit: None = Depends(user_rate_limit("assessments")),
) -> AssessmentSubmissionIn:
    """Parse the (up to 1.5 MiB) submission only after authentication and rate limiting have passed. FastAPI
    would otherwise decode a declared JSON body before running dependencies. Parsing and validating a maximum-size
    body takes a few hundred milliseconds, so it runs in the threadpool and never stalls the event loop."""
    content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if content_type != "application/json":
        raise ValidationFailed.at("body", "Send the body as application/json.")
    raw = await request.body()
    try:
        return await run_in_threadpool(AssessmentSubmissionIn.model_validate_json, raw)
    except ValidationError as exc:
        raise RequestValidationError(exc.errors(include_url=False, include_input=False)) from None


@router.post("/assessments")
def create_assessment(
    body: AssessmentSubmissionIn = Depends(submission_body),
    principal: Principal = Depends(require_user),
    container: Container = Depends(get_container),
) -> JSONResponse:
    record, created = assessments.create_assessment(container, principal, body)
    return JSONResponse(record, status_code=201 if created else 200)


@router.get("/assessments")
def list_assessments(
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    cursor: Annotated[str | None, Query(max_length=200)] = None,
    principal: Principal = Depends(require_user),
    container: Container = Depends(get_container),
) -> JSONResponse:
    return JSONResponse(assessments.list_summaries(container, principal, limit, cursor))


@router.get("/assessments/{assessment_id}")
def get_assessment(
    assessment_id: AssessmentIdPath,
    principal: Principal = Depends(require_user),
    container: Container = Depends(get_container),
) -> JSONResponse:
    return JSONResponse(assessments.get_assessment(container, principal, assessment_id))


@router.delete("/assessments/{assessment_id}", status_code=204)
def delete_assessment(
    assessment_id: AssessmentIdPath,
    principal: Principal = Depends(require_user),
    container: Container = Depends(get_container),
) -> Response:
    assessments.delete_assessment(container, principal, assessment_id)
    return Response(status_code=204)


@router.get("/baselines")
def list_baselines(principal: Principal = Depends(require_user), container: Container = Depends(get_container)) -> JSONResponse:
    return JSONResponse(routines.list_baselines(container, principal))


@router.put("/baselines/{assessment_type}")
def put_baseline(
    assessment_type: Annotated[AssessmentType, Path()],
    body: AssessmentRefIn,
    principal: Principal = Depends(require_user),
    container: Container = Depends(get_container),
) -> JSONResponse:
    return JSONResponse(routines.set_baseline(container, principal, assessment_type, body.assessment_id))


@router.delete("/baselines/{assessment_type}", status_code=204)
def delete_baseline(
    assessment_type: Annotated[AssessmentType, Path()],
    principal: Principal = Depends(require_user),
    container: Container = Depends(get_container),
) -> Response:
    routines.delete_baseline(container, principal, assessment_type)
    return Response(status_code=204)

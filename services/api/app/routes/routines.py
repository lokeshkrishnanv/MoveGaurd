"""Routines, routine logs, adherence and the TTS proxy."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Response
from fastapi.responses import JSONResponse

from app.auth import Principal, require_user, user_rate_limit
from app.container import Container, get_container
from app.ids import ID_PATTERN
from app.schemas import AssessmentRefIn, RoutineLogIn, TtsIn
from app.services import routines

router = APIRouter(prefix="/v1", tags=["routines"])


@router.get("/routines/current")
def current_routine(principal: Principal = Depends(require_user), container: Container = Depends(get_container)) -> JSONResponse:
    return JSONResponse(routines.current_routine(container, principal))


@router.post("/routines")
def create_routine(
    body: AssessmentRefIn, principal: Principal = Depends(require_user), container: Container = Depends(get_container)
) -> JSONResponse:
    return JSONResponse(routines.plan_from_assessment(container, principal, body.assessment_id), status_code=201)


@router.post("/routines/{routine_id}/logs", dependencies=[Depends(user_rate_limit("routine_logs"))])
def log_routine(
    routine_id: Annotated[str, Path(pattern=ID_PATTERN)],
    body: RoutineLogIn,
    principal: Principal = Depends(require_user),
    container: Container = Depends(get_container),
) -> JSONResponse:
    entry, created = routines.log_routine(container, principal, routine_id, body)
    return JSONResponse(entry, status_code=201 if created else 200)


@router.get("/adherence")
def adherence(
    days: Annotated[int, Query(ge=1, le=365)] = 28,
    principal: Principal = Depends(require_user),
    container: Container = Depends(get_container),
) -> JSONResponse:
    return JSONResponse(routines.adherence(container, principal, days))


@router.get("/tts/voices")
def tts_voices(principal: Principal = Depends(require_user), container: Container = Depends(get_container)) -> JSONResponse:
    return JSONResponse({"provider": container.tts.provider, "voices": container.tts.voices()})


@router.post("/tts", dependencies=[Depends(user_rate_limit("tts"))])
def tts(body: TtsIn, principal: Principal = Depends(require_user), container: Container = Depends(get_container)) -> Response:
    audio = container.tts.synthesize(body.cue_id, body.voice_id)
    return Response(content=audio, media_type="audio/mpeg")

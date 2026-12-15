"""Public endpoints: health, capabilities, exercise library."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from app import __version__
from app.auth import public_rate_limit
from app.container import Container, get_container

router = APIRouter(prefix="/v1", tags=["public"])


@router.get("/health")
def health() -> JSONResponse:
    return JSONResponse({"status": "ok", "version": __version__})


def capabilities_of(container: Container) -> dict:
    model = container.risk_model
    return {
        "auth": {"configured": container.settings.firebase_configured},
        "riskModel": {"available": model is not None, "version": model.version if model is not None else None},
        "explanations": {"provider": container.explainer.provider},
        "tts": {"provider": container.tts.provider, "voices": container.tts.voices()},
        "limits": {"maxAssessmentBytes": container.settings.max_assessment_bytes},
    }


@router.get("/capabilities", dependencies=[Depends(public_rate_limit)])
def capabilities(container: Container = Depends(get_container)) -> JSONResponse:
    return JSONResponse(capabilities_of(container))


@router.get("/exercises", dependencies=[Depends(public_rate_limit)])
def exercises(container: Container = Depends(get_container)) -> JSONResponse:
    library = container.core_data.exercises()
    body = {"libraryVersion": library.version, "reviewStatus": library.review_status, "items": list(library.items)}
    return JSONResponse(body, headers={"Cache-Control": "public, max-age=300"})

"""Account endpoints (`/v1/me`)."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse, StreamingResponse

from app.auth import Principal, require_recent_auth, require_user
from app.container import Container, get_container
from app.schemas import DeleteAccountIn, ProfileIn
from app.services import account

router = APIRouter(prefix="/v1/me", tags=["account"])


@router.get("")
def get_me(principal: Principal = Depends(require_user), container: Container = Depends(get_container)) -> JSONResponse:
    return JSONResponse(account.me(container, principal))


@router.put("/profile")
def put_profile(
    body: ProfileIn, principal: Principal = Depends(require_user), container: Container = Depends(get_container)
) -> JSONResponse:
    return JSONResponse(account.save_profile(container, principal, body))


@router.get("/export")
def export(
    principal: Principal = Depends(require_user), container: Container = Depends(get_container)
) -> StreamingResponse:
    exported_at, chunks = account.export_data(container, principal)
    filename = f"moveguard-data-{exported_at[:10]}.json"
    return StreamingResponse(
        chunks, media_type="application/json", headers={"Content-Disposition": f'attachment; filename="{filename}"'}
    )


@router.delete("")
def delete_me(
    body: DeleteAccountIn,
    principal: Principal = Depends(require_recent_auth()),
    container: Container = Depends(get_container),
) -> JSONResponse:
    return JSONResponse(account.delete_account(container, principal))

"""
Runtime control endpoints for lazy-loaded TTS resources.
"""

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from ..core.runtime import ensure_tts_runtime, get_tts_runtime_snapshot, release_tts_runtime
from ..language_capabilities import get_language_capability_snapshot
from ..models import BaseResponse
from ..services.model_pack_service import native_model_pack_service
from ..services.app_update_service import native_app_update_service

router = APIRouter()


class ModelPackActionRequest(BaseModel):
    packs: list[str] = Field(default_factory=lambda: ["full-studio"])


@router.get("/tts", response_model=BaseResponse)
async def get_tts_runtime_status(request: Request):
    """Return current TTS runtime state."""
    return BaseResponse(
        message="TTS runtime status retrieved",
        details=get_tts_runtime_snapshot(request.app),
    )


@router.post("/tts/load", response_model=BaseResponse)
async def load_tts_runtime(request: Request):
    """Load the TTS runtime immediately."""
    await run_in_threadpool(ensure_tts_runtime, request.app)
    return BaseResponse(
        message="TTS runtime loaded",
        details=get_tts_runtime_snapshot(request.app),
    )


@router.post("/tts/unload", response_model=BaseResponse)
async def unload_tts_runtime(request: Request):
    """Unload the TTS runtime and release accelerator cache."""
    was_loaded = await run_in_threadpool(release_tts_runtime, request.app, "manual")
    return BaseResponse(
        message="TTS runtime unloaded" if was_loaded else "TTS runtime was already idle",
        details=get_tts_runtime_snapshot(request.app),
    )


@router.get("/language-capabilities", response_model=BaseResponse)
async def get_language_capabilities():
    """Report only production languages validated for the active dialogue engine."""
    return BaseResponse(
        message="Production language capabilities retrieved",
        details=get_language_capability_snapshot(),
    )


@router.get("/model-packs", response_model=BaseResponse)
async def get_model_pack_status():
    """Inspect pinned native model packs without starting downloads."""
    try:
        details = await run_in_threadpool(native_model_pack_service.get_status)
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return BaseResponse(message="Model-pack status retrieved", details=details)


@router.post("/model-packs/install", response_model=BaseResponse)
async def install_model_packs(payload: ModelPackActionRequest):
    """Start one allowlisted native model install or repair job."""
    try:
        job = native_model_pack_service.start_install(payload.packs)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return BaseResponse(message="Model installation or repair queued", details={"job": job})


@router.post("/model-packs/remove", response_model=BaseResponse)
async def remove_model_packs(payload: ModelPackActionRequest):
    """Remove one or more allowlisted optional native model packs."""
    try:
        job = native_model_pack_service.start_remove(payload.packs)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return BaseResponse(message="Optional model removal queued", details={"job": job})


@router.get("/model-packs/jobs/{job_id}", response_model=BaseResponse)
async def get_model_pack_job(job_id: str):
    try:
        job = native_model_pack_service.get_job(job_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Model-pack job not found") from exc
    return BaseResponse(message="Model-pack job retrieved", details={"job": job})


@router.post("/model-packs/jobs/{job_id}/cancel", response_model=BaseResponse)
async def cancel_model_pack_job(job_id: str):
    try:
        job = native_model_pack_service.cancel_job(job_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Model-pack job not found") from exc
    return BaseResponse(message="Model-pack job cancellation requested", details={"job": job})


@router.get("/updates", response_model=BaseResponse)
async def get_update_status():
    """Return native updater capability and last verified check state."""
    return BaseResponse(message="Update status retrieved", details=native_app_update_service.status())


@router.post("/updates/check", response_model=BaseResponse)
async def check_for_update():
    """Check the installed HTTPS update channel without installing anything."""
    try:
        details = await run_in_threadpool(native_app_update_service.check_for_update)
    except (RuntimeError, ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return BaseResponse(message="Update check completed", details=details)


@router.post("/updates/download", response_model=BaseResponse)
async def download_update():
    try:
        job = native_app_update_service.start_download()
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return BaseResponse(message="Verified update download queued", details={"job": job})


@router.get("/updates/jobs/{job_id}", response_model=BaseResponse)
async def get_update_job(job_id: str):
    try:
        job = native_app_update_service.get_job(job_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Update job not found") from exc
    return BaseResponse(message="Update job retrieved", details={"job": job})


@router.post("/updates/jobs/{job_id}/cancel", response_model=BaseResponse)
async def cancel_update_job(job_id: str):
    try:
        job = native_app_update_service.cancel_job(job_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Update job not found") from exc
    return BaseResponse(message="Update cancellation requested", details={"job": job})


@router.post("/updates/jobs/{job_id}/install", response_model=BaseResponse)
async def install_verified_update(job_id: str):
    try:
        details = native_app_update_service.launch_installer(job_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Update job not found") from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return BaseResponse(message="Verified update installer launched", details=details)

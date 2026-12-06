"""SFX/ambience/music asset endpoints."""

from pathlib import Path

from fastapi import APIRouter, File, Form, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

from ..exceptions import IndexTTSException, TimelineError
from ..models import (
    BaseResponse,
    SfxAssetListResponse,
    SfxBatchGenerateRequest,
    SfxGenerateRequest,
    SfxGenerateResponse,
    TimelineMediaType,
)
from ..services import SfxAssetService


router = APIRouter()


def get_sfx_asset_service(request: Request) -> SfxAssetService:
    """Get optional sound-design asset service from app state."""
    if not hasattr(request.app.state, "sfx_asset_service"):
        request.app.state.sfx_asset_service = SfxAssetService()
    return request.app.state.sfx_asset_service


@router.get("/", response_model=SfxAssetListResponse)
async def list_sfx_assets(request: Request, category: str | None = None):
    """List generated/imported SFX, ambience, and music assets."""
    try:
        service = get_sfx_asset_service(request)
        media_category = TimelineMediaType(category) if category else None
        assets = service.list_assets(media_category)
        return SfxAssetListResponse(
            assets=assets,
            message=f"Found {len(assets)} sound asset{'s' if len(assets) != 1 else ''}",
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise TimelineError(f"Failed to list SFX assets: {str(exc)}") from exc


@router.get("/status", response_model=BaseResponse)
async def get_sfx_status(request: Request):
    """Return SFX/ambience/music sidecar status."""
    try:
        service = get_sfx_asset_service(request)
        status = service.status()
        return BaseResponse(message="SFX service status loaded", details=status)
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise TimelineError(f"Failed to get SFX status: {str(exc)}") from exc


@router.post("/generate", response_model=SfxGenerateResponse)
async def generate_sfx_assets(request_payload: SfxGenerateRequest, request: Request):
    """Generate auditionable SFX, ambience, or music takes through the sidecar."""
    try:
        service = get_sfx_asset_service(request)
        result = await run_in_threadpool(service.generate, request_payload)
        return SfxGenerateResponse(
            assets=result["assets"],
            status=result.get("status"),
            generation_provenance=result.get("generation_provenance"),
            message=result.get("message"),
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise TimelineError(f"Failed to generate SFX assets: {str(exc)}") from exc


@router.post("/generate-batch", response_model=SfxGenerateResponse)
async def generate_sfx_asset_batch(request_payload: SfxBatchGenerateRequest, request: Request):
    """Generate a model-warm batch of sound cues, then unload at the batch boundary."""
    try:
        service = get_sfx_asset_service(request)
        result = await run_in_threadpool(service.generate_batch, request_payload)
        return SfxGenerateResponse(
            assets=result["assets"],
            status=result.get("status"),
            generation_provenance=result.get("generation_provenance"),
            message=result.get("message"),
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise TimelineError(f"Failed to generate SFX asset batch: {str(exc)}") from exc


@router.post("/import", response_model=BaseResponse)
async def import_sound_asset(
    request: Request,
    file: UploadFile = File(...),
    category: TimelineMediaType = Form(TimelineMediaType.SFX),
    display_name: str | None = Form(None),
):
    """Import user-owned SFX, ambience, or music into the local asset library."""
    try:
        service = get_sfx_asset_service(request)
        asset = await run_in_threadpool(
            service.import_asset,
            file.file,
            file.filename or "audio.wav",
            category,
            display_name,
        )
        return BaseResponse(
            message=f"Imported {asset.filename} into the {asset.category.value} library",
            details={"asset": asset.model_dump(mode="json")},
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise TimelineError(f"Failed to import sound asset: {str(exc)}") from exc


@router.post("/unload", response_model=BaseResponse)
async def unload_sfx_model(request: Request):
    """Unload a resident sound-design generation model from the sidecar."""
    try:
        service = get_sfx_asset_service(request)
        result = await run_in_threadpool(service.unload_model)
        return BaseResponse(message=result.get("message") or "SFX service unloaded", details=result)
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise TimelineError(f"Failed to unload SFX service: {str(exc)}") from exc


@router.get("/audio/{category}/{filename}")
async def get_sfx_audio(category: str, filename: str, request: Request):
    """Serve a generated/imported SFX, ambience, or music asset."""
    try:
        service = get_sfx_asset_service(request)
        asset_path = service.resolve_asset_path(TimelineMediaType(category), filename)
        media_type = {
            ".wav": "audio/wav",
            ".mp3": "audio/mpeg",
            ".ogg": "audio/ogg",
            ".flac": "audio/flac",
            ".m4a": "audio/mp4",
        }.get(Path(asset_path).suffix.lower(), "application/octet-stream")
        return FileResponse(
            path=asset_path,
            media_type=media_type,
            filename=asset_path.name,
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise TimelineError(f"Failed to serve SFX asset: {str(exc)}") from exc


@router.delete("/{category}/{filename}", response_model=BaseResponse)
async def delete_sfx_asset(category: str, filename: str, request: Request):
    """Delete a generated/imported SFX, ambience, or music asset."""
    try:
        service = get_sfx_asset_service(request)
        result = await run_in_threadpool(service.delete_asset, TimelineMediaType(category), filename)
        return BaseResponse(
            message=result.get("message") or f"Deleted {category} asset {filename}",
            details=result,
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise TimelineError(f"Failed to delete SFX asset: {str(exc)}") from exc

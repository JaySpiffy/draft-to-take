"""Local visual-generation provider discovery and generation API."""

from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, File, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from ..config import settings
from ..exceptions import ValidationError
from ..models import BaseResponse
from ..services.image_generation_service import image_generation_service
from ..services.video_generation_service import video_generation_service


router = APIRouter()


class VisualProviderSelection(BaseModel):
    provider_id: str = "comfyui-image-generation"
    base_url: str = "http://127.0.0.1:8188"
    model: str = "z-image-turbo"


class VisualProviderRequest(BaseModel):
    selection: VisualProviderSelection = Field(default_factory=VisualProviderSelection)


class VisualReferenceRequest(BaseModel):
    reference_id: str = Field(min_length=1, max_length=128)
    kind: str = Field(pattern="^(generated|imported)$")
    filename: str = Field(min_length=1, max_length=255)
    content_hash: str = Field(min_length=8, max_length=128)


class VisualGenerationRequest(VisualProviderRequest):
    prompt: str = Field(min_length=1, max_length=6000)
    negative_prompt: str = Field(default="", max_length=6000)
    width: int = Field(default=1024, ge=512, le=1536)
    height: int = Field(default=1024, ge=512, le=1536)
    steps: int = Field(default=8, ge=4, le=60)
    seed: Optional[int] = Field(default=None, ge=0, le=4294967295)
    references: List[VisualReferenceRequest] = Field(default_factory=list, max_length=3)


class VideoProviderSelection(BaseModel):
    provider_id: str = "comfyui-video-generation"
    base_url: str = "http://127.0.0.1:8188"
    model: str = "wan2.2-ti2v-5b"


class VideoProviderRequest(BaseModel):
    selection: VideoProviderSelection = Field(default_factory=VideoProviderSelection)


class VideoGenerationRequest(VideoProviderRequest):
    source_kind: str = Field(default="generated", pattern="^(generated|imported)$")
    source_filename: str = Field(min_length=1, max_length=255)
    prompt: str = Field(min_length=1, max_length=6000)
    negative_prompt: str = Field(default="", max_length=6000)
    width: int = Field(default=1280, ge=256, le=1280)
    height: int = Field(default=704, ge=256, le=1280)
    duration: float = Field(default=5.0, ge=2.0, le=8.0)
    steps: int = Field(default=20, ge=12, le=40)
    conditioning_strength: float = Field(default=1.0, ge=0.5, le=1.0)
    seed: Optional[int] = Field(default=None, ge=0, le=4294967295)


def _selection_payload(selection: VisualProviderSelection) -> Dict[str, Any]:
    return selection.model_dump()


def _video_selection_payload(selection: VideoProviderSelection) -> Dict[str, Any]:
    return selection.model_dump()


@router.get("/providers", response_model=BaseResponse)
async def list_visual_providers():
    return BaseResponse(
        message="Loaded local visual-generation providers",
        details={"providers": image_generation_service.provider_catalogue()},
    )


@router.post("/models", response_model=BaseResponse)
async def list_visual_models(request: VisualProviderRequest):
    details = await run_in_threadpool(
        image_generation_service.list_models,
        _selection_payload(request.selection),
    )
    return BaseResponse(message="Checked visual workflow files", details=details)


@router.post("/test", response_model=BaseResponse)
async def test_visual_provider(request: VisualProviderRequest):
    details = await run_in_threadpool(
        image_generation_service.test_provider,
        _selection_payload(request.selection),
    )
    return BaseResponse(message=details.get("message", "Checked visual provider"), details=details)


@router.post("/generate", response_model=BaseResponse)
async def generate_visual(request: VisualGenerationRequest):
    details = await run_in_threadpool(image_generation_service.generate, request.model_dump())
    return BaseResponse(message="Generated a visual asset", details=details)


@router.get("/assets", response_model=BaseResponse)
async def list_visual_assets():
    details = await run_in_threadpool(image_generation_service.list_assets)
    return BaseResponse(message="Loaded visual assets", details=details)


@router.post("/assets/import", response_model=BaseResponse)
async def import_visual_asset(file: UploadFile = File(...)):
    content = await file.read(25 * 1024 * 1024 + 1)
    details = await run_in_threadpool(
        image_generation_service.import_asset,
        file.filename or "image",
        content,
    )
    return BaseResponse(message="Imported a visual asset", details=details)


@router.get("/assets/{kind}/{filename}")
async def get_visual_asset(kind: str, filename: str):
    output_path = image_generation_service.resolve_asset(kind, filename)
    return FileResponse(output_path)


@router.get("/outputs/{filename}")
async def get_visual_output(filename: str):
    if not filename or Path(filename).name != filename:
        raise ValidationError("Invalid visual output filename.")
    output_dir = Path(settings.visual_assets_dir).resolve()
    output_path = (output_dir / filename).resolve()
    if output_path.parent != output_dir or not output_path.is_file():
        raise ValidationError("Visual output file was not found.")
    return FileResponse(output_path, media_type="image/png")


@router.get("/video/providers", response_model=BaseResponse)
async def list_video_providers():
    return BaseResponse(
        message="Loaded local image-to-video providers",
        details={"providers": video_generation_service.provider_catalogue()},
    )


@router.post("/video/models", response_model=BaseResponse)
async def list_video_models(request: VideoProviderRequest):
    details = await run_in_threadpool(
        video_generation_service.list_models,
        _video_selection_payload(request.selection),
    )
    return BaseResponse(message="Checked image-to-video workflow files", details=details)


@router.post("/video/test", response_model=BaseResponse)
async def test_video_provider(request: VideoProviderRequest):
    details = await run_in_threadpool(
        video_generation_service.test_provider,
        _video_selection_payload(request.selection),
    )
    return BaseResponse(message=details.get("message", "Checked video provider"), details=details)


@router.post("/video/generate", response_model=BaseResponse)
async def generate_video(request: VideoGenerationRequest):
    details = await run_in_threadpool(video_generation_service.generate, request.model_dump())
    return BaseResponse(message="Animated a visual shot", details=details)


@router.post("/video/interrupt", response_model=BaseResponse)
async def interrupt_video(request: VideoProviderRequest):
    details = await run_in_threadpool(
        video_generation_service.interrupt,
        _video_selection_payload(request.selection),
    )
    return BaseResponse(message="Stopped the local video generation request", details=details)


@router.get("/video/assets", response_model=BaseResponse)
async def list_video_assets():
    details = await run_in_threadpool(video_generation_service.list_assets)
    return BaseResponse(message="Loaded generated video assets", details=details)


@router.get("/video/assets/{filename}")
async def get_video_asset(filename: str):
    output_path = video_generation_service.resolve_asset(filename)
    media_type = "video/mp4" if output_path.suffix.lower() == ".mp4" else "video/webm"
    return FileResponse(output_path, media_type=media_type)

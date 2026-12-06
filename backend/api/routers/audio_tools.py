"""Audio utility endpoints for local file conversion."""

from __future__ import annotations

from typing import List

from fastapi import APIRouter, File, Form, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

from ..exceptions import IndexTTSException, AudioProcessingError
from ..models import BaseResponse
from ..services import AudioConversionService
from ..services.audio_conversion_service import AudioConversionUpload


router = APIRouter()


def get_audio_conversion_service(request: Request) -> AudioConversionService:
    """Get the app-scoped audio conversion service."""
    if not hasattr(request.app.state, "audio_conversion_service"):
        request.app.state.audio_conversion_service = AudioConversionService()
    return request.app.state.audio_conversion_service


@router.get("/formats", response_model=BaseResponse)
async def get_audio_conversion_formats(request: Request):
    """Return supported conversion options for the Audio Tools UI."""
    try:
        service = get_audio_conversion_service(request)
        return BaseResponse(message="Audio conversion formats loaded", details=service.get_format_options())
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise AudioProcessingError(f"Failed to load audio conversion formats: {str(exc)}") from exc


@router.post("/convert", response_model=BaseResponse)
async def convert_audio_files(
    request: Request,
    files: List[UploadFile] = File(...),
    target_format: str = Form("mp3"),
    quality: str = Form("balanced"),
    normalize: bool = Form(False),
    channels: str = Form("auto"),
    sample_rate: str = Form("auto"),
):
    """Convert one or more uploaded audio files to a requested format."""
    try:
        service = get_audio_conversion_service(request)
        uploads = [
            AudioConversionUpload(filename=file.filename or "audio.wav", content=await file.read())
            for file in files
        ]
        result = await run_in_threadpool(
            service.convert_files,
            uploads,
            target_format=target_format,
            quality=quality,
            normalize=normalize,
            channels=channels,
            sample_rate=sample_rate,
        )
        output_count = len(result.get("outputs") or [])
        failure_count = len(result.get("failures") or [])
        message = f"Converted {output_count} file{'s' if output_count != 1 else ''}"
        if failure_count:
            message += f" with {failure_count} warning{'s' if failure_count != 1 else ''}"
        return BaseResponse(success=output_count > 0, message=message, details=result)
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise AudioProcessingError(f"Failed to convert audio files: {str(exc)}") from exc


@router.get("/download/{job_id}/{filename}")
async def download_converted_audio(job_id: str, filename: str, request: Request):
    """Download one converted audio file."""
    try:
        service = get_audio_conversion_service(request)
        output_path = service.resolve_output_path(job_id, filename)
        return FileResponse(
            path=output_path,
            filename=output_path.name,
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise AudioProcessingError(f"Failed to download converted audio: {str(exc)}") from exc


@router.get("/download-zip/{job_id}")
async def download_converted_audio_zip(job_id: str, request: Request):
    """Download all converted files from a conversion job as a zip."""
    try:
        service = get_audio_conversion_service(request)
        zip_path = service.build_zip(job_id)
        return FileResponse(
            path=zip_path,
            filename=zip_path.name,
            media_type="application/zip",
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise AudioProcessingError(f"Failed to download converted audio zip: {str(exc)}") from exc

"""Local transcription and editable speaker-diarization endpoints."""

from __future__ import annotations

from functools import partial
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, File, Form, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

from ..config import settings
from ..core.runtime import release_tts_runtime
from ..exceptions import IndexTTSException, ValidationError
from ..models import BaseResponse
from ..services.transcription_service import LocalTranscriptionService


router = APIRouter()


def get_transcription_service(request: Request) -> LocalTranscriptionService:
    if not hasattr(request.app.state, "transcription_service"):
        request.app.state.transcription_service = LocalTranscriptionService(
            root_dir=Path(settings.transcription_jobs_dir),
            model_dir=Path(settings.transcription_model_dir),
            max_file_size=settings.transcription_max_file_size,
            auto_download=settings.transcription_auto_download,
            pyannote_service_url=settings.pyannote_diarization_service_url,
            pyannote_service_timeout=settings.pyannote_diarization_service_timeout,
        )
    return request.app.state.transcription_service


def _prepare_transcription_runtime(app: Any) -> None:
    """Release IndexTTS2 before an automatic GPU transcription load."""

    release_tts_runtime(app, reason="before-local-transcription")


@router.get("/capabilities", response_model=BaseResponse)
async def transcription_capabilities(request: Request):
    service = get_transcription_service(request)
    return BaseResponse(
        message=service.capability()["message"],
        details=service.capability(),
    )


@router.post("/jobs", response_model=BaseResponse)
async def start_transcription_job(
    request: Request,
    file: UploadFile = File(...),
    diarize: bool = Form(True),
    speaker_count: Optional[int] = Form(None),
    device: str = Form("auto"),
    provider_id: str = Form("whisper-large-v3-turbo"),
    diarization_provider_id: str = Form("speechbrain-ecapa-baseline"),
    language: str = Form("auto"),
    task: str = Form("transcribe"),
):
    service = get_transcription_service(request)
    try:
        job = await run_in_threadpool(
            partial(
                service.create_job,
                file.file,
                filename=file.filename or "imported-audio.wav",
                diarize=diarize,
                speaker_count=speaker_count,
                device=device,
                provider_id=provider_id,
                diarization_provider_id=diarization_provider_id,
                language=language,
                task=task,
                before_inference=partial(_prepare_transcription_runtime, request.app),
            )
        )
    except IndexTTSException:
        raise
    except (ValueError, RuntimeError) as exc:
        raise ValidationError(str(exc)) from exc
    finally:
        await file.close()
    return BaseResponse(
        message="Local transcription started. The original audio has been preserved.",
        details={"job": job},
    )


@router.get("/jobs", response_model=BaseResponse)
async def list_transcription_jobs(request: Request, limit: int = 8):
    service = get_transcription_service(request)
    try:
        jobs = service.list_jobs(limit=limit)
    except (TypeError, ValueError) as exc:
        raise ValidationError("Recent transcription limit must be a number.") from exc
    return BaseResponse(
        message="Recent local transcription jobs",
        details={"jobs": jobs},
    )


@router.get("/jobs/{job_id}", response_model=BaseResponse)
async def get_transcription_job(job_id: str, request: Request):
    service = get_transcription_service(request)
    try:
        job = service.get_job(job_id)
    except KeyError as exc:
        raise ValidationError("Transcription job was not found.", details={"job_id": job_id}) from exc
    return BaseResponse(message="Transcription job status", details={"job": job})


@router.post("/jobs/{job_id}/cancel", response_model=BaseResponse)
async def cancel_transcription_job(job_id: str, request: Request):
    service = get_transcription_service(request)
    try:
        job = service.cancel_job(job_id)
    except KeyError as exc:
        raise ValidationError("Transcription job was not found.", details={"job_id": job_id}) from exc
    return BaseResponse(message="Transcription cancellation requested", details={"job": job})


@router.post("/jobs/{job_id}/retry", response_model=BaseResponse)
async def retry_transcription_job(job_id: str, request: Request):
    service = get_transcription_service(request)
    try:
        job = service.retry_job(
            job_id,
            before_inference=partial(_prepare_transcription_runtime, request.app),
        )
    except KeyError as exc:
        raise ValidationError("Transcription job was not found.", details={"job_id": job_id}) from exc
    except (FileNotFoundError, RuntimeError) as exc:
        raise ValidationError(str(exc)) from exc
    return BaseResponse(message="Transcription retry started", details={"job": job})


@router.get("/jobs/{job_id}/result", response_model=BaseResponse)
async def get_transcription_result(job_id: str, request: Request):
    service = get_transcription_service(request)
    try:
        result = service.get_result(job_id)
    except (KeyError, FileNotFoundError) as exc:
        raise ValidationError(str(exc)) from exc
    return BaseResponse(message="Editable transcription result", details={"result": result})


@router.patch("/jobs/{job_id}/result", response_model=BaseResponse)
async def update_transcription_result(job_id: str, payload: dict[str, Any], request: Request):
    service = get_transcription_service(request)
    try:
        result = service.update_result(job_id, payload)
    except (KeyError, FileNotFoundError, ValueError) as exc:
        raise ValidationError(str(exc)) from exc
    return BaseResponse(message="Transcript corrections saved", details={"result": result})


@router.post("/jobs/{job_id}/script-draft", response_model=BaseResponse)
async def create_transcription_script_draft(
    job_id: str,
    request: Request,
    payload: Optional[dict[str, Any]] = None,
):
    service = get_transcription_service(request)
    try:
        draft = service.build_script_draft(job_id, title=(payload or {}).get("title"))
    except (KeyError, FileNotFoundError, RuntimeError) as exc:
        raise ValidationError(str(exc)) from exc
    return BaseResponse(
        message="Editable Script Canvas draft created without changing the current project.",
        details={"draft": draft},
    )


@router.get("/jobs/{job_id}/source")
async def get_transcription_source(job_id: str, request: Request):
    service = get_transcription_service(request)
    try:
        path = service.resolve_source_audio(job_id)
    except (KeyError, FileNotFoundError, RuntimeError) as exc:
        raise ValidationError(str(exc)) from exc
    return FileResponse(path=path, filename=path.name)

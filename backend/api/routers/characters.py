"""
Character profile endpoints for Script Canvas.
"""

import threading
import uuid
from datetime import datetime, timezone
from types import SimpleNamespace

from fastapi import APIRouter, Query, Request

from backend.scripts.generate_synthetic_voice_baseline import (
    existing_voice_path,
    iter_combos,
    planned_entry,
)

from ..core.app_paths import SPEAKERS_DIR
from ..exceptions import IndexTTSException, SpeakerError, ValidationError
from ..models import (
    BaseResponse,
    CharacterProfile,
    CharacterProfileListResponse,
    CharacterProfileResponse,
    SpeakerInfo,
    SyntheticVoiceBaselineRequest,
    SyntheticCharacterVoiceRequest,
    SyntheticCharacterVoiceResponse,
    SyntheticVoiceResponse,
    VoiceDesignerProviderSelection,
)
from ..providers import provider_registry
from ..synthetic_voice_options import (
    omnivoice_baseline_matrix_count,
    omnivoice_baseline_voice_count,
)
from ..services import CharacterProfileService, SyntheticVoiceService
from ..services.voice_designer_policy import list_voice_designer_policies


router = APIRouter()


def get_character_profile_service(request: Request) -> CharacterProfileService:
    """Get character profile service from app state."""
    if not hasattr(request.app.state, "character_profile_service"):
        request.app.state.character_profile_service = CharacterProfileService()
    return request.app.state.character_profile_service


def _voice_designer_selection_dict(selection: VoiceDesignerProviderSelection | dict | None) -> dict:
    if selection is None:
        return {}
    if hasattr(selection, "model_dump"):
        payload = selection.model_dump(exclude_none=True)
    else:
        payload = dict(selection)
    return {
        "provider_id": str(payload.get("provider_id") or "omnivoice").strip().lower(),
        "base_url": str(payload.get("base_url") or "").strip(),
        "model": str(payload.get("model") or "").strip(),
    }


def get_synthetic_voice_service(
    request: Request,
    selection: VoiceDesignerProviderSelection | dict | None = None,
) -> SyntheticVoiceService:
    """Get the managed default or a cached project-selected Voice Designer service."""
    normalized = _voice_designer_selection_dict(selection)
    provider_id = normalized.get("provider_id") or "omnivoice"
    if provider_id == "omnivoice":
        if not hasattr(request.app.state, "synthetic_voice_service"):
            request.app.state.synthetic_voice_service = SyntheticVoiceService()
        return request.app.state.synthetic_voice_service

    if not hasattr(request.app.state, "synthetic_voice_services"):
        request.app.state.synthetic_voice_services = {}
    cache_key = (provider_id, normalized.get("base_url", ""), normalized.get("model", ""))
    services = request.app.state.synthetic_voice_services
    if cache_key not in services:
        services[cache_key] = SyntheticVoiceService(
            provider_id=provider_id,
            external_service_url=normalized.get("base_url") or None,
            model_id=normalized.get("model") or None,
        )
    return services[cache_key]


def _speaker_info_from_voice_result(voice_result: dict) -> SpeakerInfo:
    filename = voice_result["filename"]
    return SpeakerInfo(
        filename=filename,
        name=filename.rsplit(".", 1)[0],
        size_bytes=voice_result["size_bytes"],
        size_kb=voice_result["size_kb"],
        voice_origin=voice_result.get("voice_origin", "ai_synth"),
        voice_origin_label=voice_result.get("voice_origin_label", "AI Synth"),
        voice_origin_engine=voice_result.get("engine") or voice_result.get("model_id"),
    )


def _synthetic_voice_details(voice_result: dict) -> dict:
    return {
        "engine": voice_result["engine"],
        "model_id": voice_result["model_id"],
        "generation_provenance": voice_result.get("generation_provenance") or {},
        "sample_rate": voice_result["sample_rate"],
        "voice_prompt": voice_result["voice_prompt"],
        "sample_text": voice_result["sample_text"],
        "generation_options": voice_result.get("generation_options", {}),
        "script_canvas_engine": "IndexTTS2",
    }


def _baseline_args(payload: SyntheticVoiceBaselineRequest) -> SimpleNamespace:
    return SimpleNamespace(
        offset=payload.offset,
        limit=payload.limit,
        only_gender=None,
        only_age=None,
        only_pitch=None,
        only_style=None,
        only_accent=None,
    )


def _baseline_entries(payload: SyntheticVoiceBaselineRequest) -> list[dict]:
    combos = iter_combos(_baseline_args(payload))
    takes_per_combo = max(1, int(payload.takes_per_combo or 1))
    return [
        planned_entry(payload.offset + combo_index + 1, combo, take_number, takes_per_combo)
        for combo_index, combo in enumerate(combos)
        for take_number in range(1, takes_per_combo + 1)
    ]


def _baseline_plan_details(payload: SyntheticVoiceBaselineRequest) -> dict:
    combos = iter_combos(_baseline_args(payload))
    selected_recipe_count = len(combos)
    return {
        "takes_per_combo": payload.takes_per_combo,
        "selected_recipe_count": selected_recipe_count,
        "total_selected": selected_recipe_count * payload.takes_per_combo,
        "full_ui_recipe_count": omnivoice_baseline_matrix_count(),
        "full_ui_voice_count": omnivoice_baseline_voice_count(payload.takes_per_combo),
        "offset": payload.offset,
        "limit": payload.limit,
        "skip_existing": payload.skip_existing,
    }


def _get_baseline_jobs(request: Request) -> dict:
    if not hasattr(request.app.state, "synthetic_voice_baseline_jobs"):
        request.app.state.synthetic_voice_baseline_jobs = {}
    return request.app.state.synthetic_voice_baseline_jobs


def _update_baseline_job(jobs: dict, job_id: str, **updates) -> None:
    job = jobs.setdefault(job_id, {})
    job.update(updates)
    job["updated_at"] = datetime.now(timezone.utc).isoformat()


def _run_synthetic_voice_baseline_job(job_id: str, jobs: dict, payload_dict: dict) -> None:
    payload = SyntheticVoiceBaselineRequest(**payload_dict)
    entries = _baseline_entries(payload)
    service = SyntheticVoiceService()
    generated = 0
    skipped = 0
    failed = 0
    started_at = datetime.now(timezone.utc).isoformat()

    _update_baseline_job(
        jobs,
        job_id,
        status="running",
        started_at=started_at,
        total_count=len(entries),
        processed_count=0,
        generated_count=0,
        skipped_existing=0,
        failed_count=0,
        current_label="",
        last_error="",
    )

    try:
        for processed_count, entry in enumerate(entries, start=1):
            _update_baseline_job(
                jobs,
                job_id,
                processed_count=processed_count - 1,
                current_label=entry.get("label", ""),
                current_filename=entry.get("filename", ""),
            )

            output_name = entry["output_name"]
            if payload.skip_existing and existing_voice_path(output_name, SPEAKERS_DIR).exists():
                skipped += 1
                _update_baseline_job(
                    jobs,
                    job_id,
                    processed_count=processed_count,
                    skipped_existing=skipped,
                    current_label=entry.get("label", ""),
                )
                continue

            voice_payload = {
                "script_label": entry["label"],
                "output_name": output_name,
                "voice_prompt": entry["voice_prompt"],
                "sample_text": payload.sample_text,
                "language": "English",
                "num_step": payload.num_step,
                "guidance_scale": payload.guidance_scale,
                "denoise": payload.denoise,
                "speed": payload.speed,
                "preprocess_prompt": payload.preprocess_prompt,
                "postprocess_output": payload.postprocess_output,
                "keep_model_loaded": True,
            }
            if payload.duration is not None:
                voice_payload["duration"] = payload.duration

            try:
                service.synthesize_voice(voice_payload)
                generated += 1
            except Exception as exc:
                failed += 1
                _update_baseline_job(jobs, job_id, last_error=str(exc), failed_count=failed)
                if payload.stop_on_error:
                    raise
            finally:
                _update_baseline_job(
                    jobs,
                    job_id,
                    processed_count=processed_count,
                    generated_count=generated,
                    skipped_existing=skipped,
                    failed_count=failed,
                )

        final_status = "completed_with_errors" if failed else "completed"
        _update_baseline_job(
            jobs,
            job_id,
            status=final_status,
            completed_at=datetime.now(timezone.utc).isoformat(),
            current_label="",
        )
    except Exception as exc:
        _update_baseline_job(
            jobs,
            job_id,
            status="failed",
            last_error=str(exc),
            completed_at=datetime.now(timezone.utc).isoformat(),
        )
    finally:
        try:
            unload_result = service.unload_model()
            _update_baseline_job(jobs, job_id, unload_result=unload_result)
        except Exception as exc:
            _update_baseline_job(jobs, job_id, unload_error=str(exc))


@router.get("/", response_model=CharacterProfileListResponse)
async def list_character_profiles(request: Request):
    """List Script Canvas character profiles."""
    try:
        service = get_character_profile_service(request)
        characters = service.list_profiles()
        return CharacterProfileListResponse(
            characters=characters,
            total_count=len(characters),
            message=f"Found {len(characters)} character profile{'s' if len(characters) != 1 else ''}",
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise SpeakerError(f"Failed to list character profiles: {str(exc)}")


@router.get("/synthetic-voice/status", response_model=BaseResponse)
async def synthetic_voice_status(
    request: Request,
    provider_id: str = Query(default="omnivoice", max_length=80),
    base_url: str | None = Query(default=None, max_length=500),
    model: str | None = Query(default=None, max_length=300),
):
    """Return the selected prepared-voice designer and license status."""
    try:
        service = get_synthetic_voice_service(
            request,
            {"provider_id": provider_id, "base_url": base_url, "model": model},
        )
        return BaseResponse(message="Synthetic voice status ready", details=service.status())
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise SpeakerError(f"Failed to read synthetic voice status: {str(exc)}")


@router.get("/synthetic-voice/providers", response_model=BaseResponse)
async def synthetic_voice_providers():
    """List managed, compatible-local, and recorded candidate Voice Designers."""
    providers = []
    for policy in list_voice_designer_policies():
        record = dict(policy)
        engine_id = str(record.get("engine_id") or "")
        try:
            record["engine"] = provider_registry.engine_record(engine_id)
        except KeyError:
            record["engine"] = None
        record["selectable"] = bool(record.get("implemented"))
        providers.append(record)
    return BaseResponse(
        message="Voice Designer providers ready",
        details={
            "default_provider_id": "omnivoice",
            "providers": providers,
            "production_dialogue_engine": "IndexTTS2",
            "credentials_supported": False,
        },
    )


@router.post("/synthetic-voice/unload", response_model=BaseResponse)
async def unload_synthetic_voice_model(
    request: Request,
    provider_id: str = Query(default="omnivoice", max_length=80),
    base_url: str | None = Query(default=None, max_length=500),
    model: str | None = Query(default=None, max_length=300),
):
    """Unload the selected Voice Designer if its trusted adapter supports it."""
    try:
        service = get_synthetic_voice_service(
            request,
            {"provider_id": provider_id, "base_url": base_url, "model": model},
        )
        return BaseResponse(message="Synthetic voice model unloaded", details=service.unload_model())
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise SpeakerError(f"Failed to unload synthetic voice model: {str(exc)}")


@router.get("/synthetic-voice/baseline/plan", response_model=BaseResponse)
async def synthetic_voice_baseline_plan(
    takes_per_combo: int = Query(default=1, ge=1, le=3),
    limit: int | None = Query(default=None, ge=1, le=1440),
    offset: int = Query(default=0, ge=0),
):
    """Return the planned reusable OmniVoice baseline batch size."""
    payload = SyntheticVoiceBaselineRequest(
        takes_per_combo=takes_per_combo,
        limit=limit,
        offset=offset,
    )
    return BaseResponse(
        message="Synthetic voice baseline plan ready",
        details=_baseline_plan_details(payload),
    )


@router.post("/synthetic-voice/baseline/start", response_model=BaseResponse)
async def start_synthetic_voice_baseline(payload: SyntheticVoiceBaselineRequest, request: Request):
    """Start a background OmniVoice baseline batch without blocking the UI."""
    try:
        jobs = _get_baseline_jobs(request)
        active_job = next(
            (
                job
                for job in jobs.values()
                if job.get("status") in {"queued", "running"}
            ),
            None,
        )
        if active_job:
            raise ValidationError(
                "A synthetic voice baseline batch is already running.",
                details={"job": active_job},
            )

        details = _baseline_plan_details(payload)
        job_id = f"synthetic-baseline-{uuid.uuid4().hex[:12]}"
        now = datetime.now(timezone.utc).isoformat()
        jobs[job_id] = {
            "job_id": job_id,
            "status": "queued",
            "created_at": now,
            "updated_at": now,
            **details,
            "total_count": details["total_selected"],
            "processed_count": 0,
            "generated_count": 0,
            "skipped_existing": 0,
            "failed_count": 0,
            "current_label": "",
            "last_error": "",
        }

        worker = threading.Thread(
            target=_run_synthetic_voice_baseline_job,
            args=(job_id, jobs, payload.model_dump()),
            name=f"synthetic-voice-baseline-{job_id}",
            daemon=True,
        )
        worker.start()

        return BaseResponse(
            message="Synthetic voice baseline batch started",
            details=jobs[job_id],
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise SpeakerError(f"Failed to start synthetic voice baseline batch: {str(exc)}")


@router.get("/synthetic-voice/baseline/jobs/{job_id}", response_model=BaseResponse)
async def synthetic_voice_baseline_job(job_id: str, request: Request):
    """Return background synthetic voice baseline job progress."""
    jobs = _get_baseline_jobs(request)
    job = jobs.get(job_id)
    if not job:
        raise ValidationError("Synthetic voice baseline job was not found.", details={"job_id": job_id})
    return BaseResponse(message="Synthetic voice baseline job status", details=job)


@router.post("/synthetic-voice", response_model=SyntheticCharacterVoiceResponse)
async def create_synthetic_character_voice(payload: SyntheticCharacterVoiceRequest, request: Request):
    """Generate a synthetic speaker WAV, then create a character linked to it."""
    try:
        synth_service = get_synthetic_voice_service(request, payload.provider_selection)
        character_service = get_character_profile_service(request)
        voice_payload = payload.model_dump(exclude_none=True)
        voice_payload.pop("provider_selection", None)
        voice_result = synth_service.synthesize_voice(voice_payload)
        character_payload = payload.model_dump(exclude_none=True)
        character_payload.pop("provider_selection", None)
        character_payload["voice_filename"] = voice_result["filename"]
        character = character_service.save_profile(character_payload)
        speaker_info = _speaker_info_from_voice_result(voice_result)
        return SyntheticCharacterVoiceResponse(
            character=character,
            speaker_info=speaker_info,
            message=f"Created synthetic character voice: {character['script_label']}",
            details=_synthetic_voice_details(voice_result),
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise SpeakerError(f"Failed to create synthetic character voice: {str(exc)}")


@router.post("/synthetic-voice/speaker", response_model=SyntheticVoiceResponse)
async def create_synthetic_prepared_voice(payload: SyntheticCharacterVoiceRequest, request: Request):
    """Generate a synthetic prepared voice WAV without creating a character."""
    try:
        synth_service = get_synthetic_voice_service(request, payload.provider_selection)
        voice_payload = payload.model_dump(exclude_none=True)
        voice_payload.pop("provider_selection", None)
        voice_result = synth_service.synthesize_voice(voice_payload)
        speaker_info = _speaker_info_from_voice_result(voice_result)
        return SyntheticVoiceResponse(
            speaker_info=speaker_info,
            message=f"Created synthetic prepared voice: {speaker_info.filename}",
            details=_synthetic_voice_details(voice_result),
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise SpeakerError(f"Failed to create synthetic prepared voice: {str(exc)}")


@router.post("/", response_model=CharacterProfileResponse)
async def create_character_profile(profile: CharacterProfile, request: Request):
    """Create a Script Canvas character profile with a required linked voice."""
    try:
        service = get_character_profile_service(request)
        character = service.save_profile(profile.model_dump(exclude_none=True))
        return CharacterProfileResponse(
            character=character,
            message=f"Saved character profile: {character['script_label']}",
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise SpeakerError(f"Failed to save character profile: {str(exc)}")


@router.put("/{profile_id}", response_model=CharacterProfileResponse)
async def update_character_profile(profile_id: str, profile: CharacterProfile, request: Request):
    """Update a Script Canvas character profile."""
    try:
        service = get_character_profile_service(request)
        character = service.save_profile(profile.model_dump(exclude_none=True), profile_id=profile_id)
        return CharacterProfileResponse(
            character=character,
            message=f"Updated character profile: {character['script_label']}",
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise SpeakerError(f"Failed to update character profile: {str(exc)}")


@router.delete("/{profile_id}", response_model=BaseResponse)
async def delete_character_profile(profile_id: str, request: Request):
    """Delete a Script Canvas character profile."""
    try:
        service = get_character_profile_service(request)
        deleted = service.delete_profile(profile_id)
        if not deleted:
            raise SpeakerError(f"Character profile not found: {profile_id}")
        return BaseResponse(message=f"Deleted character profile: {profile_id}")
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise SpeakerError(f"Failed to delete character profile: {str(exc)}")

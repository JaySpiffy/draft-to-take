"""
Timeline management endpoints for Draft to Take API.
Handles timeline-based TTS generation with precise timing and multi-track support.
"""

import uuid
import time
import mimetypes
from pathlib import Path
from typing import Dict, Any, Optional, List
from fastapi import APIRouter, HTTPException, BackgroundTasks, Depends, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

from ..models import (
    DialogueEngineSelection,
    ProductionStudioContinuityDecisionRequest,
    ProductionStudioContinuityReviewRequest,
    ProductionStudioVideoTakeGenerationRequest,
    ProductionStudioStateResponse, ProductionStudioStateUpdateRequest,
    TimelineProjectRequest, TimelineProjectResponse,
    TimelineProjectRestoreRequest,
    TimelinePronunciationUpdateRequest,
    TimelineTrackRequest, TimelineTrackResponse, TimelineTrackVolumeRequest,
    TimelineTrackReorderRequest, TimelineRippleShiftRequest,
    TimelineSegmentRequest, TimelineSegmentGenerationRequest, TimelineSegmentResponse,
    TimelineTakeLockRequest, TimelineTakeQualityRequest, TimelineTakeRejectRequest,
    TimelinePerformanceDirectionUpdateRequest,
    TimelineSegmentUpdateRequest, TimelineTrackBulkTimingRequest,
    TimelineSoundCueAlignmentRequest,
    TimelineCaptionGenerationRequest,
    TimelineSegmentSplitRequest, TimelineSegmentSplitResponse,
    TimelineSegmentDuplicateRequest, TimelineSegmentDuplicateResponse,
    TimelineExportRequest, TimelineExportResponse, TimelineExportPackageRequest, TimelineWaveformResponse,
    TimelineVideoExportRequest, TimelineVideoExportResponse,
    BaseResponse
)
from ..exceptions import (
    IndexTTSException, ModelNotLoadedError, ValidationError,
    TimelineError
)
from ..config import settings
from ..core.audio_mixing import mix_audio_files_at_positions
from ..core.app_paths import AMBIENCE_ASSETS_DIR, EXPORT_PACKAGES_DIR, MUSIC_ASSETS_DIR, OUTPUT_DIR, SFX_ASSETS_DIR, TEMP_CONVERSATION_SEGMENTS_DIR
from ..core.path_security import clean_filename, clean_storage_category, safe_child_path
from ..core.runtime import ensure_tts_runtime
from ..services import TTSService, ConversationService, TimelineExportPackageService, TimelineService, TimelineVideoExportService
from ..services.production_studio_video_take_service import production_studio_video_take_service
from ..services.production_studio_continuity_service import production_studio_continuity_service

router = APIRouter()
timeline_export_package_service = TimelineExportPackageService(EXPORT_PACKAGES_DIR)
timeline_video_export_service = TimelineVideoExportService(OUTPUT_DIR)


def _guess_audio_media_type(audio_path: str) -> str:
    guessed_type, _ = mimetypes.guess_type(audio_path)
    return guessed_type or "application/octet-stream"


def get_tts_service(request: Request) -> TTSService:
    """Get TTS service from app state."""
    app = request.app
    ensure_tts_runtime(app)
    return app.state.tts_service


def get_conversation_service(request: Request) -> ConversationService:
    """Get conversation service from app state."""
    app = request.app
    ensure_tts_runtime(app)
    return app.state.conversation_service


def get_timeline_service(request: Request) -> TimelineService:
    """Get timeline service from app state."""
    app = request.app
    timeline_service = getattr(app.state, "timeline_service", None)
    if timeline_service is None:
        from ..core.runtime import reset_tts_runtime_state
        reset_tts_runtime_state(app)
        timeline_service = app.state.timeline_service
    return timeline_service


def _resolve_timeline_export_audio_path(project_id: str, audio_filename: str) -> Optional[str]:
    """Find dialogue, SFX, ambience, or music audio attached to a timeline segment."""
    safe_project_id = clean_filename(project_id)
    safe_filename = clean_filename(Path(audio_filename or "").name)
    if not safe_filename:
        return None

    for possible_path in [
        OUTPUT_DIR / safe_filename,
        OUTPUT_DIR / "timeline_assets" / safe_project_id / safe_filename,
        TEMP_CONVERSATION_SEGMENTS_DIR / safe_filename,
        SFX_ASSETS_DIR / safe_filename,
        AMBIENCE_ASSETS_DIR / safe_filename,
        MUSIC_ASSETS_DIR / safe_filename,
    ]:
        if possible_path.exists():
            return str(possible_path)

    return None


def _resolve_timeline_export_output(output_filename: str, output_format: str) -> tuple[str, Path]:
    """Resolve a user-facing export name under the app output directory."""
    safe_format = str(output_format or "").strip().lower()
    if safe_format not in {"wav", "mp3", "ogg", "flac"}:
        raise ValidationError("Invalid export format")

    safe_filename = clean_filename(str(output_filename or "").strip())
    expected_suffix = f".{safe_format}"
    if not safe_filename.lower().endswith(expected_suffix):
        safe_filename = clean_filename(f"{safe_filename}{expected_suffix}")

    return safe_filename, safe_child_path(OUTPUT_DIR, safe_filename)


def _timeline_export_placement_should_loop(track: Dict[str, Any], segment: Dict[str, Any]) -> bool:
    """Scene beds use shorter generated assets but occupy longer timeline regions."""
    segment_type = str(
        getattr(
            segment.get("segment_type") or track.get("track_type") or "dialogue",
            "value",
            segment.get("segment_type") or track.get("track_type") or "dialogue",
        )
    ).lower()
    asset_category = str(segment.get("asset_category") or "").lower()
    marker_kind = str(segment.get("script_canvas_marker_kind") or "").lower()
    track_name = str(track.get("track_name") or "").lower()
    if segment_type == "music" or asset_category == "music":
        return True
    return segment_type in {"sfx", "ambience"} and (
        asset_category in {"ambience", "ambient", "background", "bg"}
        or marker_kind in {"ambience", "ambient", "background", "bg"}
        or "ambience" in track_name
        or "ambient" in track_name
        or "background" in track_name
    )


def _coerce_timeline_volume(value: Any, fallback: float = 1.0) -> float:
    try:
        volume = float(value)
    except (TypeError, ValueError):
        volume = float(fallback)
    return max(0.0, min(2.0, volume))


def _timeline_export_volume_metadata(track: Dict[str, Any], segment: Dict[str, Any]) -> Dict[str, float]:
    track_volume = _coerce_timeline_volume(track.get("volume", 1.0), 1.0)
    segment_volume = _coerce_timeline_volume(segment.get("volume", 1.0), 1.0)
    return {
        "track_volume": track_volume,
        "segment_volume": segment_volume,
        "effective_volume": max(0.0, min(4.0, track_volume * segment_volume)),
    }


def _timeline_segment_uses_sound_asset(
    timeline_service: TimelineService,
    project_id: str,
    track_id: str,
    segment_id: str,
) -> bool:
    """Return True when a timeline segment attaches an existing sound asset."""
    def normalize_media_type(value: Any) -> str:
        return str(getattr(value, "value", value) or "").lower()

    project_data = timeline_service.get_timeline_project(project_id)
    for track in project_data.get("project", {}).get("tracks", []):
        if track.get("track_id") != track_id:
            continue
        track_type = normalize_media_type(track.get("track_type"))
        for segment in track.get("segments", []):
            if segment.get("segment_id") != segment_id:
                continue
            segment_type = normalize_media_type(segment.get("segment_type") or track_type or "dialogue")
            return segment_type in {"sfx", "ambience", "music"}
    return False


@router.post("/create/{conversation_id}", response_model=TimelineProjectResponse)
async def create_timeline_from_conversation(
    conversation_id: str,
    request: TimelineProjectRequest,
    http_request: Request
):
    """
    Create a timeline project from an existing conversation.
    
    Args:
        conversation_id: ID of the conversation to create timeline from
        request: Timeline project creation request
        http_request: HTTP request object
        
    Returns:
        TimelineProjectResponse: Created timeline project
    """
    try:
        timeline_service = get_timeline_service(http_request)
        
        # Create timeline project linked to conversation
        result = timeline_service.create_timeline_project(
            project_name=request.project_name,
            description=request.description,
            conversation_id=conversation_id,
            pronunciation_entries=[entry.model_dump() for entry in request.pronunciation_entries],
            performance_direction=request.performance_direction.model_dump(mode="json", exclude_none=True) if request.performance_direction else None,
            scene_performance_directions={
                scene_id: direction.model_dump(mode="json", exclude_none=True)
                for scene_id, direction in request.scene_performance_directions.items()
            },
            production_language=request.production_language,
            dialogue_engine_selection=request.dialogue_engine_selection.model_dump(mode="json", exclude_none=True),
            production_studio=request.production_studio.model_dump(mode="json"),
        )
        
        # Get the created project
        project_data = timeline_service.get_timeline_project(result["project_id"])
        
        return TimelineProjectResponse(
            project=project_data["project"],
            message=result["message"]
        )
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to create timeline from conversation: {str(e)}")


@router.post("/create", response_model=TimelineProjectResponse)
async def create_timeline_project(
    request: TimelineProjectRequest,
    http_request: Request
):
    """
    Create a new timeline project.
    
    Args:
        request: Timeline project creation request
        http_request: HTTP request object
        
    Returns:
        TimelineProjectResponse: Created timeline project
    """
    try:
        timeline_service = get_timeline_service(http_request)
        
        # Create timeline project
        result = timeline_service.create_timeline_project(
            project_name=request.project_name,
            description=request.description,
            conversation_id=request.conversation_id,
            pronunciation_entries=[entry.model_dump() for entry in request.pronunciation_entries],
            performance_direction=request.performance_direction.model_dump(mode="json", exclude_none=True) if request.performance_direction else None,
            scene_performance_directions={
                scene_id: direction.model_dump(mode="json", exclude_none=True)
                for scene_id, direction in request.scene_performance_directions.items()
            },
            production_language=request.production_language,
            dialogue_engine_selection=request.dialogue_engine_selection.model_dump(mode="json", exclude_none=True),
            production_studio=request.production_studio.model_dump(mode="json"),
        )
        
        # Get the created project
        project_data = timeline_service.get_timeline_project(result["project_id"])
        
        return TimelineProjectResponse(
            project=project_data["project"],
            message=result["message"]
        )
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to create timeline project: {str(e)}")


@router.get("/list", response_model=BaseResponse)
async def list_timeline_projects(request: Request):
    """
    List all timeline projects.
    
    Args:
        request: HTTP request object
        
    Returns:
        BaseResponse: List of timeline projects
    """
    try:
        timeline_service = get_timeline_service(request)
        
        # Get projects from service
        projects = timeline_service.list_projects()
        
        return BaseResponse(
            message=f"Found {len(projects)} timeline projects",
            details={"projects": projects}
        )
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to list timeline projects: {str(e)}")


@router.get("/{project_id}", response_model=TimelineProjectResponse)
async def get_timeline_project(project_id: str, http_request: Request):
    """
    Get timeline project information.
    
    Args:
        project_id: ID of the timeline project
        http_request: HTTP request object
        
    Returns:
        TimelineProjectResponse: Timeline project data
    """
    try:
        timeline_service = get_timeline_service(http_request)
        
        # Get project data
        project_data = timeline_service.get_timeline_project(project_id)
        
        return TimelineProjectResponse(
            project=project_data["project"],
            message="Timeline project retrieved successfully"
        )
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to get timeline project: {str(e)}")


@router.post("/{project_id}/restore-snapshot", response_model=TimelineProjectResponse)
async def restore_timeline_project_snapshot(
    project_id: str,
    request: TimelineProjectRestoreRequest,
    http_request: Request,
):
    """
    Restore a complete timeline project snapshot for undo/redo.

    The restore updates timeline arrangement and metadata only; it never
    triggers generation or deletes audio files referenced by the snapshot.
    """
    try:
        timeline_service = get_timeline_service(http_request)
        result = timeline_service.restore_timeline_project_snapshot(
            project_id=project_id,
            project_snapshot=request.project.model_dump(),
        )

        return TimelineProjectResponse(
            project=result["project"],
            message=result["message"],
        )

    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to restore timeline project snapshot: {str(e)}")


@router.get("/{project_id}/production-studio", response_model=ProductionStudioStateResponse)
async def get_timeline_project_production_studio(project_id: str, http_request: Request):
    """Get the project-owned cast, world, shot, take, and continuity state."""
    try:
        result = get_timeline_service(http_request).get_project_production_studio(project_id)
        return ProductionStudioStateResponse(
            production_studio=result["production_studio"],
            message=result["message"],
        )
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to get production studio state: {str(e)}")


@router.put("/{project_id}/production-studio", response_model=ProductionStudioStateResponse)
async def update_timeline_project_production_studio(
    project_id: str,
    request: ProductionStudioStateUpdateRequest,
    http_request: Request,
):
    """Replace the complete versioned production graph for one project."""
    try:
        result = get_timeline_service(http_request).update_project_production_studio(
            project_id,
            request.production_studio.model_dump(mode="json"),
        )
        return ProductionStudioStateResponse(
            production_studio=result["production_studio"],
            message=result["message"],
        )
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to update production studio state: {str(e)}")


@router.post(
    "/{project_id}/production-studio/shots/{shot_id}/video-takes",
    response_model=BaseResponse,
)
async def generate_production_studio_video_take(
    project_id: str,
    shot_id: str,
    request: ProductionStudioVideoTakeGenerationRequest,
    http_request: Request,
):
    """Animate one approved project-owned image take and persist the result."""
    try:
        details = await run_in_threadpool(
            production_studio_video_take_service.generate,
            timeline_service=get_timeline_service(http_request),
            project_id=project_id,
            shot_id=shot_id,
            request=request.model_dump(mode="json"),
        )
        return BaseResponse(message=details["message"], details=details)
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to generate Production Studio motion take: {str(e)}")


@router.post(
    "/{project_id}/production-studio/shots/{shot_id}/continuity-reviews",
    response_model=BaseResponse,
)
async def prepare_production_studio_continuity_review(
    project_id: str,
    shot_id: str,
    request: ProductionStudioContinuityReviewRequest,
    http_request: Request,
):
    """Prepare traceable continuity evidence without fabricating model scores."""
    try:
        details = await run_in_threadpool(
            production_studio_continuity_service.prepare_review,
            timeline_service=get_timeline_service(http_request),
            project_id=project_id,
            shot_id=shot_id,
            request=request.model_dump(mode="json"),
        )
        return BaseResponse(message=details["message"], details=details)
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to prepare Production Studio continuity review: {str(e)}")


@router.put(
    "/{project_id}/production-studio/shots/{shot_id}/continuity-reviews/{review_id}",
    response_model=BaseResponse,
)
async def decide_production_studio_continuity_review(
    project_id: str,
    shot_id: str,
    review_id: str,
    request: ProductionStudioContinuityDecisionRequest,
    http_request: Request,
):
    """Record the editor's authoritative continuity decision."""
    try:
        details = await run_in_threadpool(
            production_studio_continuity_service.record_decision,
            timeline_service=get_timeline_service(http_request),
            project_id=project_id,
            shot_id=shot_id,
            review_id=review_id,
            request=request.model_dump(mode="json"),
        )
        return BaseResponse(message=details["message"], details=details)
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to save Production Studio continuity decision: {str(e)}")


@router.put("/{project_id}/pronunciations", response_model=BaseResponse)
async def update_timeline_project_pronunciations(
    project_id: str,
    request: TimelinePronunciationUpdateRequest,
    http_request: Request,
):
    """Save pronunciation aliases used by future dialogue generations."""
    try:
        timeline_service = get_timeline_service(http_request)
        result = timeline_service.update_project_pronunciations(
            project_id,
            [entry.model_dump() for entry in request.entries],
        )
        return BaseResponse(message=result["message"], details=result)
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to update timeline pronunciations: {str(e)}")


@router.put("/{project_id}/dialogue-engine", response_model=BaseResponse)
async def update_timeline_project_dialogue_engine(
    project_id: str,
    request: DialogueEngineSelection,
    http_request: Request,
):
    """Choose the trusted engine used by future dialogue generations."""
    try:
        result = get_timeline_service(http_request).update_project_dialogue_engine(
            project_id,
            request.model_dump(mode="json", exclude_none=True),
        )
        return BaseResponse(message=result["message"], details=result)
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to update timeline dialogue engine: {str(e)}")


@router.get("/{project_id}/performance-direction", response_model=BaseResponse)
async def get_timeline_performance_direction(
    project_id: str,
    http_request: Request,
    track_id: Optional[str] = None,
    segment_id: Optional[str] = None,
):
    """Resolve the controls that the next generated take will use."""
    try:
        result = get_timeline_service(http_request).get_timeline_performance_direction(
            project_id,
            track_id=track_id,
            segment_id=segment_id,
        )
        return BaseResponse(message="Performance direction resolved", details=result)
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to resolve timeline performance direction: {str(e)}")


@router.put("/{project_id}/performance-direction", response_model=BaseResponse)
async def update_timeline_performance_direction(
    project_id: str,
    request: TimelinePerformanceDirectionUpdateRequest,
    http_request: Request,
):
    """Persist user or Qwen direction at project, scene, or line scope."""
    try:
        result = get_timeline_service(http_request).update_timeline_performance_direction(
            project_id=project_id,
            scope=request.scope,
            direction=request.direction.model_dump(mode="json", exclude_none=True),
            scene_id=request.scene_id,
            track_id=request.track_id,
            segment_id=request.segment_id,
        )
        return BaseResponse(message=result["message"], details=result)
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to update timeline performance direction: {str(e)}")


@router.delete("/{project_id}", response_model=BaseResponse)
async def delete_timeline_project(project_id: str, http_request: Request):
    """
    Delete a timeline project.
    
    Args:
        project_id: ID of the timeline project
        http_request: HTTP request object
        
    Returns:
        BaseResponse: Deletion result
    """
    try:
        timeline_service = get_timeline_service(http_request)
        
        # Delete the project
        result = timeline_service.delete_timeline_project(project_id)
        
        return BaseResponse(
            message=result["message"],
            details={"project_id": project_id}
        )
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to delete timeline project: {str(e)}")


@router.post("/{project_id}/tracks", response_model=TimelineTrackResponse)
async def add_track_to_project(
    project_id: str,
    request: TimelineTrackRequest,
    http_request: Request
):
    """
    Add a new track to a timeline project.
    
    Args:
        project_id: ID of the timeline project
        request: Track creation request
        http_request: HTTP request object
        
    Returns:
        TimelineTrackResponse: Created track
    """
    try:
        timeline_service = get_timeline_service(http_request)
        
        # Add track to project
        result = timeline_service.add_track_to_project(
            project_id=project_id,
            track_name=request.track_name,
            speaker_filename=request.speaker_filename,
            track_type=request.track_type.value,
        )
        
        # Get updated project data
        project_data = timeline_service.get_timeline_project(project_id)
        
        # Find the created track
        track = None
        for t in project_data["project"]["tracks"]:
            if t["track_id"] == result["track_id"]:
                track = t
                break
        
        return TimelineTrackResponse(
            track=track,
            message=result["message"]
        )
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to add track to project: {str(e)}")


@router.put("/{project_id}/tracks/{track_id}/position", response_model=TimelineProjectResponse)
async def reorder_timeline_track(
    project_id: str,
    track_id: str,
    request: TimelineTrackReorderRequest,
    http_request: Request,
):
    """Move one lane up or down without changing any clip timing."""
    try:
        timeline_service = get_timeline_service(http_request)
        result = timeline_service.reorder_track(project_id, track_id, request.direction)
        project_data = timeline_service.get_timeline_project(project_id)
        return TimelineProjectResponse(project=project_data["project"], message=result["message"])
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to reorder timeline track: {str(e)}")


@router.delete("/{project_id}/tracks/{track_id}", response_model=BaseResponse)
async def delete_timeline_track(project_id: str, track_id: str, http_request: Request):
    """Remove one lane and its placements from the timeline project."""
    try:
        timeline_service = get_timeline_service(http_request)
        result = timeline_service.delete_track(project_id, track_id)
        return BaseResponse(message=result["message"], details=result)
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to delete timeline track: {str(e)}")


@router.post("/{project_id}/ripple-shift", response_model=BaseResponse)
async def ripple_shift_timeline(
    project_id: str,
    request: TimelineRippleShiftRequest,
    http_request: Request,
):
    """Atomically move every clip ordered after one anchor clip."""
    try:
        timeline_service = get_timeline_service(http_request)
        result = timeline_service.ripple_shift_after_segment(
            project_id,
            request.anchor_track_id,
            request.anchor_segment_id,
            request.delta_seconds,
        )
        return BaseResponse(message=result["message"], details=result)
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to ripple shift timeline: {str(e)}")


@router.post("/{project_id}/tracks/{track_id}/segments", response_model=TimelineSegmentResponse)
async def add_segment_to_track(
    project_id: str,
    track_id: str,
    request: TimelineSegmentRequest,
    http_request: Request
):
    """
    Add a segment to a track in a timeline project.
    
    Args:
        project_id: ID of the timeline project
        track_id: ID of the track
        request: Segment creation request
        http_request: HTTP request object
        
    Returns:
        TimelineSegmentResponse: Created segment
    """
    try:
        print(f"DEBUG: add_segment_to_track called with project_id={project_id}, track_id={track_id}")
        print(f"DEBUG: Request data: text='{request.text}', start_time={request.start_time}, duration={request.duration}")
        
        timeline_service = get_timeline_service(http_request)
        
        # Add segment to track
        result = timeline_service.add_segment_to_track(
            project_id=project_id,
            track_id=track_id,
            text=request.text,
            start_time=request.start_time,
            duration=request.duration,
            volume=request.volume,
            segment_type=request.segment_type.value,
            audio_filename=request.audio_filename,
            asset_filename=request.asset_filename,
            asset_category=request.asset_category.value if request.asset_category else None,
            sfx_prompt=request.sfx_prompt,
            take_index=request.take_index,
            visual_filename=request.visual_filename,
            visual_placeholder=request.visual_placeholder,
            visual_media_type=request.visual_media_type.value,
            visual_motion=request.visual_motion.value,
            visual_fit=request.visual_fit.value,
            visual_scale=request.visual_scale,
            visual_position_x=request.visual_position_x,
            visual_position_y=request.visual_position_y,
            visual_transition=request.visual_transition.value,
            visual_fade_seconds=request.visual_fade_seconds,
            visual_provenance=request.visual_provenance,
            text_overlay_position=request.text_overlay_position.value,
            text_overlay_alignment=request.text_overlay_alignment.value,
            text_overlay_font_size=request.text_overlay_font_size,
            text_overlay_text_color=request.text_overlay_text_color,
            text_overlay_background_color=request.text_overlay_background_color,
            text_overlay_background_opacity=request.text_overlay_background_opacity,
            text_overlay_source_segment_id=request.text_overlay_source_segment_id,
            emotion_control_method=request.emotion_control_method.value,
            emotion_reference_filename=request.emotion_reference_filename,
            emotion_weight=request.emotion_weight,
            emotion_vectors=request.emotion_vectors,
            emotion_text=request.emotion_text,
            script_canvas_emotion_source=request.script_canvas_emotion_source,
            script_canvas_emotion_label=request.script_canvas_emotion_label,
            script_canvas_emotion_auto_detected=request.script_canvas_emotion_auto_detected,
            performance_direction=request.performance_direction.model_dump(mode="json", exclude_none=True) if request.performance_direction else None,
            use_random_sampling=request.use_random_sampling,
            locked=request.locked,
            max_text_tokens_per_segment=request.max_text_tokens_per_segment,
            do_sample=request.do_sample,
            top_p=request.top_p,
            top_k=request.top_k,
            temperature=request.temperature,
            length_penalty=request.length_penalty,
            num_beams=request.num_beams,
            repetition_penalty=request.repetition_penalty,
            max_mel_tokens=request.max_mel_tokens,
            script_canvas_chapter_id=request.script_canvas_chapter_id,
            script_canvas_scene_id=request.script_canvas_scene_id,
            script_canvas_line_id=request.script_canvas_line_id,
            script_canvas_chapter_title=request.script_canvas_chapter_title,
            script_canvas_scene_title=request.script_canvas_scene_title,
            script_canvas_chapter_index=request.script_canvas_chapter_index,
            script_canvas_scene_index=request.script_canvas_scene_index,
            script_canvas_line_index=request.script_canvas_line_index,
            script_canvas_marker_index=request.script_canvas_marker_index,
            script_canvas_marker_char_index=request.script_canvas_marker_char_index,
            script_canvas_marker_word_index=request.script_canvas_marker_word_index,
            script_canvas_marker_anchor_text=request.script_canvas_marker_anchor_text,
            script_canvas_marker_kind=request.script_canvas_marker_kind,
            script_canvas_marker_duration_mode=request.script_canvas_marker_duration_mode,
        )
        
        print(f"DEBUG: Segment created with segment_id={result['segment_id']}")
        
        # Get updated project data
        project_data = timeline_service.get_timeline_project(project_id)
        
        # Find the created segment
        segment = None
        for track in project_data["project"]["tracks"]:
            if track["track_id"] == track_id:
                for s in track["segments"]:
                    if s["segment_id"] == result["segment_id"]:
                        segment = s
                        break
                break
        
        print(f"DEBUG: Found segment in project data: {segment is not None}")
        
        return TimelineSegmentResponse(
            segment=segment,
            message=result["message"]
        )
        
    except Exception as e:
        print(f"DEBUG: Error in add_segment_to_track: {str(e)}")
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to add segment to track: {str(e)}")


@router.post("/{project_id}/align-sound-cues", response_model=BaseResponse)
async def align_timeline_sound_cues(
    project_id: str,
    request: TimelineSoundCueAlignmentRequest,
    http_request: Request
):
    """
    Align Script Canvas SFX, ambience, and music cue markers against generated dialogue audio.
    """
    try:
        timeline_service = get_timeline_service(http_request)
        result = await run_in_threadpool(
            timeline_service.align_sound_cues_to_dialogue,
            project_id=project_id,
            use_whisper=request.use_whisper,
            fallback_to_ratio=request.fallback_to_ratio,
        )
        return BaseResponse(
            message=result["message"],
            details=result,
        )
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to align timeline sound cues: {str(e)}")


@router.post("/{project_id}/captions/from-dialogue", response_model=TimelineProjectResponse)
async def create_timeline_captions_from_dialogue(
    project_id: str,
    request: TimelineCaptionGenerationRequest,
    http_request: Request,
):
    """Create editable, timed caption clips from active dialogue clips."""
    try:
        timeline_service = get_timeline_service(http_request)
        result = await run_in_threadpool(
            timeline_service.create_captions_from_dialogue,
            project_id,
            replace_generated=request.replace_generated,
        )
        return TimelineProjectResponse(
            project=result["project"],
            message=result["message"],
            details={
                "caption_track_id": result["caption_track_id"],
                "generated_caption_count": result["generated_caption_count"],
            },
        )
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to create timeline captions: {str(e)}")


@router.put("/{project_id}/tracks/{track_id}/segments/{segment_id}", response_model=TimelineSegmentResponse)
async def update_segment_timing(
    project_id: str,
    track_id: str,
    segment_id: str,
    request: TimelineSegmentUpdateRequest,
    http_request: Request
):
    """
    Update the timing of a segment in a track.
    
    Args:
        project_id: ID of the timeline project
        track_id: ID of the track
        segment_id: ID of the segment
        request: Segment timing update request
        http_request: HTTP request object
        
    Returns:
        TimelineSegmentResponse: Updated segment
    """
    try:
        timeline_service = get_timeline_service(http_request)
        
        # Update segment timing
        result = timeline_service.update_segment_timing(
            project_id=project_id,
            track_id=track_id,
            segment_id=segment_id,
            start_time=request.start_time,
            duration=request.duration,
            source_offset=request.source_offset,
        )
        
        # Get updated project data
        project_data = timeline_service.get_timeline_project(project_id)
        
        # Find the updated segment
        segment = None
        for track in project_data["project"]["tracks"]:
            if track["track_id"] == track_id:
                for s in track["segments"]:
                    if s["segment_id"] == segment_id:
                        segment = s
                        break
                break
        
        return TimelineSegmentResponse(
            segment=segment,
            message=result["message"]
        )
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to update segment timing: {str(e)}")


@router.post("/{project_id}/tracks/{track_id}/segments/bulk-timing", response_model=TimelineProjectResponse)
async def bulk_update_track_segment_timings(
    project_id: str,
    track_id: str,
    request: TimelineTrackBulkTimingRequest,
    http_request: Request,
):
    """
    Atomically resequence all segments on a track.

    This avoids temporary overlap states when the frontend needs to lay out a
    whole generated track after audio durations become known.
    """
    try:
        timeline_service = get_timeline_service(http_request)

        result = timeline_service.bulk_update_track_segment_timings(
            project_id=project_id,
            track_id=track_id,
            segment_timings=[item.model_dump() for item in request.segments],
        )

        project_data = timeline_service.get_timeline_project(project_id)

        return TimelineProjectResponse(
            project=project_data["project"],
            message=result["message"],
        )

    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to bulk update track segment timings: {str(e)}")


@router.put("/{project_id}/tracks/{track_id}/segments/{segment_id}/properties", response_model=TimelineSegmentResponse)
async def update_segment_properties(
    project_id: str,
    track_id: str,
    segment_id: str,
    request: Dict[str, Any],
    http_request: Request
):
    """
    Update the properties of a segment in a track.
    
    Args:
        project_id: ID of the timeline project
        track_id: ID of the track
        segment_id: ID of the segment
        request: Segment properties update request
        http_request: HTTP request object
        
    Returns:
        TimelineSegmentResponse: Updated segment
    """
    try:
        print(f"DEBUG: update_segment_properties called with project_id={project_id}, track_id={track_id}, segment_id={segment_id}")
        print(f"DEBUG: Request properties: {request}")
        
        timeline_service = get_timeline_service(http_request)
        
        # Update segment properties
        result = timeline_service.update_segment_properties(
            project_id=project_id,
            track_id=track_id,
            segment_id=segment_id,
            properties=request
        )
        
        # Get updated project data
        project_data = timeline_service.get_timeline_project(project_id)
        
        # Find the updated segment
        segment = None
        for track in project_data["project"]["tracks"]:
            if track["track_id"] == track_id:
                for s in track["segments"]:
                    if s["segment_id"] == segment_id:
                        segment = s
                        break
                break
        
        return TimelineSegmentResponse(
            segment=segment,
            message=result["message"]
        )
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to update segment properties: {str(e)}")


@router.post("/{project_id}/tracks/{track_id}/segments/{segment_id}/split", response_model=TimelineSegmentSplitResponse)
async def split_timeline_segment(
    project_id: str,
    track_id: str,
    segment_id: str,
    request: TimelineSegmentSplitRequest,
    http_request: Request
):
    """
    Split a segment into two timeline pieces.
    """
    try:
        timeline_service = get_timeline_service(http_request)
        result = timeline_service.split_segment(
            project_id=project_id,
            track_id=track_id,
            segment_id=segment_id,
            split_offset=request.split_offset,
            first_text=request.first_text,
            second_text=request.second_text,
        )

        return TimelineSegmentSplitResponse(
            updated_segment=result["updated_segment"],
            new_segment=result["new_segment"],
            message=result["message"],
        )
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to split segment: {str(e)}")


@router.post("/{project_id}/tracks/{track_id}/segments/{segment_id}/duplicate", response_model=TimelineSegmentDuplicateResponse)
async def duplicate_timeline_segment(
    project_id: str,
    track_id: str,
    segment_id: str,
    request: TimelineSegmentDuplicateRequest,
    http_request: Request,
):
    """Duplicate one timeline clip without regenerating its existing media."""
    try:
        timeline_service = get_timeline_service(http_request)
        result = timeline_service.duplicate_segment(
            project_id=project_id,
            track_id=track_id,
            segment_id=segment_id,
            start_time=request.start_time,
            ripple_dialogue=request.ripple_dialogue,
        )
        return TimelineSegmentDuplicateResponse(**result)
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to duplicate segment: {str(e)}")


@router.post("/{project_id}/tracks/{track_id}/segments/{segment_id}/ripple-delete", response_model=BaseResponse)
async def ripple_delete_timeline_segment(
    project_id: str,
    track_id: str,
    segment_id: str,
    http_request: Request,
):
    """Delete one clip and close its occupied time on that lane."""
    try:
        timeline_service = get_timeline_service(http_request)
        result = timeline_service.ripple_delete_segment(project_id, track_id, segment_id)
        return BaseResponse(message=result["message"], details=result)
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to ripple delete segment: {str(e)}")


@router.delete("/{project_id}/tracks/{track_id}/segments/{segment_id}", response_model=BaseResponse)
async def delete_segment_from_track(
    project_id: str,
    track_id: str,
    segment_id: str,
    http_request: Request
):
    """
    Delete a segment from a track in a timeline project.
    
    Args:
        project_id: ID of the timeline project
        track_id: ID of the track
        segment_id: ID of the segment
        http_request: HTTP request object
        
    Returns:
        BaseResponse: Deletion result
    """
    try:
        timeline_service = get_timeline_service(http_request)
        
        # Delete the segment
        result = timeline_service.delete_segment_from_track(
            project_id=project_id,
            track_id=track_id,
            segment_id=segment_id
        )
        
        return BaseResponse(
            message=result["message"],
            details={"project_id": project_id, "track_id": track_id, "segment_id": segment_id}
        )
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to delete segment from track: {str(e)}")


@router.put("/{project_id}/tracks/{source_track_id}/segments/{segment_id}/move", response_model=TimelineSegmentResponse)
async def move_segment_to_track(
    project_id: str,
    source_track_id: str,
    segment_id: str,
    request: Dict[str, Any],
    http_request: Request
):
    """
    Move a segment from one track to another.
    
    Args:
        project_id: ID of the timeline project
        source_track_id: ID of the source track
        segment_id: ID of the segment
        request: Move request containing target_track_id and optional timing data
        http_request: HTTP request object
        
    Returns:
        TimelineSegmentResponse: Moved segment
    """
    try:
        timeline_service = get_timeline_service(http_request)
        
        target_track_id = request.get('target_track_id')
        new_start_time = request.get('new_start_time')
        
        if not target_track_id:
            raise ValidationError("target_track_id is required")
        
        # Move the segment
        result = timeline_service.move_segment_to_track(
            project_id=project_id,
            source_track_id=source_track_id,
            target_track_id=target_track_id,
            segment_id=segment_id,
            new_start_time=new_start_time
        )
        
        # Get updated project data
        project_data = timeline_service.get_timeline_project(project_id)
        
        # Find the moved segment
        segment = None
        for track in project_data["project"]["tracks"]:
            if track["track_id"] == target_track_id:
                for s in track["segments"]:
                    if s["segment_id"] == segment_id:
                        segment = s
                        break
                break
        
        return TimelineSegmentResponse(
            segment=segment,
            message=result["message"]
        )
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to move segment to track: {str(e)}")


@router.put("/{project_id}/tracks/{track_id}/mute", response_model=BaseResponse)
async def toggle_track_mute(
    project_id: str,
    track_id: str,
    http_request: Request
):
    """
    Toggle mute state for a track.
    
    Args:
        project_id: ID of the timeline project
        track_id: ID of the track
        http_request: HTTP request object
        
    Returns:
        BaseResponse: Toggle result
    """
    try:
        timeline_service = get_timeline_service(http_request)
        
        # Toggle track mute
        result = timeline_service.toggle_track_mute(
            project_id=project_id,
            track_id=track_id
        )
        
        return BaseResponse(
            message=result["message"],
            details={"project_id": project_id, "track_id": track_id, "muted": result.get("muted", False)}
        )
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to toggle track mute: {str(e)}")


@router.put("/{project_id}/tracks/{track_id}/solo", response_model=BaseResponse)
async def toggle_track_solo(
    project_id: str,
    track_id: str,
    http_request: Request
):
    """
    Toggle solo state for a track.
    
    Args:
        project_id: ID of the timeline project
        track_id: ID of the track
        http_request: HTTP request object
        
    Returns:
        BaseResponse: Toggle result
    """
    try:
        timeline_service = get_timeline_service(http_request)
        
        # Toggle track solo
        result = timeline_service.toggle_track_solo(
            project_id=project_id,
            track_id=track_id
        )
        
        return BaseResponse(
            message=result["message"],
            details={"project_id": project_id, "track_id": track_id, "solo": result.get("solo", False)}
        )
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to toggle track solo: {str(e)}")


@router.put("/{project_id}/tracks/{track_id}/volume", response_model=BaseResponse)
async def update_track_volume(
    project_id: str,
    track_id: str,
    request: TimelineTrackVolumeRequest,
    http_request: Request
):
    """
    Update the playback level for a timeline track.

    Args:
        project_id: ID of the timeline project
        track_id: ID of the track
        request: Track volume payload
        http_request: HTTP request object

    Returns:
        BaseResponse: Updated track level details
    """
    try:
        timeline_service = get_timeline_service(http_request)

        result = timeline_service.update_track_volume(
            project_id=project_id,
            track_id=track_id,
            volume=request.volume
        )

        return BaseResponse(
            message=result["message"],
            details={
                "project_id": project_id,
                "track_id": track_id,
                "volume": result.get("volume", request.volume),
            }
        )

    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to update track volume: {str(e)}")


@router.post("/{project_id}/tracks/{track_id}/segments/{segment_id}/generate", response_model=TimelineSegmentResponse)
async def generate_segment_audio(
    project_id: str,
    track_id: str,
    segment_id: str,
    http_request: Request,
    generation_request: Optional[TimelineSegmentGenerationRequest] = None,
):
    """
    Generate audio for a specific segment.
    
    Args:
        project_id: ID of the timeline project
        track_id: ID of the track
        segment_id: ID of the segment
        http_request: HTTP request object
        
    Returns:
        TimelineSegmentResponse: Updated segment with audio
    """
    try:
        timeline_service = get_timeline_service(http_request)
        generation_options = generation_request.model_dump(exclude_none=True) if generation_request else {}
        dialogue_selection = generation_options.get("dialogue_engine_selection")
        generation_seed = generation_options.get("seed")
        try:
            result = timeline_service.generate_segment_audio(
                project_id=project_id,
                track_id=track_id,
                segment_id=segment_id,
                dialogue_engine_selection=dialogue_selection,
                seed=generation_seed,
            )
        except ModelNotLoadedError:
            ensure_tts_runtime(http_request.app)
            timeline_service = get_timeline_service(http_request)
            result = timeline_service.generate_segment_audio(
                project_id=project_id,
                track_id=track_id,
                segment_id=segment_id,
                dialogue_engine_selection=dialogue_selection,
                seed=generation_seed,
            )
        
        # Get updated project data
        project_data = timeline_service.get_timeline_project(project_id)
        
        # Find the updated segment
        segment = None
        for track in project_data["project"]["tracks"]:
            if track["track_id"] == track_id:
                for s in track["segments"]:
                    if s["segment_id"] == segment_id:
                        segment = s
                        break
                break
        
        return TimelineSegmentResponse(
            segment=segment,
            details={
                **(result.get("details") or {}),
                "take_id": result.get("take_id"),
                "take_count": result.get("take_count"),
                "generation_time_seconds": result.get("generation_time_seconds"),
                "generation_provenance": result.get("generation_provenance") or {},
            },
            message=result["message"]
        )
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to generate segment audio: {str(e)}")


@router.put("/{project_id}/tracks/{track_id}/segments/{segment_id}/takes/{take_id}/activate", response_model=TimelineSegmentResponse)
async def activate_timeline_take(project_id: str, track_id: str, segment_id: str, take_id: str, http_request: Request):
    """Make an existing take active without regenerating audio."""
    try:
        timeline_service = get_timeline_service(http_request)
        segment = timeline_service.activate_timeline_take(project_id, track_id, segment_id, take_id)
        return TimelineSegmentResponse(
            success=True,
            message="Take activated",
            segment=segment,
            details={"project_id": project_id, "track_id": track_id, "segment_id": segment_id, "take_id": take_id},
        )
    except Exception as exc:
        raise TimelineError(f"Failed to activate timeline take: {str(exc)}")


@router.put("/{project_id}/tracks/{track_id}/segments/{segment_id}/takes/{take_id}/rejected", response_model=TimelineSegmentResponse)
async def set_timeline_take_rejected(
    project_id: str,
    track_id: str,
    segment_id: str,
    take_id: str,
    request: TimelineTakeRejectRequest,
    http_request: Request,
):
    """Reject or restore a take without deleting its WAV."""
    try:
        timeline_service = get_timeline_service(http_request)
        segment = timeline_service.set_timeline_take_rejected(
            project_id, track_id, segment_id, take_id, request.rejected,
        )
        return TimelineSegmentResponse(
            success=True,
            message="Take rejected" if request.rejected else "Take restored",
            segment=segment,
            details={"project_id": project_id, "track_id": track_id, "segment_id": segment_id, "take_id": take_id},
        )
    except Exception as exc:
        raise TimelineError(f"Failed to update timeline take: {str(exc)}")


@router.put("/{project_id}/tracks/{track_id}/segments/{segment_id}/takes/{take_id}/locked", response_model=TimelineSegmentResponse)
async def set_timeline_take_locked(
    project_id: str,
    track_id: str,
    segment_id: str,
    take_id: str,
    request: TimelineTakeLockRequest,
    http_request: Request,
):
    """Lock or unlock exactly one take."""
    try:
        timeline_service = get_timeline_service(http_request)
        segment = timeline_service.set_timeline_take_locked(
            project_id, track_id, segment_id, take_id, request.locked,
        )
        return TimelineSegmentResponse(
            success=True,
            message="Take locked" if request.locked else "Take unlocked",
            segment=segment,
            details={"project_id": project_id, "track_id": track_id, "segment_id": segment_id, "take_id": take_id},
        )
    except Exception as exc:
        raise TimelineError(f"Failed to update timeline take lock: {str(exc)}")


@router.put("/{project_id}/tracks/{track_id}/segments/{segment_id}/takes/{take_id}/quality", response_model=TimelineSegmentResponse)
async def record_timeline_take_quality(
    project_id: str,
    track_id: str,
    segment_id: str,
    take_id: str,
    request: TimelineTakeQualityRequest,
    http_request: Request,
):
    """Attach judge evidence to the exact generated take."""
    try:
        timeline_service = get_timeline_service(http_request)
        segment = timeline_service.record_timeline_take_quality(
            project_id, track_id, segment_id, take_id, request.model_dump(),
        )
        return TimelineSegmentResponse(
            success=True,
            message="Take quality saved",
            segment=segment,
            details={"project_id": project_id, "track_id": track_id, "segment_id": segment_id, "take_id": take_id},
        )
    except Exception as exc:
        raise TimelineError(f"Failed to save timeline take quality: {str(exc)}")


@router.delete("/{project_id}/tracks/{track_id}/segments/{segment_id}/takes/{take_id}", response_model=TimelineSegmentResponse)
async def delete_timeline_take(project_id: str, track_id: str, segment_id: str, take_id: str, http_request: Request):
    """Permanently delete one unlocked saved take and its unreferenced generated WAV."""
    try:
        timeline_service = get_timeline_service(http_request)
        result = timeline_service.delete_timeline_take(project_id, track_id, segment_id, take_id)
        return TimelineSegmentResponse(
            success=True,
            message="Take permanently deleted",
            segment=result["segment"],
            details={
                "project_id": project_id,
                "track_id": track_id,
                "segment_id": segment_id,
                "take_id": take_id,
                "audio_filename": result.get("audio_filename"),
                "deleted_audio": bool(result.get("deleted_audio")),
            },
        )
    except Exception as exc:
        raise TimelineError(f"Failed to delete timeline take: {str(exc)}")


@router.get("/{project_id}/assets/audio/{filename}")
async def get_timeline_audio_file(project_id: str, filename: str, http_request: Request):
    """
    Serve audio files for timeline segments.
    
    Args:
        project_id: ID of the timeline project
        filename: Name of the audio file
        http_request: HTTP request object
        
    Returns:
        FileResponse: The audio file
    """
    try:
        timeline_service = get_timeline_service(http_request)
        safe_filename = clean_filename(filename)
        resolved_path = timeline_service.resolve_project_audio_path(project_id, safe_filename)
        if resolved_path and resolved_path.exists():
            return FileResponse(str(resolved_path), media_type="audio/wav")

        raise ValidationError(f"Audio file not found: {filename}")
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to get audio file: {str(e)}")


@router.get("/{project_id}/tracks/{track_id}/segments/{segment_id}/waveform", response_model=TimelineWaveformResponse)
async def get_timeline_segment_waveform(
    project_id: str,
    track_id: str,
    segment_id: str,
    http_request: Request,
    bars: int = 64,
):
    """
    Return a lightweight waveform preview for a generated timeline segment.
    """
    try:
        timeline_service = get_timeline_service(http_request)
        result = timeline_service.get_segment_waveform(
            project_id=project_id,
            track_id=track_id,
            segment_id=segment_id,
            bars=bars,
        )
        return TimelineWaveformResponse(**result, message="Waveform loaded successfully")
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to get segment waveform: {str(e)}")


@router.post("/{project_id}/export", response_model=TimelineExportResponse)
async def export_timeline(
    project_id: str,
    request: TimelineExportRequest,
    http_request: Request
):
    """
    Export timeline as concatenated audio.
    
    Args:
        project_id: ID of the timeline project
        request: Export request
        http_request: HTTP request object
        
    Returns:
        TimelineExportResponse: Export result
    """
    try:
        timeline_service = get_timeline_service(http_request)
        export_started_at = time.perf_counter()

        # Get project data
        project_data = timeline_service.get_timeline_project(project_id)
        project = project_data["project"]

        solo_tracks = [track for track in project["tracks"] if track.get("solo") and not track.get("muted")]
        active_tracks = solo_tracks if solo_tracks else [track for track in project["tracks"] if not track.get("muted")]

        placements = []
        for track in active_tracks:
            for segment in track["segments"]:
                audio_filename = segment.get("audio_filename")
                if not audio_filename:
                    continue

                audio_path = _resolve_timeline_export_audio_path(project_id, audio_filename)

                if not audio_path:
                    continue

                volume_metadata = _timeline_export_volume_metadata(track, segment)
                placements.append(
                    {
                        "track_id": track["track_id"],
                        "track_name": track["track_name"],
                        "segment_id": segment["segment_id"],
                        "audio_path": audio_path,
                        "start_ms": int(round(float(segment.get("start_time", 0.0) or 0.0) * 1000)),
                        "duration_ms": int(round(float(segment.get("duration", 0.0) or 0.0) * 1000)),
                        "source_offset_ms": int(round(float(segment.get("source_offset", 0.0) or 0.0) * 1000)),
                        "volume": volume_metadata["effective_volume"],
                        "track_volume": volume_metadata["track_volume"],
                        "segment_volume": volume_metadata["segment_volume"],
                        "loop_to_duration": _timeline_export_placement_should_loop(track, segment),
                    }
                )

        if not placements:
            raise ValidationError("No audio files found in timeline project")

        output_filename, output_file_path = _resolve_timeline_export_output(
            request.output_filename,
            request.format,
        )
        output_path = str(output_file_path)

        mix_result = mix_audio_files_at_positions(
            placements,
            output_path,
            output_format=request.format,
            output_bitrate_kbps=request.output_bitrate_kbps,
            total_duration_ms=int(round(float(project.get("total_duration", 0.0) or 0.0) * 1000)),
            duck_overlaps=request.duck_overlaps,
            duck_amount_db=request.duck_amount_db,
            duck_fade_ms=request.duck_fade_ms,
            normalize_segments=request.normalize_segments,
            target_level_dbfs=request.target_level_dbfs,
            peak_limit_dbfs=request.peak_limit_dbfs,
            normalize_final_mix=request.normalize_final_mix,
            trim_leading_silence=request.trim_leading_silence,
            trim_trailing_silence=request.trim_trailing_silence,
            trim_silence_threshold_dbfs=request.trim_silence_threshold_dbfs,
            trim_min_silence_len_ms=request.trim_min_silence_len_ms,
            fade_in_ms=request.fade_in_ms,
            fade_out_ms=request.fade_out_ms,
            sample_rate=request.sample_rate,
            bit_depth=request.bit_depth,
            channels=request.channels,
        )

        # Get file info
        output_file = Path(output_path)
        file_size = output_file.stat().st_size if output_file.exists() else 0
        duration_seconds = float(mix_result.get("duration_ms", 0) or 0) / 1000.0
        
        return TimelineExportResponse(
            output_filename=output_filename,
            output_path=output_path,
            file_size=file_size,
            duration=duration_seconds,
            export_time_seconds=round(time.perf_counter() - export_started_at, 3),
            message="Timeline exported successfully",
            details={
                "output_format": mix_result.get("output_format", request.format),
                "output_bitrate_kbps": mix_result.get("finishing", {}).get("output_bitrate_kbps"),
                "sample_rate": mix_result.get("finishing", {}).get("sample_rate"),
                "bit_depth": mix_result.get("finishing", {}).get("bit_depth"),
                "channels": mix_result.get("finishing", {}).get("channels"),
                "normalization": mix_result.get("normalization", {}),
                "finishing": mix_result.get("finishing", {}),
                "ducking": {
                    "duck_overlaps": request.duck_overlaps,
                    "duck_amount_db": request.duck_amount_db,
                    "duck_fade_ms": request.duck_fade_ms,
                },
            }
        )
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to export timeline: {str(e)}")


@router.get("/{project_id}/export/download")
async def download_exported_timeline(project_id: str, http_request: Request):
    """
    Download exported timeline audio.
    
    Args:
        project_id: ID of the timeline project
        http_request: HTTP request object
        
    Returns:
        FileResponse: Exported audio file
    """
    try:
        safe_project_id = clean_storage_category(project_id)
        # Try to find the exported file
        candidates = sorted(OUTPUT_DIR.glob(f"timeline_{safe_project_id}_exported.*"))
        if not candidates:
            candidates = sorted(OUTPUT_DIR.glob(f"timeline_{safe_project_id}.*"))

        for output_file in candidates:
            if output_file.is_file():
                return FileResponse(
                    path=str(output_file),
                    media_type=_guess_audio_media_type(str(output_file)),
                    filename=output_file.name
                )
        
        raise ValidationError(f"Exported timeline file not found for project: {project_id}")
        
    except Exception as e:
        if isinstance(e, IndexTTSException):
            raise
        raise TimelineError(f"Failed to download exported timeline: {str(e)}")


@router.post("/{project_id}/video-export", response_model=TimelineVideoExportResponse)
async def export_timeline_video(
    project_id: str,
    request: TimelineVideoExportRequest,
    http_request: Request,
):
    """Render visual timeline clips and the current audio arrangement as MP4."""
    try:
        timeline_service = get_timeline_service(http_request)
        project = timeline_service.get_timeline_project(project_id)["project"]
        result = await run_in_threadpool(
            timeline_video_export_service.export,
            project_id,
            project,
            request.model_dump(),
        )
        return TimelineVideoExportResponse(
            **result,
            message="Timeline video exported successfully",
            details={"download_filename": result["output_filename"]},
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise TimelineError(f"Failed to export timeline video: {str(exc)}") from exc


@router.get("/{project_id}/video-export/download")
async def download_exported_timeline_video(project_id: str, filename: str):
    """Download one completed MP4 export from the shared output directory."""
    try:
        clean_storage_category(project_id)
        safe_filename = clean_filename(filename)
        if Path(safe_filename).suffix.lower() != ".mp4":
            raise ValidationError("Only MP4 timeline exports can be downloaded here.")
        output_path = safe_child_path(OUTPUT_DIR, safe_filename)
        if not output_path.is_file():
            raise ValidationError("The exported timeline video was not found.")
        return FileResponse(
            path=str(output_path),
            media_type="video/mp4",
            filename=output_path.name,
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise TimelineError(f"Failed to download timeline video: {str(exc)}") from exc


@router.post("/{project_id}/export-package/preflight", response_model=BaseResponse)
async def preflight_timeline_export_package(
    project_id: str,
    request: TimelineExportPackageRequest,
    http_request: Request,
):
    """Validate every selected package output and source file before rendering."""
    timeline_service = get_timeline_service(http_request)
    project = timeline_service.get_timeline_project(project_id)["project"]
    details = await run_in_threadpool(
        timeline_export_package_service.preflight,
        project_id,
        project,
        request.model_dump(),
    )
    return BaseResponse(
        message="Export package is ready" if details["ready"] else "Export package needs attention",
        details=details,
    )


@router.post("/{project_id}/export-package", response_model=BaseResponse)
async def start_timeline_export_package(
    project_id: str,
    request: TimelineExportPackageRequest,
    http_request: Request,
):
    """Start a cancellable professional export-package job."""
    timeline_service = get_timeline_service(http_request)
    project = timeline_service.get_timeline_project(project_id)["project"]
    payload = request.model_dump()
    preflight = await run_in_threadpool(
        timeline_export_package_service.preflight,
        project_id,
        project,
        payload,
    )
    if not preflight["ready"]:
        raise ValidationError("Export package preflight failed", details=preflight)
    job = timeline_export_package_service.start_job(project_id, project, payload)
    return BaseResponse(message="Export package started", details={"job": job, "preflight": preflight})


@router.get("/{project_id}/export-package/jobs/{job_id}", response_model=BaseResponse)
async def get_timeline_export_package_job(project_id: str, job_id: str):
    """Return package progress, completion summary, or failed-file details."""
    try:
        job = timeline_export_package_service.get_job(job_id)
    except KeyError as exc:
        raise ValidationError("Export package job was not found", details={"job_id": job_id}) from exc
    if str(job.get("project_id")) != str(project_id):
        raise ValidationError("Export package job does not belong to this project")
    return BaseResponse(message=str(job.get("stage") or "Export package status"), details={"job": job})


@router.post("/{project_id}/export-package/jobs/{job_id}/cancel", response_model=BaseResponse)
async def cancel_timeline_export_package_job(project_id: str, job_id: str):
    """Request cancellation at the next safe package boundary."""
    try:
        job = timeline_export_package_service.get_job(job_id)
        if str(job.get("project_id")) != str(project_id):
            raise ValidationError("Export package job does not belong to this project")
        job = timeline_export_package_service.cancel_job(job_id)
    except KeyError as exc:
        raise ValidationError("Export package job was not found", details={"job_id": job_id}) from exc
    return BaseResponse(message="Export package cancellation requested", details={"job": job})


@router.get("/{project_id}/export-package/jobs/{job_id}/download")
async def download_timeline_export_package(project_id: str, job_id: str):
    """Download a complete package, or a clearly marked partial package after failures."""
    try:
        path = timeline_export_package_service.resolve_zip(job_id, project_id)
    except (KeyError, FileNotFoundError) as exc:
        raise ValidationError("Export package ZIP is not available", details={"job_id": job_id}) from exc
    return FileResponse(path=str(path), media_type="application/zip", filename=path.name)


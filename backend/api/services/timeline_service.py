"""
Timeline Service for Draft to Take API.
Handles timeline-based TTS generation with precise timing and multi-track support.
"""

import uuid
import time
import json
import copy
from pathlib import PureWindowsPath
from typing import Dict, Any, List, Optional


from ..exceptions import TimelineError, ValidationError
from ..core.app_paths import (
    SPEAKERS_DIR,
    TIMELINE_PROJECTS_DIR,
    VISUAL_ASSETS_DIR,
    VISUAL_IMPORTS_DIR,
    VIDEO_ASSETS_DIR,
)
from ..core.path_security import clean_filename, safe_child_path
from ..models import (
    ProductionStudioState,
    TimelineProject, TimelineTrack, TimelineSegment,
    TimelineProjectRequest, TimelineTrackRequest, TimelineSegmentRequest,
    TimelineMediaType,
)
from .timeline_audio_mixin import TimelineAudioMixin
from .timeline_emotion_mixin import TimelineEmotionMixin
from .timeline_performance_direction_mixin import TimelinePerformanceDirectionMixin
from .timeline_track_segment_mixin import TimelineTrackSegmentMixin
from .timeline_take_history_mixin import TimelineTakeHistoryMixin


def normalize_timeline_media_type(value: Any, fallback: TimelineMediaType = TimelineMediaType.DIALOGUE) -> TimelineMediaType:
    if isinstance(value, TimelineMediaType):
        return value
    try:
        return TimelineMediaType(str(value or fallback.value))
    except ValueError:
        return fallback


class TimelineService(
    TimelineAudioMixin,
    TimelineTrackSegmentMixin,
    TimelineTakeHistoryMixin,
    TimelinePerformanceDirectionMixin,
    TimelineEmotionMixin,
):
    """Service for handling timeline-based TTS operations."""

    TIMELINE_TIME_PRECISION = 3
    TIMELINE_OVERLAP_EPSILON = 1e-6
    TIMELINE_DEFAULT_TRACK_VOLUMES = {
        TimelineMediaType.DIALOGUE: 1.0,
        TimelineMediaType.SFX: 0.55,
        TimelineMediaType.AMBIENCE: 0.38,
        TimelineMediaType.MUSIC: 0.28,
        TimelineMediaType.VISUAL: 1.0,
        TimelineMediaType.TITLE: 1.0,
        TimelineMediaType.CAPTION: 1.0,
    }

    def __init__(self, tts_service=None, conversation_service=None, emotion_service=None):
        """
        Initialize timeline service.

        Args:
            tts_service: TTSService instance for audio generation
            conversation_service: ConversationService instance for conversation integration
            emotion_service: EmotionService instance for emotion manipulation
        """
        self.tts_service = tts_service
        self.conversation_service = conversation_service
        self.emotion_service = emotion_service
        self.active_projects: Dict[str, Dict[str, Any]] = {}

        # Create timeline directory for storing project data
        self.timeline_dir = TIMELINE_PROJECTS_DIR
        self.timeline_dir.mkdir(parents=True, exist_ok=True)

    def _normalize_timeline_seconds(self, value: float) -> float:
        """Round timeline values so adjacent segments do not false-overlap."""
        return round(float(value or 0.0), self.TIMELINE_TIME_PRECISION)

    def _segments_overlap(
        self,
        start_time: float,
        duration: float,
        other_start_time: float,
        other_duration: float,
    ) -> bool:
        start = self._normalize_timeline_seconds(start_time)
        end = self._normalize_timeline_seconds(start + max(0.0, float(duration or 0.0)))
        other_start = self._normalize_timeline_seconds(other_start_time)
        other_end = self._normalize_timeline_seconds(other_start + max(0.0, float(other_duration or 0.0)))
        return (
            start < other_end - self.TIMELINE_OVERLAP_EPSILON
            and end > other_start + self.TIMELINE_OVERLAP_EPSILON
        )

    def create_timeline_project(
        self,
        project_name: str,
        description: Optional[str] = None,
        conversation_id: Optional[str] = None,
        pronunciation_entries: Optional[List[Dict[str, Any]]] = None,
        performance_direction: Optional[Dict[str, Any]] = None,
        scene_performance_directions: Optional[Dict[str, Dict[str, Any]]] = None,
        production_language: str = "en",
        dialogue_engine_selection: Optional[Dict[str, Any]] = None,
        production_studio: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Create a new timeline project.

        Args:
            project_name: Name of the timeline project
            description: Optional project description
            conversation_id: Optional conversation ID to link with

        Returns:
            Dict: Created project information
        """
        if not project_name or not project_name.strip():
            raise ValidationError("Project name cannot be empty")

        # Generate unique project ID
        project_id = str(uuid.uuid4())

        # Initialize project
        project = TimelineProject(
            project_id=project_id,
            project_name=project_name.strip(),
            description=description,
            conversation_id=conversation_id,
            tracks=[],
            total_duration=0.0,
            production_language=production_language,
            dialogue_engine_selection=dialogue_engine_selection or {"provider_id": "indextts2"},
            pronunciation_entries=pronunciation_entries or [],
            performance_direction=performance_direction,
            scene_performance_directions=scene_performance_directions or {},
            production_studio=production_studio or {},
            created_at=time.strftime("%Y-%m-%d %H:%M:%S"),
            updated_at=time.strftime("%Y-%m-%d %H:%M:%S")
        )

        # Store project in memory
        self.active_projects[project_id] = {
            "project": project.model_dump(),
            "status": "created",
            "created_at": time.time(),
            "updated_at": time.time()
        }

        # If conversation ID is provided, import conversation data
        if conversation_id and self.conversation_service:
            self._import_conversation_to_timeline(project_id, conversation_id)

        # Save project to file
        self._save_project_to_file(project_id)

        print(f"DEBUG: TimelineService - Created timeline project {project_id}: {project_name}")

        return {
            "project_id": project_id,
            "project_name": project_name,
            "status": "created",
            "message": "Timeline project created successfully"
        }

    def update_project_pronunciations(
        self,
        project_id: str,
        entries: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        """Persist project aliases without changing the authored segment text."""
        if project_id not in self.active_projects:
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        from .pronunciation_dictionary_service import normalize_pronunciation_entries

        normalized = normalize_pronunciation_entries(entries, scope="project")
        project_data = self.active_projects[project_id]
        project_data["project"]["pronunciation_entries"] = normalized
        project_data["project"]["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        project_data["updated_at"] = time.time()
        self._save_project_to_file(project_id)
        return {
            "project_id": project_id,
            "entries": copy.deepcopy(normalized),
            "message": f"Saved {len(normalized)} project pronunciation rules",
        }

    def update_project_dialogue_engine(
        self,
        project_id: str,
        selection: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Persist the engine used by future takes without changing existing audio."""
        if project_id not in self.active_projects:
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        from .dialogue_engine_policy import get_dialogue_engine_policy, normalize_dialogue_selection

        normalized = normalize_dialogue_selection(selection)
        if normalized["provider_id"] == "compatible-local":
            if not normalized["base_url"] or not normalized["model"]:
                raise ValidationError("Compatible local dialogue needs a service URL and model identifier.")
        policy = get_dialogue_engine_policy(normalized)
        project_data = self.active_projects[project_id]
        project_data["project"]["dialogue_engine_selection"] = normalized
        project_data["project"]["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        project_data["updated_at"] = time.time()
        self._save_project_to_file(project_id)
        return {
            "project_id": project_id,
            "dialogue_engine_selection": copy.deepcopy(normalized),
            "provider": policy.as_dict(),
            "message": f"Future dialogue takes will use {policy.label}",
        }

    def get_timeline_project(self, project_id: str) -> Dict[str, Any]:
        """
        Get timeline project information.

        Args:
            project_id: ID of the timeline project

        Returns:
            Dict: Project information
        """
        if project_id not in self.active_projects:
            # Try to load from file
            if self._load_project_from_file(project_id):
                return self.get_timeline_project(project_id)
            else:
                raise ValidationError(f"Timeline project not found: {project_id}")

        project_data = self.active_projects[project_id]
        self._normalize_project_payload(project_data)

        # Update total duration
        project = project_data["project"]
        total_duration = self._calculate_total_duration(project["tracks"])
        project["total_duration"] = total_duration

        return {
            "project": project,
            "status": project_data["status"],
            "created_at": project_data["created_at"],
            "updated_at": project_data["updated_at"]
        }

    def get_project_production_studio(self, project_id: str) -> Dict[str, Any]:
        """Return the versioned production state embedded in the timeline project."""
        project = self.get_timeline_project(project_id)["project"]
        state = ProductionStudioState.model_validate(project.get("production_studio") or {})
        return {
            "project_id": project_id,
            "production_studio": state.model_dump(mode="json"),
            "message": "Production studio state retrieved successfully",
        }

    def update_project_production_studio(
        self,
        project_id: str,
        production_studio: Dict[str, Any],
    ) -> Dict[str, Any]:
        """Replace project production state after validating its complete reference graph."""
        if project_id not in self.active_projects:
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        validated_state = ProductionStudioState.model_validate(production_studio).model_dump(mode="json")
        project_data = self.active_projects[project_id]
        project_data["project"]["production_studio"] = validated_state
        project_data["project"]["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        project_data["updated_at"] = time.time()
        self._save_project_to_file(project_id)
        return {
            "project_id": project_id,
            "production_studio": copy.deepcopy(validated_state),
            "message": "Production studio state saved successfully",
        }

    def restore_timeline_project_snapshot(
        self,
        project_id: str,
        project_snapshot: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        Restore a complete timeline project snapshot for undo/redo.

        This intentionally restores timeline arrangement/metadata only. It
        preserves existing audio filename references from the snapshot but never
        regenerates, deletes, or rewrites audio files.
        """
        if not isinstance(project_snapshot, dict):
            raise ValidationError("Timeline restore snapshot must be an object")

        snapshot_project_id = str(project_snapshot.get("project_id") or "").strip()
        if not snapshot_project_id:
            raise ValidationError("Timeline restore snapshot is missing project_id")
        if snapshot_project_id != project_id:
            raise ValidationError("Timeline restore snapshot project_id does not match the target project")

        if project_id not in self.active_projects:
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        validated_project = TimelineProject.model_validate(project_snapshot).model_dump()
        normalization_wrapper = {"project": validated_project}
        self._normalize_project_payload(normalization_wrapper)
        validated_project = normalization_wrapper["project"]
        self._validate_timeline_snapshot_structure(validated_project)
        validated_project["total_duration"] = self._calculate_total_duration(validated_project.get("tracks", []))
        validated_project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

        existing = self.active_projects.get(project_id, {})
        self.active_projects[project_id] = {
            "project": validated_project,
            "status": existing.get("status", "restored"),
            "created_at": existing.get("created_at", time.time()),
            "updated_at": time.time(),
        }
        self._save_project_to_file(project_id)

        return {
            "project_id": project_id,
            "project": copy.deepcopy(validated_project),
            "message": "Timeline project snapshot restored successfully",
        }

    def _validate_timeline_snapshot_structure(self, project: Dict[str, Any]) -> None:
        """Validate ids and references before accepting a restored timeline snapshot."""
        seen_track_ids = set()
        seen_segment_ids = set()

        for track in project.get("tracks", []):
            track_id = str(track.get("track_id") or "").strip()
            if not track_id:
                raise ValidationError("Timeline restore snapshot contains a track without an id")
            if track_id in seen_track_ids:
                raise ValidationError(f"Timeline restore snapshot contains duplicate track id: {track_id}")
            seen_track_ids.add(track_id)

            self._validate_timeline_snapshot_reference(track.get("speaker_filename"), "speaker filename")

            for segment in track.get("segments", []):
                segment_id = str(segment.get("segment_id") or "").strip()
                if not segment_id:
                    raise ValidationError("Timeline restore snapshot contains a segment without an id")
                if segment_id in seen_segment_ids:
                    raise ValidationError(f"Timeline restore snapshot contains duplicate segment id: {segment_id}")
                seen_segment_ids.add(segment_id)
                self._validate_timeline_snapshot_reference(segment.get("audio_filename"), "audio filename")
                self._validate_timeline_snapshot_reference(segment.get("asset_filename"), "asset filename")
                self._validate_timeline_snapshot_reference(segment.get("emotion_reference_filename"), "emotion reference filename")
                for take in segment.get("takes", []):
                    self._validate_timeline_snapshot_reference(take.get("audio_filename"), "take audio filename")

            track["segments"] = sorted(
                track.get("segments", []),
                key=lambda item: (float(item.get("start_time", 0.0) or 0.0), str(item.get("segment_id") or "")),
            )

    def _validate_timeline_snapshot_reference(self, value: Any, label: str) -> None:
        """Reject absolute paths and traversal in filename-like restore metadata."""
        if value is None:
            return

        text = str(value)
        if "\x00" in text:
            raise ValidationError(f"Timeline restore snapshot contains an invalid {label}")
        normalized = text.replace("\\", "/")
        if normalized.startswith("/") or PureWindowsPath(text).is_absolute() or (len(normalized) >= 2 and normalized[1] == ":"):
            raise ValidationError(f"Timeline restore snapshot contains an unsafe {label}")
        parts = [part for part in normalized.split("/") if part]
        if ".." in parts:
            raise ValidationError(f"Timeline restore snapshot contains an unsafe {label}")

    def add_track_to_project(
        self,
        project_id: str,
        track_name: str,
        speaker_filename: Optional[str] = None,
        track_type: str = TimelineMediaType.DIALOGUE.value,
    ) -> Dict[str, Any]:
        """
        Add a new track to a timeline project.

        Args:
            project_id: ID of the timeline project
            track_name: Name of the track
            speaker_filename: Speaker audio filename for this track

        Returns:
            Dict: Created track information
        """
        if project_id not in self.active_projects:
            # Try to load from file
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        if not track_name or not track_name.strip():
            raise ValidationError("Track name cannot be empty")

        normalized_track_type = normalize_timeline_media_type(track_type, TimelineMediaType.DIALOGUE)
        speaker_filename = (speaker_filename or "").strip()

        if normalized_track_type == TimelineMediaType.DIALOGUE:
            if not speaker_filename:
                raise ValidationError("Speaker filename is required for dialogue tracks")

            # Validate speaker file exists
            speaker_path = SPEAKERS_DIR / speaker_filename
            print(f"DEBUG: TimelineService.add_track_to_project - Checking speaker path: {speaker_path}")
            if not speaker_path.exists():
                raise ValidationError(f"Speaker file not found: {speaker_filename}")

        project_data = self.active_projects[project_id]
        project = project_data["project"]

        # Generate unique track ID
        track_id = str(uuid.uuid4())

        # Create new track
        track = TimelineTrack(
            track_id=track_id,
            track_name=track_name.strip(),
            track_type=normalized_track_type,
            speaker_filename=speaker_filename,
            segments=[],
            volume=self.TIMELINE_DEFAULT_TRACK_VOLUMES.get(normalized_track_type, 1.0),
            muted=False,
            solo=False
        )

        # Add track to project
        project["tracks"].append(track.model_dump())
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

        # Save project to file
        self._save_project_to_file(project_id)

        print(f"DEBUG: TimelineService - Added track {track_id} to project {project_id}")

        return {
            "track_id": track_id,
            "track_name": track_name,
            "track_type": normalized_track_type.value,
            "project_id": project_id,
            "message": "Track added successfully"
        }

    def add_segment_to_track(
        self,
        project_id: str,
        track_id: str,
        text: str,
        start_time: float,
        duration: float,
        volume: float = 1.0,
        segment_type: str = TimelineMediaType.DIALOGUE.value,
        audio_filename: Optional[str] = None,
        asset_filename: Optional[str] = None,
        asset_category: Optional[str] = None,
        sfx_prompt: Optional[str] = None,
        take_index: Optional[int] = None,
        visual_filename: Optional[str] = None,
        visual_placeholder: bool = False,
        visual_media_type: str = "image",
        visual_motion: str = "static",
        visual_fit: str = "cover",
        visual_scale: float = 1.0,
        visual_position_x: float = 0.5,
        visual_position_y: float = 0.5,
        visual_transition: str = "crossfade",
        visual_fade_seconds: float = 0.35,
        visual_provenance: Optional[Dict[str, Any]] = None,
        text_overlay_position: str = "bottom",
        text_overlay_alignment: str = "center",
        text_overlay_font_size: int = 48,
        text_overlay_text_color: str = "#FFFFFF",
        text_overlay_background_color: str = "#000000",
        text_overlay_background_opacity: float = 0.65,
        text_overlay_source_segment_id: Optional[str] = None,
        emotion_control_method: str = "from_speaker",
        emotion_reference_filename: Optional[str] = None,
        emotion_weight: float = 1.0,
        emotion_vectors: List[float] = None,
        emotion_text: Optional[str] = None,
        script_canvas_emotion_source: Optional[str] = None,
        script_canvas_emotion_label: Optional[str] = None,
        script_canvas_emotion_auto_detected: Optional[bool] = None,
        performance_direction: Optional[Dict[str, Any]] = None,
        use_random_sampling: bool = False,
        locked: bool = False,
        script_canvas_marker_index: Optional[int] = None,
        script_canvas_marker_char_index: Optional[int] = None,
        script_canvas_marker_word_index: Optional[int] = None,
        script_canvas_marker_anchor_text: Optional[str] = None,
        script_canvas_marker_kind: Optional[str] = None,
        script_canvas_marker_duration_mode: Optional[str] = None,
        **generation_params
    ) -> Dict[str, Any]:
        """
        Add a segment to a track in a timeline project.

        Args:
            project_id: ID of the timeline project
            track_id: ID of the track
            text: Text to synthesize
            start_time: Start time in seconds
            duration: Duration in seconds
            emotion_control_method: Emotion control method
            emotion_reference_filename: Emotion reference audio filename
            emotion_weight: Emotion weight
            emotion_vectors: Emotion vector components
            emotion_text: Emotion description text
            use_random_sampling: Whether to use random sampling
            **generation_params: Additional TTS generation parameters

        Returns:
            Dict: Created segment information
        """
        print(f"DEBUG: TimelineService.add_segment_to_track called with project_id={project_id}, track_id={track_id}")
        print(f"DEBUG: Segment data: text='{text}', start_time={start_time}, duration={duration}")

        if project_id not in self.active_projects:
            # Try to load from file
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        if not text or not text.strip():
            raise ValidationError("Text cannot be empty")

        if start_time < 0:
            raise ValidationError("Start time must be non-negative")

        if duration <= 0:
            raise ValidationError("Duration must be positive")

        start_time = self._normalize_timeline_seconds(start_time)
        duration = self._normalize_timeline_seconds(duration)
        try:
            volume = float(volume)
        except (TypeError, ValueError):
            raise ValidationError("Segment volume must be a number")
        if volume < 0 or volume > 2:
            raise ValidationError("Segment volume must be between 0 and 2")

        project_data = self.active_projects[project_id]
        project = project_data["project"]

        print(f"DEBUG: Project has {len(project['tracks'])} tracks")

        # Find the track
        track = None
        for t in project["tracks"]:
            if t["track_id"] == track_id:
                track = t
                break

        if not track:
            raise ValidationError(f"Track not found: {track_id}")

        print(f"DEBUG: Found track: {track['track_name']} with {len(track.get('segments', []))} existing segments")
        normalized_segment_type = normalize_timeline_media_type(
            segment_type or track.get("track_type") or TimelineMediaType.DIALOGUE.value,
            TimelineMediaType.DIALOGUE,
        )
        normalized_asset_category = normalize_timeline_media_type(
            asset_category or normalized_segment_type.value,
            normalized_segment_type,
        )

        if normalized_segment_type == TimelineMediaType.VISUAL:
            visual_placeholder = bool(visual_placeholder)
            if not visual_filename and not visual_placeholder:
                raise ValidationError("Choose a generated or imported visual before adding a shot")
            visual_media_type = str(visual_media_type or "image").strip().lower()
            if visual_media_type not in {"image", "video"}:
                raise ValidationError("Visual media type must be image or video")
            if visual_filename:
                visual_filename = clean_filename(str(visual_filename).strip())
                visual_placeholder = False
                visual_roots = (
                    (VIDEO_ASSETS_DIR,)
                    if visual_media_type == "video"
                    else (VISUAL_ASSETS_DIR, VISUAL_IMPORTS_DIR)
                )
                visual_path = next(
                    (
                        safe_child_path(root, visual_filename)
                        for root in visual_roots
                        if safe_child_path(root, visual_filename).is_file()
                    ),
                    None,
                )
                if visual_path is None:
                    raise ValidationError(
                        f"Visual asset not found: {visual_filename}. Refresh the Visual Storyboard and choose it again."
                    )

        # Dialogue tracks behave like a sequenced script. Sound-design tracks
        # are overlay beds and hits, so they must be allowed to overlap.
        if normalized_segment_type == TimelineMediaType.DIALOGUE:
            for segment in track["segments"]:
                if self._segments_overlap(
                    start_time,
                    duration,
                    segment["start_time"],
                    segment["duration"],
                ):
                    raise ValidationError(f"Segment overlaps with existing segment at {segment['start_time']}")

        # Generate unique segment ID
        segment_id = str(uuid.uuid4())

        # Create new segment
        segment = TimelineSegment(
            segment_id=segment_id,
            text=text.strip(),
            speaker_filename=track.get("speaker_filename", ""),
            segment_type=normalized_segment_type,
            start_time=start_time,
            duration=duration,
            volume=volume,
            audio_filename=audio_filename,
            asset_filename=asset_filename,
            asset_category=normalized_asset_category if normalized_segment_type != TimelineMediaType.DIALOGUE else None,
            sfx_prompt=sfx_prompt,
            take_index=take_index,
            visual_filename=visual_filename,
            visual_placeholder=visual_placeholder,
            visual_media_type=visual_media_type,
            visual_motion=visual_motion,
            visual_fit=visual_fit,
            visual_scale=visual_scale,
            visual_position_x=visual_position_x,
            visual_position_y=visual_position_y,
            visual_transition=visual_transition,
            visual_fade_seconds=visual_fade_seconds,
            visual_provenance=visual_provenance or {},
            text_overlay_position=text_overlay_position,
            text_overlay_alignment=text_overlay_alignment,
            text_overlay_font_size=text_overlay_font_size,
            text_overlay_text_color=text_overlay_text_color,
            text_overlay_background_color=text_overlay_background_color,
            text_overlay_background_opacity=text_overlay_background_opacity,
            text_overlay_source_segment_id=text_overlay_source_segment_id,
            emotion_control_method=emotion_control_method,
            emotion_reference_filename=emotion_reference_filename,
            emotion_weight=emotion_weight,
            emotion_vectors=emotion_vectors or [],
            emotion_text=emotion_text,
            script_canvas_emotion_source=script_canvas_emotion_source,
            script_canvas_emotion_label=script_canvas_emotion_label,
            script_canvas_emotion_auto_detected=script_canvas_emotion_auto_detected,
            performance_direction=performance_direction,
            use_random_sampling=use_random_sampling,
            locked=locked,
            script_canvas_marker_index=script_canvas_marker_index,
            script_canvas_marker_char_index=script_canvas_marker_char_index,
            script_canvas_marker_word_index=script_canvas_marker_word_index,
            script_canvas_marker_anchor_text=script_canvas_marker_anchor_text,
            script_canvas_marker_kind=script_canvas_marker_kind,
            script_canvas_marker_duration_mode=script_canvas_marker_duration_mode,
            **generation_params
        )

        # Add segment to track
        track["segments"].append(segment.model_dump())

        print(f"DEBUG: Added segment to track, new segment count: {len(track['segments'])}")

        # Sort segments by start time
        track["segments"].sort(key=lambda x: x["start_time"])

        # Update project duration
        project["total_duration"] = self._calculate_total_duration(project["tracks"])
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

        # Save project to file
        self._save_project_to_file(project_id)

        print(f"DEBUG: TimelineService - Added segment {segment_id} to track {track_id}")

        return {
            "segment_id": segment_id,
            "track_id": track_id,
            "project_id": project_id,
            "start_time": start_time,
            "duration": duration,
            "message": "Segment added successfully"
        }

    def create_captions_from_dialogue(
        self,
        project_id: str,
        *,
        replace_generated: bool = True,
    ) -> Dict[str, Any]:
        """Mirror the active dialogue arrangement into one editable caption track."""
        if project_id not in self.active_projects and not self._load_project_from_file(project_id):
            raise ValidationError(f"Timeline project not found: {project_id}")

        project_data = self.active_projects[project_id]
        project = project_data["project"]
        tracks = project.get("tracks") or []
        active_tracks = [track for track in tracks if not track.get("muted")]
        solo_tracks = [track for track in active_tracks if track.get("solo")]
        if solo_tracks:
            active_tracks = solo_tracks
        dialogue_tracks = [
            track for track in active_tracks
            if normalize_timeline_media_type(track.get("track_type")) == TimelineMediaType.DIALOGUE
        ]

        dialogue_segments = sorted(
            (
                (track, segment)
                for track in dialogue_tracks
                for segment in track.get("segments") or []
                if str(segment.get("text") or "").strip()
            ),
            key=lambda entry: (
                float(entry[1].get("start_time", 0.0) or 0.0),
                str(entry[0].get("track_id") or ""),
                str(entry[1].get("segment_id") or ""),
            ),
        )
        if not dialogue_segments:
            raise ValidationError("Add dialogue clips before creating captions")

        caption_track = next(
            (
                track for track in tracks
                if normalize_timeline_media_type(track.get("track_type")) == TimelineMediaType.CAPTION
            ),
            None,
        )
        if caption_track is None:
            caption_track = TimelineTrack(
                track_id=str(uuid.uuid4()),
                track_name="Captions",
                track_type=TimelineMediaType.CAPTION,
                speaker_filename="",
                segments=[],
                volume=1.0,
                muted=False,
                solo=False,
            ).model_dump()
            tracks.append(caption_track)

        existing_segments = list(caption_track.get("segments") or [])
        if replace_generated:
            existing_segments = [
                segment for segment in existing_segments
                if not str(segment.get("text_overlay_source_segment_id") or "").strip()
            ]
        existing_source_ids = {
            str(segment.get("text_overlay_source_segment_id") or "").strip()
            for segment in existing_segments
        }

        generated_count = 0
        for _track, source in dialogue_segments:
            source_id = str(source.get("segment_id") or "").strip()
            if source_id and source_id in existing_source_ids:
                continue
            caption = TimelineSegment(
                segment_id=str(uuid.uuid4()),
                text=str(source.get("text") or "").strip(),
                speaker_filename="",
                segment_type=TimelineMediaType.CAPTION,
                start_time=max(0.0, float(source.get("start_time", 0.0) or 0.0)),
                duration=max(0.1, float(source.get("duration", 0.0) or 0.0)),
                volume=1.0,
                asset_category=None,
                text_overlay_position="bottom",
                text_overlay_alignment="center",
                text_overlay_font_size=44,
                text_overlay_text_color="#FFFFFF",
                text_overlay_background_color="#000000",
                text_overlay_background_opacity=0.65,
                text_overlay_source_segment_id=source_id or None,
                script_canvas_chapter_id=source.get("script_canvas_chapter_id"),
                script_canvas_scene_id=source.get("script_canvas_scene_id"),
                script_canvas_line_id=source.get("script_canvas_line_id"),
                script_canvas_chapter_title=source.get("script_canvas_chapter_title"),
                script_canvas_scene_title=source.get("script_canvas_scene_title"),
                script_canvas_chapter_index=source.get("script_canvas_chapter_index"),
                script_canvas_scene_index=source.get("script_canvas_scene_index"),
                script_canvas_line_index=source.get("script_canvas_line_index"),
            ).model_dump()
            existing_segments.append(caption)
            generated_count += 1

        caption_track["segments"] = sorted(
            existing_segments,
            key=lambda segment: float(segment.get("start_time", 0.0) or 0.0),
        )
        project["total_duration"] = self._calculate_total_duration(tracks)
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        self._save_project_to_file(project_id)
        return {
            "project": project,
            "caption_track_id": caption_track["track_id"],
            "generated_caption_count": generated_count,
            "message": f"Created {generated_count} timed caption clip{'s' if generated_count != 1 else ''}",
        }

    def update_segment_timing(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        start_time: float,
        duration: float,
        source_offset: Optional[float] = None,
    ) -> Dict[str, Any]:
        """
        Update the timing of a segment in a track.

        Args:
            project_id: ID of the timeline project
            track_id: ID of the track
            segment_id: ID of the segment
            start_time: New start time in seconds
            duration: New duration in seconds
            source_offset: Optional in-point offset into the source audio

        Returns:
            Dict: Updated segment information
        """
        if project_id not in self.active_projects:
            # Try to load from file
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        if start_time < 0:
            raise ValidationError("Start time must be non-negative")

        if duration <= 0:
            raise ValidationError("Duration must be positive")

        if source_offset is not None and source_offset < 0:
            raise ValidationError("Source offset must be non-negative")

        start_time = self._normalize_timeline_seconds(start_time)
        duration = self._normalize_timeline_seconds(duration)
        if source_offset is not None:
            source_offset = self._normalize_timeline_seconds(source_offset)

        project_data = self.active_projects[project_id]
        project = project_data["project"]

        # Find the track
        track = None
        for t in project["tracks"]:
            if t["track_id"] == track_id:
                track = t
                break

        if not track:
            raise ValidationError(f"Track not found: {track_id}")

        # Find the segment
        segment = None
        for s in track["segments"]:
            if s["segment_id"] == segment_id:
                segment = s
                break

        if not segment:
            raise ValidationError(f"Segment not found: {segment_id}")

        segment_media_type = normalize_timeline_media_type(
            segment.get("segment_type") or track.get("track_type") or TimelineMediaType.DIALOGUE.value,
            TimelineMediaType.DIALOGUE,
        )
        if segment_media_type == TimelineMediaType.DIALOGUE:
            for s in track["segments"]:
                if s["segment_id"] != segment_id:
                    if self._segments_overlap(
                        start_time,
                        duration,
                        s["start_time"],
                        s["duration"],
                    ):
                        raise ValidationError(f"Segment overlaps with existing segment at {s['start_time']}")

        # Update segment timing
        segment["start_time"] = start_time
        segment["duration"] = duration
        segment["source_offset"] = max(
            0.0,
            float(segment.get("source_offset", 0.0) if source_offset is None else source_offset),
        )

        # Sort segments by start time
        track["segments"].sort(key=lambda x: x["start_time"])

        # Update project duration
        project["total_duration"] = self._calculate_total_duration(project["tracks"])
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

        # Save project to file
        self._save_project_to_file(project_id)

        print(f"DEBUG: TimelineService - Updated timing for segment {segment_id}")

        return {
            "segment_id": segment_id,
            "track_id": track_id,
            "project_id": project_id,
            "start_time": start_time,
            "duration": duration,
            "message": "Segment timing updated successfully"
        }

    def bulk_update_track_segment_timings(
        self,
        project_id: str,
        track_id: str,
        segment_timings: List[Dict[str, Any]],
    ) -> Dict[str, Any]:
        """
        Atomically update the start times for all segments on a track.

        This is used when the frontend needs to resequence a whole track without
        stepping through temporary overlapping states one segment at a time.
        """
        if project_id not in self.active_projects:
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        if not isinstance(segment_timings, list) or not segment_timings:
            raise ValidationError("At least one segment timing update is required")

        project_data = self.active_projects[project_id]
        project = project_data["project"]

        track = None
        for candidate in project["tracks"]:
            if candidate["track_id"] == track_id:
                track = candidate
                break

        if not track:
            raise ValidationError(f"Track not found: {track_id}")

        existing_segments = track.get("segments", [])
        if not existing_segments:
            raise ValidationError("Track does not contain any segments")

        existing_segment_ids = {segment["segment_id"] for segment in existing_segments}
        requested_segment_ids = {
            str(item.get("segment_id", "")).strip()
            for item in segment_timings
            if str(item.get("segment_id", "")).strip()
        }

        if requested_segment_ids != existing_segment_ids:
            raise ValidationError("Bulk timing update must include every segment on the track")

        start_times_by_id: Dict[str, float] = {}
        for item in segment_timings:
            segment_id = str(item.get("segment_id", "")).strip()
            start_time = self._normalize_timeline_seconds(item.get("start_time", 0.0) or 0.0)
            if start_time < 0:
                raise ValidationError("Start time must be non-negative")
            if segment_id in start_times_by_id:
                raise ValidationError(f"Duplicate segment timing update for {segment_id}")
            start_times_by_id[segment_id] = start_time

        updated_segments = []
        for segment in existing_segments:
            segment_copy = dict(segment)
            segment_copy["start_time"] = start_times_by_id[segment["segment_id"]]
            updated_segments.append(segment_copy)

        updated_segments.sort(key=lambda item: (float(item["start_time"]), item["segment_id"]))

        track_media_type = normalize_timeline_media_type(
            track.get("track_type") or TimelineMediaType.DIALOGUE.value,
            TimelineMediaType.DIALOGUE,
        )
        if track_media_type == TimelineMediaType.DIALOGUE:
            overlap_tolerance = 1e-6
            previous_segment = None
            for segment in updated_segments:
                duration = float(segment.get("duration", 0.0) or 0.0)
                if duration <= 0:
                    raise ValidationError(f"Segment duration must be positive for {segment['segment_id']}")
                if previous_segment is not None:
                    previous_end = float(previous_segment["start_time"]) + float(previous_segment.get("duration", 0.0) or 0.0)
                    if float(segment["start_time"]) + overlap_tolerance < previous_end:
                        raise ValidationError(
                            f"Segment overlaps with existing segment at {previous_segment['start_time']}"
                        )
                previous_segment = segment

        track["segments"] = updated_segments
        project["total_duration"] = self._calculate_total_duration(project["tracks"])
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        self._save_project_to_file(project_id)

        return {
            "project_id": project_id,
            "track_id": track_id,
            "message": "Track segment timings updated successfully",
        }

    def _import_conversation_to_timeline(self, project_id: str, conversation_id: str) -> None:
        """
        Import conversation data into a timeline project.

        Args:
            project_id: ID of the timeline project
            conversation_id: ID of the conversation to import
        """
        if not self.conversation_service:
            return

        try:
            # Get conversation data
            conversation_status = self.conversation_service.get_conversation_status(conversation_id)

            if conversation_status["status"] != "completed":
                print(f"DEBUG: TimelineService - Conversation {conversation_id} not completed, skipping import")
                return

            project_data = self.active_projects[project_id]
            project = project_data["project"]

            speaker_tracks = {}
            current_start_time = 0.0

            for line in conversation_status.get("lines", []):
                speaker_filename = line.get("speaker_filename")
                if speaker_filename not in speaker_tracks:
                    # Create track for this speaker
                    track_id = str(uuid.uuid4())
                    track = TimelineTrack(
                        track_id=track_id,
                        track_name=f"Speaker: {speaker_filename}",
                        speaker_filename=speaker_filename,
                        segments=[],
                        volume=1.0,
                        muted=False,
                        solo=False
                    )
                    track_data = track.model_dump()
                    speaker_tracks[speaker_filename] = track_data
                    project["tracks"].append(track_data)

                track = speaker_tracks[speaker_filename]
                selected_version = self._select_line_version(line)
                resolved_audio_path = self._resolve_segment_audio_path(
                    selected_version.get("audio_path") if selected_version else None
                )
                audio_filename = resolved_audio_path.name if resolved_audio_path else None
                duration = self._get_segment_duration_seconds(selected_version, resolved_audio_path)
                start_time = current_start_time

                # Create segment
                segment = TimelineSegment(
                    segment_id=str(uuid.uuid4()),
                    text=line.get("edited_text") or line.get("text", ""),
                    speaker_filename=speaker_filename,
                    start_time=start_time,
                    duration=duration,
                    audio_filename=audio_filename
                )

                track["segments"].append(segment.model_dump())
                track["segments"].sort(key=lambda item: item["start_time"])
                current_start_time += duration

            # Update project duration
            project["total_duration"] = self._calculate_total_duration(project["tracks"])
            project_data["updated_at"] = time.time()
            project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

            print(f"DEBUG: TimelineService - Imported conversation {conversation_id} to timeline {project_id}")

        except Exception as e:
            print(f"DEBUG: TimelineService - Failed to import conversation {conversation_id}: {str(e)}")

    def _select_line_version(self, line: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        versions = line.get("versions", []) or []
        if not versions:
            return None

        selected_version = next((version for version in versions if version.get("is_selected")), None)
        if selected_version:
            return selected_version

        best_version_index = int(line.get("best_version_index", 0) or 0)
        if 0 <= best_version_index < len(versions):
            return versions[best_version_index]

        return versions[0]

    def _find_track(self, project: Dict[str, Any], track_id: str) -> Optional[Dict[str, Any]]:
        for track in project.get("tracks", []):
            if track["track_id"] == track_id:
                return track
        return None

    def _find_segment(self, track: Dict[str, Any], segment_id: str) -> Optional[Dict[str, Any]]:
        for segment in track.get("segments", []):
            if segment["segment_id"] == segment_id:
                return segment
        return None

    def _split_text_for_segment(
        self,
        text: str,
        first_text: Optional[str] = None,
        second_text: Optional[str] = None,
    ) -> tuple[str, str]:
        if first_text and second_text:
            return first_text.strip(), second_text.strip()

        source_text = (text or "").strip()
        if "|" in source_text:
            before, after = source_text.split("|", 1)
            before = (first_text or before).strip()
            after = (second_text or after).strip()
            if before and after:
                return before, after

        words = source_text.split()
        if len(words) < 2:
            raise ValidationError("Segment text is too short to split automatically. Add a '|' divider in the text first.")

        midpoint = max(1, len(words) // 2)
        return " ".join(words[:midpoint]).strip(), " ".join(words[midpoint:]).strip()

    def split_segment(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        split_offset: float,
        first_text: Optional[str] = None,
        second_text: Optional[str] = None,
    ) -> Dict[str, Any]:
        if project_id not in self.active_projects:
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        project_data = self.active_projects[project_id]
        project = project_data["project"]
        track = self._find_track(project, track_id)
        if not track:
            raise ValidationError(f"Track not found: {track_id}")

        segment = self._find_segment(track, segment_id)
        if not segment:
            raise ValidationError(f"Segment not found: {segment_id}")

        duration = float(segment.get("duration", 0.0) or 0.0)
        split_offset = float(split_offset or 0.0)
        min_piece_duration = 0.2

        if split_offset <= min_piece_duration or split_offset >= duration - min_piece_duration:
            raise ValidationError(
                f"Split point must leave at least {min_piece_duration:.1f}s on both sides of the segment"
            )

        split_first_text, split_second_text = self._split_text_for_segment(
            segment.get("text", ""),
            first_text=first_text,
            second_text=second_text,
        )
        if not split_first_text or not split_second_text:
            raise ValidationError("Both split text sections must contain content")

        original_start = float(segment.get("start_time", 0.0) or 0.0)
        original_source_offset = max(0.0, float(segment.get("source_offset", 0.0) or 0.0))
        first_duration = round(split_offset, 3)
        second_duration = round(duration - split_offset, 3)
        second_start = round(original_start + split_offset, 3)

        segment["text"] = split_first_text
        segment["duration"] = first_duration
        segment["source_offset"] = round(original_source_offset, 3)
        segment["audio_filename"] = None
        segment["locked"] = False

        new_segment = dict(segment)
        new_segment["segment_id"] = str(uuid.uuid4())
        new_segment["text"] = split_second_text
        new_segment["start_time"] = second_start
        new_segment["duration"] = second_duration
        new_segment["source_offset"] = round(original_source_offset + split_offset, 3)
        new_segment["audio_filename"] = None
        new_segment["locked"] = False

        track["segments"].append(new_segment)
        track["segments"].sort(key=lambda item: item["start_time"])

        project["total_duration"] = self._calculate_total_duration(project["tracks"])
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        self._save_project_to_file(project_id)

        return {
            "project_id": project_id,
            "track_id": track_id,
            "segment_id": segment_id,
            "new_segment_id": new_segment["segment_id"],
            "updated_segment": segment,
            "new_segment": new_segment,
            "message": "Segment split successfully. Regenerate audio for both halves to match the new timing.",
        }

    def _calculate_total_duration(self, tracks: List[Dict[str, Any]]) -> float:
        """
        Calculate the total duration of a timeline project.

        Args:
            tracks: List of tracks

        Returns:
            float: Total duration in seconds
        """
        max_end_time = 0.0

        for track in tracks:
            for segment in track.get("segments", []):
                end_time = segment.get("start_time", 0) + segment.get("duration", 0)
                if end_time > max_end_time:
                    max_end_time = end_time

        return max_end_time

    def _save_project_to_file(self, project_id: str) -> None:
        """
        Save project data to file.

        Args:
            project_id: ID of the project to save
        """
        if project_id not in self.active_projects:
            return

        self._normalize_project_payload(self.active_projects[project_id])

        project_file = self.timeline_dir / f"{project_id}.json"

        try:
            with open(project_file, 'w') as f:
                json.dump(self.active_projects[project_id], f, indent=2)
        except Exception as e:
            print(f"DEBUG: TimelineService - Failed to save project {project_id}: {str(e)}")

    def _load_project_from_file(self, project_id: str) -> bool:
        """
        Load project data from file.

        Args:
            project_id: ID of the project to load

        Returns:
            bool: True if loaded successfully, False otherwise
        """
        project_file = self.timeline_dir / f"{project_id}.json"

        if not project_file.exists():
            return False

        try:
            with open(project_file, 'r') as f:
                project_data = json.load(f)

            self._normalize_project_payload(project_data)
            self.active_projects[project_id] = project_data
            return True
        except Exception as e:
            print(f"DEBUG: TimelineService - Failed to load project {project_id}: {str(e)}")
            return False

    def _normalize_project_payload(self, project_data: Dict[str, Any]) -> Dict[str, Any]:
        """Backfill timeline defaults for older saved projects."""
        if not isinstance(project_data, dict):
            return project_data

        project = project_data.get("project")
        if not isinstance(project, dict):
            return project_data

        project["production_studio"] = ProductionStudioState.model_validate(
            project.get("production_studio") or {}
        ).model_dump(mode="json")

        tracks = project.get("tracks") or []
        if not isinstance(tracks, list):
            project["tracks"] = []
            return project_data

        self._normalize_project_performance_directions(project)

        for track in tracks:
            if not isinstance(track, dict):
                continue
            segments = track.get("segments") or []
            if not isinstance(segments, list):
                track["segments"] = []
                continue
            for segment in segments:
                self._normalize_segment_payload(segment)

        return project_data

    def _normalize_segment_payload(self, segment: Dict[str, Any]) -> Dict[str, Any]:
        """Ensure persisted segments expose stable trim/export fields."""
        if not isinstance(segment, dict):
            return segment

        try:
            segment["source_offset"] = max(0.0, float(segment.get("source_offset", 0.0) or 0.0))
        except (TypeError, ValueError):
            segment["source_offset"] = 0.0

        self._normalize_segment_take_history(segment)

        return segment

    def delete_timeline_project(self, project_id: str) -> Dict[str, Any]:
        """
        Delete a timeline project.

        Args:
            project_id: ID of the timeline project to delete

        Returns:
            Dict: Deletion result
        """
        if project_id not in self.active_projects:
            # Try to load from file
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        # Remove from memory
        if project_id in self.active_projects:
            del self.active_projects[project_id]

        # Remove from file system
        project_file = self.timeline_dir / f"{project_id}.json"
        if project_file.exists():
            try:
                project_file.unlink()
                print(f"DEBUG: TimelineService - Deleted project file {project_file}")
            except Exception as e:
                print(f"DEBUG: TimelineService - Failed to delete project file {project_file}: {str(e)}")

        print(f"DEBUG: TimelineService - Deleted timeline project {project_id}")

        return {
            "project_id": project_id,
            "message": "Timeline project deleted successfully"
        }

    def list_projects(self) -> List[Dict[str, Any]]:
        """
        List all timeline projects.

        Returns:
            List: Timeline projects
        """
        # Load projects from files
        for project_file in self.timeline_dir.glob("*.json"):
            project_id = project_file.stem
            if project_id not in self.active_projects:
                self._load_project_from_file(project_id)

        projects = []
        for project_id, project_data in self.active_projects.items():
            project = project_data["project"]
            projects.append({
                "project_id": project_id,
                "project_name": project.get("project_name", "Unknown"),
                "description": project.get("description"),
                "conversation_id": project.get("conversation_id"),
                "total_duration": project.get("total_duration", 0.0),
                "track_count": len(project.get("tracks", [])),
                "segment_count": sum(len(track.get("segments", [])) for track in project.get("tracks", [])),
                "created_at": project_data.get("created_at"),
                "updated_at": project_data.get("updated_at")
            })

        # Sort by updated time (newest first)
        projects.sort(key=lambda x: x.get("updated_at", 0), reverse=True)
        return projects

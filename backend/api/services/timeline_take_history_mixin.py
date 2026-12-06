"""Durable generated-take history operations for TimelineService."""

import copy
import time
import uuid
from typing import Any, Dict, Optional, Tuple

from ..core.app_paths import OUTPUT_DIR, TEMP_CONVERSATION_SEGMENTS_DIR
from ..core.path_security import path_is_relative_to
from ..exceptions import ValidationError


class TimelineTakeHistoryMixin:
    """Keep generated dialogue takes durable without touching audio files."""

    def _legacy_take_id(self, segment: Dict[str, Any], audio_filename: str) -> str:
        key = f"draft-to-take:{segment.get('segment_id', '')}:{audio_filename}"
        return f"legacy-{uuid.uuid5(uuid.NAMESPACE_URL, key)}"

    def _timeline_take_timestamp(self) -> str:
        return time.strftime("%Y-%m-%d %H:%M:%S")

    def _find_take_context(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
    ) -> Tuple[Dict[str, Any], Dict[str, Any], Dict[str, Any], Dict[str, Any]]:
        if project_id not in self.active_projects:
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        project_data = self.active_projects[project_id]
        project = project_data["project"]
        track = next((item for item in project.get("tracks", []) if item.get("track_id") == track_id), None)
        if not track:
            raise ValidationError(f"Track not found: {track_id}")
        segment = next((item for item in track.get("segments", []) if item.get("segment_id") == segment_id), None)
        if not segment:
            raise ValidationError(f"Segment not found: {segment_id}")
        self._normalize_segment_take_history(segment)
        return project_data, project, track, segment

    def _find_take(self, segment: Dict[str, Any], take_id: str) -> Dict[str, Any]:
        take = next((item for item in segment.get("takes", []) if item.get("take_id") == take_id), None)
        if not take:
            raise ValidationError(f"Timeline take not found: {take_id}")
        return take

    def _quality_fields_from_segment(self, segment: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "quality_report": copy.deepcopy(segment.get("judge_report") or None),
            "quality_score": segment.get("quality_score"),
            "quality_verdict": segment.get("quality_verdict"),
            "quality_recommendations": copy.deepcopy(segment.get("quality_recommendations") or []),
            "retry_recommended": segment.get("quality_retry_recommended"),
        }

    def _build_legacy_take(self, segment: Dict[str, Any], audio_filename: str) -> Dict[str, Any]:
        return {
            "take_id": self._legacy_take_id(segment, audio_filename),
            "audio_filename": audio_filename,
            "created_at": str(segment.get("updated_at") or segment.get("created_at") or "Legacy take"),
            "duration": max(0.0, float(segment.get("duration", 0.0) or 0.0)),
            "engine": "IndexTTS2 (legacy)",
            "engine_id": "indextts2-dialogue",
            "model_id": "IndexTeam/IndexTTS-2",
            "generation_time_seconds": None,
            "production_language": "en",
            "voice_filename": str(segment.get("speaker_filename") or ""),
            "visible_text": str(segment.get("text") or ""),
            "spoken_text": str(segment.get("spoken_text") or segment.get("text") or ""),
            "pronunciation_enabled": bool(segment.get("pronunciation_enabled", True)),
            "pronunciation_matches": copy.deepcopy(segment.get("pronunciation_matches") or []),
            "emotion_controls": self._capture_take_emotion_controls(segment),
            "performance_direction": self.resolve_timeline_performance_direction(
                {"performance_direction": None, "scene_performance_directions": {}},
                segment,
            ) if hasattr(self, "resolve_timeline_performance_direction") else {},
            "generation_settings": self._capture_take_generation_settings(segment),
            "seed": segment.get("seed"),
            "locked": bool(segment.get("locked", False)),
            "rejected": False,
            "rejected_at": None,
            **self._quality_fields_from_segment(segment),
        }

    def _capture_take_emotion_controls(self, segment: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "method": segment.get("emotion_control_method", "from_speaker"),
            "reference_filename": segment.get("emotion_reference_filename"),
            "weight": segment.get("emotion_weight", 1.0),
            "vectors": copy.deepcopy(segment.get("emotion_vectors") or []),
            "text": segment.get("emotion_text"),
            "script_source": segment.get("script_canvas_emotion_source"),
            "script_label": segment.get("script_canvas_emotion_label"),
            "auto_detected": segment.get("script_canvas_emotion_auto_detected"),
            "timeline_enabled": bool(segment.get("emotion_timeline_enabled", False)),
            "keyframes": copy.deepcopy(segment.get("emotion_keyframes") or []),
        }

    def _capture_take_generation_settings(
        self,
        segment: Dict[str, Any],
        tts_result: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        settings = {
            key: copy.deepcopy(segment.get(key))
            for key in (
                "use_random_sampling",
                "max_text_tokens_per_segment",
                "do_sample",
                "top_p",
                "top_k",
                "temperature",
                "length_penalty",
                "num_beams",
                "repetition_penalty",
                "max_mel_tokens",
            )
        }
        settings.update(copy.deepcopy((tts_result or {}).get("generation_parameters") or {}))
        return settings

    def _normalize_segment_take_history(self, segment: Dict[str, Any]) -> Dict[str, Any]:
        if not isinstance(segment, dict):
            return segment

        raw_takes = segment.get("takes")
        takes = [item for item in raw_takes if isinstance(item, dict)] if isinstance(raw_takes, list) else []
        segment["takes"] = takes
        audio_filename = str(segment.get("audio_filename") or "").strip()

        if audio_filename and not any(str(item.get("audio_filename") or "") == audio_filename for item in takes):
            takes.append(self._build_legacy_take(segment, audio_filename))

        active_take_id = str(segment.get("active_take_id") or "").strip()
        active_take = next((item for item in takes if str(item.get("take_id") or "") == active_take_id), None)
        if not active_take and audio_filename:
            active_take = next(
                (
                    item
                    for item in takes
                    if str(item.get("audio_filename") or "") == audio_filename and not item.get("rejected")
                ),
                None,
            )
        if not active_take:
            active_take = next((item for item in reversed(takes) if not item.get("rejected")), None)

        segment["active_take_id"] = active_take.get("take_id") if active_take else None
        if active_take:
            self._sync_segment_from_take(segment, active_take, sync_duration=False)
        elif not audio_filename:
            segment["locked"] = False
        return segment

    def _sync_segment_quality_from_take(self, segment: Dict[str, Any], take: Dict[str, Any]) -> None:
        segment["quality_reported_filename"] = take.get("audio_filename")
        segment["quality_score"] = take.get("quality_score")
        segment["quality_verdict"] = take.get("quality_verdict")
        segment["quality_recommendations"] = copy.deepcopy(take.get("quality_recommendations") or [])
        segment["quality_retry_recommended"] = take.get("retry_recommended")
        segment["judge_report"] = copy.deepcopy(take.get("quality_report") or None)
        report = take.get("quality_report") or {}
        segment["audio_health"] = copy.deepcopy(report.get("audio_health") or None)

    def _sync_segment_from_take(
        self,
        segment: Dict[str, Any],
        take: Dict[str, Any],
        *,
        sync_duration: bool = True,
    ) -> None:
        segment["active_take_id"] = take.get("take_id")
        segment["audio_filename"] = take.get("audio_filename")
        current_duration = max(0.0, float(segment.get("duration") or 0.0))
        if sync_duration or current_duration <= 0.0:
            segment["duration"] = max(0.0, float(take.get("duration") or current_duration))
        segment["spoken_text"] = take.get("spoken_text") or segment.get("text", "")
        segment["pronunciation_matches"] = copy.deepcopy(take.get("pronunciation_matches") or [])
        segment["generation_provenance"] = copy.deepcopy(take.get("generation_provenance") or {})
        segment["locked"] = bool(take.get("locked", False))
        self._sync_segment_quality_from_take(segment, take)

    def _record_generated_timeline_take(
        self,
        segment: Dict[str, Any],
        tts_result: Dict[str, Any],
        duration: float,
        seed: Optional[int],
        performance_direction: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        provenance = copy.deepcopy(tts_result.get("generation_provenance") or {})
        engine_id = str(provenance.get("engine_id") or tts_result.get("provider_engine_id") or "")
        engine_label = {
            "indextts2-dialogue": "IndexTTS2",
            "cosyvoice3-dialogue": "CosyVoice3",
        }.get(engine_id, str(tts_result.get("engine") or engine_id or "Dialogue engine"))
        take = {
            "take_id": str(uuid.uuid4()),
            "audio_filename": str(tts_result["audio_filename"]),
            "created_at": self._timeline_take_timestamp(),
            "duration": max(0.0, float(duration or 0.0)),
            "engine": engine_label,
            "engine_id": engine_id,
            "model_id": str(provenance.get("model_id") or tts_result.get("model_id") or ""),
            "generation_time_seconds": tts_result.get("generation_time_seconds"),
            "production_language": str(
                (tts_result.get("generation_parameters") or {}).get("production_language") or "en"
            ),
            "voice_filename": str(segment.get("speaker_filename") or ""),
            "visible_text": str(segment.get("text") or ""),
            "spoken_text": str(tts_result.get("spoken_text") or segment.get("text") or ""),
            "pronunciation_enabled": bool(segment.get("pronunciation_enabled", True)),
            "pronunciation_matches": copy.deepcopy(tts_result.get("pronunciation_matches") or []),
            "emotion_controls": self._capture_take_emotion_controls(segment),
            "performance_direction": copy.deepcopy(performance_direction or {}),
            "generation_settings": self._capture_take_generation_settings(segment, tts_result),
            "generation_provenance": provenance,
            "seed": seed,
            "locked": False,
            "rejected": False,
            "rejected_at": None,
            "quality_report": None,
            "quality_score": None,
            "quality_verdict": None,
            "quality_recommendations": [],
            "retry_recommended": None,
        }
        segment.setdefault("takes", []).append(take)
        self._sync_segment_from_take(segment, take)
        return take

    def _touch_take_project(self, project_id: str, project_data: Dict[str, Any], project: Dict[str, Any]) -> None:
        project_data["updated_at"] = time.time()
        project["updated_at"] = self._timeline_take_timestamp()
        self._save_project_to_file(project_id)

    def activate_timeline_take(self, project_id: str, track_id: str, segment_id: str, take_id: str) -> Dict[str, Any]:
        project_data, project, _track, segment = self._find_take_context(project_id, track_id, segment_id)
        take = self._find_take(segment, take_id)
        if take.get("rejected"):
            raise ValidationError("Restore this take before making it active")
        previous_start_time = float(segment.get("start_time", 0.0) or 0.0)
        previous_duration = float(segment.get("duration", 0.0) or 0.0)
        self._sync_segment_from_take(segment, take)
        self._ripple_shift_later_segments_after_generated_duration_change(
            project=project,
            segment_id=segment_id,
            previous_start_time=previous_start_time,
            previous_duration=previous_duration,
            generated_duration=float(segment.get("duration", 0.0) or 0.0),
        )
        project["total_duration"] = self._calculate_total_duration(project.get("tracks", []))
        self._touch_take_project(project_id, project_data, project)
        return copy.deepcopy(segment)

    def set_timeline_take_rejected(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        take_id: str,
        rejected: bool,
    ) -> Dict[str, Any]:
        project_data, project, _track, segment = self._find_take_context(project_id, track_id, segment_id)
        take = self._find_take(segment, take_id)
        if rejected and take.get("locked"):
            raise ValidationError("Unlock this take before rejecting it")

        take["rejected"] = bool(rejected)
        take["rejected_at"] = self._timeline_take_timestamp() if rejected else None
        if rejected and segment.get("active_take_id") == take_id:
            replacement = next(
                (item for item in reversed(segment.get("takes", [])) if item.get("take_id") != take_id and not item.get("rejected")),
                None,
            )
            if not replacement:
                take["rejected"] = False
                take["rejected_at"] = None
                raise ValidationError("Generate or restore another take before rejecting the only active take")
            self._sync_segment_from_take(segment, replacement)
        self._touch_take_project(project_id, project_data, project)
        return copy.deepcopy(segment)

    def set_timeline_take_locked(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        take_id: str,
        locked: bool,
    ) -> Dict[str, Any]:
        project_data, project, _track, segment = self._find_take_context(project_id, track_id, segment_id)
        take = self._find_take(segment, take_id)
        take["locked"] = bool(locked)
        if segment.get("active_take_id") == take_id:
            segment["locked"] = bool(locked)
        self._touch_take_project(project_id, project_data, project)
        return copy.deepcopy(segment)

    def _timeline_audio_is_still_referenced(
        self,
        project: Dict[str, Any],
        audio_filename: str,
    ) -> bool:
        """Return whether any surviving segment or take still points at a WAV."""
        target = str(audio_filename or "")
        if not target:
            return False
        for track in project.get("tracks", []):
            for segment in track.get("segments", []):
                if str(segment.get("audio_filename") or "") == target:
                    return True
                if any(str(take.get("audio_filename") or "") == target for take in segment.get("takes", [])):
                    return True
        return False

    def _delete_unreferenced_timeline_take_audio(self, project_id: str, audio_filename: str) -> bool:
        """Delete only app-generated dialogue audio under known output roots."""
        audio_path = self.resolve_project_audio_path(project_id, audio_filename)
        if not audio_path or not audio_path.is_file():
            return False

        resolved_path = audio_path.resolve()
        allowed_roots = (OUTPUT_DIR.resolve(), TEMP_CONVERSATION_SEGMENTS_DIR.resolve())
        if not any(path_is_relative_to(resolved_path, root) for root in allowed_roots):
            raise ValidationError("Take audio is outside Draft to Take generated-output storage")
        resolved_path.unlink()
        return True

    def delete_timeline_take(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        take_id: str,
    ) -> Dict[str, Any]:
        """Permanently remove one unlocked take and its unreferenced generated WAV."""
        project_data, project, _track, segment = self._find_take_context(project_id, track_id, segment_id)
        take = self._find_take(segment, take_id)
        if take.get("locked"):
            raise ValidationError("Unlock this take before deleting it")

        takes = segment.get("takes", [])
        if len(takes) <= 1:
            raise ValidationError("The only saved take cannot be deleted")

        is_active = str(segment.get("active_take_id") or "") == str(take_id)
        replacement = None
        if is_active:
            replacement = next(
                (
                    item
                    for item in reversed(takes)
                    if item.get("take_id") != take_id and not item.get("rejected")
                ),
                None,
            )
            if not replacement:
                raise ValidationError("Restore another take before deleting the only usable take")

        original_segment = copy.deepcopy(segment)
        audio_filename = str(take.get("audio_filename") or "")
        segment["takes"] = [item for item in takes if item.get("take_id") != take_id]
        if is_active and replacement:
            self._sync_segment_from_take(segment, replacement)

        self._touch_take_project(project_id, project_data, project)
        deleted_audio = False
        if audio_filename and not self._timeline_audio_is_still_referenced(project, audio_filename):
            try:
                deleted_audio = self._delete_unreferenced_timeline_take_audio(project_id, audio_filename)
            except Exception:
                segment.clear()
                segment.update(original_segment)
                self._touch_take_project(project_id, project_data, project)
                raise

        return {
            "segment": copy.deepcopy(segment),
            "take_id": take_id,
            "audio_filename": audio_filename,
            "deleted_audio": deleted_audio,
        }

    def record_timeline_take_quality(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        take_id: str,
        quality: Dict[str, Any],
    ) -> Dict[str, Any]:
        project_data, project, _track, segment = self._find_take_context(project_id, track_id, segment_id)
        take = self._find_take(segment, take_id)
        if str(quality.get("audio_filename") or "") != str(take.get("audio_filename") or ""):
            raise ValidationError("Quality evidence filename does not match this take")
        take["quality_report"] = copy.deepcopy(quality.get("quality_report") or {})
        take["quality_score"] = quality.get("quality_score")
        take["quality_verdict"] = quality.get("quality_verdict")
        take["quality_recommendations"] = copy.deepcopy(quality.get("quality_recommendations") or [])
        take["retry_recommended"] = quality.get("retry_recommended")
        if segment.get("active_take_id") == take_id:
            self._sync_segment_quality_from_take(segment, take)
        self._touch_take_project(project_id, project_data, project)
        return copy.deepcopy(segment)

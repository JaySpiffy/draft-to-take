"""Performance-direction inheritance and persistence for TimelineService."""

import copy
import time
from typing import Any, Dict, Optional

from ..exceptions import ValidationError
from ..models import PerformanceDirection


class TimelinePerformanceDirectionMixin:
    """Resolve project, scene, and line direction without altering authored text."""

    _PERFORMANCE_EMOTION_KEYS = {
        "emotion_control_method",
        "emotion_reference_filename",
        "emotion_weight",
        "emotion_vectors",
        "emotion_text",
    }

    def _normalize_performance_direction(self, value: Any) -> Dict[str, Any]:
        if value is None:
            return {}
        if isinstance(value, PerformanceDirection):
            model = value
        else:
            try:
                model = PerformanceDirection.model_validate(value)
            except Exception as exc:
                raise ValidationError(f"Invalid performance direction: {exc}") from exc
        payload = model.model_dump(mode="json", exclude_none=True)
        payload["authoritative"] = bool(payload.get("authoritative") or payload.get("source") == "user")
        return payload

    @staticmethod
    def _merge_performance_direction(base: Dict[str, Any], override: Dict[str, Any]) -> Dict[str, Any]:
        merged = copy.deepcopy(base)
        for key, value in (override or {}).items():
            if value is not None:
                merged[key] = copy.deepcopy(value)
        return merged

    def _legacy_segment_performance_direction(self, segment: Dict[str, Any]) -> Dict[str, Any]:
        raw_source = str(segment.get("script_canvas_emotion_source") or "").strip().lower()
        manually_authored = raw_source in {"manual", "inline", "user", "authored"}
        automatically_detected = bool(segment.get("script_canvas_emotion_auto_detected")) or raw_source in {
            "qwen", "detected", "automatic", "auto"
        }
        source = "user" if manually_authored else "qwen" if automatically_detected else "default"
        direction = {
            "emotion_control_method": segment.get("emotion_control_method", "from_speaker"),
            "emotion_reference_filename": segment.get("emotion_reference_filename"),
            "emotion_weight": segment.get("emotion_weight", 1.0),
            "emotion_vectors": copy.deepcopy(segment.get("emotion_vectors") or []),
            "emotion_text": segment.get("emotion_text"),
            "source": source,
            "authoritative": manually_authored,
        }
        return self._normalize_performance_direction(direction)

    def _default_performance_direction(self) -> Dict[str, Any]:
        return {
            "delivery_rate": 1.0,
            "pause_before_seconds": 0.0,
            "pause_after_seconds": 0.0,
            "emphasis_phrases": [],
            "delivery_notes": None,
            "emotion_control_method": "from_speaker",
            "emotion_reference_filename": None,
            "emotion_weight": 1.0,
            "emotion_vectors": [],
            "emotion_text": None,
            "source": "default",
            "authoritative": False,
        }

    def resolve_timeline_performance_direction(
        self,
        project: Dict[str, Any],
        segment: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Return the effective direction and provenance for one timeline line."""
        effective = self._default_performance_direction()
        inherited_scope = "default"

        project_direction = self._normalize_performance_direction(project.get("performance_direction"))
        if project_direction:
            effective = self._merge_performance_direction(effective, project_direction)
            inherited_scope = "project"

        scene_id = str((segment or {}).get("script_canvas_scene_id") or "").strip()
        scene_directions = project.get("scene_performance_directions") or {}
        scene_direction = self._normalize_performance_direction(scene_directions.get(scene_id)) if scene_id else {}
        if scene_direction:
            effective = self._merge_performance_direction(effective, scene_direction)
            inherited_scope = "scene"

        if segment:
            legacy_direction = self._legacy_segment_performance_direction(segment)
            inherited_authoritative = bool(effective.get("authoritative"))
            if legacy_direction.get("source") == "qwen" and inherited_authoritative:
                legacy_direction = {
                    key: value for key, value in legacy_direction.items()
                    if key not in self._PERFORMANCE_EMOTION_KEYS
                }
            elif legacy_direction.get("source") != "default" or any(
                legacy_direction.get(key) for key in ("emotion_vectors", "emotion_text", "emotion_reference_filename")
            ):
                effective = self._merge_performance_direction(effective, legacy_direction)
                inherited_scope = "line"

            line_direction = self._normalize_performance_direction(segment.get("performance_direction"))
            if line_direction:
                if line_direction.get("source") == "qwen" and bool(effective.get("authoritative")):
                    line_direction = {
                        key: value for key, value in line_direction.items()
                        if key not in self._PERFORMANCE_EMOTION_KEYS | {"source", "authoritative", "updated_at"}
                    }
                effective = self._merge_performance_direction(effective, line_direction)
                inherited_scope = "line"

        effective["resolved_scope"] = inherited_scope
        effective["engine_applied"] = {
            "delivery_rate": True,
            "emotion_direction": True,
            "intensity": True,
            "pause_before": False,
            "pause_after": False,
            "delivery_notes": effective.get("emotion_control_method") == "from_text",
            "emphasis_phrases": effective.get("emotion_control_method") == "from_text",
        }
        return effective

    def build_timeline_engine_emotion_text(self, direction: Dict[str, Any]) -> Optional[str]:
        """Build the separate IndexTTS2 text-direction prompt without touching spoken words."""
        if str(direction.get("emotion_control_method") or "") != "from_text":
            return direction.get("emotion_text")
        parts = []
        if direction.get("emotion_text"):
            parts.append(str(direction["emotion_text"]).strip())
        if direction.get("delivery_notes"):
            parts.append(f"Delivery: {str(direction['delivery_notes']).strip()}")
        emphasis = [str(item).strip() for item in direction.get("emphasis_phrases") or [] if str(item).strip()]
        if emphasis:
            parts.append(f"Emphasize: {', '.join(emphasis)}")
        return ". ".join(parts) or None

    def _find_performance_segment(
        self,
        project: Dict[str, Any],
        track_id: str,
        segment_id: str,
    ) -> Dict[str, Any]:
        track = next((item for item in project.get("tracks", []) if item.get("track_id") == track_id), None)
        if not track:
            raise ValidationError(f"Track not found: {track_id}")
        segment = next((item for item in track.get("segments", []) if item.get("segment_id") == segment_id), None)
        if not segment:
            raise ValidationError(f"Segment not found: {segment_id}")
        return segment

    def update_timeline_performance_direction(
        self,
        project_id: str,
        scope: str,
        direction: Dict[str, Any],
        scene_id: Optional[str] = None,
        track_id: Optional[str] = None,
        segment_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        if project_id not in self.active_projects and not self._load_project_from_file(project_id):
            raise ValidationError(f"Timeline project not found: {project_id}")

        normalized_scope = str(scope or "").strip().lower()
        normalized_direction = self._normalize_performance_direction(direction)
        if normalized_direction.get("source") == "user":
            normalized_direction["authoritative"] = True
        normalized_direction["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

        project_data = self.active_projects[project_id]
        project = project_data["project"]
        target_segment = None
        if normalized_scope == "project":
            project["performance_direction"] = normalized_direction
        elif normalized_scope == "scene":
            normalized_scene_id = str(scene_id or "").strip()
            if not normalized_scene_id:
                raise ValidationError("scene_id is required for scene performance direction")
            project.setdefault("scene_performance_directions", {})[normalized_scene_id] = normalized_direction
        elif normalized_scope == "line":
            if not track_id or not segment_id:
                raise ValidationError("track_id and segment_id are required for line performance direction")
            target_segment = self._find_performance_segment(project, track_id, segment_id)
            target_segment["performance_direction"] = normalized_direction
            for key in self._PERFORMANCE_EMOTION_KEYS:
                if key in normalized_direction:
                    target_segment[key] = copy.deepcopy(normalized_direction[key])
            target_segment["script_canvas_emotion_source"] = (
                "manual" if normalized_direction.get("source") == "user" else normalized_direction.get("source")
            )
            target_segment["script_canvas_emotion_auto_detected"] = normalized_direction.get("source") == "qwen"
        else:
            raise ValidationError("Performance direction scope must be project, scene, or line")

        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        project_data["updated_at"] = time.time()
        self._save_project_to_file(project_id)
        effective = self.resolve_timeline_performance_direction(project, target_segment)
        return {
            "project_id": project_id,
            "scope": normalized_scope,
            "scene_id": scene_id,
            "track_id": track_id,
            "segment_id": segment_id,
            "direction": copy.deepcopy(normalized_direction),
            "effective_direction": effective,
            "message": f"Saved {normalized_scope} performance direction",
        }

    def get_timeline_performance_direction(
        self,
        project_id: str,
        track_id: Optional[str] = None,
        segment_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        if project_id not in self.active_projects and not self._load_project_from_file(project_id):
            raise ValidationError(f"Timeline project not found: {project_id}")
        project = self.active_projects[project_id]["project"]
        segment = self._find_performance_segment(project, track_id, segment_id) if track_id and segment_id else None
        return {
            "project_id": project_id,
            "track_id": track_id,
            "segment_id": segment_id,
            "effective_direction": self.resolve_timeline_performance_direction(project, segment),
        }

    def _normalize_project_performance_directions(self, project: Dict[str, Any]) -> None:
        project_direction = self._normalize_performance_direction(project.get("performance_direction"))
        project["performance_direction"] = project_direction or None
        raw_scene_directions = project.get("scene_performance_directions") or {}
        normalized_scene_directions = {}
        for scene_id, direction in raw_scene_directions.items():
            normalized_direction = self._normalize_performance_direction(direction)
            if str(scene_id).strip() and normalized_direction:
                normalized_scene_directions[str(scene_id)] = normalized_direction
        project["scene_performance_directions"] = normalized_scene_directions
        for track in project.get("tracks", []):
            for segment in track.get("segments", []):
                direction = self._normalize_performance_direction(segment.get("performance_direction"))
                segment["performance_direction"] = direction or None

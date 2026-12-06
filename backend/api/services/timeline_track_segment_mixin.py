"""Track and segment mutation mixin for TimelineService."""

import copy
import math
import time
import uuid
from typing import Any, Dict, Optional

from ..exceptions import ValidationError


class TimelineTrackSegmentMixin:
    """Timeline segment property, movement, mute, solo, and volume operations."""

    @staticmethod
    def _ordered_timeline_entries(project: Dict[str, Any]):
        entries = []
        for track_index, track in enumerate(project.get("tracks", [])):
            for segment in track.get("segments", []):
                entries.append({
                    "track": track,
                    "segment": segment,
                    "track_id": track.get("track_id"),
                    "track_index": track_index,
                    "segment_id": segment.get("segment_id"),
                    "start_time": float(segment.get("start_time", 0.0) or 0.0),
                })
        entries.sort(key=lambda item: (
            item["start_time"],
            item["track_index"],
            str(item["segment_id"] or ""),
        ))
        return entries

    @staticmethod
    def _touch_timeline_project(project_data: Dict[str, Any], project: Dict[str, Any]) -> None:
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

    def update_segment_properties(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        properties: Dict[str, Any]
    ) -> Dict[str, Any]:
        """
        Update properties of a segment in a track.

        Args:
            project_id: ID of the timeline project
            track_id: ID of the track
            segment_id: ID of the segment
            properties: Properties to update

        Returns:
            Dict: Updated segment information
        """
        if project_id not in self.active_projects:
            # Try to load from file
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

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

        if "volume" in properties:
            try:
                segment_volume = float(properties["volume"])
            except (TypeError, ValueError):
                raise ValidationError("Segment volume must be a number")
            if segment_volume < 0 or segment_volume > 2:
                raise ValidationError("Segment volume must be between 0 and 2")
            properties = dict(properties)
            properties["volume"] = segment_volume

        properties = dict(properties)
        for key, minimum, maximum in (
            ("visual_scale", 1.0, 3.0),
            ("visual_position_x", 0.0, 1.0),
            ("visual_position_y", 0.0, 1.0),
            ("visual_fade_seconds", 0.0, 2.0),
            ("text_overlay_font_size", 16.0, 160.0),
            ("text_overlay_background_opacity", 0.0, 1.0),
        ):
            if key not in properties:
                continue
            try:
                value = float(properties[key])
            except (TypeError, ValueError):
                raise ValidationError(f"{key} must be a number")
            if not math.isfinite(value) or value < minimum or value > maximum:
                raise ValidationError(f"{key} must be between {minimum} and {maximum}")
            properties[key] = value
        if "text_overlay_font_size" in properties:
            properties["text_overlay_font_size"] = int(round(properties["text_overlay_font_size"]))
        for key, allowed in (
            ("visual_transition", {"cut", "crossfade", "fade_black", "fade_white"}),
            ("text_overlay_position", {"top", "center", "bottom"}),
            ("text_overlay_alignment", {"left", "center", "right"}),
        ):
            if key in properties:
                value = str(properties[key] or "").strip().lower()
                if value not in allowed:
                    raise ValidationError(f"{key} must be one of: {', '.join(sorted(allowed))}")
                properties[key] = value
        for key in ("text_overlay_text_color", "text_overlay_background_color"):
            if key in properties:
                value = str(properties[key] or "").strip()
                if len(value) != 7 or not value.startswith("#") or any(
                    character not in "0123456789abcdefABCDEF" for character in value[1:]
                ):
                    raise ValidationError(f"{key} must be a six-digit hex colour")
                properties[key] = value.upper()
        if properties.get("visual_filename"):
            # A resolved visual asset supersedes the planning placeholder. Keep
            # the two states mutually exclusive even when a provider completes
            # a shot through the generic properties endpoint.
            properties["visual_placeholder"] = False
        existing_direction = self._normalize_performance_direction(segment.get("performance_direction")) \
            if hasattr(self, "_normalize_performance_direction") else {}
        incoming_direction = self._normalize_performance_direction(properties.get("performance_direction")) \
            if properties.get("performance_direction") is not None and hasattr(self, "_normalize_performance_direction") else {}
        incoming_auto_emotion = bool(properties.get("script_canvas_emotion_auto_detected")) or str(
            properties.get("script_canvas_emotion_source") or ""
        ).strip().lower() in {"qwen", "detected", "automatic", "auto"} or incoming_direction.get("source") == "qwen"
        if existing_direction.get("authoritative") and incoming_auto_emotion:
            for key in (
                "emotion_control_method",
                "emotion_reference_filename",
                "emotion_weight",
                "emotion_vectors",
                "emotion_text",
                "script_canvas_emotion_source",
                "script_canvas_emotion_label",
                "script_canvas_emotion_auto_detected",
                "performance_direction",
            ):
                properties.pop(key, None)

        if "performance_direction" in properties and hasattr(self, "_normalize_performance_direction"):
            normalized_direction = self._normalize_performance_direction(properties.get("performance_direction"))
            properties["performance_direction"] = normalized_direction or None
            if normalized_direction.get("source") == "user":
                normalized_direction["authoritative"] = True
                properties["performance_direction"] = normalized_direction
            for key in getattr(self, "_PERFORMANCE_EMOTION_KEYS", set()):
                if key in normalized_direction:
                    properties[key] = normalized_direction[key]
            if normalized_direction:
                properties["script_canvas_emotion_source"] = (
                    "manual" if normalized_direction.get("source") == "user" else normalized_direction.get("source")
                )
                properties["script_canvas_emotion_auto_detected"] = normalized_direction.get("source") == "qwen"

        # Update segment properties
        segment.update(properties)

        if "locked" in properties and hasattr(self, "_normalize_segment_take_history"):
            self._normalize_segment_take_history(segment)
            active_take_id = segment.get("active_take_id")
            active_take = next(
                (item for item in segment.get("takes", []) if item.get("take_id") == active_take_id),
                None,
            )
            if active_take:
                active_take["locked"] = bool(properties["locked"])

        if any(key in properties for key in ("start_time", "duration")) and hasattr(self, "_calculate_total_duration"):
            project["total_duration"] = self._calculate_total_duration(project.get("tracks", []))

        # Update project metadata
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

        # Save project to file
        self._save_project_to_file(project_id)

        print(f"DEBUG: TimelineService - Updated properties for segment {segment_id}")

        return {
            "segment_id": segment_id,
            "track_id": track_id,
            "project_id": project_id,
            "properties": properties,
            "message": "Segment properties updated successfully"
        }

    def delete_segment_from_track(
        self,
        project_id: str,
        track_id: str,
        segment_id: str
    ) -> Dict[str, Any]:
        """
        Delete a segment from a track.

        Args:
            project_id: ID of the timeline project
            track_id: ID of the track
            segment_id: ID of the segment to delete

        Returns:
            Dict: Deletion result
        """
        if project_id not in self.active_projects:
            # Try to load from file
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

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

        # Find and remove the segment
        segment_index = None
        for i, s in enumerate(track["segments"]):
            if s["segment_id"] == segment_id:
                segment_index = i
                break

        if segment_index is None:
            raise ValidationError(f"Segment not found: {segment_id}")

        # Remove the segment
        removed_segment = track["segments"].pop(segment_index)

        # Update project duration
        project["total_duration"] = self._calculate_total_duration(project["tracks"])
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

        # Save project to file
        self._save_project_to_file(project_id)

        print(f"DEBUG: TimelineService - Deleted segment {segment_id} from track {track_id}")

        return {
            "segment_id": segment_id,
            "track_id": track_id,
            "project_id": project_id,
            "removed_segment": removed_segment,
            "message": "Segment deleted successfully"
        }

    def ripple_shift_after_segment(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        delta_seconds: float,
    ) -> Dict[str, Any]:
        """Atomically move all clips ordered after an anchor clip."""
        if project_id not in self.active_projects and not self._load_project_from_file(project_id):
            raise ValidationError(f"Timeline project not found: {project_id}")
        try:
            delta = float(delta_seconds)
        except (TypeError, ValueError):
            raise ValidationError("Ripple shift must be a number")
        if not math.isfinite(delta) or abs(delta) > 3600:
            raise ValidationError("Ripple shift must be between -3600 and 3600 seconds")

        project_data = self.active_projects[project_id]
        project = project_data["project"]
        entries = self._ordered_timeline_entries(project)
        anchor_index = next((index for index, item in enumerate(entries) if (
            item["track_id"] == track_id and item["segment_id"] == segment_id
        )), None)
        if anchor_index is None:
            raise ValidationError(f"Segment not found: {segment_id}")
        following = entries[anchor_index + 1:]
        if not following or abs(delta) <= 0.004:
            return {
                "project_id": project_id,
                "anchor_track_id": track_id,
                "anchor_segment_id": segment_id,
                "shifted_segment_count": 0,
                "delta_seconds": 0.0,
                "message": "No later timeline clips needed moving",
            }
        locked_tracks = sorted({
            str(item["track"].get("track_name") or item["track_id"] or "Timeline lane")
            for item in following
            if item["track"].get("locked")
        })
        if locked_tracks:
            raise ValidationError(f"Unlock {', '.join(locked_tracks[:3])} before moving later timeline clips")
        locked_segments = [item for item in following if item["segment"].get("locked")]
        if locked_segments:
            raise ValidationError("Unlock later timeline clips before moving them")

        earliest_start = min(item["start_time"] for item in following)
        if earliest_start + delta < -1e-6:
            raise ValidationError("Ripple shift would move a clip before the start of the timeline")
        normalize_seconds = getattr(self, "_normalize_timeline_seconds", lambda value: round(float(value), 3))
        for item in following:
            item["segment"]["start_time"] = normalize_seconds(item["start_time"] + delta)
        for track in project.get("tracks", []):
            track["segments"] = sorted(
                track.get("segments", []),
                key=lambda item: (float(item.get("start_time", 0.0) or 0.0), str(item.get("segment_id") or "")),
            )
        project["total_duration"] = self._calculate_total_duration(project.get("tracks", []))
        self._touch_timeline_project(project_data, project)
        self._save_project_to_file(project_id)
        return {
            "project_id": project_id,
            "anchor_track_id": track_id,
            "anchor_segment_id": segment_id,
            "shifted_segment_count": len(following),
            "delta_seconds": normalize_seconds(delta),
            "message": "Later timeline clips moved successfully",
        }

    def ripple_delete_segment(self, project_id: str, track_id: str, segment_id: str) -> Dict[str, Any]:
        """Delete one clip and close its occupied time on the same lane."""
        if project_id not in self.active_projects and not self._load_project_from_file(project_id):
            raise ValidationError(f"Timeline project not found: {project_id}")
        project_data = self.active_projects[project_id]
        project = project_data["project"]
        track = next((item for item in project.get("tracks", []) if item.get("track_id") == track_id), None)
        if not track:
            raise ValidationError(f"Track not found: {track_id}")
        if track.get("locked"):
            raise ValidationError("Unlock the timeline lane before ripple deleting a clip")
        segment_index = next((index for index, item in enumerate(track.get("segments", [])) if item.get("segment_id") == segment_id), None)
        if segment_index is None:
            raise ValidationError(f"Segment not found: {segment_id}")
        segment = track["segments"][segment_index]
        if segment.get("locked"):
            raise ValidationError("Unlock the clip before ripple deleting it")

        start_time = float(segment.get("start_time", 0.0) or 0.0)
        duration = max(0.0, float(segment.get("duration", 0.0) or 0.0))
        end_time = start_time + duration
        removed_segment = track["segments"].pop(segment_index)
        normalize_seconds = getattr(self, "_normalize_timeline_seconds", lambda value: round(float(value), 3))
        shifted_count = 0
        for item in track.get("segments", []):
            item_start = float(item.get("start_time", 0.0) or 0.0)
            if item_start >= end_time - 1e-6:
                item["start_time"] = normalize_seconds(max(0.0, item_start - duration))
                shifted_count += 1
        track["segments"] = sorted(
            track.get("segments", []),
            key=lambda item: (float(item.get("start_time", 0.0) or 0.0), str(item.get("segment_id") or "")),
        )
        project["total_duration"] = self._calculate_total_duration(project.get("tracks", []))
        self._touch_timeline_project(project_data, project)
        self._save_project_to_file(project_id)
        return {
            "project_id": project_id,
            "track_id": track_id,
            "segment_id": segment_id,
            "removed_segment": removed_segment,
            "shifted_segment_count": shifted_count,
            "shift_seconds": normalize_seconds(duration),
            "message": "Clip ripple deleted successfully",
        }

    def reorder_track(self, project_id: str, track_id: str, direction: str) -> Dict[str, Any]:
        """Move one timeline lane by one position."""
        if project_id not in self.active_projects and not self._load_project_from_file(project_id):
            raise ValidationError(f"Timeline project not found: {project_id}")
        normalized_direction = str(direction or "").strip().lower()
        if normalized_direction not in {"up", "down"}:
            raise ValidationError("Track direction must be up or down")
        project_data = self.active_projects[project_id]
        project = project_data["project"]
        tracks = project.get("tracks", [])
        current_index = next((index for index, item in enumerate(tracks) if item.get("track_id") == track_id), None)
        if current_index is None:
            raise ValidationError(f"Track not found: {track_id}")
        if tracks[current_index].get("locked"):
            raise ValidationError("Unlock the timeline lane before moving it")
        target_index = current_index - 1 if normalized_direction == "up" else current_index + 1
        if target_index < 0 or target_index >= len(tracks):
            return {
                "project_id": project_id,
                "track_id": track_id,
                "track_index": current_index,
                "message": "Track is already at that edge",
            }
        tracks[current_index], tracks[target_index] = tracks[target_index], tracks[current_index]
        self._touch_timeline_project(project_data, project)
        self._save_project_to_file(project_id)
        return {
            "project_id": project_id,
            "track_id": track_id,
            "track_index": target_index,
            "message": f"Track moved {normalized_direction}",
        }

    def delete_track(self, project_id: str, track_id: str) -> Dict[str, Any]:
        """Remove one timeline lane while leaving referenced media files untouched."""
        if project_id not in self.active_projects and not self._load_project_from_file(project_id):
            raise ValidationError(f"Timeline project not found: {project_id}")
        project_data = self.active_projects[project_id]
        project = project_data["project"]
        tracks = project.get("tracks", [])
        track_index = next((index for index, item in enumerate(tracks) if item.get("track_id") == track_id), None)
        if track_index is None:
            raise ValidationError(f"Track not found: {track_id}")
        if tracks[track_index].get("locked"):
            raise ValidationError("Unlock the timeline lane before removing it")
        removed_track = tracks.pop(track_index)
        project["total_duration"] = self._calculate_total_duration(tracks)
        self._touch_timeline_project(project_data, project)
        self._save_project_to_file(project_id)
        return {
            "project_id": project_id,
            "track_id": track_id,
            "removed_track_name": removed_track.get("track_name") or "Timeline lane",
            "removed_segment_count": len(removed_track.get("segments", [])),
            "message": "Timeline lane removed successfully",
        }

    def duplicate_segment(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        *,
        start_time: Optional[float] = None,
        ripple_dialogue: bool = True,
    ) -> Dict[str, Any]:
        """Duplicate a clip atomically while preserving its existing media."""
        if project_id not in self.active_projects:
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        project_data = self.active_projects[project_id]
        project = project_data["project"]
        track = next((item for item in project.get("tracks", []) if item.get("track_id") == track_id), None)
        if not track:
            raise ValidationError(f"Track not found: {track_id}")
        if track.get("locked"):
            raise ValidationError("Unlock the timeline lane before duplicating a clip")

        segment = next((item for item in track.get("segments", []) if item.get("segment_id") == segment_id), None)
        if not segment:
            raise ValidationError(f"Segment not found: {segment_id}")

        duration = max(0.1, float(segment.get("duration", 0.1) or 0.1))
        duplicate_start = (
            float(start_time)
            if start_time is not None
            else float(segment.get("start_time", 0.0) or 0.0) + duration
        )
        if duplicate_start < 0:
            raise ValidationError("Duplicate start time must be non-negative")
        normalize_seconds = getattr(self, "_normalize_timeline_seconds", lambda value: round(float(value), 3))
        duplicate_start = normalize_seconds(duplicate_start)
        duplicate_end = duplicate_start + duration

        media_type = str(getattr(track.get("track_type"), "value", track.get("track_type") or "dialogue"))
        ripple_count = 0
        ripple_seconds = 0.0
        if media_type == "dialogue":
            later_segments = sorted(
                (
                    item for item in track.get("segments", [])
                    if item.get("segment_id") != segment_id
                    and float(item.get("start_time", 0.0) or 0.0) >= duplicate_start - 1e-6
                ),
                key=lambda item: float(item.get("start_time", 0.0) or 0.0),
            )
            next_start = float(later_segments[0].get("start_time", 0.0) or 0.0) if later_segments else None
            required_shift = max(0.0, duplicate_end - next_start) if next_start is not None else 0.0
            if required_shift > 1e-6 and not ripple_dialogue:
                raise ValidationError("The duplicate would overlap a later dialogue clip. Enable dialogue ripple or choose another start time.")
            if required_shift > 1e-6:
                ripple_seconds = normalize_seconds(required_shift)
                for item in later_segments:
                    item["start_time"] = normalize_seconds(float(item.get("start_time", 0.0) or 0.0) + ripple_seconds)
                    ripple_count += 1

        duplicated = copy.deepcopy(segment)
        duplicated["segment_id"] = str(uuid.uuid4())
        duplicated["start_time"] = duplicate_start
        duplicated["locked"] = False

        take_id_map: Dict[str, str] = {}
        for take in duplicated.get("takes") or []:
            old_take_id = str(take.get("take_id") or "")
            new_take_id = str(uuid.uuid4())
            take["take_id"] = new_take_id
            take["locked"] = False
            if old_take_id:
                take_id_map[old_take_id] = new_take_id
        duplicated["active_take_id"] = take_id_map.get(str(duplicated.get("active_take_id") or ""))

        # A duplicate is an arrangement edit, not a second copy of the authored
        # Script Canvas line. This avoids one source line controlling two clips.
        for key in (
            "script_canvas_line_id",
            "script_canvas_line_index",
            "script_canvas_marker_index",
            "script_canvas_marker_char_index",
            "script_canvas_marker_word_index",
            "script_canvas_marker_anchor_text",
            "script_canvas_marker_kind",
            "script_canvas_marker_duration_mode",
        ):
            duplicated[key] = None

        track.setdefault("segments", []).append(duplicated)
        track["segments"].sort(key=lambda item: float(item.get("start_time", 0.0) or 0.0))
        project["total_duration"] = self._calculate_total_duration(project.get("tracks", []))
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        self._save_project_to_file(project_id)

        return {
            "segment": duplicated,
            "ripple_shifted_segment_count": ripple_count,
            "ripple_shift_seconds": ripple_seconds,
            "message": "Segment duplicated successfully",
        }

    def move_segment_to_track(
        self,
        project_id: str,
        source_track_id: str,
        target_track_id: str,
        segment_id: str,
        new_start_time: Optional[float] = None
    ) -> Dict[str, Any]:
        """
        Move a segment from one track to another.

        Args:
            project_id: ID of the timeline project
            source_track_id: ID of the source track
            target_track_id: ID of the target track
            segment_id: ID of the segment to move
            new_start_time: Optional new start time for the segment

        Returns:
            Dict: Move result
        """
        if project_id not in self.active_projects:
            # Try to load from file
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        project_data = self.active_projects[project_id]
        project = project_data["project"]

        # Find the source track
        source_track = None
        for t in project["tracks"]:
            if t["track_id"] == source_track_id:
                source_track = t
                break

        if not source_track:
            raise ValidationError(f"Source track not found: {source_track_id}")

        # Find the target track
        target_track = None
        for t in project["tracks"]:
            if t["track_id"] == target_track_id:
                target_track = t
                break

        if not target_track:
            raise ValidationError(f"Target track not found: {target_track_id}")

        # Find and remove the segment from source track
        segment_index = None
        segment = None
        for i, s in enumerate(source_track["segments"]):
            if s["segment_id"] == segment_id:
                segment_index = i
                segment = s
                break

        if segment is None:
            raise ValidationError(f"Segment not found: {segment_id}")

        # Remove segment from source track
        removed_segment = source_track["segments"].pop(segment_index)

        # Update speaker filename if tracks have different speakers
        if source_track["speaker_filename"] != target_track["speaker_filename"]:
            removed_segment["speaker_filename"] = target_track["speaker_filename"]
            # Clear audio filename since it was generated for a different speaker
            removed_segment["audio_filename"] = None
            removed_segment["active_take_id"] = None
            removed_segment["locked"] = False

        # Update start time if provided
        if new_start_time is not None:
            removed_segment["start_time"] = self._normalize_timeline_seconds(new_start_time)

        # Check for overlapping segments in target track
        for s in target_track["segments"]:
            if self._segments_overlap(
                removed_segment["start_time"],
                removed_segment["duration"],
                s["start_time"],
                s["duration"],
            ):
                raise ValidationError(f"Segment overlaps with existing segment at {s['start_time']}")

        # Add segment to target track
        target_track["segments"].append(removed_segment)

        # Sort segments by start time
        target_track["segments"].sort(key=lambda x: x["start_time"])

        # Update project metadata
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

        # Save project to file
        self._save_project_to_file(project_id)

        print(f"DEBUG: TimelineService - Moved segment {segment_id} from track {source_track_id} to track {target_track_id}")

        return {
            "segment_id": segment_id,
            "source_track_id": source_track_id,
            "target_track_id": target_track_id,
            "project_id": project_id,
            "moved_segment": removed_segment,
            "message": "Segment moved successfully"
        }

    def toggle_track_mute(
        self,
        project_id: str,
        track_id: str
    ) -> Dict[str, Any]:
        """
        Toggle the mute state of a track.

        Args:
            project_id: ID of the timeline project
            track_id: ID of the track

        Returns:
            Dict: Toggle result
        """
        if project_id not in self.active_projects:
            # Try to load from file
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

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

        # Toggle mute state
        track["muted"] = not track.get("muted", False)

        # Update project metadata
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

        # Save project to file
        self._save_project_to_file(project_id)

        print(f"DEBUG: TimelineService - Toggled mute for track {track_id} to {track['muted']}")

        return {
            "track_id": track_id,
            "project_id": project_id,
            "muted": track["muted"],
            "message": f"Track {'muted' if track['muted'] else 'unmuted'} successfully"
        }

    def toggle_track_solo(
        self,
        project_id: str,
        track_id: str
    ) -> Dict[str, Any]:
        """
        Toggle the solo state of a track.

        Args:
            project_id: ID of the timeline project
            track_id: ID of the track

        Returns:
            Dict: Toggle result
        """
        if project_id not in self.active_projects:
            # Try to load from file
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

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

        # Toggle solo state
        track["solo"] = not track.get("solo", False)

        # Update project metadata
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

        # Save project to file
        self._save_project_to_file(project_id)

        print(f"DEBUG: TimelineService - Toggled solo for track {track_id} to {track['solo']}")

        return {
            "track_id": track_id,
            "project_id": project_id,
            "solo": track["solo"],
            "message": f"Track {'soloed' if track['solo'] else 'unsoloed'} successfully"
        }

    def update_track_volume(
        self,
        project_id: str,
        track_id: str,
        volume: float
    ) -> Dict[str, Any]:
        """
        Update the playback volume for a track.

        Args:
            project_id: ID of the timeline project
            track_id: ID of the track
            volume: Linear playback multiplier for the track

        Returns:
            Dict: Updated track volume information
        """
        if project_id not in self.active_projects:
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        try:
            volume = float(volume)
        except (TypeError, ValueError):
            raise ValidationError("Track volume must be a number")
        if volume < 0 or volume > 2:
            raise ValidationError("Track volume must be between 0 and 2")

        project_data = self.active_projects[project_id]
        project = project_data["project"]

        track = None
        for t in project["tracks"]:
            if t["track_id"] == track_id:
                track = t
                break

        if not track:
            raise ValidationError(f"Track not found: {track_id}")

        track["volume"] = volume
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

        self._save_project_to_file(project_id)

        print(f"DEBUG: TimelineService - Updated volume for track {track_id} to {track['volume']}")

        return {
            "track_id": track_id,
            "project_id": project_id,
            "volume": track["volume"],
            "message": "Track volume updated successfully"
        }

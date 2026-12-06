"""Emotion timeline mixin for TimelineService."""

import time
from typing import Any, Dict, List, Optional

from ..exceptions import TimelineError, ValidationError
from ..models import TimelineSegment, EmotionInterpolationType


class TimelineEmotionMixin:
    """Emotion keyframe and interpolation operations for timeline segments."""
    def add_emotion_keyframe_to_segment(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        timestamp: float,
        emotion_vectors: List[float],
        interpolation_type: str = "linear",
        transition_duration: Optional[float] = None
    ) -> Dict[str, Any]:
        """
        Add an emotion keyframe to a segment.

        Args:
            project_id: ID of the timeline project
            track_id: ID of the track
            segment_id: ID of the segment
            timestamp: Timestamp in seconds from segment start
            emotion_vectors: 8-dimensional emotion vector
            interpolation_type: Type of interpolation to use
            transition_duration: Duration of transition in seconds

        Returns:
            Dict: Result with keyframe information
        """
        if not self.emotion_service:
            raise TimelineError("Emotion service not available")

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

        # Convert segment dict to TimelineSegment object
        segment_obj = TimelineSegment(**segment)

        # Convert interpolation type string to enum
        try:
            interpolation_enum = EmotionInterpolationType(interpolation_type)
        except ValueError:
            raise ValidationError(f"Invalid interpolation type: {interpolation_type}")

        # Add keyframe using emotion service
        result = self.emotion_service.add_keyframe_to_segment(
            segment=segment_obj,
            timestamp=timestamp,
            emotion_vectors=emotion_vectors,
            interpolation_type=interpolation_enum,
            transition_duration=transition_duration
        )

        # Update segment in track
        for i, s in enumerate(track["segments"]):
            if s["segment_id"] == segment_id:
                track["segments"][i] = segment_obj.model_dump()
                break

        # Update project metadata
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

        # Save project to file
        self._save_project_to_file(project_id)

        print(f"DEBUG: TimelineService - Added emotion keyframe {result['keyframe_id']} to segment {segment_id}")

        return {
            "project_id": project_id,
            "track_id": track_id,
            "segment_id": segment_id,
            **result
        }

    def update_emotion_keyframe_in_segment(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        keyframe_id: str,
        emotion_vectors: Optional[List[float]] = None,
        interpolation_type: Optional[str] = None,
        transition_duration: Optional[float] = None,
        timestamp: Optional[float] = None
    ) -> Dict[str, Any]:
        """
        Update an emotion keyframe in a segment.

        Args:
            project_id: ID of the timeline project
            track_id: ID of the track
            segment_id: ID of the segment
            keyframe_id: ID of the keyframe to update
            emotion_vectors: New emotion vectors (optional)
            interpolation_type: New interpolation type (optional)
            transition_duration: New transition duration (optional)
            timestamp: New timestamp (optional)

        Returns:
            Dict: Result with updated keyframe information
        """
        if not self.emotion_service:
            raise TimelineError("Emotion service not available")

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

        # Convert segment dict to TimelineSegment object
        segment_obj = TimelineSegment(**segment)

        # Convert interpolation type string to enum if provided
        interpolation_enum = None
        if interpolation_type is not None:
            try:
                interpolation_enum = EmotionInterpolationType(interpolation_type)
            except ValueError:
                raise ValidationError(f"Invalid interpolation type: {interpolation_type}")

        # Update keyframe using emotion service
        result = self.emotion_service.update_keyframe_in_segment(
            segment=segment_obj,
            keyframe_id=keyframe_id,
            emotion_vectors=emotion_vectors,
            interpolation_type=interpolation_enum,
            transition_duration=transition_duration,
            timestamp=timestamp
        )

        # Update segment in track
        for i, s in enumerate(track["segments"]):
            if s["segment_id"] == segment_id:
                track["segments"][i] = segment_obj.model_dump()
                break

        # Update project metadata
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

        # Save project to file
        self._save_project_to_file(project_id)

        print(f"DEBUG: TimelineService - Updated emotion keyframe {keyframe_id} in segment {segment_id}")

        return {
            "project_id": project_id,
            "track_id": track_id,
            "segment_id": segment_id,
            **result
        }

    def remove_emotion_keyframe_from_segment(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        keyframe_id: str
    ) -> Dict[str, Any]:
        """
        Remove an emotion keyframe from a segment.

        Args:
            project_id: ID of the timeline project
            track_id: ID of the track
            segment_id: ID of the segment
            keyframe_id: ID of the keyframe to remove

        Returns:
            Dict: Result with removed keyframe information
        """
        if not self.emotion_service:
            raise TimelineError("Emotion service not available")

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

        # Convert segment dict to TimelineSegment object
        segment_obj = TimelineSegment(**segment)

        # Remove keyframe using emotion service
        result = self.emotion_service.remove_keyframe_from_segment(
            segment=segment_obj,
            keyframe_id=keyframe_id
        )

        # Update segment in track
        for i, s in enumerate(track["segments"]):
            if s["segment_id"] == segment_id:
                track["segments"][i] = segment_obj.model_dump()
                break

        # Update project metadata
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

        # Save project to file
        self._save_project_to_file(project_id)

        print(f"DEBUG: TimelineService - Removed emotion keyframe {keyframe_id} from segment {segment_id}")

        return {
            "project_id": project_id,
            "track_id": track_id,
            "segment_id": segment_id,
            **result
        }

    def get_emotion_timeline_for_segment(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        sample_rate: int = 10
    ) -> Dict[str, Any]:
        """
        Get emotion timeline data for a segment.

        Args:
            project_id: ID of the timeline project
            track_id: ID of the track
            segment_id: ID of the segment
            sample_rate: Number of samples per second

        Returns:
            Dict: Emotion timeline data
        """
        if not self.emotion_service:
            raise TimelineError("Emotion service not available")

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

        # Convert segment dict to TimelineSegment object
        segment_obj = TimelineSegment(**segment)

        # Generate emotion timeline using emotion service
        timeline = self.emotion_service.generate_emotion_timeline(
            segment=segment_obj,
            sample_rate=sample_rate
        )

        return {
            "project_id": project_id,
            "track_id": track_id,
            "segment_id": segment_id,
            "segment_duration": segment_obj.duration,
            "emotion_timeline_enabled": segment_obj.emotion_timeline_enabled,
            "keyframe_count": len(segment_obj.emotion_keyframes),
            "sample_rate": sample_rate,
            "timeline": timeline
        }

    def calculate_emotion_at_timestamp(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        timestamp: float
    ) -> Dict[str, Any]:
        """
        Calculate emotion vector at a specific timestamp within a segment.

        Args:
            project_id: ID of the timeline project
            track_id: ID of the track
            segment_id: ID of the segment
            timestamp: Timestamp in seconds from segment start

        Returns:
            Dict: Emotion vector at the specified timestamp
        """
        if not self.emotion_service:
            raise TimelineError("Emotion service not available")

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

        # Convert segment dict to TimelineSegment object
        segment_obj = TimelineSegment(**segment)

        # Calculate emotion at timestamp using emotion service
        emotion_vectors = self.emotion_service.calculate_emotion_at_timestamp(
            segment=segment_obj,
            timestamp=timestamp
        )

        return {
            "project_id": project_id,
            "track_id": track_id,
            "segment_id": segment_id,
            "timestamp": timestamp,
            "emotion_vectors": emotion_vectors
        }

    def preview_emotion_keyframe_change(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        keyframe_id: str,
        preview_duration: float = 2.0
    ) -> Dict[str, Any]:
        """
        Generate a preview of emotion change around a keyframe.

        Args:
            project_id: ID of the timeline project
            track_id: ID of the track
            segment_id: ID of the segment
            keyframe_id: ID of the keyframe to preview
            preview_duration: Duration of preview in seconds (before and after)

        Returns:
            Dict: Preview data with emotion timeline
        """
        if not self.emotion_service:
            raise TimelineError("Emotion service not available")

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

        # Convert segment dict to TimelineSegment object
        segment_obj = TimelineSegment(**segment)

        # Generate preview using emotion service
        preview = self.emotion_service.preview_emotion_change(
            segment=segment_obj,
            keyframe_id=keyframe_id,
            preview_duration=preview_duration
        )

        return {
            "project_id": project_id,
            "track_id": track_id,
            "segment_id": segment_id,
            **preview
        }

    def calculate_segment_transition(
        self,
        project_id: str,
        from_track_id: str,
        from_segment_id: str,
        to_track_id: str,
        to_segment_id: str,
        transition_duration: float = 1.0
    ) -> Dict[str, Any]:
        """
        Calculate emotion transition between two segments.

        Args:
            project_id: ID of the timeline project
            from_track_id: ID of the source track
            from_segment_id: ID of the source segment
            to_track_id: ID of the target track
            to_segment_id: ID of the target segment
            transition_duration: Duration of transition in seconds

        Returns:
            Dict: Transition timeline data
        """
        if not self.emotion_service:
            raise TimelineError("Emotion service not available")

        if project_id not in self.active_projects:
            # Try to load from file
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        project_data = self.active_projects[project_id]
        project = project_data["project"]

        # Find the source track
        from_track = None
        for t in project["tracks"]:
            if t["track_id"] == from_track_id:
                from_track = t
                break

        if not from_track:
            raise ValidationError(f"Source track not found: {from_track_id}")

        # Find the source segment
        from_segment = None
        for s in from_track["segments"]:
            if s["segment_id"] == from_segment_id:
                from_segment = s
                break

        if not from_segment:
            raise ValidationError(f"Source segment not found: {from_segment_id}")

        # Find the target track
        to_track = None
        for t in project["tracks"]:
            if t["track_id"] == to_track_id:
                to_track = t
                break

        if not to_track:
            raise ValidationError(f"Target track not found: {to_track_id}")

        # Find the target segment
        to_segment = None
        for s in to_track["segments"]:
            if s["segment_id"] == to_segment_id:
                to_segment = s
                break

        if not to_segment:
            raise ValidationError(f"Target segment not found: {to_segment_id}")

        # Convert segments to TimelineSegment objects
        from_segment_obj = TimelineSegment(**from_segment)
        to_segment_obj = TimelineSegment(**to_segment)

        # Calculate transition using emotion service
        transition_timeline = self.emotion_service.calculate_segment_transition(
            from_segment=from_segment_obj,
            to_segment=to_segment_obj,
            transition_duration=transition_duration
        )

        return {
            "project_id": project_id,
            "from_track_id": from_track_id,
            "from_segment_id": from_segment_id,
            "to_track_id": to_track_id,
            "to_segment_id": to_segment_id,
            "transition_duration": transition_duration,
            "transition_timeline": transition_timeline
        }

import pytest

from backend.api.exceptions import ValidationError
from backend.api.models import TimelineMediaType, TimelineSegmentRequest
from backend.api.services.timeline_service import TimelineService
from backend.api.services.timeline_video_export_service import TimelineVideoExportService


def build_visual_timeline(tmp_path):
    service = TimelineService()
    service.timeline_dir = tmp_path / "timeline_projects"
    service.timeline_dir.mkdir(parents=True, exist_ok=True)
    project_id = service.create_timeline_project("Visual Planning Contract")["project_id"]
    track_id = service.add_track_to_project(
        project_id,
        track_name="Visual Plan",
        track_type="visual",
    )["track_id"]
    return service, project_id, track_id


def test_visual_placeholder_request_is_explicit():
    request = TimelineSegmentRequest(
        track_id="visual-track",
        text="Mara watches the lighthouse beam cross the fog.",
        segment_type=TimelineMediaType.VISUAL,
        start_time=2.0,
        duration=4.5,
        visual_placeholder=True,
    )

    assert request.visual_placeholder is True
    assert request.visual_filename is None


def test_visual_placeholder_can_be_saved_without_generated_media(tmp_path):
    service, project_id, track_id = build_visual_timeline(tmp_path)

    result = service.add_segment_to_track(
        project_id,
        track_id,
        text="Mara watches the lighthouse beam cross the fog.",
        start_time=2.0,
        duration=4.5,
        segment_type="visual",
        visual_placeholder=True,
        visual_provenance={
            "production_studio_shot_id": "shot-one",
            "source_timeline_segment_id": "line-one",
        },
    )

    project = service.get_timeline_project(project_id)["project"]
    segment = next(
        item
        for track in project["tracks"]
        for item in track["segments"]
        if item["segment_id"] == result["segment_id"]
    )
    assert segment["segment_type"] == TimelineMediaType.VISUAL
    assert segment["visual_placeholder"] is True
    assert segment["visual_filename"] is None
    assert segment["visual_provenance"]["production_studio_shot_id"] == "shot-one"


def test_visual_segment_without_media_or_placeholder_is_rejected(tmp_path):
    service, project_id, track_id = build_visual_timeline(tmp_path)

    with pytest.raises(ValidationError, match="Choose a generated or imported visual"):
        service.add_segment_to_track(
            project_id,
            track_id,
            text="Unresolved visual",
            start_time=0.0,
            duration=3.0,
            segment_type="visual",
        )


def test_resolving_visual_media_clears_placeholder_state(tmp_path):
    service, project_id, track_id = build_visual_timeline(tmp_path)
    result = service.add_segment_to_track(
        project_id,
        track_id,
        text="Planned lighthouse shot",
        start_time=0.0,
        duration=3.0,
        segment_type="visual",
        visual_placeholder=True,
    )

    service.update_segment_properties(
        project_id,
        track_id,
        result["segment_id"],
        {"visual_filename": "resolved-shot.png"},
    )

    project = service.get_timeline_project(project_id)["project"]
    segment = next(item for item in project["tracks"][0]["segments"] if item["segment_id"] == result["segment_id"])
    assert segment["visual_filename"] == "resolved-shot.png"
    assert segment["visual_placeholder"] is False


def test_video_export_rejects_planned_visual_placeholder(tmp_path):
    with pytest.raises(ValidationError, match="missing its source filename"):
        TimelineVideoExportService(tmp_path / "outputs").collect_visual_clips({
            "tracks": [{
                "track_id": "visual-track",
                "track_type": "visual",
                "segments": [{
                    "segment_id": "shot-one",
                    "segment_type": "visual",
                    "visual_placeholder": True,
                    "duration": 3.0,
                }],
            }],
        })

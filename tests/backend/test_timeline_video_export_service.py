from pathlib import Path
import shutil
import subprocess
from types import SimpleNamespace

import pytest
from pydantic import ValidationError as PydanticValidationError

from backend.api.exceptions import ValidationError
from backend.api.models import TimelineMediaType, TimelineSegment, TimelineSegmentRequest, VisualMediaType
from backend.api.services.timeline_service import TimelineService
import backend.api.services.timeline_video_export_service as video_module
from backend.api.services.timeline_video_export_service import TimelineVideoExportService


def test_visual_timeline_contract_preserves_motion_and_provenance():
    segment = TimelineSegment(
        segment_id="shot-1",
        text="Lighthouse at dawn",
        speaker_filename="",
        segment_type=TimelineMediaType.VISUAL,
        start_time=1.5,
        duration=4.0,
        visual_filename="visual.png",
        visual_media_type=VisualMediaType.IMAGE,
        visual_motion="push_in",
        visual_fit="cover",
        visual_scale=1.35,
        visual_position_x=0.2,
        visual_position_y=0.8,
        visual_transition="fade_black",
        visual_fade_seconds=0.4,
        visual_provenance={"model_id": "z-image-turbo"},
    )
    request = TimelineSegmentRequest(
        track_id="visual-track",
        text="Lighthouse at dawn",
        segment_type=TimelineMediaType.VISUAL,
        start_time=0.0,
        duration=4.0,
        visual_filename="visual.png",
        visual_motion="pan_left",
        visual_transition="cut",
        visual_scale=1.2,
        visual_position_x=0.75,
        visual_position_y=0.25,
    )

    assert segment.segment_type == TimelineMediaType.VISUAL
    assert segment.visual_motion.value == "push_in"
    assert segment.visual_provenance["model_id"] == "z-image-turbo"
    assert segment.visual_scale == 1.35
    assert segment.visual_position_x == 0.2
    assert segment.visual_position_y == 0.8
    assert segment.visual_transition.value == "fade_black"
    assert request.visual_motion.value == "pan_left"
    assert request.visual_transition.value == "cut"
    assert request.visual_media_type == VisualMediaType.IMAGE
    assert request.visual_scale == 1.2
    assert request.visual_position_x == 0.75
    assert request.visual_position_y == 0.25

    with pytest.raises(PydanticValidationError):
        TimelineSegmentRequest(
            track_id="visual-track",
            text="Invalid transition",
            segment_type=TimelineMediaType.VISUAL,
            duration=1,
            visual_transition="spin_around",
        )


def test_text_overlay_timeline_contract_preserves_export_styling():
    caption = TimelineSegment(
        segment_id="caption-1",
        text="Call me Ishmael.",
        speaker_filename="",
        segment_type=TimelineMediaType.CAPTION,
        start_time=1.25,
        duration=2.5,
        text_overlay_position="bottom",
        text_overlay_alignment="center",
        text_overlay_font_size=46,
        text_overlay_text_color="#F8FAFC",
        text_overlay_background_color="#020617",
        text_overlay_background_opacity=0.7,
        text_overlay_source_segment_id="line-1",
    )

    assert caption.segment_type == TimelineMediaType.CAPTION
    assert caption.text_overlay_position.value == "bottom"
    assert caption.text_overlay_alignment.value == "center"
    assert caption.text_overlay_font_size == 46
    assert caption.text_overlay_source_segment_id == "line-1"

    with pytest.raises(PydanticValidationError):
        TimelineSegmentRequest(
            track_id="captions",
            text="Invalid",
            segment_type=TimelineMediaType.CAPTION,
            duration=1,
            text_overlay_font_size=500,
        )


def test_video_export_collects_only_visual_clips_from_known_asset_roots(tmp_path, monkeypatch):
    generated = tmp_path / "generated"
    imported = tmp_path / "imported"
    generated.mkdir()
    imported.mkdir()
    (generated / "visual.png").write_bytes(b"image")
    monkeypatch.setattr(video_module, "VISUAL_ASSETS_DIR", generated)
    monkeypatch.setattr(video_module, "VISUAL_IMPORTS_DIR", imported)
    service = TimelineVideoExportService(tmp_path / "outputs")

    clips = service.collect_visual_clips({
        "tracks": [
            {
                "track_id": "visual-track",
                "track_type": "visual",
                "segments": [
                    {
                        "segment_id": "shot-1",
                        "segment_type": "visual",
                        "visual_filename": "visual.png",
                        "start_time": 2.0,
                        "duration": 5.0,
                        "visual_motion": "pan_right",
                        "visual_scale": 1.6,
                        "visual_position_x": 0.15,
                        "visual_position_y": 0.85,
                        "visual_transition": "fade_white",
                    }
                ],
            },
            {
                "track_id": "voice-track",
                "track_type": "dialogue",
                "segments": [{"segment_id": "line-1", "duration": 1.0}],
            },
        ]
    })

    assert len(clips) == 1
    assert clips[0]["path"] == generated / "visual.png"
    assert clips[0]["motion"] == "pan_right"
    assert clips[0]["scale"] == 1.6
    assert clips[0]["position_x"] == 0.15
    assert clips[0]["position_y"] == 0.85
    assert clips[0]["transition"] == "fade_white"


def test_video_export_builds_distinct_visual_transition_filters():
    service = TimelineVideoExportService()
    base = {"fade_seconds": 0.4}

    cut = service._transition_filter({**base, "transition": "cut"}, 2.0)
    crossfade = service._transition_filter({**base, "transition": "crossfade"}, 2.0)
    fade_black = service._transition_filter({**base, "transition": "fade_black"}, 2.0)
    fade_white = service._transition_filter({**base, "transition": "fade_white"}, 2.0)

    assert cut == ",format=rgba"
    assert "alpha=1" in crossfade
    assert "color=black" in fade_black and "alpha=1" not in fade_black
    assert "color=white" in fade_white and "alpha=1" not in fade_white


def test_video_export_collects_active_titles_and_captions():
    overlays = TimelineVideoExportService.collect_text_overlays(TimelineVideoExportService(), {
        "tracks": [
            {
                "track_id": "titles",
                "track_type": "title",
                "segments": [{
                    "segment_id": "title-1",
                    "segment_type": "title",
                    "text": "Chapter One",
                    "start_time": 0,
                    "duration": 3,
                    "text_overlay_font_size": 80,
                }],
            },
            {
                "track_id": "captions",
                "track_type": "caption",
                "segments": [{
                    "segment_id": "caption-1",
                    "segment_type": "caption",
                    "text": "Call me Ishmael.",
                    "start_time": 3,
                    "duration": 2,
                    "text_overlay_source_segment_id": "line-1",
                }],
            },
            {
                "track_id": "hidden-captions",
                "track_type": "caption",
                "muted": True,
                "segments": [{"segment_id": "hidden", "segment_type": "caption", "text": "Hidden", "duration": 1}],
            },
        ],
    })

    assert [overlay["kind"] for overlay in overlays] == ["title", "caption"]
    assert overlays[0]["font_size"] == 80
    assert overlays[1]["position"] == "bottom"
    assert overlays[1]["source_segment_id"] == "line-1"


def test_video_export_builds_timed_drawtext_filters_and_cleans_text_files(tmp_path):
    service = TimelineVideoExportService(tmp_path)
    overlays = service.collect_text_overlays({
        "tracks": [{
            "track_id": "captions",
            "track_type": "caption",
            "segments": [{
                "segment_id": "caption-1",
                "segment_type": "caption",
                "text": "A caption with punctuation: yes, it works.",
                "start_time": 1.25,
                "duration": 2.5,
                "text_overlay_position": "bottom",
                "text_overlay_alignment": "right",
                "text_overlay_font_size": 44,
                "text_overlay_text_color": "#FFFFFF",
                "text_overlay_background_color": "#000000",
                "text_overlay_background_opacity": 0.6,
            }],
        }],
    })
    text_paths = service._prepare_text_overlay_files(overlays, width=1920, height=1080)
    try:
        filter_graph, label = service._build_filter_graph(
            [],
            overlays,
            width=1920,
            height=1080,
            fps=30,
            duration=5,
            background_color="#0b1020",
        )
        assert "drawtext=" in filter_graph
        assert "between(t,1.250,3.750)" in filter_graph
        assert "w-text_w" in filter_graph
        assert "boxcolor=0x000000@0.600" in filter_graph
        assert label == "textmix0"
        assert text_paths[0].read_text(encoding="utf-8").startswith("A caption")
    finally:
        for text_path in text_paths:
            text_path.unlink(missing_ok=True)
    assert not list(tmp_path.glob(".video-overlay-*.txt"))


def test_video_export_builds_bounded_export_framing_for_stills_and_video():
    cover = TimelineVideoExportService._framing_filter(
        {"fit": "cover", "scale": 1.5, "position_x": 0.25, "position_y": 0.75},
        1920,
        1080,
    )
    contain = TimelineVideoExportService._framing_filter(
        {"fit": "contain", "scale": 1.25, "position_x": 0.4, "position_y": 0.6},
        1920,
        1080,
    )
    legacy_invalid = TimelineVideoExportService._framing_filter(
        {"fit": "cover", "scale": float("nan"), "position_x": float("inf"), "position_y": -4},
        1920,
        1080,
    )

    assert "1920*1.5000" in cover
    assert "(iw-1920)*0.2500" in cover
    assert "(ih-1080)*0.7500" in cover
    assert "pad=1920:1080" in contain
    assert "iw*1.2500" in contain
    assert "(iw-1920)*0.4000" in contain
    assert "(ih-1080)*0.6000" in contain
    assert "nan" not in legacy_invalid.lower()
    assert "inf" not in legacy_invalid.lower()
    assert "1920*1.0000" in legacy_invalid
    assert "(iw-1920)*0.5000" in legacy_invalid
    assert "(ih-1080)*0.0000" in legacy_invalid


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="FFmpeg is not installed")
def test_video_export_renders_zoomed_focused_still_with_real_ffmpeg(tmp_path, monkeypatch):
    generated = tmp_path / "generated"
    imported = tmp_path / "imported"
    output = tmp_path / "outputs"
    generated.mkdir()
    imported.mkdir()
    source = generated / "focus-source.png"
    created = subprocess.run(
        [
            shutil.which("ffmpeg"),
            "-hide_banner",
            "-loglevel", "error",
            "-y",
            "-f", "lavfi",
            "-i", "testsrc2=size=800x400:rate=1",
            "-frames:v", "1",
            "-threads", "1",
            str(source),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert created.returncode == 0, created.stderr
    monkeypatch.setattr(video_module, "VISUAL_ASSETS_DIR", generated)
    monkeypatch.setattr(video_module, "VISUAL_IMPORTS_DIR", imported)

    result = TimelineVideoExportService(output).export(
        "framing-smoke",
        {
            "total_duration": 1.0,
            "tracks": [{
                "track_id": "visual-track",
                "track_type": "visual",
                "segments": [{
                    "segment_id": "shot-1",
                    "segment_type": "visual",
                    "visual_filename": source.name,
                    "start_time": 0.0,
                    "duration": 1.0,
                    "visual_fit": "cover",
                    "visual_scale": 1.75,
                    "visual_position_x": 0.8,
                    "visual_position_y": 0.2,
                    "visual_fade_seconds": 0,
                }],
            }],
        },
        {"output_filename": "framing-smoke.mp4", "width": 640, "height": 360, "fps": 24},
    )

    output_path = Path(result["output_path"])
    assert output_path.is_file()
    assert output_path.stat().st_size > 0
    assert result["duration"] == 1.0


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="FFmpeg is not installed")
def test_video_export_burns_title_and_caption_with_real_ffmpeg(tmp_path, monkeypatch):
    generated = tmp_path / "generated"
    imported = tmp_path / "imported"
    output = tmp_path / "outputs"
    generated.mkdir()
    imported.mkdir()
    source = generated / "overlay-source.png"
    created = subprocess.run(
        [
            shutil.which("ffmpeg"),
            "-hide_banner",
            "-loglevel", "error",
            "-y",
            "-f", "lavfi",
            "-i", "color=c=0x152238:size=640x360:rate=1",
            "-frames:v", "1",
            "-threads", "1",
            str(source),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert created.returncode == 0, created.stderr
    monkeypatch.setattr(video_module, "VISUAL_ASSETS_DIR", generated)
    monkeypatch.setattr(video_module, "VISUAL_IMPORTS_DIR", imported)

    result = TimelineVideoExportService(output).export(
        "overlay-smoke",
        {
            "total_duration": 2.0,
            "tracks": [
                {
                    "track_id": "visual-track",
                    "track_type": "visual",
                    "segments": [{
                        "segment_id": "shot-1",
                        "segment_type": "visual",
                        "visual_filename": source.name,
                        "start_time": 0.0,
                        "duration": 2.0,
                        "visual_transition": "fade_black",
                        "visual_fade_seconds": 0.2,
                    }],
                },
                {
                    "track_id": "titles",
                    "track_type": "title",
                    "segments": [{
                        "segment_id": "title-1",
                        "segment_type": "title",
                        "text": "Chapter One",
                        "start_time": 0.0,
                        "duration": 0.8,
                        "text_overlay_position": "center",
                        "text_overlay_font_size": 64,
                    }],
                },
                {
                    "track_id": "captions",
                    "track_type": "caption",
                    "segments": [{
                        "segment_id": "caption-1",
                        "segment_type": "caption",
                        "text": "Call me Ishmael.",
                        "start_time": 0.8,
                        "duration": 1.2,
                        "text_overlay_position": "bottom",
                        "text_overlay_font_size": 36,
                        "text_overlay_source_segment_id": "line-1",
                    }],
                },
            ],
        },
        {"output_filename": "overlay-smoke.mp4", "width": 640, "height": 360, "fps": 24},
    )

    output_path = Path(result["output_path"])
    manifest_path = output / "overlay-smoke.video.json"
    assert output_path.is_file()
    assert output_path.stat().st_size > 0
    assert manifest_path.is_file()
    manifest = manifest_path.read_text(encoding="utf-8")
    assert '"kind": "title"' in manifest
    assert '"kind": "caption"' in manifest
    assert '"source_segment_id": "line-1"' in manifest
    assert '"transition": "fade_black"' in manifest
    assert not list(output.glob(".video-overlay-*.txt"))


def test_timeline_visual_transform_properties_are_validated_before_persistence(monkeypatch):
    service = TimelineService()
    project_id = "visual-transform-project"
    service.active_projects[project_id] = {
        "project": {
            "project_id": project_id,
            "tracks": [{
                "track_id": "visual-track",
                "track_type": "visual",
                "segments": [{
                    "segment_id": "shot-1",
                    "segment_type": "visual",
                    "start_time": 0.0,
                    "duration": 2.0,
                }],
            }],
        },
        "updated_at": 0,
    }
    monkeypatch.setattr(service, "_save_project_to_file", lambda _project_id: None)

    service.update_segment_properties(
        project_id,
        "visual-track",
        "shot-1",
        {
            "visual_scale": 2.25,
            "visual_position_x": 0.15,
            "visual_position_y": 0.9,
            "visual_transition": "fade_white",
        },
    )
    segment = service.active_projects[project_id]["project"]["tracks"][0]["segments"][0]
    assert segment["visual_scale"] == 2.25
    assert segment["visual_position_x"] == 0.15
    assert segment["visual_position_y"] == 0.9
    assert segment["visual_transition"] == "fade_white"

    for properties in (
        {"visual_scale": 3.1},
        {"visual_position_x": -0.01},
        {"visual_position_y": float("nan")},
    ):
        with pytest.raises(ValidationError, match="must be between"):
            service.update_segment_properties(
                project_id,
                "visual-track",
                "shot-1",
                properties,
            )

    with pytest.raises(ValidationError, match="visual_transition must be one of"):
        service.update_segment_properties(
            project_id,
            "visual-track",
            "shot-1",
            {"visual_transition": "page_curl"},
        )


def test_video_export_accepts_live_pydantic_enum_values(tmp_path, monkeypatch):
    generated = tmp_path / "generated"
    imported = tmp_path / "imported"
    generated.mkdir()
    imported.mkdir()
    (generated / "visual.png").write_bytes(b"image")
    monkeypatch.setattr(video_module, "VISUAL_ASSETS_DIR", generated)
    monkeypatch.setattr(video_module, "VISUAL_IMPORTS_DIR", imported)
    segment = TimelineSegment(
        segment_id="shot-1",
        text="Lighthouse at dawn",
        speaker_filename="",
        segment_type=TimelineMediaType.VISUAL,
        start_time=0.0,
        duration=4.0,
        visual_filename="visual.png",
        visual_motion="push_in",
        visual_fit="contain",
    )

    clips = TimelineVideoExportService(tmp_path / "outputs").collect_visual_clips({
        "tracks": [{
            "track_id": "visual-track",
            "track_type": TimelineMediaType.VISUAL,
            "segments": [segment.model_dump()],
        }],
    })

    assert len(clips) == 1
    assert clips[0]["motion"] == "push_in"
    assert clips[0]["fit"] == "contain"


def test_video_export_rejects_missing_visual_assets(tmp_path, monkeypatch):
    generated = tmp_path / "generated"
    imported = tmp_path / "imported"
    generated.mkdir()
    imported.mkdir()
    monkeypatch.setattr(video_module, "VISUAL_ASSETS_DIR", generated)
    monkeypatch.setattr(video_module, "VISUAL_IMPORTS_DIR", imported)

    with pytest.raises(ValidationError, match="not found"):
        TimelineVideoExportService(tmp_path / "outputs").collect_visual_clips({
            "tracks": [{
                "track_id": "visual-track",
                "track_type": "visual",
                "segments": [{
                    "segment_id": "shot-1",
                    "segment_type": "visual",
                    "visual_filename": "missing.png",
                    "duration": 3.0,
                }],
            }],
        })


def test_video_export_blocks_planned_shot_without_approved_take():
    project = {
        "production_studio": {
            "shots": [{"shot_id": "shot-1", "approved_take_id": None}],
            "visual_takes": [],
        },
    }
    clips = [{
        "segment_id": "visual-1",
        "filename": "draft.png",
        "provenance": {
            "production_studio_shot_id": "shot-1",
            "production_studio_take_id": "take-draft",
        },
    }]

    with pytest.raises(ValidationError, match="no approved storyboard take"):
        TimelineVideoExportService._validate_planned_visual_take_approvals(project, clips)


def test_video_export_blocks_stale_timeline_media_after_take_approval():
    project = {
        "production_studio": {
            "shots": [{"shot_id": "shot-1", "approved_take_id": "take-approved"}],
            "visual_takes": [{
                "take_id": "take-approved",
                "shot_id": "shot-1",
                "asset_filename": "approved.png",
                "review_state": "approved",
            }],
        },
    }
    clips = [{
        "segment_id": "visual-1",
        "filename": "older.png",
        "provenance": {
            "production_studio_shot_id": "shot-1",
            "production_studio_take_id": "take-older",
        },
    }]

    with pytest.raises(ValidationError, match="is not using approved take"):
        TimelineVideoExportService._validate_planned_visual_take_approvals(project, clips)


def test_video_export_accepts_exact_approved_storyboard_take():
    project = {
        "production_studio": {
            "shots": [{"shot_id": "shot-1", "approved_take_id": "take-approved"}],
            "visual_takes": [{
                "take_id": "take-approved",
                "shot_id": "shot-1",
                "asset_filename": "approved.png",
                "review_state": "approved",
            }],
        },
    }
    clips = [{
        "segment_id": "visual-1",
        "filename": "approved.png",
        "provenance": {
            "production_studio_shot_id": "shot-1",
            "production_studio_take_id": "take-approved",
        },
    }]

    TimelineVideoExportService._validate_planned_visual_take_approvals(project, clips)


def test_video_export_builds_a_bounded_h264_command(tmp_path, monkeypatch):
    generated = tmp_path / "generated"
    imported = tmp_path / "imported"
    output = tmp_path / "outputs"
    generated.mkdir()
    imported.mkdir()
    (generated / "visual.png").write_bytes(b"image")
    monkeypatch.setattr(video_module, "VISUAL_ASSETS_DIR", generated)
    monkeypatch.setattr(video_module, "VISUAL_IMPORTS_DIR", imported)
    monkeypatch.setattr(video_module.shutil, "which", lambda name: f"/fake/{name}")
    captured = {}

    def fake_run(command, **kwargs):
        captured["command"] = command
        Path(command[-1]).parent.mkdir(parents=True, exist_ok=True)
        Path(command[-1]).write_bytes(b"mp4")
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(video_module.subprocess, "run", fake_run)
    service = TimelineVideoExportService(output)
    monkeypatch.setattr(service, "_build_audio_mix", lambda project_id, project, duration: None)

    result = service.export(
        "project-1",
        {
            "total_duration": 6.0,
            "tracks": [{
                "track_id": "visual-track",
                "track_type": "visual",
                "segments": [{
                    "segment_id": "shot-1",
                    "segment_type": "visual",
                    "visual_filename": "visual.png",
                    "start_time": 0.0,
                    "duration": 6.0,
                    "visual_motion": "push_in",
                    "visual_scale": 1.4,
                    "visual_position_x": 0.3,
                    "visual_position_y": 0.7,
                }],
            }],
        },
        {"output_filename": "scene.mp4", "width": 1920, "height": 1080, "fps": 30},
    )

    command = captured["command"]
    assert "libx264" in command
    assert "yuv420p" in command
    assert "+faststart" in command
    filter_graph = command[command.index("-filter_complex") + 1]
    assert "1920*1.4000" in filter_graph
    assert "(iw-1920)*0.3000" in filter_graph
    assert "(ih-1080)*0.7000" in filter_graph
    assert result["output_filename"] == "scene.mp4"
    assert (output / "scene.video.json").is_file()


def test_video_export_uses_real_video_once_without_still_motion(tmp_path, monkeypatch):
    generated = tmp_path / "generated"
    imported = tmp_path / "imported"
    videos = tmp_path / "video"
    output = tmp_path / "outputs"
    generated.mkdir()
    imported.mkdir()
    videos.mkdir()
    (videos / "motion.webm").write_bytes(b"video")
    monkeypatch.setattr(video_module, "VISUAL_ASSETS_DIR", generated)
    monkeypatch.setattr(video_module, "VISUAL_IMPORTS_DIR", imported)
    monkeypatch.setattr(video_module, "VIDEO_ASSETS_DIR", videos)
    monkeypatch.setattr(video_module.shutil, "which", lambda name: f"/fake/{name}")
    captured = {}

    def fake_run(command, **kwargs):
        captured["command"] = command
        Path(command[-1]).parent.mkdir(parents=True, exist_ok=True)
        Path(command[-1]).write_bytes(b"mp4")
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(video_module.subprocess, "run", fake_run)
    service = TimelineVideoExportService(output)
    monkeypatch.setattr(service, "_build_audio_mix", lambda project_id, project, duration: None)
    monkeypatch.setattr(service, "_probe_video_duration", lambda path: 5.05)

    result = service.export(
        "project-1",
        {
            "total_duration": 5.0,
            "tracks": [{
                "track_id": "visual-track",
                "track_type": "visual",
                "segments": [{
                    "segment_id": "shot-1",
                    "segment_type": "visual",
                    "visual_filename": "motion.webm",
                    "visual_media_type": "video",
                    "start_time": 0.0,
                    "duration": 5.0,
                    "visual_motion": "push_in",
                }],
            }],
        },
        {"output_filename": "motion-scene.mp4", "width": 1920, "height": 1080, "fps": 30},
    )

    command = captured["command"]
    assert "-stream_loop" not in command
    assert "motion.webm" in " ".join(command)
    assert result["visual_clip_count"] == 1


def test_video_export_rejects_short_generated_footage_instead_of_looping(tmp_path, monkeypatch):
    videos = tmp_path / "video"
    videos.mkdir()
    (videos / "motion.webm").write_bytes(b"video")
    monkeypatch.setattr(video_module, "VIDEO_ASSETS_DIR", videos)
    monkeypatch.setattr(video_module.shutil, "which", lambda name: f"/fake/{name}")
    service = TimelineVideoExportService(tmp_path / "outputs")
    monkeypatch.setattr(service, "_probe_video_duration", lambda path: 2.0)

    with pytest.raises(ValidationError, match="will not repeat generated footage"):
        service.export(
            "project-1",
            {
                "total_duration": 5.0,
                "tracks": [{
                    "track_id": "visual-track",
                    "track_type": "visual",
                    "segments": [{
                        "segment_id": "shot-1",
                        "segment_type": "visual",
                        "visual_filename": "motion.webm",
                        "visual_media_type": "video",
                        "start_time": 0.0,
                        "duration": 5.0,
                    }],
                }],
            },
            {"output_filename": "motion-scene.mp4"},
        )


def test_video_export_butt_joined_crossfades_stay_opaque_while_overlaps_dissolve():
    service = TimelineVideoExportService()
    butt_joined_graph, _ = service._build_filter_graph(
        [
            {
                "media_type": "image",
                "start_time": 0.0,
                "duration": 2.37,
                "motion": "static",
                "transition": "crossfade",
                "fade_seconds": 0.35,
            },
            {
                "media_type": "image",
                "start_time": 2.37,
                "duration": 2.03,
                "motion": "static",
                "transition": "crossfade",
                "fade_seconds": 0.35,
            },
        ],
        width=640,
        height=360,
        fps=30,
        duration=4.40,
        background_color="#000000",
    )
    assert "alpha=1" not in butt_joined_graph

    overlapping_graph, _ = service._build_filter_graph(
        [
            {
                "media_type": "image",
                "start_time": 0.0,
                "duration": 3.0,
                "motion": "static",
                "transition": "crossfade",
                "fade_seconds": 0.35,
            },
            {
                "media_type": "image",
                "start_time": 2.5,
                "duration": 2.5,
                "motion": "static",
                "transition": "crossfade",
                "fade_seconds": 0.35,
            },
        ],
        width=640,
        height=360,
        fps=30,
        duration=5.0,
        background_color="#000000",
    )
    assert "fade=t=in:st=0:d=0.350:alpha=1" in overlapping_graph


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="FFmpeg is not installed")
def test_video_export_adjacent_cuts_have_zero_black_frames_with_real_ffmpeg(tmp_path, monkeypatch):
    generated = tmp_path / "generated"
    imported = tmp_path / "imported"
    videos = tmp_path / "video"
    output = tmp_path / "outputs"
    generated.mkdir()
    imported.mkdir()
    videos.mkdir()

    still_a = generated / "bright-a.png"
    still_b = generated / "bright-b.png"
    motion_c = videos / "bright-c.mp4"
    ffmpeg_bin = shutil.which("ffmpeg")

    for color, target in (("0x3b82f6", still_a), ("0x22c55e", still_b)):
        res = subprocess.run(
            [
                ffmpeg_bin, "-hide_banner", "-loglevel", "error", "-y",
                "-f", "lavfi", "-i", f"color=c={color}:size=640x360:rate=1",
                "-frames:v", "1", str(target),
            ],
            capture_output=True, text=True, check=False,
        )
        assert res.returncode == 0, res.stderr

    # 24fps source video placed into a 30fps export at non-integer boundaries
    res_vid = subprocess.run(
        [
            ffmpeg_bin, "-hide_banner", "-loglevel", "error", "-y",
            "-f", "lavfi", "-i", "color=c=0xeab308:size=640x360:rate=24:d=1.20",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", str(motion_c),
        ],
        capture_output=True, text=True, check=False,
    )
    assert res_vid.returncode == 0, res_vid.stderr

    monkeypatch.setattr(video_module, "VISUAL_ASSETS_DIR", generated)
    monkeypatch.setattr(video_module, "VISUAL_IMPORTS_DIR", imported)
    monkeypatch.setattr(video_module, "VIDEO_ASSETS_DIR", videos)

    result = TimelineVideoExportService(output).export(
        "cut-boundary-regression",
        {
            "total_duration": 2.20,
            "tracks": [{
                "track_id": "visual-track",
                "track_type": "visual",
                "segments": [
                    {
                        "segment_id": "shot-1",
                        "segment_type": "visual",
                        "visual_filename": still_a.name,
                        "visual_media_type": "image",
                        "start_time": 0.0,
                        "duration": 0.73,
                        "visual_motion": "static",
                        "visual_transition": "crossfade",
                        "visual_fade_seconds": 0.35,
                    },
                    {
                        "segment_id": "shot-2",
                        "segment_type": "visual",
                        "visual_filename": motion_c.name,
                        "visual_media_type": "video",
                        "start_time": 0.73,
                        "duration": 0.74,
                        "visual_transition": "crossfade",
                        "visual_fade_seconds": 0.35,
                    },
                    {
                        "segment_id": "shot-3",
                        "segment_type": "visual",
                        "visual_filename": still_b.name,
                        "visual_media_type": "image",
                        "start_time": 1.47,
                        "duration": 0.73,
                        "visual_motion": "push_in",
                        "visual_transition": "crossfade",
                        "visual_fade_seconds": 0.35,
                    },
                ],
            }],
        },
        {
            "output_filename": "cut-boundary-check.mp4",
            "width": 640,
            "height": 360,
            "fps": 30,
            "background_color": "#000000",
        },
    )

    detect = subprocess.run(
        [
            ffmpeg_bin, "-hide_banner", "-i", result["output_path"],
            "-vf", "blackdetect=d=0.02:pix_th=0.05",
            "-an", "-f", "null", "-",
        ],
        capture_output=True, text=True, check=False,
    )
    assert detect.returncode == 0
    assert "black_start" not in (detect.stderr or ""), f"Black gap detected:\n{detect.stderr}"

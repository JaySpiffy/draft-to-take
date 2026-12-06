from pathlib import Path

import pytest

from backend.api.models import PerformanceDirection, TimelinePerformanceDirectionUpdateRequest
from backend.api.services.timeline_service import TimelineService
import backend.api.services.timeline_audio_mixin as timeline_audio_module


class FakeDirectedTTS:
    def __init__(self, output_dir: Path):
        self.output_dir = output_dir
        self.calls = []

    def generate_single_tts(self, **kwargs):
        self.calls.append(kwargs)
        output_path = self.output_dir / f"directed-{len(self.calls)}.wav"
        output_path.write_bytes(b"RIFF-directed-wave")
        return {
            "success": True,
            "audio_path": str(output_path),
            "audio_filename": output_path.name,
            "spoken_text": kwargs["text"],
            "pronunciation_matches": [],
            "generation_parameters": {
                "delivery_rate": kwargs.get("delivery_rate"),
                "emotion_text": kwargs.get("emotion_text"),
            },
            "duration": 1.75,
        }


def _project_payload():
    return {
        "project": {
            "project_id": "project-1",
            "project_name": "Directed speech",
            "tracks": [{
                "track_id": "track-1",
                "track_name": "Mara",
                "track_type": "dialogue",
                "speaker_filename": "mara.wav",
                "segments": [{
                    "segment_id": "segment-1",
                    "text": "Do not answer the signal.",
                    "speaker_filename": "mara.wav",
                    "segment_type": "dialogue",
                    "start_time": 0.0,
                    "duration": 2.0,
                    "emotion_control_method": "from_vectors",
                    "emotion_weight": 1.0,
                    "emotion_vectors": [0.0, 0.0, 0.0, 0.3, 0.0, 0.0, 0.0, 0.1],
                    "script_canvas_emotion_source": "qwen",
                    "script_canvas_emotion_auto_detected": True,
                    "script_canvas_scene_id": "scene-1",
                    "performance_direction": {
                        "emotion_control_method": "from_vectors",
                        "emotion_weight": 1.0,
                        "emotion_vectors": [0.0, 0.0, 0.0, 0.3, 0.0, 0.0, 0.0, 0.1],
                        "source": "qwen",
                        "authoritative": False,
                    },
                }],
            }],
            "total_duration": 2.0,
            "sample_rate": 22050,
            "pronunciation_entries": [],
            "performance_direction": None,
            "scene_performance_directions": {},
        },
        "status": "loaded",
        "created_at": 1.0,
        "updated_at": 1.0,
    }


def _service(tmp_path: Path, tts=None):
    service = TimelineService(tts_service=tts)
    service.timeline_dir = tmp_path / "projects"
    service.timeline_dir.mkdir(parents=True, exist_ok=True)
    service.active_projects["project-1"] = _project_payload()
    return service


def _segment(service):
    return service.active_projects["project-1"]["project"]["tracks"][0]["segments"][0]


def test_direction_models_validate_scope_and_engine_ranges():
    direction = PerformanceDirection.model_validate({
        "delivery_rate": 1.12,
        "emphasis_phrases": ["the signal", "the signal", "answer"],
        "source": "user",
    })
    assert direction.emphasis_phrases == ["the signal", "answer"]

    with pytest.raises(ValueError, match="scene_id"):
        TimelinePerformanceDirectionUpdateRequest.model_validate({
            "scope": "scene",
            "direction": {"delivery_rate": 1.0},
        })
    with pytest.raises(ValueError):
        PerformanceDirection.model_validate({"delivery_rate": 1.5})


def test_user_project_direction_beats_qwen_but_line_user_direction_beats_project(tmp_path):
    service = _service(tmp_path)
    service.update_timeline_performance_direction(
        "project-1",
        "project",
        {
            "delivery_rate": 0.9,
            "emotion_control_method": "from_text",
            "emotion_text": "restrained fear",
            "emotion_weight": 1.3,
            "source": "user",
            "authoritative": True,
        },
    )
    project = service.active_projects["project-1"]["project"]
    effective = service.resolve_timeline_performance_direction(project, _segment(service))

    assert effective["delivery_rate"] == 0.9
    assert effective["emotion_control_method"] == "from_text"
    assert effective["emotion_text"] == "restrained fear"
    assert effective["source"] == "user"
    assert effective["authoritative"] is True

    service.update_timeline_performance_direction(
        "project-1",
        "line",
        {
            "delivery_rate": 1.1,
            "emotion_control_method": "from_vectors",
            "emotion_vectors": [0.2, 0.0, 0.0, 0.0, 0.0, 0.0, 0.1, 0.0],
            "emotion_weight": 1.6,
            "source": "user",
        },
        track_id="track-1",
        segment_id="segment-1",
    )
    effective = service.resolve_timeline_performance_direction(project, _segment(service))
    assert effective["delivery_rate"] == 1.1
    assert effective["emotion_vectors"][0] == 0.2
    assert effective["emotion_weight"] == 1.6


def test_qwen_property_update_cannot_replace_user_line_direction(tmp_path):
    service = _service(tmp_path)
    service.update_timeline_performance_direction(
        "project-1",
        "line",
        {
            "emotion_control_method": "from_text",
            "emotion_text": "quietly determined",
            "source": "user",
        },
        track_id="track-1",
        segment_id="segment-1",
    )
    service.update_segment_properties(
        "project-1",
        "track-1",
        "segment-1",
        {
            "emotion_control_method": "from_vectors",
            "emotion_vectors": [0.0, 0.4, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            "script_canvas_emotion_source": "qwen",
            "script_canvas_emotion_auto_detected": True,
            "performance_direction": {
                "emotion_control_method": "from_vectors",
                "emotion_vectors": [0.0, 0.4, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
                "source": "qwen",
            },
        },
    )
    segment = _segment(service)
    assert segment["performance_direction"]["source"] == "user"
    assert segment["emotion_control_method"] == "from_text"
    assert segment["emotion_text"] == "quietly determined"


def test_generation_uses_direction_channel_without_changing_authored_words(tmp_path, monkeypatch):
    output_dir = tmp_path / "audio"
    output_dir.mkdir()
    fake_tts = FakeDirectedTTS(output_dir)
    monkeypatch.setattr(timeline_audio_module, "OUTPUT_DIR", output_dir)
    service = _service(tmp_path, fake_tts)
    service.update_timeline_performance_direction(
        "project-1",
        "line",
        {
            "delivery_rate": 0.87,
            "emotion_control_method": "from_text",
            "emotion_text": "controlled alarm",
            "emotion_weight": 1.4,
            "delivery_notes": "Begin close and restrained, then release the final warning",
            "emphasis_phrases": ["do not answer", "signal"],
            "source": "user",
        },
        track_id="track-1",
        segment_id="segment-1",
    )

    result = service.generate_segment_audio("project-1", "track-1", "segment-1")
    call = fake_tts.calls[-1]
    segment = _segment(service)
    take = next(item for item in segment["takes"] if item["take_id"] == result["take_id"])

    assert call["text"] == "Do not answer the signal."
    assert call["delivery_rate"] == 0.87
    assert call["emotion_control_method"] == "from_text"
    assert "controlled alarm" in call["emotion_text"]
    assert "Delivery: Begin close and restrained" in call["emotion_text"]
    assert "Emphasize: do not answer, signal" in call["emotion_text"]
    assert segment["text"] == "Do not answer the signal."
    assert take["visible_text"] == "Do not answer the signal."
    assert take["performance_direction"]["delivery_rate"] == 0.87
    assert take["performance_direction"]["source"] == "user"
    assert take["generation_settings"]["delivery_rate"] == 0.87

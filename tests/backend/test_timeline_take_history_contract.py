import ast
import json
from pathlib import Path

import pytest

from backend.api.exceptions import TimelineError, ValidationError
from backend.api.models import TimelineSegment
from backend.api.services.timeline_service import TimelineService
import backend.api.services.timeline_audio_mixin as timeline_audio_module
import backend.api.services.timeline_take_history_mixin as timeline_take_history_module


class FakeTimelineTTS:
    def __init__(self, output_dir: Path):
        self.output_dir = output_dir
        self.calls = []

    def generate_single_tts(self, **kwargs):
        self.calls.append(kwargs)
        index = len(self.calls)
        provider_id = str((kwargs.get("dialogue_engine_selection") or {}).get("provider_id") or "indextts2")
        is_cosy = provider_id == "cosyvoice3"
        output_path = self.output_dir / f"take-{index}.wav"
        output_path.write_bytes(b"RIFF-test-wave")
        return {
            "success": True,
            "audio_path": str(output_path),
            "audio_filename": output_path.name,
            "spoken_text": kwargs["text"],
            "pronunciation_matches": [],
            "generation_parameters": {
                "seed": kwargs.get("seed"),
                "temperature": kwargs.get("temperature"),
            },
            "generation_provenance": {
                "engine_id": "cosyvoice3-dialogue" if is_cosy else "indextts2-dialogue",
                "model_id": "FunAudioLLM/Fun-CosyVoice3-0.5B-2512" if is_cosy else "indextts2",
                "model_revision": "test-revision",
                "model_license": "Apache-2.0" if is_cosy else "IndexTTS2 Community License",
                "commercial_status": "allowed",
            },
            "duration": 1.25 + (index * 0.1),
        }


def _project_payload(audio_filename=None):
    return {
        "project": {
            "project_id": "project-1",
            "project_name": "Take history",
            "tracks": [
                {
                    "track_id": "track-1",
                    "track_name": "Narrator",
                    "track_type": "dialogue",
                    "speaker_filename": "voice.wav",
                    "segments": [
                        {
                            "segment_id": "segment-1",
                            "text": "The API remains visible.",
                            "speaker_filename": "voice.wav",
                            "segment_type": "dialogue",
                            "start_time": 0.0,
                            "duration": 1.0,
                            "audio_filename": audio_filename,
                            "emotion_control_method": "from_speaker",
                        }
                    ],
                }
            ],
            "total_duration": 1.0,
            "sample_rate": 22050,
            "pronunciation_entries": [],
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


def _segment(service: TimelineService):
    return service.active_projects["project-1"]["project"]["tracks"][0]["segments"][0]


def test_legacy_audio_migrates_to_one_stable_take(tmp_path):
    service = _service(tmp_path)
    segment = _segment(service)
    segment["audio_filename"] = "old.wav"

    service._normalize_segment_payload(segment)
    first_take_id = segment["active_take_id"]
    service._normalize_segment_payload(segment)

    assert len(segment["takes"]) == 1
    assert segment["takes"][0]["take_id"] == first_take_id
    assert segment["takes"][0]["audio_filename"] == "old.wav"
    assert segment["audio_filename"] == "old.wav"


def test_generation_appends_takes_and_reload_preserves_active_provenance(tmp_path, monkeypatch):
    output_dir = tmp_path / "audio"
    output_dir.mkdir()
    fake_tts = FakeTimelineTTS(output_dir)
    monkeypatch.setattr(timeline_audio_module, "OUTPUT_DIR", output_dir)
    service = _service(tmp_path, fake_tts)

    first = service.generate_segment_audio("project-1", "track-1", "segment-1")
    second = service.generate_segment_audio("project-1", "track-1", "segment-1")
    segment = _segment(service)

    assert first["take_id"] != second["take_id"]
    assert len(segment["takes"]) == 2
    assert segment["active_take_id"] == second["take_id"]
    assert segment["audio_filename"] == "take-2.wav"
    assert all(take["seed"] is not None for take in segment["takes"])
    assert segment["takes"][0]["generation_settings"]["temperature"] == 0.8
    assert segment["takes"][0]["visible_text"] == "The API remains visible."
    assert segment["takes"][0]["generation_provenance"]["engine_id"] == "indextts2-dialogue"
    assert first["generation_provenance"]["model_revision"] == "test-revision"

    reloaded = TimelineService(tts_service=fake_tts)
    reloaded.timeline_dir = service.timeline_dir
    assert reloaded._load_project_from_file("project-1") is True
    reloaded_segment = _segment(reloaded)
    assert len(reloaded_segment["takes"]) == 2
    assert reloaded_segment["active_take_id"] == second["take_id"]
    assert reloaded_segment["audio_filename"] == "take-2.wav"
    assert reloaded_segment["generation_provenance"]["model_id"] == "indextts2"


def test_manual_timeline_trim_persists_without_mutating_take_duration(tmp_path, monkeypatch):
    output_dir = tmp_path / "audio"
    output_dir.mkdir()
    fake_tts = FakeTimelineTTS(output_dir)
    monkeypatch.setattr(timeline_audio_module, "OUTPUT_DIR", output_dir)
    service = _service(tmp_path, fake_tts)

    generated = service.generate_segment_audio("project-1", "track-1", "segment-1")
    segment = _segment(service)
    take = segment["takes"][0]
    take_duration = take["duration"]

    service.update_segment_timing(
        "project-1",
        "track-1",
        "segment-1",
        start_time=0.25,
        duration=0.75,
        source_offset=0.2,
    )

    assert segment["duration"] == 0.75
    assert segment["source_offset"] == 0.2
    assert take["duration"] == take_duration
    assert generated["duration"] == take_duration

    service.set_timeline_take_locked(
        "project-1",
        "track-1",
        "segment-1",
        take["take_id"],
        True,
    )
    assert segment["duration"] == 0.75
    assert take["duration"] == take_duration

    reloaded = TimelineService(tts_service=fake_tts)
    reloaded.timeline_dir = service.timeline_dir
    assert reloaded._load_project_from_file("project-1") is True
    reloaded_segment = _segment(reloaded)
    assert reloaded_segment["duration"] == 0.75
    assert reloaded_segment["source_offset"] == 0.2
    assert reloaded_segment["takes"][0]["duration"] == take_duration


def test_explicit_take_activation_can_adopt_take_duration_after_manual_trim(tmp_path, monkeypatch):
    output_dir = tmp_path / "audio"
    output_dir.mkdir()
    fake_tts = FakeTimelineTTS(output_dir)
    monkeypatch.setattr(timeline_audio_module, "OUTPUT_DIR", output_dir)
    service = _service(tmp_path, fake_tts)

    first = service.generate_segment_audio("project-1", "track-1", "segment-1")
    service.generate_segment_audio("project-1", "track-1", "segment-1")
    service.update_segment_timing(
        "project-1",
        "track-1",
        "segment-1",
        start_time=0.0,
        duration=0.8,
        source_offset=0.1,
    )

    segment = _segment(service)
    original_take_durations = [take["duration"] for take in segment["takes"]]
    service.activate_timeline_take(
        "project-1",
        "track-1",
        "segment-1",
        first["take_id"],
    )

    assert segment["duration"] == first["duration"]
    assert [take["duration"] for take in segment["takes"]] == original_take_durations


def test_engine_comparison_overrides_share_seed_and_record_engine_metadata(tmp_path, monkeypatch):
    output_dir = tmp_path / "audio"
    output_dir.mkdir()
    fake_tts = FakeTimelineTTS(output_dir)
    monkeypatch.setattr(timeline_audio_module, "OUTPUT_DIR", output_dir)
    service = _service(tmp_path, fake_tts)

    index_take = service.generate_segment_audio(
        "project-1",
        "track-1",
        "segment-1",
        dialogue_engine_selection={"provider_id": "indextts2"},
        seed=4242,
    )
    cosy_take = service.generate_segment_audio(
        "project-1",
        "track-1",
        "segment-1",
        dialogue_engine_selection={"provider_id": "cosyvoice3"},
        seed=4242,
    )
    segment = _segment(service)

    assert [call["seed"] for call in fake_tts.calls] == [4242, 4242]
    assert [call["dialogue_engine_selection"]["provider_id"] for call in fake_tts.calls] == [
        "indextts2",
        "cosyvoice3",
    ]
    assert [take["engine"] for take in segment["takes"]] == ["IndexTTS2", "CosyVoice3"]
    assert segment["takes"][0]["model_id"] == "indextts2"
    assert segment["takes"][1]["model_id"] == "FunAudioLLM/Fun-CosyVoice3-0.5B-2512"
    assert all(take["seed"] == 4242 for take in segment["takes"])
    assert all(take["generation_time_seconds"] is not None for take in segment["takes"])
    assert index_take["generation_provenance"]["engine_id"] == "indextts2-dialogue"
    assert cosy_take["generation_provenance"]["engine_id"] == "cosyvoice3-dialogue"

    serialized_takes = TimelineSegment.model_validate(segment).model_dump()["takes"]
    serialized_index = next(item for item in serialized_takes if item["take_id"] == index_take["take_id"])
    serialized_cosy = next(item for item in serialized_takes if item["take_id"] == cosy_take["take_id"])
    assert serialized_index["engine_id"] == "indextts2-dialogue"
    assert serialized_index["model_id"] == "indextts2"
    assert serialized_index["generation_time_seconds"] is not None
    assert serialized_index["generation_provenance"]["engine_id"] == "indextts2-dialogue"
    assert serialized_cosy["engine_id"] == "cosyvoice3-dialogue"
    assert serialized_cosy["model_id"] == "FunAudioLLM/Fun-CosyVoice3-0.5B-2512"
    assert serialized_cosy["generation_time_seconds"] is not None
    assert serialized_cosy["generation_provenance"]["engine_id"] == "cosyvoice3-dialogue"

    service.activate_timeline_take("project-1", "track-1", "segment-1", index_take["take_id"])
    assert segment["active_take_id"] == index_take["take_id"]
    assert segment["duration"] == segment["takes"][0]["duration"]


def test_take_actions_never_call_tts_and_preserve_both_files(tmp_path, monkeypatch):
    output_dir = tmp_path / "audio"
    output_dir.mkdir()
    fake_tts = FakeTimelineTTS(output_dir)
    monkeypatch.setattr(timeline_audio_module, "OUTPUT_DIR", output_dir)
    service = _service(tmp_path, fake_tts)
    first = service.generate_segment_audio("project-1", "track-1", "segment-1")
    second = service.generate_segment_audio("project-1", "track-1", "segment-1")
    call_count = len(fake_tts.calls)

    service.activate_timeline_take("project-1", "track-1", "segment-1", first["take_id"])
    service.set_timeline_take_locked("project-1", "track-1", "segment-1", first["take_id"], True)
    with pytest.raises(ValidationError, match="Unlock"):
        service.set_timeline_take_rejected("project-1", "track-1", "segment-1", first["take_id"], True)
    service.set_timeline_take_locked("project-1", "track-1", "segment-1", first["take_id"], False)
    service.set_timeline_take_rejected("project-1", "track-1", "segment-1", first["take_id"], True)

    segment = _segment(service)
    assert len(fake_tts.calls) == call_count
    assert segment["active_take_id"] == second["take_id"]
    assert segment["audio_filename"] == "take-2.wav"
    assert all((output_dir / name).exists() for name in ("take-1.wav", "take-2.wav"))

    service.set_timeline_take_rejected("project-1", "track-1", "segment-1", first["take_id"], False)
    assert next(take for take in segment["takes"] if take["take_id"] == first["take_id"])["rejected"] is False


def test_only_active_take_cannot_be_rejected_and_locked_take_cannot_regenerate(tmp_path, monkeypatch):
    output_dir = tmp_path / "audio"
    output_dir.mkdir()
    fake_tts = FakeTimelineTTS(output_dir)
    monkeypatch.setattr(timeline_audio_module, "OUTPUT_DIR", output_dir)
    service = _service(tmp_path, fake_tts)
    generated = service.generate_segment_audio("project-1", "track-1", "segment-1")

    with pytest.raises(ValidationError, match="only active take"):
        service.set_timeline_take_rejected(
            "project-1", "track-1", "segment-1", generated["take_id"], True,
        )

    service.set_timeline_take_locked("project-1", "track-1", "segment-1", generated["take_id"], True)
    with pytest.raises(TimelineError, match="Unlock the active take"):
        service.generate_segment_audio("project-1", "track-1", "segment-1")


def test_quality_is_bound_to_take_id_and_filename(tmp_path, monkeypatch):
    output_dir = tmp_path / "audio"
    output_dir.mkdir()
    fake_tts = FakeTimelineTTS(output_dir)
    monkeypatch.setattr(timeline_audio_module, "OUTPUT_DIR", output_dir)
    service = _service(tmp_path, fake_tts)
    first = service.generate_segment_audio("project-1", "track-1", "segment-1")
    second = service.generate_segment_audio("project-1", "track-1", "segment-1")

    with pytest.raises(ValidationError, match="does not match"):
        service.record_timeline_take_quality(
            "project-1", "track-1", "segment-1", first["take_id"],
            {"audio_filename": "take-2.wav"},
        )

    service.record_timeline_take_quality(
        "project-1", "track-1", "segment-1", first["take_id"],
        {
            "audio_filename": "take-1.wav",
            "quality_report": {"verdict": "pass", "audio_health": {"peak_dbfs": -2.0}},
            "quality_score": 0.91,
            "quality_verdict": "pass",
            "quality_recommendations": ["Keep"],
            "retry_recommended": False,
        },
    )
    segment = _segment(service)
    first_take = next(take for take in segment["takes"] if take["take_id"] == first["take_id"])
    assert first_take["quality_score"] == 0.91
    assert segment["quality_score"] is None

    service.activate_timeline_take("project-1", "track-1", "segment-1", first["take_id"])
    assert segment["quality_score"] == 0.91
    assert segment["quality_reported_filename"] == "take-1.wav"
    assert second["take_id"] != first["take_id"]


def test_explicit_take_delete_removes_metadata_and_unreferenced_generated_audio(tmp_path, monkeypatch):
    output_dir = tmp_path / "audio"
    output_dir.mkdir()
    fake_tts = FakeTimelineTTS(output_dir)
    monkeypatch.setattr(timeline_audio_module, "OUTPUT_DIR", output_dir)
    monkeypatch.setattr(timeline_take_history_module, "OUTPUT_DIR", output_dir)
    monkeypatch.setattr(timeline_take_history_module, "TEMP_CONVERSATION_SEGMENTS_DIR", output_dir)
    service = _service(tmp_path, fake_tts)
    first = service.generate_segment_audio("project-1", "track-1", "segment-1")
    second = service.generate_segment_audio("project-1", "track-1", "segment-1")
    call_count = len(fake_tts.calls)

    result = service.delete_timeline_take(
        "project-1", "track-1", "segment-1", first["take_id"],
    )
    segment = _segment(service)

    assert len(fake_tts.calls) == call_count
    assert [take["take_id"] for take in segment["takes"]] == [second["take_id"]]
    assert segment["active_take_id"] == second["take_id"]
    assert result["deleted_audio"] is True
    assert not (output_dir / "take-1.wav").exists()
    assert (output_dir / "take-2.wav").exists()

    with pytest.raises(ValidationError, match="only saved take"):
        service.delete_timeline_take(
            "project-1", "track-1", "segment-1", second["take_id"],
        )


def test_take_delete_guards_locked_and_only_usable_active_take(tmp_path, monkeypatch):
    output_dir = tmp_path / "audio"
    output_dir.mkdir()
    fake_tts = FakeTimelineTTS(output_dir)
    monkeypatch.setattr(timeline_audio_module, "OUTPUT_DIR", output_dir)
    monkeypatch.setattr(timeline_take_history_module, "OUTPUT_DIR", output_dir)
    monkeypatch.setattr(timeline_take_history_module, "TEMP_CONVERSATION_SEGMENTS_DIR", output_dir)
    service = _service(tmp_path, fake_tts)
    first = service.generate_segment_audio("project-1", "track-1", "segment-1")
    second = service.generate_segment_audio("project-1", "track-1", "segment-1")

    service.set_timeline_take_locked("project-1", "track-1", "segment-1", first["take_id"], True)
    with pytest.raises(ValidationError, match="Unlock"):
        service.delete_timeline_take("project-1", "track-1", "segment-1", first["take_id"])
    service.set_timeline_take_locked("project-1", "track-1", "segment-1", first["take_id"], False)
    service.set_timeline_take_rejected("project-1", "track-1", "segment-1", first["take_id"], True)

    with pytest.raises(ValidationError, match="only usable take"):
        service.delete_timeline_take("project-1", "track-1", "segment-1", second["take_id"])

    assert (output_dir / "take-1.wav").exists()
    assert (output_dir / "take-2.wav").exists()


def test_take_routes_resolve_service_from_request():
    tree = ast.parse(Path("backend/api/routers/timeline.py").read_text(encoding="utf-8-sig"))
    functions = {
        node.name: node
        for node in tree.body
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
    }
    for name in (
        "activate_timeline_take",
        "set_timeline_take_rejected",
        "set_timeline_take_locked",
        "record_timeline_take_quality",
        "delete_timeline_take",
    ):
        function = functions[name]
        argument_names = [argument.arg for argument in function.args.args]
        assert "http_request" in argument_names
        assert any(
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Name)
            and node.func.id == "get_timeline_service"
            for node in ast.walk(function)
        )

from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

import docker.pyannote_diarization_service as pyannote_service
from docker.pyannote_diarization_service import DiarizeRequest


REPO_ROOT = Path(__file__).resolve().parents[2]


def test_worker_advertises_gated_anonymous_exclusive_diarization(monkeypatch):
    monkeypatch.setattr(pyannote_service, "_dependencies_available", lambda: True)
    monkeypatch.setattr(pyannote_service, "_cached_model_path", lambda: "")
    monkeypatch.delenv("HF_TOKEN", raising=False)
    monkeypatch.delenv("HUGGING_FACE_HUB_TOKEN", raising=False)

    status = pyannote_service.service_status()

    assert status["status"] == "ok"
    assert status["available"] is False
    assert status["gated"] is True
    assert status["speaker_confidence_available"] is False
    assert status["identity_verification"] is False
    assert "exclusive_diarization" in status["capabilities"]


def test_worker_accepts_cached_model_without_live_token(monkeypatch):
    monkeypatch.setattr(pyannote_service, "_dependencies_available", lambda: True)
    monkeypatch.setattr(pyannote_service, "_cached_model_path", lambda: "/cache/community-1")
    monkeypatch.delenv("HF_TOKEN", raising=False)

    assert pyannote_service.service_status()["available"] is True


def test_source_path_must_remain_inside_transcription_jobs(tmp_path, monkeypatch):
    shared_root = tmp_path / "transcriptions"
    shared_root.mkdir()
    source = shared_root / "job" / "source.wav"
    source.parent.mkdir()
    source.write_bytes(b"RIFF")
    outside = tmp_path / "outside.wav"
    outside.write_bytes(b"RIFF")
    monkeypatch.setattr(pyannote_service, "SHARED_ROOT", shared_root.resolve())

    assert pyannote_service.resolve_source_path(str(source)) == source.resolve()
    with pytest.raises(HTTPException, match="mounted transcription-job"):
        pyannote_service.resolve_source_path(str(outside))


def test_exclusive_turn_serializer_uses_anonymous_labels():
    class Annotation:
        def itertracks(self, *, yield_label):
            assert yield_label is True
            yield SimpleNamespace(start=0.0, end=1.25), "track", "SPEAKER_00"

    output = SimpleNamespace(exclusive_speaker_diarization=Annotation())

    assert pyannote_service.exclusive_turns(output) == [
        {"start": 0.0, "end": 1.25, "speaker": "SPEAKER_00"}
    ]


def test_diarize_forwards_exact_speaker_count_and_records_provenance(tmp_path, monkeypatch):
    source = tmp_path / "source.wav"
    source.write_bytes(b"RIFF")
    monkeypatch.setattr(pyannote_service, "SHARED_ROOT", tmp_path.resolve())
    calls = []

    class Pipeline:
        def __call__(self, path, **options):
            calls.append((path, options))

            class Annotation:
                def itertracks(self, *, yield_label):
                    yield SimpleNamespace(start=0.0, end=0.8), "track", "SPEAKER_00"

            return SimpleNamespace(exclusive_speaker_diarization=Annotation())

    monkeypatch.setattr(pyannote_service, "get_pipeline", lambda _device: Pipeline())
    result = pyannote_service.diarize(
        DiarizeRequest(
            source_audio_path=str(source),
            source_audio_hash="a" * 64,
            num_speakers=2,
            device="cuda",
        )
    )

    assert calls == [(str(source.resolve()), {"num_speakers": 2})]
    assert result["protocol"] == pyannote_service.PROTOCOL
    assert result["source_audio_hash"] == "a" * 64
    assert result["speaker_confidence_available"] is False


def test_docker_profile_is_optional_gpu_isolated_and_never_part_of_full_studio():
    compose = (REPO_ROOT / "docker" / "docker-compose.yml").read_text(encoding="utf-8")
    gpu = (REPO_ROOT / "docker" / "docker-compose.gpu.yml").read_text(encoding="utf-8")
    launcher = (REPO_ROOT / "docker" / "start.bat").read_text(encoding="utf-8")
    dockerfile = (REPO_ROOT / "docker" / "Dockerfile.pyannote-diarization").read_text(encoding="utf-8")

    assert 'profiles: ["pyannote"]' in compose
    assert ':/app/shared/data:ro"' in compose
    assert "PYANNOTE_METRICS_ENABLED" in compose
    assert "pyannote-diarization:\n    gpus: all" in gpu
    assert 'INDTEXTS_PYANNOTE_DIARIZATION_ENABLED=false' in launcher
    assert "pyannote.audio==4.0.7" in dockerfile
    assert "numpy==1.26" not in dockerfile

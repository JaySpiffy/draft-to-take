from __future__ import annotations

import io
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

from backend.api.services.transcription_service import (
    BaselineSpeakerDiarizer,
    DEFAULT_DIARIZATION_PROFILE_ID,
    FasterWhisperTranscriber,
    LocalTranscriptionService,
    PyannoteCommunityDiarizer,
    TERMINAL_TRANSCRIPTION_STATES,
    TRANSCRIPTION_PROFILES,
    TranscriptionCancelled,
)


def wait_for_terminal(service: LocalTranscriptionService, job_id: str, timeout: float = 3.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        job = service.get_job(job_id)
        if job["state"] in TERMINAL_TRANSCRIPTION_STATES:
            return job
        time.sleep(0.01)
    raise AssertionError(f"Transcription job {job_id} did not finish")


def transcribed_segment(index: int, text: str, *, start: float | None = None):
    segment_start = float(index if start is None else start)
    return {
        "id": f"segment-{index:05d}",
        "start": segment_start,
        "end": segment_start + 0.8,
        "text": text,
        "confidence": 0.91,
        "confidence_available": True,
        "no_speech_probability": 0.02,
        "words": [],
    }


class FakeTranscriber:
    def __init__(self, **_kwargs):
        self.unloaded = False

    def transcribe(self, _audio_path, *, progress, cancel_event, language="auto", task="transcribe"):
        assert language in {"auto", "es"}
        assert task in {"transcribe", "translate"}
        progress(35, "Transcribing the test recording")
        if cancel_event.is_set():
            raise TranscriptionCancelled("cancelled")
        return {
            "segments": [
                transcribed_segment(1, "Welcome to the local studio."),
                transcribed_segment(2, "This line belongs to another speaker."),
            ],
            "duration_seconds": 2.8,
            "detected_language": "en",
            "language_confidence": 0.99,
            "provider": {
                "id": "fake-whisper",
                "model_id": "test/whisper",
                "model_revision": "test-revision",
                "model_license": "MIT",
                "runtime_device": "cpu",
                "compute_type": "int8",
            },
            "generation_provenance": {
                "engine_id": "faster-whisper-transcription",
                "model_id": "faster-whisper-small-en",
            },
        }

    def unload(self):
        self.unloaded = True


class FakeDiarizer:
    def diarize(self, _audio_path, segments, *, speaker_count, progress, cancel_event):
        assert speaker_count in {None, 2}
        assert not cancel_event.is_set()
        progress(84, "Identified test speakers")
        diarized = []
        for index, segment in enumerate(segments):
            speaker_index = (index % 2) + 1
            diarized.append(
                {
                    **segment,
                    "speaker_id": f"speaker-{speaker_index}",
                    "speaker_label": f"Speaker {speaker_index}",
                    "speaker_confidence": 0.88,
                    "diarization_method": "fake-diarizer",
                }
            )
        return {
            "segments": diarized,
            "speakers": [
                {"id": "speaker-1", "label": "Speaker 1", "segment_count": 1},
                {"id": "speaker-2", "label": "Speaker 2", "segment_count": 1},
            ],
            "provider": {
                "id": "fake-diarizer",
                "model_id": "test/ecapa",
                "model_revision": "test-revision",
                "model_license": "Apache-2.0",
                "quality_tier": "baseline_editable",
            },
            "generation_provenance": {
                "engine_id": "speechbrain-ecapa-diarization",
                "model_id": "speechbrain-speaker-ecapa",
            },
        }


class BrokenDiarizer:
    def diarize(self, *_args, **_kwargs):
        raise RuntimeError("speaker model unavailable")


class SlowTranscriber:
    def __init__(self, **_kwargs):
        pass

    def transcribe(self, _audio_path, *, progress, cancel_event, **_kwargs):
        for index in range(100):
            if cancel_event.is_set():
                raise TranscriptionCancelled("cancelled during chunk processing")
            progress(10 + index / 2, f"chunk {index}")
            time.sleep(0.005)
        return {
            "segments": [transcribed_segment(1, "Too late")],
            "duration_seconds": 1.0,
            "detected_language": "en",
            "provider": {},
        }

    def unload(self):
        return None


def make_service(tmp_path: Path, *, transcriber=FakeTranscriber, diarizer=FakeDiarizer):
    return LocalTranscriptionService(
        root_dir=tmp_path / "jobs",
        model_dir=tmp_path / "models" / "whisper-large-v3-turbo",
        auto_download=False,
        transcriber_factory=transcriber,
        diarizer_factory=diarizer,
    )


def create_job(service: LocalTranscriptionService, **kwargs):
    return service.create_job(
        io.BytesIO(b"RIFF-test-source-audio"),
        filename="roundtable.wav",
        **kwargs,
    )


def test_transcription_preserves_source_and_builds_reviewable_script_draft(tmp_path):
    service = make_service(tmp_path)
    job = create_job(service, diarize=True, speaker_count=2)
    terminal = wait_for_terminal(service, job["id"])

    assert terminal["state"] == "completed"
    assert terminal["percent"] == 100.0
    assert terminal["result_available"] is True
    source_path = service.resolve_source_audio(job["id"])
    assert source_path.read_bytes() == b"RIFF-test-source-audio"

    result = service.get_result(job["id"])
    assert result["language"]["production_support"] == "multilingual_transcription"
    assert result["language"]["requested"] == "auto"
    assert result["language"]["task"] == "transcribe"
    assert result["transcription_provider"]["model_license"] == "MIT"
    assert result["diarization_provider"]["model_license"] == "Apache-2.0"
    assert result["transcription_provenance"]["engine_id"] == "faster-whisper-transcription"
    assert result["diarization_provenance"]["engine_id"] == "speechbrain-ecapa-diarization"
    assert [segment["speaker_id"] for segment in result["segments"]] == [
        "speaker-1",
        "speaker-2",
    ]

    corrected = service.update_result(
        job["id"],
        {
            "speaker_assignments": {
                "speaker-1": {"role_label": "Mara"},
                "speaker-2": {"role_label": "Jonas"},
            },
            "segments": [
                {
                    "id": "segment-00002",
                    "speaker_id": "speaker-2",
                    "text": "This corrected line belongs to Jonas.",
                }
            ],
        },
    )
    assert corrected["segments"][1]["text"] == "This line belongs to another speaker."
    assert corrected["segments"][1]["manual_correction"]["text"] == "This corrected line belongs to Jonas."

    draft = service.build_script_draft(job["id"], title="Imported Roundtable")
    assert draft["title"] == "Imported Roundtable"
    assert draft["source_audio_preserved"] is True
    assert draft["script_text"].splitlines() == [
        "Mara: Welcome to the local studio.",
        "Jonas: This corrected line belongs to Jonas.",
    ]


def test_diarization_partial_failure_keeps_transcript_and_requires_manual_roles(tmp_path):
    service = make_service(tmp_path, diarizer=BrokenDiarizer)
    job = create_job(service, diarize=True)
    terminal = wait_for_terminal(service, job["id"])

    assert terminal["state"] == "completed_with_warnings"
    assert terminal["warnings"][0]["code"] == "diarization_failed"
    result = service.get_result(job["id"])
    assert len(result["segments"]) == 2
    assert all(segment["speaker_id"] == "unidentified" for segment in result["segments"])
    assert "Welcome to the local studio" in service.build_script_draft(job["id"])["script_text"]


def test_selected_diarization_provider_is_persisted_and_not_substituted(tmp_path):
    service = LocalTranscriptionService(
        root_dir=tmp_path / "jobs",
        model_dir=tmp_path / "models" / "whisper-large-v3-turbo",
        auto_download=False,
        transcriber_factory=FakeTranscriber,
        pyannote_service_url="http://pyannote.test:8085",
    )
    requested_profiles = []

    def create_selected(profile_id):
        requested_profiles.append(profile_id)
        return FakeDiarizer()

    service._create_diarizer = create_selected
    job = create_job(
        service,
        diarize=True,
        diarization_provider_id="pyannote-community-1",
    )
    terminal = wait_for_terminal(service, job["id"])

    assert terminal["state"] == "completed"
    assert terminal["diarization_provider_id"] == "pyannote-community-1"
    assert requested_profiles == ["pyannote-community-1"]


def test_unknown_diarization_provider_is_rejected_before_job_creation(tmp_path):
    service = make_service(tmp_path)
    with pytest.raises(ValueError, match="Unknown local diarization provider"):
        create_job(service, diarization_provider_id="made-up-fallback")


def test_pyannote_exclusive_turns_map_to_transcript_without_fake_confidence():
    segments = [
        transcribed_segment(1, "First voice", start=0.0),
        transcribed_segment(2, "Second voice", start=1.0),
        transcribed_segment(3, "No matching turn", start=4.0),
    ]
    turns = [
        {"start": 0.0, "end": 0.9, "speaker": "SPEAKER_04"},
        {"start": 0.9, "end": 2.0, "speaker": "SPEAKER_01"},
    ]

    mapped, speakers = PyannoteCommunityDiarizer._mapped_segments(segments, turns)

    assert [row["speaker_id"] for row in mapped] == [
        "speaker-1",
        "speaker-2",
        "unidentified",
    ]
    assert all(row["speaker_confidence"] is None for row in mapped)
    assert [speaker["id"] for speaker in speakers] == [
        "speaker-1",
        "speaker-2",
        "unidentified",
    ]


def test_default_diarization_provider_remains_speechbrain(tmp_path):
    service = make_service(tmp_path)
    job = create_job(service, diarize=False)

    assert DEFAULT_DIARIZATION_PROFILE_ID == "speechbrain-ecapa-baseline"
    assert job["diarization_provider_id"] == DEFAULT_DIARIZATION_PROFILE_ID


def test_transcription_cancellation_stops_at_safe_chunk_and_preserves_source(tmp_path):
    service = make_service(tmp_path, transcriber=SlowTranscriber)
    job = create_job(service, diarize=False)
    service.cancel_job(job["id"])
    terminal = wait_for_terminal(service, job["id"])

    assert terminal["state"] == "cancelled"
    assert service.resolve_source_audio(job["id"]).is_file()


def test_retry_uses_preserved_source_after_failure(tmp_path):
    attempts = {"count": 0}

    class FlakyTranscriber(FakeTranscriber):
        def transcribe(self, *args, **kwargs):
            attempts["count"] += 1
            if attempts["count"] == 1:
                raise RuntimeError("temporary model load error")
            return super().transcribe(*args, **kwargs)

    service = make_service(tmp_path, transcriber=FlakyTranscriber)
    job = create_job(service, diarize=False)
    first = wait_for_terminal(service, job["id"])
    assert first["state"] == "failed"
    assert service.resolve_source_audio(job["id"]).is_file()

    service.retry_job(job["id"])
    second = wait_for_terminal(service, job["id"])
    assert second["state"] == "completed"
    assert attempts["count"] == 2


def test_long_multi_speaker_result_remains_durable(tmp_path):
    class LongTranscriber(FakeTranscriber):
        def transcribe(self, _audio_path, *, progress, cancel_event, **_kwargs):
            segments = []
            for index in range(240):
                if cancel_event.is_set():
                    raise TranscriptionCancelled("cancelled")
                segments.append(transcribed_segment(index + 1, f"Long-form line {index + 1}.", start=index * 1.1))
            progress(70, "Long-form transcription complete")
            return {
                "segments": segments,
                "duration_seconds": 264.0,
                "detected_language": "en",
                "language_confidence": 0.97,
                "provider": {"id": "fake-whisper", "model_license": "MIT"},
            }

    class LongDiarizer(FakeDiarizer):
        def diarize(self, _audio_path, segments, *, speaker_count, progress, cancel_event):
            rows = []
            speakers = []
            for speaker_index in range(3):
                speakers.append(
                    {
                        "id": f"speaker-{speaker_index + 1}",
                        "label": f"Speaker {speaker_index + 1}",
                        "segment_count": 80,
                    }
                )
            for index, segment in enumerate(segments):
                speaker_index = (index % 3) + 1
                rows.append(
                    {
                        **segment,
                        "speaker_id": f"speaker-{speaker_index}",
                        "speaker_label": f"Speaker {speaker_index}",
                        "speaker_confidence": 0.81,
                    }
                )
            progress(88, "Long-form speaker pass complete")
            return {"segments": rows, "speakers": speakers, "provider": {"id": "fake-diarizer"}}

    service = make_service(tmp_path, transcriber=LongTranscriber, diarizer=LongDiarizer)
    job = create_job(service, diarize=True, speaker_count=3)
    terminal = wait_for_terminal(service, job["id"])
    assert terminal["state"] == "completed"
    assert len(service.get_result(job["id"])["segments"]) == 240

    reloaded = LocalTranscriptionService(
        root_dir=tmp_path / "jobs",
        model_dir=tmp_path / "models" / "whisper-large-v3-turbo",
        auto_download=False,
        transcriber_factory=LongTranscriber,
        diarizer_factory=LongDiarizer,
    )
    assert len(reloaded.get_result(job["id"])["segments"]) == 240

    recent = reloaded.list_jobs(limit=1)
    assert [item["id"] for item in recent] == [job["id"]]
    assert recent[0]["result_available"] is True
    assert "source_path" not in recent[0]


def test_baseline_diarizer_clusters_embeddings_and_marks_short_noise_unidentified(tmp_path):
    vectors = {
        0: np.array([1.0, 0.0], dtype=np.float32),
        1: np.array([0.98, 0.02], dtype=np.float32),
        2: np.array([0.0, 1.0], dtype=np.float32),
    }

    def embedding_provider(_path, start, _end):
        return vectors[int(start)]

    diarizer = BaselineSpeakerDiarizer(
        embedding_provider=embedding_provider,
        similarity_threshold=0.8,
    )
    segments = [
        {**transcribed_segment(1, "First voice", start=0), "end": 0.9},
        {**transcribed_segment(2, "Same voice", start=1), "end": 1.9},
        {**transcribed_segment(3, "Other voice", start=2), "end": 2.9},
        {**transcribed_segment(4, "Noise burst", start=3), "end": 3.2},
    ]
    result = diarizer.diarize(
        tmp_path / "unused.wav",
        segments,
        speaker_count=None,
        progress=lambda *_args: None,
        cancel_event=__import__("threading").Event(),
    )

    assert result["segments"][0]["speaker_id"] == result["segments"][1]["speaker_id"]
    assert result["segments"][2]["speaker_id"] != result["segments"][0]["speaker_id"]
    assert result["segments"][3]["speaker_id"] == "unidentified"


def test_rejects_non_audio_and_oversized_imports(tmp_path):
    service = LocalTranscriptionService(
        root_dir=tmp_path / "jobs",
        model_dir=tmp_path / "models",
        max_file_size=4,
        auto_download=False,
        transcriber_factory=FakeTranscriber,
        diarizer_factory=FakeDiarizer,
    )
    with pytest.raises(ValueError, match="Choose WAV"):
        service.create_job(io.BytesIO(b"text"), filename="notes.txt")
    with pytest.raises(ValueError, match="larger"):
        service.create_job(io.BytesIO(b"12345"), filename="too-large.wav")


def test_multilingual_translation_job_records_source_and_output_language(tmp_path):
    service = make_service(tmp_path)
    job = create_job(
        service,
        diarize=False,
        provider_id="whisper-large-v3-turbo",
        language="es",
        task="translate",
    )
    terminal = wait_for_terminal(service, job["id"])

    assert terminal["state"] == "completed"
    result = service.get_result(job["id"])
    assert result["language"]["requested"] == "es"
    assert result["language"]["output"] == "en"
    assert result["language"]["task"] == "translate"
    assert result["language"]["production_support"] == "speech_translation_to_english"


def test_whisper_turbo_forwards_language_and_translation_task_to_runtime(tmp_path):
    class CapturingWhisperModel:
        def __init__(self):
            self.calls = []

        def transcribe(self, audio_path, **kwargs):
            self.calls.append((audio_path, kwargs))
            words = [
                SimpleNamespace(
                    word=" Hola",
                    start=0.0,
                    end=0.45,
                    probability=0.97,
                )
            ]
            segments = [
                SimpleNamespace(
                    start=0.0,
                    end=0.5,
                    text="Hello.",
                    words=words,
                    avg_logprob=-0.04,
                    no_speech_prob=0.01,
                )
            ]
            info = SimpleNamespace(
                duration=0.5,
                duration_after_vad=0.5,
                language="es",
                language_probability=0.99,
            )
            return iter(segments), info

    transcriber = FasterWhisperTranscriber(
        model_dir=tmp_path / "whisper-large-v3-turbo",
        auto_download=False,
        profile=TRANSCRIPTION_PROFILES["whisper-large-v3-turbo"],
    )
    model = CapturingWhisperModel()
    transcriber._model = model
    transcriber.runtime_device = "cuda"
    transcriber.compute_type = "float16"

    result = transcriber.transcribe(
        tmp_path / "spanish.wav",
        progress=lambda *_args: None,
        cancel_event=threading.Event(),
        language="es",
        task="translate",
    )

    assert model.calls[0][1]["language"] == "es"
    assert model.calls[0][1]["task"] == "translate"
    assert model.calls[0][1]["word_timestamps"] is True
    assert result["detected_language"] == "es"
    assert result["segments"][0]["text"] == "Hello."
    assert result["provider"]["model_id"] == "openai/whisper-large-v3-turbo"
    assert result["provider"]["runtime_model_id"] == "mobiuslabsgmbh/faster-whisper-large-v3-turbo"
    assert result["generation_provenance"]["engine_id"] == "whisper-large-v3-turbo-transcription"


def test_small_english_profile_rejects_translation_and_non_english_language(tmp_path):
    service = make_service(tmp_path)
    with pytest.raises(ValueError, match="does not support"):
        create_job(
            service,
            provider_id="faster-whisper-small-en",
            task="translate",
        )
    with pytest.raises(ValueError, match="English audio only"):
        create_job(
            service,
            provider_id="faster-whisper-small-en",
            language="fr",
        )

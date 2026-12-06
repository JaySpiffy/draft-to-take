import base64
import io
import wave

import numpy as np
import pytest
from fastapi import HTTPException

import docker.qwen_dialogue_service as qwen_service
from docker.qwen_dialogue_service import GenerateRequest


def _wav_base64(sample_rate=24000, frames=2400, channels=1):
    output = io.BytesIO()
    with wave.open(output, "wb") as writer:
        writer.setnchannels(channels)
        writer.setsampwidth(2)
        writer.setframerate(sample_rate)
        writer.writeframes(b"\x00\x00" * frames * channels)
    return base64.b64encode(output.getvalue()).decode("ascii")


def _request(**overrides):
    payload = {
        "protocol": qwen_service.PROTOCOL,
        "model_id": qwen_service.MODEL_ID,
        "text": "Keep the light low.",
        "speaker_audio_base64": _wav_base64(),
        "production_language": "en",
    }
    payload.update(overrides)
    return GenerateRequest(**payload)


def test_worker_advertises_reference_style_without_false_emotion_controls(monkeypatch):
    monkeypatch.setattr(qwen_service, "_cached_model_path", lambda: "")
    status = qwen_service.service_status()

    assert "reference_audio" in status["capabilities"]
    assert "reference_text" in status["capabilities"]
    assert "reference_style" in status["capabilities"]
    assert "emotion_vectors" not in status["capabilities"]
    assert "emotion_text" not in status["capabilities"]
    assert "emotion_reference" not in status["capabilities"]
    assert status["emotion_transport"] == "reference_style_only"
    assert status["emotion_profile"] == "qwen3-base-reference-style-v1"


@pytest.mark.parametrize(
    "overrides",
    [
        {"emotion_control_method": "from_vectors", "emotion_vectors": [0.2, 0, 0, 0, 0, 0, 0, 0]},
        {"emotion_control_method": "from_text", "emotion_text": "Speak with restrained anger."},
        {"emotion_control_method": "from_reference", "emotion_reference_audio_base64": _wav_base64()},
    ],
)
def test_worker_rejects_authored_emotion_instead_of_ignoring_it(overrides):
    with pytest.raises(HTTPException, match="no verified per-line emotion"):
        qwen_service.validate_emotion_request(_request(**overrides))


def test_reference_decoder_downmixes_stereo_to_mono():
    samples, sample_rate = qwen_service.decode_reference_audio(_wav_base64(channels=2))

    assert sample_rate == 24000
    assert isinstance(samples, np.ndarray)
    assert samples.ndim == 1
    assert samples.shape[0] == 2400


def test_generate_uses_reference_transcript_when_present(monkeypatch):
    calls = []

    class FakeModel:
        def generate_voice_clone(self, **kwargs):
            calls.append(kwargs)
            return [np.zeros(2400, dtype=np.float32)], 24000

    monkeypatch.setattr(qwen_service, "get_model", lambda: FakeModel())
    result = qwen_service.generate(
        _request(
            reference_text="This is the exact prepared voice sample.",
            seed=7,
        )
    )

    assert calls[0]["ref_text"] == "This is the exact prepared voice sample."
    assert calls[0]["x_vector_only_mode"] is False
    assert calls[0]["language"] == "English"
    assert result["reference_mode"] == "audio_and_transcript"
    assert result["reference_text_used"] is True
    assert result["emotion_transport"] == "reference_style_only"
    assert base64.b64decode(result["audio_base64"]).startswith(b"RIFF")


def test_generate_records_embedding_only_mode_without_transcript(monkeypatch):
    calls = []

    class FakeModel:
        def generate_voice_clone(self, **kwargs):
            calls.append(kwargs)
            return [np.zeros(1200, dtype=np.float32)], 24000

    monkeypatch.setattr(qwen_service, "get_model", lambda: FakeModel())
    result = qwen_service.generate(_request(reference_text=""))

    assert calls[0]["ref_text"] is None
    assert calls[0]["x_vector_only_mode"] is True
    assert result["reference_mode"] == "speaker_embedding_only"
    assert result["reference_text_used"] is False

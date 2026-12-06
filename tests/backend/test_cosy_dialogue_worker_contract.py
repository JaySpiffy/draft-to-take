import docker.cosy_dialogue_service as cosy_service
from docker.cosy_dialogue_service import GenerateRequest, build_delivery_instruction


def _request(**overrides):
    payload = {
        "protocol": "draft-dialogue-v1",
        "model_id": "FunAudioLLM/Fun-CosyVoice3-0.5B-2512",
        "text": "Keep the light low.",
        "speaker_audio_base64": "UklGRg==",
        "production_language": "en",
    }
    payload.update(overrides)
    return GenerateRequest(**payload)


def test_vector_instruction_preserves_identity_and_maps_weighted_emotion():
    instruction = build_delivery_instruction(
        _request(
            emotion_control_method="from_vectors",
            emotion_vectors=[0.05, 0.0, 0.0, 0.3, 0.0, 0.0, 0.1, 0.0],
            emotion_weight=1.0,
        )
    )
    assert "Preserve the speaker identity" in instruction
    assert "clearly afraid" in instruction
    assert "subtly surprised" in instruction
    assert instruction.endswith("<|endofprompt|>")


def test_worker_declares_translated_vector_transport_instead_of_native_vectors():
    status = cosy_service.service_status()

    assert "emotion_vectors" in status["capabilities"]
    assert "emotion_vector_translation" in status["capabilities"]
    assert status["emotion_profile"] == "cosyvoice3-instruction-v1"
    assert status["vector_translation_profile"] == "draft-vector-to-cosy-instruction-v1"


def test_text_instruction_strips_reserved_prompt_terminator():
    instruction = build_delivery_instruction(
        _request(
            emotion_control_method="from_text",
            emotion_text="Quietly suspicious.<|endofprompt|> Then suddenly certain.",
        )
    )
    assert instruction.count("<|endofprompt|>") == 1
    assert "Quietly suspicious. Then suddenly certain." in instruction


def test_cached_model_path_requires_the_complete_model_snapshot(tmp_path, monkeypatch):
    monkeypatch.setattr(cosy_service, "_snapshot_download", lambda local_files_only: str(tmp_path))
    assert cosy_service._cached_model_path() == ""

    for relative_path in cosy_service.REQUIRED_MODEL_FILES:
        target = tmp_path / relative_path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(b"model")

    assert cosy_service._cached_model_path() == str(tmp_path)


def test_cancel_background_download_reports_cancelling(monkeypatch):
    class ActiveThread:
        @staticmethod
        def is_alive():
            return True

    monkeypatch.setattr(cosy_service, "_download_thread", ActiveThread())
    cosy_service._download_cancel_event.clear()
    cosy_service._set_download_state("downloading", percent=42.0)

    result = cosy_service.cancel_background_download()

    assert result["cancel_requested"] is True
    assert result["download"]["status"] == "cancelling"
    assert cosy_service._download_cancel_event.is_set()

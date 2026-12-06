import base64
import asyncio
import io
import wave
from pathlib import Path
from types import SimpleNamespace

import pytest

import backend.api.services.tts_service as tts_service_module
from backend.api.exceptions import ValidationError
from backend.api.models import DialogueEngineLifecycleRequest, DialogueEngineSelection, TimelineProject
from backend.api.services.dialogue_engine_policy import (
    COSYVOICE3_DIALOGUE_PROVIDER_ID,
    DIALOGUE_PROTOCOL,
    QWEN3_BASE_DIALOGUE_PROVIDER_ID,
    get_dialogue_engine_policy,
    list_dialogue_engine_policies,
)
from backend.api.services.tts_service import TTSService
from backend.api.services.timeline_service import TimelineService
from backend.api.routers.conversation import list_dialogue_providers, manage_dialogue_provider_lifecycle


def _wav_bytes(sample_rate=24000, frames=2400):
    output = io.BytesIO()
    with wave.open(output, "wb") as writer:
        writer.setnchannels(1)
        writer.setsampwidth(2)
        writer.setframerate(sample_rate)
        writer.writeframes(b"\x00\x00" * frames)
    return output.getvalue()


def test_dialogue_policy_lists_managed_and_compatible_local_choices():
    policies = list_dialogue_engine_policies()
    assert [policy["provider_id"] for policy in policies] == [
        "indextts2",
        "cosyvoice3",
        "qwen3-tts-base",
        "compatible-local",
    ]
    assert policies[0]["selectable"] is True
    assert "emotion_vectors" in policies[0]["capabilities"]
    assert policies[1]["user_managed"] is False
    assert policies[1]["license_label"] == "Apache-2.0"
    assert "emotion_reference" not in policies[1]["capabilities"]
    assert "download" in policies[1]["lifecycle"]
    assert policies[1]["estimated_download_size_bytes"] == 9_747_516_745
    assert policies[1]["storage_location"] == "shared/models/checkpoints/hf_cache"
    assert policies[2]["user_managed"] is False
    assert policies[2]["license_label"] == "Apache-2.0"
    assert "reference_style" in policies[2]["capabilities"]
    assert "emotion_vectors" not in policies[2]["capabilities"]
    assert policies[2]["estimated_download_size_bytes"] == 2_705_823_826
    assert policies[3]["user_managed"] is True


def test_dialogue_provider_catalog_preserves_index_background_load_state():
    request = SimpleNamespace(
        app=SimpleNamespace(
            state=SimpleNamespace(
                model_loaded=False,
                tts=None,
                tts_runtime_load_state={"status": "loading", "detail": "Loading IndexTTS2."},
                tts_lazy_loading_enabled=True,
                tts_loaded_at=None,
                tts_unloaded_at=None,
                tts_vram_guard=None,
                tts_service=None,
                cmd_args=None,
            )
        )
    )

    response = asyncio.run(list_dialogue_providers(request))
    index_provider = response.details["providers"][0]

    assert index_provider["provider_id"] == "indextts2"
    assert index_provider["runtime_status"]["load"]["status"] == "loading"


def test_dialogue_selection_is_persisted_on_timeline_projects():
    project = TimelineProject(
        project_id="timeline-1",
        project_name="Local engine project",
        dialogue_engine_selection=DialogueEngineSelection(
            provider_id="compatible-local",
            base_url="http://127.0.0.1:8060",
            model="user/dialogue-model",
        ),
    )
    payload = project.model_dump(mode="json")
    assert payload["dialogue_engine_selection"]["provider_id"] == "compatible-local"
    assert payload["dialogue_engine_selection"]["model"] == "user/dialogue-model"


def test_existing_timeline_dialogue_engine_can_be_switched_without_touching_tracks(tmp_path):
    service = TimelineService(tts_service=None)
    service.timeline_dir = tmp_path / "timeline_projects"
    service.timeline_dir.mkdir(parents=True, exist_ok=True)
    created = service.create_timeline_project("Switchable project")
    project_id = created["project_id"]
    existing_tracks = [{"track_id": "track-1", "segments": [{"audio_filename": "existing.wav"}]}]
    service.active_projects[project_id]["project"]["tracks"] = existing_tracks

    result = service.update_project_dialogue_engine(
        project_id,
        {
            "provider_id": "compatible-local",
            "base_url": "http://127.0.0.1:8060",
            "model": "user/dialogue-model",
        },
    )

    project = service.get_timeline_project(project_id)["project"]
    assert result["dialogue_engine_selection"]["provider_id"] == "compatible-local"
    assert project["dialogue_engine_selection"]["model"] == "user/dialogue-model"
    assert project["tracks"] == existing_tracks


def test_compatible_local_dialogue_generates_without_loading_indextts(tmp_path, monkeypatch):
    speakers_dir = tmp_path / "speakers"
    output_dir = tmp_path / "outputs"
    speakers_dir.mkdir()
    output_dir.mkdir()
    (speakers_dir / "Voice.wav").write_bytes(_wav_bytes())
    monkeypatch.setattr(tts_service_module, "SPEAKERS_DIR", speakers_dir)
    monkeypatch.setattr(tts_service_module, "OUTPUT_DIR", output_dir)
    calls = []

    def client(method, path, payload, timeout):
        calls.append((method, path, payload, timeout))
        if path == "/status":
            return {
                "available": True,
                "protocol": DIALOGUE_PROTOCOL,
                "model_id": "user/dialogue-model",
                "capabilities": ["reference_audio", "emotion_vectors"],
            }
        assert payload["model_id"] == "user/dialogue-model"
        assert payload["speaker_audio_base64"]
        assert payload["emotion_vectors"][0] == pytest.approx(0.2)
        return {
            "audio_base64": base64.b64encode(_wav_bytes()).decode("ascii"),
            "model_revision": "local-revision",
        }

    service = TTSService(tts_core=None, dialogue_http_client=client)
    result = service.generate_single_tts(
        speaker_filename="Voice.wav",
        text="I am still here.",
        emotion_control_method="from_vectors",
        emotion_vectors=[0.2, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
        dialogue_engine_selection={
            "provider_id": "compatible-local",
            "base_url": "http://127.0.0.1:8060",
            "model": "user/dialogue-model",
        },
    )

    assert Path(result["audio_path"]).is_file()
    assert result["generation_provenance"]["engine_id"] == "compatible-local-dialogue"
    assert result["generation_provenance"]["model_id"] == "user/dialogue-model"
    assert result["generation_provenance"]["commercial_status"] == "unknown"
    assert "audio_base64" not in result
    assert [call[1] for call in calls] == ["/status", "/generate"]


def test_compatible_local_dialogue_rejects_unsupported_emotion_controls(tmp_path, monkeypatch):
    speakers_dir = tmp_path / "speakers"
    speakers_dir.mkdir()
    (speakers_dir / "Voice.wav").write_bytes(_wav_bytes())
    monkeypatch.setattr(tts_service_module, "SPEAKERS_DIR", speakers_dir)
    monkeypatch.setattr(tts_service_module, "OUTPUT_DIR", tmp_path / "outputs")

    def client(method, path, payload, timeout):
        if path == "/status":
            return {
                "available": True,
                "protocol": DIALOGUE_PROTOCOL,
                "model_id": "user/basic-model",
                "capabilities": ["reference_audio"],
            }
        raise AssertionError("Generation must not run when the capability is missing")

    service = TTSService(tts_core=None, dialogue_http_client=client)
    with pytest.raises(ValidationError, match="Missing capabilities: emotion_vectors"):
        service.generate_single_tts(
            speaker_filename="Voice.wav",
            text="This must stay angry.",
            emotion_control_method="from_vectors",
            emotion_vectors=[0.2, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            dialogue_engine_selection={
                "provider_id": "compatible-local",
                "base_url": "http://localhost:8060",
                "model": "user/basic-model",
            },
        )


def test_cosyvoice3_dialogue_uses_managed_service_and_preserves_provenance(tmp_path, monkeypatch):
    speakers_dir = tmp_path / "speakers"
    output_dir = tmp_path / "outputs"
    speakers_dir.mkdir()
    output_dir.mkdir()
    (speakers_dir / "Voice.wav").write_bytes(_wav_bytes())
    monkeypatch.setattr(tts_service_module, "SPEAKERS_DIR", speakers_dir)
    monkeypatch.setattr(tts_service_module, "OUTPUT_DIR", output_dir)
    calls = []

    def client(method, path, payload, timeout):
        calls.append((method, path, payload, timeout))
        if path == "/status":
            return {
                "available": True,
                "protocol": DIALOGUE_PROTOCOL,
                "model_id": "FunAudioLLM/Fun-CosyVoice3-0.5B-2512",
                "model_revision": "29e01c4e8d000f4bcd70751be16fa94bf3d85a18",
                "capabilities": [
                    "reference_audio",
                    "emotion_vectors",
                    "emotion_text",
                    "seed",
                ],
            }
        assert payload["emotion_control_method"] == "from_vectors"
        assert payload["model_id"] == "FunAudioLLM/Fun-CosyVoice3-0.5B-2512"
        assert "sampling" not in payload
        assert "emotion_reference_audio_base64" not in payload
        return {
            "audio_base64": base64.b64encode(_wav_bytes()).decode("ascii"),
            "model_id": "FunAudioLLM/Fun-CosyVoice3-0.5B-2512",
            "model_revision": "29e01c4e8d000f4bcd70751be16fa94bf3d85a18",
            "provider_version": "1.0",
        }

    service = TTSService(tts_core=None, dialogue_http_client=client)
    result = service.generate_single_tts(
        speaker_filename="Voice.wav",
        text="Keep the light low.",
        emotion_control_method="from_vectors",
        emotion_vectors=[0.0, 0.0, 0.0, 0.2, 0.0, 0.0, 0.05, 0.0],
        seed=41,
        dialogue_engine_selection={"provider_id": COSYVOICE3_DIALOGUE_PROVIDER_ID},
    )

    assert Path(result["audio_path"]).is_file()
    assert result["generation_provenance"]["engine_id"] == "cosyvoice3-dialogue"
    assert result["generation_provenance"]["model_id"] == "FunAudioLLM/Fun-CosyVoice3-0.5B-2512"
    assert result["generation_provenance"]["commercial_status"] == "allowed"
    assert result["generation_parameters"]["sampling_controls_used"] is False
    assert [call[1] for call in calls] == ["/status", "/generate"]


def test_cosyvoice3_blocks_separate_emotion_reference_before_generation(tmp_path, monkeypatch):
    speakers_dir = tmp_path / "speakers"
    speakers_dir.mkdir()
    (speakers_dir / "Voice.wav").write_bytes(_wav_bytes())
    (speakers_dir / "Emotion.wav").write_bytes(_wav_bytes())
    monkeypatch.setattr(tts_service_module, "SPEAKERS_DIR", speakers_dir)
    monkeypatch.setattr(tts_service_module, "OUTPUT_DIR", tmp_path / "outputs")

    def client(method, path, payload, timeout):
        if path == "/status":
            return {
                "available": True,
                "protocol": DIALOGUE_PROTOCOL,
                "model_id": "FunAudioLLM/Fun-CosyVoice3-0.5B-2512",
                "capabilities": ["reference_audio", "emotion_vectors", "emotion_text"],
            }
        raise AssertionError("CosyVoice3 generation must not run for an unsupported emotion reference")

    service = TTSService(tts_core=None, dialogue_http_client=client)
    with pytest.raises(ValidationError, match="Missing capabilities: emotion_reference"):
        service.generate_single_tts(
            speaker_filename="Voice.wav",
            text="Keep the light low.",
            emotion_control_method="from_reference",
            emotion_reference_filename="Emotion.wav",
            dialogue_engine_selection={"provider_id": COSYVOICE3_DIALOGUE_PROVIDER_ID},
        )


def test_qwen3_base_uses_saved_reference_text_and_reference_style_provenance(tmp_path, monkeypatch):
    speakers_dir = tmp_path / "speakers"
    output_dir = tmp_path / "outputs"
    speakers_dir.mkdir()
    output_dir.mkdir()
    (speakers_dir / "Voice.wav").write_bytes(_wav_bytes())
    (speakers_dir / "Voice.voice.json").write_text(
        '{"sample_text":"This is the saved prepared voice sentence."}',
        encoding="utf-8",
    )
    monkeypatch.setattr(tts_service_module, "SPEAKERS_DIR", speakers_dir)
    monkeypatch.setattr(tts_service_module, "OUTPUT_DIR", output_dir)
    calls = []

    def client(method, path, payload, timeout):
        calls.append((method, path, payload, timeout))
        if path == "/status":
            return {
                "available": True,
                "protocol": DIALOGUE_PROTOCOL,
                "model_id": "Qwen/Qwen3-TTS-12Hz-0.6B-Base",
                "capabilities": [
                    "reference_audio",
                    "reference_text",
                    "reference_style",
                    "sampling_controls",
                ],
            }
        assert payload["reference_text"] == "This is the saved prepared voice sentence."
        assert payload["emotion_control_method"] == "from_speaker"
        return {
            "audio_base64": base64.b64encode(_wav_bytes()).decode("ascii"),
            "model_id": "Qwen/Qwen3-TTS-12Hz-0.6B-Base",
            "model_revision": "5d83992436eae1d760afd27aff78a71d676296fc",
            "reference_mode": "audio_and_transcript",
        }

    service = TTSService(tts_core=None, dialogue_http_client=client)
    result = service.generate_single_tts(
        speaker_filename="Voice.wav",
        text="Keep the light low.",
        dialogue_engine_selection={"provider_id": QWEN3_BASE_DIALOGUE_PROVIDER_ID},
    )

    assert Path(result["audio_path"]).is_file()
    assert result["generation_provenance"]["engine_id"] == "qwen3-tts-base-dialogue"
    assert result["generation_provenance"]["model_id"] == "Qwen/Qwen3-TTS-12Hz-0.6B-Base"
    assert result["generation_provenance"]["extra"]["emotion_transport"] == "reference_style_only"
    assert result["reference_mode"] == "audio_and_transcript"
    assert [call[1] for call in calls] == ["/status", "/generate"]


def test_qwen3_base_blocks_authored_vectors_before_generation(tmp_path, monkeypatch):
    speakers_dir = tmp_path / "speakers"
    speakers_dir.mkdir()
    (speakers_dir / "Voice.wav").write_bytes(_wav_bytes())
    monkeypatch.setattr(tts_service_module, "SPEAKERS_DIR", speakers_dir)
    monkeypatch.setattr(tts_service_module, "OUTPUT_DIR", tmp_path / "outputs")

    def client(method, path, payload, timeout):
        if path == "/status":
            return {
                "available": True,
                "protocol": DIALOGUE_PROTOCOL,
                "model_id": "Qwen/Qwen3-TTS-12Hz-0.6B-Base",
                "capabilities": ["reference_audio", "reference_text", "reference_style"],
            }
        raise AssertionError("Qwen3-TTS generation must not run for unsupported authored emotion")

    service = TTSService(tts_core=None, dialogue_http_client=client)
    with pytest.raises(ValidationError, match="Missing capabilities: emotion_vectors"):
        service.generate_single_tts(
            speaker_filename="Voice.wav",
            text="This must sound afraid.",
            emotion_control_method="from_vectors",
            emotion_vectors=[0, 0, 0, 0.25, 0, 0, 0, 0],
            dialogue_engine_selection={"provider_id": QWEN3_BASE_DIALOGUE_PROVIDER_ID},
        )


def test_index_selection_remains_the_managed_default():
    policy = get_dialogue_engine_policy(None)
    assert policy.provider_id == "indextts2"
    assert policy.engine_id == "indextts2-dialogue"
    assert policy.selectable is True


def test_managed_dialogue_lifecycle_maps_only_trusted_actions():
    calls = []

    def client(method, path, payload, timeout):
        calls.append((method, path, payload, timeout))
        return {"accepted": True}

    service = TTSService(tts_core=None, dialogue_http_client=client)
    provider_actions = {
        COSYVOICE3_DIALOGUE_PROVIDER_ID: (
            ("download", "/download"),
            ("cancel_download", "/download/cancel"),
            ("load", "/load"),
            ("unload", "/unload"),
        ),
        QWEN3_BASE_DIALOGUE_PROVIDER_ID: (
            ("download", "/download"),
            ("load", "/load"),
            ("unload", "/unload"),
        ),
    }
    for provider_id, actions in provider_actions.items():
        for action, endpoint in actions:
            assert service.manage_dialogue_provider_lifecycle(
                {"provider_id": provider_id},
                action,
            ) == {"accepted": True}
            assert calls[-1][0:2] == ("POST", endpoint)

    with pytest.raises(ValidationError, match="cannot be interrupted safely"):
        service.manage_dialogue_provider_lifecycle(
            {"provider_id": QWEN3_BASE_DIALOGUE_PROVIDER_ID},
            "cancel_download",
        )

    with pytest.raises(ValidationError, match="manages its own"):
        service.manage_dialogue_provider_lifecycle(
            {
                "provider_id": "compatible-local",
                "base_url": "http://127.0.0.1:8060",
                "model": "user/dialogue-model",
            },
            "load",
        )

    with pytest.raises(ValidationError, match="Unsupported dialogue lifecycle action"):
        service.manage_dialogue_provider_lifecycle(
            {"provider_id": COSYVOICE3_DIALOGUE_PROVIDER_ID},
            "delete_everything",
        )


def test_cosy_load_route_returns_accepted_state_without_blocking_status_poll():
    class LifecycleService:
        def __init__(self):
            self.status_requested = False

        def manage_dialogue_provider_lifecycle(self, selection, action):
            assert selection["provider_id"] == COSYVOICE3_DIALOGUE_PROVIDER_ID
            assert action == "load"
            return {"load": {"status": "loading", "detail": "Loading CosyVoice3."}}

        def get_dialogue_provider_status(self, *args, **kwargs):
            self.status_requested = True
            raise AssertionError("The accepted load route must not perform an immediate status request")

    service = LifecycleService()
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(tts_service=service)))
    payload = DialogueEngineLifecycleRequest(
        selection=DialogueEngineSelection(provider_id=COSYVOICE3_DIALOGUE_PROVIDER_ID),
        action="load",
    )

    response = asyncio.run(manage_dialogue_provider_lifecycle(payload, request))

    assert response.details["status"]["available"] is True
    assert response.details["status"]["load"]["status"] == "loading"
    assert service.status_requested is False


def test_cosy_unload_route_clears_nested_loaded_state_without_status_poll():
    class LifecycleService:
        def manage_dialogue_provider_lifecycle(self, selection, action):
            assert action == "unload"
            return {"model_loaded": False, "unloaded": True}

        def get_dialogue_provider_status(self, *args, **kwargs):
            raise AssertionError("Unload completion must not depend on a follow-up status request")

    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(tts_service=LifecycleService())))
    payload = DialogueEngineLifecycleRequest(
        selection=DialogueEngineSelection(provider_id=COSYVOICE3_DIALOGUE_PROVIDER_ID),
        action="unload",
    )

    response = asyncio.run(manage_dialogue_provider_lifecycle(payload, request))

    assert response.details["status"]["model_loaded"] is False
    assert response.details["status"]["load"]["status"] == "idle"

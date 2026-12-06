import asyncio
import json
from pathlib import Path

import pytest

from backend.api.providers import (
    DialogueEngine,
    DiarizationEngine,
    ImageGenerationEngine,
    MusicEngine,
    RestorationEngine,
    ScriptAIProvider,
    SoundEffectEngine,
    TranscriptionEngine,
    VoiceDesignerEngine,
    PerformanceConditioningArtifact,
    PerformanceVideoMode,
    WAN22_ANIMATE_PROFILE,
    provider_registry,
)
from backend.api.providers.adapters import (
    CompatibleLocalDialogueAdapter,
    ComfyUIImageGenerationAdapter,
    CompatibleLocalVoiceDesignerAdapter,
    DeepFilterNetRestorationAdapter,
    FasterWhisperTranscriptionAdapter,
    IndexTTS2DialogueAdapter,
    OmniVoiceDesignerAdapter,
    PyannoteCommunityDiarizationAdapter,
    Qwen3BaseDialogueAdapter,
    QwenVoiceDesignerAdapter,
    OpenAICompatibleScriptAdapter,
    SidecarMusicAdapter,
    SidecarSoundEffectAdapter,
    SpeechBrainDiarizationAdapter,
    WhisperLargeV3TurboTranscriptionAdapter,
)
from backend.api.providers.descriptors import CatalogueStatus, EngineDomain, ModelDomain
from backend.api.routers.providers import (
    get_provider_engine,
    get_provider_model,
    get_provider_model_compatibility,
    list_provider_engines,
    list_provider_models,
)


REPO_ROOT = Path(__file__).resolve().parents[2]


def test_registry_has_one_distinct_contract_for_each_production_domain():
    descriptors = provider_registry.descriptors()
    domains = {descriptor.domain for descriptor in descriptors}

    assert set(EngineDomain) <= domains
    assert len({descriptor.id for descriptor in descriptors}) == len(descriptors)
    assert all(descriptor.trusted_adapter for descriptor in descriptors)


def test_registered_models_reference_only_known_trusted_adapters():
    model_registry = provider_registry.model_registry()
    engine_ids = {descriptor.id for descriptor in provider_registry.descriptors()}

    for model in model_registry["models"]:
        for adapter_id in model["compatible_adapter_ids"]:
            assert adapter_id in engine_ids


def test_known_model_compatibility_keeps_protocol_and_licence_separate():
    decision = provider_registry.model_use_decision(
        "omnivoice-voice-designer",
        "omnivoice-pretrained",
    )

    assert decision["compatible"] is True
    assert decision["runtime_selection_allowed"] is True
    assert decision["runtime_selection_status"] == "allowed"
    assert decision["commercial_status"] == "noncommercial"
    assert decision["commercial_permission"] is False
    assert decision["draft_to_take_distribution_approved"] is False
    assert decision["redistribution_status"] == "bundling_blocked"


def test_unknown_user_model_can_use_supported_protocol_without_gaining_permission():
    decision = provider_registry.model_use_decision(
        "lm-studio-script",
        "user/example-model",
    )

    assert decision["compatible"] is True
    assert decision["runtime_selection_allowed"] is True
    assert decision["runtime_selection_status"] == "allowed_with_notice"
    assert decision["registered"] is False
    assert decision["commercial_status"] == "unknown"
    assert decision["commercial_permission"] is False
    assert decision["draft_to_take_distribution_approved"] is False
    assert "have not been verified" in decision["warning"]

    voice_decision = provider_registry.model_use_decision(
        "compatible-local-voice-designer",
        "user/voice-model",
    )
    assert voice_decision["compatible"] is True
    assert voice_decision["runtime_selection_allowed"] is True
    assert voice_decision["commercial_status"] == "unknown"

    dialogue_decision = provider_registry.model_use_decision(
        "compatible-local-dialogue",
        "user/dialogue-model",
    )
    assert dialogue_decision["compatible"] is True
    assert dialogue_decision["runtime_selection_allowed"] is True
    assert dialogue_decision["commercial_status"] == "unknown"


def test_unknown_model_is_rejected_by_fixed_model_adapter():
    decision = provider_registry.model_use_decision(
        "indextts2-dialogue",
        "user/random-tts",
    )

    assert decision["compatible"] is False
    assert decision["runtime_selection_allowed"] is False
    assert decision["runtime_selection_status"] == "incompatible"
    assert decision["commercial_permission"] is False


def test_registry_snapshot_is_json_serializable_and_names_its_sources():
    snapshot = provider_registry.snapshot()
    serialized = json.dumps(snapshot)

    assert serialized
    assert snapshot["source"] == {
        "model_registry": "compliance/model-registry.json",
        "commercial_policy": "compliance/commercial-build-policy.json",
    }
    assert snapshot["policy"]["allow_arbitrary_python_plugins"] is False
    assert snapshot["policy"]["allow_compatible_user_models_with_notice"] is True
    assert snapshot["policy"]["unknown_user_model_runtime_blocked"] is False
    assert set(snapshot["catalogue_statuses"]) == {status.value for status in CatalogueStatus}
    assert set(snapshot["engine_domains"]) == {domain.value for domain in EngineDomain}
    assert set(snapshot["model_domains"]) == {domain.value for domain in ModelDomain}


def test_model_catalogue_distinguishes_static_research_from_runtime_state():
    catalogue = provider_registry.catalogue(domain="dialogue", commercial_status="allowed")

    assert catalogue["total"] >= 2
    assert all("dialogue" in model["domains"] for model in catalogue["models"])
    assert all(model["commercial_status"] == "allowed" for model in catalogue["models"])
    assert "Installed and loaded are live runtime states" in catalogue["runtime_state_note"]
    assert set(catalogue["counts"]["statuses"]) == {status.value for status in CatalogueStatus}


def test_model_catalogue_searches_identity_architecture_and_capabilities():
    by_name = provider_registry.catalogue(query="indextts")
    by_capability = provider_registry.catalogue(query="voice_cloning")

    assert any(model["id"] == "indextts2" for model in by_name["models"])
    assert any("voice_cloning" in model["capabilities"] for model in by_capability["models"])


def test_schema_v4_catalogue_records_have_evidence_and_truthful_capability_boundaries():
    registry = provider_registry.model_registry()

    assert registry["schema_version"] >= 4
    for model in registry["models"]:
        assert isinstance(model["unsupported_controls"], list)
        assert model["access"]["gated"] in {True, False, None}
        assert model["access"]["custom_code_required"] in {True, False, None}
        assert isinstance(model["provenance_requirements"], list)
        assert isinstance(model["limitations"], list)
        assert set(model["evidence"]) == {
            "license",
            "capabilities",
            "architecture",
            "languages",
            "resources",
            "limitations",
        }
        assert model["evidence"]["license"]
        assert model["evidence"]["capabilities"]


def test_wan_animate_is_catalogued_but_not_selectable_or_claimed_for_16gb():
    registry = provider_registry.model_registry()
    model = next(item for item in registry["models"] if item["id"] == "wan2.2-animate-14b")
    video_descriptor = provider_registry.descriptor("comfyui-video-generation")

    assert model["catalogue_status"] == "catalogued"
    assert model["support_status"] == "catalogued"
    assert model["compatible_adapter_ids"] == []
    assert model["operating_paths"] == ["catalogue_only"]
    assert model["production_default"] is False
    assert model["qualification"] == {"tested": False, "hardware": [], "evidence": ""}
    assert model["resource_requirements"]["minimum_vram_gb"] is None
    assert model["resource_requirements"]["recommended_vram_gb"] is None
    assert "wan2.2-animate-14b" not in video_descriptor.model_ids
    assert WAN22_ANIMATE_PROFILE.selectable is False
    assert WAN22_ANIMATE_PROFILE.qualified is False


def test_wan_animate_contract_requires_preprocessed_controls_and_consent():
    animation_artifacts = {
        PerformanceConditioningArtifact.CHARACTER_IMAGE,
        PerformanceConditioningArtifact.PERFORMANCE_VIDEO,
        PerformanceConditioningArtifact.POSE_VIDEO,
        PerformanceConditioningArtifact.FACE_VIDEO,
    }
    confirmations = {
        "reference_image_rights": True,
        "performance_video_rights": True,
        "likeness_and_performance_consent": True,
    }

    WAN22_ANIMATE_PROFILE.validate_conditioning(
        PerformanceVideoMode.CHARACTER_ANIMATION,
        animation_artifacts,
        confirmations,
    )

    with pytest.raises(ValueError, match="pose_video, face_video"):
        WAN22_ANIMATE_PROFILE.validate_conditioning(
            PerformanceVideoMode.CHARACTER_ANIMATION,
            {
                PerformanceConditioningArtifact.CHARACTER_IMAGE,
                PerformanceConditioningArtifact.PERFORMANCE_VIDEO,
            },
            confirmations,
        )

    with pytest.raises(ValueError, match="background_video, mask_video"):
        WAN22_ANIMATE_PROFILE.validate_conditioning(
            PerformanceVideoMode.CHARACTER_REPLACEMENT,
            animation_artifacts,
            confirmations,
        )

    with pytest.raises(ValueError, match="likeness_and_performance_consent"):
        WAN22_ANIMATE_PROFILE.validate_conditioning(
            PerformanceVideoMode.CHARACTER_ANIMATION,
            animation_artifacts,
            {**confirmations, "likeness_and_performance_consent": False},
        )


def test_transcription_catalogue_has_ten_curated_candidates_without_fake_runtime_support():
    registry = provider_registry.model_registry()
    transcription = {
        model["id"]: model
        for model in registry["models"]
        if "transcription" in model["domains"]
    }

    assert set(transcription) == {
        "faster-whisper-small-en",
        "whisper-large-v3-turbo",
        "distil-whisper-large-v3.5",
        "parakeet-tdt-0.6b-v3",
        "moonshine-base",
        "canary-1b-v2",
        "voxtral-mini-3b-2507",
        "qwen3-asr-1.7b-hf",
        "sensevoice-small",
        "granite-4.0-1b-speech",
    }
    assert transcription["faster-whisper-small-en"]["catalogue_status"] == "qualified"
    turbo = transcription["whisper-large-v3-turbo"]
    assert turbo["catalogue_status"] == "qualified"
    assert turbo["support_status"] == "supported"
    assert turbo["production_default"] is True
    assert turbo["compatible_adapter_ids"] == ["whisper-large-v3-turbo-transcription"]
    assert turbo["runtime_model_id"] == "mobiuslabsgmbh/faster-whisper-large-v3-turbo"
    assert turbo["qualification"]["tested"] is True
    assert turbo["qualification"]["evidence"] == "docs/testing/runs/2026-07-16-whisper-turbo-qualification.md"

    for model_id, model in transcription.items():
        if model_id in {"faster-whisper-small-en", "whisper-large-v3-turbo"}:
            continue
        assert model["catalogue_status"] == "adapter_needed"
        assert model["support_status"] == "catalogued"
        assert model["compatible_adapter_ids"] == []
        assert model["operating_paths"] == ["catalogue_only"]
        assert model["qualification"] == {"tested": False, "hardware": [], "evidence": ""}
        assert model["resource_requirements"]["minimum_vram_gb"] is None


def test_diarization_catalogue_has_ten_curated_candidates_without_identity_claims():
    registry = provider_registry.model_registry()
    diarization = {
        model["id"]: model
        for model in registry["models"]
        if "diarization" in model["domains"]
    }

    assert set(diarization) == {
        "speechbrain-speaker-ecapa",
        "pyannote-speaker-diarization-community-1",
        "pyannote-speaker-diarization-3.1",
        "nvidia-streaming-sortformer-4spk-v2.1",
        "nvidia-sortformer-4spk-v1",
        "wavlm-base-plus-speaker-diarization",
        "unispeech-sat-base-plus-speaker-diarization",
        "pyannote-wespeaker-resnet34-lm",
        "nvidia-titanet-large-speaker-embedding",
        "speechbrain-resnet-speaker-embedding",
    }
    assert diarization["speechbrain-speaker-ecapa"]["catalogue_status"] == "qualified"
    community = diarization["pyannote-speaker-diarization-community-1"]
    assert community["catalogue_status"] == "compatible"
    assert community["support_status"] == "compatible_gated_adapter"
    assert community["compatible_adapter_ids"] == ["pyannote-community-1-diarization"]
    assert community["operating_paths"] == ["managed_docker"]
    assert community["qualification"] == {"tested": False, "hardware": [], "evidence": ""}

    for model_id, model in diarization.items():
        assert "automatic_speaker_naming" in model["unsupported_controls"]
        assert any("human" in limitation.lower() or "anonymous" in limitation.lower() for limitation in model["limitations"])
        if model_id in {
            "speechbrain-speaker-ecapa",
            "pyannote-speaker-diarization-community-1",
        }:
            continue
        assert model["catalogue_status"] == "adapter_needed"
        assert model["support_status"] == "catalogued"
        assert model["compatible_adapter_ids"] == []
        assert model["operating_paths"] == ["catalogue_only"]
        assert model["qualification"] == {"tested": False, "hardware": [], "evidence": ""}
        assert model["resource_requirements"]["minimum_vram_gb"] is None


def test_audio_restoration_catalogue_is_bounded_and_truthful_about_trusted_adapter():
    registry = provider_registry.model_registry()
    restoration = {
        model["id"]: model
        for model in registry["models"]
        if "audio_restoration" in model["domains"]
    }

    assert set(restoration) == {
        "deepfilternet-3",
        "resemble-enhance",
        "nvidia-re-use",
        "speechbrain-metricgan-plus-voicebank",
        "speechbrain-sepformer-dns4-16k",
        "speechbrain-sepformer-whamr",
        "clearervoice-studio-frcrn",
        "facebook-denoiser",
        "voicefixer",
        "audiosr-speech",
    }

    deepfilter = restoration["deepfilternet-3"]
    assert deepfilter["catalogue_status"] == "compatible"
    assert deepfilter["support_status"] == "compatible_trusted_adapter"
    assert deepfilter["compatible_adapter_ids"] == ["deepfilternet-restoration"]
    assert deepfilter["qualification"] == {
        "tested": True,
        "hardware": ["NVIDIA RTX 5070 Ti 16 GB"],
        "evidence": "docs/testing/runs/2026-07-16-adapter-backed-model-live-verification.md",
    }
    assert any("typed error" in limitation.lower() for limitation in deepfilter["limitations"])

    for model_id, model in restoration.items():
        assert model["resource_requirements"]["minimum_vram_gb"] is None
        if model_id == "deepfilternet-3":
            continue
        assert model["catalogue_status"] == "adapter_needed"
        assert model["support_status"] == "catalogued"
        assert model["compatible_adapter_ids"] == []
        assert model["operating_paths"] == ["catalogue_only"]
        assert model["qualification"] == {"tested": False, "hardware": [], "evidence": ""}

    assert restoration["voicefixer"]["license"] == "MIT code; CC-BY-4.0 checkpoints"
    assert restoration["voicefixer"]["commercial_status"] == "allowed"
    assert restoration["audiosr-speech"]["commercial_status"] == "unknown"
    assert restoration["audiosr-speech"]["commercial_use"] is None
    assert any(
        "checkpoint" in limitation.lower() and "terms" in limitation.lower()
        for limitation in restoration["audiosr-speech"]["limitations"]
    )


def test_voice_cloning_catalogue_has_ten_curated_candidates_and_consent_boundaries():
    registry = provider_registry.model_registry()
    cloning = {
        model["id"]: model
        for model in registry["models"]
        if "voice_cloning" in model["domains"]
    }

    assert set(cloning) == {
        "indextts2",
        "cosyvoice3-dialogue",
        "qwen3-tts-0.6b-base",
        "chatterbox",
        "chatterbox-turbo",
        "moss-tts",
        "f5-tts",
        "openvoice-v2",
        "xtts-v2",
        "fishaudio-s1-mini",
    }

    for model in cloning.values():
        assert any(
            term in limitation.lower()
            for limitation in model["limitations"]
            for term in ("permission", "consent", "authoriz")
        )

    assert cloning["indextts2"]["catalogue_status"] == "qualified"
    assert cloning["cosyvoice3-dialogue"]["catalogue_status"] == "experimental"
    assert cloning["qwen3-tts-0.6b-base"]["catalogue_status"] == "experimental"
    assert cloning["qwen3-tts-0.6b-base"]["compatible_adapter_ids"] == ["qwen3-tts-base-dialogue"]

    for model_id, model in cloning.items():
        if model_id in {"indextts2", "cosyvoice3-dialogue", "qwen3-tts-0.6b-base"}:
            continue
        assert model["compatible_adapter_ids"] == []
        assert model["operating_paths"] == ["catalogue_only"]
        assert model["production_default"] is False
        assert model["qualification"] == {"tested": False, "hardware": [], "evidence": ""}
        assert model["resource_requirements"]["minimum_vram_gb"] is None


def test_multilingual_dubbing_catalogue_has_ten_pipeline_components():
    registry = provider_registry.model_registry()
    multilingual = {
        model["id"]: model
        for model in registry["models"]
        if "multilingual_dubbing" in model["domains"]
    }

    assert set(multilingual) == {
        "qwen3-tts-0.6b-base",
        "chatterbox",
        "moss-tts",
        "whisper-large-v3-turbo",
        "canary-1b-v2",
        "voxtral-mini-3b-2507",
        "openvoice-v2",
        "xtts-v2",
        "seamless-m4t-v2-large",
        "madlad400-3b-mt",
    }

    for model_id, model in multilingual.items():
        if model_id == "qwen3-tts-0.6b-base":
            assert model["compatible_adapter_ids"] == ["qwen3-tts-base-dialogue"]
            assert model["operating_paths"] == ["managed_docker"]
            assert model["catalogue_status"] == "experimental"
            continue
        if model_id == "whisper-large-v3-turbo":
            assert model["compatible_adapter_ids"] == [
                "whisper-large-v3-turbo-transcription"
            ]
            assert model["operating_paths"] == ["managed_docker", "managed_native"]
            assert model["catalogue_status"] in {"compatible", "qualified"}
            continue
        assert model["compatible_adapter_ids"] == []
        assert model["operating_paths"] == ["catalogue_only"]
        assert model["production_default"] is False
        assert model["qualification"] == {"tested": False, "hardware": [], "evidence": ""}
        assert model["resource_requirements"]["minimum_vram_gb"] is None

    assert multilingual["openvoice-v2"]["commercial_status"] == "allowed"
    assert multilingual["xtts-v2"]["commercial_status"] == "noncommercial"
    assert multilingual["seamless-m4t-v2-large"]["commercial_status"] == "noncommercial"
    assert multilingual["madlad400-3b-mt"]["commercial_status"] == "allowed"
    assert "voice_cloning" in multilingual["seamless-m4t-v2-large"]["unsupported_controls"]
    assert "speech_output" in multilingual["madlad400-3b-mt"]["unsupported_controls"]


def test_sound_effect_catalogue_has_ten_curated_candidates_and_keeps_runtime_state_honest():
    registry = provider_registry.model_registry()
    sound_effects = {
        model["id"]: model
        for model in registry["models"]
        if "sound_effect" in model["domains"]
    }

    assert set(sound_effects) == {
        "moss-soundeffect-v2",
        "stable-audio-open-small",
        "audioldm2",
        "audiogen-medium",
        "tangoflux",
        "tango2-full",
        "auffusion-full-no-adapter",
        "dasheng-audiogen",
        "audiostory-3b",
        "woosh-models",
    }

    assert sound_effects["moss-soundeffect-v2"]["catalogue_status"] == "qualified"
    assert sound_effects["moss-soundeffect-v2"]["compatible_adapter_ids"] == ["moss-soundeffect"]
    assert sound_effects["woosh-models"]["catalogue_status"] == "legacy_blocked"
    assert sound_effects["stable-audio-open-small"]["commercial_status"] == "restricted"
    assert sound_effects["dasheng-audiogen"]["commercial_status"] == "allowed"
    assert sound_effects["audiostory-3b"]["commercial_status"] == "noncommercial"
    assert "separate_stems" in sound_effects["dasheng-audiogen"]["unsupported_controls"]

    for model_id, model in sound_effects.items():
        if model_id in {"moss-soundeffect-v2", "woosh-models"}:
            continue
        assert model["catalogue_status"] == "adapter_needed"
        assert model["support_status"] == "catalogued"
        assert model["compatible_adapter_ids"] == []
        assert model["operating_paths"] == ["catalogue_only"]
        assert model["production_default"] is False
        assert model["qualification"] == {"tested": False, "hardware": [], "evidence": ""}
        assert model["resource_requirements"]["minimum_vram_gb"] is None
        assert model["resource_requirements"]["recommended_vram_gb"] is None


def test_music_catalogue_has_ten_curated_candidates_and_no_unqualified_install_claims():
    registry = provider_registry.model_registry()
    music = {
        model["id"]: model
        for model in registry["models"]
        if "music" in model["domains"]
    }

    assert set(music) == {
        "ace-step-1.5",
        "stable-audio-open-small",
        "dasheng-audiogen",
        "audioldm2-music",
        "yue-full-song",
        "heartmula-oss-3b",
        "inspiremusic-1.5b-long",
        "songgeneration",
        "diffrhythm2",
        "musicgen-small",
    }

    assert music["ace-step-1.5"]["catalogue_status"] == "qualified"
    assert music["ace-step-1.5"]["compatible_adapter_ids"] == ["ace-step-music"]
    assert music["musicgen-small"]["catalogue_status"] == "legacy_blocked"
    assert music["songgeneration"]["commercial_status"] == "noncommercial"
    assert music["stable-audio-open-small"]["commercial_status"] == "restricted"
    assert music["yue-full-song"]["commercial_status"] == "allowed"
    assert music["heartmula-oss-3b"]["commercial_status"] == "allowed"
    assert music["inspiremusic-1.5b-long"]["commercial_status"] == "allowed"
    assert music["diffrhythm2"]["commercial_status"] == "allowed"
    assert "instrumental_music" in music["diffrhythm2"]["unsupported_controls"]

    for model_id, model in music.items():
        if model_id in {"ace-step-1.5", "musicgen-small"}:
            continue
        assert model["catalogue_status"] == "adapter_needed"
        assert model["support_status"] == "catalogued"
        assert model["compatible_adapter_ids"] == []
        assert model["operating_paths"] == ["catalogue_only"]
        assert model["production_default"] is False
        assert model["qualification"] == {"tested": False, "hardware": [], "evidence": ""}
        assert model["resource_requirements"]["minimum_vram_gb"] is None
        assert model["resource_requirements"]["recommended_vram_gb"] is None


def test_voice_designer_catalogue_has_ten_genuine_design_candidates_without_fake_runtime_support():
    registry = provider_registry.model_registry()
    voice_designers = {
        model["id"]: model
        for model in registry["models"]
        if "voice_designer" in model["domains"]
    }

    assert set(voice_designers) == {
        "omnivoice-pretrained",
        "qwen3-tts-voice-design",
        "moss-voice-generator",
        "voxcpm2",
        "spark-tts-0.5b",
        "parler-tts-large-v1",
        "maya1",
        "voicesculptor-vd",
        "irodori-tts-600m-v3-voice-design",
        "3arab-tts-500m-v2-voice-design",
    }

    assert voice_designers["omnivoice-pretrained"]["catalogue_status"] == "qualified"
    assert voice_designers["omnivoice-pretrained"]["compatible_adapter_ids"] == [
        "omnivoice-voice-designer"
    ]
    assert voice_designers["qwen3-tts-voice-design"]["catalogue_status"] == "experimental"
    assert voice_designers["qwen3-tts-voice-design"]["compatible_adapter_ids"] == [
        "qwen3-tts-voice-design"
    ]

    catalogue_only_ids = set(voice_designers) - {
        "omnivoice-pretrained",
        "qwen3-tts-voice-design",
    }
    for model_id in catalogue_only_ids:
        model = voice_designers[model_id]
        assert model["catalogue_status"] == "adapter_needed"
        assert model["support_status"] == "catalogued"
        assert model["compatible_adapter_ids"] == []
        assert model["operating_paths"] == ["catalogue_only"]
        assert model["production_default"] is False
        assert model["qualification"] == {
            "tested": False,
            "hardware": [],
            "evidence": "",
        }
        assert model["resource_requirements"]["minimum_vram_gb"] is None
        assert model["resource_requirements"]["recommended_vram_gb"] is None

    assert voice_designers["moss-voice-generator"]["languages"] == ["zh", "en"]
    assert voice_designers["voxcpm2"]["commercial_status"] == "allowed"
    assert "reference_audio" in voice_designers["voxcpm2"]["controls"]
    assert voice_designers["spark-tts-0.5b"]["commercial_status"] == "noncommercial"
    assert voice_designers["spark-tts-0.5b"]["redistribution_status"] == "bundling_blocked"
    assert voice_designers["irodori-tts-600m-v3-voice-design"]["languages"] == ["ja"]
    assert voice_designers["3arab-tts-500m-v2-voice-design"]["languages"] == ["ar"]


def test_script_ai_catalogue_has_ten_curated_candidates_without_fake_adapter_support():
    registry = provider_registry.model_registry()
    script_models = {
        model["id"]: model
        for model in registry["models"]
        if "script_ai" in model["domains"]
    }

    assert set(script_models) == {
        "qwen3-8b-gguf",
        "qwen3.5-9b",
        "gpt-oss-20b",
        "gemma-3-12b-it",
        "llama-3.1-8b-instruct",
        "ministral-3-14b-instruct-2512-gguf",
        "phi-4-gguf",
        "deepseek-r1-distill-qwen-7b",
        "granite-3.3-8b-instruct",
        "smollm3-3b",
    }

    baseline = script_models["qwen3-8b-gguf"]
    assert baseline["catalogue_status"] == "qualified"
    assert baseline["compatible_adapter_ids"] == [
        "draft-local-qwen-script",
        "lm-studio-script",
    ]
    assert baseline["qualification"]["tested"] is True
    assert baseline["qualification"]["hardware"] == ["NVIDIA RTX 5070 Ti 16 GB"]

    qualified_model_ids = {
        "qwen3-8b-gguf",
        "ministral-3-14b-instruct-2512-gguf",
        "smollm3-3b",
    }
    for model_id, model in script_models.items():
        if model_id in qualified_model_ids:
            continue
        assert model["catalogue_status"] == "adapter_needed"
        assert model["support_status"] in {"catalogued", "catalogued_gated"}
        assert model["compatible_adapter_ids"] == []
        assert model["operating_paths"] == ["catalogue_only"]
        assert model["production_default"] is False
        assert model["weights_bundled"] is False
        assert model["qualification"] == {
            "tested": False,
            "hardware": [],
            "evidence": "",
        }
        assert model["resource_requirements"]["minimum_vram_gb"] is None
        assert model["resource_requirements"]["recommended_vram_gb"] is None
        assert "native_draft_emotion_vectors" in model["unsupported_controls"]
        assert "qualified_strict_json" in model["unsupported_controls"]
        assert any("adapter" in limitation.lower() for limitation in model["limitations"])

    assert script_models["qwen3.5-9b"]["revision"] == (
        "c202236235762e1c871ad0ccb60c8ee5ba337b9a"
    )
    assert any(
        "201 languages" in limitation
        for limitation in script_models["qwen3.5-9b"]["limitations"]
    )
    assert "generic_chat_template" in script_models["gpt-oss-20b"]["unsupported_controls"]
    assert any(
        "Harmony" in limitation
        for limitation in script_models["gpt-oss-20b"]["limitations"]
    )

    for gated_model_id in {"gemma-3-12b-it", "llama-3.1-8b-instruct"}:
        model = script_models[gated_model_id]
        assert model["access"]["gated"] is True
        assert model["commercial_status"] == "restricted"
        assert model["redistribution_status"] == "bundling_blocked"
        assert model["commercial_use"] is None

    ministral = script_models["ministral-3-14b-instruct-2512-gguf"]
    assert ministral["filename"] == "Ministral-3-14B-Instruct-2512-Q4_K_M.gguf"
    assert ministral["resource_requirements"]["download_size_gb"] == 8.24
    for qualified_model_id in {
        "ministral-3-14b-instruct-2512-gguf",
        "smollm3-3b",
    }:
        model = script_models[qualified_model_id]
        assert model["catalogue_status"] == "qualified"
        assert model["support_status"] == "supported"
        assert model["compatible_adapter_ids"] == [
            "draft-local-qwen-script",
            "lm-studio-script",
        ]
        assert model["operating_paths"] == [
            "managed_docker",
            "user_managed_local",
        ]
        assert model["production_default"] is False
        assert model["weights_bundled"] is False
        assert model["qualification"]["tested"] is True
        assert model["qualification"]["hardware"] == ["NVIDIA RTX 5070 Ti 16 GB"]
        assert model["qualification"]["evidence"] == (
            "docs/testing/runs/2026-07-16-script-emotion-model-qualification.md"
        )
        assert "native_draft_emotion_vectors" in model["unsupported_controls"]
        assert "qualified_strict_json" not in model["unsupported_controls"]

    smollm = script_models["smollm3-3b"]
    assert smollm["repo_id"] == "ggml-org/SmolLM3-3B-GGUF"
    assert smollm["revision"] == "4965cb60b150737b68a0408c36aeefb65078f894"
    assert smollm["filename"] == "SmolLM3-Q4_K_M.gguf"
    assert smollm["resource_requirements"]["download_size_gb"] == 1.915
    phi = script_models["phi-4-gguf"]
    assert phi["filename"] == "phi-4-Q4_K_S.gguf"
    assert phi["resource_requirements"]["download_size_gb"] == 8.441
    assert phi["languages"] == ["en"]
    assert "system_prompt" in script_models["deepseek-r1-distill-qwen-7b"]["unsupported_controls"]
    assert "structured_response" in script_models["granite-3.3-8b-instruct"]["controls"]
    assert "reasoning_mode" in script_models["smollm3-3b"]["controls"]


def test_catalogue_caps_each_capability_at_ten_curated_models():
    domain_counts: dict[str, int] = {}
    for model in provider_registry.model_registry()["models"]:
        for domain in model["domains"]:
            domain_counts[domain] = domain_counts.get(domain, 0) + 1

    assert domain_counts
    assert max(domain_counts.values()) <= 10


def test_builtin_adapters_satisfy_their_separate_runtime_contracts():
    voice = OmniVoiceDesignerAdapter(generate_callback=lambda request: {"filename": "voice.wav"})
    compatible_voice = CompatibleLocalVoiceDesignerAdapter(
        generate_callback=lambda request: {"filename": "voice.wav"},
        model_id="user/voice-model",
    )
    qwen_voice = QwenVoiceDesignerAdapter(generate_callback=lambda request: {"filename": "qwen.wav"})
    script = OpenAICompatibleScriptAdapter(
        "draft-local-qwen-script",
        completion_callback=lambda messages, config: {"text": "done"},
    )
    dialogue = IndexTTS2DialogueAdapter(generate_callback=lambda **request: {"audio_filename": "line.wav"})
    qwen_dialogue = Qwen3BaseDialogueAdapter(
        generate_callback=lambda request: {
            "audio_filename": "qwen-line.wav",
            "model_id": "Qwen/Qwen3-TTS-12Hz-0.6B-Base",
            "reference_mode": "speaker_embedding_only",
        }
    )
    compatible_dialogue = CompatibleLocalDialogueAdapter(
        generate_callback=lambda request: {"audio_filename": "local-line.wav"},
        model_id="user/dialogue-model",
    )
    sound = SidecarSoundEffectAdapter(generate_callback=lambda request: {"assets": []})
    music = SidecarMusicAdapter(generate_callback=lambda request: {"assets": []})
    transcription = FasterWhisperTranscriptionAdapter(transcribe_callback=lambda request: {"segments": []})
    turbo_transcription = WhisperLargeV3TurboTranscriptionAdapter(
        transcribe_callback=lambda request: {"segments": []}
    )
    diarization = SpeechBrainDiarizationAdapter(diarize_callback=lambda request: {"segments": []})
    pyannote = PyannoteCommunityDiarizationAdapter(
        diarize_callback=lambda request: {"segments": []}
    )
    restoration = DeepFilterNetRestorationAdapter(
        restore_callback=lambda request: {"audio_data": [0.0, 0.1]},
    )
    image = ComfyUIImageGenerationAdapter(
        generate_callback=lambda request: {"filename": "image.png"},
    )

    assert isinstance(voice, VoiceDesignerEngine)
    assert isinstance(compatible_voice, VoiceDesignerEngine)
    assert isinstance(qwen_voice, VoiceDesignerEngine)
    assert isinstance(script, ScriptAIProvider)
    assert isinstance(dialogue, DialogueEngine)
    assert isinstance(qwen_dialogue, DialogueEngine)
    assert isinstance(compatible_dialogue, DialogueEngine)
    assert isinstance(sound, SoundEffectEngine)
    assert isinstance(music, MusicEngine)
    assert isinstance(transcription, TranscriptionEngine)
    assert isinstance(diarization, DiarizationEngine)
    assert isinstance(pyannote, DiarizationEngine)
    assert isinstance(restoration, RestorationEngine)
    assert isinstance(image, ImageGenerationEngine)

    voice_provenance = voice.design_voice({})["generation_provenance"]
    assert voice_provenance["domain"] == "voice_designer"
    assert voice_provenance["model_id"] == "omnivoice-pretrained"
    assert voice_provenance["model_license"] == "CC-BY-NC pretrained model"
    assert voice_provenance["commercial_status"] == "noncommercial"
    compatible_provenance = compatible_voice.design_voice({})["generation_provenance"]
    assert compatible_provenance["model_id"] == "user/voice-model"
    image_provenance = image.generate_image({"prompt": "A lantern in rain"})["generation_provenance"]
    assert image_provenance["domain"] == "image_generation"
    assert image_provenance["model_id"] == "z-image-turbo"
    assert image_provenance["model_license"] == "Apache-2.0"
    assert compatible_provenance["commercial_status"] == "unknown"
    qwen_result = qwen_voice.design_voice({})
    qwen_provenance = qwen_result["generation_provenance"]
    assert qwen_provenance["model_id"] == "qwen3-tts-voice-design"
    assert qwen_provenance["model_license"] == "Apache-2.0"
    assert qwen_provenance["commercial_status"] == "allowed"
    assert qwen_result["emotion_transport"] == "voice_description"
    assert qwen_provenance["extra"]["emotion_profile"] == "qwen3-voice-design-description-v1"
    script_result = script.complete({"messages": [], "config": {"model": "Qwen3-8B-Q4_K_M.gguf"}})
    assert script_result["provider_engine_id"] == "draft-local-qwen-script"
    assert script_result["generation_provenance"]["model_id"] == "qwen3-8b-gguf"
    assert script_result["generation_provenance"]["model_license"] == "Apache-2.0"
    assert script_result["generation_provenance"]["commercial_status"] == "allowed"
    assert script_result["generation_provenance"]["extra"]["requested_model"] == "Qwen3-8B-Q4_K_M.gguf"
    assert script_result["generation_provenance"]["generated_at"]
    dialogue_result = dialogue.generate_dialogue({})
    assert dialogue_result["provider_engine_id"] == "indextts2-dialogue"
    assert dialogue_result["emotion_transport"] == "native_vector"
    assert dialogue_result["generation_provenance"]["extra"]["emotion_profile"] == "indextts2-native-v1"
    qwen_dialogue_result = qwen_dialogue.generate_dialogue({})
    assert qwen_dialogue_result["provider_engine_id"] == "qwen3-tts-base-dialogue"
    assert qwen_dialogue_result["emotion_transport"] == "reference_style_only"
    assert qwen_dialogue_result["generation_provenance"]["model_id"] == "Qwen/Qwen3-TTS-12Hz-0.6B-Base"
    assert qwen_dialogue_result["generation_provenance"]["model_license"] == "Apache-2.0"
    assert qwen_dialogue_result["generation_provenance"]["extra"]["emotion_profile"] == "qwen3-base-reference-style-v1"
    compatible_dialogue_result = compatible_dialogue.generate_dialogue({})
    assert compatible_dialogue_result["provider_engine_id"] == "compatible-local-dialogue"
    assert compatible_dialogue_result["generation_provenance"]["model_id"] == "user/dialogue-model"
    assert compatible_dialogue_result["generation_provenance"]["commercial_status"] == "unknown"
    assert sound.generate_sound_effect({})["generation_provenance"]["model_id"] == "moss-soundeffect-v2"
    assert music.generate_music({})["generation_provenance"]["model_id"] == "ace-step-1.5"
    assert transcription.transcribe({})["generation_provenance"]["model_id"] == "faster-whisper-small-en"
    assert turbo_transcription.transcribe({})["generation_provenance"]["model_id"] == "whisper-large-v3-turbo"
    assert diarization.diarize({})["generation_provenance"]["model_id"] == "speechbrain-speaker-ecapa"
    pyannote_result = pyannote.diarize(
        {
            "source_audio_hash": "sha256:test-audio",
            "diarization_settings": {"alignment": "exclusive_speaker_diarization"},
        }
    )
    assert pyannote_result["generation_provenance"]["model_id"] == "pyannote-speaker-diarization-community-1"
    assert pyannote_result["generation_provenance"]["extra"]["speaker_labels"] == "anonymous_human_review_required"
    restoration_result = restoration.restore_audio(
        {
            "source_audio_hash": "sha256:test",
            "restoration_settings": {"noise_reduction_strength": 0.35},
        }
    )
    assert restoration_result["generation_provenance"]["model_id"] == "deepfilternet-3"
    assert restoration_result["generation_provenance"]["extra"]["source_audio_hash"] == "sha256:test"

    lm_studio = OpenAICompatibleScriptAdapter(
        "lm-studio-script",
        completion_callback=lambda messages, config: {"text": "done"},
    )
    user_result = lm_studio.complete({"messages": [], "config": {"model": "user/model"}})
    assert user_result["generation_provenance"]["model_id"] == "user/model"
    assert user_result["generation_provenance"]["commercial_status"] == "unknown"


def test_read_only_provider_routes_return_registry_and_compatibility():
    response = asyncio.run(list_provider_engines())
    engine = asyncio.run(get_provider_engine("indextts2-dialogue"))
    models = asyncio.run(list_provider_models(domain="dialogue", status="", commercial_status="", language="", query=""))
    model = asyncio.run(get_provider_model("qwen3-tts-0.6b-base"))
    decision = asyncio.run(
        get_provider_model_compatibility("lm-studio-script", "user/local-model")
    )

    assert response.success is True
    assert len(response.details["engines"]) >= 8
    assert engine.details["engine"]["domain"] == "dialogue"
    assert models.details["total"] == 10
    assert model.details["model"]["catalogue_status"] == "experimental"
    assert model.details["model"]["compatible_adapter_ids"] == ["qwen3-tts-base-dialogue"]
    assert decision.details["decision"]["commercial_permission"] is False
    assert decision.details["decision"]["runtime_selection_allowed"] is True


def test_commercial_policy_blocks_every_noncommercial_or_restricted_registered_model():
    policy = json.loads(
        (REPO_ROOT / "compliance" / "commercial-build-policy.json").read_text(encoding="utf-8")
    )
    blocked = set(policy["commercial_forbidden_model_ids"])
    registered = provider_registry.model_registry()["models"]

    assert {
        model["id"]
        for model in registered
        if model["commercial_status"] in {"noncommercial", "restricted"}
    } <= blocked


@pytest.mark.parametrize(
    ("engine_id", "model_id"),
    [
        ("indextts2-dialogue", "indextts2"),
        ("draft-local-qwen-script", "qwen3-8b-gguf"),
        ("moss-soundeffect", "moss-soundeffect-v2"),
        ("ace-step-music", "ace-step-1.5"),
        ("faster-whisper-transcription", "faster-whisper-small-en"),
        ("whisper-large-v3-turbo-transcription", "whisper-large-v3-turbo"),
        ("speechbrain-ecapa-diarization", "speechbrain-speaker-ecapa"),
        ("deepfilternet-restoration", "deepfilternet-3"),
    ],
)
def test_supported_default_models_match_their_adapters(engine_id, model_id):
    decision = provider_registry.model_use_decision(engine_id, model_id)
    assert decision["compatible"] is True
    assert decision["runtime_selection_allowed"] is True
    assert decision["commercial_permission"] is True
    assert decision["draft_to_take_distribution_approved"] is True

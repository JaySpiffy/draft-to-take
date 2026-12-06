from backend.api.providers.emotion_profiles import (
    EmotionTransport,
    StructuredOutputMode,
    dialogue_emotion_profile,
    resolve_script_emotion_profile,
)


def test_indextts2_uses_native_vector_transport():
    profile = dialogue_emotion_profile("IndexTeam/IndexTTS-2")

    assert profile is not None
    assert profile.transport == EmotionTransport.NATIVE_VECTOR
    assert profile.supports_authored_vectors is True
    assert profile.supports_authored_text is True
    assert profile.supports_emotion_reference is True
    assert profile.selectable_for_authored_emotion is True


def test_cosyvoice_vectors_are_explicitly_an_app_translation():
    profile = dialogue_emotion_profile("FunAudioLLM/Fun-CosyVoice3-0.5B-2512")

    assert profile is not None
    assert profile.transport == EmotionTransport.NATURAL_LANGUAGE_INSTRUCTION
    assert profile.translation_profile == "draft-vector-to-cosy-instruction-v1"
    assert profile.supports_authored_vectors is True
    assert profile.supports_emotion_reference is False


def test_qwen_base_is_not_claimed_as_per_line_emotion_controllable():
    profile = dialogue_emotion_profile("Qwen/Qwen3-TTS-12Hz-0.6B-Base")

    assert profile is not None
    assert profile.transport == EmotionTransport.REFERENCE_STYLE_ONLY
    assert profile.supports_authored_vectors is False
    assert profile.supports_authored_text is False
    assert profile.selectable_for_authored_emotion is False


def test_qwen_voice_design_emotion_belongs_to_prepared_voice_creation():
    profile = dialogue_emotion_profile("Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign")

    assert profile is not None
    assert profile.transport == EmotionTransport.VOICE_DESCRIPTION
    assert profile.supports_authored_text is True
    assert profile.selectable_for_authored_emotion is False


def test_qwen_script_profile_is_qualified_and_disables_thinking():
    profile = resolve_script_emotion_profile("Qwen3-8B-Q4_K_M.gguf")

    assert profile is not None
    assert profile.qualified is True
    assert profile.thinking_directive == "/no_think"
    assert profile.completion_overrides()["response_format"] == {"type": "json_object"}


def test_smollm_fast_profile_uses_jinja_non_thinking_and_strict_schema():
    profile = resolve_script_emotion_profile("SmolLM3-3B-Q4_K_M.gguf")

    assert profile is not None
    assert profile.qualified is True
    assert profile.thinking_directive == "/no_think"
    assert profile.structured_output_mode == StructuredOutputMode.JSON_SCHEMA
    assert profile.chunk_size == 3
    assert profile.completion_overrides()["chat_template_kwargs"] == {
        "enable_thinking": False,
    }


def test_ministral_quality_profile_uses_native_template_and_strict_schema():
    profile = resolve_script_emotion_profile("Ministral-3-14B-Instruct-2512-Q4_K_M.gguf")

    assert profile is not None
    assert profile.qualified is True
    assert profile.thinking_directive == ""
    assert profile.structured_output_mode == StructuredOutputMode.JSON_SCHEMA
    assert 0.0 <= profile.temperature < 0.1

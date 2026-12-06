"""Trusted built-in adapter catalog; model policy remains in compliance JSON."""

from .descriptors import EngineDescriptor, EngineDomain, ExecutionLocation, SupportStatus


BUILTIN_ENGINE_DESCRIPTORS = (
    EngineDescriptor(
        id="omnivoice-voice-designer",
        label="OmniVoice Voice Designer",
        domain=EngineDomain.VOICE_DESIGNER,
        adapter_family="omnivoice",
        protocol="draft-voice-designer-v1",
        execution_location=ExecutionLocation.LOCAL_SIDECAR,
        model_ids=("omnivoice-pretrained",),
        capabilities=("prepared_voice", "attribute_prompt", "preview_audio", "provenance"),
        lifecycle=("health", "load_on_demand", "unload"),
        notes="Creates prepared voices only; IndexTTS2 remains the production dialogue engine.",
    ),
    EngineDescriptor(
        id="compatible-local-voice-designer",
        label="Compatible Local Voice Designer",
        domain=EngineDomain.VOICE_DESIGNER,
        adapter_family="draft-voice-designer-http",
        protocol="draft-voice-designer-v1",
        execution_location=ExecutionLocation.USER_MANAGED_LOCAL,
        model_ids=(),
        capabilities=("prepared_voice", "attribute_prompt", "preview_audio", "provenance"),
        lifecycle=("health", "unload"),
        accepts_user_models=True,
        support_status=SupportStatus.EXPERIMENTAL,
        notes=(
            "Connects to a user-managed loopback HTTP service that implements the "
            "Draft to Take Voice Designer v1 contract. Model licensing and quality depend on the selected model."
        ),
    ),
    EngineDescriptor(
        id="qwen3-tts-voice-design",
        label="Qwen3-TTS VoiceDesign",
        domain=EngineDomain.VOICE_DESIGNER,
        adapter_family="qwen3-tts-voice-design",
        protocol="draft-voice-designer-v1",
        execution_location=ExecutionLocation.LOCAL_SIDECAR,
        model_ids=("qwen3-tts-voice-design",),
        capabilities=(
            "prepared_voice",
            "freeform_voice_prompt",
            "multilingual_voice_design",
            "preview_audio",
            "provenance",
        ),
        lifecycle=("health", "download", "load_on_demand", "unload"),
        support_status=SupportStatus.EXPERIMENTAL,
        notes=(
            "Creates reusable prepared speaker WAVs with the official Qwen3-TTS "
            "VoiceDesign model. IndexTTS2 remains the production dialogue engine."
        ),
    ),
    EngineDescriptor(
        id="draft-local-qwen-script",
        label="Draft to Take Local Script AI",
        domain=EngineDomain.SCRIPT_AI,
        adapter_family="openai-compatible-script",
        protocol="openai-chat-completions",
        execution_location=ExecutionLocation.LOCAL_SIDECAR,
        model_ids=(
            "qwen3-8b-gguf",
            "smollm3-3b",
            "ministral-3-14b-instruct-2512-gguf",
        ),
        capabilities=("script_generation", "rewrite", "emotion_detection", "sound_markers"),
        lifecycle=("health", "list_models", "load", "unload"),
        accepts_user_models=True,
        notes=(
            "Saved provider id remains draft-local-qwen for compatibility, but the managed sidecar "
            "uses model-specific launch, prompt, and structured-output profiles."
        ),
    ),
    EngineDescriptor(
        id="lm-studio-script",
        label="LM Studio",
        domain=EngineDomain.SCRIPT_AI,
        adapter_family="openai-compatible-script",
        protocol="openai-chat-completions",
        execution_location=ExecutionLocation.USER_MANAGED_LOCAL,
        model_ids=(),
        capabilities=("script_generation", "rewrite", "emotion_detection", "sound_markers"),
        lifecycle=("health", "list_models"),
        accepts_user_models=True,
        support_status=SupportStatus.EXPERIMENTAL,
        notes="Model licensing and capability depend on the user-selected LM Studio model.",
    ),
    EngineDescriptor(
        id="indextts2-dialogue",
        label="IndexTTS2",
        domain=EngineDomain.DIALOGUE,
        adapter_family="indextts2",
        protocol="draft-dialogue-v1",
        execution_location=ExecutionLocation.BACKEND_PROCESS,
        model_ids=("indextts2",),
        capabilities=(
            "reference_audio",
            "english_dialogue",
            "voice_cloning",
            "emotion_vectors",
            "emotion_reference",
            "emotion_text",
            "seed",
            "sampling_controls",
            "pronunciation_dictionary",
            "delivery_rate_postprocess",
            "provenance",
        ),
        lifecycle=("health", "load_on_demand", "unload"),
    ),
    EngineDescriptor(
        id="cosyvoice3-dialogue",
        label="CosyVoice3",
        domain=EngineDomain.DIALOGUE,
        adapter_family="cosyvoice3",
        protocol="draft-dialogue-v1",
        execution_location=ExecutionLocation.LOCAL_SIDECAR,
        model_ids=("cosyvoice3-dialogue",),
        capabilities=(
            "reference_audio",
            "english_dialogue",
            "voice_cloning",
            "emotion_vectors",
            "emotion_vector_translation",
            "emotion_text",
            "seed",
            "delivery_rate_postprocess",
            "provenance",
        ),
        lifecycle=("health", "download", "load_on_demand", "unload"),
        support_status=SupportStatus.EXPERIMENTAL,
        notes=(
            "Optional pinned CosyVoice3 adapter for reference-voice dialogue and instruction-led delivery. "
            "It does not support a separate emotion-reference recording."
        ),
    ),
    EngineDescriptor(
        id="qwen3-tts-base-dialogue",
        label="Qwen3-TTS Base",
        domain=EngineDomain.DIALOGUE,
        adapter_family="qwen3-tts-base",
        protocol="draft-dialogue-v1",
        execution_location=ExecutionLocation.LOCAL_SIDECAR,
        model_ids=("qwen3-tts-0.6b-base",),
        capabilities=(
            "reference_audio",
            "reference_text",
            "reference_style",
            "english_dialogue",
            "multilingual_dialogue",
            "voice_cloning",
            "seed",
            "sampling_controls",
            "delivery_rate_postprocess",
            "provenance",
        ),
        lifecycle=("health", "download", "load_on_demand", "unload"),
        support_status=SupportStatus.EXPERIMENTAL,
        notes=(
            "Clones a prepared voice from reference audio and, where available, its saved transcript. "
            "The Base API has no verified per-line emotion instruction, vector, or separate emotion reference."
        ),
    ),
    EngineDescriptor(
        id="compatible-local-dialogue",
        label="Compatible Local Dialogue Engine",
        domain=EngineDomain.DIALOGUE,
        adapter_family="draft-dialogue-http",
        protocol="draft-dialogue-v1",
        execution_location=ExecutionLocation.USER_MANAGED_LOCAL,
        model_ids=(),
        capabilities=("reference_audio", "capability_negotiation", "provenance"),
        lifecycle=("health", "generate", "unload"),
        accepts_user_models=True,
        support_status=SupportStatus.EXPERIMENTAL,
        notes=(
            "Connects to a user-managed loopback HTTP service that implements the Draft to Take "
            "Dialogue v1 contract. Emotion and generation controls are enabled only when the service "
            "advertises the matching capability."
        ),
    ),
    EngineDescriptor(
        id="moss-soundeffect",
        label="MOSS SoundEffect v2",
        domain=EngineDomain.SOUND_EFFECT,
        adapter_family="draft-sound-sidecar",
        protocol="draft-sound-worker-v1",
        execution_location=ExecutionLocation.LOCAL_SIDECAR,
        model_ids=("moss-soundeffect-v2",),
        capabilities=("sound_effect", "ambience", "batch_generation", "multiple_takes"),
        lifecycle=("health", "load_on_demand", "unload"),
    ),
    EngineDescriptor(
        id="ace-step-music",
        label="ACE-Step 1.5",
        domain=EngineDomain.MUSIC,
        adapter_family="draft-sound-sidecar",
        protocol="draft-sound-worker-v1",
        execution_location=ExecutionLocation.LOCAL_SIDECAR,
        model_ids=("ace-step-1.5",),
        capabilities=("instrumental_music", "duration_control", "batch_generation", "multiple_takes"),
        lifecycle=("health", "load_on_demand", "unload"),
    ),
    EngineDescriptor(
        id="faster-whisper-transcription",
        label="faster-whisper small.en",
        domain=EngineDomain.TRANSCRIPTION,
        adapter_family="faster-whisper",
        protocol="draft-transcription-v1",
        execution_location=ExecutionLocation.BACKEND_PROCESS,
        model_ids=("faster-whisper-small-en",),
        capabilities=("english_transcription", "word_timestamps", "segment_confidence"),
        lifecycle=("health", "load_on_demand", "unload", "cancel"),
    ),
    EngineDescriptor(
        id="speechbrain-ecapa-diarization",
        label="SpeechBrain ECAPA Baseline",
        domain=EngineDomain.DIARIZATION,
        adapter_family="speechbrain-ecapa",
        protocol="draft-diarization-v1",
        execution_location=ExecutionLocation.BACKEND_PROCESS,
        model_ids=("speechbrain-speaker-ecapa",),
        capabilities=("speaker_embeddings", "editable_speaker_clusters", "human_review_required"),
        lifecycle=("health", "load_on_demand", "unload", "cancel"),
    ),
    EngineDescriptor(
        id="pyannote-community-1-diarization",
        label="pyannote Community-1",
        domain=EngineDomain.DIARIZATION,
        adapter_family="pyannote-diarization",
        protocol="draft-diarization-v1",
        execution_location=ExecutionLocation.LOCAL_SIDECAR,
        model_ids=("pyannote-speaker-diarization-community-1",),
        capabilities=(
            "speaker_diarization",
            "speaker_count_estimation",
            "overlapped_speech",
            "exclusive_diarization",
            "editable_speaker_clusters",
            "human_review_required",
        ),
        lifecycle=("health", "load_on_demand"),
        notes=(
            "Optional gated local worker. Speaker labels remain anonymous and no "
            "speaker identity or confidence is inferred."
        ),
    ),
    EngineDescriptor(
        id="whisper-large-v3-turbo-transcription",
        label="Whisper Large v3 Turbo",
        domain=EngineDomain.TRANSCRIPTION,
        adapter_family="faster-whisper",
        protocol="draft-transcription-v1",
        execution_location=ExecutionLocation.BACKEND_PROCESS,
        model_ids=("whisper-large-v3-turbo",),
        capabilities=(
            "multilingual_transcription",
            "speech_translation_to_english",
            "language_identification",
            "word_timestamps",
            "segment_confidence",
            "long_form_transcription",
        ),
        lifecycle=("health", "load_on_demand", "unload", "cancel"),
    ),
    EngineDescriptor(
        id="deepfilternet-restoration",
        label="DeepFilterNet3",
        domain=EngineDomain.AUDIO_RESTORATION,
        adapter_family="deepfilternet-restoration",
        protocol="draft-audio-restoration-v1",
        execution_location=ExecutionLocation.BACKEND_PROCESS,
        model_ids=("deepfilternet-3",),
        capabilities=(
            "speech_denoising",
            "full_band_48khz",
            "strength_control",
            "source_hash_provenance",
            "provenance",
        ),
        lifecycle=("health", "load_on_demand", "unload"),
        notes=(
            "Restores speech with DeepFilterNet3. Failure is explicit; this adapter never "
            "substitutes classic noise reduction or another model."
        ),
    ),
    EngineDescriptor(
        id="comfyui-image-generation",
        label="ComfyUI Visual Generator",
        domain=EngineDomain.IMAGE_GENERATION,
        adapter_family="comfyui-local",
        protocol="comfyui-prompt-v1",
        execution_location=ExecutionLocation.USER_MANAGED_LOCAL,
        model_ids=("z-image-turbo", "qwen-image-edit-2511"),
        capabilities=(
            "text_to_image",
            "image_editing",
            "multiple_reference_images",
            "identity_preservation",
            "object_preservation",
            "negative_prompt",
            "seed",
            "image_dimensions",
            "generation_steps",
            "model_discovery",
            "provenance",
        ),
        lifecycle=("health", "list_models", "generate", "interrupt", "unload"),
        accepts_user_models=False,
        support_status=SupportStatus.EXPERIMENTAL,
        notes=(
            "Connects to a user-managed loopback ComfyUI runtime. The first trusted "
            "workflow profiles support Z-Image-Turbo text-to-image and Qwen Image Edit "
            "2511 multi-reference storyboard stills. Arbitrary workflows remain blocked."
        ),
    ),
    EngineDescriptor(
        id="comfyui-video-generation",
        label="ComfyUI Shot Animator",
        domain=EngineDomain.VIDEO_GENERATION,
        adapter_family="comfyui-local",
        protocol="comfyui-prompt-v1",
        execution_location=ExecutionLocation.USER_MANAGED_LOCAL,
        model_ids=("wan2.2-ti2v-5b", "ltx-video-2b-0.9.5"),
        capabilities=(
            "image_to_video",
            "motion_prompt",
            "source_image",
            "duration",
            "seed",
            "model_discovery",
            "provenance",
        ),
        lifecycle=("health", "list_models", "generate", "interrupt", "unload"),
        accepts_user_models=False,
        support_status=SupportStatus.EXPERIMENTAL,
        notes=(
            "Connects to a user-managed loopback ComfyUI runtime. The first trusted "
            "workflow profiles provide Wan2.2 TI2V 5B quality generation and "
            "LTX-Video 2B 0.9.5 fast previews. Each profile keeps its own graph, "
            "controls, required files, and provenance."
        ),
    ),
    EngineDescriptor(
        id="dinov2-continuity-scorer",
        label="DINOv2 Visual Similarity",
        domain=EngineDomain.CONTINUITY_REVIEW,
        adapter_family="dinov2-feature-extraction",
        protocol="draft-continuity-review-v1",
        execution_location=ExecutionLocation.BACKEND_PROCESS,
        model_ids=("dinov2-base",),
        capabilities=(
            "image_feature_extraction",
            "reference_similarity",
            "representative_video_frames",
            "category_level_scores",
            "adjacent_shot_similarity",
            "provenance",
        ),
        lifecycle=("load_on_demand", "score", "unload"),
        support_status=SupportStatus.EXPERIMENTAL,
        notes=(
            "Runs a pinned DINOv2 Base feature extractor as an advisory visual-drift "
            "screen. It is not face recognition, does not approve takes, and unloads "
            "after each review to return GPU memory to generation engines."
        ),
    ),
)

"""
Configuration management for Draft to Take API.
"""

import os
from functools import lru_cache
from typing import List, Optional

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """
    Application settings with environment variable support.
    """

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )
    
    # Server settings
    host: str = Field(default="0.0.0.0", validation_alias="INDTEXTS_HOST")
    port: int = Field(default=8000, validation_alias="INDTEXTS_PORT")
    reload: bool = Field(default=False, validation_alias="INDTEXTS_RELOAD")
    log_level: str = Field(default="info", validation_alias="INDTEXTS_LOG_LEVEL")
    debug: bool = Field(default=False, validation_alias="INDTEXTS_DEBUG")
    
    # CORS settings
    cors_origins: List[str] = Field(
        default=["http://localhost:3000", "http://localhost:8080", "http://127.0.0.1:3000", "http://127.0.0.1:8080", "http://localhost:8000"],
        validation_alias="INDTEXTS_CORS_ORIGINS"
    )
    
    # TTS settings
    use_gpu: bool = Field(default=True, validation_alias="INDTEXTS_USE_GPU")
    model_path: Optional[str] = Field(default=None, validation_alias="INDTEXTS_MODEL_PATH")
    device: str = Field(default="auto", validation_alias="INDTEXTS_DEVICE")
    fp16_mode: str = Field(default="auto", validation_alias="INDTEXTS_USE_FP16")
    use_deepspeed: bool = Field(default=True, validation_alias="INDTEXTS_USE_DEEPSPEED")
    use_cuda_kernel: bool = Field(default=False, validation_alias="INDTEXTS_USE_CUDA_KERNEL")
    tts_load_on_startup: bool = Field(default=False, validation_alias="INDTEXTS_TTS_LOAD_ON_STARTUP")
    
    # File storage settings
    upload_dir: str = Field(default="shared/audio/uploads", validation_alias="INDTEXTS_UPLOAD_DIR")
    output_dir: str = Field(default="shared/audio/outputs", validation_alias="INDTEXTS_OUTPUT_DIR")
    temp_dir: str = Field(default="shared/audio/temp", validation_alias="INDTEXTS_TEMP_DIR")
    speakers_dir: str = Field(default="shared/audio/speakers", validation_alias="INDTEXTS_SPEAKERS_DIR")
    source_clips_dir: str = Field(default="shared/audio/source_clips", validation_alias="INDTEXTS_SOURCE_CLIPS_DIR")
    sfx_assets_dir: str = Field(default="shared/audio/sfx", validation_alias="INDTEXTS_SFX_ASSETS_DIR")
    ambience_assets_dir: str = Field(default="shared/audio/ambience", validation_alias="INDTEXTS_AMBIENCE_ASSETS_DIR")
    music_assets_dir: str = Field(default="shared/audio/music", validation_alias="INDTEXTS_MUSIC_ASSETS_DIR")
    visual_assets_dir: str = Field(default="shared/images/generated", validation_alias="INDTEXTS_VISUAL_ASSETS_DIR")
    video_assets_dir: str = Field(default="shared/video/generated", validation_alias="INDTEXTS_VIDEO_ASSETS_DIR")
    audio_tools_dir: str = Field(default="shared/audio/audio_tools", validation_alias="INDTEXTS_AUDIO_TOOLS_DIR")
    transcription_jobs_dir: str = Field(default="shared/data/transcriptions", validation_alias="INDTEXTS_TRANSCRIPTION_JOBS_DIR")
    transcription_model_dir: str = Field(default="shared/models/transcription/whisper-large-v3-turbo", validation_alias="INDTEXTS_TRANSCRIPTION_MODEL_DIR")
    transcription_max_file_size: int = Field(default=2 * 1024 * 1024 * 1024, validation_alias="INDTEXTS_TRANSCRIPTION_MAX_FILE_SIZE")
    transcription_auto_download: bool = Field(default=True, validation_alias="INDTEXTS_TRANSCRIPTION_AUTO_DOWNLOAD")
    pyannote_diarization_service_url: Optional[str] = Field(
        default=None,
        validation_alias="INDTEXTS_PYANNOTE_DIARIZATION_SERVICE_URL",
    )
    pyannote_diarization_service_timeout: float = Field(
        default=900.0,
        validation_alias="INDTEXTS_PYANNOTE_DIARIZATION_SERVICE_TIMEOUT",
    )
    temp_conversation_dir: str = Field(default="shared/audio/temp_conversation_segments", validation_alias="INDTEXTS_TEMP_CONVERSATION_DIR")
    project_saves_dir: str = Field(default="shared/data/project_saves", validation_alias="INDTEXTS_PROJECT_SAVES_DIR")
    timeline_projects_dir: str = Field(default="shared/data/timeline_projects", validation_alias="INDTEXTS_TIMELINE_PROJECTS_DIR")
    app_settings_file: str = Field(default="shared/data/app_settings.json", validation_alias="INDTEXTS_APP_SETTINGS_FILE")
    app_settings_key_file: str = Field(default="shared/data/app_settings.key", validation_alias="INDTEXTS_APP_SETTINGS_KEY_FILE")
    global_pronunciations_file: str = Field(default="shared/data/pronunciations/global.json", validation_alias="INDTEXTS_GLOBAL_PRONUNCIATIONS_FILE")
    pretrained_models_dir: str = Field(default="shared/models/pretrained", validation_alias="INDTEXTS_PRETRAINED_MODELS_DIR")
    hf_cache_dir: str = Field(default="shared/models/checkpoints/hf_cache", validation_alias="INDTEXTS_HF_CACHE_DIR")
    max_file_size: int = Field(default=100 * 1024 * 1024, validation_alias="INDTEXTS_MAX_FILE_SIZE")  # 100MB
    
    # Audio processing settings
    similarity_threshold: float = Field(default=0.60, validation_alias="INDTEXTS_SIMILARITY_THRESHOLD")
    robotic_threshold: float = Field(default=0.70, validation_alias="INDTEXTS_ROBOTIC_THRESHOLD")
    auto_regen_attempts: int = Field(default=1, validation_alias="INDTEXTS_AUTO_REGEN_ATTEMPTS")
    similarity_backend: str = Field(default="speechbrain", validation_alias="INDTEXTS_SIMILARITY_BACKEND")
    
    # Conversation settings
    max_conversation_length: int = Field(default=1000, validation_alias="INDTEXTS_MAX_CONVERSATION_LENGTH")
    max_versions_per_line: int = Field(default=5, validation_alias="INDTEXTS_MAX_VERSIONS_PER_LINE")
    generation_worker_slots: int = Field(default=1, validation_alias="INDTEXTS_GENERATION_WORKER_SLOTS")
    generation_max_pending_tasks: int = Field(default=4, validation_alias="INDTEXTS_GENERATION_MAX_PENDING_TASKS")
    distribution_tier: str = Field(default="free-beta", validation_alias="DRAFT_TO_TAKE_DISTRIBUTION_TIER")
    voice_designer_provider: str = Field(default="omnivoice", validation_alias="INDTEXTS_VOICE_DESIGNER_PROVIDER")
    omnivoice_service_url: Optional[str] = Field(default=None, validation_alias="INDTEXTS_OMNIVOICE_SERVICE_URL")
    omnivoice_service_timeout: float = Field(default=10.0, validation_alias="INDTEXTS_OMNIVOICE_SERVICE_TIMEOUT")
    qwen_voice_service_url: Optional[str] = Field(default=None, validation_alias="INDTEXTS_QWEN_VOICE_SERVICE_URL")
    qwen_voice_service_timeout: float = Field(default=900.0, validation_alias="INDTEXTS_QWEN_VOICE_SERVICE_TIMEOUT")
    cosy_dialogue_service_url: Optional[str] = Field(
        default="http://cosy-dialogue:8065",
        validation_alias="INDTEXTS_COSY_DIALOGUE_SERVICE_URL",
    )
    cosy_dialogue_service_timeout: float = Field(
        default=900.0,
        validation_alias="INDTEXTS_COSY_DIALOGUE_SERVICE_TIMEOUT",
    )
    qwen_dialogue_service_url: Optional[str] = Field(
        default="http://qwen-dialogue:8075",
        validation_alias="INDTEXTS_QWEN_DIALOGUE_SERVICE_URL",
    )
    qwen_dialogue_service_timeout: float = Field(
        default=900.0,
        validation_alias="INDTEXTS_QWEN_DIALOGUE_SERVICE_TIMEOUT",
    )
    script_llm_service_url: Optional[str] = Field(default="http://script-llm:8030", validation_alias="INDTEXTS_SCRIPT_LLM_SERVICE_URL")
    script_llm_service_timeout: float = Field(default=180.0, validation_alias="INDTEXTS_SCRIPT_LLM_SERVICE_TIMEOUT")
    script_llm_load_timeout_seconds: float = Field(default=330.0, validation_alias="INDTEXTS_SCRIPT_LLM_LOAD_TIMEOUT_SECONDS")
    script_llm_default_model: str = Field(default="Qwen3-8B-Q4_K_M.gguf", validation_alias="INDTEXTS_SCRIPT_LLM_DEFAULT_MODEL")
    sfx_service_url: Optional[str] = Field(default=None, validation_alias="INDTEXTS_SFX_SERVICE_URL")
    music_service_url: Optional[str] = Field(default=None, validation_alias="INDTEXTS_MUSIC_SERVICE_URL")
    sfx_service_timeout: float = Field(default=900.0, validation_alias="INDTEXTS_SFX_SERVICE_TIMEOUT")
    sfx_auto_unload_after_generation: bool = Field(default=True, validation_alias="INDTEXTS_SFX_AUTO_UNLOAD_AFTER_GENERATION")
    visual_generation_timeout: float = Field(default=900.0, validation_alias="INDTEXTS_VISUAL_GENERATION_TIMEOUT")

    # GPU memory coordination
    vram_guard_enabled: bool = Field(default=True, validation_alias="INDTEXTS_VRAM_GUARD_ENABLED")
    vram_guard_tts_min_free_mb: int = Field(default=4096, validation_alias="INDTEXTS_VRAM_GUARD_TTS_MIN_FREE_MB")
    vram_guard_llm_min_free_mb: int = Field(default=2048, validation_alias="INDTEXTS_VRAM_GUARD_LLM_MIN_FREE_MB")
    vram_guard_sfx_min_free_mb: int = Field(default=4096, validation_alias="INDTEXTS_VRAM_GUARD_SFX_MIN_FREE_MB")
    vram_guard_music_min_free_mb: int = Field(default=4096, validation_alias="INDTEXTS_VRAM_GUARD_MUSIC_MIN_FREE_MB")
    vram_guard_wait_timeout_seconds: float = Field(default=120.0, validation_alias="INDTEXTS_VRAM_GUARD_WAIT_TIMEOUT_SECONDS")
    vram_guard_poll_seconds: float = Field(default=2.0, validation_alias="INDTEXTS_VRAM_GUARD_POLL_SECONDS")
    vram_guard_unload_idle_lm_studio: bool = Field(default=True, validation_alias="INDTEXTS_VRAM_GUARD_UNLOAD_IDLE_LM_STUDIO")
    vram_guard_unload_manual_lm_studio: bool = Field(default=False, validation_alias="INDTEXTS_VRAM_GUARD_UNLOAD_MANUAL_LM_STUDIO")

    def resolve_device(self) -> Optional[str]:
        """
        Resolve the requested inference device.

        Returns:
            Optional[str]: ``None`` for automatic detection, otherwise an explicit
            device string such as ``cpu``, ``cuda``, ``cuda:1``, ``xpu``, or ``mps``.
        """
        requested = (self.device or "auto").strip().lower()

        if requested in {"", "auto"}:
            return None if self.use_gpu else "cpu"

        if requested == "gpu":
            return "cuda"

        return requested

    def resolve_fp16(self, resolved_device: Optional[str]) -> bool:
        """
        Resolve whether FP16 should be requested for the current runtime.

        Args:
            resolved_device: The explicit device string returned by
                :meth:`resolve_device`, or ``None`` when auto-detecting.

        Returns:
            bool: Whether FP16 should be requested from the TTS runtime.
        """
        mode = (self.fp16_mode or "auto").strip().lower()

        if mode in {"1", "true", "yes", "on"}:
            requested = True
        elif mode in {"0", "false", "no", "off"}:
            requested = False
        else:
            requested = self.use_gpu

        # The model already disables unsupported combinations internally, but we
        # clamp obvious CPU and MPS requests here to keep startup logs truthful.
        if resolved_device == "cpu" or resolved_device == "mps":
            return False

        return requested


@lru_cache()
def get_settings() -> Settings:
    """
    Get cached settings instance.
    
    Returns:
        Settings: Application settings
    """
    return Settings()


# Create global settings instance
settings = get_settings()


def ensure_directories():
    """
    Ensure all required directories exist.
    """
    directories = [
        settings.upload_dir,
        settings.output_dir,
        settings.temp_dir,
        settings.speakers_dir,
        settings.source_clips_dir,
        settings.sfx_assets_dir,
        settings.ambience_assets_dir,
        settings.music_assets_dir,
        settings.visual_assets_dir,
        settings.audio_tools_dir,
        settings.transcription_jobs_dir,
        settings.transcription_model_dir,
        settings.temp_conversation_dir,
        settings.project_saves_dir,
        settings.timeline_projects_dir,
        settings.pretrained_models_dir,
        settings.hf_cache_dir,
    ]
    
    for directory in directories:
        os.makedirs(directory, exist_ok=True)

    app_settings_parent = os.path.dirname(settings.app_settings_file)
    if app_settings_parent:
        os.makedirs(app_settings_parent, exist_ok=True)

    app_settings_key_parent = os.path.dirname(settings.app_settings_key_file)
    if app_settings_key_parent:
        os.makedirs(app_settings_key_parent, exist_ok=True)

    pronunciations_parent = os.path.dirname(settings.global_pronunciations_file)
    if pronunciations_parent:
        os.makedirs(pronunciations_parent, exist_ok=True)


# Initialize directories on import
ensure_directories()


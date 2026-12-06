"""
Focused config test to ensure Docker environment variables reach BaseSettings.
"""

import os

from backend.api.config import Settings


def _exercise_env_contract():
    original = {key: os.environ.get(key) for key in (
        "INDTEXTS_HOST",
        "INDTEXTS_USE_FP16",
        "INDTEXTS_USE_DEEPSPEED",
        "INDTEXTS_USE_CUDA_KERNEL",
        "INDTEXTS_SIMILARITY_THRESHOLD",
        "INDTEXTS_VRAM_GUARD_ENABLED",
        "INDTEXTS_VRAM_GUARD_TTS_MIN_FREE_MB",
        "INDTEXTS_VRAM_GUARD_LLM_MIN_FREE_MB",
    )}

    try:
        os.environ["INDTEXTS_HOST"] = "127.0.0.1"
        os.environ["INDTEXTS_USE_FP16"] = "false"
        os.environ["INDTEXTS_USE_DEEPSPEED"] = "true"
        os.environ["INDTEXTS_USE_CUDA_KERNEL"] = "true"
        os.environ["INDTEXTS_SIMILARITY_THRESHOLD"] = "0.77"
        os.environ["INDTEXTS_VRAM_GUARD_ENABLED"] = "true"
        os.environ["INDTEXTS_VRAM_GUARD_TTS_MIN_FREE_MB"] = "6144"
        os.environ["INDTEXTS_VRAM_GUARD_LLM_MIN_FREE_MB"] = "3072"

        settings = Settings()

        assert settings.host == "127.0.0.1", settings.host
        assert settings.fp16_mode == "false", settings.fp16_mode
        assert settings.use_deepspeed is True, settings.use_deepspeed
        assert settings.use_cuda_kernel is True, settings.use_cuda_kernel
        assert abs(settings.similarity_threshold - 0.77) < 1e-9, settings.similarity_threshold
        assert settings.vram_guard_enabled is True, settings.vram_guard_enabled
        assert settings.vram_guard_tts_min_free_mb == 6144, settings.vram_guard_tts_min_free_mb
        assert settings.vram_guard_llm_min_free_mb == 3072, settings.vram_guard_llm_min_free_mb
    finally:
        for key, value in original.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value


if __name__ == "__main__":
    _exercise_env_contract()
    print("test_settings_env_contract: PASS")

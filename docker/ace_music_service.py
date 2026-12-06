"""ACE-Step 1.5 instrumental music worker for Draft to Take."""

from __future__ import annotations

import gc
import importlib.util
import os
import shutil
import threading
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from sound_service_common import (
    env_bool,
    fit_audio_duration,
    stable_seed,
    unique_wav_path,
    write_asset_metadata,
    write_pcm16_wav,
)


HOST = os.getenv("ACE_MUSIC_HOST", "0.0.0.0")
PORT = int(os.getenv("ACE_MUSIC_PORT", "8040"))
MODEL_ID = os.getenv("ACE_MUSIC_MODEL_ID", "ACE-Step/Ace-Step1.5")
MODEL_REVISION = os.getenv("ACE_MUSIC_MODEL_REVISION", "19671f406d603126926c1b7e2adc169acbcade22")
MODEL_NAME = os.getenv("ACE_MUSIC_MODEL_NAME", "acestep-v15-turbo")
PROJECT_ROOT = Path(os.getenv("ACE_MUSIC_PROJECT_ROOT", "/opt/ACE-Step-1.5"))
CHECKPOINTS_DIR = Path(os.getenv("ACESTEP_CHECKPOINTS_DIR", "/app/shared/models/ace-step"))
OUTPUT_DIR = Path(os.getenv("INDTEXTS_MUSIC_ASSETS_DIR", "/app/shared/audio/music"))
TEMP_DIR = Path(os.getenv("ACE_MUSIC_TEMP_DIR", "/app/shared/audio/temp/ace-step"))
DEVICE = os.getenv("ACE_MUSIC_DEVICE", "cuda")
INFERENCE_STEPS = int(os.getenv("ACE_MUSIC_INFERENCE_STEPS", "8"))
AUTO_UNLOAD = env_bool("ACE_MUSIC_AUTO_UNLOAD_AFTER_GENERATION", True)

os.environ.setdefault("ACESTEP_CHECKPOINTS_DIR", str(CHECKPOINTS_DIR))
os.environ.setdefault("HF_HOME", str(CHECKPOINTS_DIR / "hf_cache"))

app = FastAPI(title="Draft to Take ACE-Step Music Worker", version="1.5")
_handler: Any = None
_loaded_at: Optional[str] = None
_generation_lock = threading.Lock()


class GenerateRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=1000)
    category: Literal["music"] = "music"
    duration: float = Field(default=12.0, ge=0.1, le=30.0)
    take_count: int = Field(default=3, ge=1, le=6)
    output_name: Optional[str] = None
    keep_model_loaded: bool = False
    auto_unload_after_generation: Optional[bool] = None


class GenerateBatchRequest(BaseModel):
    items: List[GenerateRequest] = Field(min_length=1, max_length=200)
    keep_model_loaded: bool = False
    auto_unload_after_generation: Optional[bool] = None


def package_available(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def load_handler() -> Any:
    global _handler, _loaded_at
    if _handler is not None:
        return _handler
    import time
    import torch
    from acestep.handler import AceStepHandler

    if DEVICE.startswith("cuda") and not torch.cuda.is_available():
        raise RuntimeError("ACE-Step requires an NVIDIA CUDA device in this build.")
    CHECKPOINTS_DIR.mkdir(parents=True, exist_ok=True)
    handler = AceStepHandler()
    message, success = handler.initialize_service(
        project_root=str(PROJECT_ROOT),
        config_path=MODEL_NAME,
        device=DEVICE,
        use_flash_attention=False,
        compile_model=False,
        offload_to_cpu=False,
        offload_dit_to_cpu=False,
        quantization=None,
        prefer_source="huggingface",
    )
    if not success:
        raise RuntimeError(message)
    _handler = handler
    _loaded_at = time.strftime("%Y-%m-%d %H:%M:%S")
    return _handler


def unload_handler() -> bool:
    global _handler, _loaded_at
    was_loaded = _handler is not None
    _handler = None
    _loaded_at = None
    gc.collect()
    try:
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:
        pass
    return was_loaded


def should_unload(request: Any) -> bool:
    if request.keep_model_loaded:
        return False
    if request.auto_unload_after_generation is not None:
        return bool(request.auto_unload_after_generation)
    return AUTO_UNLOAD


def read_audio(path: Path) -> tuple[Any, int]:
    import soundfile as sf

    audio, sample_rate = sf.read(str(path), dtype="float32", always_2d=False)
    return audio, int(sample_rate)


def generate_item(request: GenerateRequest) -> List[Dict[str, Any]]:
    from acestep.inference import GenerationConfig, GenerationParams, generate_music

    handler = load_handler()
    TEMP_DIR.mkdir(parents=True, exist_ok=True)
    request_temp = TEMP_DIR / f"job-{stable_seed(request.prompt, 'music-job', request.take_count)}"
    if request_temp.exists():
        shutil.rmtree(request_temp)
    request_temp.mkdir(parents=True, exist_ok=True)
    seeds = [stable_seed(request.prompt, "music", index) for index in range(1, request.take_count + 1)]
    params = GenerationParams(
        task_type="text2music",
        caption=request.prompt.strip(),
        lyrics="[Instrumental]",
        instrumental=True,
        duration=max(10.0, float(request.duration)),
        inference_steps=INFERENCE_STEPS,
        thinking=False,
        use_cot_metas=False,
        use_cot_caption=False,
        use_cot_language=False,
        seed=seeds[0],
    )
    config = GenerationConfig(
        batch_size=request.take_count,
        use_random_seed=False,
        seeds=seeds,
        audio_format="wav",
    )
    result = generate_music(handler, None, params, config, save_dir=str(request_temp))
    if not result.success:
        raise RuntimeError(result.error or result.status_message or "ACE-Step generation failed")
    assets: List[Dict[str, Any]] = []
    for take_index, audio_info in enumerate(result.audios[: request.take_count], 1):
        source_path = Path(str(audio_info.get("path") or ""))
        if not source_path.is_file():
            raise RuntimeError(f"ACE-Step output was not found: {source_path}")
        audio, sample_rate = read_audio(source_path)
        fitted = fit_audio_duration(audio, request.duration, sample_rate)
        output_path = unique_wav_path(OUTPUT_DIR, request.output_name or request.prompt, take_index)
        write_pcm16_wav(output_path, fitted, sample_rate)
        metadata = write_asset_metadata(
            output_path,
            {
                "prompt": request.prompt,
                "model_prompt": request.prompt.strip(),
                "category": "music",
                "duration": request.duration,
                "take_index": take_index,
                "engine": "ace-step-1.5",
                "model_id": MODEL_ID,
                "model_revision": MODEL_REVISION,
                "model_name": MODEL_NAME,
                "generation_steps": INFERENCE_STEPS,
                "seed": seeds[take_index - 1],
            },
        )
        assets.append(
            {
                "filename": output_path.name,
                "category": "music",
                "prompt": request.prompt,
                "model_prompt": request.prompt.strip(),
                "duration": request.duration,
                "take_index": take_index,
                "engine": metadata["engine"],
                "model_id": MODEL_ID,
                "generation_steps": INFERENCE_STEPS,
                "size_bytes": output_path.stat().st_size,
                "created_at": metadata["created_at"],
            }
        )
    shutil.rmtree(request_temp, ignore_errors=True)
    return assets


def service_status() -> Dict[str, Any]:
    dependencies = {
        "torch": package_available("torch"),
        "acestep": package_available("acestep"),
        "soundfile": package_available("soundfile"),
    }
    return {
        "available": all(dependencies.values()),
        "model_loaded": _handler is not None,
        "engine": "ace-step-1.5",
        "model_id": MODEL_ID,
        "model_revision": MODEL_REVISION,
        "model_name": MODEL_NAME,
        "device": DEVICE,
        "loaded_at": _loaded_at,
        "categories": ["music"],
        "max_duration_seconds": 30,
        "dependencies": dependencies,
        "note": "Real ACE-Step 1.5 instrumental model only; no MusicGen or procedural fallback.",
    }


@app.get("/health")
def health() -> Dict[str, str]:
    return {"status": "ok"}


@app.get("/status")
def status() -> Dict[str, Any]:
    return service_status()


@app.post("/generate")
def generate(request: GenerateRequest) -> Dict[str, Any]:
    with _generation_lock:
        try:
            assets = generate_item(request)
        except Exception as exc:
            raise HTTPException(status_code=503, detail=f"ACE-Step music generation failed: {exc}") from exc
        finally:
            if should_unload(request):
                unload_handler()
    return {"assets": assets, "status": service_status(), "message": f"Generated {len(assets)} music take(s) with ACE-Step 1.5."}


@app.post("/generate-batch")
def generate_batch(request: GenerateBatchRequest) -> Dict[str, Any]:
    with _generation_lock:
        try:
            assets = [asset for item in request.items for asset in generate_item(item)]
        except Exception as exc:
            raise HTTPException(status_code=503, detail=f"ACE-Step music batch generation failed: {exc}") from exc
        finally:
            if should_unload(request):
                unload_handler()
    return {"assets": assets, "status": service_status(), "message": f"Generated {len(assets)} music take(s) with ACE-Step 1.5."}


@app.post("/unload")
def unload() -> Dict[str, Any]:
    if not _generation_lock.acquire(blocking=False):
        return {"model_loaded": _handler is not None, "unloaded": False, "status": "busy", "message": "ACE-Step generation is active; unload skipped."}
    try:
        was_loaded = unload_handler()
    finally:
        _generation_lock.release()
    return {"model_loaded": False, "unloaded": was_loaded, "status": "unloaded", "message": "ACE-Step music model unloaded."}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=HOST, port=PORT)

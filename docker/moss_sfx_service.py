"""MOSS-SoundEffect v2 worker for Draft to Take SFX and ambience assets."""

from __future__ import annotations

import gc
import importlib.util
import os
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


HOST = os.getenv("MOSS_SFX_HOST", "0.0.0.0")
PORT = int(os.getenv("MOSS_SFX_PORT", "8020"))
MODEL_ID = os.getenv("MOSS_SFX_MODEL_ID", "OpenMOSS-Team/MOSS-SoundEffect-v2.0")
MODEL_REVISION = os.getenv("MOSS_SFX_MODEL_REVISION", "e35df4d82fbe87fcd5d14e5d100e349c0c3c076d")
MODEL_CACHE = Path(os.getenv("MOSS_SFX_MODEL_CACHE", "/app/shared/models/moss-sfx"))
DEVICE = os.getenv("MOSS_SFX_DEVICE", "cuda")
INFERENCE_STEPS = int(os.getenv("MOSS_SFX_INFERENCE_STEPS", "100"))
CFG_SCALE = float(os.getenv("MOSS_SFX_CFG_SCALE", "4.0"))
AUTO_UNLOAD = env_bool("MOSS_SFX_AUTO_UNLOAD_AFTER_GENERATION", True)
SFX_DIR = Path(os.getenv("INDTEXTS_SFX_ASSETS_DIR", "/app/shared/audio/sfx"))
AMBIENCE_DIR = Path(os.getenv("INDTEXTS_AMBIENCE_ASSETS_DIR", "/app/shared/audio/ambience"))

app = FastAPI(title="Draft to Take MOSS Sound Worker", version="2.0")
_pipeline: Any = None
_loaded_at: Optional[str] = None
_generation_lock = threading.Lock()


class GenerateRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=1000)
    category: Literal["sfx", "ambience"] = "sfx"
    duration: float = Field(default=1.5, ge=0.1, le=30.0)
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


def load_pipeline() -> Any:
    global _pipeline, _loaded_at
    if _pipeline is not None:
        return _pipeline
    import time
    import torch
    from moss_soundeffect_v2 import MossSoundEffectPipeline

    if DEVICE.startswith("cuda") and not torch.cuda.is_available():
        raise RuntimeError("MOSS-SoundEffect requires an NVIDIA CUDA device in this build.")
    MODEL_CACHE.mkdir(parents=True, exist_ok=True)
    _pipeline = MossSoundEffectPipeline.from_pretrained(
        MODEL_ID,
        revision=MODEL_REVISION,
        cache_dir=str(MODEL_CACHE),
        torch_dtype=torch.bfloat16,
        device=DEVICE,
    )
    _loaded_at = time.strftime("%Y-%m-%d %H:%M:%S")
    return _pipeline


def unload_pipeline() -> bool:
    global _pipeline, _loaded_at
    was_loaded = _pipeline is not None
    _pipeline = None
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


def generate_item(request: GenerateRequest) -> List[Dict[str, Any]]:
    pipeline = load_pipeline()
    directory = AMBIENCE_DIR if request.category == "ambience" else SFX_DIR
    output_stem = request.output_name or request.prompt
    assets: List[Dict[str, Any]] = []
    for take_index in range(1, request.take_count + 1):
        seed = stable_seed(request.prompt, request.category, take_index)
        result = pipeline(
            prompt=request.prompt.strip(),
            seconds=float(request.duration),
            num_inference_steps=INFERENCE_STEPS,
            cfg_scale=CFG_SCALE,
            seed=seed,
        )
        audio = getattr(result, "audios", result)
        sample_rate = int(getattr(result, "sample_rate", 48000))
        fitted = fit_audio_duration(audio, request.duration, sample_rate, loop=request.category == "ambience")
        output_path = unique_wav_path(directory, output_stem, take_index)
        write_pcm16_wav(output_path, fitted, sample_rate)
        metadata = write_asset_metadata(
            output_path,
            {
                "prompt": request.prompt,
                "model_prompt": request.prompt.strip(),
                "category": request.category,
                "duration": request.duration,
                "take_index": take_index,
                "engine": "moss-soundeffect-v2",
                "model_id": MODEL_ID,
                "model_revision": MODEL_REVISION,
                "generation_steps": INFERENCE_STEPS,
                "seed": seed,
            },
        )
        assets.append(
            {
                "filename": output_path.name,
                "category": request.category,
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
    return assets


def service_status() -> Dict[str, Any]:
    dependencies = {
        "torch": package_available("torch"),
        "moss_soundeffect_v2": package_available("moss_soundeffect_v2"),
        "numpy": package_available("numpy"),
    }
    return {
        "available": all(dependencies.values()),
        "model_loaded": _pipeline is not None,
        "engine": "moss-soundeffect-v2",
        "model_id": MODEL_ID,
        "model_revision": MODEL_REVISION,
        "device": DEVICE,
        "loaded_at": _loaded_at,
        "categories": ["sfx", "ambience"],
        "max_duration_seconds": 30,
        "sample_rate": 48000,
        "dependencies": dependencies,
        "note": "Real MOSS-SoundEffect v2 model only; no procedural or legacy fallback.",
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
            raise HTTPException(status_code=503, detail=f"MOSS-SoundEffect generation failed: {exc}") from exc
        finally:
            if should_unload(request):
                unload_pipeline()
    return {"assets": assets, "status": service_status(), "message": f"Generated {len(assets)} {request.category} take(s) with MOSS-SoundEffect v2."}


@app.post("/generate-batch")
def generate_batch(request: GenerateBatchRequest) -> Dict[str, Any]:
    with _generation_lock:
        try:
            assets = [asset for item in request.items for asset in generate_item(item)]
        except Exception as exc:
            raise HTTPException(status_code=503, detail=f"MOSS-SoundEffect batch generation failed: {exc}") from exc
        finally:
            if should_unload(request):
                unload_pipeline()
    return {"assets": assets, "status": service_status(), "message": f"Generated {len(assets)} sound-design take(s) with MOSS-SoundEffect v2."}


@app.post("/unload")
def unload() -> Dict[str, Any]:
    if not _generation_lock.acquire(blocking=False):
        return {"model_loaded": _pipeline is not None, "unloaded": False, "status": "busy", "message": "MOSS generation is active; unload skipped."}
    try:
        was_loaded = unload_pipeline()
    finally:
        _generation_lock.release()
    return {"model_loaded": False, "unloaded": was_loaded, "status": "unloaded", "message": "MOSS-SoundEffect model unloaded."}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=HOST, port=PORT)

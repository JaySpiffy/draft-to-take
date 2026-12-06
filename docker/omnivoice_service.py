"""
Tiny OmniVoice sidecar API for Draft to Take.

This process intentionally runs outside the main IndexTTS2 backend so OmniVoice
can own its newer transformers/tokenizers/protobuf stack without breaking
Script Canvas generation.
"""

import gc
import os
import re
import threading
import time
from pathlib import Path
from typing import Any, Dict, Optional

import torch
import torchaudio
import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field


MODEL_ID = os.getenv("OMNIVOICE_MODEL_ID", "k2-fsa/OmniVoice")
MODEL_REVISION = os.getenv(
    "OMNIVOICE_MODEL_REVISION",
    "c5fdb5ccb189668d56333f77ba2629f4cd7535f4",
)
SPEAKERS_DIR = Path(os.getenv("OMNIVOICE_SPEAKERS_DIR", "/app/shared/audio/speakers"))
HOST = os.getenv("OMNIVOICE_HOST", "0.0.0.0")
PORT = int(os.getenv("OMNIVOICE_PORT", "8010"))
DEVICE = os.getenv("OMNIVOICE_DEVICE", "auto")


def bool_env(name: str, default: bool) -> bool:
    raw_value = os.getenv(name)
    if raw_value is None:
        return default
    return raw_value.strip().lower() not in {"0", "false", "no", "off"}


AUTO_DOWNLOAD = bool_env("OMNIVOICE_AUTO_DOWNLOAD", True)
DOWNLOAD_ON_START = bool_env("OMNIVOICE_DOWNLOAD_ON_START", True)
SUPPORTED_ENGLISH_INSTRUCTS = {
    "male",
    "female",
    "teenager",
    "young adult",
    "middle-aged",
    "elderly",
    "very low pitch",
    "low pitch",
    "moderate pitch",
    "high pitch",
    "very high pitch",
    "whisper",
    "american accent",
    "british accent",
    "australian accent",
    "canadian accent",
    "indian accent",
    "korean accent",
    "japanese accent",
    "portuguese accent",
    "russian accent",
}

app = FastAPI(title="Draft to Take OmniVoice Sidecar")
_model = None
_loaded_at: Optional[float] = None
_device_map = ""
_model_source = ""
_download_lock = threading.Lock()
_download_thread: Optional[threading.Thread] = None
_download_state: Dict[str, Any] = {
    "status": "idle",
    "auto_download": AUTO_DOWNLOAD,
    "download_on_start": DOWNLOAD_ON_START,
    "model_id": MODEL_ID,
    "model_revision": MODEL_REVISION,
}


class GenerateRequest(BaseModel):
    script_label: str = Field(..., min_length=1)
    voice_prompt: str = Field(..., min_length=1)
    sample_text: str = Field(..., min_length=1)
    output_name: Optional[str] = None
    language: str = Field(default="English", max_length=80)
    num_step: int = Field(default=32, ge=4, le=64)
    guidance_scale: float = Field(default=2.0, ge=0.0, le=4.0)
    denoise: bool = True
    speed: float = Field(default=1.0, ge=0.5, le=1.5)
    duration: Optional[float] = Field(default=None, ge=0.5, le=60.0)
    preprocess_prompt: bool = True
    postprocess_output: bool = True
    keep_model_loaded: bool = False


def clean_text(value: Any) -> str:
    return " ".join(str(value or "").split()).strip()


def safe_stem(value: str) -> str:
    stem = Path(clean_text(value)).stem
    stem = re.sub(r"[^A-Za-z0-9._-]+", "_", stem).strip("._-")
    return (stem or f"synthetic_voice_{int(time.time())}")[:80]


def unique_output_path(output_name: str) -> Path:
    SPEAKERS_DIR.mkdir(parents=True, exist_ok=True)
    stem = safe_stem(output_name)
    candidate = SPEAKERS_DIR / f"{stem}.wav"
    suffix = 2
    while candidate.exists():
        candidate = SPEAKERS_DIR / f"{stem}_{suffix}.wav"
        suffix += 1
    return candidate


def resolve_device_map() -> str:
    requested = clean_text(DEVICE).lower()
    if requested and requested != "auto":
        return requested
    if torch.cuda.is_available():
        return "cuda:0"
    if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def resolve_dtype(device_map: str):
    return torch.float16 if str(device_map).startswith("cuda") else torch.float32


def _set_download_state(status: str, **details: Any) -> None:
    global _download_state
    _download_state = {
        "status": status,
        "auto_download": AUTO_DOWNLOAD,
        "download_on_start": DOWNLOAD_ON_START,
        "model_id": MODEL_ID,
        "model_revision": MODEL_REVISION,
        **details,
    }


def _snapshot_download(local_files_only: bool = False) -> str:
    from huggingface_hub import snapshot_download

    token = os.getenv("HF_TOKEN") or os.getenv("HUGGING_FACE_HUB_TOKEN")
    return snapshot_download(
        repo_id=MODEL_ID,
        revision=MODEL_REVISION,
        token=token,
        local_files_only=local_files_only,
    )


def _cached_model_path() -> str:
    try:
        return _snapshot_download(local_files_only=True)
    except Exception:
        return ""


def download_model_sync() -> None:
    with _download_lock:
        cached_path = _cached_model_path()
        if cached_path:
            _set_download_state("complete", path=cached_path, detail="OmniVoice model is already cached.")
            return
        if not AUTO_DOWNLOAD:
            _set_download_state("skipped", detail="OMNIVOICE_AUTO_DOWNLOAD is disabled.")
            return

        started_at = time.time()
        _set_download_state("downloading", started_at=started_at)
        try:
            model_path = _snapshot_download(local_files_only=False)
            _set_download_state(
                "complete",
                path=model_path,
                started_at=started_at,
                completed_at=time.time(),
            )
        except Exception as exc:
            _set_download_state(
                "error",
                started_at=started_at,
                completed_at=time.time(),
                detail=str(exc),
            )


def maybe_start_background_download() -> None:
    global _download_thread
    cached_path = _cached_model_path()
    if cached_path:
        if _download_state.get("status") == "idle":
            _set_download_state("complete", path=cached_path, detail="OmniVoice model is already cached.")
        return
    if not AUTO_DOWNLOAD:
        if _download_state.get("status") == "idle":
            _set_download_state("skipped", detail="OMNIVOICE_AUTO_DOWNLOAD is disabled.")
        return
    if _download_thread and _download_thread.is_alive():
        return
    _download_thread = threading.Thread(target=download_model_sync, name="omnivoice-model-download", daemon=True)
    _download_thread.start()


def ensure_model_available() -> str:
    cached_path = _cached_model_path()
    if cached_path:
        if _download_state.get("status") == "idle":
            _set_download_state("complete", path=cached_path, detail="OmniVoice model is already cached.")
        return cached_path
    if not AUTO_DOWNLOAD:
        raise HTTPException(
            status_code=503,
            detail="OmniVoice model is not cached and OMNIVOICE_AUTO_DOWNLOAD is disabled.",
        )

    maybe_start_background_download()
    thread = _download_thread
    if thread and thread.is_alive():
        thread.join()

    cached_path = _cached_model_path()
    if cached_path:
        return cached_path
    raise HTTPException(
        status_code=503,
        detail=f"Failed to auto-download OmniVoice model {MODEL_ID}: {_download_state.get('detail', 'unknown error')}",
    )


def validate_voice_prompt(voice_prompt: str) -> None:
    if not voice_prompt or any(ord(character) > 127 for character in voice_prompt):
        return
    requested = [part.strip().lower() for part in voice_prompt.split(",") if part.strip()]
    unsupported = [part for part in requested if part not in SUPPORTED_ENGLISH_INSTRUCTS]
    if unsupported:
        allowed_preview = ", ".join(sorted(SUPPORTED_ENGLISH_INSTRUCTS))
        raise HTTPException(
            status_code=422,
            detail={
                "message": "OmniVoice voice design only accepts supported speaker attributes.",
                "unsupported_items": unsupported,
                "supported_english_items": allowed_preview,
            },
        )


def get_model():
    global _model, _loaded_at, _device_map, _model_source
    if _model is not None:
        return _model

    try:
        from omnivoice import OmniVoice

        _model_source = ensure_model_available()
        _device_map = resolve_device_map()
        _model = OmniVoice.from_pretrained(
            _model_source,
            device_map=_device_map,
            dtype=resolve_dtype(_device_map),
        )
        _loaded_at = time.time()
        return _model
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to load OmniVoice: {exc}") from exc


def unload_model() -> dict:
    global _model, _loaded_at
    was_loaded = _model is not None
    _model = None
    _loaded_at = None
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    return {"model_loaded": False, "unloaded": was_loaded}


def save_audio(audio: Any, output_path: Path, sample_rate: int = 24000) -> None:
    audio_tensor = audio[0] if isinstance(audio, (list, tuple)) else audio
    if hasattr(audio_tensor, "detach"):
        audio_tensor = audio_tensor.detach().cpu()
    else:
        audio_tensor = torch.as_tensor(audio_tensor)
    if audio_tensor.ndim == 1:
        audio_tensor = audio_tensor.unsqueeze(0)
    torchaudio.save(str(output_path), audio_tensor.float(), sample_rate)


@app.get("/health")
def health():
    if DOWNLOAD_ON_START:
        maybe_start_background_download()
    return {
        "status": "ok",
        "model_loaded": _model is not None,
        "model_id": MODEL_ID,
        "download": dict(_download_state),
    }


@app.get("/status")
def status():
    if DOWNLOAD_ON_START:
        maybe_start_background_download()
    try:
        import omnivoice  # noqa: F401

        available = True
    except Exception as exc:
        available = False
        return {
            "available": available,
            "model_loaded": False,
            "model_id": MODEL_ID,
            "device": _device_map,
            "download": dict(_download_state),
            "error": str(exc),
        }

    return {
        "available": available,
        "model_loaded": _model is not None,
        "model_id": MODEL_ID,
        "model_revision": MODEL_REVISION,
        "device": _device_map or resolve_device_map(),
        "loaded_at": _loaded_at,
        "model_source": _model_source,
        "download": dict(_download_state),
    }


@app.post("/download")
def download():
    maybe_start_background_download()
    thread = _download_thread
    if thread and thread.is_alive():
        thread.join()
    return {"download": dict(_download_state)}


@app.post("/unload")
def unload():
    return unload_model()


@app.post("/generate")
def generate(payload: GenerateRequest):
    script_label = clean_text(payload.script_label)
    voice_prompt = clean_text(payload.voice_prompt)
    sample_text = clean_text(payload.sample_text)
    output_name = clean_text(payload.output_name or script_label)
    output_path = unique_output_path(output_name)
    validate_voice_prompt(voice_prompt)

    generation_kwargs = {
        "text": sample_text,
        "instruct": voice_prompt,
        "num_step": payload.num_step,
        "guidance_scale": payload.guidance_scale,
        "denoise": payload.denoise,
        "speed": payload.speed,
        "preprocess_prompt": payload.preprocess_prompt,
        "postprocess_output": payload.postprocess_output,
    }
    language = clean_text(payload.language)
    if language and language.lower() != "auto":
        generation_kwargs["language"] = language
    if payload.duration is not None:
        generation_kwargs["duration"] = payload.duration

    try:
        audio = get_model().generate(**generation_kwargs)
        save_audio(audio, output_path, 24000)
    except HTTPException:
        if output_path.exists():
            output_path.unlink(missing_ok=True)
        raise
    except Exception as exc:
        if output_path.exists():
            output_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=f"OmniVoice generation failed: {exc}") from exc
    finally:
        if not payload.keep_model_loaded:
            unload_model()

    size_bytes = output_path.stat().st_size
    return {
        "filename": output_path.name,
        "file_path": str(output_path),
        "size_bytes": size_bytes,
        "size_kb": round(size_bytes / 1024, 1),
        "sample_rate": 24000,
        "model_id": MODEL_ID,
        "model_revision": MODEL_REVISION,
        "engine": "omnivoice",
        "voice_prompt": voice_prompt,
        "sample_text": sample_text,
        "script_label": script_label,
        "generation_options": {
            "language": language or "English",
            "num_step": payload.num_step,
            "guidance_scale": payload.guidance_scale,
            "denoise": payload.denoise,
            "speed": payload.speed,
            "duration": payload.duration,
            "preprocess_prompt": payload.preprocess_prompt,
            "postprocess_output": payload.postprocess_output,
        },
    }


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT)

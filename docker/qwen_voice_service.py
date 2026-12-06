"""Managed Qwen3-TTS VoiceDesign worker for Draft to Take.

The worker implements the same prepared-voice boundary as OmniVoice. It creates
one reusable WAV in ``shared/audio/speakers``; it does not render Script Canvas
dialogue or silently replace the selected production dialogue engine.
"""

from __future__ import annotations

import gc
import os
import re
import threading
import time
from pathlib import Path
from typing import Any, Dict, Optional

import soundfile as sf
import torch
import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field


PROTOCOL = "draft-voice-designer-v1"
PROVIDER_VERSION = "1.0"
MODEL_ID = os.getenv("QWEN_VOICE_MODEL_ID", "Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign")
MODEL_REVISION = os.getenv(
    "QWEN_VOICE_MODEL_REVISION",
    "5ecdb67327fd37bb2e042aab12ff7391903235d3",
)
SPEAKERS_DIR = Path(os.getenv("QWEN_VOICE_SPEAKERS_DIR", "/app/shared/audio/speakers"))
HOST = os.getenv("QWEN_VOICE_HOST", "0.0.0.0")
PORT = int(os.getenv("QWEN_VOICE_PORT", "8055"))
DEVICE = os.getenv("QWEN_VOICE_DEVICE", "auto")


def bool_env(name: str, default: bool) -> bool:
    raw_value = os.getenv(name)
    if raw_value is None:
        return default
    return raw_value.strip().lower() not in {"0", "false", "no", "off"}


AUTO_DOWNLOAD = bool_env("QWEN_VOICE_AUTO_DOWNLOAD", True)
DOWNLOAD_ON_START = bool_env("QWEN_VOICE_DOWNLOAD_ON_START", False)

app = FastAPI(title="Draft to Take Qwen Voice Designer")
_model = None
_loaded_at: Optional[float] = None
_device_map = ""
_model_source = ""
_download_lock = threading.Lock()
_model_lock = threading.Lock()
_download_thread: Optional[threading.Thread] = None
_download_state: Dict[str, Any] = {
    "status": "idle",
    "auto_download": AUTO_DOWNLOAD,
    "download_on_start": DOWNLOAD_ON_START,
    "model_id": MODEL_ID,
    "model_revision": MODEL_REVISION,
}


class GenerateRequest(BaseModel):
    script_label: str = Field(..., min_length=1, max_length=200)
    voice_prompt: str = Field(..., min_length=1, max_length=4000)
    sample_text: str = Field(..., min_length=1, max_length=4000)
    output_name: Optional[str] = Field(default=None, max_length=200)
    language: str = Field(default="English", max_length=80)
    keep_model_loaded: bool = False
    max_new_tokens: int = Field(default=2048, ge=128, le=8192)
    top_p: float = Field(default=0.95, gt=0.0, le=1.0)
    temperature: float = Field(default=0.9, gt=0.0, le=2.0)


def clean_text(value: Any) -> str:
    return " ".join(str(value or "").split()).strip()


def safe_stem(value: str) -> str:
    stem = Path(clean_text(value)).stem
    stem = re.sub(r"[^A-Za-z0-9._-]+", "_", stem).strip("._-")
    return (stem or f"qwen_voice_{int(time.time())}")[:80]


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
    return "cpu"


def resolve_dtype(device_map: str):
    return torch.bfloat16 if str(device_map).startswith("cuda") else torch.float32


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
            _set_download_state("complete", path=cached_path, detail="Qwen VoiceDesign is already cached.")
            return
        if not AUTO_DOWNLOAD:
            _set_download_state("skipped", detail="QWEN_VOICE_AUTO_DOWNLOAD is disabled.")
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
                detail=str(exc),
                started_at=started_at,
                completed_at=time.time(),
            )


def maybe_start_background_download() -> None:
    global _download_thread
    cached_path = _cached_model_path()
    if cached_path:
        if _download_state.get("status") == "idle":
            _set_download_state("complete", path=cached_path, detail="Qwen VoiceDesign is already cached.")
        return
    if not AUTO_DOWNLOAD:
        if _download_state.get("status") == "idle":
            _set_download_state("skipped", detail="QWEN_VOICE_AUTO_DOWNLOAD is disabled.")
        return
    if _download_thread and _download_thread.is_alive():
        return
    _download_thread = threading.Thread(target=download_model_sync, name="qwen-voice-download", daemon=True)
    _download_thread.start()


def ensure_model_available() -> str:
    cached_path = _cached_model_path()
    if cached_path:
        return cached_path
    if not AUTO_DOWNLOAD:
        raise HTTPException(
            status_code=503,
            detail="Qwen VoiceDesign is not cached and QWEN_VOICE_AUTO_DOWNLOAD is disabled.",
        )
    maybe_start_background_download()
    if _download_thread and _download_thread.is_alive():
        _download_thread.join()
    cached_path = _cached_model_path()
    if cached_path:
        return cached_path
    raise HTTPException(
        status_code=503,
        detail=f"Failed to download {MODEL_ID}: {_download_state.get('detail', 'unknown error')}",
    )


def get_model():
    global _model, _loaded_at, _device_map, _model_source
    if _model is not None:
        return _model
    with _model_lock:
        if _model is not None:
            return _model
        try:
            from qwen_tts import Qwen3TTSModel

            _model_source = ensure_model_available()
            _device_map = resolve_device_map()
            _model = Qwen3TTSModel.from_pretrained(
                _model_source,
                device_map=_device_map,
                dtype=resolve_dtype(_device_map),
                attn_implementation="sdpa",
            )
            _loaded_at = time.time()
            return _model
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Failed to load Qwen VoiceDesign: {exc}") from exc


def unload_model() -> dict:
    global _model, _loaded_at, _model_source
    with _model_lock:
        was_loaded = _model is not None
        _model = None
        _loaded_at = None
        _model_source = ""
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    return {"model_loaded": False, "unloaded": was_loaded}


def service_status() -> dict:
    if DOWNLOAD_ON_START:
        maybe_start_background_download()
    try:
        from qwen_tts import Qwen3TTSModel  # noqa: F401

        available = True
        error = ""
    except Exception as exc:
        available = False
        error = str(exc)
    return {
        "available": available,
        "protocol": PROTOCOL,
        "provider_version": PROVIDER_VERSION,
        "model_loaded": _model is not None,
        "model_id": MODEL_ID,
        "model_revision": MODEL_REVISION,
        "models": [{"id": MODEL_ID, "revision": MODEL_REVISION}],
        "capabilities": [
            "prepared_voice",
            "freeform_voice_prompt",
            "multilingual_voice_design",
            "preview_audio",
            "provenance",
        ],
        "device": _device_map or resolve_device_map(),
        "loaded_at": _loaded_at,
        "model_source": _model_source,
        "download": dict(_download_state),
        "error": error,
    }


@app.get("/health")
def health():
    status = service_status()
    return {"status": "ok" if status["available"] else "error", **status}


@app.get("/status")
def status():
    return service_status()


@app.post("/download")
def download():
    maybe_start_background_download()
    if _download_thread and _download_thread.is_alive():
        _download_thread.join()
    return {"download": dict(_download_state)}


@app.post("/unload")
def unload():
    return unload_model()


@app.post("/generate")
def generate(payload: GenerateRequest):
    script_label = clean_text(payload.script_label)
    voice_prompt = clean_text(payload.voice_prompt)
    sample_text = clean_text(payload.sample_text)
    language = clean_text(payload.language) or "English"
    output_path = unique_output_path(payload.output_name or script_label)

    try:
        wavs, sample_rate = get_model().generate_voice_design(
            text=sample_text,
            language=language,
            instruct=voice_prompt,
            max_new_tokens=payload.max_new_tokens,
            top_p=payload.top_p,
            temperature=payload.temperature,
        )
        if not wavs:
            raise RuntimeError("Qwen VoiceDesign returned no waveform.")
        sf.write(str(output_path), wavs[0], sample_rate)
    except HTTPException:
        output_path.unlink(missing_ok=True)
        raise
    except Exception as exc:
        output_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=f"Qwen VoiceDesign generation failed: {exc}") from exc
    finally:
        if not payload.keep_model_loaded:
            unload_model()

    size_bytes = output_path.stat().st_size
    return {
        "filename": output_path.name,
        "file_path": str(output_path),
        "size_bytes": size_bytes,
        "size_kb": round(size_bytes / 1024, 1),
        "sample_rate": sample_rate,
        "model_id": MODEL_ID,
        "model_revision": MODEL_REVISION,
        "engine": "qwen3-tts-voice-design",
        "provider_version": PROVIDER_VERSION,
        "voice_prompt": voice_prompt,
        "sample_text": sample_text,
        "script_label": script_label,
        "generation_options": {
            "language": language,
            "max_new_tokens": payload.max_new_tokens,
            "top_p": payload.top_p,
            "temperature": payload.temperature,
        },
    }


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT)

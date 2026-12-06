"""Managed Qwen3-TTS Base dialogue worker for Draft to Take.

Qwen3-TTS Base is a reference-voice cloning engine. It does not expose the
VoiceDesign/CustomVoice ``instruct`` control, so this worker deliberately
advertises reference-style conditioning only and rejects authored emotion
controls instead of pretending to honor them.
"""

from __future__ import annotations

import base64
import binascii
import gc
import io
import os
import threading
import time
from typing import Any, Dict, Optional

import numpy as np
import soundfile as sf
import torch
import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field


PROTOCOL = "draft-dialogue-v1"
PROVIDER_VERSION = "1.0"
MODEL_ID = os.getenv("QWEN_DIALOGUE_MODEL_ID", "Qwen/Qwen3-TTS-12Hz-0.6B-Base")
MODEL_REVISION = os.getenv(
    "QWEN_DIALOGUE_MODEL_REVISION",
    "5d83992436eae1d760afd27aff78a71d676296fc",
)
HOST = os.getenv("QWEN_DIALOGUE_HOST", "0.0.0.0")
PORT = int(os.getenv("QWEN_DIALOGUE_PORT", "8075"))
DEVICE = os.getenv("QWEN_DIALOGUE_DEVICE", "auto")
MAX_REFERENCE_BYTES = 50 * 1024 * 1024
MAX_REFERENCE_SECONDS = 120.0


def bool_env(name: str, default: bool) -> bool:
    raw_value = os.getenv(name)
    if raw_value is None:
        return default
    return raw_value.strip().lower() not in {"0", "false", "no", "off"}


AUTO_DOWNLOAD = bool_env("QWEN_DIALOGUE_AUTO_DOWNLOAD", True)
DOWNLOAD_ON_START = bool_env("QWEN_DIALOGUE_DOWNLOAD_ON_START", False)

app = FastAPI(title="Draft to Take Qwen3-TTS Base Dialogue")
_model = None
_loaded_at: Optional[float] = None
_device_map = ""
_model_source = ""
_download_lock = threading.Lock()
_model_lock = threading.Lock()
_download_thread: Optional[threading.Thread] = None
_load_thread: Optional[threading.Thread] = None
_download_state: Dict[str, Any] = {
    "status": "idle",
    "auto_download": AUTO_DOWNLOAD,
    "download_on_start": DOWNLOAD_ON_START,
    "model_id": MODEL_ID,
    "model_revision": MODEL_REVISION,
    "cancellable": False,
}
_load_state: Dict[str, Any] = {
    "status": "idle",
    "detail": "Qwen3-TTS Base will load on first generation.",
}


class GenerateRequest(BaseModel):
    protocol: str = PROTOCOL
    model_id: str
    text: str = Field(..., min_length=1, max_length=12000)
    authored_text: Optional[str] = Field(default=None, max_length=12000)
    speaker_filename: Optional[str] = Field(default=None, max_length=300)
    speaker_audio_base64: str = Field(..., min_length=8)
    reference_text: Optional[str] = Field(default=None, max_length=12000)
    production_language: str = Field(default="en", max_length=80)
    emotion_control_method: str = Field(default="from_speaker", max_length=40)
    emotion_vectors: list[float] = Field(default_factory=list, max_length=8)
    emotion_text: Optional[str] = Field(default=None, max_length=4000)
    emotion_reference_audio_base64: Optional[str] = None
    seed: Optional[int] = None
    sampling: Optional[Dict[str, Any]] = None
    keep_model_loaded: bool = True


def clean_text(value: Any) -> str:
    return " ".join(str(value or "").split()).strip()


def resolve_device_map() -> str:
    requested = clean_text(DEVICE).lower()
    if requested and requested != "auto":
        return requested
    return "cuda:0" if torch.cuda.is_available() else "cpu"


def resolve_dtype(device_map: str):
    return torch.bfloat16 if str(device_map).startswith("cuda") else torch.float32


def normalize_language(value: str) -> str:
    aliases = {
        "zh": "Chinese",
        "en": "English",
        "ja": "Japanese",
        "ko": "Korean",
        "de": "German",
        "fr": "French",
        "ru": "Russian",
        "pt": "Portuguese",
        "es": "Spanish",
        "it": "Italian",
        "auto": "Auto",
    }
    normalized = clean_text(value)
    return aliases.get(normalized.lower(), normalized or "English")


def _set_download_state(status: str, **details: Any) -> None:
    global _download_state
    _download_state = {
        "status": status,
        "auto_download": AUTO_DOWNLOAD,
        "download_on_start": DOWNLOAD_ON_START,
        "model_id": MODEL_ID,
        "model_revision": MODEL_REVISION,
        "cancellable": False,
        **details,
    }


def _set_load_state(status: str, **details: Any) -> None:
    global _load_state
    _load_state = {"status": status, **details}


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
            _set_download_state("complete", path=cached_path, detail="Qwen3-TTS Base is already cached.")
            return
        if not AUTO_DOWNLOAD:
            _set_download_state("skipped", detail="QWEN_DIALOGUE_AUTO_DOWNLOAD is disabled.")
            return
        started_at = time.time()
        _set_download_state("downloading", started_at=started_at, detail="Downloading Qwen3-TTS Base.")
        try:
            model_path = _snapshot_download(local_files_only=False)
            _set_download_state(
                "complete",
                path=model_path,
                started_at=started_at,
                completed_at=time.time(),
                detail="Qwen3-TTS Base download is complete.",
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
            _set_download_state("complete", path=cached_path, detail="Qwen3-TTS Base is already cached.")
        return
    if not AUTO_DOWNLOAD:
        if _download_state.get("status") == "idle":
            _set_download_state("skipped", detail="QWEN_DIALOGUE_AUTO_DOWNLOAD is disabled.")
        return
    if _download_thread and _download_thread.is_alive():
        return
    _download_thread = threading.Thread(target=download_model_sync, name="qwen-dialogue-download", daemon=True)
    _download_thread.start()


def ensure_model_available() -> str:
    cached_path = _cached_model_path()
    if cached_path:
        return cached_path
    if not AUTO_DOWNLOAD:
        raise HTTPException(
            status_code=503,
            detail="Qwen3-TTS Base is not cached and QWEN_DIALOGUE_AUTO_DOWNLOAD is disabled.",
        )
    download_model_sync()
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
        _set_load_state("loading", detail="Loading Qwen3-TTS Base into accelerator memory.")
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
            _set_load_state("loaded", detail="Qwen3-TTS Base is loaded and ready.")
            return _model
        except HTTPException:
            _set_load_state("error", detail="Qwen3-TTS Base could not be loaded.")
            raise
        except Exception as exc:
            _set_load_state("error", detail=str(exc))
            raise HTTPException(status_code=500, detail=f"Failed to load Qwen3-TTS Base: {exc}") from exc


def _background_load() -> None:
    try:
        get_model()
    except Exception:
        return


def maybe_start_background_load() -> None:
    global _load_thread
    if _model is not None or (_load_thread and _load_thread.is_alive()):
        return
    _load_thread = threading.Thread(target=_background_load, name="qwen-dialogue-load", daemon=True)
    _load_thread.start()


def unload_model() -> dict:
    global _model, _loaded_at, _model_source
    with _model_lock:
        was_loaded = _model is not None
        _model = None
        _loaded_at = None
        _model_source = ""
        _set_load_state("idle", detail="Qwen3-TTS Base is not loaded.")
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    return {"model_loaded": False, "unloaded": was_loaded, "load": dict(_load_state)}


def decode_reference_audio(encoded: str) -> tuple[np.ndarray, int]:
    try:
        raw = base64.b64decode(str(encoded), validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=422, detail="Reference audio is not valid base64.") from exc
    if not raw or len(raw) > MAX_REFERENCE_BYTES:
        raise HTTPException(status_code=422, detail="Reference audio is empty or larger than 50 MB.")
    try:
        samples, sample_rate = sf.read(io.BytesIO(raw), dtype="float32", always_2d=True)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Reference audio is not a readable WAV: {exc}") from exc
    if sample_rate < 8000 or samples.size == 0:
        raise HTTPException(status_code=422, detail="Reference audio has an unsupported sample rate or no samples.")
    if samples.shape[0] / float(sample_rate) > MAX_REFERENCE_SECONDS:
        raise HTTPException(status_code=422, detail="Reference audio must be no longer than 120 seconds.")
    mono = samples.mean(axis=1, dtype=np.float32)
    return mono, int(sample_rate)


def encode_output_audio(waveform: Any, sample_rate: int) -> str:
    output = io.BytesIO()
    sf.write(output, np.asarray(waveform, dtype=np.float32), int(sample_rate), format="WAV", subtype="PCM_16")
    return base64.b64encode(output.getvalue()).decode("ascii")


def validate_emotion_request(payload: GenerateRequest) -> None:
    has_vectors = any(abs(float(value or 0.0)) > 1e-8 for value in payload.emotion_vectors)
    has_text = bool(clean_text(payload.emotion_text))
    has_reference = bool(payload.emotion_reference_audio_base64)
    if has_vectors or has_text or has_reference:
        raise HTTPException(
            status_code=422,
            detail=(
                "Qwen3-TTS Base clones reference style but has no verified per-line emotion instruction, "
                "vector, or separate emotion-reference control. Generate neutral/reference-style audio or "
                "choose an engine that supports the authored performance direction."
            ),
        )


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
    cached = bool(_cached_model_path())
    return {
        "available": available,
        "protocol": PROTOCOL,
        "provider_version": PROVIDER_VERSION,
        "model_loaded": _model is not None,
        "model_cached": cached,
        "model_id": MODEL_ID,
        "model_revision": MODEL_REVISION,
        "models": [{"id": MODEL_ID, "revision": MODEL_REVISION}],
        "capabilities": [
            "reference_audio",
            "reference_text",
            "reference_style",
            "voice_cloning",
            "english_dialogue",
            "multilingual_dialogue",
            "seed",
            "sampling_controls",
            "provenance",
        ],
        "emotion_transport": "reference_style_only",
        "emotion_profile": "qwen3-base-reference-style-v1",
        "device": _device_map or resolve_device_map(),
        "loaded_at": _loaded_at,
        "model_source": _model_source,
        "download": dict(_download_state),
        "load": dict(_load_state),
        "error": error,
        "detail": "Qwen3-TTS Base is ready." if _model is not None else "Qwen3-TTS Base is available and loads on demand.",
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
    return {"accepted": True, "download": dict(_download_state)}


@app.post("/load")
def load():
    maybe_start_background_load()
    return {"accepted": True, "load": dict(_load_state)}


@app.post("/unload")
def unload():
    return unload_model()


@app.post("/generate")
def generate(payload: GenerateRequest):
    if payload.protocol != PROTOCOL:
        raise HTTPException(status_code=422, detail=f"Expected protocol {PROTOCOL}.")
    if payload.model_id != MODEL_ID:
        raise HTTPException(status_code=422, detail=f"This worker only serves {MODEL_ID}.")
    validate_emotion_request(payload)

    reference_audio = decode_reference_audio(payload.speaker_audio_base64)
    reference_text = clean_text(payload.reference_text)
    language = normalize_language(payload.production_language)
    sampling = dict(payload.sampling or {})
    generation_options = {
        "max_new_tokens": min(8192, max(128, int(sampling.get("max_new_tokens") or 2048))),
        "top_p": min(1.0, max(0.01, float(sampling.get("top_p") or 0.95))),
        "temperature": min(2.0, max(0.01, float(sampling.get("temperature") or 0.9))),
    }
    if payload.seed is not None:
        torch.manual_seed(int(payload.seed))
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(int(payload.seed))

    try:
        wavs, sample_rate = get_model().generate_voice_clone(
            text=clean_text(payload.text),
            language=language,
            ref_audio=reference_audio,
            ref_text=reference_text or None,
            x_vector_only_mode=not bool(reference_text),
            non_streaming_mode=True,
            **generation_options,
        )
        if not wavs:
            raise RuntimeError("Qwen3-TTS Base returned no waveform.")
        encoded_audio = encode_output_audio(wavs[0], sample_rate)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Qwen3-TTS Base generation failed: {exc}") from exc
    finally:
        if not payload.keep_model_loaded:
            unload_model()

    reference_mode = "audio_and_transcript" if reference_text else "speaker_embedding_only"
    return {
        "audio_base64": encoded_audio,
        "sample_rate": int(sample_rate),
        "model_id": MODEL_ID,
        "model_revision": MODEL_REVISION,
        "provider_version": PROVIDER_VERSION,
        "engine": "qwen3-tts-base-dialogue",
        "emotion_transport": "reference_style_only",
        "emotion_profile": "qwen3-base-reference-style-v1",
        "reference_mode": reference_mode,
        "reference_text_used": bool(reference_text),
        "generation_options": {
            "language": language,
            "seed": payload.seed,
            **generation_options,
        },
    }


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT)

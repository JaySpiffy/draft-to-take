"""Managed CosyVoice3 production-dialogue worker for Draft to Take.

The worker implements ``draft-dialogue-v1`` and stays isolated from the
IndexTTS2 backend dependency stack. It accepts prepared reference voices and
translates authored Draft to Take emotion controls into CosyVoice instructions.
"""

from __future__ import annotations

import base64
import binascii
import gc
import io
import os
import random
import tempfile
import threading
import time
from pathlib import Path
from typing import Any, Optional

import numpy as np
import soundfile as sf
import torch
import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, model_validator


PROTOCOL = "draft-dialogue-v1"
PROVIDER_VERSION = "1.0"
EMOTION_PROFILE_ID = "cosyvoice3-instruction-v1"
VECTOR_TRANSLATION_PROFILE = "draft-vector-to-cosy-instruction-v1"
MODEL_ID = os.getenv("COSY_DIALOGUE_MODEL_ID", "FunAudioLLM/Fun-CosyVoice3-0.5B-2512")
MODEL_REVISION = os.getenv(
    "COSY_DIALOGUE_MODEL_REVISION",
    "29e01c4e8d000f4bcd70751be16fa94bf3d85a18",
)
SOURCE_REVISION = os.getenv(
    "COSY_DIALOGUE_SOURCE_REVISION",
    "074ca6dc9e80a2f424f1f74b48bdd7d3fea531cc",
)
HOST = os.getenv("COSY_DIALOGUE_HOST", "0.0.0.0")
PORT = int(os.getenv("COSY_DIALOGUE_PORT", "8065"))
DEVICE = os.getenv("COSY_DIALOGUE_DEVICE", "auto")
MAX_REFERENCE_BYTES = 50 * 1024 * 1024
MODEL_DOWNLOAD_SIZE_BYTES = int(os.getenv("COSY_DIALOGUE_DOWNLOAD_SIZE_BYTES", "9747516745"))
MODEL_STORAGE_LOCATION = os.getenv(
    "COSY_DIALOGUE_STORAGE_LOCATION",
    "shared/models/checkpoints/hf_cache",
)
REQUIRED_MODEL_FILES = (
    "cosyvoice3.yaml",
    "flow.pt",
    "hift.pt",
    "llm.pt",
    "speech_tokenizer_v3.onnx",
    "CosyVoice-BlankEN/model.safetensors",
)
EMOTION_LABELS = (
    "happy",
    "angry",
    "sad",
    "afraid",
    "disgusted",
    "melancholic",
    "surprised",
    "calm",
)
CAPABILITIES = (
    "reference_audio",
    "english_dialogue",
    "voice_cloning",
    "emotion_vectors",
    "emotion_vector_translation",
    "emotion_text",
    "seed",
    "delivery_rate_postprocess",
    "provenance",
)


def bool_env(name: str, default: bool) -> bool:
    raw_value = os.getenv(name)
    if raw_value is None:
        return default
    return raw_value.strip().lower() not in {"0", "false", "no", "off"}


AUTO_DOWNLOAD = bool_env("COSY_DIALOGUE_AUTO_DOWNLOAD", True)
DOWNLOAD_ON_START = bool_env("COSY_DIALOGUE_DOWNLOAD_ON_START", False)

app = FastAPI(title="Draft to Take CosyVoice3 Dialogue")
_model = None
_model_source = ""
_loaded_at: Optional[float] = None
_model_lock = threading.Lock()
_generation_lock = threading.Lock()
_download_lock = threading.Lock()
_download_thread: Optional[threading.Thread] = None
_download_cancel_event = threading.Event()
_download_state: dict[str, Any] = {
    "status": "idle",
    "model_id": MODEL_ID,
    "model_revision": MODEL_REVISION,
    "auto_download": AUTO_DOWNLOAD,
    "download_on_start": DOWNLOAD_ON_START,
    "download_size_bytes": MODEL_DOWNLOAD_SIZE_BYTES,
    "storage_location": MODEL_STORAGE_LOCATION,
}
_load_thread: Optional[threading.Thread] = None
_load_state: dict[str, Any] = {"status": "idle"}


class GenerateRequest(BaseModel):
    protocol: str
    model_id: str
    text: str = Field(..., min_length=1, max_length=10000)
    authored_text: Optional[str] = Field(default=None, max_length=10000)
    speaker_filename: Optional[str] = Field(default=None, max_length=300)
    speaker_audio_base64: str = Field(..., min_length=1, max_length=70 * 1024 * 1024)
    production_language: str = Field(default="en", min_length=1, max_length=40)
    emotion_control_method: str = Field(default="from_speaker", max_length=40)
    emotion_weight: float = Field(default=1.0, ge=0.0, le=2.0)
    emotion_vectors: list[float] = Field(default_factory=list, max_length=8)
    emotion_text: Optional[str] = Field(default=None, max_length=2000)
    emotion_reference_audio_base64: Optional[str] = None
    seed: Optional[int] = Field(default=None, ge=0, le=2**32 - 1)
    sampling: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_contract(self):
        if self.protocol != PROTOCOL:
            raise ValueError(f"protocol must be {PROTOCOL}")
        if self.model_id != MODEL_ID:
            raise ValueError(f"model_id must be {MODEL_ID}")
        if self.production_language.strip().lower() not in {"en", "english"}:
            raise ValueError("This Draft to Take adapter is currently validated for English dialogue only.")
        if self.emotion_control_method not in {"from_speaker", "from_vectors", "from_text"}:
            raise ValueError("CosyVoice3 does not support this emotion-control method.")
        if self.emotion_reference_audio_base64:
            raise ValueError("CosyVoice3 does not support a separate emotion-reference recording.")
        if any(value < 0.0 or value > 0.5 for value in self.emotion_vectors):
            raise ValueError("emotion vector values must be between 0 and 0.5")
        if sum(abs(value) for value in self.emotion_vectors) > 1.5:
            raise ValueError("emotion vector values must total no more than 1.5")
        return self


def _clean_instruction_text(value: Any) -> str:
    return " ".join(str(value or "").replace("<|endofprompt|>", " ").split()).strip()


def build_delivery_instruction(payload: GenerateRequest) -> str:
    """Translate Draft to Take controls into one bounded CosyVoice instruction."""
    parts = [
        "You are a helpful voice actor.",
        "Preserve the speaker identity, accent, and vocal character from the reference audio.",
        "Speak the supplied dialogue clearly in English.",
    ]
    if payload.emotion_control_method == "from_text":
        emotion_text = _clean_instruction_text(payload.emotion_text)
        if emotion_text:
            parts.append(f"Performance direction: {emotion_text}.")
    elif payload.emotion_control_method == "from_vectors":
        weighted = []
        for label, value in zip(EMOTION_LABELS, payload.emotion_vectors):
            adjusted = float(value) * float(payload.emotion_weight)
            if adjusted > 0.01:
                weighted.append((adjusted, label))
        weighted.sort(reverse=True)
        if weighted:
            descriptors = []
            for value, label in weighted[:3]:
                intensity = "strongly" if value >= 0.35 else "clearly" if value >= 0.2 else "subtly"
                descriptors.append(f"{intensity} {label}")
            parts.append(f"Deliver the line sounding {', '.join(descriptors)}.")
        else:
            parts.append("Use a natural neutral delivery.")
    else:
        parts.append("Follow the reference voice's natural delivery without adding a strong new emotion.")
    return " ".join(parts) + "<|endofprompt|>"


def _set_download_state(status: str, **details: Any) -> None:
    global _download_state
    _download_state = {
        "status": status,
        "model_id": MODEL_ID,
        "model_revision": MODEL_REVISION,
        "auto_download": AUTO_DOWNLOAD,
        "download_on_start": DOWNLOAD_ON_START,
        "download_size_bytes": MODEL_DOWNLOAD_SIZE_BYTES,
        "storage_location": MODEL_STORAGE_LOCATION,
        **details,
    }


def _update_download_state(**details: Any) -> None:
    _download_state.update(details)


def _set_load_state(status: str, **details: Any) -> None:
    global _load_state
    _load_state = {"status": status, **details}


def _snapshot_download(local_files_only: bool) -> str:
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
        candidate = Path(_snapshot_download(local_files_only=True))
        if all((candidate / relative_path).is_file() for relative_path in REQUIRED_MODEL_FILES):
            return str(candidate)
        return ""
    except Exception:
        return ""


class DownloadCancelled(RuntimeError):
    pass


def _download_snapshot_with_progress() -> str:
    from huggingface_hub import HfApi, hf_hub_download

    token = os.getenv("HF_TOKEN") or os.getenv("HUGGING_FACE_HUB_TOKEN")
    api = HfApi(token=token)
    info = api.model_info(MODEL_ID, revision=MODEL_REVISION, files_metadata=True)
    files = [item for item in (info.siblings or []) if getattr(item, "rfilename", "")]
    total_files = len(files)
    metadata_total = sum(int(getattr(item, "size", 0) or 0) for item in files)
    total_bytes = metadata_total or MODEL_DOWNLOAD_SIZE_BYTES
    completed_bytes = 0
    _update_download_state(
        total_files=total_files,
        completed_files=0,
        total_bytes=total_bytes,
        downloaded_bytes=0,
        percent=0.0,
        detail="Preparing the pinned CosyVoice3 model download.",
    )
    for index, item in enumerate(files, start=1):
        if _download_cancel_event.is_set():
            raise DownloadCancelled("CosyVoice3 download cancelled. Partial files are kept for a later resume.")
        filename = str(item.rfilename)
        file_size = int(getattr(item, "size", 0) or 0)
        _update_download_state(
            current_file=filename,
            detail=f"Downloading {filename}. Cancel stops after the current file.",
        )
        hf_hub_download(
            repo_id=MODEL_ID,
            filename=filename,
            revision=str(info.sha or MODEL_REVISION),
            token=token,
        )
        completed_bytes += file_size
        _update_download_state(
            completed_files=index,
            downloaded_bytes=completed_bytes,
            percent=round(index / max(total_files, 1) * 100, 1),
        )
    cached_path = _cached_model_path()
    if not cached_path:
        raise RuntimeError("CosyVoice3 download finished but required model files are still missing.")
    return cached_path


def download_model_sync() -> None:
    with _download_lock:
        cached_path = _cached_model_path()
        if cached_path:
            _set_download_state("complete", path=cached_path, detail="CosyVoice3 is already cached.")
            return
        if not AUTO_DOWNLOAD:
            _set_download_state("skipped", detail="COSY_DIALOGUE_AUTO_DOWNLOAD is disabled.")
            return
        _download_cancel_event.clear()
        started_at = time.time()
        _set_download_state("downloading", started_at=started_at, detail="Starting CosyVoice3 download.")
        try:
            model_path = _download_snapshot_with_progress()
            _set_download_state(
                "complete",
                path=model_path,
                started_at=started_at,
                completed_at=time.time(),
                downloaded_bytes=MODEL_DOWNLOAD_SIZE_BYTES,
                total_bytes=MODEL_DOWNLOAD_SIZE_BYTES,
                percent=100.0,
                detail="CosyVoice3 is downloaded and verified.",
            )
        except DownloadCancelled as exc:
            _set_download_state(
                "cancelled",
                detail=str(exc),
                started_at=started_at,
                completed_at=time.time(),
            )
        except Exception as exc:
            _set_download_state("error", detail=str(exc), started_at=started_at, completed_at=time.time())


def maybe_start_background_download() -> None:
    global _download_thread
    cached_path = _cached_model_path()
    if cached_path:
        if _download_state.get("status") == "idle":
            _set_download_state("complete", path=cached_path, detail="CosyVoice3 is already cached.")
        return
    if not AUTO_DOWNLOAD:
        if _download_state.get("status") == "idle":
            _set_download_state("skipped", detail="COSY_DIALOGUE_AUTO_DOWNLOAD is disabled.")
        return
    if _download_thread and _download_thread.is_alive():
        return
    _download_thread = threading.Thread(target=download_model_sync, name="cosy-dialogue-download", daemon=True)
    _download_thread.start()


def cancel_background_download() -> dict[str, Any]:
    if not (_download_thread and _download_thread.is_alive()):
        return {"cancel_requested": False, "download": dict(_download_state)}
    _download_cancel_event.set()
    _update_download_state(
        status="cancelling",
        detail="Cancelling after the current model file finishes.",
    )
    return {"cancel_requested": True, "download": dict(_download_state)}


def ensure_model_available() -> str:
    cached_path = _cached_model_path()
    if cached_path:
        return cached_path
    if not AUTO_DOWNLOAD:
        raise HTTPException(status_code=503, detail="CosyVoice3 is not cached and automatic download is disabled.")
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
    global _model, _model_source, _loaded_at
    if _model is not None:
        return _model
    with _model_lock:
        if _model is not None:
            return _model
        try:
            from cosyvoice.cli.cosyvoice import AutoModel

            _model_source = ensure_model_available()
            use_fp16 = torch.cuda.is_available() and DEVICE.strip().lower() != "cpu"
            _model = AutoModel(model_dir=_model_source, fp16=use_fp16)
            _loaded_at = time.time()
            _set_load_state("loaded", started_at=_load_state.get("started_at"), completed_at=time.time())
            return _model
        except HTTPException:
            raise
        except Exception as exc:
            _set_load_state("error", detail=str(exc), completed_at=time.time())
            raise HTTPException(status_code=500, detail=f"Failed to load CosyVoice3: {exc}") from exc


def load_model_sync() -> None:
    started_at = time.time()
    _set_load_state("loading", started_at=started_at, detail="Loading CosyVoice3 into memory.")
    try:
        get_model()
    except Exception as exc:
        detail = getattr(exc, "detail", str(exc))
        _set_load_state("error", started_at=started_at, completed_at=time.time(), detail=str(detail))


def maybe_start_background_load() -> dict[str, Any]:
    global _load_thread
    if _model is not None:
        _set_load_state("loaded", completed_at=_loaded_at)
        return dict(_load_state)
    if _load_thread and _load_thread.is_alive():
        return dict(_load_state)
    _load_thread = threading.Thread(target=load_model_sync, name="cosy-dialogue-load", daemon=True)
    _load_thread.start()
    return dict(_load_state)


def unload_model() -> dict[str, Any]:
    global _model, _model_source, _loaded_at
    with _model_lock:
        was_loaded = _model is not None
        _model = None
        _model_source = ""
        _loaded_at = None
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    _set_load_state("idle", detail="CosyVoice3 is not loaded in accelerator memory.")
    return {"model_loaded": False, "unloaded": was_loaded}


def service_status() -> dict[str, Any]:
    if DOWNLOAD_ON_START:
        maybe_start_background_download()
    try:
        from cosyvoice.cli.cosyvoice import AutoModel  # noqa: F401

        available = True
        error = ""
    except Exception as exc:
        available = False
        error = str(exc)
    cached_path = _cached_model_path()
    if cached_path and _download_state.get("status") in {"idle", "cancelled", "error"}:
        _set_download_state(
            "complete",
            path=cached_path,
            percent=100.0,
            detail="CosyVoice3 is downloaded and verified.",
        )
    return {
        "available": available,
        "protocol": PROTOCOL,
        "provider_version": PROVIDER_VERSION,
        "model_loaded": _model is not None,
        "model_id": MODEL_ID,
        "model_revision": MODEL_REVISION,
        "source_revision": SOURCE_REVISION,
        "models": [{"id": MODEL_ID, "revision": MODEL_REVISION}],
        "capabilities": list(CAPABILITIES),
        "emotion_profile": EMOTION_PROFILE_ID,
        "vector_translation_profile": VECTOR_TRANSLATION_PROFILE,
        "device": "cuda" if torch.cuda.is_available() and DEVICE.strip().lower() != "cpu" else "cpu",
        "loaded_at": _loaded_at,
        "model_cached": bool(cached_path),
        "storage_location": cached_path or MODEL_STORAGE_LOCATION,
        "download_size_bytes": MODEL_DOWNLOAD_SIZE_BYTES,
        "download": dict(_download_state),
        "load": dict(_load_state),
        "error": error,
    }


def _decode_reference(encoded: str) -> bytes:
    try:
        raw = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=422, detail="speaker_audio_base64 is not valid base64.") from exc
    if not raw or len(raw) > MAX_REFERENCE_BYTES:
        raise HTTPException(status_code=422, detail="Reference audio must be a non-empty WAV no larger than 50 MB.")
    try:
        with sf.SoundFile(io.BytesIO(raw)) as audio:
            if audio.frames <= 0 or audio.samplerate < 8000 or audio.channels not in {1, 2}:
                raise ValueError("unsupported WAV")
    except Exception as exc:
        raise HTTPException(status_code=422, detail="Reference audio must be a readable WAV file.") from exc
    return raw


def _seed_everything(seed: Optional[int]) -> int:
    resolved = int(seed if seed is not None else random.SystemRandom().randrange(0, 2**32 - 1))
    random.seed(resolved)
    np.random.seed(resolved % (2**32 - 1))
    torch.manual_seed(resolved)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(resolved)
    return resolved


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
    return {"download": dict(_download_state)}


@app.post("/download/cancel")
def cancel_download():
    return cancel_background_download()


@app.post("/load")
def load():
    return {"load": maybe_start_background_load()}


@app.post("/unload")
def unload():
    return unload_model()


@app.post("/generate")
def generate(payload: GenerateRequest):
    reference_bytes = _decode_reference(payload.speaker_audio_base64)
    instruction = build_delivery_instruction(payload)
    seed = 0
    sample_rate = 0
    prompt_path = ""
    try:
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as prompt_file:
            prompt_file.write(reference_bytes)
            prompt_path = prompt_file.name
        with _generation_lock, torch.inference_mode():
            seed = _seed_everything(payload.seed)
            model = get_model()
            sample_rate = int(model.sample_rate)
            chunks = [
                item["tts_speech"].detach().cpu()
                for item in model.inference_instruct2(
                    payload.text,
                    instruction,
                    prompt_path,
                    stream=False,
                    speed=1.0,
                )
            ]
        if not chunks:
            raise RuntimeError("CosyVoice3 returned no waveform.")
        waveform = torch.cat(chunks, dim=1).squeeze(0).numpy()
        output = io.BytesIO()
        sf.write(output, waveform, sample_rate, format="WAV", subtype="PCM_16")
        audio_bytes = output.getvalue()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"CosyVoice3 generation failed: {exc}") from exc
    finally:
        if prompt_path:
            Path(prompt_path).unlink(missing_ok=True)

    return {
        "audio_base64": base64.b64encode(audio_bytes).decode("ascii"),
        "sample_rate": sample_rate,
        "model_id": MODEL_ID,
        "model_revision": MODEL_REVISION,
        "source_revision": SOURCE_REVISION,
        "provider_version": PROVIDER_VERSION,
        "seed": seed,
        "emotion_instruction": instruction.replace("<|endofprompt|>", ""),
        "emotion_control_method": payload.emotion_control_method,
        "emotion_transport": "natural_language_instruction",
        "emotion_profile": EMOTION_PROFILE_ID,
        "vector_translation_profile": (
            VECTOR_TRANSLATION_PROFILE
            if payload.emotion_control_method == "from_vectors"
            else ""
        ),
    }


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT)

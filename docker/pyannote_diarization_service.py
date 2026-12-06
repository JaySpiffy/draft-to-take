"""Optional isolated pyannote Community-1 diarization worker."""

from __future__ import annotations

import importlib.util
import os
import threading
import time
from pathlib import Path
from typing import Any, Optional

import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field


PROTOCOL = "draft-diarization-v1"
PROVIDER_VERSION = "1.0"
MODEL_ID = os.getenv(
    "PYANNOTE_DIARIZATION_MODEL_ID",
    "pyannote/speaker-diarization-community-1",
)
MODEL_REVISION = os.getenv(
    "PYANNOTE_DIARIZATION_MODEL_REVISION",
    "3533c8cf8e369892e6b79ff1bf80f7b0286a54ee",
)
MODEL_LICENSE = "CC-BY-4.0"
HOST = os.getenv("PYANNOTE_DIARIZATION_HOST", "0.0.0.0")
PORT = int(os.getenv("PYANNOTE_DIARIZATION_PORT", "8085"))
DEVICE = os.getenv("PYANNOTE_DIARIZATION_DEVICE", "auto")
SHARED_ROOT = Path(
    os.getenv(
        "PYANNOTE_DIARIZATION_SHARED_ROOT",
        "/app/shared/data/transcriptions",
    )
).resolve()

app = FastAPI(title="Draft to Take pyannote Community-1 Diarization")
_pipeline = None
_pipeline_device = ""
_loaded_at: Optional[float] = None
_load_lock = threading.Lock()


class DiarizeRequest(BaseModel):
    protocol: str = PROTOCOL
    source_audio_path: str = Field(..., min_length=1, max_length=4096)
    source_audio_hash: str = Field(..., min_length=64, max_length=64)
    num_speakers: Optional[int] = Field(default=None, ge=1, le=32)
    min_speakers: Optional[int] = Field(default=None, ge=1, le=32)
    max_speakers: Optional[int] = Field(default=None, ge=1, le=32)
    device: str = Field(default="auto", max_length=40)


def _token() -> Optional[str]:
    return os.getenv("HF_TOKEN") or os.getenv("HUGGING_FACE_HUB_TOKEN")


def _dependencies_available() -> bool:
    try:
        return bool(importlib.util.find_spec("pyannote.audio")) and bool(
            importlib.util.find_spec("torch")
        )
    except (ImportError, ModuleNotFoundError, ValueError):
        return False


def _cached_model_path() -> str:
    try:
        from huggingface_hub import snapshot_download

        return snapshot_download(
            repo_id=MODEL_ID,
            revision=MODEL_REVISION,
            token=_token(),
            local_files_only=True,
        )
    except Exception:
        return ""


def resolve_device(requested: str = "auto") -> str:
    import torch

    normalized = str(requested or DEVICE or "auto").strip().lower()
    if normalized in {"", "auto"}:
        normalized = str(DEVICE or "auto").strip().lower()
    if normalized in {"", "auto"}:
        return "cuda:0" if torch.cuda.is_available() else "cpu"
    if normalized == "cuda":
        return "cuda:0"
    if normalized.startswith("cuda") and not torch.cuda.is_available():
        raise RuntimeError("CUDA was requested, but the pyannote worker cannot see an NVIDIA GPU.")
    return normalized


def service_status() -> dict[str, Any]:
    dependencies = _dependencies_available()
    cached_path = _cached_model_path() if dependencies else ""
    access_ready = bool(_token() or cached_path)
    return {
        "status": "ok",
        "protocol": PROTOCOL,
        "provider_version": PROVIDER_VERSION,
        "available": bool(dependencies and access_ready),
        "dependencies_available": dependencies,
        "access_ready": access_ready,
        "access_requirement": "Accept the Community-1 conditions on Hugging Face and provide HF_TOKEN once.",
        "model_cached": bool(cached_path),
        "model_loaded": _pipeline is not None,
        "loaded_at": _loaded_at,
        "runtime_device": _pipeline_device,
        "model_id": MODEL_ID,
        "model_revision": MODEL_REVISION,
        "model_license": MODEL_LICENSE,
        "gated": True,
        "speaker_confidence_available": False,
        "identity_verification": False,
        "capabilities": [
            "speaker_diarization",
            "speaker_count_estimation",
            "overlapped_speech",
            "exclusive_diarization",
            "offline_inference_after_download",
        ],
    }


def _download_model() -> str:
    from huggingface_hub import snapshot_download

    token = _token()
    if not token and not _cached_model_path():
        raise RuntimeError(
            "Community-1 is gated. Accept its Hugging Face access conditions and set HF_TOKEN before first use."
        )
    return snapshot_download(
        repo_id=MODEL_ID,
        revision=MODEL_REVISION,
        token=token,
        local_files_only=not bool(token),
    )


def get_pipeline(requested_device: str = "auto"):
    global _pipeline, _pipeline_device, _loaded_at
    resolved_device = resolve_device(requested_device)
    with _load_lock:
        if _pipeline is not None and _pipeline_device == resolved_device:
            return _pipeline
        from pyannote.audio import Pipeline
        import torch

        model_path = _download_model()
        pipeline = Pipeline.from_pretrained(model_path, token=_token())
        if pipeline is None:
            raise RuntimeError(
                "Community-1 could not be loaded. Confirm that the Hugging Face model conditions were accepted."
            )
        pipeline.to(torch.device(resolved_device))
        _pipeline = pipeline
        _pipeline_device = resolved_device
        _loaded_at = time.time()
        return _pipeline


def resolve_source_path(raw_path: str) -> Path:
    candidate = Path(raw_path)
    if not candidate.is_absolute():
        candidate = Path("/app") / candidate
    candidate = candidate.resolve()
    try:
        candidate.relative_to(SHARED_ROOT)
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail="Diarization source must be inside the mounted transcription-job directory.",
        ) from exc
    if not candidate.is_file():
        raise HTTPException(status_code=404, detail="The diarization source audio was not found.")
    return candidate


def exclusive_turns(output: Any) -> list[dict[str, Any]]:
    annotation = getattr(output, "exclusive_speaker_diarization", None)
    if annotation is None:
        raise RuntimeError("Community-1 did not return exclusive speaker diarization.")
    turns: list[dict[str, Any]] = []
    if hasattr(annotation, "itertracks"):
        iterator = annotation.itertracks(yield_label=True)
        for turn, _track, speaker in iterator:
            turns.append(
                {
                    "start": round(float(turn.start), 4),
                    "end": round(float(turn.end), 4),
                    "speaker": str(speaker),
                }
            )
    else:
        for turn, speaker in annotation:
            turns.append(
                {
                    "start": round(float(turn.start), 4),
                    "end": round(float(turn.end), 4),
                    "speaker": str(speaker),
                }
            )
    return turns


@app.get("/health")
def health() -> dict[str, Any]:
    return service_status()


@app.post("/diarize")
def diarize(request: DiarizeRequest) -> dict[str, Any]:
    if request.protocol != PROTOCOL:
        raise HTTPException(status_code=400, detail="Unsupported diarization protocol.")
    if request.min_speakers and request.max_speakers and request.min_speakers > request.max_speakers:
        raise HTTPException(status_code=400, detail="min_speakers cannot exceed max_speakers.")
    source_path = resolve_source_path(request.source_audio_path)
    try:
        pipeline = get_pipeline(request.device)
        options = {}
        if request.num_speakers:
            options["num_speakers"] = request.num_speakers
        else:
            if request.min_speakers:
                options["min_speakers"] = request.min_speakers
            if request.max_speakers:
                options["max_speakers"] = request.max_speakers
        output = pipeline(str(source_path), **options)
        turns = exclusive_turns(output)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return {
        "protocol": PROTOCOL,
        "provider_version": PROVIDER_VERSION,
        "model_id": MODEL_ID,
        "model_revision": MODEL_REVISION,
        "model_license": MODEL_LICENSE,
        "source_audio_hash": request.source_audio_hash,
        "runtime_device": _pipeline_device,
        "speaker_confidence_available": False,
        "identity_verification": False,
        "turns": turns,
    }


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT)

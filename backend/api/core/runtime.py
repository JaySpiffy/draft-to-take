"""
Lazy TTS runtime management for the Docker-first backend.
"""

from __future__ import annotations

import gc
import logging
import os
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict

import torch
from fastapi import FastAPI

from ..config import settings
from ..exceptions import TTSError, ValidationError
from .vram_guard import cuda_target_requested, get_cuda_vram_snapshot, wait_for_cuda_vram

logger = logging.getLogger(__name__)


def resolve_model_dir() -> str:
    """Resolve the model directory relative to the project root."""
    project_root = Path(__file__).resolve().parents[3]
    model_dir = Path(settings.model_path) if settings.model_path else project_root / "shared" / "models" / "checkpoints"

    if not model_dir.is_absolute():
        model_dir = (project_root / model_dir).resolve()

    return str(model_dir)


def build_runtime_args(verbose: bool = False):
    """Build the runtime arguments used to initialize the TTS model."""

    class RuntimeArgs:
        def __init__(self):
            self.verbose = verbose
            self.model_dir = resolve_model_dir()
            self.device = settings.resolve_device()
            self.fp16 = settings.resolve_fp16(self.device)
            self.deepspeed = settings.use_deepspeed
            self.cuda_kernel = settings.use_cuda_kernel

    return RuntimeArgs()


def initialize_app_runtime_state(app: FastAPI) -> None:
    """Initialize non-TTS services and mark the TTS runtime as idle."""
    from ..services import (
        AudioProcessingService,
        ConversationService,
        EmotionService,
        FileService,
        ScriptAssistantService,
        SfxAssetService,
        SpeakerService,
        TimelineService,
    )

    app.state.cmd_args = build_runtime_args()
    app.state.tts_runtime_lock = threading.Lock()
    app.state.tts_runtime_load_thread = None
    app.state.tts_runtime_load_state = {
        "status": "idle",
        "detail": "IndexTTS2 is not loaded in accelerator memory.",
    }
    app.state.tts_lazy_loading_enabled = not settings.tts_load_on_startup
    app.state.speaker_service = SpeakerService()
    app.state.audio_processing_service = AudioProcessingService()
    app.state.file_service = FileService()
    app.state.emotion_service = EmotionService()
    script_assistant_service = ScriptAssistantService()
    sfx_asset_service = SfxAssetService()
    script_assistant_service.set_vram_pressure_callbacks(
        [
            lambda snapshot, reason: _unload_sfx_for_vram_pressure(app, reason, snapshot),
            lambda snapshot, reason: _unload_tts_for_vram_pressure(app, reason, snapshot),
        ]
    )
    sfx_asset_service.set_vram_pressure_callbacks(
        [
            lambda snapshot, reason: _unload_backend_models_for_sfx_pressure(app, reason, snapshot),
        ]
    )
    app.state.script_assistant_service = script_assistant_service
    app.state.sfx_asset_service = sfx_asset_service
    app.state.conversation_service = ConversationService()
    app.state.timeline_service = TimelineService(
        tts_service=None,
        conversation_service=app.state.conversation_service,
        emotion_service=app.state.emotion_service,
    )
    reset_tts_runtime_state(app)


def reset_tts_runtime_state(app: FastAPI) -> None:
    """Clear all TTS-dependent runtime references."""
    from ..services import TimelineService

    conversation_service = getattr(app.state, "conversation_service", None)
    if conversation_service is not None:
        conversation_service.conversation_manager = None

    emotion_service = getattr(app.state, "emotion_service", None)

    app.state.tts = None
    app.state.tts_core = None
    app.state.tts_core_api = None
    app.state.tts_service = None
    app.state.conversation_manager = None
    app.state.timeline_service = TimelineService(
        tts_service=None,
        conversation_service=conversation_service,
        emotion_service=emotion_service,
    )
    app.state.model_loaded = False
    app.state.tts_vram_guard = None


def _unload_sfx_for_vram_pressure(app: FastAPI, reason: str, snapshot: Dict[str, Any]) -> Dict[str, Any]:
    """Best-effort SFX/ambience/music sidecar eviction when another model needs VRAM."""
    sfx_asset_service = getattr(app.state, "sfx_asset_service", None)
    if sfx_asset_service is None or not hasattr(sfx_asset_service, "unload_model"):
        return {
            "status": "no-sfx-service",
            "reason": reason,
            "free_mb_before": snapshot.get("free_mb"),
        }

    try:
        result = sfx_asset_service.unload_model(timeout=min(float(settings.sfx_service_timeout or 10.0), 10.0))
        return {
            "status": "sfx-eviction",
            "reason": reason,
            "free_mb_before": snapshot.get("free_mb"),
            "unloaded": bool(result.get("unloaded", False)),
            "details": result,
        }
    except Exception as exc:
        logger.warning("Failed to unload sound-design sidecar before %s: %s", reason, exc)
        return {
            "status": "sfx-eviction-error",
            "reason": reason,
            "free_mb_before": snapshot.get("free_mb"),
            "error": str(exc),
        }


def get_active_tts_generation_counts(app: FastAPI) -> Dict[str, int]:
    """Return active dialogue-generation counts without failing unload decisions."""
    conversation_service = getattr(app.state, "conversation_service", None)
    if conversation_service is None or not hasattr(conversation_service, "active_generation_counts"):
        return {}
    try:
        counts = conversation_service.active_generation_counts()
        return counts if isinstance(counts, dict) else {}
    except Exception as exc:
        logger.debug("Could not inspect active TTS generation counts: %s", exc)
        return {}


def get_active_tts_generation_count(app: FastAPI) -> int:
    """Count active TTS jobs that make runtime unload unsafe."""
    counts = get_active_tts_generation_counts(app)
    return int(counts.get("running_conversations", 0)) + int(counts.get("running_regenerations", 0))


def _unload_tts_for_vram_pressure(app: FastAPI, reason: str, snapshot: Dict[str, Any]) -> Dict[str, Any]:
    """Release an idle TTS runtime before another local accelerator model loads."""
    active_counts = get_active_tts_generation_counts(app)
    active_tts_jobs = int(active_counts.get("running_conversations", 0)) + int(active_counts.get("running_regenerations", 0))
    if active_tts_jobs > 0:
        return {
            "status": "tts-eviction-blocked",
            "reason": reason,
            "free_mb_before": snapshot.get("free_mb"),
            "active_generation_count": active_tts_jobs,
            "active_counts": active_counts,
        }

    if not bool(getattr(app.state, "model_loaded", False)):
        return {
            "status": "tts-not-loaded",
            "reason": reason,
            "free_mb_before": snapshot.get("free_mb"),
        }

    try:
        unloaded = release_tts_runtime(app, reason=reason)
        return {
            "status": "tts-eviction",
            "reason": reason,
            "free_mb_before": snapshot.get("free_mb"),
            "unloaded": unloaded,
        }
    except Exception as exc:
        logger.warning("Failed to unload TTS runtime before %s: %s", reason, exc)
        return {
            "status": "tts-eviction-error",
            "reason": reason,
            "free_mb_before": snapshot.get("free_mb"),
            "error": str(exc),
        }


def _unload_backend_models_for_sfx_pressure(app: FastAPI, reason: str, snapshot: Dict[str, Any]) -> Dict[str, Any]:
    """Best-effort backend model eviction before the sound-design sidecar loads."""
    events: list[Dict[str, Any]] = []
    script_assistant_service = getattr(app.state, "script_assistant_service", None)
    if script_assistant_service is not None and hasattr(script_assistant_service, "unload_idle_local_models"):
        try:
            llm_result = script_assistant_service.unload_idle_local_models(reason=reason)
            events.append(
                {
                    "status": "idle-llm-eviction",
                    "reason": reason,
                    "unloaded_count": len(llm_result.get("unloaded") or []),
                    "blocked_count": len(llm_result.get("blocked") or []),
                    "skipped_count": len(llm_result.get("skipped") or []),
                    "details": llm_result,
                }
            )
        except Exception as exc:
            logger.warning("Failed to unload idle script models before %s: %s", reason, exc)
            events.append({"status": "idle-llm-eviction-error", "reason": reason, "error": str(exc)})
    else:
        events.append({"status": "no-script-assistant-service", "reason": reason})

    events.append(_unload_tts_for_vram_pressure(app, reason, snapshot))

    return {
        "status": "backend-model-eviction",
        "reason": reason,
        "free_mb_before": snapshot.get("free_mb"),
        "events": events,
    }


def _prepare_vram_for_tts_load(app: FastAPI, cmd_args: Any) -> Dict[str, Any]:
    """Make room for IndexTTS2 before it allocates CUDA memory."""
    if not cuda_target_requested(getattr(cmd_args, "device", None)):
        return {
            "guarded": False,
            "ready": True,
            "status": "non-cuda-target",
        }

    required_mb = max(0, int(settings.vram_guard_tts_min_free_mb or 0))

    def _on_pressure(snapshot: Dict[str, Any]) -> Dict[str, Any]:
        script_assistant_service = getattr(app.state, "script_assistant_service", None)
        if script_assistant_service is None or not hasattr(script_assistant_service, "unload_idle_local_models"):
            result = {
                "status": "no-script-assistant-service",
                "unloaded": [],
                "blocked": [],
                "skipped": [],
            }
        else:
            result = script_assistant_service.unload_idle_local_models(reason="before-tts-load")
        sfx_result = _unload_sfx_for_vram_pressure(app, "before-tts-load", snapshot)
        return {
            "status": "model-eviction",
            "free_mb_before": snapshot.get("free_mb"),
            "unloaded_count": len(result.get("unloaded") or []),
            "blocked_count": len(result.get("blocked") or []),
            "skipped_count": len(result.get("skipped") or []),
            "details": result,
            "external_events": [sfx_result],
        }

    readiness = wait_for_cuda_vram(
        min_free_mb=required_mb,
        reason="IndexTTS2 runtime load",
        on_pressure=_on_pressure,
    )
    if not readiness.get("ready", True):
        raise TTSError(
            "Not enough free GPU VRAM to load IndexTTS2. "
            "Draft to Take unloaded idle app-managed script models where it safely could; "
            "active or manually loaded models are still using VRAM.",
            details={
                "required_free_mb": required_mb,
                "vram_guard": readiness,
            },
        )
    return readiness


def ensure_tts_runtime(app: FastAPI):
    """Load the heavy TTS runtime on first use."""
    if getattr(app.state, "model_loaded", False) and getattr(app.state, "tts", None) is not None:
        return app.state.tts

    lock = getattr(app.state, "tts_runtime_lock", None)
    if lock is None:
        lock = threading.Lock()
        app.state.tts_runtime_lock = lock

    with lock:
        if getattr(app.state, "model_loaded", False) and getattr(app.state, "tts", None) is not None:
            return app.state.tts

        from backend.indextts.infer_v2 import IndexTTS2
        from ..services import ConversationService, EmotionService, TTSService, TimelineService
        from .conversation_manager import ConversationManager
        from .tts_core import TTSCore

        cmd_args = getattr(app.state, "cmd_args", None) or build_runtime_args()
        logger.info(
            "Lazy-loading TTS runtime: model_dir=%s resolved_device=%s fp16=%s deepspeed=%s cuda_kernel=%s",
            cmd_args.model_dir,
            cmd_args.device or "auto",
            cmd_args.fp16,
            cmd_args.deepspeed,
            cmd_args.cuda_kernel,
        )
        vram_guard_result = _prepare_vram_for_tts_load(app, cmd_args)
        if vram_guard_result.get("guarded"):
            logger.info(
                "VRAM guard cleared IndexTTS2 load: free=%sMB required=%sMB waited=%ss",
                (vram_guard_result.get("snapshot") or {}).get("free_mb"),
                vram_guard_result.get("min_free_mb"),
                vram_guard_result.get("waited_seconds"),
            )

        try:
            tts = IndexTTS2(
                model_dir=cmd_args.model_dir,
                cfg_path=os.path.join(cmd_args.model_dir, "config.yaml"),
                use_fp16=cmd_args.fp16,
                device=cmd_args.device,
                use_deepspeed=cmd_args.deepspeed,
                use_cuda_kernel=cmd_args.cuda_kernel,
            )

            class TTSCoreWrapper:
                def __init__(self, tts_instance):
                    self.tts = tts_instance

                @property
                def tts_core(self):
                    return self.tts

            conversation_manager = ConversationManager(
                tts_core=TTSCoreWrapper(tts),
                cmd_args=cmd_args,
            )
            emotion_service = getattr(app.state, "emotion_service", None) or EmotionService()
            tts_service = TTSService(tts_core=tts, cmd_args=cmd_args)
            conversation_service = getattr(app.state, "conversation_service", None)
            if conversation_service is None:
                conversation_service = ConversationService(conversation_manager=conversation_manager)
            else:
                conversation_service.conversation_manager = conversation_manager
            timeline_service = TimelineService(
                tts_service=tts_service,
                conversation_service=conversation_service,
                emotion_service=emotion_service,
            )

            app.state.tts = tts
            app.state.tts_core = tts
            app.state.tts_core_api = TTSCore(tts, cmd_args)
            app.state.cmd_args = cmd_args
            app.state.emotion_service = emotion_service
            app.state.tts_service = tts_service
            app.state.conversation_manager = conversation_manager
            app.state.conversation_service = conversation_service
            app.state.timeline_service = timeline_service
            app.state.model_loaded = True
            app.state.tts_loaded_at = datetime.now(timezone.utc).isoformat()
            app.state.tts_vram_guard = vram_guard_result
            logger.info("TTS runtime loaded lazily on %s", app.state.tts_loaded_at)
            return tts
        except Exception as exc:
            reset_tts_runtime_state(app)
            raise TTSError(f"Failed to load the TTS runtime on demand: {exc}")


def request_tts_runtime_load(app: FastAPI) -> Dict[str, Any]:
    """Start a manual IndexTTS2 load without blocking the API request."""
    if getattr(app.state, "model_loaded", False) and getattr(app.state, "tts", None) is not None:
        app.state.tts_runtime_load_state = {
            "status": "loaded",
            "completed_at": getattr(app.state, "tts_loaded_at", None),
        }
        return dict(app.state.tts_runtime_load_state)

    existing = getattr(app.state, "tts_runtime_load_thread", None)
    if existing is not None and existing.is_alive():
        return dict(getattr(app.state, "tts_runtime_load_state", {"status": "loading"}))

    started_at = datetime.now(timezone.utc).isoformat()
    app.state.tts_runtime_load_state = {
        "status": "loading",
        "started_at": started_at,
        "detail": "Loading IndexTTS2 into accelerator memory.",
    }

    def load_runtime() -> None:
        try:
            ensure_tts_runtime(app)
            app.state.tts_runtime_load_state = {
                "status": "loaded",
                "started_at": started_at,
                "completed_at": getattr(app.state, "tts_loaded_at", None),
            }
        except Exception as exc:
            app.state.tts_runtime_load_state = {
                "status": "error",
                "started_at": started_at,
                "completed_at": datetime.now(timezone.utc).isoformat(),
                "detail": str(exc),
            }

    thread = threading.Thread(target=load_runtime, name="indextts2-manual-load", daemon=True)
    app.state.tts_runtime_load_thread = thread
    thread.start()
    return dict(app.state.tts_runtime_load_state)


def release_tts_runtime(app: FastAPI, reason: str = "manual") -> bool:
    """Unload the TTS runtime and release cached accelerator memory."""
    lock = getattr(app.state, "tts_runtime_lock", None)
    if lock is None:
        lock = threading.Lock()
        app.state.tts_runtime_lock = lock

    with lock:
        active_counts = get_active_tts_generation_counts(app)
        active_tts_jobs = int(active_counts.get("running_conversations", 0)) + int(active_counts.get("running_regenerations", 0))
        if active_tts_jobs > 0:
            raise ValidationError(
                "Cannot unload the TTS runtime while dialogue generation is active.",
                details={
                    "reason": reason,
                    "active_generation_count": active_tts_jobs,
                    "active_counts": active_counts,
                },
            )

        tts = getattr(app.state, "tts", None)
        was_loaded = bool(getattr(app.state, "model_loaded", False) and tts is not None)
        if tts is not None:
            try:
                if hasattr(tts, "release_unused_memory"):
                    tts.release_unused_memory(clear_prompt_cache=True)
            except Exception as exc:
                logger.warning("Failed to release TTS prompt cache before unload: %s", exc)

        reset_tts_runtime_state(app)
        tts = None

        for flush_index in range(3):
            gc.collect()
            try:
                if torch.cuda.is_available():
                    torch.cuda.synchronize()
                    torch.cuda.empty_cache()
                    if hasattr(torch.cuda, "ipc_collect"):
                        torch.cuda.ipc_collect()
                elif hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
                    torch.mps.empty_cache()
            except Exception as exc:
                logger.warning("Failed to flush accelerator cache during TTS unload: %s", exc)
                break
            if flush_index < 2:
                time.sleep(0.15)

        app.state.tts_unloaded_at = datetime.now(timezone.utc).isoformat()
        app.state.tts_runtime_load_state = {
            "status": "idle",
            "detail": "IndexTTS2 is not loaded in accelerator memory.",
        }
        logger.info("TTS runtime unloaded (%s) at %s", reason, app.state.tts_unloaded_at)
        return was_loaded


def get_tts_runtime_snapshot(app: FastAPI) -> Dict[str, Any]:
    """Return a lightweight runtime snapshot for health and manual control."""
    tts = getattr(app.state, "tts", None)
    runtime_device = str(getattr(tts, "device", "")) if tts is not None else None
    using_gpu = bool(runtime_device and (runtime_device.startswith("cuda") or runtime_device in {"xpu", "mps"}))
    gpu_available = False

    try:
        gpu_available = bool(
            torch.cuda.is_available()
            or (
                hasattr(torch, "xpu")
                and hasattr(torch.xpu, "is_available")
                and torch.xpu.is_available()
            )
            or (
                hasattr(torch.backends, "mps")
                and torch.backends.mps.is_available()
            )
        )
    except Exception:
        gpu_available = False

    load_state = dict(getattr(app.state, "tts_runtime_load_state", {"status": "idle"}))
    if getattr(app.state, "model_loaded", False):
        load_state = {
            "status": "loaded",
            "completed_at": getattr(app.state, "tts_loaded_at", None),
        }
    return {
        "model_loaded": bool(getattr(app.state, "model_loaded", False)),
        "lazy_loading_enabled": bool(getattr(app.state, "tts_lazy_loading_enabled", False)),
        "requested_device": settings.resolve_device() or "auto",
        "runtime_device": runtime_device,
        "using_gpu": using_gpu,
        "gpu_available": gpu_available,
        "using_deepspeed": bool(getattr(tts, "use_deepspeed", False)),
        "loaded_at": getattr(app.state, "tts_loaded_at", None),
        "unloaded_at": getattr(app.state, "tts_unloaded_at", None),
        "vram": get_cuda_vram_snapshot(),
        "vram_guard": getattr(app.state, "tts_vram_guard", None),
        "load": load_state,
    }

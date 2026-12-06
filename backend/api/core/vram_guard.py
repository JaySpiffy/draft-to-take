"""
Shared CUDA VRAM guard for model load coordination.
"""

from __future__ import annotations

import logging
import time
from typing import Any, Callable, Dict, List, Optional

from ..config import settings

logger = logging.getLogger(__name__)

BYTES_PER_MIB = 1024 * 1024


def cuda_target_requested(resolved_device: Optional[str]) -> bool:
    """Return whether a model load intends to use CUDA VRAM."""
    if not settings.use_gpu:
        return False
    requested = str(resolved_device or "auto").strip().lower()
    return requested in {"", "auto", "gpu", "cuda"} or requested.startswith("cuda:")


def get_cuda_vram_snapshot() -> Dict[str, Any]:
    """Return a lightweight CUDA memory snapshot without forcing CUDA startup."""
    try:
        import torch

        if not torch.cuda.is_available():
            return {"available": False, "device": "", "free_mb": None, "total_mb": None}

        device_index = torch.cuda.current_device()
        free_bytes, total_bytes = torch.cuda.mem_get_info(device_index)
        device_name = torch.cuda.get_device_name(device_index)
        return {
            "available": True,
            "device": f"cuda:{device_index}",
            "device_name": device_name,
            "free_mb": round(free_bytes / BYTES_PER_MIB, 1),
            "total_mb": round(total_bytes / BYTES_PER_MIB, 1),
        }
    except Exception as exc:
        logger.debug("Could not inspect CUDA VRAM: %s", exc)
        return {
            "available": False,
            "device": "",
            "free_mb": None,
            "total_mb": None,
            "error": str(exc),
        }


def _coerce_positive_float(value: Any, fallback: float) -> float:
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        numeric = fallback
    return max(0.0, numeric)


def _free_mb(snapshot: Dict[str, Any]) -> float:
    try:
        return float(snapshot.get("free_mb") or 0.0)
    except (TypeError, ValueError):
        return 0.0


def _append_callback_events(events: List[Dict[str, Any]], callback_result: Any) -> None:
    if callback_result is None:
        return
    if isinstance(callback_result, list):
        events.extend(item for item in callback_result if isinstance(item, dict))
        return
    if isinstance(callback_result, dict):
        events.append(callback_result)


def wait_for_cuda_vram(
    *,
    min_free_mb: float,
    reason: str,
    timeout_seconds: Optional[float] = None,
    poll_seconds: Optional[float] = None,
    on_pressure: Optional[Callable[[Dict[str, Any]], Any]] = None,
) -> Dict[str, Any]:
    """
    Wait until CUDA has at least ``min_free_mb`` free, optionally evicting idle models.

    The guard is intentionally best-effort: if CUDA cannot be inspected, it does
    not block CPU-only or unsupported environments.
    """
    threshold_mb = _coerce_positive_float(min_free_mb, 0.0)
    if not settings.vram_guard_enabled or threshold_mb <= 0:
        return {
            "guarded": False,
            "ready": True,
            "reason": reason,
            "min_free_mb": threshold_mb,
            "status": "disabled",
        }

    timeout = _coerce_positive_float(
        timeout_seconds if timeout_seconds is not None else settings.vram_guard_wait_timeout_seconds,
        settings.vram_guard_wait_timeout_seconds,
    )
    poll_interval = max(
        0.1,
        _coerce_positive_float(
            poll_seconds if poll_seconds is not None else settings.vram_guard_poll_seconds,
            settings.vram_guard_poll_seconds,
        ),
    )
    started_at = time.monotonic()
    events: List[Dict[str, Any]] = []
    snapshot = get_cuda_vram_snapshot()

    if not snapshot.get("available"):
        return {
            "guarded": False,
            "ready": True,
            "reason": reason,
            "min_free_mb": threshold_mb,
            "status": "cuda-unavailable",
            "snapshot": snapshot,
        }

    while _free_mb(snapshot) < threshold_mb:
        if on_pressure is not None:
            try:
                _append_callback_events(events, on_pressure(snapshot))
            except Exception as exc:
                logger.warning("VRAM pressure callback failed before %s: %s", reason, exc)
                events.append({"status": "callback-error", "error": str(exc)})
            snapshot = get_cuda_vram_snapshot()
            if not snapshot.get("available") or _free_mb(snapshot) >= threshold_mb:
                break

        elapsed = time.monotonic() - started_at
        if elapsed >= timeout:
            logger.warning(
                "Timed out waiting for CUDA VRAM before %s: free=%sMB required=%sMB",
                reason,
                snapshot.get("free_mb"),
                threshold_mb,
            )
            return {
                "guarded": True,
                "ready": False,
                "reason": reason,
                "min_free_mb": threshold_mb,
                "waited_seconds": round(elapsed, 3),
                "status": "timeout",
                "events": events,
                "snapshot": snapshot,
            }

        time.sleep(min(poll_interval, max(0.0, timeout - elapsed)))
        snapshot = get_cuda_vram_snapshot()
        if not snapshot.get("available"):
            break

    elapsed = time.monotonic() - started_at
    return {
        "guarded": True,
        "ready": True,
        "reason": reason,
        "min_free_mb": threshold_mb,
        "waited_seconds": round(elapsed, 3),
        "status": "ready",
        "events": events,
        "snapshot": snapshot,
    }

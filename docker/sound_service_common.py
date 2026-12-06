"""Shared helpers for isolated Draft to Take sound-generation workers."""

from __future__ import annotations

import hashlib
import json
import re
import time
import wave
from pathlib import Path
from typing import Any, Dict


def env_bool(name: str, default: bool) -> bool:
    import os

    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def clean_stem(value: str) -> str:
    stem = re.sub(r"[^A-Za-z0-9._-]+", "_", str(value or "sound")).strip("._-")
    return stem[:96] or "sound"


def unique_wav_path(directory: Path, stem: str, take_index: int) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    base = f"{clean_stem(stem)}_take_{max(1, int(take_index)):02d}"
    candidate = directory / f"{base}.wav"
    suffix = 2
    while candidate.exists():
        candidate = directory / f"{base}_{suffix}.wav"
        suffix += 1
    return candidate


def stable_seed(prompt: str, category: str, take_index: int) -> int:
    digest = hashlib.sha256(f"{category}|{prompt}|{take_index}".encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "big") & 0x7FFFFFFF


def to_mono_float_array(audio: Any) -> Any:
    import numpy as np

    if hasattr(audio, "detach"):
        audio = audio.detach().cpu().float().numpy()
    array = np.asarray(audio, dtype=np.float32)
    while array.ndim > 2 and array.shape[0] == 1:
        array = array[0]
    if array.ndim == 2:
        if array.shape[0] <= 8:
            array = array.mean(axis=0)
        else:
            array = array.mean(axis=1)
    return array.reshape(-1).astype(np.float32, copy=False)


def fit_audio_duration(audio: Any, duration: float, sample_rate: int, *, loop: bool = False) -> Any:
    import numpy as np

    array = to_mono_float_array(audio)
    target = max(1, int(round(max(0.1, float(duration)) * int(sample_rate))))
    if array.size >= target:
        result = array[:target].copy()
    elif loop and array.size:
        repeats = int(np.ceil(target / array.size))
        result = np.tile(array, repeats)[:target].copy()
    else:
        result = np.pad(array, (0, max(0, target - array.size)))[:target]
    fade = min(int(sample_rate * 0.02), result.size // 2)
    if fade > 1:
        result[:fade] *= np.linspace(0.0, 1.0, fade, dtype=np.float32)
        result[-fade:] *= np.linspace(1.0, 0.0, fade, dtype=np.float32)
    peak = float(np.max(np.abs(result))) if result.size else 0.0
    if peak > 1.0:
        result /= peak
    return np.clip(result, -1.0, 1.0)


def write_pcm16_wav(path: Path, audio: Any, sample_rate: int) -> None:
    import numpy as np

    samples = (to_mono_float_array(audio) * 32767.0).clip(-32768, 32767).astype("<i2")
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(int(sample_rate))
        handle.writeframes(samples.tobytes())


def write_asset_metadata(path: Path, metadata: Dict[str, Any]) -> Dict[str, Any]:
    payload = {
        **metadata,
        "created_at": metadata.get("created_at") or time.strftime("%Y-%m-%d %H:%M:%S"),
        "locked": bool(metadata.get("locked", False)),
    }
    path.with_suffix(f"{path.suffix}.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return payload

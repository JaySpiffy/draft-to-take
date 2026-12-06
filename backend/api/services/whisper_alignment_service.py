"""Lazy Whisper alignment for placing Script Canvas sound cues."""

import os
from pathlib import Path
from typing import Any, Dict, List, Optional


class WhisperAlignmentService:
    """Use Whisper word timestamps to align a marker to generated dialogue audio."""

    def __init__(self, model_name: Optional[str] = None, device: Optional[str] = None):
        self.model_name = model_name or os.getenv("DRAFT_TO_TAKE_WHISPER_MODEL", "openai/whisper-tiny.en")
        self.device = (device or os.getenv("DRAFT_TO_TAKE_WHISPER_DEVICE", "cpu")).strip().lower()
        self._pipeline = None

    def _resolve_device(self) -> int:
        if self.device in {"cuda", "gpu"}:
            try:
                import torch

                return 0 if torch.cuda.is_available() else -1
            except Exception:
                return -1
        return -1

    def _get_pipeline(self):
        if self._pipeline is not None:
            return self._pipeline

        try:
            from transformers import pipeline
        except Exception as exc:
            raise RuntimeError("Whisper alignment needs the transformers package.") from exc

        self._pipeline = pipeline(
            "automatic-speech-recognition",
            model=self.model_name,
            device=self._resolve_device(),
        )
        return self._pipeline

    def align_marker(
        self,
        audio_path: Path,
        marker_word_index: Optional[int],
        line_text: str = "",
        anchor_text: str = "",
    ) -> Dict[str, Any]:
        """Return the best cue offset, in seconds, for a marker inside a dialogue line."""
        if marker_word_index is None:
            raise ValueError("Marker word index is required for Whisper cue alignment.")

        safe_word_index = max(0, int(marker_word_index))
        if safe_word_index == 0:
            return {
                "offset_seconds": 0.0,
                "method": "whisper",
                "word_count": 0,
                "anchor_text": anchor_text,
            }

        resolved_audio_path = Path(audio_path)
        if not resolved_audio_path.is_file():
            raise FileNotFoundError(f"Dialogue audio not found: {resolved_audio_path}")

        recognizer = self._get_pipeline()
        result = recognizer(str(resolved_audio_path), return_timestamps="word")
        chunks: List[Dict[str, Any]] = list(result.get("chunks") or [])
        timed_chunks = [
            chunk for chunk in chunks
            if isinstance(chunk.get("timestamp"), (list, tuple))
            and len(chunk["timestamp"]) >= 2
            and chunk["timestamp"][1] is not None
        ]
        if not timed_chunks:
            raise RuntimeError("Whisper returned no word timestamps for this dialogue clip.")

        chunk_index = min(safe_word_index - 1, len(timed_chunks) - 1)
        timestamp = timed_chunks[chunk_index]["timestamp"]
        offset_seconds = max(0.0, float(timestamp[1] or timestamp[0] or 0.0))

        return {
            "offset_seconds": round(offset_seconds, 3),
            "method": "whisper",
            "word_count": len(timed_chunks),
            "anchor_text": anchor_text,
            "line_text": line_text,
        }

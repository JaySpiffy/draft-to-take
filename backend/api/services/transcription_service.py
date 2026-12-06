"""Persistent local transcription jobs with baseline speaker diarization."""

from __future__ import annotations

import gc
import hashlib
import json
import math
import os
import shutil
import threading
import uuid
from urllib import error as urllib_error
from urllib import request as urllib_request
from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, BinaryIO, Callable, Iterable, Optional

import numpy as np

from ..providers.adapters import (
    FasterWhisperTranscriptionAdapter,
    PyannoteCommunityDiarizationAdapter,
    SpeechBrainDiarizationAdapter,
    WhisperLargeV3TurboTranscriptionAdapter,
)

from ..core.path_security import clean_filename, safe_child_path


TERMINAL_TRANSCRIPTION_STATES = {
    "completed",
    "completed_with_warnings",
    "failed",
    "cancelled",
}
SUPPORTED_AUDIO_EXTENSIONS = {
    ".aac",
    ".aif",
    ".aiff",
    ".flac",
    ".m4a",
    ".mp3",
    ".mp4",
    ".ogg",
    ".opus",
    ".wav",
    ".webm",
}


@dataclass(frozen=True)
class TranscriptionProfile:
    id: str
    label: str
    engine_id: str
    model_id: str
    model_revision: str
    runtime_model_id: str
    runtime_model_revision: str
    model_license: str
    directory_name: str
    languages: tuple[str, ...]
    tasks: tuple[str, ...]
    multilingual: bool


@dataclass(frozen=True)
class DiarizationProfile:
    id: str
    label: str
    engine_id: str
    model_id: str
    model_revision: str
    model_license: str
    quality_tier: str
    gated: bool


TRANSCRIPTION_PROFILES = {
    "whisper-large-v3-turbo": TranscriptionProfile(
        id="whisper-large-v3-turbo",
        label="Whisper Large v3 Turbo",
        engine_id="whisper-large-v3-turbo-transcription",
        model_id="openai/whisper-large-v3-turbo",
        model_revision="41f01f3fe87f28c78e2fbf8b568835947dd65ed9",
        runtime_model_id="mobiuslabsgmbh/faster-whisper-large-v3-turbo",
        runtime_model_revision="0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf",
        model_license="MIT",
        directory_name="whisper-large-v3-turbo",
        languages=("auto", "multilingual"),
        tasks=("transcribe", "translate"),
        multilingual=True,
    ),
    "faster-whisper-small-en": TranscriptionProfile(
        id="faster-whisper-small-en",
        label="Faster Whisper Small English",
        engine_id="faster-whisper-transcription",
        model_id="Systran/faster-whisper-small.en",
        model_revision="d1d751a5f8271d482d14ca55d9e2deeebbae577f",
        runtime_model_id="Systran/faster-whisper-small.en",
        runtime_model_revision="d1d751a5f8271d482d14ca55d9e2deeebbae577f",
        model_license="MIT",
        directory_name="whisper-small-en",
        languages=("en",),
        tasks=("transcribe",),
        multilingual=False,
    ),
}
DEFAULT_TRANSCRIPTION_PROFILE_ID = "whisper-large-v3-turbo"

DEFAULT_DIARIZATION_PROFILE_ID = "speechbrain-ecapa-baseline"
DIARIZATION_PROFILES = {
    "speechbrain-ecapa-baseline": DiarizationProfile(
        id="speechbrain-ecapa-baseline",
        label="SpeechBrain editable baseline",
        engine_id="speechbrain-ecapa-diarization",
        model_id="speechbrain-speaker-ecapa",
        model_revision="0f99f2d0ebe89ac095bcc5903c4dd8f72b367286",
        model_license="Apache-2.0",
        quality_tier="baseline_editable",
        gated=False,
    ),
    "pyannote-community-1": DiarizationProfile(
        id="pyannote-community-1",
        label="pyannote Community-1",
        engine_id="pyannote-community-1-diarization",
        model_id="pyannote-speaker-diarization-community-1",
        model_revision="3533c8cf8e369892e6b79ff1bf80f7b0286a54ee",
        model_license="CC-BY-4.0",
        quality_tier="full_pipeline_exclusive",
        gated=True,
    ),
}


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _clamp(value: Any, lower: float = 0.0, upper: float = 1.0) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        number = lower
    return max(lower, min(upper, number))


def _atomic_json_write(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(
        json.dumps(payload, indent=2, sort_keys=True, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    temporary.replace(path)


class TranscriptionCancelled(RuntimeError):
    """Raised at a safe boundary after a transcription cancellation request."""


class FasterWhisperTranscriber:
    """Lazy faster-whisper wrapper driven by a validated transcription profile."""

    def __init__(
        self,
        *,
        model_dir: Path,
        device: str = "auto",
        auto_download: bool = True,
        profile: Optional[TranscriptionProfile] = None,
    ):
        self.profile = profile or TRANSCRIPTION_PROFILES[DEFAULT_TRANSCRIPTION_PROFILE_ID]
        self.provider_id = self.profile.engine_id
        self.model_id = self.profile.model_id
        self.model_revision = self.profile.model_revision
        self.runtime_model_id = self.profile.runtime_model_id
        self.runtime_model_revision = self.profile.runtime_model_revision
        self.model_license = self.profile.model_license
        self.model_dir = Path(model_dir)
        self.requested_device = str(device or "auto").strip().lower()
        self.auto_download = bool(auto_download)
        self._model: Any = None
        self.runtime_device = "cpu"
        self.compute_type = "int8"
        adapter_class = (
            WhisperLargeV3TurboTranscriptionAdapter
            if self.profile.engine_id == "whisper-large-v3-turbo-transcription"
            else FasterWhisperTranscriptionAdapter
        )
        self.engine_adapter = adapter_class(
            transcribe_callback=lambda request: self._transcribe_impl(**request),
            health_callback=lambda: {
                **self.dependency_status(),
                "model_loaded": self._model is not None,
            },
        )

    @staticmethod
    def dependency_status() -> dict[str, Any]:
        try:
            import faster_whisper  # noqa: F401
        except Exception as exc:
            return {
                "available": False,
                "message": f"faster-whisper is not installed: {exc}",
            }
        return {"available": True, "message": "faster-whisper is installed."}

    def _resolve_device(self) -> tuple[str, str]:
        requested = self.requested_device
        if requested not in {"auto", "cpu", "cuda"} and not requested.startswith("cuda:"):
            raise ValueError("Transcription device must be auto, CPU, or CUDA.")

        if requested == "cpu":
            return "cpu", "int8"

        try:
            import torch

            cuda_available = bool(torch.cuda.is_available())
        except Exception:
            cuda_available = False

        if requested.startswith("cuda") and not cuda_available:
            raise RuntimeError(
                "CUDA transcription was requested, but no compatible NVIDIA runtime is available. "
                "Choose CPU or repair the GPU runtime."
            )
        if cuda_available:
            return "cuda", "float16"
        return "cpu", "int8"

    def _ensure_model_files(self, progress: Callable[[float, str], None]) -> None:
        model_file = self.model_dir / "model.bin"
        if model_file.is_file():
            return
        if not self.auto_download:
            raise RuntimeError(
                "The Local Transcription model is not installed. Open Settings > Model Manager "
                "and install Local Transcription, then retry."
            )

        progress(4.0, f"Downloading {self.profile.label}")
        try:
            from huggingface_hub import snapshot_download

            self.model_dir.mkdir(parents=True, exist_ok=True)
            snapshot_download(
                repo_id=self.runtime_model_id,
                revision=self.runtime_model_revision,
                local_dir=str(self.model_dir),
                local_dir_use_symlinks=False,
            )
        except Exception as exc:
            raise RuntimeError(
                "Could not download the Local Transcription model. Check the internet connection "
                "and available disk space, then use Model Manager to retry or repair it."
            ) from exc
        if not model_file.is_file():
            raise RuntimeError(
                "The Local Transcription model download finished without model.bin. "
                "Use Model Manager to repair the pack."
            )

    def _load(self, progress: Callable[[float, str], None]) -> None:
        if self._model is not None:
            return
        status = self.dependency_status()
        if not status["available"]:
            raise RuntimeError(status["message"])
        self._ensure_model_files(progress)
        progress(8.0, f"Loading {self.profile.label}")
        from faster_whisper import WhisperModel

        self.runtime_device, self.compute_type = self._resolve_device()
        self._model = WhisperModel(
            str(self.model_dir),
            device=self.runtime_device,
            compute_type=self.compute_type,
            local_files_only=True,
        )

    @staticmethod
    def _segment_confidence(segment: Any, words: list[dict[str, Any]]) -> Optional[float]:
        probabilities = [
            float(word["probability"])
            for word in words
            if word.get("probability") is not None
        ]
        if probabilities:
            return round(_clamp(sum(probabilities) / len(probabilities)), 4)
        average_log_probability = getattr(segment, "avg_logprob", None)
        if average_log_probability is None:
            return None
        return round(_clamp(math.exp(float(average_log_probability))), 4)

    def transcribe(
        self,
        audio_path: Path,
        *,
        progress: Callable[[float, str], None],
        cancel_event: threading.Event,
        language: str = "auto",
        task: str = "transcribe",
    ) -> dict[str, Any]:
        return dict(
            self.engine_adapter.transcribe(
                {
                    "audio_path": audio_path,
                    "progress": progress,
                    "cancel_event": cancel_event,
                    "language": language,
                    "task": task,
                }
            )
        )

    def _transcribe_impl(
        self,
        audio_path: Path,
        *,
        progress: Callable[[float, str], None],
        cancel_event: threading.Event,
        language: str = "auto",
        task: str = "transcribe",
    ) -> dict[str, Any]:
        self._load(progress)
        if cancel_event.is_set():
            raise TranscriptionCancelled("Transcription cancelled before inference started")

        requested_language = str(language or "auto").strip().lower()
        requested_task = str(task or "transcribe").strip().lower()
        if requested_task not in self.profile.tasks:
            raise ValueError(
                f"{self.profile.label} does not support the '{requested_task}' transcription task."
            )
        if not self.profile.multilingual and requested_language not in {"auto", "en", "english"}:
            raise ValueError(f"{self.profile.label} supports English audio only.")
        inference_language = None if requested_language == "auto" else requested_language
        progress(10.0, "Detecting language and transcribing speech" if inference_language is None else f"Transcribing {requested_language} speech")
        segments_iterator, info = self._model.transcribe(
            str(audio_path),
            language=inference_language,
            task=requested_task,
            beam_size=5,
            word_timestamps=True,
            vad_filter=True,
            condition_on_previous_text=True,
        )
        duration = float(
            getattr(info, "duration", 0.0)
            or getattr(info, "duration_after_vad", 0.0)
            or 0.0
        )
        segments: list[dict[str, Any]] = []
        for index, segment in enumerate(segments_iterator, start=1):
            if cancel_event.is_set():
                raise TranscriptionCancelled("Transcription cancelled after the current audio chunk")
            words = []
            for word in list(getattr(segment, "words", None) or []):
                text = str(getattr(word, "word", "") or "")
                if not text.strip():
                    continue
                words.append(
                    {
                        "text": text,
                        "start": round(float(getattr(word, "start", 0.0) or 0.0), 3),
                        "end": round(float(getattr(word, "end", 0.0) or 0.0), 3),
                        "probability": (
                            round(_clamp(getattr(word, "probability", 0.0)), 4)
                            if getattr(word, "probability", None) is not None
                            else None
                        ),
                    }
                )
            start = max(0.0, float(getattr(segment, "start", 0.0) or 0.0))
            end = max(start, float(getattr(segment, "end", start) or start))
            text = str(getattr(segment, "text", "") or "").strip()
            if not text:
                continue
            confidence = self._segment_confidence(segment, words)
            segments.append(
                {
                    "id": f"segment-{index:05d}",
                    "start": round(start, 3),
                    "end": round(end, 3),
                    "text": text,
                    "confidence": confidence,
                    "confidence_available": confidence is not None,
                    "no_speech_probability": (
                        round(_clamp(getattr(segment, "no_speech_prob", 0.0)), 4)
                        if getattr(segment, "no_speech_prob", None) is not None
                        else None
                    ),
                    "words": words,
                }
            )
            relative = (end / duration) if duration > 0 else min(0.95, index / 100.0)
            progress(10.0 + (60.0 * _clamp(relative)), f"Transcribed {end:.1f} of {duration:.1f} seconds" if duration else f"Transcribed chunk {index}")

        detected_language = str(getattr(info, "language", "en") or "en").lower()
        language_probability = getattr(info, "language_probability", None)
        return {
            "segments": segments,
            "duration_seconds": round(duration, 3),
            "detected_language": detected_language,
            "language_confidence": (
                round(_clamp(language_probability), 4)
                if language_probability is not None
                else None
            ),
            "provider": {
                "id": self.provider_id,
                "model_id": self.model_id,
                "model_revision": self.model_revision,
                "model_license": self.model_license,
                "runtime_model_id": self.runtime_model_id,
                "runtime_model_revision": self.runtime_model_revision,
                "runtime_device": self.runtime_device,
                "compute_type": self.compute_type,
                "task": requested_task,
                "requested_language": requested_language,
            },
        }

    def unload(self) -> None:
        self._model = None
        gc.collect()
        try:
            import torch

            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        except Exception:
            pass


class BaselineSpeakerDiarizer:
    """Ungated ECAPA embedding diarizer for editable first-pass speaker labels."""

    provider_id = "speechbrain-ecapa-baseline"
    model_id = "speechbrain/spkrec-ecapa-voxceleb"
    model_revision = "0f99f2d0ebe89ac095bcc5903c4dd8f72b367286"
    model_license = "Apache-2.0"

    def __init__(
        self,
        *,
        similarity_threshold: float = 0.72,
        max_speakers: int = 8,
        embedding_provider: Optional[Callable[[Path, float, float], Optional[np.ndarray]]] = None,
    ):
        self.similarity_threshold = _clamp(similarity_threshold)
        self.max_speakers = max(1, int(max_speakers))
        self.embedding_provider = embedding_provider or self._speechbrain_embedding
        self._audio: Optional[np.ndarray] = None
        self._sample_rate = 16000
        self._audio_path: Optional[Path] = None
        self.engine_adapter = SpeechBrainDiarizationAdapter(
            diarize_callback=lambda request: self._diarize_impl(**request),
            health_callback=lambda: self.dependency_status(),
        )

    @staticmethod
    def dependency_status() -> dict[str, Any]:
        try:
            from ..core import audio_processing

            available = bool(audio_processing.SPEECHBRAIN_AVAILABLE)
        except Exception as exc:
            return {"available": False, "message": f"SpeechBrain could not be loaded: {exc}"}
        return {
            "available": available,
            "message": (
                "SpeechBrain speaker embeddings are available."
                if available
                else "SpeechBrain speaker embeddings are not available in this runtime."
            ),
        }

    def _load_audio(self, audio_path: Path) -> np.ndarray:
        if self._audio is not None and self._audio_path == audio_path:
            return self._audio
        import librosa

        audio, _ = librosa.load(str(audio_path), sr=self._sample_rate, mono=True)
        self._audio = np.asarray(audio, dtype=np.float32)
        self._audio_path = audio_path
        return self._audio

    def _speechbrain_embedding(self, audio_path: Path, start: float, end: float) -> Optional[np.ndarray]:
        from ..core import audio_processing

        if audio_processing.speaker_similarity_model is None:
            audio_processing.initialize_speaker_model("cpu")
        model = audio_processing.speaker_similarity_model
        if model is None:
            raise RuntimeError(
                "The speaker-segmentation model is unavailable. Repair the Speaker Analysis model pack "
                "or transcribe without speaker segmentation."
            )

        audio = self._load_audio(audio_path)
        sample_start = max(0, int(start * self._sample_rate))
        sample_end = min(len(audio), max(sample_start + 1, int(end * self._sample_rate)))
        clip = audio[sample_start:sample_end]
        minimum_samples = self._sample_rate
        if len(clip) < minimum_samples:
            clip = np.pad(clip, (0, minimum_samples - len(clip)))
        import torch

        with torch.inference_mode():
            tensor = torch.from_numpy(clip).float().unsqueeze(0)
            embedding = model.encode_batch(tensor).detach().cpu().numpy().reshape(-1)
        norm = float(np.linalg.norm(embedding))
        if not norm:
            return None
        return embedding / norm

    @staticmethod
    def _cosine(left: np.ndarray, right: np.ndarray) -> float:
        denominator = float(np.linalg.norm(left) * np.linalg.norm(right))
        if not denominator:
            return -1.0
        return float(np.dot(left, right) / denominator)

    def _cluster_auto(self, embeddings: list[np.ndarray]) -> list[int]:
        centroids: list[np.ndarray] = []
        members: list[list[np.ndarray]] = []
        labels: list[int] = []
        for embedding in embeddings:
            similarities = [self._cosine(embedding, centroid) for centroid in centroids]
            best_index = int(np.argmax(similarities)) if similarities else -1
            best_similarity = similarities[best_index] if best_index >= 0 else -1.0
            if best_index < 0 or (
                best_similarity < self.similarity_threshold
                and len(centroids) < self.max_speakers
            ):
                members.append([embedding])
                centroids.append(embedding.copy())
                labels.append(len(centroids) - 1)
                continue
            labels.append(best_index)
            members[best_index].append(embedding)
            centroid = np.mean(np.stack(members[best_index]), axis=0)
            norm = float(np.linalg.norm(centroid))
            centroids[best_index] = centroid / norm if norm else centroid
        return labels

    @staticmethod
    def _cluster_fixed(embeddings: list[np.ndarray], speaker_count: int) -> list[int]:
        if speaker_count <= 1 or len(embeddings) <= 1:
            return [0 for _ in embeddings]
        from scipy.cluster.hierarchy import fcluster, linkage

        cluster_count = min(max(1, speaker_count), len(embeddings))
        matrix = np.stack(embeddings)
        linked = linkage(matrix, method="average", metric="cosine")
        raw_labels = fcluster(linked, t=cluster_count, criterion="maxclust")
        normalized: dict[int, int] = {}
        return [normalized.setdefault(int(label), len(normalized)) for label in raw_labels]

    def diarize(
        self,
        audio_path: Path,
        segments: list[dict[str, Any]],
        *,
        speaker_count: Optional[int],
        progress: Callable[[float, str], None],
        cancel_event: threading.Event,
    ) -> dict[str, Any]:
        return dict(
            self.engine_adapter.diarize(
                {
                    "audio_path": audio_path,
                    "segments": segments,
                    "speaker_count": speaker_count,
                    "progress": progress,
                    "cancel_event": cancel_event,
                }
            )
        )

    def _diarize_impl(
        self,
        audio_path: Path,
        segments: list[dict[str, Any]],
        *,
        speaker_count: Optional[int],
        progress: Callable[[float, str], None],
        cancel_event: threading.Event,
    ) -> dict[str, Any]:
        embeddings: list[np.ndarray] = []
        segment_indices: list[int] = []
        unidentified: set[int] = set()
        total = max(1, len(segments))
        for index, segment in enumerate(segments):
            if cancel_event.is_set():
                raise TranscriptionCancelled("Speaker segmentation cancelled after the current chunk")
            start = float(segment.get("start") or 0.0)
            end = float(segment.get("end") or start)
            if end - start < 0.35:
                unidentified.add(index)
            else:
                embedding = self.embedding_provider(audio_path, start, end)
                if embedding is None:
                    unidentified.add(index)
                else:
                    embeddings.append(np.asarray(embedding, dtype=np.float32).reshape(-1))
                    segment_indices.append(index)
            progress(72.0 + (15.0 * ((index + 1) / total)), f"Compared speaker voiceprints for {index + 1} of {len(segments)} transcript segments")

        labels = (
            self._cluster_fixed(embeddings, int(speaker_count))
            if speaker_count
            else self._cluster_auto(embeddings)
        )
        cluster_members: dict[int, list[np.ndarray]] = {}
        for label, embedding in zip(labels, embeddings):
            cluster_members.setdefault(label, []).append(embedding)
        centroids = {
            label: np.mean(np.stack(items), axis=0)
            for label, items in cluster_members.items()
        }

        diarized = deepcopy(segments)
        for index in unidentified:
            diarized[index].update(
                {
                    "speaker_id": "unidentified",
                    "speaker_label": "Unidentified Speaker",
                    "speaker_confidence": None,
                    "diarization_method": self.provider_id,
                }
            )
        for segment_index, label, embedding in zip(segment_indices, labels, embeddings):
            cluster_size = len(cluster_members.get(label, []))
            similarity = self._cosine(embedding, centroids[label])
            confidence = _clamp(similarity) if cluster_size > 1 else 0.5
            diarized[segment_index].update(
                {
                    "speaker_id": f"speaker-{label + 1}",
                    "speaker_label": f"Speaker {label + 1}",
                    "speaker_confidence": round(confidence, 4),
                    "diarization_method": self.provider_id,
                }
            )

        speaker_ids = sorted(
            {segment.get("speaker_id") for segment in diarized if segment.get("speaker_id") and segment.get("speaker_id") != "unidentified"},
            key=lambda value: int(str(value).rsplit("-", 1)[-1]),
        )
        speakers = [
            {
                "id": speaker_id,
                "label": next(
                    segment.get("speaker_label")
                    for segment in diarized
                    if segment.get("speaker_id") == speaker_id
                ),
                "segment_count": sum(1 for segment in diarized if segment.get("speaker_id") == speaker_id),
            }
            for speaker_id in speaker_ids
        ]
        if any(segment.get("speaker_id") == "unidentified" for segment in diarized):
            speakers.append(
                {
                    "id": "unidentified",
                    "label": "Unidentified Speaker",
                    "segment_count": sum(1 for segment in diarized if segment.get("speaker_id") == "unidentified"),
                }
            )
        return {
            "segments": diarized,
            "speakers": speakers,
            "provider": {
                "id": self.provider_id,
                "model_id": self.model_id,
                "model_revision": self.model_revision,
                "model_license": self.model_license,
                "quality_tier": "baseline_editable",
            },
        }


class PyannoteCommunityDiarizer:
    """HTTP client for the isolated, gated Community-1 diarization worker."""

    provider_id = "pyannote-community-1"
    model_id = "pyannote-speaker-diarization-community-1"
    model_repo_id = "pyannote/speaker-diarization-community-1"
    model_revision = "3533c8cf8e369892e6b79ff1bf80f7b0286a54ee"
    model_license = "CC-BY-4.0"
    protocol = "draft-diarization-v1"

    def __init__(self, *, service_url: Optional[str], timeout: float = 900.0):
        self.service_url = str(service_url or "").strip().rstrip("/")
        self.timeout = max(1.0, float(timeout))
        self.engine_adapter = PyannoteCommunityDiarizationAdapter(
            diarize_callback=lambda request: self._diarize_impl(**request),
            health_callback=self.dependency_status,
        )

    @staticmethod
    def _read_json_response(response: Any) -> dict[str, Any]:
        payload = response.read().decode("utf-8")
        decoded = json.loads(payload or "{}")
        if not isinstance(decoded, dict):
            raise RuntimeError("The pyannote worker returned an invalid JSON response.")
        return decoded

    def _request_json(
        self,
        path: str,
        *,
        payload: Optional[dict[str, Any]] = None,
        timeout: Optional[float] = None,
    ) -> dict[str, Any]:
        if not self.service_url:
            raise RuntimeError(
                "pyannote Community-1 is not enabled. Start the optional pyannote Docker profile "
                "and provide a Hugging Face token with accepted model access."
            )
        body = None if payload is None else json.dumps(payload).encode("utf-8")
        request = urllib_request.Request(
            f"{self.service_url}{path}",
            data=body,
            headers={"Content-Type": "application/json"} if body is not None else {},
            method="POST" if body is not None else "GET",
        )
        try:
            with urllib_request.urlopen(request, timeout=timeout or self.timeout) as response:
                return self._read_json_response(response)
        except urllib_error.HTTPError as exc:
            detail = ""
            try:
                detail_payload = json.loads(exc.read().decode("utf-8") or "{}")
                detail = str(detail_payload.get("detail") or detail_payload.get("message") or "")
            except Exception:
                detail = ""
            raise RuntimeError(
                detail or f"pyannote Community-1 worker returned HTTP {exc.code}."
            ) from exc
        except urllib_error.URLError as exc:
            raise RuntimeError(
                f"Could not reach the pyannote Community-1 worker at {self.service_url}: {exc.reason}"
            ) from exc

    def dependency_status(self) -> dict[str, Any]:
        if not self.service_url:
            return {
                "available": False,
                "message": "Optional pyannote Community-1 worker is not enabled.",
                "gated": True,
                "access_ready": False,
            }
        try:
            status = self._request_json("/health", timeout=min(5.0, self.timeout))
        except Exception as exc:
            return {
                "available": False,
                "message": str(exc),
                "gated": True,
                "access_ready": False,
            }
        return {
            **status,
            "available": bool(status.get("available")),
            "gated": True,
            "access_ready": bool(status.get("access_ready")),
        }

    @staticmethod
    def _source_audio_hash(audio_path: Path) -> str:
        digest = hashlib.sha256()
        with audio_path.open("rb") as source:
            for chunk in iter(lambda: source.read(1024 * 1024), b""):
                digest.update(chunk)
        return digest.hexdigest()

    @staticmethod
    def _mapped_segments(
        segments: list[dict[str, Any]],
        turns: list[dict[str, Any]],
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        normalized_turns = sorted(
            (
                {
                    "start": float(turn.get("start") or 0.0),
                    "end": float(turn.get("end") or 0.0),
                    "speaker": str(turn.get("speaker") or "").strip(),
                }
                for turn in turns
                if float(turn.get("end") or 0.0) > float(turn.get("start") or 0.0)
                and str(turn.get("speaker") or "").strip()
            ),
            key=lambda turn: (turn["start"], turn["end"], turn["speaker"]),
        )
        speaker_order: dict[str, int] = {}
        for turn in normalized_turns:
            speaker_order.setdefault(turn["speaker"], len(speaker_order) + 1)

        diarized = deepcopy(segments)
        for segment in diarized:
            start = float(segment.get("start") or 0.0)
            end = float(segment.get("end") or start)
            best_turn = None
            best_overlap = 0.0
            for turn in normalized_turns:
                overlap = max(0.0, min(end, turn["end"]) - max(start, turn["start"]))
                if overlap > best_overlap:
                    best_overlap = overlap
                    best_turn = turn
            if best_turn is None:
                segment.update(
                    {
                        "speaker_id": "unidentified",
                        "speaker_label": "Unidentified Speaker",
                        "speaker_confidence": None,
                        "diarization_method": PyannoteCommunityDiarizer.provider_id,
                    }
                )
                continue
            index = speaker_order[best_turn["speaker"]]
            segment.update(
                {
                    "speaker_id": f"speaker-{index}",
                    "speaker_label": f"Speaker {index}",
                    "speaker_confidence": None,
                    "diarization_method": PyannoteCommunityDiarizer.provider_id,
                }
            )

        speakers = []
        for index in range(1, len(speaker_order) + 1):
            speaker_id = f"speaker-{index}"
            speakers.append(
                {
                    "id": speaker_id,
                    "label": f"Speaker {index}",
                    "segment_count": sum(
                        1 for segment in diarized if segment.get("speaker_id") == speaker_id
                    ),
                }
            )
        if any(segment.get("speaker_id") == "unidentified" for segment in diarized):
            speakers.append(
                {
                    "id": "unidentified",
                    "label": "Unidentified Speaker",
                    "segment_count": sum(
                        1 for segment in diarized if segment.get("speaker_id") == "unidentified"
                    ),
                }
            )
        return diarized, speakers

    def diarize(
        self,
        audio_path: Path,
        segments: list[dict[str, Any]],
        *,
        speaker_count: Optional[int],
        progress: Callable[[float, str], None],
        cancel_event: threading.Event,
    ) -> dict[str, Any]:
        if cancel_event.is_set():
            raise TranscriptionCancelled("Speaker diarization cancelled before worker inference")
        source_audio_hash = self._source_audio_hash(audio_path)
        settings = {
            "num_speakers": int(speaker_count) if speaker_count else None,
            "minimum_speakers": None,
            "maximum_speakers": None,
            "device": "auto",
            "alignment": "exclusive_speaker_diarization",
        }
        progress(74.0, "Running pyannote Community-1 speaker diarization")
        payload = dict(
            self.engine_adapter.diarize(
                {
                    "audio_path": audio_path,
                    "segments": segments,
                    "speaker_count": speaker_count,
                    "progress": progress,
                    "cancel_event": cancel_event,
                    "source_audio_hash": source_audio_hash,
                    "diarization_settings": settings,
                }
            )
        )
        if cancel_event.is_set():
            raise TranscriptionCancelled("Speaker diarization cancelled after worker inference")
        return payload

    def _diarize_impl(
        self,
        audio_path: Path,
        segments: list[dict[str, Any]],
        *,
        speaker_count: Optional[int],
        progress: Callable[[float, str], None],
        cancel_event: threading.Event,
        source_audio_hash: str,
        diarization_settings: dict[str, Any],
    ) -> dict[str, Any]:
        response = self._request_json(
            "/diarize",
            payload={
                "protocol": self.protocol,
                "source_audio_path": str(audio_path.resolve()),
                "source_audio_hash": source_audio_hash,
                "num_speakers": int(speaker_count) if speaker_count else None,
                "min_speakers": diarization_settings.get("minimum_speakers"),
                "max_speakers": diarization_settings.get("maximum_speakers"),
                "device": diarization_settings.get("device") or "auto",
            },
        )
        if response.get("protocol") != self.protocol:
            raise RuntimeError("The pyannote worker returned an incompatible protocol response.")
        turns = list(response.get("turns") or [])
        diarized, speakers = self._mapped_segments(segments, turns)
        progress(90.0, "Aligned exclusive speaker turns with transcript segments")
        return {
            "segments": diarized,
            "speakers": speakers,
            "diarization_turns": turns,
            "provider": {
                "id": self.provider_id,
                "model_id": self.model_id,
                "repo_id": self.model_repo_id,
                "model_revision": self.model_revision,
                "model_license": self.model_license,
                "quality_tier": "full_pipeline_exclusive",
                "speaker_confidence_available": False,
                "identity_verification": False,
            },
        }


class LocalTranscriptionService:
    """Manage persistent local transcription jobs and editable results."""

    def __init__(
        self,
        *,
        root_dir: Path,
        model_dir: Path,
        max_file_size: int = 2 * 1024 * 1024 * 1024,
        auto_download: bool = True,
        transcriber_factory: Optional[Callable[..., Any]] = None,
        diarizer_factory: Optional[Callable[..., Any]] = None,
        pyannote_service_url: Optional[str] = None,
        pyannote_service_timeout: float = 900.0,
    ):
        self.root_dir = Path(root_dir)
        self.model_dir = Path(model_dir)
        self.max_file_size = max(1, int(max_file_size))
        self.auto_download = bool(auto_download)
        self.transcriber_factory = transcriber_factory or FasterWhisperTranscriber
        self.diarizer_factory = diarizer_factory or BaselineSpeakerDiarizer
        self._custom_diarizer_factory = diarizer_factory is not None
        self.pyannote_service_url = str(pyannote_service_url or "").strip() or None
        self.pyannote_service_timeout = max(1.0, float(pyannote_service_timeout))
        self._lock = threading.RLock()
        self._jobs: dict[str, dict[str, Any]] = {}
        self._cancel_events: dict[str, threading.Event] = {}
        self._threads: dict[str, threading.Thread] = {}
        self.root_dir.mkdir(parents=True, exist_ok=True)

    def _profile(self, profile_id: Any) -> TranscriptionProfile:
        normalized = str(profile_id or DEFAULT_TRANSCRIPTION_PROFILE_ID).strip().lower()
        profile = TRANSCRIPTION_PROFILES.get(normalized)
        if profile is None:
            raise ValueError(f"Unknown local transcription model: {normalized}")
        return profile

    def _model_dir_for_profile(self, profile: TranscriptionProfile) -> Path:
        if profile.id == DEFAULT_TRANSCRIPTION_PROFILE_ID:
            return self.model_dir
        return self.model_dir.parent / profile.directory_name

    @staticmethod
    def _diarization_profile(profile_id: Any) -> DiarizationProfile:
        normalized = str(profile_id or DEFAULT_DIARIZATION_PROFILE_ID).strip().lower()
        profile = DIARIZATION_PROFILES.get(normalized)
        if profile is None:
            raise ValueError(f"Unknown local diarization provider: {normalized}")
        return profile

    def _create_diarizer(self, profile_id: Any) -> Any:
        profile = self._diarization_profile(profile_id)
        if self._custom_diarizer_factory:
            return self.diarizer_factory()
        if profile.id == "pyannote-community-1":
            return PyannoteCommunityDiarizer(
                service_url=self.pyannote_service_url,
                timeout=self.pyannote_service_timeout,
            )
        return BaselineSpeakerDiarizer()

    def capability(self) -> dict[str, Any]:
        asr = FasterWhisperTranscriber.dependency_status()
        diarization = BaselineSpeakerDiarizer.dependency_status()
        pyannote = PyannoteCommunityDiarizer(
            service_url=self.pyannote_service_url,
            timeout=self.pyannote_service_timeout,
        ).dependency_status()
        default_profile = self._profile(DEFAULT_TRANSCRIPTION_PROFILE_ID)
        model_ready = (self._model_dir_for_profile(default_profile) / "model.bin").is_file()
        providers = []
        for profile in TRANSCRIPTION_PROFILES.values():
            providers.append(
                {
                    "id": profile.id,
                    "label": profile.label,
                    "engine_id": profile.engine_id,
                    "model_id": profile.model_id,
                    "model_revision": profile.model_revision,
                    "runtime_model_id": profile.runtime_model_id,
                    "runtime_model_revision": profile.runtime_model_revision,
                    "license": profile.model_license,
                    "multilingual": profile.multilingual,
                    "tasks": list(profile.tasks),
                    "model_ready": (
                        self._model_dir_for_profile(profile) / "model.bin"
                    ).is_file(),
                }
            )
        return {
            "available": bool(asr["available"]),
            "language": "auto",
            "language_label": "Automatic multilingual detection",
            "model_ready": model_ready,
            "auto_download": self.auto_download,
            "default_provider_id": default_profile.id,
            "providers": providers,
            "transcription": {
                **asr,
                "provider_id": default_profile.engine_id,
                "model_id": default_profile.model_id,
                "model_revision": default_profile.model_revision,
                "runtime_model_id": default_profile.runtime_model_id,
                "runtime_model_revision": default_profile.runtime_model_revision,
                "license": default_profile.model_license,
            },
            "diarization": {
                **diarization,
                "provider_id": BaselineSpeakerDiarizer.provider_id,
                "model_id": BaselineSpeakerDiarizer.model_id,
                "model_revision": BaselineSpeakerDiarizer.model_revision,
                "license": BaselineSpeakerDiarizer.model_license,
                "quality_tier": "baseline_editable",
            },
            "default_diarization_provider_id": DEFAULT_DIARIZATION_PROFILE_ID,
            "diarization_providers": [
                {
                    "id": DIARIZATION_PROFILES["speechbrain-ecapa-baseline"].id,
                    "label": DIARIZATION_PROFILES["speechbrain-ecapa-baseline"].label,
                    "engine_id": DIARIZATION_PROFILES["speechbrain-ecapa-baseline"].engine_id,
                    "model_id": DIARIZATION_PROFILES["speechbrain-ecapa-baseline"].model_id,
                    "model_revision": DIARIZATION_PROFILES["speechbrain-ecapa-baseline"].model_revision,
                    "license": DIARIZATION_PROFILES["speechbrain-ecapa-baseline"].model_license,
                    "quality_tier": DIARIZATION_PROFILES["speechbrain-ecapa-baseline"].quality_tier,
                    "gated": False,
                    **diarization,
                },
                {
                    "id": DIARIZATION_PROFILES["pyannote-community-1"].id,
                    "label": DIARIZATION_PROFILES["pyannote-community-1"].label,
                    "engine_id": DIARIZATION_PROFILES["pyannote-community-1"].engine_id,
                    "model_id": DIARIZATION_PROFILES["pyannote-community-1"].model_id,
                    "model_revision": DIARIZATION_PROFILES["pyannote-community-1"].model_revision,
                    "license": DIARIZATION_PROFILES["pyannote-community-1"].model_license,
                    "quality_tier": DIARIZATION_PROFILES["pyannote-community-1"].quality_tier,
                    "gated": True,
                    **pyannote,
                },
            ],
            "message": (
                "Local multilingual transcription is ready."
                if asr["available"] and model_ready
                else "Whisper Large v3 Turbo will download on the first transcription job."
                if asr["available"] and self.auto_download
                else asr["message"]
            ),
        }

    def _job_dir(self, job_id: str) -> Path:
        return safe_child_path(self.root_dir, clean_filename(job_id))

    def _status_path(self, job_id: str) -> Path:
        return safe_child_path(self._job_dir(job_id), "status.json")

    def _result_path(self, job_id: str) -> Path:
        return safe_child_path(self._job_dir(job_id), "result.json")

    def _draft_path(self, job_id: str) -> Path:
        return safe_child_path(self._job_dir(job_id), "script-draft.json")

    def _write_job(self, job_id: str) -> None:
        _atomic_json_write(self._status_path(job_id), deepcopy(self._jobs[job_id]))

    def _update_job(self, job_id: str, **updates: Any) -> dict[str, Any]:
        with self._lock:
            job = self._jobs[job_id]
            job.update(updates)
            job["updated_at"] = utc_now()
            self._write_job(job_id)
            return deepcopy(job)

    def _load_job(self, job_id: str) -> dict[str, Any]:
        safe_id = clean_filename(job_id)
        with self._lock:
            if safe_id in self._jobs:
                return self._jobs[safe_id]
            path = self._status_path(safe_id)
            if not path.is_file():
                raise KeyError(job_id)
            job = json.loads(path.read_text(encoding="utf-8"))
            if job.get("state") not in TERMINAL_TRANSCRIPTION_STATES:
                job.update(
                    {
                        "state": "failed",
                        "stage": "Interrupted by an app restart",
                        "error": "The previous job stopped when the app closed. The source audio was preserved; retry the job.",
                        "finished_at": utc_now(),
                        "updated_at": utc_now(),
                    }
                )
                _atomic_json_write(path, job)
            self._jobs[safe_id] = job
            return job

    def active_job(self) -> Optional[dict[str, Any]]:
        with self._lock:
            for job in reversed(list(self._jobs.values())):
                if job.get("state") not in TERMINAL_TRANSCRIPTION_STATES:
                    return deepcopy(job)
        return None

    def list_jobs(self, *, limit: int = 8) -> list[dict[str, Any]]:
        """Return recent durable jobs without exposing local filesystem paths."""

        bounded_limit = max(1, min(50, int(limit)))
        job_ids = {
            path.parent.name
            for path in self.root_dir.glob("*/status.json")
            if path.is_file()
        }
        with self._lock:
            job_ids.update(self._jobs)

        jobs: list[dict[str, Any]] = []
        for job_id in job_ids:
            try:
                job = deepcopy(self._load_job(job_id))
            except (KeyError, json.JSONDecodeError, OSError):
                continue
            job.pop("source_path", None)
            jobs.append(job)
        jobs.sort(
            key=lambda job: str(job.get("updated_at") or job.get("created_at") or ""),
            reverse=True,
        )
        return jobs[:bounded_limit]

    def _copy_source(self, file_object: BinaryIO, destination: Path) -> int:
        total = 0
        destination.parent.mkdir(parents=True, exist_ok=True)
        with destination.open("wb") as output:
            while True:
                chunk = file_object.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > self.max_file_size:
                    raise ValueError(
                        f"The selected file is larger than the {self.max_file_size / (1024 ** 3):.1f} GB transcription limit."
                    )
                output.write(chunk)
        if total <= 0:
            raise ValueError("The selected audio file is empty.")
        return total

    def create_job(
        self,
        file_object: BinaryIO,
        *,
        filename: str,
        diarize: bool = True,
        speaker_count: Optional[int] = None,
        device: str = "auto",
        provider_id: str = DEFAULT_TRANSCRIPTION_PROFILE_ID,
        diarization_provider_id: str = DEFAULT_DIARIZATION_PROFILE_ID,
        language: str = "auto",
        task: str = "transcribe",
        before_inference: Optional[Callable[[], Any]] = None,
    ) -> dict[str, Any]:
        safe_name = clean_filename(filename or "imported-audio.wav")
        extension = Path(safe_name).suffix.lower()
        if extension not in SUPPORTED_AUDIO_EXTENSIONS:
            raise ValueError(
                "Choose WAV, MP3, FLAC, M4A/AAC, OGG/Opus, WebM, AIFF, or MP4 audio."
            )
        if speaker_count is not None and not 1 <= int(speaker_count) <= 8:
            raise ValueError("Speaker count must be between 1 and 8, or left on automatic.")
        profile = self._profile(provider_id)
        diarization_profile = self._diarization_profile(diarization_provider_id)
        requested_language = str(language or "auto").strip().lower()
        requested_task = str(task or "transcribe").strip().lower()
        if requested_task not in profile.tasks:
            raise ValueError(f"{profile.label} does not support the '{requested_task}' task.")
        if not profile.multilingual and requested_language not in {"auto", "en", "english"}:
            raise ValueError(f"{profile.label} supports English audio only.")
        with self._lock:
            active = self.active_job()
            if active:
                raise RuntimeError(
                    f"Transcription job {active['id']} is already {active['state']}. Cancel or finish it before starting another."
                )
            job_id = uuid.uuid4().hex
            source_path = safe_child_path(self._job_dir(job_id), f"source-{safe_name}")
            try:
                size_bytes = self._copy_source(file_object, source_path)
            except Exception:
                if self._job_dir(job_id).exists():
                    shutil.rmtree(self._job_dir(job_id), ignore_errors=True)
                raise
            now = utc_now()
            job = {
                "id": job_id,
                "state": "queued",
                "stage": "Source audio preserved; waiting to start",
                "percent": 1.0,
                "source_filename": safe_name,
                "source_path": str(source_path),
                "source_size_bytes": size_bytes,
                "transcription_profile_id": profile.id,
                "requested_language": requested_language,
                "requested_task": requested_task,
                "diarize": bool(diarize),
                "diarization_provider_id": diarization_profile.id,
                "speaker_count": int(speaker_count) if speaker_count else None,
                "device": str(device or "auto").strip().lower(),
                "created_at": now,
                "started_at": None,
                "updated_at": now,
                "finished_at": None,
                "error": None,
                "warnings": [],
                "result_available": False,
            }
            self._jobs[job_id] = job
            self._cancel_events[job_id] = threading.Event()
            self._write_job(job_id)
        self._launch_job(job_id, before_inference=before_inference)
        return deepcopy(job)

    def _launch_job(self, job_id: str, *, before_inference: Optional[Callable[[], Any]]) -> None:
        thread = threading.Thread(
            target=self._run_job,
            args=(job_id, before_inference),
            name=f"local-transcription-{job_id[:8]}",
            daemon=True,
        )
        with self._lock:
            self._threads[job_id] = thread
        thread.start()

    def _progress(self, job_id: str, percent: float, stage: str) -> None:
        self._update_job(
            job_id,
            percent=round(max(0.0, min(99.0, float(percent))), 1),
            stage=str(stage)[:280],
        )

    @staticmethod
    def _unidentified_segments(segments: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
        rows = []
        for segment in segments:
            row = deepcopy(segment)
            row.update(
                {
                    "speaker_id": "unidentified",
                    "speaker_label": "Unidentified Speaker",
                    "speaker_confidence": None,
                    "diarization_method": "not_available",
                }
            )
            rows.append(row)
        return rows

    def _run_job(self, job_id: str, before_inference: Optional[Callable[[], Any]]) -> None:
        job = self._load_job(job_id)
        cancel_event = self._cancel_events.setdefault(job_id, threading.Event())
        transcriber: Any = None
        try:
            self._update_job(
                job_id,
                state="running",
                stage="Preparing local transcription",
                percent=2.0,
                started_at=utc_now(),
                error=None,
                warnings=[],
            )
            if before_inference:
                before_inference()
            if cancel_event.is_set():
                raise TranscriptionCancelled("Transcription cancelled before model loading")
            transcriber = self.transcriber_factory(
                model_dir=self._model_dir_for_profile(
                    self._profile(job.get("transcription_profile_id"))
                ),
                device=job["device"],
                auto_download=self.auto_download,
                profile=self._profile(job.get("transcription_profile_id")),
            )
            transcribed = transcriber.transcribe(
                Path(job["source_path"]),
                progress=lambda percent, stage: self._progress(job_id, percent, stage),
                cancel_event=cancel_event,
                language=job.get("requested_language") or "auto",
                task=job.get("requested_task") or "transcribe",
            )
            segments = list(transcribed.get("segments") or [])
            if not segments:
                raise RuntimeError(
                    "No clear speech was detected. Check the source audio, reduce background noise, "
                    "or try a cleaner recording. The original file was preserved."
                )
            detected_language = str(transcribed.get("detected_language") or "").lower()

            warnings: list[dict[str, Any]] = []
            diarization_provider: Optional[dict[str, Any]] = None
            diarization_provenance: Optional[dict[str, Any]] = None
            speakers: list[dict[str, Any]] = []
            if job["diarize"]:
                self._progress(job_id, 72.0, "Identifying editable speaker turns")
                try:
                    diarizer = self._create_diarizer(job.get("diarization_provider_id"))
                    diarized = diarizer.diarize(
                        Path(job["source_path"]),
                        segments,
                        speaker_count=job.get("speaker_count"),
                        progress=lambda percent, stage: self._progress(job_id, percent, stage),
                        cancel_event=cancel_event,
                    )
                    segments = list(diarized.get("segments") or segments)
                    speakers = list(diarized.get("speakers") or [])
                    diarization_provider = diarized.get("provider")
                    diarization_provenance = diarized.get("generation_provenance")
                except TranscriptionCancelled:
                    raise
                except Exception as exc:
                    segments = self._unidentified_segments(segments)
                    speakers = [
                        {
                            "id": "unidentified",
                            "label": "Unidentified Speaker",
                            "segment_count": len(segments),
                        }
                    ]
                    warnings.append(
                        {
                            "code": "diarization_failed",
                            "message": (
                                "Speech was transcribed, but the selected speaker-identification provider failed. "
                                "No different provider was substituted. Assign readable roles manually or retry "
                                "with the provider you want."
                            ),
                            "detail": str(exc),
                        }
                    )
            else:
                segments = self._unidentified_segments(segments)
                speakers = [
                    {
                        "id": "unidentified",
                        "label": "Unidentified Speaker",
                        "segment_count": len(segments),
                    }
                ]

            if cancel_event.is_set():
                raise TranscriptionCancelled("Transcription cancelled before saving the editable result")
            self._progress(job_id, 94.0, "Saving the editable transcript")
            result = {
                "schema_version": 1,
                "job_id": job_id,
                "source": {
                    "filename": job["source_filename"],
                    "path": job["source_path"],
                    "size_bytes": job["source_size_bytes"],
                    "preserved": True,
                },
                "language": {
                    "requested": job.get("requested_language") or "auto",
                    "detected": detected_language or job.get("requested_language") or "unknown",
                    "output": (
                        "en"
                        if job.get("requested_task") == "translate"
                        else detected_language or job.get("requested_language") or "unknown"
                    ),
                    "confidence": transcribed.get("language_confidence"),
                    "task": job.get("requested_task") or "transcribe",
                    "production_support": (
                        "speech_translation_to_english"
                        if job.get("requested_task") == "translate"
                        else "multilingual_transcription"
                    ),
                },
                "duration_seconds": transcribed.get("duration_seconds"),
                "transcription_provider": transcribed.get("provider"),
                "transcription_provenance": transcribed.get("generation_provenance") or {},
                "diarization_provider": diarization_provider,
                "diarization_provenance": diarization_provenance or {},
                "speakers": speakers,
                "speaker_assignments": {},
                "segments": segments,
                "warnings": warnings,
                "created_at": utc_now(),
                "updated_at": utc_now(),
            }
            _atomic_json_write(self._result_path(job_id), result)
            state = "completed_with_warnings" if warnings else "completed"
            self._update_job(
                job_id,
                state=state,
                stage=(
                    "Transcript ready; review speaker assignments"
                    if not warnings
                    else "Transcript ready with speaker-identification warnings"
                ),
                percent=100.0,
                finished_at=utc_now(),
                warnings=warnings,
                result_available=True,
            )
        except TranscriptionCancelled as exc:
            self._update_job(
                job_id,
                state="cancelled",
                stage="Transcription cancelled; source audio preserved",
                error=str(exc),
                finished_at=utc_now(),
            )
        except Exception as exc:
            self._update_job(
                job_id,
                state="failed",
                stage="Transcription failed; source audio preserved",
                error=str(exc),
                finished_at=utc_now(),
            )
        finally:
            if transcriber is not None and hasattr(transcriber, "unload"):
                try:
                    transcriber.unload()
                except Exception:
                    pass
            with self._lock:
                self._threads.pop(job_id, None)

    def get_job(self, job_id: str) -> dict[str, Any]:
        return deepcopy(self._load_job(job_id))

    def get_result(self, job_id: str) -> dict[str, Any]:
        self._load_job(job_id)
        path = self._result_path(job_id)
        if not path.is_file():
            raise FileNotFoundError("The transcription result is not ready yet.")
        return json.loads(path.read_text(encoding="utf-8"))

    def cancel_job(self, job_id: str) -> dict[str, Any]:
        job = self._load_job(job_id)
        if job.get("state") in TERMINAL_TRANSCRIPTION_STATES:
            return deepcopy(job)
        event = self._cancel_events.setdefault(job_id, threading.Event())
        event.set()
        return self._update_job(
            job_id,
            state="cancelling",
            stage="Finishing the current audio chunk, then cancelling",
        )

    def retry_job(
        self,
        job_id: str,
        *,
        before_inference: Optional[Callable[[], Any]] = None,
    ) -> dict[str, Any]:
        job = self._load_job(job_id)
        if job.get("state") not in TERMINAL_TRANSCRIPTION_STATES:
            raise RuntimeError("Wait for the active transcription to finish before retrying it.")
        if not Path(job["source_path"]).is_file():
            raise FileNotFoundError("The preserved source audio is missing; import the source file again.")
        self._cancel_events[job_id] = threading.Event()
        self._update_job(
            job_id,
            state="queued",
            stage="Source audio preserved; waiting to retry",
            percent=1.0,
            started_at=None,
            finished_at=None,
            error=None,
            warnings=[],
            result_available=False,
        )
        self._launch_job(job_id, before_inference=before_inference)
        return self.get_job(job_id)

    @staticmethod
    def _clean_role_label(value: Any, fallback: str) -> str:
        label = " ".join(str(value or "").replace("\n", " ").replace("\r", " ").split())
        label = label.strip(" :")[:80]
        return label or fallback

    def update_result(self, job_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        result = self.get_result(job_id)
        assignments = payload.get("speaker_assignments") or {}
        valid_speaker_ids = {str(item.get("id")) for item in result.get("speakers") or []}
        normalized_assignments: dict[str, dict[str, Any]] = {}
        for speaker_id, assignment in assignments.items():
            if str(speaker_id) not in valid_speaker_ids or not isinstance(assignment, dict):
                continue
            original_label = next(
                (
                    str(item.get("label") or "Speaker")
                    for item in result.get("speakers") or []
                    if str(item.get("id")) == str(speaker_id)
                ),
                "Speaker",
            )
            normalized_assignments[str(speaker_id)] = {
                "role_label": self._clean_role_label(assignment.get("role_label"), original_label),
                "prepared_voice_filename": (
                    clean_filename(assignment.get("prepared_voice_filename"))
                    if str(assignment.get("prepared_voice_filename") or "").strip()
                    else ""
                ),
                "updated_at": utc_now(),
            }

        corrections = {
            str(item.get("id")): item
            for item in (payload.get("segments") or [])
            if isinstance(item, dict) and str(item.get("id") or "").strip()
        }
        valid_ids = {str(segment.get("id")) for segment in result.get("segments") or []}
        unknown_ids = sorted(set(corrections) - valid_ids)
        if unknown_ids:
            raise ValueError(f"Unknown transcript segment: {', '.join(unknown_ids[:5])}")
        for segment in result.get("segments") or []:
            correction = corrections.get(str(segment.get("id")))
            if not correction:
                continue
            edited_text = " ".join(str(correction.get("text") or "").split()).strip()
            if not edited_text:
                raise ValueError("Transcript segment text cannot be empty. Delete it from the draft after import if it is not needed.")
            speaker_id = str(correction.get("speaker_id") or segment.get("speaker_id") or "unidentified")
            if speaker_id not in valid_speaker_ids:
                raise ValueError(f"Unknown speaker assignment: {speaker_id}")
            segment["manual_correction"] = {
                "text": edited_text,
                "speaker_id": speaker_id,
                "updated_at": utc_now(),
            }
        result["speaker_assignments"] = normalized_assignments
        result["updated_at"] = utc_now()
        _atomic_json_write(self._result_path(job_id), result)
        return result

    @staticmethod
    def _effective_segment(segment: dict[str, Any]) -> tuple[str, str]:
        correction = segment.get("manual_correction") or {}
        text = str(correction.get("text") or segment.get("text") or "").strip()
        speaker_id = str(correction.get("speaker_id") or segment.get("speaker_id") or "unidentified")
        return text, speaker_id

    def build_script_draft(self, job_id: str, *, title: Optional[str] = None) -> dict[str, Any]:
        result = self.get_result(job_id)
        assignments = result.get("speaker_assignments") or {}
        speaker_lookup = {
            str(speaker.get("id")): str(speaker.get("label") or "Speaker")
            for speaker in result.get("speakers") or []
        }
        lines: list[dict[str, Any]] = []
        for segment in result.get("segments") or []:
            text, speaker_id = self._effective_segment(segment)
            if not text:
                continue
            default_label = speaker_lookup.get(speaker_id, "Unidentified Speaker")
            role_label = self._clean_role_label(
                (assignments.get(speaker_id) or {}).get("role_label"),
                default_label,
            )
            lines.append(
                {
                    "segment_id": segment.get("id"),
                    "role_label": role_label,
                    "text": text,
                    "start": segment.get("start"),
                    "end": segment.get("end"),
                    "confidence": segment.get("confidence"),
                    "speaker_confidence": segment.get("speaker_confidence"),
                }
            )
        if not lines:
            raise RuntimeError("The transcript has no editable speech lines to import.")
        source_stem = Path(str(result.get("source", {}).get("filename") or "transcribed-audio")).stem
        clean_title = self._clean_role_label(title, f"Transcript - {source_stem}")
        script_text = "\n".join(f"{line['role_label']}: {line['text']}" for line in lines)
        draft = {
            "schema_version": 1,
            "title": clean_title,
            "source_job_id": job_id,
            "source_audio_preserved": True,
            "script_text": script_text,
            "lines": lines,
            "created_at": utc_now(),
            "warning": (
                "This is an editable draft. Review every word and speaker role before generation. "
                "Creating it does not overwrite an existing script."
            ),
        }
        _atomic_json_write(self._draft_path(job_id), draft)
        return draft

    def resolve_source_audio(self, job_id: str) -> Path:
        job = self._load_job(job_id)
        path = Path(job["source_path"]).resolve()
        try:
            path.relative_to(self._job_dir(job_id).resolve())
        except ValueError as exc:
            raise RuntimeError("Stored source audio path is outside the transcription job.") from exc
        if not path.is_file():
            raise FileNotFoundError("The preserved source audio is missing.")
        return path

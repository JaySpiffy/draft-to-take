"""Local audio conversion service backed by ffmpeg."""

from __future__ import annotations

import mimetypes
import re
import shutil
import subprocess
import uuid
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from ..config import settings
from ..core.app_paths import AUDIO_TOOLS_DIR
from ..core.path_security import clean_filename, path_is_relative_to, safe_child_path
from ..exceptions import AudioProcessingError, ValidationError


SUPPORTED_INPUT_EXTENSIONS = {
    ".wav",
    ".mp3",
    ".flac",
    ".m4a",
    ".aac",
    ".ogg",
    ".opus",
    ".webm",
    ".aiff",
    ".aif",
}

OUTPUT_FORMATS: dict[str, dict[str, str]] = {
    "wav": {"extension": ".wav", "label": "WAV", "media_type": "audio/wav"},
    "mp3": {"extension": ".mp3", "label": "MP3", "media_type": "audio/mpeg"},
    "flac": {"extension": ".flac", "label": "FLAC", "media_type": "audio/flac"},
    "m4a": {"extension": ".m4a", "label": "M4A/AAC", "media_type": "audio/mp4"},
    "aac": {"extension": ".aac", "label": "AAC", "media_type": "audio/aac"},
    "ogg": {"extension": ".ogg", "label": "OGG Vorbis", "media_type": "audio/ogg"},
    "opus": {"extension": ".opus", "label": "Opus", "media_type": "audio/ogg"},
    "webm": {"extension": ".webm", "label": "WebM/Opus", "media_type": "audio/webm"},
    "aiff": {"extension": ".aiff", "label": "AIFF", "media_type": "audio/aiff"},
}

QUALITY_PRESETS = {
    "small": "Small file",
    "balanced": "Balanced",
    "high": "High quality",
}

SAMPLE_RATES = {
    "auto": None,
    "44100": "44100",
    "48000": "48000",
    "24000": "24000",
    "16000": "16000",
}

CHANNEL_OPTIONS = {"auto": None, "mono": "1", "stereo": "2"}


@dataclass(frozen=True)
class AudioConversionUpload:
    """A single in-memory upload ready for conversion."""

    filename: str
    content: bytes


def _slugify_filename_stem(value: str) -> str:
    stem = re.sub(r"[^A-Za-z0-9_-]+", "_", value.strip())
    stem = re.sub(r"_+", "_", stem).strip("._-")
    return stem or "audio"


def _media_type_for_file(path: Path) -> str:
    return mimetypes.guess_type(str(path))[0] or "application/octet-stream"


class AudioConversionService:
    """Convert user audio files to common formats without cloud services."""

    def __init__(self, root_dir: Path | str = AUDIO_TOOLS_DIR, ffmpeg_binary: str = "ffmpeg"):
        self.root_dir = Path(root_dir)
        self.ffmpeg_binary = ffmpeg_binary
        self.root_dir.mkdir(parents=True, exist_ok=True)

    def get_format_options(self) -> dict[str, Any]:
        """Return UI-friendly option metadata."""
        return {
            "input_extensions": sorted(SUPPORTED_INPUT_EXTENSIONS),
            "output_formats": [
                {
                    "value": key,
                    "label": value["label"],
                    "extension": value["extension"],
                }
                for key, value in OUTPUT_FORMATS.items()
            ],
            "quality_presets": [
                {"value": key, "label": label}
                for key, label in QUALITY_PRESETS.items()
            ],
            "sample_rates": [
                {"value": "auto", "label": "Keep original"},
                {"value": "44100", "label": "44.1 kHz"},
                {"value": "48000", "label": "48 kHz"},
                {"value": "24000", "label": "24 kHz"},
                {"value": "16000", "label": "16 kHz"},
            ],
            "channels": [
                {"value": "auto", "label": "Keep original"},
                {"value": "mono", "label": "Mono"},
                {"value": "stereo", "label": "Stereo"},
            ],
        }

    def convert_files(
        self,
        files: list[AudioConversionUpload],
        *,
        target_format: str,
        quality: str = "balanced",
        normalize: bool = False,
        channels: str = "auto",
        sample_rate: str = "auto",
    ) -> dict[str, Any]:
        """Convert a batch of uploaded files into a single conversion job."""
        if not files:
            raise ValidationError("Choose at least one audio file to convert.")

        target_format = self._clean_target_format(target_format)
        quality = self._clean_quality(quality)
        channels = self._clean_channels(channels)
        sample_rate = self._clean_sample_rate(sample_rate)

        ffmpeg_path = shutil.which(self.ffmpeg_binary)
        if not ffmpeg_path:
            raise AudioProcessingError("ffmpeg is not available in the backend container.")

        job_id = str(uuid.uuid4())
        job_dir = safe_child_path(self.root_dir, job_id)
        input_dir = job_dir / "input"
        output_dir = job_dir / "output"
        input_dir.mkdir(parents=True, exist_ok=True)
        output_dir.mkdir(parents=True, exist_ok=True)

        outputs: list[dict[str, Any]] = []
        failures: list[dict[str, str]] = []
        for index, upload in enumerate(files, start=1):
            try:
                outputs.append(
                    self._convert_single(
                        upload,
                        index=index,
                        ffmpeg_path=ffmpeg_path,
                        input_dir=input_dir,
                        output_dir=output_dir,
                        target_format=target_format,
                        quality=quality,
                        normalize=normalize,
                        channels=channels,
                        sample_rate=sample_rate,
                    )
                )
            except Exception as exc:
                failures.append(
                    {
                        "filename": upload.filename or f"file_{index}",
                        "error": str(exc),
                    }
                )

        if not outputs and failures:
            raise AudioProcessingError(
                "No files could be converted.",
                details={"failures": failures},
            )

        return {
            "job_id": job_id,
            "outputs": outputs,
            "failures": failures,
            "zip_download_url": f"/api/audio-tools/download-zip/{job_id}" if outputs else None,
            "options": {
                "target_format": target_format,
                "quality": quality,
                "normalize": normalize,
                "channels": channels,
                "sample_rate": sample_rate,
            },
        }

    def _convert_single(
        self,
        upload: AudioConversionUpload,
        *,
        index: int,
        ffmpeg_path: str,
        input_dir: Path,
        output_dir: Path,
        target_format: str,
        quality: str,
        normalize: bool,
        channels: str,
        sample_rate: str,
    ) -> dict[str, Any]:
        original_name = clean_filename(upload.filename or f"audio_{index}.wav")
        input_suffix = Path(original_name).suffix.lower()
        if input_suffix not in SUPPORTED_INPUT_EXTENSIONS:
            raise ValidationError(f"Unsupported input format: {input_suffix or 'unknown'}")
        if len(upload.content) > settings.max_file_size:
            raise ValidationError(f"{original_name} is larger than the configured upload limit.")

        input_name = f"{index:03d}_{original_name}"
        input_path = safe_child_path(input_dir, input_name)
        input_path.write_bytes(upload.content)

        output_suffix = OUTPUT_FORMATS[target_format]["extension"]
        output_stem = _slugify_filename_stem(Path(original_name).stem)
        output_name = clean_filename(f"{output_stem}_{target_format}{output_suffix}")
        output_path = safe_child_path(output_dir, output_name)

        command = [
            ffmpeg_path,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(input_path),
        ]
        command.extend(self._build_transform_args(normalize, channels, sample_rate))
        command.extend(self._build_format_args(target_format, quality))
        command.append(str(output_path))

        result = subprocess.run(
            command,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=300,
            check=False,
        )
        if result.returncode != 0:
            message = (result.stderr or result.stdout or "ffmpeg conversion failed").strip()
            raise AudioProcessingError(message[:800])
        if not output_path.is_file():
            raise AudioProcessingError("ffmpeg did not create an output file.")

        return {
            "filename": output_path.name,
            "original_filename": original_name,
            "target_format": target_format,
            "quality": quality,
            "size_bytes": output_path.stat().st_size,
            "media_type": OUTPUT_FORMATS[target_format].get("media_type") or _media_type_for_file(output_path),
            "download_url": f"/api/audio-tools/download/{output_dir.parent.name}/{output_path.name}",
        }

    def _build_transform_args(self, normalize: bool, channels: str, sample_rate: str) -> list[str]:
        args: list[str] = []
        if normalize:
            args.extend(["-af", "loudnorm=I=-16:LRA=11:TP=-1.5"])
        channel_value = CHANNEL_OPTIONS[channels]
        if channel_value:
            args.extend(["-ac", channel_value])
        sample_rate_value = SAMPLE_RATES[sample_rate]
        if sample_rate_value:
            args.extend(["-ar", sample_rate_value])
        return args

    def _build_format_args(self, target_format: str, quality: str) -> list[str]:
        if target_format == "mp3":
            return ["-c:a", "libmp3lame", "-b:a", {"small": "96k", "balanced": "192k", "high": "320k"}[quality]]
        if target_format in {"m4a", "aac"}:
            return ["-c:a", "aac", "-b:a", {"small": "96k", "balanced": "160k", "high": "256k"}[quality]]
        if target_format == "ogg":
            return ["-c:a", "libvorbis", "-q:a", {"small": "2", "balanced": "5", "high": "8"}[quality]]
        if target_format in {"opus", "webm"}:
            return ["-c:a", "libopus", "-b:a", {"small": "64k", "balanced": "96k", "high": "160k"}[quality]]
        if target_format == "flac":
            return ["-c:a", "flac", "-compression_level", {"small": "8", "balanced": "5", "high": "0"}[quality]]
        if target_format == "aiff":
            codec = "pcm_s24be" if quality == "high" else "pcm_s16be"
            return ["-c:a", codec]
        if target_format == "wav":
            codec = "pcm_s24le" if quality == "high" else "pcm_s16le"
            return ["-c:a", codec]
        raise ValidationError(f"Unsupported output format: {target_format}")

    def resolve_output_path(self, job_id: str, filename: str) -> Path:
        """Resolve a converted output path for download."""
        job_dir = safe_child_path(self.root_dir, clean_filename(job_id))
        output_dir = job_dir / "output"
        output_path = safe_child_path(output_dir, filename)
        if not path_is_relative_to(output_path, output_dir) or not output_path.is_file():
            raise ValidationError("Converted file was not found.")
        return output_path

    def build_zip(self, job_id: str) -> Path:
        """Create or refresh a zip containing all converted outputs for a job."""
        job_dir = safe_child_path(self.root_dir, clean_filename(job_id))
        output_dir = job_dir / "output"
        if not output_dir.is_dir():
            raise ValidationError("Conversion job was not found.")

        converted_files = [
            path
            for path in output_dir.iterdir()
            if path.is_file() and path.suffix.lower() != ".zip"
        ]
        if not converted_files:
            raise ValidationError("This conversion job has no downloadable files.")

        zip_path = safe_child_path(output_dir, f"{job_id}.zip")
        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for path in converted_files:
                archive.write(path, arcname=path.name)
        return zip_path

    def _clean_target_format(self, value: str) -> str:
        target_format = str(value or "").strip().lower()
        if target_format not in OUTPUT_FORMATS:
            raise ValidationError("Choose a supported output format.")
        return target_format

    def _clean_quality(self, value: str) -> str:
        quality = str(value or "balanced").strip().lower()
        if quality not in QUALITY_PRESETS:
            raise ValidationError("Choose a supported quality preset.")
        return quality

    def _clean_channels(self, value: str) -> str:
        channels = str(value or "auto").strip().lower()
        if channels not in CHANNEL_OPTIONS:
            raise ValidationError("Choose a supported channel option.")
        return channels

    def _clean_sample_rate(self, value: str) -> str:
        sample_rate = str(value or "auto").strip().lower()
        if sample_rate not in SAMPLE_RATES:
            raise ValidationError("Choose a supported sample rate.")
        return sample_rate

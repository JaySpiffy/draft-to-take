import shutil
import tempfile
import unittest
import wave
import zipfile
from pathlib import Path

from backend.api.exceptions import AudioProcessingError, ValidationError
from backend.api.services.audio_conversion_service import (
    AudioConversionService,
    AudioConversionUpload,
)


def write_tiny_wav(path: Path, duration_seconds: float = 0.15, sample_rate: int = 16000):
    frame_count = max(1, int(duration_seconds * sample_rate))
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(sample_rate)
        handle.writeframes(b"\x00\x00" * frame_count)


class AudioConversionServiceTests(unittest.TestCase):
    def setUp(self):
        if shutil.which("ffmpeg") is None:
            self.skipTest("ffmpeg is not available")

    def test_converts_uploaded_wav_to_mp3_and_builds_zip(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            source_path = root / "source.wav"
            write_tiny_wav(source_path)

            service = AudioConversionService(root_dir=root / "jobs")
            result = service.convert_files(
                [
                    AudioConversionUpload(
                        filename="source.wav",
                        content=source_path.read_bytes(),
                    )
                ],
                target_format="mp3",
                quality="small",
                normalize=True,
                channels="mono",
                sample_rate="16000",
            )

            self.assertEqual(result["options"]["target_format"], "mp3")
            self.assertEqual(result["options"]["quality"], "small")
            self.assertEqual(len(result["outputs"]), 1)
            output = result["outputs"][0]
            self.assertEqual(output["filename"], "source_mp3.mp3")
            self.assertGreater(output["size_bytes"], 0)

            output_path = service.resolve_output_path(result["job_id"], output["filename"])
            self.assertTrue(output_path.is_file())

            zip_path = service.build_zip(result["job_id"])
            self.assertTrue(zip_path.is_file())
            with zipfile.ZipFile(zip_path) as archive:
                self.assertEqual(archive.namelist(), ["source_mp3.mp3"])

    def test_rejects_unsupported_input_format(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = AudioConversionService(root_dir=Path(temp_dir) / "jobs")
            with self.assertRaises(AudioProcessingError) as context:
                service.convert_files(
                    [
                        AudioConversionUpload(
                            filename="notes.txt",
                            content=b"not audio",
                        )
                    ],
                    target_format="mp3",
                )

            self.assertEqual(context.exception.details["failures"][0]["filename"], "notes.txt")

    def test_rejects_unsupported_output_format(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = AudioConversionService(root_dir=Path(temp_dir) / "jobs")
            with self.assertRaises(ValidationError):
                service.convert_files(
                    [AudioConversionUpload(filename="source.wav", content=b"audio")],
                    target_format="exe",
                )

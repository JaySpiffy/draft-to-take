import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

from backend.api.core.path_security import resolve_existing_audio_path
from backend.api.exceptions import ValidationError
from backend.api.routers import audio_process as audio_process_router
from backend.api.routers import frontend as frontend_router
from backend.api.routers import timeline as timeline_router
from backend.api.services.file_service import FileService
from backend.api.services.speaker_service import SpeakerService


class FilePathSecurityTests(unittest.TestCase):
    def build_file_service(self, root: Path) -> FileService:
        patches = [
            patch("backend.api.services.file_service.UPLOAD_DIR", root / "uploads"),
            patch("backend.api.services.file_service.OUTPUT_DIR", root / "outputs"),
            patch("backend.api.services.file_service.SOURCE_CLIPS_DIR", root / "source_clips"),
            patch("backend.api.services.file_service.SPEAKERS_DIR", root / "speakers"),
            patch(
                "backend.api.services.file_service.TEMP_CONVERSATION_SEGMENTS_DIR",
                root / "temp_conversation_segments",
            ),
        ]

        for active_patch in patches:
            active_patch.start()
            self.addCleanup(active_patch.stop)

        return FileService()

    def build_speaker_service(self, root: Path) -> SpeakerService:
        patches = [
            patch("backend.api.services.speaker_service.SPEAKERS_DIR", root / "speakers"),
            patch("backend.api.services.speaker_service.SOURCE_CLIPS_DIR", root / "source_clips"),
        ]

        for active_patch in patches:
            active_patch.start()
            self.addCleanup(active_patch.stop)

        return SpeakerService()

    def test_file_upload_rejects_path_like_categories(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = self.build_file_service(Path(temp_dir))

            with self.assertRaises(ValidationError):
                service.upload_file_from_bytes(
                    file_bytes=b"RIFF",
                    filename="voice.wav",
                    category="../outside",
                )

    def test_file_upload_rejects_path_like_filenames(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = self.build_file_service(Path(temp_dir))

            with self.assertRaises(ValidationError):
                service.upload_file_from_bytes(
                    file_bytes=b"RIFF",
                    filename="../voice.wav",
                    category="audio",
                )

            with self.assertRaises(ValidationError):
                service.upload_file_from_bytes(
                    file_bytes=b"RIFF",
                    filename="voice.wav",
                    category="audio",
                    custom_name="nested/voice",
                )

    def test_file_download_rejects_traversal_filenames(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            service = self.build_file_service(root)
            service.upload_file_from_bytes(b"RIFF", "safe.wav", category="audio")

            with self.assertRaises(ValidationError):
                service.download_file("audio", "../safe.wav")

    def test_file_move_and_copy_reject_path_like_targets(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = self.build_file_service(Path(temp_dir))
            service.upload_file_from_bytes(b"RIFF", "safe.wav", category="audio")

            with self.assertRaises(ValidationError):
                service.move_file("audio", "safe.wav", "../outside")

            with self.assertRaises(ValidationError):
                service.copy_file("audio", "safe.wav", "general", new_name="../copy.wav")

    def test_frontend_asset_resolver_stays_inside_root(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            assets_root = root / "assets"
            assets_root.mkdir()
            (assets_root / "style.css").write_text("body {}", encoding="utf-8")
            (root / "secret.txt").write_text("secret", encoding="utf-8")

            asset_path = frontend_router._resolve_frontend_file(assets_root, "style.css")
            self.assertEqual(asset_path, (assets_root / "style.css").resolve())

            with self.assertRaises(HTTPException):
                frontend_router._resolve_frontend_file(assets_root, "../secret.txt")

    def test_speaker_service_rejects_path_like_speaker_names(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            service = self.build_speaker_service(root)
            (root / "speakers" / "Nova.wav").write_bytes(b"RIFF")
            source_path = root / "source.wav"
            source_path.write_bytes(b"RIFF")

            with self.assertRaises(ValidationError):
                service.get_speaker_info("../Nova.wav")

            with self.assertRaises(ValidationError):
                service.upload_speaker(str(source_path), custom_name="nested/Nova")

    def test_audio_path_resolver_rejects_traversal(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            audio_root = root / "audio"
            audio_root.mkdir()
            (audio_root / "safe.wav").write_bytes(b"RIFF")
            (root / "secret.wav").write_bytes(b"RIFF")

            self.assertEqual(resolve_existing_audio_path("safe.wav", [audio_root]), (audio_root / "safe.wav").resolve())
            self.assertIsNone(resolve_existing_audio_path("../secret.wav", [audio_root]))

    def test_timeline_export_output_rejects_path_like_filename(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            output_root = Path(temp_dir) / "outputs"
            output_root.mkdir()

            with patch("backend.api.routers.timeline.OUTPUT_DIR", output_root):
                output_filename, output_path = timeline_router._resolve_timeline_export_output(
                    "scene-mix",
                    "wav",
                )
                self.assertEqual(output_filename, "scene-mix.wav")
                self.assertEqual(output_path, (output_root / "scene-mix.wav").resolve())

                with self.assertRaises(ValidationError):
                    timeline_router._resolve_timeline_export_output("../speakers/private", "wav")

    def test_audio_trim_rejects_public_url_traversal(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            outputs = root / "outputs"
            temp_segments = root / "temp_conversation_segments"
            speakers = root / "speakers"
            for directory in [outputs, temp_segments, speakers]:
                directory.mkdir()
            (outputs / "safe.wav").write_bytes(b"RIFF")

            patches = [
                patch("backend.api.routers.audio_process.OUTPUT_DIR", outputs),
                patch("backend.api.routers.audio_process.TEMP_CONVERSATION_SEGMENTS_DIR", temp_segments),
                patch("backend.api.routers.audio_process.SPEAKERS_DIR", speakers),
            ]
            for active_patch in patches:
                active_patch.start()
                self.addCleanup(active_patch.stop)

            self.assertEqual(
                audio_process_router._resolve_trim_audio_file("/api/assets/audio/safe.wav"),
                (outputs / "safe.wav").resolve(),
            )
            with self.assertRaises(ValidationError):
                audio_process_router._resolve_trim_audio_file("/api/assets/audio/../speakers/private.wav")

    def test_conversation_results_blocks_out_of_root_stored_audio_paths(self):
        import asyncio
        from types import SimpleNamespace
        from backend.api.exceptions import AudioProcessingError, FileNotFoundError
        from backend.api.routers import conversation_results as cr_router

        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            outputs = root / "outputs"
            temp_segments = root / "temp_segments"
            temp_root = root / "temp"
            uploads = root / "uploads"
            for d in (outputs, temp_segments, temp_root, uploads):
                d.mkdir()
            secret_wav = root / "outside_secret.wav"
            secret_wav.write_bytes(b"RIFF")

            fake_service = SimpleNamespace(
                get_conversation_status=lambda _cid: {
                    "status": "completed",
                    "concatenation_completed": True,
                    "concatenated_audio_path": str(secret_wav),
                    "lines": [{"versions": [{"audio_path": str(secret_wav)}]}],
                }
            )
            fake_req = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(conversation_service=fake_service)))

            for patch_target, d in (
                ("backend.api.routers.conversation_results.OUTPUT_DIR", outputs),
                ("backend.api.routers.conversation_results.TEMP_CONVERSATION_SEGMENTS_DIR", temp_segments),
                ("backend.api.routers.conversation_results.TEMP_DIR", temp_root),
                ("backend.api.routers.conversation_results.UPLOAD_DIR", uploads),
            ):
                p = patch(patch_target, d)
                p.start()
                self.addCleanup(p.stop)

            with self.assertRaises((FileNotFoundError, AudioProcessingError)):
                asyncio.run(cr_router.download_conversation("conv-1", fake_req))

            with self.assertRaises((FileNotFoundError, AudioProcessingError)):
                asyncio.run(cr_router.download_line_version("conv-1", 0, 0, fake_req))

    def test_general_exception_handler_redacts_secrets_and_internal_errors_by_default(self):
        import asyncio
        import json
        from types import SimpleNamespace
        import backend.main as backend_main

        fake_req = SimpleNamespace(
            method="POST",
            url=SimpleNamespace(path="/api/script-assistant/settings"),
            _body=b'{"api_key":"sk-SUPER-SECRET-TOKEN-1234567890"}',
        )
        with patch.object(backend_main.settings, "debug", False), self.assertLogs(backend_main.logger, level="ERROR") as captured:
            resp = asyncio.run(backend_main.general_exception_handler(fake_req, RuntimeError("/internal/secret/path")))

        logged = "\n".join(captured.output)
        self.assertNotIn("sk-SUPER-SECRET-TOKEN-1234567890", logged)
        payload = json.loads(resp.body.decode("utf-8"))
        self.assertNotIn("/internal/secret/path", json.dumps(payload))


if __name__ == "__main__":
    unittest.main()

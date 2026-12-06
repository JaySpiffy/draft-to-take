import hashlib
import importlib.util
import io
import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock


REPO_ROOT = Path(__file__).resolve().parents[2]
MODULE_PATH = REPO_ROOT / "backend" / "api" / "services" / "app_update_service.py"
SPEC = importlib.util.spec_from_file_location("native_app_update_service_test", MODULE_PATH)
MODULE = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(MODULE)


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *_args):
        self.close()

    def geturl(self):
        return "https://github.com/JaySpiffy/draft-to-take/releases/download/test/setup.exe"


class NativeAppUpdateServiceTests(unittest.TestCase):
    def make_service(self, temp_dir: str):
        root = Path(temp_dir)
        installer = root / "installer" / "windows-native"
        installer.mkdir(parents=True)
        (installer / "update-channel.json").write_text(
            json.dumps(
                {
                    "channel": "test",
                    "current_version": "3.0.0-beta.19",
                    "manifest_url": "https://github.com/JaySpiffy/draft-to-take/releases/latest/download/draft-to-take-update.json",
                    "release_page_url": "https://github.com/JaySpiffy/draft-to-take/releases/latest",
                    "allowed_download_hosts": [
                        "github.com",
                        "objects.githubusercontent.com",
                        "release-assets.githubusercontent.com",
                    ],
                }
            ),
            encoding="utf-8",
        )
        return MODULE.NativeAppUpdateService(repo_root=root)

    def manifest(self, payload: bytes = b"verified installer"):
        return {
            "version": "3.0.0-beta.20",
            "installer_url": "https://github.com/JaySpiffy/draft-to-take/releases/download/test/setup.exe",
            "release_notes_url": "https://github.com/JaySpiffy/draft-to-take/releases/tag/test",
            "sha256": hashlib.sha256(payload).hexdigest(),
            "size_bytes": len(payload),
        }

    def test_version_order_handles_beta_and_dev_builds(self):
        self.assertGreater(MODULE.version_key("3.0.0-beta.20"), MODULE.version_key("3.0.0-beta.20-dev"))
        self.assertGreater(MODULE.version_key("3.0.0"), MODULE.version_key("3.0.0-beta.99"))

    def test_manifest_rejects_unapproved_download_host(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = self.make_service(temp_dir)
            manifest = {**self.manifest(), "installer_url": "https://example.com/setup.exe"}
            with self.assertRaisesRegex(ValueError, "approved"):
                service.validate_manifest(manifest, service.load_channel())

    def test_check_reports_newer_verified_version(self):
        with tempfile.TemporaryDirectory() as temp_dir, mock.patch.dict(
            os.environ, {"DRAFT_TO_TAKE_RUNTIME_MODE": "native"}
        ):
            service = self.make_service(temp_dir)
            with mock.patch.object(service, "_fetch_json", return_value=self.manifest()):
                status = service.check_for_update()

        self.assertTrue(status["update_available"])
        self.assertEqual("3.0.0-beta.20", status["version"])

    def test_download_must_match_size_and_sha_before_launch(self):
        payload = b"verified installer"
        with tempfile.TemporaryDirectory() as temp_dir, mock.patch.dict(
            os.environ,
            {
                "DRAFT_TO_TAKE_RUNTIME_MODE": "native",
                "DRAFT_TO_TAKE_UPDATE_DIR": temp_dir,
            },
        ):
            service = self.make_service(temp_dir)
            service._manifest = {**self.manifest(payload), "update_available": True}
            with mock.patch.object(MODULE, "urlopen", return_value=FakeResponse(payload)):
                job = service.start_download()
                deadline = time.time() + 5
                while time.time() < deadline:
                    job = service.get_job(job["id"])
                    if job["state"] in MODULE.TERMINAL_STATES:
                        break
                    time.sleep(0.02)

            self.assertEqual("completed", job["state"])
            self.assertEqual(100.0, job["percent"])
            self.assertTrue(Path(job["path"]).is_file())
            with mock.patch.object(MODULE.subprocess, "Popen") as popen:
                launched = service.launch_installer(job["id"])
            self.assertTrue(launched["launched"])
            popen.assert_called_once()


if __name__ == "__main__":
    unittest.main()

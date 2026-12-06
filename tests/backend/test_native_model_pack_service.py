import importlib.util
import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parents[2]
MODULE_PATH = REPO_ROOT / "backend" / "api" / "services" / "model_pack_service.py"


def load_service_class():
    spec = importlib.util.spec_from_file_location("native_model_pack_service_test", MODULE_PATH)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module.NativeModelPackService


NativeModelPackService = load_service_class()


class NativeModelPackServiceTests(unittest.TestCase):
    def make_service(self, temp_dir: str, helper_body: str) -> NativeModelPackService:
        root = Path(temp_dir)
        installer = root / "installer" / "windows-native"
        scripts = installer / "scripts"
        scripts.mkdir(parents=True)
        (installer / "model-packs.json").write_text(
            json.dumps(
                {
                    "groups": {"full-studio": ["core"]},
                    "packs": [{"id": "core", "label": "Core"}],
                }
            ),
            encoding="utf-8",
        )
        (scripts / "install_model_packs.py").write_text(helper_body, encoding="utf-8")
        return NativeModelPackService(repo_root=root)

    def test_docker_runtime_reports_manager_unavailable(self):
        with tempfile.TemporaryDirectory() as temp_dir, mock.patch.dict(
            os.environ, {"DRAFT_TO_TAKE_RUNTIME_MODE": "docker"}
        ):
            service = self.make_service(temp_dir, "print('unused')")
            status = service.get_status()

        self.assertFalse(status["available"])
        self.assertEqual("docker", status["runtime_mode"])
        self.assertEqual([], status["packs"])

    def test_status_uses_allowlisted_helper_contract(self):
        helper = """
import json, sys
if '--status' in sys.argv:
    print(json.dumps([{'id': 'core', 'state': 'installed', 'installed': True, 'path': 'models/core'}]))
"""
        with tempfile.TemporaryDirectory() as temp_dir, mock.patch.dict(
            os.environ, {"DRAFT_TO_TAKE_RUNTIME_MODE": "native"}
        ):
            service = self.make_service(temp_dir, helper)
            status = service.get_status(["core"])

        self.assertTrue(status["available"])
        self.assertEqual("installed", status["packs"][0]["state"])

    def test_unknown_pack_is_rejected_before_subprocess(self):
        with tempfile.TemporaryDirectory() as temp_dir, mock.patch.dict(
            os.environ, {"DRAFT_TO_TAKE_RUNTIME_MODE": "native"}
        ):
            service = self.make_service(temp_dir, "print('unused')")
            with self.assertRaisesRegex(ValueError, "Unknown model pack"):
                service.start_install(["not-real"])

    def test_install_job_reaches_completed_state_and_keeps_log(self):
        helper = """
import json
print('@@DTT_MODEL_PROGRESS@@' + json.dumps({'event': 'pack_started', 'action': 'install', 'pack_id': 'core', 'label': 'Core', 'index': 1, 'total': 1, 'download_size_bytes': 1024}))
print('[models] Downloading Core')
print('@@DTT_MODEL_PROGRESS@@' + json.dumps({'event': 'pack_completed', 'action': 'install', 'pack_id': 'core', 'label': 'Core', 'index': 1, 'total': 1, 'download_size_bytes': 1024}))
print('[models] Core ready')
"""
        with tempfile.TemporaryDirectory() as temp_dir, mock.patch.dict(
            os.environ, {"DRAFT_TO_TAKE_RUNTIME_MODE": "native"}
        ):
            service = self.make_service(temp_dir, helper)
            job = service.start_install(["core"])
            deadline = time.time() + 5
            while time.time() < deadline:
                job = service.get_job(job["id"])
                if job["state"] in {"completed", "failed", "cancelled"}:
                    break
                time.sleep(0.02)

        self.assertEqual("completed", job["state"])
        self.assertTrue(any("Core ready" in line for line in job["log"]))
        self.assertEqual(100.0, job["progress"]["percent"])
        self.assertEqual(1024, job["progress"]["download_size_bytes"])

    def test_remove_job_uses_allowlisted_remove_flag(self):
        helper = """
import json, sys
assert '--remove' in sys.argv
print('@@DTT_MODEL_PROGRESS@@' + json.dumps({'event': 'pack_completed', 'action': 'remove', 'pack_id': 'core', 'label': 'Core', 'index': 1, 'total': 1}))
"""
        with tempfile.TemporaryDirectory() as temp_dir, mock.patch.dict(
            os.environ, {"DRAFT_TO_TAKE_RUNTIME_MODE": "native"}
        ):
            service = self.make_service(temp_dir, helper)
            job = service.start_remove(["core"])
            deadline = time.time() + 5
            while time.time() < deadline:
                job = service.get_job(job["id"])
                if job["state"] in {"completed", "failed", "cancelled"}:
                    break
                time.sleep(0.02)

        self.assertEqual("completed", job["state"])
        self.assertEqual("remove", job["action"])
        self.assertEqual(100.0, job["progress"]["percent"])


if __name__ == "__main__":
    unittest.main()

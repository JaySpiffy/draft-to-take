import importlib.util
import os
import json
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock


REPO_ROOT = Path(__file__).resolve().parents[2]
MODULE_PATH = REPO_ROOT / "installer" / "windows-native" / "scripts" / "install_model_packs.py"


def load_model_pack_module(snapshot_download=None):
    fake_hub = types.ModuleType("huggingface_hub")
    fake_hub.hf_hub_download = mock.Mock()
    fake_hub.snapshot_download = snapshot_download or mock.Mock()
    spec = importlib.util.spec_from_file_location("native_model_packs", MODULE_PATH)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    with mock.patch.dict(sys.modules, {"huggingface_hub": fake_hub}):
        spec.loader.exec_module(module)
    return module


class NativeModelPackContractTests(unittest.TestCase):
    def setUp(self):
        self.pack = {
            "id": "test-pack",
            "label": "Test Pack",
            "kind": "hf_snapshot_local",
            "repo_id": "example/test-pack",
            "revision": "fixed-revision",
            "target_relative_to_shared": "models/test-pack",
            "required_files": [
                {"path": "config.json", "min_bytes": 1},
                {"path": "weights/model.safetensors", "min_bytes": 8},
            ],
        }

    def test_empty_snapshot_directory_is_missing(self):
        module = load_model_pack_module()
        with tempfile.TemporaryDirectory() as temp_dir, mock.patch.dict(
            os.environ, {"DRAFT_TO_TAKE_SHARED_DIR": temp_dir}
        ):
            target = Path(temp_dir) / "models" / "test-pack"
            target.mkdir(parents=True)

            status = module.pack_status(self.pack, REPO_ROOT)

        self.assertEqual("missing", status["state"])
        self.assertFalse(status["installed"])
        self.assertIn("config.json", status["missing_files"])

    def test_incomplete_snapshot_is_partial_not_installed(self):
        module = load_model_pack_module()
        with tempfile.TemporaryDirectory() as temp_dir, mock.patch.dict(
            os.environ, {"DRAFT_TO_TAKE_SHARED_DIR": temp_dir}
        ):
            target = Path(temp_dir) / "models" / "test-pack"
            target.mkdir(parents=True)
            (target / "config.json").write_text("{}", encoding="utf-8")

            status = module.pack_status(self.pack, REPO_ROOT)

        self.assertEqual("partial", status["state"])
        self.assertFalse(status["installed"])
        self.assertIn("weights/model.safetensors", status["missing_files"])

    def test_undersized_weight_is_partial(self):
        module = load_model_pack_module()
        with tempfile.TemporaryDirectory() as temp_dir, mock.patch.dict(
            os.environ, {"DRAFT_TO_TAKE_SHARED_DIR": temp_dir}
        ):
            target = Path(temp_dir) / "models" / "test-pack"
            (target / "weights").mkdir(parents=True)
            (target / "config.json").write_text("{}", encoding="utf-8")
            (target / "weights" / "model.safetensors").write_bytes(b"short")

            status = module.pack_status(self.pack, REPO_ROOT)

        self.assertEqual("partial", status["state"])
        self.assertEqual("weights/model.safetensors", status["undersized_files"][0]["path"])

    def test_complete_snapshot_is_installed(self):
        module = load_model_pack_module()
        with tempfile.TemporaryDirectory() as temp_dir, mock.patch.dict(
            os.environ, {"DRAFT_TO_TAKE_SHARED_DIR": temp_dir}
        ):
            target = Path(temp_dir) / "models" / "test-pack"
            (target / "weights").mkdir(parents=True)
            (target / "config.json").write_text("{}", encoding="utf-8")
            (target / "weights" / "model.safetensors").write_bytes(b"complete")

            status = module.pack_status(self.pack, REPO_ROOT)

        self.assertEqual("installed", status["state"])
        self.assertTrue(status["installed"])

    def test_install_rejects_snapshot_download_that_finishes_incomplete(self):
        module = load_model_pack_module(snapshot_download=mock.Mock(return_value="unused"))
        with tempfile.TemporaryDirectory() as temp_dir, mock.patch.dict(
            os.environ, {"DRAFT_TO_TAKE_SHARED_DIR": temp_dir}
        ):
            with self.assertRaisesRegex(RuntimeError, "download is incomplete"):
                module.install_hf_snapshot_local(self.pack)

    def test_optional_manager_owned_snapshot_can_be_removed_safely(self):
        module = load_model_pack_module()
        pack = {
            **self.pack,
            "required": False,
        }
        with tempfile.TemporaryDirectory() as temp_dir, mock.patch.dict(
            os.environ, {"DRAFT_TO_TAKE_SHARED_DIR": temp_dir}
        ):
            target = Path(temp_dir) / "models" / "test-pack"
            target.mkdir(parents=True)
            (target / "payload.bin").write_bytes(b"payload")
            removed = module.remove_pack(pack)

        self.assertEqual(target, removed)
        self.assertFalse(target.exists())

    def test_required_pack_cannot_be_removed(self):
        module = load_model_pack_module()
        with self.assertRaisesRegex(RuntimeError, "required"):
            module.remove_pack({**self.pack, "required": True})


if __name__ == "__main__":
    unittest.main()

import importlib.util
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


REPO_ROOT = Path(__file__).resolve().parents[2]


def load_module(name: str, path: Path):
    import sys

    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


class FakeMossOutput:
    sample_rate = 100

    def __init__(self):
        import numpy as np

        self.audios = np.full((1, 1, 150), 0.25, dtype=np.float32)


class FakeMossPipeline:
    def __init__(self):
        self.calls = []

    def __call__(self, **kwargs):
        self.calls.append(kwargs)
        return FakeMossOutput()


class SoundServiceCommonTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.common = load_module("sound_service_common", REPO_ROOT / "docker" / "sound_service_common.py")

    def test_fit_audio_duration_trims_and_loops(self):
        import numpy as np

        trimmed = self.common.fit_audio_duration(np.ones(200, dtype=np.float32), 1.0, 100)
        looped = self.common.fit_audio_duration(np.ones(20, dtype=np.float32), 1.0, 100, loop=True)
        self.assertEqual(trimmed.shape[0], 100)
        self.assertEqual(looped.shape[0], 100)

    def test_unique_wav_path_does_not_replace_existing_audio(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            directory = Path(temp_dir)
            first = self.common.unique_wav_path(directory, "door slam", 1)
            first.write_bytes(b"existing")
            second = self.common.unique_wav_path(directory, "door slam", 1)
            self.assertNotEqual(first, second)


class MossSidecarTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import sys

        common = load_module("sound_service_common", REPO_ROOT / "docker" / "sound_service_common.py")
        sys.modules["sound_service_common"] = common
        cls.module = load_module("moss_sfx_service_under_test", REPO_ROOT / "docker" / "moss_sfx_service.py")

    def test_generate_item_writes_moss_metadata_without_fallback(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            directory = Path(temp_dir)
            pipeline = FakeMossPipeline()
            request = self.module.GenerateRequest(
                prompt="heavy wooden door closes",
                category="sfx",
                duration=1.0,
                take_count=1,
            )
            with patch.object(self.module, "SFX_DIR", directory), patch.object(
                self.module, "load_pipeline", return_value=pipeline
            ):
                assets = self.module.generate_item(request)

            self.assertEqual(len(assets), 1)
            self.assertEqual(assets[0]["engine"], "moss-soundeffect-v2")
            self.assertTrue((directory / assets[0]["filename"]).is_file())
            metadata = (directory / f"{assets[0]['filename']}.json").read_text(encoding="utf-8")
            self.assertIn("OpenMOSS-Team/MOSS-SoundEffect-v2.0", metadata)

    def test_music_category_is_rejected_by_moss_contract(self):
        with self.assertRaises(Exception):
            self.module.GenerateRequest(prompt="music", category="music")


class AceMusicSidecarTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import sys

        common = load_module("sound_service_common", REPO_ROOT / "docker" / "sound_service_common.py")
        sys.modules["sound_service_common"] = common
        cls.module = load_module("ace_music_service_under_test", REPO_ROOT / "docker" / "ace_music_service.py")

    def test_sfx_category_is_rejected_by_music_contract(self):
        with self.assertRaises(Exception):
            self.module.GenerateRequest(prompt="door", category="sfx")

    def test_unload_is_non_blocking_while_generation_runs(self):
        self.assertTrue(self.module._generation_lock.acquire(blocking=False))
        try:
            result = self.module.unload()
        finally:
            self.module._generation_lock.release()
        self.assertEqual(result["status"], "busy")
        self.assertFalse(result["unloaded"])


if __name__ == "__main__":
    unittest.main()

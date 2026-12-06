import importlib.util
import tempfile
import unittest
from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parents[2]
MODULE_PATH = REPO_ROOT / "docker" / "download_models.py"


def load_download_models_module():
    spec = importlib.util.spec_from_file_location("download_models", MODULE_PATH)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


class ModelDownloadBootstrapContractTests(unittest.TestCase):
    def test_build_required_paths_accepts_current_official_bundle_layout(self):
        module = load_download_models_module()

        with tempfile.TemporaryDirectory() as temp_dir:
            model_dir = Path(temp_dir) / "checkpoints"
            model_dir.mkdir()
            (model_dir / "config.yaml").write_text(
                """
dataset:
  bpe_model: bpe.model
gpt_checkpoint: gpt.pth
s2mel_checkpoint: s2mel.pth
emo_matrix: feat2.pt
spk_matrix: feat1.pt
w2v_stat: wav2vec2bert_stats.pt
qwen_emo_path: qwen0.6bemo4-merge/
vocoder:
  type: bigvgan
  name: nvidia/bigvgan_v2_22khz_80band_256x
""".strip(),
                encoding="utf-8",
            )
            for relative_path in (
                "bpe.model",
                "gpt.pth",
                "s2mel.pth",
                "feat2.pt",
                "feat1.pt",
                "wav2vec2bert_stats.pt",
            ):
                (model_dir / relative_path).write_text("ok", encoding="utf-8")
            (model_dir / "qwen0.6bemo4-merge").mkdir()

            required_paths = module.build_required_paths(model_dir)

            self.assertIn(model_dir / "config.yaml", required_paths)
            self.assertIn(model_dir / "qwen0.6bemo4-merge", required_paths)
            self.assertTrue(all(path.name != "bigvgan.pth" for path in required_paths))
            self.assertFalse(module.needs_download(model_dir))

    def test_build_required_paths_still_supports_legacy_bigvgan_checkpoint(self):
        module = load_download_models_module()

        with tempfile.TemporaryDirectory() as temp_dir:
            model_dir = Path(temp_dir) / "checkpoints"
            model_dir.mkdir()
            (model_dir / "config.yaml").write_text(
                """
dataset:
  bpe_model: bpe.model
gpt_checkpoint: gpt.pth
s2mel_checkpoint: s2mel.pth
bigvgan_checkpoint: bigvgan.pth
emo_matrix: feat2.pt
spk_matrix: feat1.pt
w2v_stat: wav2vec2bert_stats.pt
qwen_emo_path: qwen0.6bemo4-merge/
""".strip(),
                encoding="utf-8",
            )

            required_paths = module.build_required_paths(model_dir)

            self.assertIn(model_dir / "bigvgan.pth", required_paths)


if __name__ == "__main__":
    unittest.main()

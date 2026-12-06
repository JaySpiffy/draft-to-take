from __future__ import annotations

import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MODULE_PATH = ROOT / "tools" / "check_open_source_release.py"
SPEC = importlib.util.spec_from_file_location("check_open_source_release", MODULE_PATH)
assert SPEC and SPEC.loader
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def _seed_minimal_valid_tree(base: Path) -> None:
    (base / "LICENSE").write_text("Apache License, Version 2.0\n", encoding="utf-8")
    (base / "NOTICE").write_text(
        "Any modifications made to the original model in this Derivative Work are not "
        "endorsed by bilibili. Includes Amphion and BigVGAN notices.\n",
        encoding="utf-8",
    )
    (base / "LICENSE_SCOPE.md").write_text(
        "Apache License, Version 2.0 applies outside backend/indextts/.\n",
        encoding="utf-8",
    )
    indextts = base / "backend" / "indextts"
    indextts.mkdir(parents=True, exist_ok=True)
    (indextts / "LICENSE").write_text("bilibili Model Use License Agreement\n", encoding="utf-8")
    compliance = base / "compliance"
    compliance.mkdir(parents=True, exist_ok=True)
    (compliance / "model-registry.json").write_text(
        json.dumps(
            {
                "models": [
                    {
                        "id": "demo-model",
                        "revision": "a" * 40,
                        "weights_bundled": False,
                    }
                ]
            }
        ),
        encoding="utf-8",
    )


class CheckOpenSourceReleaseTests(unittest.TestCase):
    def test_current_repository_passes_gate(self) -> None:
        self.assertEqual(MODULE.audit_open_source_tree(ROOT), [])

    def test_minimal_valid_tree_passes_strict_public_gate(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tree = Path(tmp)
            _seed_minimal_valid_tree(tree)
            self.assertEqual(MODULE.audit_open_source_tree(tree, strict_public_tree=True), [])

    def test_detects_personal_paths_and_forbidden_weights(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tree = Path(tmp)
            _seed_minimal_valid_tree(tree)
            sample_home = "C:" + "\\Users\\" + "alice\\secret.txt"
            (tree / "notes.md").write_text(f"Leaked path {sample_home}", encoding="utf-8")
            (tree / "weights.safetensors").write_bytes(b"weights")

            issues = MODULE.audit_open_source_tree(tree, strict_public_tree=True)
            self.assertTrue(any("Personal workstation path detected in notes.md" in item for item in issues))
            self.assertTrue(any("Unexpected model/key binary in source tree: weights.safetensors" in item for item in issues))


if __name__ == "__main__":
    unittest.main()

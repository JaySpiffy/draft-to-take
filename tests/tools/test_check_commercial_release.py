from __future__ import annotations

import importlib.util
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
MODULE_PATH = ROOT / "tools" / "check_commercial_release.py"
SPEC = importlib.util.spec_from_file_location("check_commercial_release", MODULE_PATH)
assert SPEC and SPEC.loader
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def test_current_defaults_match_commercial_policy() -> None:
    assert MODULE.audit_repository(ROOT) == []


def test_installer_pack_can_use_recorded_runtime_conversion() -> None:
    model = {
        "repo_id": "source/model",
        "revision": "a" * 40,
        "runtime_model_id": "runtime/conversion",
        "runtime_model_revision": "b" * 40,
    }

    assert MODULE.model_artifact_matches_registry(
        {"repo_id": "runtime/conversion", "revision": "b" * 40},
        model,
    )
    assert not MODULE.model_artifact_matches_registry(
        {"repo_id": "runtime/conversion", "revision": "a" * 40},
        model,
    )


def test_staging_rejects_noncommercial_runtime(tmp_path: Path) -> None:
    forbidden = tmp_path / "docker" / "omnivoice_service.py"
    forbidden.parent.mkdir(parents=True)
    forbidden.write_text("research-only", encoding="utf-8")

    issues = MODULE.audit_staging(ROOT, tmp_path, commercial_package=True)

    assert "Forbidden commercial staging path exists: docker/omnivoice_service.py" in issues

#!/usr/bin/env python3
"""Automated pre-release gate for Draft to Take open-source snapshots and PRs."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REVISION_RE = re.compile(r"^[0-9a-f]{40}$")
SECRET_RE = re.compile(
    r"(sk-[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|"
    r"github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z\-_]{30,})"
)
# Catch concrete workstation home paths while allowing generic documentation examples like C:/Users/you/...
PERSONAL_PATH_RE = re.compile(
    r"(C:\\Users\\(?!you\b|Public\b|Default\b|All Users\b)[A-Za-z0-9._-]+|"
    r"/Users/(?!you\b|shared\b)[A-Za-z0-9._-]+)",
    re.IGNORECASE,
)
FORBIDDEN_EXTS = {".pth", ".safetensors", ".gguf", ".onnx", ".key"}
ALLOWED_MODEL_ARTIFACTS = {
    "backend/indextts/utils/maskgct/models/codec/facodec/modules/JDC/bst.t7",
    "backend/indextts/utils/maskgct/models/tts/maskgct/ckpt/wav2vec2bert_stats.pt",
}
BILIBILI_DISCLAIMER_SNIPPET = (
    "Any modifications made to the original model in this Derivative Work are not"
)


def iter_candidate_files(root: Path) -> list[Path]:
    if (root / ".git").exists():
        proc = subprocess.run(
            ["git", "-C", str(root), "ls-files"],
            capture_output=True,
            text=True,
            check=True,
        )
        return [root / rel for rel in proc.stdout.splitlines() if rel.strip() and (root / rel).is_file()]

    ignored_top = {
        ".git",
        "shared",
        "node_modules",
        "__pycache__",
        ".pytest_cache",
        ".runtime",
        ".venv",
        "output",
        "outputs",
        "release",
        ".playwright-cli",
        ".playwright-mcp",
    }
    files: list[Path] = []
    for p in root.rglob("*"):
        rel_parts = p.relative_to(root).parts
        if any(part in ignored_top or part == "node_modules" or part == "__pycache__" for part in rel_parts):
            continue
        if p.is_file():
            files.append(p)
    return files


def audit_open_source_tree(root: Path, *, strict_public_tree: bool = False) -> list[str]:
    issues: list[str] = []

    root_license = root / "LICENSE"
    notice_file = root / "NOTICE"
    indextts_license = root / "backend" / "indextts" / "LICENSE"
    license_scope = root / "LICENSE_SCOPE.md"

    if not root_license.is_file() or "Apache License" not in root_license.read_text(encoding="utf-8", errors="ignore"):
        issues.append("Root LICENSE must contain the Apache License, Version 2.0.")
    if not notice_file.is_file():
        issues.append("Root NOTICE file is missing.")
    else:
        notice_txt = notice_file.read_text(encoding="utf-8", errors="ignore")
        if BILIBILI_DISCLAIMER_SNIPPET not in notice_txt:
            issues.append("Root NOTICE is missing the required Bilibili Section 4.1(a) disclaimer.")
        if "Amphion" not in notice_txt or "BigVGAN" not in notice_txt:
            issues.append("Root NOTICE is missing upstream Amphion/MaskGCT or BigVGAN attributions.")
    if not indextts_license.is_file() or "bilibili Model Use License Agreement" not in indextts_license.read_text(encoding="utf-8", errors="ignore"):
        issues.append("backend/indextts/LICENSE must retain the bilibili Model Use License Agreement.")
    if not license_scope.is_file() or "Apache License, Version 2.0" not in license_scope.read_text(encoding="utf-8", errors="ignore"):
        issues.append("LICENSE_SCOPE.md must document the Apache-2.0 + IndexTTS2 license split.")

    registry_path = root / "compliance" / "model-registry.json"
    if not registry_path.is_file():
        issues.append("compliance/model-registry.json is missing.")
    else:
        registry = json.loads(registry_path.read_text(encoding="utf-8"))
        for model in registry.get("models", []):
            mid = model.get("id", "<unknown>")
            if not REVISION_RE.fullmatch(str(model.get("revision", ""))):
                issues.append(f"Model {mid} is missing a 40-character SHA revision pin.")
            if model.get("weights_bundled"):
                issues.append(f"Model {mid} cannot have weights_bundled=true.")

    private_only_prefixes = (
        ".codex/",
        "docs/archive/",
        "docs/product/AGENT_HANDOVER",
        "docs/product/AI_HANDOVER",
        "docs/product/COMMERCIAL_RELEASE_PLAN.md",
        "docs/product/SOURCE_OWNERSHIP_AND_PACKAGING_PLAN.md",
        "docs/product/PUBLIC_DISTRIBUTION_EXPOSURE_AUDIT.md",
        "tools/prepare_draft_to_take_private_repo.ps1",
        "tools/run-production-studio-film-qualification.ps1",
        "tools/check_commercial_release.py",
        "tests/tools/test_check_commercial_release.py",
        "compliance/commercial-build-policy.json",
        "examples/script-packs/local/",
        "tools/script-packs/render_local_script_packs.ps1",
    )

    for p in iter_candidate_files(root):
        rel = p.relative_to(root).as_posix()
        if rel in {".env", "docker/.env", ".env.native"}:
            if strict_public_tree:
                issues.append(f"Local env file present in public export: {rel}")
            continue

        if strict_public_tree and any(rel.startswith(pref) for pref in private_only_prefixes):
            issues.append(f"Private/internal file should not appear in public export: {rel}")

        ext = p.suffix.lower()
        if ext in FORBIDDEN_EXTS or (ext in {".pt", ".t7"} and rel not in ALLOWED_MODEL_ARTIFACTS):
            issues.append(f"Unexpected model/key binary in source tree: {rel}")

        if ext in {".wav", ".mp3", ".flac", ".ogg"} and not (
            rel.startswith("examples/") or rel.startswith("media/audio-examples/")
        ):
            issues.append(f"Unexpected audio asset in source tree: {rel}")

        if rel == "tools/check_open_source_release.py":
            continue

        if p.stat().st_size <= 2_000_000 and ext not in {".png", ".jpg", ".gif", ".mp4", ".webm", ".ico", ".pt", ".t7", ".fst"}:
            txt = p.read_text(encoding="utf-8", errors="ignore")
            if SECRET_RE.search(txt):
                issues.append(f"Potential secret token pattern detected in {rel}")
            if PERSONAL_PATH_RE.search(txt):
                issues.append(f"Personal workstation path detected in {rel}")

    return issues


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT, help="Repository or staged export root to audit.")
    parser.add_argument("--strict-public", action="store_true", help="Fail if internal handover/archive files are present.")
    args = parser.parse_args()

    issues = audit_open_source_tree(args.root.resolve(), strict_public_tree=args.strict_public)
    if issues:
        print("Open-source release audit FAILED:", file=sys.stderr)
        for issue in issues:
            print(f" - {issue}", file=sys.stderr)
        return 1

    mode = "strict public export" if args.strict_public else "source repository"
    print(f"Open-source release audit passed ({mode}: {args.root.resolve()}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

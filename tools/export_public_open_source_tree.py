#!/usr/bin/env python3
"""Export a clean, history-free open-source release tree ready for public GitHub."""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

from check_open_source_release import audit_open_source_tree

REPO_ROOT = Path(__file__).resolve().parents[1]

EXCLUDED_PREFIXES = (
    ".codex/",
    "docs/archive/",
    "docs/testing/runs/",
    "docs/product/AGENT_HANDOVER",
    "docs/product/AI_HANDOVER",
    "docs/product/BETA_RELEASE_HANDOVER.md",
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


def should_exclude(rel_posix: str) -> bool:
    return any(rel_posix == pref or rel_posix.startswith(pref) for pref in EXCLUDED_PREFIXES)


def export_clean_tree(source_repo: Path, destination: Path) -> tuple[int, int]:
    tracked = subprocess.run(
        ["git", "-C", str(source_repo), "ls-files"],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.splitlines()

    if destination.exists():
        shutil.rmtree(destination)
    destination.mkdir(parents=True, exist_ok=True)

    copied = 0
    skipped = 0
    for rel in tracked:
        rel_posix = rel.strip().replace("\\", "/")
        if not rel_posix:
            continue
        if should_exclude(rel_posix):
            skipped += 1
            continue
        src = source_repo / rel_posix
        if not src.is_file():
            continue
        dst = destination / rel_posix
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        copied += 1

    # Prune links to excluded private/archive docs in exported docs/README.md
    docs_readme = destination / "docs" / "README.md"
    if docs_readme.is_file():
        cleaned_lines: list[str] = []
        for line in docs_readme.read_text(encoding="utf-8").splitlines():
            if any(
                tok in line
                for tok in (
                    "AI_HANDOVER",
                    "BETA_RELEASE_HANDOVER",
                    "COMMERCIAL_RELEASE_PLAN",
                    "SOURCE_OWNERSHIP_AND_PACKAGING",
                    "PUBLIC_DISTRIBUTION_EXPOSURE",
                    "testing/runs/",
                    "archive/README.md",
                )
            ):
                continue
            cleaned_lines.append(line)
        docs_readme.write_text("\n".join(cleaned_lines) + "\n", encoding="utf-8")

    packs_readme = destination / "examples" / "script-packs" / "README.md"
    if packs_readme.is_file():
        pack_lines = [
            line
            for line in packs_readme.read_text(encoding="utf-8").splitlines()
            if "`local/`" not in line
        ]
        packs_readme.write_text("\n".join(pack_lines) + "\n", encoding="utf-8")

    return copied, skipped


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--dest",
        type=Path,
        default=Path(r"D:\DraftToTake\public-open-source-rc"),
        help="Destination directory for the scrubbed open-source release tree.",
    )
    args = parser.parse_args()

    dest = args.dest.resolve()
    copied, skipped = export_clean_tree(REPO_ROOT, dest)
    print(f"Exported {copied} tracked files to {dest} (excluded {skipped} private/internal files).")

    issues = audit_open_source_tree(dest, strict_public_tree=True)
    if issues:
        print("Strict public audit FAILED on exported tree:", file=sys.stderr)
        for item in issues:
            print(f" - {item}", file=sys.stderr)
        return 1

    print("Strict public open-source audit PASSED on exported tree.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

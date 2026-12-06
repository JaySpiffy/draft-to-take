"""Shared helpers for keeping user-selected files inside app storage roots."""

from __future__ import annotations

import re
from pathlib import Path, PurePosixPath, PureWindowsPath
from typing import Iterable, Optional

from ..exceptions import ValidationError


SAFE_CATEGORY_PATTERN = re.compile(r"^[A-Za-z0-9_-]+$")


def path_is_relative_to(path: Path, parent: Path) -> bool:
    """Return whether ``path`` stays below ``parent`` after resolution."""
    try:
        path.resolve().relative_to(parent.resolve())
        return True
    except ValueError:
        return False


def clean_storage_category(category: str) -> str:
    """Validate and normalize a logical storage category name."""
    clean_category = str(category or "").strip()
    if not clean_category or not SAFE_CATEGORY_PATTERN.fullmatch(clean_category):
        raise ValidationError("Invalid file category")
    return clean_category


def clean_filename(filename: str) -> str:
    """Validate and normalize a single filename, never a path."""
    clean_name = str(filename or "").strip()
    if not clean_name or clean_name in {".", ".."}:
        raise ValidationError("Invalid filename")

    posix_path = PurePosixPath(clean_name)
    windows_path = PureWindowsPath(clean_name)
    if (
        posix_path.is_absolute()
        or windows_path.is_absolute()
        or windows_path.drive
        or len(posix_path.parts) != 1
        or len(windows_path.parts) != 1
    ):
        raise ValidationError("Invalid filename")

    return clean_name


def safe_child_path(root: Path, filename: str) -> Path:
    """Resolve a validated filename under ``root``."""
    safe_name = clean_filename(filename)
    safe_root = Path(root).resolve()
    candidate = (safe_root / safe_name).resolve()
    if not path_is_relative_to(candidate, safe_root):
        raise ValidationError("Invalid filename")
    return candidate


def resolve_existing_audio_path(
    candidate: Optional[str],
    roots: Iterable[Path],
    *,
    require_suffix: str = ".wav",
) -> Optional[Path]:
    """Resolve a stored or requested audio filename under known storage roots."""
    if not candidate:
        return None

    raw_path = Path(str(candidate))
    root_list = [Path(root).resolve() for root in roots]

    if raw_path.is_absolute():
        resolved_raw = raw_path.resolve()
        if any(path_is_relative_to(resolved_raw, root) for root in root_list) and resolved_raw.is_file():
            return resolved_raw
        return None

    if len(raw_path.parts) > 1:
        resolved_relative = raw_path.resolve()
        if any(path_is_relative_to(resolved_relative, root) for root in root_list) and resolved_relative.is_file():
            return resolved_relative
        return None

    filename = raw_path.name
    if require_suffix and not filename.lower().endswith(require_suffix.lower()):
        filename = f"{filename}{require_suffix}"
    safe_name = clean_filename(filename)

    for root in root_list:
        file_path = safe_child_path(root, safe_name)
        if file_path.is_file():
            return file_path

    return None

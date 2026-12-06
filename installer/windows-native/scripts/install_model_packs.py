from __future__ import annotations

import argparse
import importlib.util
import json
import os
import shutil
import sys
from pathlib import Path
from typing import Any

from huggingface_hub import hf_hub_download, snapshot_download


MODEL_PACK_STATES = {"missing", "partial", "installed", "error"}
PROGRESS_PREFIX = "@@DTT_MODEL_PROGRESS@@"


def emit_progress(event: str, **details: Any) -> None:
    payload = {"event": event, **details}
    print(f"{PROGRESS_PREFIX}{json.dumps(payload, separators=(',', ':'))}", flush=True)


def load_manifest(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def pack_lookup(manifest: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {pack["id"]: pack for pack in manifest.get("packs", [])}


def expand_requested_packs(manifest: dict[str, Any], requested: list[str]) -> list[dict[str, Any]]:
    packs_by_id = pack_lookup(manifest)
    groups = manifest.get("groups", {})
    expanded: list[str] = []

    for item in requested:
        key = item.strip()
        if not key:
            continue
        if key in groups:
            expanded.extend(groups[key])
        else:
            expanded.append(key)

    ordered_unique: list[str] = []
    for pack_id in expanded:
        if pack_id not in ordered_unique:
            ordered_unique.append(pack_id)

    missing = [pack_id for pack_id in ordered_unique if pack_id not in packs_by_id]
    if missing:
        raise ValueError(f"Unknown model pack(s): {', '.join(missing)}")

    return [packs_by_id[pack_id] for pack_id in ordered_unique]


def shared_root() -> Path:
    root = os.getenv("DRAFT_TO_TAKE_SHARED_DIR")
    if not root:
        root = str(Path.home() / "DraftToTake" / "shared")
    path = Path(root).expanduser().resolve()
    path.mkdir(parents=True, exist_ok=True)
    return path


def hf_token() -> str | None:
    return os.getenv("HF_TOKEN") or os.getenv("HUGGING_FACE_HUB_TOKEN") or None


def hf_cache_dir(pack: dict[str, Any] | None = None) -> str | None:
    relative_cache = str((pack or {}).get("cache_relative_to_shared") or "").strip()
    if relative_cache:
        cache_path = shared_root() / relative_cache
        cache_path.mkdir(parents=True, exist_ok=True)
        return str(cache_path)
    value = os.getenv("HF_HOME") or os.getenv("HF_HUB_CACHE")
    return value or None


def load_download_models_module(repo_root: Path):
    script_path = repo_root / "docker" / "download_models.py"
    if not script_path.exists():
        raise FileNotFoundError(f"Missing model downloader: {script_path}")

    spec = importlib.util.spec_from_file_location("draft_to_take_download_models", script_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Could not load model downloader: {script_path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def required_file_specs(pack: dict[str, Any]) -> list[dict[str, Any]]:
    specs: list[dict[str, Any]] = []
    for item in pack.get("required_files") or []:
        if isinstance(item, str):
            specs.append({"path": item, "min_bytes": 1})
            continue
        if isinstance(item, dict) and str(item.get("path") or "").strip():
            specs.append(
                {
                    "path": str(item["path"]),
                    "min_bytes": max(0, int(item.get("min_bytes") or 0)),
                }
            )
    return specs


def inspect_required_files(root: Path, pack: dict[str, Any]) -> dict[str, Any]:
    missing: list[str] = []
    undersized: list[dict[str, Any]] = []
    specs = required_file_specs(pack)

    for spec in specs:
        relative_path = spec["path"]
        target = root / relative_path
        if not target.is_file():
            missing.append(relative_path)
            continue
        minimum = int(spec["min_bytes"])
        actual = target.stat().st_size
        if actual < minimum:
            undersized.append(
                {
                    "path": relative_path,
                    "expected_min_bytes": minimum,
                    "actual_bytes": actual,
                }
            )

    return {
        "complete": not missing and not undersized,
        "missing_files": missing,
        "undersized_files": undersized,
    }


def directory_has_payload(path: Path) -> bool:
    if not path.exists():
        return False
    return any(item.is_file() for item in path.rglob("*") if ".cache" not in item.parts)


def require_complete_snapshot(path: Path, pack: dict[str, Any]) -> Path:
    integrity = inspect_required_files(path, pack)
    if integrity["complete"]:
        return path

    problems = list(integrity["missing_files"])
    problems.extend(item["path"] for item in integrity["undersized_files"])
    detail = ", ".join(problems[:8])
    if len(problems) > 8:
        detail += f", and {len(problems) - 8} more"
    raise RuntimeError(
        f"{pack['label']} download is incomplete in {path}. Missing or invalid files: {detail}"
    )


def status_result(
    pack: dict[str, Any],
    *,
    state: str,
    path: Path | str = "",
    integrity: dict[str, Any] | None = None,
    error: str | None = None,
) -> dict[str, Any]:
    if state not in MODEL_PACK_STATES:
        raise ValueError(f"Unsupported model-pack state: {state}")
    result: dict[str, Any] = {
        "id": pack["id"],
        "label": pack["label"],
        "description": str(pack.get("description") or ""),
        "required": bool(pack.get("required", False)),
        "commercial_use": pack.get("commercial_use"),
        "license_note": str(pack.get("license_note") or ""),
        "download_size_bytes": max(0, int(pack.get("download_size_bytes") or 0)),
        "removable": pack_is_removable(pack),
        "state": state,
        "installed": state == "installed",
        "path": str(path),
    }
    if integrity:
        result["missing_files"] = list(integrity.get("missing_files") or [])
        result["undersized_files"] = list(integrity.get("undersized_files") or [])
    if error:
        result["error"] = error
    return result


def pack_is_removable(pack: dict[str, Any]) -> bool:
    if bool(pack.get("required", False)):
        return False
    kind = pack.get("kind")
    if kind == "hf_snapshot_cache":
        return bool(str(pack.get("cache_relative_to_shared") or "").strip())
    return kind in {"hf_file", "hf_snapshot_local"}


def resolve_shared_target(relative_path: str) -> Path:
    shared = shared_root()
    target = (shared / relative_path).resolve()
    try:
        target.relative_to(shared)
    except ValueError as exc:
        raise RuntimeError(f"Refusing to remove a path outside the shared data directory: {target}") from exc
    return target


def remove_pack(pack: dict[str, Any]) -> Path:
    if not pack_is_removable(pack):
        raise RuntimeError(f"{pack['label']} is required or does not use a manager-owned directory")

    kind = pack["kind"]
    if kind == "hf_file":
        target = resolve_shared_target(
            str(Path(pack["target_relative_to_shared"]) / pack["filename"])
        )
        if target.is_file():
            target.unlink()
        return target

    relative = (
        pack.get("target_relative_to_shared")
        if kind == "hf_snapshot_local"
        else pack.get("cache_relative_to_shared")
    )
    target = resolve_shared_target(str(relative or ""))
    if target.exists():
        shutil.rmtree(target)
    return target


def install_indextts2(pack: dict[str, Any], repo_root: Path) -> Path:
    target_env = pack.get("target_env") or "INDTEXTS_MODEL_PATH"
    model_dir = Path(os.getenv(target_env) or (shared_root() / "models" / "checkpoints")).resolve()
    model_dir.mkdir(parents=True, exist_ok=True)

    downloader = load_download_models_module(repo_root)
    if not downloader.needs_download(model_dir):
        print(f"[models] {pack['label']} already present: {model_dir}")
        return model_dir

    print(f"[models] Downloading {pack['label']} from {pack['repo_id']} to {model_dir}")
    snapshot_download(
        repo_id=pack["repo_id"],
        revision=pack.get("revision"),
        local_dir=str(model_dir),
        token=hf_token(),
        resume_download=True,
    )
    if downloader.needs_download(model_dir):
        raise RuntimeError(f"{pack['label']} download completed but required files are still missing in {model_dir}")
    return model_dir


def install_hf_file(pack: dict[str, Any]) -> Path:
    target_dir = shared_root() / pack["target_relative_to_shared"]
    target_dir.mkdir(parents=True, exist_ok=True)
    target_file = target_dir / pack["filename"]
    if target_file.exists():
        print(f"[models] {pack['label']} already present: {target_file}")
        return target_file
    reuse_glob = str(pack.get("reuse_glob") or "").strip()
    if reuse_glob:
        existing = next((path for path in sorted(target_dir.glob(reuse_glob)) if path.is_file()), None)
        if existing:
            print(f"[models] Reusing compatible {pack['label']} file: {existing}")
            return existing

    print(f"[models] Downloading {pack['label']} from {pack['repo_id']} to {target_dir}")
    downloaded = hf_hub_download(
        repo_id=pack["repo_id"],
        revision=pack.get("revision"),
        filename=pack["filename"],
        local_dir=str(target_dir),
        token=hf_token(),
    )
    return Path(downloaded)


def install_hf_snapshot_local(pack: dict[str, Any]) -> Path:
    target_dir = shared_root() / pack["target_relative_to_shared"]
    target_dir.mkdir(parents=True, exist_ok=True)
    print(f"[models] Ensuring {pack['label']} from {pack['repo_id']} in {target_dir}")
    snapshot_download(
        repo_id=pack["repo_id"],
        revision=pack.get("revision"),
        local_dir=str(target_dir),
        allow_patterns=pack.get("allow_patterns"),
        token=hf_token(),
        local_dir_use_symlinks=False,
    )
    return require_complete_snapshot(target_dir, pack)


def install_hf_snapshot_cache(pack: dict[str, Any]) -> Path:
    print(f"[models] Ensuring {pack['label']} in Hugging Face cache: {pack['repo_id']}")
    path = snapshot_download(
        repo_id=pack["repo_id"],
        revision=pack.get("revision"),
        cache_dir=hf_cache_dir(pack),
        token=hf_token(),
    )
    return require_complete_snapshot(Path(path), pack)


def install_pack(pack: dict[str, Any], repo_root: Path) -> Path:
    kind = pack["kind"]
    if kind == "indextts2":
        return install_indextts2(pack, repo_root)
    if kind == "hf_file":
        return install_hf_file(pack)
    if kind == "hf_snapshot_local":
        return install_hf_snapshot_local(pack)
    if kind == "hf_snapshot_cache":
        return install_hf_snapshot_cache(pack)
    raise ValueError(f"Unsupported model pack kind: {kind}")


def pack_status(pack: dict[str, Any], repo_root: Path) -> dict[str, Any]:
    kind = pack["kind"]
    installed = False
    path: Path | str = ""

    try:
        if kind == "indextts2":
            model_dir = Path(os.getenv(pack.get("target_env") or "INDTEXTS_MODEL_PATH") or (shared_root() / "models" / "checkpoints")).resolve()
            downloader = load_download_models_module(repo_root)
            installed = model_dir.exists() and not downloader.needs_download(model_dir)
            path = model_dir
        elif kind == "hf_file":
            target = shared_root() / pack["target_relative_to_shared"] / pack["filename"]
            reuse_glob = str(pack.get("reuse_glob") or "").strip()
            existing = None
            if reuse_glob:
                target_dir = target.parent
                existing = next((item for item in sorted(target_dir.glob(reuse_glob)) if item.is_file()), None)
            installed = target.exists() or existing is not None
            path = target if target.exists() or existing is None else existing
        elif kind == "hf_snapshot_local":
            target = shared_root() / pack["target_relative_to_shared"]
            integrity = inspect_required_files(target, pack)
            if integrity["complete"]:
                return status_result(pack, state="installed", path=target, integrity=integrity)
            state = "partial" if directory_has_payload(target) else "missing"
            return status_result(pack, state=state, path=target, integrity=integrity)
        elif kind == "hf_snapshot_cache":
            cached = snapshot_download(
                repo_id=pack["repo_id"],
                revision=pack.get("revision"),
                cache_dir=hf_cache_dir(pack),
                local_files_only=True,
                token=hf_token(),
            )
            path = Path(cached)
            integrity = inspect_required_files(path, pack)
            state = "installed" if integrity["complete"] else "partial"
            return status_result(pack, state=state, path=path, integrity=integrity)
    except Exception as exc:
        cache_value = hf_cache_dir(pack) if kind == "hf_snapshot_cache" else None
        cache_root = Path(cache_value) if cache_value else None
        if kind == "hf_snapshot_cache" and exc.__class__.__name__ in {
            "LocalEntryNotFoundError",
            "EntryNotFoundError",
            "RevisionNotFoundError",
        }:
            state = "partial" if cache_root and directory_has_payload(cache_root) else "missing"
            return status_result(pack, state=state, path=cache_root or "")
        return status_result(pack, state="error", path=path, error=str(exc))

    return status_result(pack, state="installed" if installed else "missing", path=path)


def main() -> int:
    parser = argparse.ArgumentParser(description="Install Draft to Take native model packs")
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--repo-root", required=True)
    parser.add_argument("--packs", nargs="+", default=["core"])
    parser.add_argument("--status", action="store_true")
    parser.add_argument("--remove", action="store_true")
    args = parser.parse_args()

    manifest = load_manifest(Path(args.manifest))
    repo_root = Path(args.repo_root).resolve()
    packs = expand_requested_packs(manifest, args.packs)

    if args.status:
        print(json.dumps([pack_status(pack, repo_root) for pack in packs], indent=2))
        return 0

    if args.remove:
        blocked = [pack["label"] for pack in packs if not pack_is_removable(pack)]
        if blocked:
            raise RuntimeError(
                "Required or unmanaged model packs cannot be removed: " + ", ".join(blocked)
            )
        total = len(packs)
        for index, pack in enumerate(packs, start=1):
            emit_progress(
                "pack_started",
                action="remove",
                pack_id=pack["id"],
                label=pack["label"],
                index=index,
                total=total,
            )
            result = remove_pack(pack)
            print(f"[models] {pack['label']} removed: {result}")
            emit_progress(
                "pack_completed",
                action="remove",
                pack_id=pack["id"],
                label=pack["label"],
                index=index,
                total=total,
            )
        print("[models] Selected optional model packs were removed.")
        return 0

    total = len(packs)
    for index, pack in enumerate(packs, start=1):
        emit_progress(
            "pack_started",
            action="install",
            pack_id=pack["id"],
            label=pack["label"],
            index=index,
            total=total,
            download_size_bytes=max(0, int(pack.get("download_size_bytes") or 0)),
        )
        result = install_pack(pack, repo_root)
        print(f"[models] {pack['label']} ready: {result}")
        emit_progress(
            "pack_completed",
            action="install",
            pack_id=pack["id"],
            label=pack["label"],
            index=index,
            total=total,
            download_size_bytes=max(0, int(pack.get("download_size_bytes") or 0)),
        )

    print("[models] Selected model packs are ready.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

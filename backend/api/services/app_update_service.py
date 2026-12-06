"""Verified native Windows application update checks and downloads."""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import threading
import uuid
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen


TERMINAL_STATES = {"completed", "failed", "cancelled"}
VERSION_PATTERN = re.compile(
    r"^v?(?P<major>\d+)\.(?P<minor>\d+)\.(?P<patch>\d+)"
    r"(?:-beta\.(?P<beta>\d+))?(?P<dev>-dev)?$",
    re.IGNORECASE,
)


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def version_key(value: str) -> tuple[int, int, int, int, int]:
    match = VERSION_PATTERN.fullmatch(str(value or "").strip())
    if not match:
        raise ValueError(f"Unsupported Draft to Take version: {value}")
    beta = match.group("beta")
    release_rank = 1 if beta is None else 0
    beta_number = int(beta or 0)
    dev_rank = 0 if match.group("dev") else 1
    return (
        int(match.group("major")),
        int(match.group("minor")),
        int(match.group("patch")),
        release_rank,
        beta_number * 2 + dev_rank,
    )


class NativeAppUpdateService:
    """Trust one installed update channel and verify every downloaded installer."""

    def __init__(self, repo_root: Path | None = None):
        self.repo_root = (repo_root or Path(__file__).resolve().parents[3]).resolve()
        self.channel_path = self.repo_root / "installer" / "windows-native" / "update-channel.json"
        self._lock = threading.RLock()
        self._manifest: dict[str, Any] | None = None
        self._jobs: dict[str, dict[str, Any]] = {}
        self._cancel_events: dict[str, threading.Event] = {}

    @property
    def runtime_mode(self) -> str:
        return str(os.getenv("DRAFT_TO_TAKE_RUNTIME_MODE") or "docker").strip().lower()

    def load_channel(self) -> dict[str, Any]:
        if not self.channel_path.is_file():
            raise FileNotFoundError(f"Missing update channel: {self.channel_path}")
        return json.loads(self.channel_path.read_text(encoding="utf-8"))

    def capability(self) -> dict[str, Any]:
        native = self.runtime_mode == "native"
        configured = self.channel_path.is_file()
        if native and configured:
            message = "Updates can be checked against the verified GitHub release channel."
        elif not native:
            message = "Docker updates are delivered as versioned container images, not through the Windows updater."
        else:
            message = "The update channel is missing. Repair the app installation."
        return {
            "available": native and configured,
            "runtime_mode": self.runtime_mode,
            "message": message,
        }

    @staticmethod
    def _require_https(url: str, allowed_hosts: set[str]) -> str:
        parsed = urlparse(str(url or ""))
        host = (parsed.hostname or "").lower()
        if parsed.scheme != "https" or host not in allowed_hosts:
            raise ValueError("Update URLs must use HTTPS on an approved Draft to Take release host")
        return str(url)

    def _fetch_json(self, url: str, allowed_hosts: set[str]) -> dict[str, Any]:
        request = Request(url, headers={"User-Agent": "DraftToTake-Updater/1"})
        with urlopen(request, timeout=20) as response:
            self._require_https(response.geturl(), allowed_hosts)
            payload = response.read(1024 * 1024)
        return json.loads(payload.decode("utf-8-sig"))

    def validate_manifest(self, manifest: dict[str, Any], channel: dict[str, Any]) -> dict[str, Any]:
        allowed_hosts = {str(item).lower() for item in channel.get("allowed_download_hosts") or []}
        version = str(manifest.get("version") or "").strip()
        version_key(version)
        installer_url = self._require_https(str(manifest.get("installer_url") or ""), allowed_hosts)
        release_notes_url = self._require_https(
            str(manifest.get("release_notes_url") or channel.get("release_page_url") or ""),
            allowed_hosts,
        )
        sha256 = str(manifest.get("sha256") or "").strip().lower()
        if not re.fullmatch(r"[0-9a-f]{64}", sha256):
            raise ValueError("Update manifest has no valid SHA-256")
        size_bytes = int(manifest.get("size_bytes") or 0)
        if size_bytes <= 0:
            raise ValueError("Update manifest has no valid installer size")
        return {
            "version": version,
            "installer_url": installer_url,
            "release_notes_url": release_notes_url,
            "sha256": sha256,
            "size_bytes": size_bytes,
            "notes": str(manifest.get("notes") or ""),
        }

    def status(self) -> dict[str, Any]:
        capability = self.capability()
        channel = self.load_channel() if self.channel_path.is_file() else {}
        return {
            **capability,
            "channel": channel.get("channel"),
            "current_version": channel.get("current_version"),
            "release_page_url": channel.get("release_page_url"),
            "last_check": deepcopy(self._manifest),
            "active_job": self.active_job(),
        }

    def check_for_update(self) -> dict[str, Any]:
        capability = self.capability()
        if not capability["available"]:
            return self.status()
        channel = self.load_channel()
        manifest_url = self._require_https(
            str(channel.get("manifest_url") or ""),
            {"github.com"},
        )
        allowed_hosts = {str(item).lower() for item in channel.get("allowed_download_hosts") or []}
        try:
            manifest = self.validate_manifest(self._fetch_json(manifest_url, allowed_hosts), channel)
        except HTTPError as exc:
            if exc.code == 404:
                return {
                    **self.status(),
                    "checked_at": utc_now(),
                    "update_available": False,
                    "message": "No verified update manifest is published for this channel yet.",
                }
            raise RuntimeError(f"Update check failed with HTTP {exc.code}") from exc
        except (URLError, TimeoutError) as exc:
            raise RuntimeError(f"Could not reach the update channel: {exc}") from exc
        current = str(channel.get("current_version") or "")
        manifest["update_available"] = version_key(manifest["version"]) > version_key(current)
        manifest["checked_at"] = utc_now()
        manifest["current_version"] = current
        with self._lock:
            self._manifest = manifest
        return {**self.status(), **deepcopy(manifest)}

    def _update_dir(self) -> Path:
        configured = str(os.getenv("DRAFT_TO_TAKE_UPDATE_DIR") or "").strip()
        if configured:
            root = Path(configured).expanduser().resolve()
        else:
            local_app_data = Path(os.getenv("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
            root = (local_app_data / "DraftToTake" / "Updates").resolve()
        root.mkdir(parents=True, exist_ok=True)
        return root

    def active_job(self) -> dict[str, Any] | None:
        with self._lock:
            for job in reversed(list(self._jobs.values())):
                if job["state"] not in TERMINAL_STATES:
                    return deepcopy(job)
        return None

    def start_download(self) -> dict[str, Any]:
        with self._lock:
            if not self._manifest or not self._manifest.get("update_available"):
                raise RuntimeError("Check for a verified update before downloading")
            if self.active_job():
                raise RuntimeError("An update download is already running")
            job_id = uuid.uuid4().hex
            job = {
                "id": job_id,
                "state": "queued",
                "stage": "Waiting to download verified installer",
                "version": self._manifest["version"],
                "downloaded_bytes": 0,
                "total_bytes": self._manifest["size_bytes"],
                "percent": 0.0,
                "path": None,
                "error": None,
                "updated_at": utc_now(),
            }
            self._jobs[job_id] = job
            self._cancel_events[job_id] = threading.Event()
        threading.Thread(target=self._download, args=(job_id,), daemon=True).start()
        return deepcopy(job)

    def _download(self, job_id: str) -> None:
        with self._lock:
            job = self._jobs[job_id]
            manifest = deepcopy(self._manifest or {})
            job["state"] = "running"
            job["stage"] = "Downloading verified installer"
        destination = self._update_dir() / f"DraftToTake-Setup-{manifest['version']}.exe"
        partial = destination.with_suffix(".exe.part")
        digest = hashlib.sha256()
        downloaded = 0
        try:
            request = Request(manifest["installer_url"], headers={"User-Agent": "DraftToTake-Updater/1"})
            with urlopen(request, timeout=45) as response, partial.open("wb") as handle:
                channel = self.load_channel()
                self._require_https(
                    response.geturl(),
                    {str(item).lower() for item in channel.get("allowed_download_hosts") or []},
                )
                while True:
                    if self._cancel_events[job_id].is_set():
                        raise InterruptedError("Update download cancelled")
                    chunk = response.read(1024 * 1024)
                    if not chunk:
                        break
                    handle.write(chunk)
                    digest.update(chunk)
                    downloaded += len(chunk)
                    with self._lock:
                        job = self._jobs[job_id]
                        job["downloaded_bytes"] = downloaded
                        job["percent"] = round(downloaded / manifest["size_bytes"] * 100, 1)
                        job["updated_at"] = utc_now()
            if downloaded != manifest["size_bytes"]:
                raise RuntimeError(
                    f"Installer size mismatch: expected {manifest['size_bytes']} bytes, received {downloaded}"
                )
            if digest.hexdigest().lower() != manifest["sha256"]:
                raise RuntimeError("Installer SHA-256 verification failed")
            os.replace(partial, destination)
            with self._lock:
                job = self._jobs[job_id]
                job.update(
                    state="completed",
                    stage="Verified installer is ready",
                    percent=100.0,
                    path=str(destination),
                    updated_at=utc_now(),
                )
        except InterruptedError:
            partial.unlink(missing_ok=True)
            with self._lock:
                self._jobs[job_id].update(state="cancelled", stage="Download cancelled", updated_at=utc_now())
        except Exception as exc:
            partial.unlink(missing_ok=True)
            with self._lock:
                self._jobs[job_id].update(
                    state="failed",
                    stage="Update download failed",
                    error=str(exc),
                    updated_at=utc_now(),
                )

    def get_job(self, job_id: str) -> dict[str, Any]:
        with self._lock:
            if job_id not in self._jobs:
                raise KeyError(job_id)
            return deepcopy(self._jobs[job_id])

    def cancel_job(self, job_id: str) -> dict[str, Any]:
        with self._lock:
            if job_id not in self._jobs:
                raise KeyError(job_id)
            event = self._cancel_events.get(job_id)
            if event:
                event.set()
            return deepcopy(self._jobs[job_id])

    def launch_installer(self, job_id: str) -> dict[str, Any]:
        job = self.get_job(job_id)
        path = Path(str(job.get("path") or ""))
        if job["state"] != "completed" or not path.is_file():
            raise RuntimeError("The verified update installer is not ready")
        subprocess.Popen([str(path), "/SP-", "/CLOSEAPPLICATIONS", "/RESTARTAPPLICATIONS"])
        return {"launched": True, "path": str(path), "version": job["version"]}


native_app_update_service = NativeAppUpdateService()

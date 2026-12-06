"""Native Windows model-pack status and background installation jobs."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import uuid
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


TERMINAL_JOB_STATES = {"completed", "failed", "cancelled"}
PROGRESS_PREFIX = "@@DTT_MODEL_PROGRESS@@"


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class NativeModelPackService:
    """Run the pinned native model-pack helper without accepting raw commands."""

    def __init__(self, repo_root: Path | None = None, python_executable: str | None = None):
        self.repo_root = (repo_root or Path(__file__).resolve().parents[3]).resolve()
        self.python_executable = python_executable or sys.executable
        self.manifest_path = self.repo_root / "installer" / "windows-native" / "model-packs.json"
        self.helper_path = (
            self.repo_root
            / "installer"
            / "windows-native"
            / "scripts"
            / "install_model_packs.py"
        )
        self._lock = threading.RLock()
        self._jobs: dict[str, dict[str, Any]] = {}
        self._processes: dict[str, subprocess.Popen[str]] = {}

    @property
    def runtime_mode(self) -> str:
        return str(os.getenv("DRAFT_TO_TAKE_RUNTIME_MODE") or "docker").strip().lower()

    def capability(self) -> dict[str, Any]:
        native = self.runtime_mode == "native"
        files_present = self.manifest_path.is_file() and self.helper_path.is_file()
        available = native and files_present
        if available:
            message = "Native model packs can be inspected and repaired here."
        elif not native:
            message = "Docker manages model workers through container images; use this manager in the native Windows app."
        else:
            message = "The native model-pack helper is missing from this installation. Repair the app installation."
        return {
            "available": available,
            "runtime_mode": self.runtime_mode,
            "message": message,
        }

    def load_manifest(self) -> dict[str, Any]:
        if not self.manifest_path.is_file():
            raise FileNotFoundError(f"Missing model-pack manifest: {self.manifest_path}")
        return json.loads(self.manifest_path.read_text(encoding="utf-8"))

    def _enrich_pack_policy(self, pack: dict[str, Any]) -> dict[str, Any]:
        enriched = dict(pack)
        model_id = str(enriched.get("model_registry_id") or "").strip()
        if not model_id:
            return enriched
        registry_path = self.repo_root / "compliance" / "model-registry.json"
        if not registry_path.is_file():
            enriched["model_policy"] = {
                "id": model_id,
                "commercial_status": "unknown",
                "redistribution_status": "unknown",
                "warning": "The authoritative model registry is missing from this installation.",
            }
            return enriched
        registry = json.loads(registry_path.read_text(encoding="utf-8"))
        model = next(
            (
                item
                for item in registry.get("models", [])
                if item.get("id") == model_id
            ),
            None,
        )
        if model is None:
            enriched["model_policy"] = {
                "id": model_id,
                "commercial_status": "unknown",
                "redistribution_status": "unknown",
                "warning": "This model pack is not registered and cannot be treated as commercially approved.",
            }
            return enriched
        enriched["commercial_use"] = bool(model.get("commercial_use"))
        enriched["license_note"] = str(model.get("notes") or enriched.get("license_note") or "")
        enriched["model_policy"] = {
            "id": model_id,
            "license": model.get("license"),
            "support_status": model.get("support_status"),
            "commercial_status": model.get("commercial_status"),
            "redistribution_status": model.get("redistribution_status"),
            "compatible_adapter_ids": list(model.get("compatible_adapter_ids") or []),
        }
        return enriched

    def allowed_request_ids(self) -> set[str]:
        manifest = self.load_manifest()
        pack_ids = {str(pack["id"]) for pack in manifest.get("packs", [])}
        group_ids = {str(group_id) for group_id in (manifest.get("groups") or {})}
        return pack_ids | group_ids

    def validate_request_ids(self, requested: list[str]) -> list[str]:
        normalized = [str(item).strip() for item in requested if str(item).strip()]
        if not normalized:
            normalized = ["full-studio"]
        unknown = sorted(set(normalized) - self.allowed_request_ids())
        if unknown:
            raise ValueError(f"Unknown model pack or group: {', '.join(unknown)}")
        return list(dict.fromkeys(normalized))

    def _base_command(self, requested: list[str]) -> list[str]:
        return [
            self.python_executable,
            str(self.helper_path),
            "--manifest",
            str(self.manifest_path),
            "--repo-root",
            str(self.repo_root),
            "--packs",
            *requested,
        ]

    def get_status(self, requested: list[str] | None = None) -> dict[str, Any]:
        capability = self.capability()
        if not capability["available"]:
            return {**capability, "packs": [], "active_job": self.active_job()}

        normalized = self.validate_request_ids(requested or ["full-studio"])
        completed = subprocess.run(
            [*self._base_command(normalized), "--status"],
            cwd=str(self.repo_root),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
        )
        if completed.returncode != 0:
            message = completed.stderr.strip() or completed.stdout.strip() or "Model status check failed"
            raise RuntimeError(message)
        try:
            packs = [self._enrich_pack_policy(pack) for pack in json.loads(completed.stdout)]
        except json.JSONDecodeError as exc:
            raise RuntimeError("Model status helper returned unreadable data") from exc
        return {
            **capability,
            "packs": packs,
            "active_job": self.active_job(),
        }

    def active_job(self) -> dict[str, Any] | None:
        with self._lock:
            for job in reversed(list(self._jobs.values())):
                if job["state"] not in TERMINAL_JOB_STATES:
                    return deepcopy(job)
        return None

    def start_install(self, requested: list[str] | None = None) -> dict[str, Any]:
        return self._start_job("install", requested)

    def start_remove(self, requested: list[str] | None = None) -> dict[str, Any]:
        return self._start_job("remove", requested)

    def _start_job(self, action: str, requested: list[str] | None = None) -> dict[str, Any]:
        if not self.capability()["available"]:
            raise RuntimeError(self.capability()["message"])
        if action not in {"install", "remove"}:
            raise ValueError(f"Unsupported model-pack action: {action}")
        normalized = self.validate_request_ids(requested or ["full-studio"])
        with self._lock:
            active = self.active_job()
            if active:
                raise RuntimeError("A model installation or repair is already running")
            job_id = uuid.uuid4().hex
            job = {
                "id": job_id,
                "action": action,
                "requested": normalized,
                "state": "queued",
                "stage": "Waiting to start",
                "started_at": None,
                "updated_at": utc_now(),
                "finished_at": None,
                "return_code": None,
                "log": [],
                "progress": None,
                "error": None,
            }
            self._jobs[job_id] = job
        thread = threading.Thread(target=self._run_job, args=(job_id,), daemon=True)
        thread.start()
        return deepcopy(job)

    def _append_log(self, job_id: str, line: str) -> None:
        clean_line = line.rstrip()
        if not clean_line:
            return
        if clean_line.startswith(PROGRESS_PREFIX):
            try:
                payload = json.loads(clean_line[len(PROGRESS_PREFIX) :])
            except json.JSONDecodeError:
                payload = None
            if isinstance(payload, dict):
                self._apply_progress(job_id, payload)
                return
        with self._lock:
            job = self._jobs[job_id]
            job["log"] = [*job["log"][-79:], clean_line]
            job["stage"] = clean_line.removeprefix("[models] ")[:240]
            job["updated_at"] = utc_now()

    def _apply_progress(self, job_id: str, payload: dict[str, Any]) -> None:
        current = max(0, int(payload.get("index") or 0))
        total = max(0, int(payload.get("total") or 0))
        event = str(payload.get("event") or "")
        completed = current if event == "pack_completed" else max(0, current - 1)
        percent = round((completed / total) * 100, 1) if total else None
        progress = {
            "event": event,
            "action": str(payload.get("action") or ""),
            "pack_id": str(payload.get("pack_id") or ""),
            "label": str(payload.get("label") or ""),
            "current": current,
            "total": total,
            "completed": completed,
            "percent": percent,
            "download_size_bytes": max(0, int(payload.get("download_size_bytes") or 0)),
        }
        with self._lock:
            job = self._jobs[job_id]
            job["progress"] = progress
            verb = "Removing" if progress["action"] == "remove" else "Preparing"
            if event == "pack_completed":
                verb = "Finished"
            job["stage"] = f"{verb} {progress['label']} ({current} of {total})"
            job["updated_at"] = utc_now()

    def _run_job(self, job_id: str) -> None:
        with self._lock:
            job = self._jobs[job_id]
            requested = list(job["requested"])
            action = str(job["action"])
            job["state"] = "running"
            job["stage"] = "Checking selected model packs" if action == "install" else "Preparing to remove selected model packs"
            job["started_at"] = utc_now()
            job["updated_at"] = job["started_at"]

        try:
            command = self._base_command(requested)
            if action == "remove":
                command.append("--remove")
            process = subprocess.Popen(
                command,
                cwd=str(self.repo_root),
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
            )
            with self._lock:
                self._processes[job_id] = process
            if process.stdout:
                try:
                    for line in process.stdout:
                        self._append_log(job_id, line)
                finally:
                    process.stdout.close()
            return_code = process.wait()
            with self._lock:
                job = self._jobs[job_id]
                if job["state"] == "cancelling":
                    job["state"] = "cancelled"
                    job["stage"] = "Cancelled"
                elif return_code == 0:
                    job["state"] = "completed"
                    job["stage"] = (
                        "Selected model packs are ready"
                        if action == "install"
                        else "Selected optional model packs were removed"
                    )
                else:
                    job["state"] = "failed"
                    job["stage"] = "Model installation or repair failed"
                    job["error"] = job["log"][-1] if job["log"] else f"Helper exited with code {return_code}"
                job["return_code"] = return_code
                job["finished_at"] = utc_now()
                job["updated_at"] = job["finished_at"]
        except Exception as exc:
            with self._lock:
                job = self._jobs[job_id]
                job["state"] = "failed"
                job["stage"] = "Could not start model installation or repair"
                job["error"] = str(exc)
                job["finished_at"] = utc_now()
                job["updated_at"] = job["finished_at"]
        finally:
            with self._lock:
                self._processes.pop(job_id, None)

    def get_job(self, job_id: str) -> dict[str, Any]:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                raise KeyError(job_id)
            return deepcopy(job)

    def cancel_job(self, job_id: str) -> dict[str, Any]:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                raise KeyError(job_id)
            if job["state"] in TERMINAL_JOB_STATES:
                return deepcopy(job)
            job["state"] = "cancelling"
            job["stage"] = "Cancelling after the current file operation"
            job["updated_at"] = utc_now()
            process = self._processes.get(job_id)
            if process and process.poll() is None:
                process.terminate()
            return deepcopy(job)


native_model_pack_service = NativeModelPackService()

"""Professional, preflighted timeline export packages with progress and cancellation."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import re
import shutil
import subprocess
import threading
import uuid
import zipfile
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional

from pydub import AudioSegment

from ..core.audio_mixing import mix_audio_files_at_positions
from ..core.path_security import clean_filename, safe_child_path
from ..core.timeline_export import (
    SUPPORTED_TIMELINE_EXPORT_FORMATS,
    TIMELINE_EXPORT_CATEGORIES,
    collect_timeline_export_placements,
    resolve_timeline_export_audio_path,
)


TERMINAL_EXPORT_STATES = {"completed", "failed", "cancelled"}
FIXED_ZIP_TIME = (1980, 1, 1, 0, 0, 0)


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _slug(value: Any, fallback: str = "untitled") -> str:
    cleaned = clean_filename(str(value or "").strip())
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", cleaned).strip("-._")
    return cleaned or fallback


def _timestamp(seconds: float) -> str:
    millis = max(0, int(round(float(seconds or 0.0) * 1000)))
    hours, remainder = divmod(millis, 3_600_000)
    minutes, remainder = divmod(remainder, 60_000)
    whole_seconds, fraction = divmod(remainder, 1000)
    return f"{hours:02d}:{minutes:02d}:{whole_seconds:02d}.{fraction:03d}"


def _json_text(value: Any) -> str:
    return json.dumps(value, ensure_ascii=True, sort_keys=True, separators=(",", ":"))


def _package_path(root: Path, relative_path: str) -> Path:
    """Resolve a generated multi-directory package path without accepting traversal."""
    raw = Path(str(relative_path).replace("\\", "/"))
    if raw.is_absolute() or not raw.parts or any(part in {"", ".", ".."} for part in raw.parts):
        raise ValueError("Invalid export package path")
    safe_parts = [clean_filename(part) for part in raw.parts]
    safe_root = Path(root).resolve()
    candidate = safe_root.joinpath(*safe_parts).resolve()
    try:
        candidate.relative_to(safe_root)
    except ValueError as exc:
        raise ValueError("Invalid export package path") from exc
    return candidate


class ExportCancelled(RuntimeError):
    """Raised at safe export boundaries after cancellation is requested."""


class TimelineExportPackageService:
    """Build aligned production audio and deterministic handoff reports in one ZIP."""

    def __init__(
        self,
        root_dir: Path,
        mixer: Callable[..., Dict[str, Any]] = mix_audio_files_at_positions,
    ):
        self.root_dir = Path(root_dir).resolve()
        self.root_dir.mkdir(parents=True, exist_ok=True)
        self._mixer = mixer
        self._lock = threading.RLock()
        self._jobs: Dict[str, Dict[str, Any]] = {}
        self._cancel_events: Dict[str, threading.Event] = {}

    def _job_root(self, job_id: str) -> Path:
        return safe_child_path(self.root_dir, clean_filename(job_id))

    def _status_path(self, job_id: str) -> Path:
        return safe_child_path(self._job_root(job_id), "status.json")

    def _write_status(self, job_id: str) -> None:
        job = deepcopy(self._jobs[job_id])
        root = self._job_root(job_id)
        root.mkdir(parents=True, exist_ok=True)
        path = self._status_path(job_id)
        temporary = path.with_suffix(".json.tmp")
        temporary.write_text(json.dumps(job, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        temporary.replace(path)

    def _update_job(self, job_id: str, **updates: Any) -> Dict[str, Any]:
        with self._lock:
            job = self._jobs[job_id]
            job.update(updates)
            job["updated_at"] = utc_now()
            self._write_status(job_id)
            return deepcopy(job)

    @staticmethod
    def _selected_output_flags(request: Dict[str, Any]) -> bool:
        return any(
            bool(request.get(key))
            for key in (
                "include_full_mix",
                "include_dialogue_stem",
                "include_sfx_stem",
                "include_ambience_stem",
                "include_music_stem",
                "include_chapter_exports",
                "include_scene_exports",
            )
        )

    @staticmethod
    def _active_take(placement: Dict[str, Any]) -> Dict[str, Any]:
        active_id = str(placement.get("active_take_id") or "")
        takes = list(placement.get("takes") or [])
        return next((take for take in takes if str(take.get("take_id") or "") == active_id), {})

    def preflight(
        self,
        project_id: str,
        project: Dict[str, Any],
        request: Dict[str, Any],
        audio_resolver: Callable[[str, str], Optional[str]] = resolve_timeline_export_audio_path,
    ) -> Dict[str, Any]:
        errors: List[Dict[str, Any]] = []
        warnings: List[Dict[str, Any]] = []
        package_name = _slug(request.get("package_name") or project.get("project_name"), "draft-to-take-export")
        audio_format = str(request.get("audio_format") or "wav").strip().lower()
        if audio_format not in SUPPORTED_TIMELINE_EXPORT_FORMATS:
            errors.append({"code": "unsupported_format", "message": f"Unsupported audio format: {audio_format}"})
        if int(request.get("bit_depth") or 0) not in {16, 24}:
            errors.append({"code": "invalid_bit_depth", "message": "Bit depth must be 16 or 24."})
        if int(request.get("channels") or 0) not in {1, 2}:
            errors.append({"code": "invalid_channels", "message": "Channel layout must be mono or stereo."})

        placements, unresolved = collect_timeline_export_placements(project_id, project, audio_resolver)
        if self._selected_output_flags(request) and not placements:
            errors.append({"code": "no_audio", "message": "No generated timeline audio is available to export."})
        for item in unresolved:
            errors.append(
                {
                    "code": item["reason"],
                    "message": (
                        f"{item['track_name']} / {item['text'] or item['segment_id']} has no generated audio."
                        if item["reason"] == "audio_not_generated"
                        else f"The audio file for {item['track_name']} / {item['text'] or item['segment_id']} is missing."
                    ),
                    "track_id": item["track_id"],
                    "segment_id": item["segment_id"],
                    "audio_filename": item["audio_filename"],
                }
            )

        inspected_paths = set()
        for placement in placements:
            audio_path = str(placement["audio_path"])
            if audio_path in inspected_paths:
                continue
            inspected_paths.add(audio_path)
            try:
                audio = AudioSegment.from_file(audio_path)
                if len(audio) <= 0:
                    raise ValueError("audio is empty")
            except Exception as exc:
                errors.append(
                    {
                        "code": "unreadable_audio",
                        "message": f"Could not read {Path(audio_path).name}: {exc}",
                        "audio_filename": Path(audio_path).name,
                    }
                )

        category_counts = {
            category: sum(1 for placement in placements if placement["category"] == category)
            for category in TIMELINE_EXPORT_CATEGORIES
        }
        requested_stems = {
            "dialogue": "include_dialogue_stem",
            "sfx": "include_sfx_stem",
            "ambience": "include_ambience_stem",
            "music": "include_music_stem",
        }
        for category, flag in requested_stems.items():
            if request.get(flag) and not category_counts[category]:
                warnings.append(
                    {
                        "code": "empty_stem",
                        "message": f"The {category} stem is selected but the timeline has no {category} clips; it will be skipped.",
                        "category": category,
                    }
                )

        chapters = self._group_placements(placements, "chapter")
        scenes = self._group_placements(placements, "scene")
        if request.get("include_chapter_exports") and not chapters:
            warnings.append({"code": "no_chapters", "message": "No chapter metadata is available; chapter renders will be skipped."})
        if request.get("include_scene_exports") and not scenes:
            warnings.append({"code": "no_scenes", "message": "No scene metadata is available; scene renders will be skipped."})

        review_count = 0
        unlocked_count = 0
        for placement in placements:
            if placement["category"] != "dialogue":
                continue
            active_take = self._active_take(placement)
            verdict = str(active_take.get("quality_verdict") or "").lower()
            if verdict in {"review", "regenerate", "fail", "failed"}:
                review_count += 1
            if not bool(active_take.get("locked")):
                unlocked_count += 1
        if review_count:
            warnings.append({"code": "takes_need_review", "message": f"{review_count} active dialogue take(s) still need review."})
        if unlocked_count:
            warnings.append({"code": "unlocked_takes", "message": f"{unlocked_count} active dialogue take(s) are not locked."})

        planned_files = self._planned_file_names(package_name, request, placements, chapters, scenes)
        return {
            "ready": not errors,
            "project_id": project_id,
            "package_name": package_name,
            "audio_format": audio_format,
            "errors": errors,
            "warnings": warnings,
            "counts": {
                "tracks": len(project.get("tracks") or []),
                "placements": len(placements),
                "missing_media": len(unresolved),
                "chapters": len(chapters),
                "scenes": len(scenes),
                **{f"{key}_clips": value for key, value in category_counts.items()},
            },
            "duration_seconds": round(float(project.get("total_duration", 0.0) or 0.0), 3),
            "planned_files": planned_files,
        }

    @staticmethod
    def _group_placements(placements: List[Dict[str, Any]], level: str) -> List[Dict[str, Any]]:
        key_id = f"script_canvas_{level}_id"
        key_title = f"script_canvas_{level}_title"
        key_index = f"script_canvas_{level}_index"
        grouped: Dict[str, Dict[str, Any]] = {}
        for placement in placements:
            group_id = str(placement.get(key_id) or "").strip()
            title = str(placement.get(key_title) or "").strip()
            raw_index = placement.get(key_index)
            if not group_id and not title and raw_index is None:
                continue
            stable_key = group_id or f"{raw_index}:{title}"
            entry = grouped.setdefault(
                stable_key,
                {
                    "id": group_id,
                    "title": title or f"{level.title()} {len(grouped) + 1}",
                    "index": int(raw_index) if raw_index is not None else len(grouped),
                    "placements": [],
                },
            )
            entry["placements"].append(placement)
        return sorted(grouped.values(), key=lambda item: (item["index"], item["title"], item["id"]))

    def _planned_file_names(
        self,
        package_name: str,
        request: Dict[str, Any],
        placements: List[Dict[str, Any]],
        chapters: List[Dict[str, Any]],
        scenes: List[Dict[str, Any]],
    ) -> List[str]:
        extension = str(request.get("audio_format") or "wav").lower()
        planned: List[str] = []
        if request.get("include_full_mix") and placements:
            planned.append(f"audio/{package_name}-full-mix.{extension}")
        for category, flag in (
            ("dialogue", "include_dialogue_stem"),
            ("sfx", "include_sfx_stem"),
            ("ambience", "include_ambience_stem"),
            ("music", "include_music_stem"),
        ):
            if request.get(flag) and any(item["category"] == category for item in placements):
                planned.append(f"audio/stems/{package_name}-{category}.{extension}")
        if request.get("include_chapter_exports"):
            for position, group in enumerate(chapters, start=1):
                planned.append(f"audio/chapters/{position:02d}-{_slug(group['title'])}.{extension}")
        if request.get("include_scene_exports"):
            for position, group in enumerate(scenes, start=1):
                planned.append(f"audio/scenes/{position:03d}-{_slug(group['title'])}.{extension}")
        if request.get("include_take_sheet"):
            planned.append("reports/take-sheet.csv")
        if request.get("include_cue_sheet"):
            planned.append("reports/cue-sheet.csv")
        if request.get("include_transcript"):
            planned.append("reports/transcript.txt")
        if request.get("include_project_manifest"):
            planned.append("reports/project-manifest.json")
        planned.extend(["README.txt", "package-manifest.json"])
        return planned

    def start_job(
        self,
        project_id: str,
        project: Dict[str, Any],
        request: Dict[str, Any],
        audio_resolver: Callable[[str, str], Optional[str]] = resolve_timeline_export_audio_path,
    ) -> Dict[str, Any]:
        preflight = self.preflight(project_id, project, request, audio_resolver)
        if not preflight["ready"]:
            raise ValueError("Export package preflight failed")
        job_id = uuid.uuid4().hex
        now = utc_now()
        job = {
            "id": job_id,
            "project_id": project_id,
            "package_name": preflight["package_name"],
            "state": "queued",
            "stage": "Waiting to build export package",
            "percent": 0.0,
            "completed_files": 0,
            "total_files": len(preflight["planned_files"]) + 1,
            "current_file": None,
            "files": [],
            "warnings": deepcopy(preflight["warnings"]),
            "failed_files": [],
            "error": None,
            "zip_filename": None,
            "zip_size": 0,
            "partial_package_available": False,
            "created_at": now,
            "updated_at": now,
        }
        with self._lock:
            self._jobs[job_id] = job
            self._cancel_events[job_id] = threading.Event()
            self._write_status(job_id)
        thread = threading.Thread(
            target=self._run_job,
            args=(job_id, deepcopy(project), deepcopy(request), audio_resolver),
            name=f"timeline-export-package-{job_id[:8]}",
            daemon=True,
        )
        thread.start()
        return deepcopy(job)

    def _check_cancelled(self, job_id: str) -> None:
        if self._cancel_events[job_id].is_set():
            raise ExportCancelled("Export package cancelled")

    def _advance(self, job_id: str, completed: int, total: int, stage: str, current_file: Optional[str] = None) -> None:
        self._update_job(
            job_id,
            stage=stage,
            current_file=current_file,
            completed_files=completed,
            total_files=total,
            percent=round(min(100.0, completed / max(1, total) * 100.0), 1),
        )

    @staticmethod
    def _relative_placements(placements: Iterable[Dict[str, Any]], base_ms: int = 0) -> List[Dict[str, Any]]:
        return [{**item, "start_ms": max(0, int(item["start_ms"]) - int(base_ms))} for item in placements]

    def _render_tasks(
        self,
        package_name: str,
        request: Dict[str, Any],
        placements: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        extension = str(request.get("audio_format") or "wav").lower()
        total_duration_ms = max(
            int(round(float(request.get("project_duration_seconds") or 0.0) * 1000)),
            max((int(item["start_ms"]) + int(item["duration_ms"]) for item in placements), default=0),
        )
        tasks: List[Dict[str, Any]] = []
        if request.get("include_full_mix") and placements:
            tasks.append({
                "kind": "full_mix",
                "relative_path": f"audio/{package_name}-full-mix.{extension}",
                "placements": placements,
                "total_duration_ms": total_duration_ms,
                "aligned": True,
            })
        for category, flag in (
            ("dialogue", "include_dialogue_stem"),
            ("sfx", "include_sfx_stem"),
            ("ambience", "include_ambience_stem"),
            ("music", "include_music_stem"),
        ):
            selected = [item for item in placements if item["category"] == category]
            if request.get(flag) and selected:
                tasks.append({
                    "kind": f"{category}_stem",
                    "relative_path": f"audio/stems/{package_name}-{category}.{extension}",
                    "placements": selected,
                    "total_duration_ms": total_duration_ms,
                    "aligned": True,
                })
        for level, flag, directory, width in (
            ("chapter", "include_chapter_exports", "chapters", 2),
            ("scene", "include_scene_exports", "scenes", 3),
        ):
            if not request.get(flag):
                continue
            for position, group in enumerate(self._group_placements(placements, level), start=1):
                base_ms = min(int(item["start_ms"]) for item in group["placements"])
                relative = self._relative_placements(group["placements"], base_ms)
                duration_ms = max(int(item["start_ms"]) + int(item["duration_ms"]) for item in relative)
                tasks.append({
                    "kind": level,
                    "relative_path": f"audio/{directory}/{position:0{width}d}-{_slug(group['title'])}.{extension}",
                    "placements": relative,
                    "total_duration_ms": duration_ms,
                    "aligned": False,
                    "group": {key: value for key, value in group.items() if key != "placements"},
                })
        return tasks

    def _mix_kwargs(self, request: Dict[str, Any], task: Dict[str, Any]) -> Dict[str, Any]:
        aligned = bool(task.get("aligned"))
        is_full_mix = task.get("kind") == "full_mix"
        return {
            "output_format": request.get("audio_format", "wav"),
            "output_bitrate_kbps": int(request.get("output_bitrate_kbps", 192)),
            "total_duration_ms": int(task["total_duration_ms"]),
            "duck_overlaps": bool(request.get("duck_overlaps", True)) if is_full_mix else False,
            "duck_amount_db": float(request.get("duck_amount_db", 6.0)),
            "duck_fade_ms": int(request.get("duck_fade_ms", 120)),
            "normalize_segments": bool(request.get("normalize_segments", True)),
            "target_level_dbfs": float(request.get("target_level_dbfs", -19.0)),
            "peak_limit_dbfs": float(request.get("peak_limit_dbfs", -1.0)),
            "normalize_final_mix": bool(request.get("normalize_final_mix", True)),
            "trim_leading_silence": False if aligned else bool(request.get("trim_leading_silence", True)),
            "trim_trailing_silence": False if aligned else bool(request.get("trim_trailing_silence", True)),
            "trim_silence_threshold_dbfs": float(request.get("trim_silence_threshold_dbfs", -42.0)),
            "trim_min_silence_len_ms": int(request.get("trim_min_silence_len_ms", 120)),
            "fade_in_ms": int(request.get("fade_in_ms", 0)),
            "fade_out_ms": int(request.get("fade_out_ms", 60)),
            "sample_rate": int(request.get("sample_rate", 48000)),
            "bit_depth": int(request.get("bit_depth", 24)),
            "channels": int(request.get("channels", 2)),
        }

    @staticmethod
    def _ffprobe_audio(path: Path) -> Dict[str, Any]:
        ffprobe = shutil.which("ffprobe")
        if not ffprobe:
            return {}
        process = subprocess.run(
            [
                ffprobe,
                "-v", "error",
                "-select_streams", "a:0",
                "-show_entries", "stream=sample_rate,channels,bits_per_raw_sample,sample_fmt",
                "-of", "json",
                str(path),
            ],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        if process.returncode != 0:
            return {}
        payload = json.loads(process.stdout or "{}")
        streams = payload.get("streams") or []
        return streams[0] if streams else {}

    def _inspect_output(self, path: Path, request: Dict[str, Any], expected_duration_ms: int) -> Dict[str, Any]:
        audio = AudioSegment.from_file(str(path))
        probe = self._ffprobe_audio(path)
        peak_dbfs = float(audio.max_dBFS)
        silent = not math.isfinite(peak_dbfs)
        sample_rate = int(probe.get("sample_rate") or audio.frame_rate)
        channels = int(probe.get("channels") or audio.channels)
        raw_bits = int(probe.get("bits_per_raw_sample") or 0) or int(audio.sample_width * 8)
        duration_ms = len(audio)
        issues: List[str] = []
        if duration_ms <= 0:
            issues.append("Output duration is zero.")
        if abs(duration_ms - int(expected_duration_ms)) > 150:
            issues.append(
                f"Output duration {duration_ms} ms differs from the expected {expected_duration_ms} ms."
            )
        if sample_rate != int(request.get("sample_rate", 48000)):
            issues.append(f"Output sample rate is {sample_rate} Hz instead of {request.get('sample_rate')} Hz.")
        if channels != int(request.get("channels", 2)):
            issues.append(f"Output has {channels} channel(s) instead of {request.get('channels')}.")
        if str(request.get("audio_format")) in {"wav", "flac"} and raw_bits != int(request.get("bit_depth", 24)):
            issues.append(f"Output bit depth is {raw_bits} instead of {request.get('bit_depth')}.")
        if silent:
            issues.append("Output is silent.")
        if math.isfinite(peak_dbfs) and peak_dbfs > 0.0:
            issues.append(f"Output peak {peak_dbfs:.2f} dBFS clips above 0 dBFS.")
        return {
            "duration_ms": duration_ms,
            "sample_rate": sample_rate,
            "channels": channels,
            "bit_depth": raw_bits,
            "peak_dbfs": None if silent else round(peak_dbfs, 3),
            "level_dbfs": None if not math.isfinite(float(audio.dBFS)) else round(float(audio.dBFS), 3),
            "silent": silent,
            "issues": issues,
        }

    @staticmethod
    def _write_text(path: Path, text: str) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8", newline="\n")

    @staticmethod
    def _csv_text(fieldnames: List[str], rows: Iterable[Dict[str, Any]]) -> str:
        buffer = io.StringIO(newline="")
        writer = csv.DictWriter(buffer, fieldnames=fieldnames, lineterminator="\n", extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            writer.writerow(row)
        return buffer.getvalue()

    def _write_reports(
        self,
        package_dir: Path,
        request: Dict[str, Any],
        project: Dict[str, Any],
        placements: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        written: List[Dict[str, Any]] = []
        if request.get("include_cue_sheet"):
            relative = "reports/cue-sheet.csv"
            rows = []
            for item in placements:
                rows.append({
                    "start": _timestamp(item["start_time"]),
                    "end": _timestamp(item["start_time"] + item["duration"]),
                    "duration_seconds": f"{item['duration']:.3f}",
                    "category": item["category"],
                    "track": item["track_name"],
                    "script_role_or_source": item["speaker_filename"],
                    "text_or_cue": item["text"],
                    "audio_filename": item["audio_filename"],
                    "chapter": item.get("script_canvas_chapter_title") or "",
                    "scene": item.get("script_canvas_scene_title") or "",
                    "segment_id": item["segment_id"],
                })
            text = self._csv_text(
                ["start", "end", "duration_seconds", "category", "track", "script_role_or_source", "text_or_cue", "audio_filename", "chapter", "scene", "segment_id"],
                rows,
            )
            self._write_text(_package_path(package_dir, relative), text)
            written.append({"relative_path": relative, "kind": "cue_sheet"})

        if request.get("include_take_sheet"):
            relative = "reports/take-sheet.csv"
            rows = []
            for item in placements:
                if item["category"] != "dialogue":
                    continue
                for take in item.get("takes") or []:
                    rows.append({
                        "segment_id": item["segment_id"],
                        "line_id": item.get("script_canvas_line_id") or "",
                        "script_role": item["track_name"],
                        "authored_text": take.get("authored_text") or item["text"],
                        "spoken_text": take.get("spoken_text") or item["text"],
                        "take_id": take.get("take_id") or "",
                        "active": str(take.get("take_id") == item.get("active_take_id")).lower(),
                        "locked": str(bool(take.get("locked"))).lower(),
                        "rejected": str(bool(take.get("rejected"))).lower(),
                        "audio_filename": take.get("audio_filename") or "",
                        "engine": take.get("engine") or "IndexTTS2",
                        "voice_filename": take.get("speaker_filename") or item["speaker_filename"],
                        "seed": take.get("seed") if take.get("seed") is not None else "",
                        "generated_at": take.get("generated_at") or "",
                        "emotion_method": take.get("emotion_control_method") or "",
                        "emotion_vectors": _json_text(take.get("emotion_vectors") or []),
                        "emotion_text": take.get("emotion_text") or "",
                        "pronunciation_matches": _json_text(take.get("pronunciation_matches") or []),
                        "generation_settings": _json_text(take.get("generation_settings") or {}),
                        "generation_provenance": _json_text(take.get("generation_provenance") or {}),
                        "quality_score": take.get("quality_score") if take.get("quality_score") is not None else "",
                        "quality_verdict": take.get("quality_verdict") or "",
                        "quality_evidence": _json_text(take.get("quality_report") or take.get("judge_report") or {}),
                    })
            text = self._csv_text(
                ["segment_id", "line_id", "script_role", "authored_text", "spoken_text", "take_id", "active", "locked", "rejected", "audio_filename", "engine", "voice_filename", "seed", "generated_at", "emotion_method", "emotion_vectors", "emotion_text", "pronunciation_matches", "generation_settings", "generation_provenance", "quality_score", "quality_verdict", "quality_evidence"],
                rows,
            )
            self._write_text(_package_path(package_dir, relative), text)
            written.append({"relative_path": relative, "kind": "take_sheet"})

        if request.get("include_transcript"):
            relative = "reports/transcript.txt"
            lines = [f"{project.get('project_name') or 'Draft to Take'} - transcript", ""]
            for item in placements:
                if item["category"] == "dialogue":
                    role = item["track_name"] or item["speaker_filename"] or "Speaker"
                    lines.append(f"[{_timestamp(item['start_time'])}] {role}: {item['text']}")
            self._write_text(_package_path(package_dir, relative), "\n".join(lines).rstrip() + "\n")
            written.append({"relative_path": relative, "kind": "transcript"})

        if request.get("include_project_manifest"):
            relative = "reports/project-manifest.json"
            payload = {
                "schema_version": 1,
                "project": project,
                "note": "This manifest references media by filename. Prepared voices, source samples, and model files are not bundled.",
            }
            self._write_text(_package_path(package_dir, relative), json.dumps(payload, indent=2, sort_keys=True) + "\n")
            written.append({"relative_path": relative, "kind": "project_manifest"})
        return written

    @staticmethod
    def _file_record(package_dir: Path, relative_path: str, kind: str, inspection: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        path = _package_path(package_dir, relative_path)
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        return {
            "relative_path": relative_path.replace("\\", "/"),
            "kind": kind,
            "size_bytes": path.stat().st_size,
            "sha256": digest,
            "audio": inspection,
        }

    @staticmethod
    def _write_deterministic_zip(package_dir: Path, zip_path: Path) -> None:
        zip_path.parent.mkdir(parents=True, exist_ok=True)
        temporary = zip_path.with_suffix(".zip.part")
        temporary.unlink(missing_ok=True)
        with zipfile.ZipFile(temporary, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
            for path in sorted(item for item in package_dir.rglob("*") if item.is_file()):
                relative = path.relative_to(package_dir).as_posix()
                info = zipfile.ZipInfo(relative, date_time=FIXED_ZIP_TIME)
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o644 << 16
                info.create_system = 3
                archive.writestr(info, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
        temporary.replace(zip_path)

    def _run_job(
        self,
        job_id: str,
        project: Dict[str, Any],
        request: Dict[str, Any],
        audio_resolver: Callable[[str, str], Optional[str]],
    ) -> None:
        job_root = self._job_root(job_id)
        package_name = self._jobs[job_id]["package_name"]
        package_dir = safe_child_path(job_root, package_name)
        zip_path = safe_child_path(job_root, f"{package_name}.zip")
        try:
            self._update_job(job_id, state="running", stage="Preparing export package")
            self._check_cancelled(job_id)
            placements, unresolved = collect_timeline_export_placements(
                self._jobs[job_id]["project_id"], project, audio_resolver
            )
            if unresolved:
                raise RuntimeError("Timeline media changed after preflight; run preflight again.")
            package_dir.mkdir(parents=True, exist_ok=True)
            request["project_duration_seconds"] = float(project.get("total_duration", 0.0) or 0.0)
            audio_tasks = self._render_tasks(package_name, request, placements)
            report_count = sum(
                bool(request.get(key))
                for key in ("include_take_sheet", "include_cue_sheet", "include_transcript", "include_project_manifest")
            )
            total = len(audio_tasks) + report_count + 3
            self._update_job(job_id, total_files=total)
            completed = 0
            file_records: List[Dict[str, Any]] = []
            failed_files: List[Dict[str, Any]] = []

            for task in audio_tasks:
                self._check_cancelled(job_id)
                relative = task["relative_path"]
                self._advance(job_id, completed, total, f"Rendering {task['kind'].replace('_', ' ')}", relative)
                output_path = _package_path(package_dir, relative)
                output_path.parent.mkdir(parents=True, exist_ok=True)
                try:
                    mix_result = self._mixer(
                        task["placements"],
                        str(output_path),
                        **self._mix_kwargs(request, task),
                    )
                    inspection = self._inspect_output(
                        output_path,
                        request,
                        int(mix_result.get("duration_ms") or task["total_duration_ms"]),
                    )
                    if inspection["issues"]:
                        raise RuntimeError(" ".join(inspection["issues"]))
                    file_records.append(self._file_record(package_dir, relative, task["kind"], inspection))
                except Exception as exc:
                    output_path.unlink(missing_ok=True)
                    failed_files.append({"relative_path": relative, "stage": "render", "error": str(exc)})
                completed += 1
                self._advance(job_id, completed, total, "Audio render step complete")

            self._check_cancelled(job_id)
            self._advance(job_id, completed, total, "Writing production reports")
            try:
                reports = self._write_reports(package_dir, request, project, placements)
                for report in reports:
                    file_records.append(self._file_record(package_dir, report["relative_path"], report["kind"]))
                    completed += 1
                    self._advance(job_id, completed, total, "Production report written", report["relative_path"])
            except Exception as exc:
                failed_files.append({"relative_path": "reports", "stage": "report", "error": str(exc)})

            self._check_cancelled(job_id)
            readme_relative = "README.txt"
            readme = (
                f"{project.get('project_name') or package_name}\n"
                "Draft to Take professional export package\n\n"
                "audio/ contains the rendered mix, aligned stems, and optional chapter/scene renders.\n"
                "reports/ contains cue, take, transcript, and project metadata selected at export time.\n"
                "Prepared voices, imported samples, model files, and application source code are not bundled.\n"
                "All aligned stems begin at timeline zero and share the full project duration.\n"
            )
            self._write_text(_package_path(package_dir, readme_relative), readme)
            file_records.append(self._file_record(package_dir, readme_relative, "readme"))
            completed += 1
            self._advance(job_id, completed, total, "Writing package manifest", "package-manifest.json")

            manifest_relative = "package-manifest.json"
            manifest = {
                "schema_version": 1,
                "product": "Draft to Take",
                "project_id": self._jobs[job_id]["project_id"],
                "project_name": project.get("project_name"),
                "project_updated_at": project.get("updated_at"),
                "package_name": package_name,
                "status": "complete" if not failed_files else "partial_failed",
                "export_settings": {key: value for key, value in request.items() if key != "project_duration_seconds"},
                "files": sorted(file_records, key=lambda item: item["relative_path"]),
                "failed_files": failed_files,
                "warnings": self._jobs[job_id].get("warnings") or [],
            }
            self._write_text(
                _package_path(package_dir, manifest_relative),
                json.dumps(manifest, indent=2, sort_keys=True) + "\n",
            )
            file_records.append(self._file_record(package_dir, manifest_relative, "package_manifest"))
            completed += 1

            self._check_cancelled(job_id)
            self._advance(job_id, completed, total, "Compressing deterministic ZIP", zip_path.name)
            self._write_deterministic_zip(package_dir, zip_path)
            completed += 1
            terminal_state = "completed" if not failed_files else "failed"
            stage = "Export package is ready" if not failed_files else "Export finished with failed files"
            self._update_job(
                job_id,
                state=terminal_state,
                stage=stage,
                percent=100.0,
                completed_files=completed,
                total_files=total,
                current_file=None,
                files=sorted(file_records, key=lambda item: item["relative_path"]),
                failed_files=failed_files,
                error=None if not failed_files else f"{len(failed_files)} package file(s) failed",
                zip_filename=zip_path.name,
                zip_size=zip_path.stat().st_size,
                partial_package_available=bool(failed_files),
            )
        except ExportCancelled:
            shutil.rmtree(package_dir, ignore_errors=True)
            zip_path.unlink(missing_ok=True)
            self._update_job(
                job_id,
                state="cancelled",
                stage="Export package cancelled",
                current_file=None,
                error=None,
            )
        except Exception as exc:
            self._update_job(
                job_id,
                state="failed",
                stage="Export package failed",
                current_file=None,
                error=str(exc),
            )

    def get_job(self, job_id: str) -> Dict[str, Any]:
        safe_job_id = clean_filename(job_id)
        with self._lock:
            if safe_job_id in self._jobs:
                return deepcopy(self._jobs[safe_job_id])
        status_path = self._status_path(safe_job_id)
        if not status_path.is_file():
            raise KeyError(job_id)
        job = json.loads(status_path.read_text(encoding="utf-8"))
        with self._lock:
            self._jobs[safe_job_id] = job
        return deepcopy(job)

    def cancel_job(self, job_id: str) -> Dict[str, Any]:
        with self._lock:
            job = self.get_job(job_id)
            if job["state"] in TERMINAL_EXPORT_STATES:
                return job
            event = self._cancel_events.get(job_id)
            if event:
                event.set()
            return self._update_job(job_id, state="cancelling", stage="Finishing the current file, then cancelling")

    def resolve_zip(self, job_id: str, project_id: str) -> Path:
        job = self.get_job(job_id)
        if str(job.get("project_id")) != str(project_id):
            raise KeyError(job_id)
        filename = str(job.get("zip_filename") or "")
        if not filename:
            raise FileNotFoundError("Export package ZIP is not available")
        path = safe_child_path(self._job_root(job_id), clean_filename(filename))
        if not path.is_file():
            raise FileNotFoundError("Export package ZIP is missing")
        return path

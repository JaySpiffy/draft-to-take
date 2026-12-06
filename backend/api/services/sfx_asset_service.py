"""SFX/ambience/music asset library and optional sidecar adapter."""

from __future__ import annotations

import json
import re
import time
import uuid
import wave
from pathlib import Path
from typing import Any, BinaryIO, Callable, Dict, List, Optional
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from ..config import settings
from ..core.app_paths import AMBIENCE_ASSETS_DIR, MUSIC_ASSETS_DIR, SFX_ASSETS_DIR
from ..core.path_security import clean_filename
from ..core.vram_guard import get_cuda_vram_snapshot, wait_for_cuda_vram
from ..exceptions import SoundCueGenerationError, ValidationError
from ..models import SfxAssetInfo, TimelineMediaType
from ..providers.adapters import SidecarMusicAdapter, SidecarSoundEffectAdapter


SUPPORTED_AUDIO_EXTENSIONS = {".wav", ".mp3", ".ogg", ".flac", ".m4a"}
MAX_SOUND_ASSET_UPLOAD_BYTES = 250 * 1024 * 1024


def summarize_sidecar_error_body(error_body: str) -> str:
    """Return a human-readable summary for sidecar HTTP validation/errors."""
    trimmed = (error_body or "").strip()
    if not trimmed:
        return ""
    try:
        parsed = json.loads(trimmed)
    except json.JSONDecodeError:
        return trimmed[:400]

    detail = parsed.get("detail") if isinstance(parsed, dict) else None
    if isinstance(detail, list):
        summaries: List[str] = []
        for item in detail[:4]:
            if not isinstance(item, dict):
                summaries.append(str(item))
                continue
            loc = ".".join(str(part) for part in item.get("loc", []) if part != "body")
            message = str(item.get("msg") or item.get("type") or "validation failed")
            input_value = item.get("input")
            summary = f"{loc}: {message}" if loc else message
            if input_value is not None:
                input_text = repr(input_value)
                if len(input_text) <= 90:
                    summary = f"{summary} (got {input_text})"
            summaries.append(summary)
        return "; ".join(summaries)
    if isinstance(detail, str):
        return detail[:400]
    if isinstance(parsed, dict):
        message = parsed.get("message") or parsed.get("error")
        if message:
            return str(message)[:400]
    return trimmed[:400]


def normalize_timeline_media_type(value: Any, fallback: TimelineMediaType = TimelineMediaType.SFX) -> TimelineMediaType:
    if isinstance(value, TimelineMediaType):
        return value
    try:
        return TimelineMediaType(str(value or fallback.value))
    except ValueError:
        return fallback


class SfxAssetService:
    """Lazy adapter for sound-design generation sidecars and local asset browsing."""

    def __init__(
        self,
        sfx_dir: Optional[Path] = None,
        ambience_dir: Optional[Path] = None,
        music_dir: Optional[Path] = None,
        external_service_url: Optional[str] = None,
        music_external_service_url: Optional[str] = None,
        http_client: Optional[Callable[[str, str, Optional[Dict[str, Any]], float], Dict[str, Any]]] = None,
        http_timeout: Optional[float] = None,
    ):
        self.sfx_dir = Path(sfx_dir or SFX_ASSETS_DIR)
        self.ambience_dir = Path(ambience_dir or AMBIENCE_ASSETS_DIR)
        self.music_dir = Path(music_dir or MUSIC_ASSETS_DIR)
        self.external_service_url = (external_service_url if external_service_url is not None else (settings.sfx_service_url or "")).rstrip("/")
        if music_external_service_url is not None:
            configured_music_url = music_external_service_url
        elif external_service_url is not None:
            configured_music_url = external_service_url
        else:
            configured_music_url = settings.music_service_url or ""
        self.music_external_service_url = configured_music_url.rstrip("/")
        self.http_client = http_client
        self.http_timeout = float(http_timeout if http_timeout is not None else settings.sfx_service_timeout)
        self._vram_pressure_callbacks: List[Callable[[Dict[str, Any], str], Any]] = []
        self.sfx_dir.mkdir(parents=True, exist_ok=True)
        self.ambience_dir.mkdir(parents=True, exist_ok=True)
        self.music_dir.mkdir(parents=True, exist_ok=True)
        self.sound_engine_adapter = SidecarSoundEffectAdapter(
            generate_callback=lambda payload: self._generate_via_sound_adapter(payload, music=False),
            batch_callback=lambda payload: self._generate_via_sound_adapter(payload, music=False, batch=True),
            health_callback=lambda: self._status_for_service(self.external_service_url, "MOSS-SoundEffect"),
        )
        self.music_engine_adapter = SidecarMusicAdapter(
            generate_callback=lambda payload: self._generate_via_sound_adapter(payload, music=True),
            batch_callback=lambda payload: self._generate_via_sound_adapter(payload, music=True, batch=True),
            health_callback=lambda: self._status_for_service(self.music_external_service_url, "ACE-Step music"),
        )

    def set_vram_pressure_callbacks(self, callbacks: Optional[List[Callable[[Dict[str, Any], str], Any]]] = None) -> None:
        """Register app-level model evictors used before sound-design sidecar loads."""
        self._vram_pressure_callbacks = [callback for callback in (callbacks or []) if callable(callback)]

    def _run_vram_pressure_callbacks(self, snapshot: Dict[str, Any], reason: str) -> List[Dict[str, Any]]:
        events: List[Dict[str, Any]] = []
        for callback in self._vram_pressure_callbacks:
            try:
                result = callback(snapshot, reason)
            except Exception as exc:
                events.append({"status": "callback-error", "reason": reason, "error": str(exc)})
                continue
            if isinstance(result, list):
                events.extend(item for item in result if isinstance(item, dict))
            elif isinstance(result, dict):
                events.append(result)
        return events

    def _purpose(self) -> str:
        return "Creates reusable SFX, ambience, and music WAV assets for timeline tracks; dialogue still uses IndexTTS2."

    def _asset_dir_for_category(self, category: TimelineMediaType | str) -> Path:
        normalized = normalize_timeline_media_type(category)
        if normalized == TimelineMediaType.MUSIC:
            return self.music_dir
        if normalized == TimelineMediaType.AMBIENCE:
            return self.ambience_dir
        return self.sfx_dir

    def _asset_url(self, category: TimelineMediaType, filename: str) -> str:
        return f"/api/sfx/audio/{category.value}/{clean_filename(Path(filename).name)}"

    def _metadata_path(self, audio_path: Path) -> Path:
        return audio_path.with_suffix(f"{audio_path.suffix}.json")

    def _prepare_vram_for_generation(self, categories: List[TimelineMediaType], cue_count: int) -> Dict[str, Any]:
        """Make room for the external sound-design model before asking it to load."""
        if not settings.vram_guard_enabled:
            return {"guarded": False, "ready": True, "status": "disabled"}

        normalized_categories = categories or [TimelineMediaType.SFX]
        requires_music = any(category == TimelineMediaType.MUSIC for category in normalized_categories)
        required_mb = max(
            0,
            int(settings.vram_guard_music_min_free_mb if requires_music else settings.vram_guard_sfx_min_free_mb),
        )
        category_label = "music" if requires_music else "sound-design"
        reason = f"{category_label} sidecar generation ({max(1, int(cue_count))} cue(s))"
        preflight_events: List[Dict[str, Any]] = []

        # Evict app-managed dialogue/script models before waiting, not only
        # after the first low-memory poll. Mixed episode generation needs the
        # Release the TTS model before an isolated sound worker claims VRAM.
        snapshot = get_cuda_vram_snapshot()
        if snapshot.get("available"):
            preflight_events = self._run_vram_pressure_callbacks(
                snapshot,
                f"preflight-before-{category_label}-generation",
            )

        def _on_pressure(snapshot: Dict[str, Any]) -> Dict[str, Any]:
            external_events = self._run_vram_pressure_callbacks(snapshot, f"before-{category_label}-generation")
            return {
                "status": "sfx-vram-pressure",
                "category": category_label,
                "free_mb_before": snapshot.get("free_mb"),
                "external_events": external_events,
            }

        readiness = wait_for_cuda_vram(
            min_free_mb=required_mb,
            reason=reason,
            on_pressure=_on_pressure,
        )
        if preflight_events:
            readiness["events"] = [*preflight_events, *(readiness.get("events") or [])]
        if not readiness.get("ready", True):
            raise SoundCueGenerationError(
                f"Not enough free GPU VRAM to load the {category_label} model. "
                "Draft to Take unloaded idle app-managed models where it safely could; "
                "active or manually loaded models are still using VRAM.",
                details={
                    "required_free_mb": required_mb,
                    "category": category_label,
                    "cue_count": cue_count,
                    "vram_guard": readiness,
                },
            )
        return readiness

    def _read_metadata(self, audio_path: Path) -> Dict[str, Any]:
        metadata_path = self._metadata_path(audio_path)
        if not metadata_path.is_file():
            return {}
        try:
            return json.loads(metadata_path.read_text(encoding="utf-8"))
        except Exception:
            return {}

    def _persist_generation_provenance(
        self,
        audio_path: Path,
        provenance: Dict[str, Any],
    ) -> None:
        if not audio_path.is_file() or not provenance:
            return
        metadata = self._read_metadata(audio_path)
        metadata["generation_provenance"] = dict(provenance)
        self._metadata_path(audio_path).write_text(json.dumps(metadata, indent=2), encoding="utf-8")

    def _audio_duration_seconds(self, audio_path: Path) -> float:
        if audio_path.suffix.lower() == ".wav":
            try:
                with wave.open(str(audio_path), "rb") as handle:
                    frames = handle.getnframes()
                    frame_rate = handle.getframerate() or 1
                    return round(frames / float(frame_rate), 3)
            except Exception:
                return 0.0
        try:
            from pydub import AudioSegment

            return round(len(AudioSegment.from_file(audio_path)) / 1000.0, 3)
        except Exception:
            return 0.0

    def _asset_info_from_path(self, audio_path: Path, category: TimelineMediaType) -> SfxAssetInfo:
        metadata = self._read_metadata(audio_path)
        return SfxAssetInfo(
            filename=audio_path.name,
            category=TimelineMediaType(str(metadata.get("category") or category.value)),
            prompt=metadata.get("prompt"),
            model_prompt=metadata.get("model_prompt"),
            duration=float(metadata.get("duration") or self._audio_duration_seconds(audio_path)),
            size_bytes=audio_path.stat().st_size,
            locked=bool(metadata.get("locked", False)),
            take_index=metadata.get("take_index"),
            engine=metadata.get("engine"),
            generation_steps=metadata.get("generation_steps"),
            candidate_count=metadata.get("candidate_count"),
            quality_score=metadata.get("quality_score"),
            quality_warning=metadata.get("quality_warning"),
            generation_provenance=metadata.get("generation_provenance") or {},
            created_at=metadata.get("created_at"),
            url=self._asset_url(category, audio_path.name),
        )

    def list_assets(self, category: Optional[TimelineMediaType | str] = None) -> List[SfxAssetInfo]:
        """Return generated/imported SFX, ambience, and music assets."""
        categories: List[TimelineMediaType]
        if category:
            categories = [normalize_timeline_media_type(category)]
        else:
            categories = [TimelineMediaType.SFX, TimelineMediaType.AMBIENCE, TimelineMediaType.MUSIC]

        assets: List[SfxAssetInfo] = []
        for asset_category in categories:
            asset_dir = self._asset_dir_for_category(asset_category)
            for audio_path in sorted(asset_dir.glob("*"), key=lambda item: item.stat().st_mtime if item.exists() else 0, reverse=True):
                if audio_path.suffix.lower() not in SUPPORTED_AUDIO_EXTENSIONS:
                    continue
                assets.append(self._asset_info_from_path(audio_path, asset_category))
        return assets

    def resolve_asset_path(self, category: TimelineMediaType | str, filename: str) -> Path:
        asset_dir = self._asset_dir_for_category(category)
        safe_name = clean_filename(Path(filename).name)
        candidate = (asset_dir / safe_name).resolve()
        if not candidate.is_file():
            raise ValidationError(f"Sound asset not found: {safe_name}")
        return candidate

    def delete_asset(self, category: TimelineMediaType | str, filename: str) -> Dict[str, Any]:
        """Delete a generated/imported SFX, ambience, or music asset and its sidecar metadata."""
        normalized_category = normalize_timeline_media_type(category)
        audio_path = self.resolve_asset_path(normalized_category, filename)
        metadata_path = self._metadata_path(audio_path)
        deleted_files: List[str] = []

        audio_path.unlink()
        deleted_files.append(audio_path.name)

        if metadata_path.is_file():
            metadata_path.unlink()
            deleted_files.append(metadata_path.name)

        return {
            "deleted": True,
            "category": normalized_category.value,
            "filename": audio_path.name,
            "deleted_files": deleted_files,
            "message": f"Deleted {normalized_category.value} asset {audio_path.name}",
        }

    def import_asset(
        self,
        source: BinaryIO,
        filename: str,
        category: TimelineMediaType | str,
        display_name: Optional[str] = None,
    ) -> SfxAssetInfo:
        """Import user-owned audio into a timeline-ready sound library."""
        normalized_category = normalize_timeline_media_type(category)
        original_name = clean_filename(Path(filename or "audio.wav").name)
        extension = Path(original_name).suffix.lower()
        if extension not in SUPPORTED_AUDIO_EXTENSIONS:
            supported = ", ".join(sorted(SUPPORTED_AUDIO_EXTENSIONS))
            raise ValidationError(f"Unsupported audio format. Supported formats: {supported}")

        requested_stem = str(display_name or Path(original_name).stem).strip()
        safe_stem = re.sub(r"[^A-Za-z0-9._-]+", "_", requested_stem).strip("._-") or "imported_audio"
        asset_dir = self._asset_dir_for_category(normalized_category)
        target_path = asset_dir / f"{safe_stem}{extension}"
        duplicate_index = 2
        while target_path.exists():
            target_path = asset_dir / f"{safe_stem}_{duplicate_index}{extension}"
            duplicate_index += 1

        temporary_path = asset_dir / f".{uuid.uuid4().hex}{extension}"
        byte_count = 0
        try:
            with temporary_path.open("wb") as output:
                while True:
                    chunk = source.read(1024 * 1024)
                    if not chunk:
                        break
                    byte_count += len(chunk)
                    if byte_count > MAX_SOUND_ASSET_UPLOAD_BYTES:
                        raise ValidationError("Audio file is too large. The maximum import size is 250 MB.")
                    output.write(chunk)

            if byte_count == 0:
                raise ValidationError("The uploaded audio file is empty.")

            duration = self._audio_duration_seconds(temporary_path)
            if duration <= 0:
                raise ValidationError("The uploaded file could not be read as audio.")

            temporary_path.replace(target_path)
            metadata = {
                "category": normalized_category.value,
                "prompt": requested_stem,
                "duration": duration,
                "engine": "user-import",
                "source_filename": original_name,
                "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                "locked": False,
            }
            self._metadata_path(target_path).write_text(json.dumps(metadata, indent=2), encoding="utf-8")
            return self._asset_info_from_path(target_path, normalized_category)
        except Exception:
            if temporary_path.is_file():
                temporary_path.unlink()
            if target_path.is_file() and not self._metadata_path(target_path).is_file():
                target_path.unlink()
            raise

    def _external_request(
        self,
        method: str,
        path: str,
        payload: Optional[Dict[str, Any]] = None,
        timeout: Optional[float] = None,
        service_url: Optional[str] = None,
        service_name: str = "SFX",
    ) -> Dict[str, Any]:
        resolved_service_url = (service_url if service_url is not None else self.external_service_url).rstrip("/")
        if not resolved_service_url:
            raise SoundCueGenerationError(f"{service_name} service URL is not configured.")

        request_timeout = float(timeout if timeout is not None else self.http_timeout)
        if self.http_client is not None:
            return self.http_client(method, path, payload, request_timeout)

        url = f"{resolved_service_url}{path}"
        data = None if payload is None else json.dumps(payload).encode("utf-8")
        headers = {"Accept": "application/json"}
        if data is not None:
            headers["Content-Type"] = "application/json"

        request = Request(url, data=data, headers=headers, method=method)
        try:
            with urlopen(request, timeout=request_timeout) as response:
                body = response.read().decode("utf-8")
        except HTTPError as exc:
            error_body = exc.read().decode("utf-8", errors="replace")
            sidecar_summary = summarize_sidecar_error_body(error_body)
            message = f"{service_name} service returned HTTP {exc.code}"
            if sidecar_summary:
                message = f"{message}: {sidecar_summary}"
            raise SoundCueGenerationError(
                message,
                details={
                    "service_url": resolved_service_url,
                    "response": error_body[:1000],
                    "sidecar_error": sidecar_summary,
                },
            ) from exc
        except URLError as exc:
            raise SoundCueGenerationError(
                f"{service_name} service is not reachable: {exc.reason}",
                details={"service_url": resolved_service_url},
            ) from exc
        except TimeoutError as exc:
            raise SoundCueGenerationError(
                f"{service_name} service request timed out.",
                details={"service_url": resolved_service_url, "timeout": request_timeout},
            ) from exc

        try:
            return json.loads(body or "{}")
        except json.JSONDecodeError as exc:
            raise SoundCueGenerationError(
                f"{service_name} service returned invalid JSON.",
                details={"service_url": resolved_service_url, "response": body[:1000]},
            ) from exc

    def _engine_adapter_for_category(self, category: TimelineMediaType):
        return self.music_engine_adapter if category == TimelineMediaType.MUSIC else self.sound_engine_adapter

    def _generate_via_sound_adapter(
        self,
        payload: Dict[str, Any],
        *,
        music: bool,
        batch: bool = False,
    ) -> Dict[str, Any]:
        service_url = self.music_external_service_url if music else self.external_service_url
        service_name = "ACE-Step music" if music else "MOSS-SoundEffect"
        if batch:
            items = list(payload.get("items") or [])
            timeout = max(
                self.http_timeout,
                sum(float(item.get("duration") or 0.0) for item in items)
                + (sum(int(item.get("take_count") or 0) for item in items) * 60.0),
            )
            path = "/generate-batch"
        else:
            timeout = max(self.http_timeout, float(payload.get("duration") or 0.0) + 120.0)
            path = "/generate"
        return self._external_request(
            "POST",
            path,
            payload=payload,
            timeout=timeout,
            service_url=service_url,
            service_name=service_name,
        )

    def _status_for_service(self, service_url: str, service_name: str) -> Dict[str, Any]:
        if not service_url:
            return {
                "available": False,
                "model_loaded": False,
                "service_url": "",
                "service_error": f"{service_name} service URL is not configured.",
            }
        try:
            result = self._external_request(
                "GET",
                "/status",
                timeout=min(self.http_timeout, 10.0),
                service_url=service_url,
                service_name=service_name,
            )
            result.setdefault("available", False)
            result.setdefault("model_loaded", False)
            result["service_url"] = service_url
            return result
        except Exception as exc:
            message = getattr(exc, "message", str(exc))
            if message.startswith("TTS generation error: "):
                message = message.replace("TTS generation error: ", "", 1)
            return {
                "available": False,
                "model_loaded": False,
                "service_url": service_url,
                "service_error": message,
            }

    def status(self) -> Dict[str, Any]:
        """Return lightweight availability/loading status for the UI."""
        sound = self._status_for_service(self.external_service_url, "MOSS-SoundEffect")
        music = self._status_for_service(self.music_external_service_url, "ACE-Step music")
        sound_available = bool(sound.get("available"))
        music_available = bool(music.get("available"))
        all_available = sound_available and music_available
        return {
            "available": all_available,
            "partially_available": (sound_available or music_available) and not all_available,
            "model_loaded": bool(sound.get("model_loaded") or music.get("model_loaded")),
            "mode": "isolated-model-workers",
            "purpose": self._purpose(),
            "service_url": self.external_service_url,
            "music_service_url": self.music_external_service_url,
            "engines": {"sound": sound, "music": music},
            "service_error": None
            if all_available
            else "One or more sound-generation workers are unavailable.",
        }

    def generate(self, request: Any) -> Dict[str, Any]:
        """Generate SFX, ambience, or music takes through the sidecar."""
        category = normalize_timeline_media_type(getattr(request, "category", TimelineMediaType.SFX.value))
        self._prepare_vram_for_generation([category], 1)
        payload = {
            "prompt": getattr(request, "prompt", ""),
            "category": category.value,
            "duration": float(getattr(request, "duration", 1.5)),
            "take_count": int(getattr(request, "take_count", 3)),
            "output_name": getattr(request, "output_name", None),
            "keep_model_loaded": bool(getattr(request, "keep_model_loaded", False)),
            "auto_unload_after_generation": bool(settings.sfx_auto_unload_after_generation),
        }
        adapter = self._engine_adapter_for_category(category)
        if category == TimelineMediaType.MUSIC:
            result = dict(adapter.generate_music(payload))
        else:
            result = dict(adapter.generate_sound_effect(payload))
        raw_assets = result.get("assets") or []
        generation_provenance = result.get("generation_provenance") or {}
        assets: List[SfxAssetInfo] = []
        for raw_asset in raw_assets:
            filename = clean_filename(Path(str(raw_asset.get("filename") or "")).name)
            if not filename:
                continue
            asset_category = normalize_timeline_media_type(raw_asset.get("category") or category.value, category)
            asset_dir = self._asset_dir_for_category(asset_category)
            audio_path = asset_dir / filename
            if audio_path.is_file():
                self._persist_generation_provenance(audio_path, generation_provenance)
                assets.append(self._asset_info_from_path(audio_path, asset_category))
            else:
                assets.append(
                    SfxAssetInfo(
                        filename=filename,
                        category=asset_category,
                        prompt=raw_asset.get("prompt") or payload["prompt"],
                        model_prompt=raw_asset.get("model_prompt"),
                        duration=float(raw_asset.get("duration") or payload["duration"]),
                        size_bytes=int(raw_asset.get("size_bytes") or 0),
                        locked=bool(raw_asset.get("locked", False)),
                        take_index=raw_asset.get("take_index"),
                        engine=raw_asset.get("engine"),
                        generation_steps=raw_asset.get("generation_steps"),
                        candidate_count=raw_asset.get("candidate_count"),
                        quality_score=raw_asset.get("quality_score"),
                        quality_warning=raw_asset.get("quality_warning"),
                        generation_provenance=generation_provenance,
                        created_at=raw_asset.get("created_at") or time.strftime("%Y-%m-%d %H:%M:%S"),
                        url=self._asset_url(asset_category, filename),
                    )
                )
        return {
            "assets": assets,
            "status": result.get("status") or self.status(),
            "message": result.get("message") or f"Generated {len(assets)} {category.value} take(s).",
            "generation_provenance": generation_provenance,
        }

    def generate_batch(self, request: Any) -> Dict[str, Any]:
        """Generate a mixed cue batch through the appropriate isolated workers."""
        raw_items = list(getattr(request, "items", []) or [])
        if not raw_items:
            raise ValidationError("At least one sound cue is required.")

        item_payloads: List[Dict[str, Any]] = []
        categories: List[TimelineMediaType] = []
        for raw_item in raw_items:
            category = normalize_timeline_media_type(getattr(raw_item, "category", TimelineMediaType.SFX.value))
            categories.append(category)
            duration = float(getattr(raw_item, "duration", 1.5))
            take_count = int(getattr(raw_item, "take_count", 3))
            item_payloads.append(
                {
                    "prompt": getattr(raw_item, "prompt", ""),
                    "category": category.value,
                    "duration": duration,
                    "take_count": take_count,
                    "output_name": getattr(raw_item, "output_name", None),
                    "keep_model_loaded": True,
                    "auto_unload_after_generation": False,
                }
            )
        self._prepare_vram_for_generation(categories, len(item_payloads))
        grouped_payloads = {
            "sound": [item for item in item_payloads if item["category"] != TimelineMediaType.MUSIC.value],
            "music": [item for item in item_payloads if item["category"] == TimelineMediaType.MUSIC.value],
        }
        results: List[Dict[str, Any]] = []
        for worker, worker_items in grouped_payloads.items():
            if not worker_items:
                continue
            is_music = worker == "music"
            payload = {
                "items": worker_items,
                "keep_model_loaded": bool(getattr(request, "keep_model_loaded", False)),
                "auto_unload_after_generation": bool(settings.sfx_auto_unload_after_generation),
            }
            adapter = self.music_engine_adapter if is_music else self.sound_engine_adapter
            results.append(dict(adapter.generate_batch(payload)))

        raw_assets = [
            (asset, result.get("generation_provenance") or {})
            for result in results
            for asset in (result.get("assets") or [])
        ]
        assets: List[SfxAssetInfo] = []
        for raw_asset, generation_provenance in raw_assets:
            filename = clean_filename(Path(str(raw_asset.get("filename") or "")).name)
            if not filename:
                continue
            asset_category = normalize_timeline_media_type(raw_asset.get("category") or TimelineMediaType.SFX.value)
            asset_dir = self._asset_dir_for_category(asset_category)
            audio_path = asset_dir / filename
            if audio_path.is_file():
                self._persist_generation_provenance(audio_path, generation_provenance)
                assets.append(self._asset_info_from_path(audio_path, asset_category))
                continue
            assets.append(
                SfxAssetInfo(
                    filename=filename,
                    category=asset_category,
                    prompt=raw_asset.get("prompt"),
                    model_prompt=raw_asset.get("model_prompt"),
                    duration=float(raw_asset.get("duration") or 0.0),
                    size_bytes=int(raw_asset.get("size_bytes") or 0),
                    locked=bool(raw_asset.get("locked", False)),
                    take_index=raw_asset.get("take_index"),
                    engine=raw_asset.get("engine"),
                    generation_steps=raw_asset.get("generation_steps"),
                    candidate_count=raw_asset.get("candidate_count"),
                    quality_score=raw_asset.get("quality_score"),
                    quality_warning=raw_asset.get("quality_warning"),
                    generation_provenance=generation_provenance,
                    created_at=raw_asset.get("created_at") or time.strftime("%Y-%m-%d %H:%M:%S"),
                    url=self._asset_url(asset_category, filename),
                )
            )
        return {
            "assets": assets,
            "status": {
                "available": all(bool((result.get("status") or {}).get("available", True)) for result in results),
                "model_loaded": any(bool((result.get("status") or {}).get("model_loaded")) for result in results),
                "mode": "isolated-model-workers",
                "purpose": self._purpose(),
            },
            "message": f"Generated {len(assets)} sound take(s) with the MOSS/ACE workers.",
            "generation_provenance": [
                result.get("generation_provenance")
                for result in results
                if result.get("generation_provenance")
            ],
        }

    def unload_model(self, timeout: Optional[float] = None) -> Dict[str, Any]:
        """Ask both isolated workers to unload resident sound models."""
        results: Dict[str, Any] = {}
        for key, service_url, service_name in (
            ("sound", self.external_service_url, "MOSS-SoundEffect"),
            ("music", self.music_external_service_url, "ACE-Step music"),
        ):
            if not service_url:
                results[key] = {"model_loaded": False, "unloaded": False, "message": f"{service_name} URL is not configured."}
                continue
            try:
                results[key] = self._external_request(
                    "POST",
                    "/unload",
                    timeout=timeout,
                    service_url=service_url,
                    service_name=service_name,
                )
            except Exception as exc:
                results[key] = {"model_loaded": False, "unloaded": False, "message": str(exc)}
        return {
            "model_loaded": any(bool(result.get("model_loaded")) for result in results.values()),
            "unloaded": any(bool(result.get("unloaded")) for result in results.values()),
            "message": "Sound-generation workers were asked to unload.",
            "engines": results,
        }

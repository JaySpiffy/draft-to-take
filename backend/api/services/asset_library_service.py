"""Shared asset library browsing and metadata service.

The app keeps Voices, Characters, SFX, Ambience, and Music as separate workspaces in the
UI, but they all need the same scalable browsing primitives: search, filters,
sort, pagination, and non-destructive bulk metadata.
"""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

from ..core.app_paths import APP_SETTINGS_FILE
from ..models import TimelineMediaType
from .character_profile_service import CharacterProfileService
from .file_service import FileService
from .sfx_asset_service import SfxAssetService, normalize_timeline_media_type
from .speaker_service import SpeakerService


SUPPORTED_ASSET_TYPES = {"all", "voices", "characters", "source-clips", "sfx", "ambience", "music"}
SUPPORTED_SORTS = {"newest", "recently-used", "name", "duration", "size", "quality"}
SUPPORTED_FILTERS = {
    "all",
    "favorites",
    "locked",
    "needs-review",
    "unused",
    "linked",
    "missing-voice",
    "ai-synth",
    "audio-clone",
    "sfx",
    "ambience",
    "music",
    "short",
    "long",
    "recent",
    "voices",
    "characters",
    "source-clips",
}
DEFAULT_SMART_VIEWS = (
    {"id": "recently-added", "label": "Recently Added", "asset_type": "all", "filter": "all", "sort": "newest"},
    {"id": "favorites", "label": "Favorites", "asset_type": "all", "filter": "favorites", "sort": "recently-used"},
    {"id": "recently-used", "label": "Recently Used", "asset_type": "all", "filter": "all", "sort": "recently-used"},
    {"id": "needs-review", "label": "Needs Review", "asset_type": "all", "filter": "needs-review", "sort": "newest"},
    {"id": "unused", "label": "Unused", "asset_type": "all", "filter": "unused", "sort": "newest"},
    {"id": "locked", "label": "Locked", "asset_type": "all", "filter": "locked", "sort": "newest"},
)


class AssetLibraryService:
    """Build neutral library rows from the app's existing asset services."""

    def __init__(
        self,
        *,
        metadata_path: Optional[Path] = None,
        speaker_service: Optional[SpeakerService] = None,
        character_service: Optional[CharacterProfileService] = None,
        sfx_service: Optional[SfxAssetService] = None,
        file_service: Optional[FileService] = None,
    ):
        self.metadata_path = Path(metadata_path or APP_SETTINGS_FILE.parent / "asset_library_metadata.json")
        self.metadata_path.parent.mkdir(parents=True, exist_ok=True)
        self.speaker_service = speaker_service or SpeakerService()
        self.character_service = character_service or CharacterProfileService()
        self.sfx_service = sfx_service or SfxAssetService()
        self.file_service = file_service or FileService()

    def _load_metadata_payload(self) -> Dict[str, Dict[str, Any]]:
        payload: Dict[str, Dict[str, Any]] = {"items": {}, "smart_views": {}}
        if not self.metadata_path.exists():
            return payload
        try:
            raw = json.loads(self.metadata_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return payload
        if not isinstance(raw, dict):
            return payload
        items = raw.get("items") if "items" in raw else raw
        smart_views = raw.get("smart_views") or {}
        if isinstance(items, dict):
            payload["items"] = {str(key): value for key, value in items.items() if isinstance(value, dict)}
        if isinstance(smart_views, dict):
            payload["smart_views"] = {str(key): value for key, value in smart_views.items() if isinstance(value, dict)}
        return payload

    def _write_metadata_payload(self, payload: Dict[str, Dict[str, Any]]) -> None:
        items = payload.get("items") if isinstance(payload.get("items"), dict) else {}
        smart_views = payload.get("smart_views") if isinstance(payload.get("smart_views"), dict) else {}
        clean_payload = {
            "updated_at": time.time(),
            "items": items,
            "smart_views": smart_views,
        }
        self.metadata_path.write_text(json.dumps(clean_payload, indent=2, sort_keys=True), encoding="utf-8")

    def _load_metadata_store(self) -> Dict[str, Dict[str, Any]]:
        return self._load_metadata_payload()["items"]

    def _write_metadata_store(self, store: Dict[str, Dict[str, Any]]) -> None:
        payload = self._load_metadata_payload()
        payload["items"] = store
        self._write_metadata_payload(payload)

    def _metadata_for_item(self, item_id: str, store: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
        raw = store.get(item_id) or {}
        tags = raw.get("tags") if isinstance(raw.get("tags"), list) else []
        return {
            "favorite": bool(raw.get("favorite", False)),
            "locked": bool(raw.get("locked", False)),
            "tags": [str(tag) for tag in tags if str(tag).strip()][:30],
            "review_status": str(raw.get("review_status") or "").strip() or None,
            "last_used": raw.get("last_used"),
            "use_count": int(raw.get("use_count") or 0),
        }

    def _apply_metadata(self, item: Dict[str, Any], store: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
        metadata = self._metadata_for_item(item["id"], store)
        item.update(
            {
                "favorite": metadata["favorite"],
                "locked": bool(item.get("locked", False) or metadata["locked"]),
                "tags": metadata["tags"],
                "review_status": metadata["review_status"],
                "last_used": metadata["last_used"],
                "use_count": metadata["use_count"],
                "_last_used": metadata["last_used"] or 0,
                "_use_count": metadata["use_count"],
            }
        )
        badges = list(item.get("badges") or [])
        if item["favorite"] and "Favorite" not in badges:
            badges.append("Favorite")
        if item["locked"] and "Locked" not in badges:
            badges.append("Locked")
        if item["review_status"] and item["review_status"] not in badges:
            badges.append(item["review_status"])
        item["badges"] = badges
        return item

    def _normalize_time(self, value: Any) -> float:
        try:
            return float(value or 0)
        except (TypeError, ValueError):
            return 0.0

    def _base_item(
        self,
        *,
        item_id: str,
        asset_type: str,
        name: str,
        filename: Optional[str] = None,
        description: Optional[str] = None,
        origin: Optional[str] = None,
        origin_label: Optional[str] = None,
        category: Optional[str] = None,
        engine: Optional[str] = None,
        duration: Optional[float] = None,
        size_bytes: Optional[int] = None,
        created_time: Optional[float] = None,
        modified_time: Optional[float] = None,
        url: Optional[str] = None,
        badges: Optional[List[str]] = None,
        linked: bool = False,
        missing_dependency: bool = False,
        raw: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        raw_payload = raw or {}
        search_bits = [
            item_id,
            asset_type,
            name,
            filename or "",
            description or "",
            origin or "",
            origin_label or "",
            category or "",
            engine or "",
            " ".join(badges or []),
            json.dumps(raw_payload, sort_keys=True, default=str),
        ]
        timestamp = self._normalize_time(modified_time) or self._normalize_time(created_time)
        return {
            "id": item_id,
            "asset_type": asset_type,
            "name": name,
            "filename": filename,
            "description": description,
            "origin": origin,
            "origin_label": origin_label,
            "category": category,
            "engine": engine,
            "duration": duration,
            "size_bytes": size_bytes,
            "created_time": created_time,
            "modified_time": modified_time,
            "url": url,
            "badges": badges or [],
            "linked": linked,
            "missing_dependency": missing_dependency,
            "raw": raw_payload,
            "_timestamp": timestamp,
            "_quality": float(raw_payload.get("quality_score") or raw_payload.get("quality") or 0),
            "_search": " ".join(str(bit).lower() for bit in search_bits if bit),
        }

    def _character_voice_lookup(self) -> Dict[str, List[Dict[str, Any]]]:
        lookup: Dict[str, List[Dict[str, Any]]] = {}
        for character in self.character_service.list_profiles():
            voice_filename = str(character.get("voice_filename") or "").strip()
            if not voice_filename:
                continue
            lookup.setdefault(voice_filename.lower(), []).append(character)
        return lookup

    def _voice_items(self) -> List[Dict[str, Any]]:
        character_lookup = self._character_voice_lookup()
        items: List[Dict[str, Any]] = []
        for speaker in self.speaker_service.list_speakers():
            filename = str(speaker.get("filename") or "")
            linked_characters = character_lookup.get(filename.lower(), [])
            origin = speaker.get("voice_origin") or "audio_clone"
            badges = [speaker.get("voice_origin_label") or ("AI Synth" if origin == "ai_synth" else "Audio Clone")]
            if linked_characters:
                badges.append("Linked")
            items.append(
                self._base_item(
                    item_id=f"voice:{filename}",
                    asset_type="voices",
                    name=str(speaker.get("name") or Path(filename).stem),
                    filename=filename,
                    description=f"{len(linked_characters)} linked character{'s' if len(linked_characters) != 1 else ''}"
                    if linked_characters
                    else "Reusable prepared voice",
                    origin=origin,
                    origin_label=speaker.get("voice_origin_label"),
                    category="voice",
                    engine=speaker.get("voice_origin_engine"),
                    size_bytes=speaker.get("size_bytes"),
                    created_time=speaker.get("created_time"),
                    modified_time=speaker.get("modified_time"),
                    url=f"/api/speakers/{filename}/audio",
                    badges=badges,
                    linked=bool(linked_characters),
                    raw={**speaker, "linked_characters": linked_characters},
                )
            )
        return items

    def _character_items(self) -> List[Dict[str, Any]]:
        items: List[Dict[str, Any]] = []
        for character in self.character_service.list_profiles():
            character_id = str(character.get("id") or character.get("script_label") or "")
            script_label = str(character.get("script_label") or character_id)
            voice_filename = str(character.get("voice_filename") or "")
            aliases = character.get("role_aliases") or []
            badges = ["Linked" if character.get("voice_exists", True) else "Missing Voice"]
            items.append(
                self._base_item(
                    item_id=f"character:{character_id}",
                    asset_type="characters",
                    name=script_label,
                    filename=voice_filename,
                    description=", ".join(str(alias) for alias in aliases[:4]) or "Script Canvas cast profile",
                    origin="character_profile",
                    origin_label="Character",
                    category="character",
                    badges=badges,
                    linked=bool(voice_filename and character.get("voice_exists", True)),
                    missing_dependency=not bool(character.get("voice_exists", True)),
                    raw=character,
                )
            )
        return items

    def _source_clip_items(self) -> List[Dict[str, Any]]:
        result = self.file_service.list_files("source_clips", file_type="audio")
        items: List[Dict[str, Any]] = []
        for file_info in result.get("files", []):
            filename = str(file_info.get("filename") or "")
            items.append(
                self._base_item(
                    item_id=f"source-clip:{filename}",
                    asset_type="source-clips",
                    name=Path(filename).stem,
                    filename=filename,
                    description="Uploaded source clip for voice preparation",
                    origin="uploaded",
                    origin_label="Uploaded",
                    category="source_clip",
                    size_bytes=file_info.get("size_bytes"),
                    created_time=file_info.get("created_time"),
                    modified_time=file_info.get("modified_time"),
                    badges=["Source Clip"],
                    raw=file_info,
                )
            )
        return items

    def _sound_items(self, category: TimelineMediaType) -> List[Dict[str, Any]]:
        items: List[Dict[str, Any]] = []
        asset_dir = self.sfx_service._asset_dir_for_category(category)
        for asset in self.sfx_service.list_assets(category):
            raw_asset = asset.model_dump()
            filename = str(raw_asset.get("filename") or "")
            audio_path = asset_dir / filename
            stat = audio_path.stat() if audio_path.is_file() else None
            prompt = str(raw_asset.get("prompt") or Path(filename).stem)
            if category == TimelineMediaType.MUSIC:
                label = "Music"
            elif category == TimelineMediaType.AMBIENCE:
                label = "Ambience"
            else:
                label = "SFX"
            is_user_import = str(raw_asset.get("engine") or "").lower() == "user-import"
            origin = "uploaded" if is_user_import else "ai_generated"
            origin_label = "Imported" if is_user_import else "AI Generated"
            items.append(
                self._base_item(
                    item_id=f"{category.value}:{filename}",
                    asset_type=category.value,
                    name=prompt,
                    filename=filename,
                    description=raw_asset.get("model_prompt") or raw_asset.get("engine") or f"Reusable {label.lower()} asset",
                    origin=origin,
                    origin_label=origin_label,
                    category=category.value,
                    engine=raw_asset.get("engine"),
                    duration=raw_asset.get("duration"),
                    size_bytes=raw_asset.get("size_bytes"),
                    created_time=stat.st_ctime if stat else None,
                    modified_time=stat.st_mtime if stat else None,
                    url=raw_asset.get("url"),
                    badges=[label, origin_label],
                    raw=raw_asset,
                )
            )
        return items

    def _all_items(self, asset_type: str) -> List[Dict[str, Any]]:
        normalized_type = (asset_type or "all").strip().lower()
        if normalized_type not in SUPPORTED_ASSET_TYPES:
            normalized_type = "all"

        items: List[Dict[str, Any]] = []
        if normalized_type in {"all", "voices"}:
            items.extend(self._voice_items())
        if normalized_type in {"all", "characters"}:
            items.extend(self._character_items())
        if normalized_type in {"all", "source-clips"}:
            items.extend(self._source_clip_items())
        if normalized_type in {"all", "sfx"}:
            items.extend(self._sound_items(TimelineMediaType.SFX))
        if normalized_type in {"all", "ambience"}:
            items.extend(self._sound_items(TimelineMediaType.AMBIENCE))
        if normalized_type in {"all", "music"}:
            items.extend(self._sound_items(TimelineMediaType.MUSIC))
        return items

    def _matches_filter(self, item: Dict[str, Any], filter_key: str) -> bool:
        key = (filter_key or "all").strip().lower()
        if key in {"all", ""}:
            return True
        if key == "favorites":
            return bool(item.get("favorite"))
        if key == "locked":
            return bool(item.get("locked"))
        if key == "needs-review":
            raw = item.get("raw") if isinstance(item.get("raw"), dict) else {}
            review_status = str(item.get("review_status") or "").strip().lower()
            quality_warning = str(
                item.get("quality_warning")
                or raw.get("quality_warning")
                or raw.get("qualityWarning")
                or ""
            ).strip()
            try:
                quality_score = float(item.get("_quality") or raw.get("quality_score") or raw.get("qualityScore") or 0)
            except (TypeError, ValueError):
                quality_score = 0.0
            return (
                review_status in {"needs review", "needs-review", "review"}
                or bool(quality_warning)
                or (0 < quality_score < 0.7)
            )
        if key == "unused":
            return int(item.get("_use_count") or 0) == 0
        if key == "linked":
            return bool(item.get("linked"))
        if key == "missing-voice":
            return bool(item.get("missing_dependency"))
        if key == "ai-synth":
            return str(item.get("origin") or "").lower() == "ai_synth"
        if key == "audio-clone":
            return str(item.get("origin") or "").lower() == "audio_clone"
        if key in {"sfx", "ambience", "music", "voices", "characters", "source-clips"}:
            return str(item.get("asset_type") or "").lower() == key
        if key == "short":
            duration = float(item.get("duration") or 0)
            return 0 < duration <= 2
        if key == "long":
            return float(item.get("duration") or 0) >= 8
        return key in {str(tag).lower() for tag in item.get("tags") or []}

    def _sort_items(self, items: List[Dict[str, Any]], sort_key: str) -> List[Dict[str, Any]]:
        key = (sort_key or "newest").strip().lower()
        if key not in SUPPORTED_SORTS:
            key = "newest"
        if key == "name":
            return sorted(items, key=lambda item: str(item.get("name") or "").lower())
        if key == "duration":
            return sorted(items, key=lambda item: float(item.get("duration") or 0))
        if key == "size":
            return sorted(items, key=lambda item: int(item.get("size_bytes") or 0), reverse=True)
        if key == "quality":
            return sorted(items, key=lambda item: float(item.get("_quality") or 0), reverse=True)
        if key == "recently-used":
            return sorted(items, key=lambda item: (self._normalize_time(item.get("_last_used")), item.get("_timestamp") or 0), reverse=True)
        return sorted(items, key=lambda item: item.get("_timestamp") or 0, reverse=True)

    def _normalize_asset_type(self, asset_type: str = "all") -> str:
        normalized_type = (asset_type or "all").strip().lower()
        return normalized_type if normalized_type in SUPPORTED_ASSET_TYPES else "all"

    def _normalize_sort(self, sort: str = "newest") -> str:
        normalized_sort = (sort or "newest").strip().lower()
        return normalized_sort if normalized_sort in SUPPORTED_SORTS else "newest"

    def _normalize_filter(self, filter_key: str = "all") -> str:
        normalized_filter = (filter_key or "all").strip().lower().replace("_", "-")
        return normalized_filter if normalized_filter else "all"

    def _smart_view_id(self, label: str) -> str:
        slug = "".join(
            character if character.isalnum() else "-"
            for character in str(label or "").lower()
        )
        slug = "-".join(part for part in slug.split("-") if part)[:48]
        return f"custom-{slug or 'view'}-{int(time.time())}"

    def _smart_view_dict(
        self,
        *,
        view_id: str,
        label: str,
        asset_type: str,
        query: str = "",
        filter_key: str = "all",
        sort: str = "newest",
        system: bool = False,
    ) -> Dict[str, Any]:
        return {
            "id": view_id,
            "label": " ".join(str(label or "").split()).strip()[:80],
            "asset_type": self._normalize_asset_type(asset_type),
            "query": " ".join(str(query or "").split()).strip()[:200],
            "filter": self._normalize_filter(filter_key),
            "sort": self._normalize_sort(sort),
            "system": bool(system),
        }

    def list_smart_views(self, asset_type: str = "all") -> List[Dict[str, Any]]:
        """Return system and saved views relevant to one library namespace."""
        normalized_type = self._normalize_asset_type(asset_type)
        views: List[Dict[str, Any]] = [
            self._smart_view_dict(
                view_id=str(view["id"]),
                label=str(view["label"]),
                asset_type=normalized_type,
                query=str(view.get("query") or ""),
                filter_key=str(view.get("filter") or "all"),
                sort=str(view.get("sort") or "newest"),
                system=True,
            )
            for view in DEFAULT_SMART_VIEWS
        ]

        payload = self._load_metadata_payload()
        saved_views = payload.get("smart_views", {})
        for view_id, view in saved_views.items():
            view_asset_type = self._normalize_asset_type(str(view.get("asset_type") or "all"))
            if view_asset_type not in {"all", normalized_type}:
                continue
            views.append(
                self._smart_view_dict(
                    view_id=str(view_id),
                    label=str(view.get("label") or view_id),
                    asset_type=view_asset_type,
                    query=str(view.get("query") or ""),
                    filter_key=str(view.get("filter") or "all"),
                    sort=str(view.get("sort") or "newest"),
                    system=False,
                )
            )
        return views

    def save_smart_view(
        self,
        *,
        label: str,
        asset_type: str = "all",
        query: str = "",
        filter_key: str = "all",
        sort: str = "newest",
        view_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Persist a reusable smart view without touching underlying assets."""
        payload = self._load_metadata_payload()
        store = payload.setdefault("smart_views", {})
        system_ids = {str(view["id"]) for view in DEFAULT_SMART_VIEWS}
        normalized_id = str(view_id or "").strip()
        if not normalized_id or normalized_id in system_ids:
            normalized_id = self._smart_view_id(label)
        view = self._smart_view_dict(
            view_id=normalized_id,
            label=label,
            asset_type=asset_type,
            query=query,
            filter_key=filter_key,
            sort=sort,
            system=False,
        )
        view["updated_at"] = time.time()
        store[normalized_id] = view
        self._write_metadata_payload(payload)
        return view

    def delete_smart_view(self, view_id: str) -> Optional[Dict[str, Any]]:
        """Delete a user-saved smart view. System views are immutable."""
        normalized_id = str(view_id or "").strip()
        if not normalized_id or normalized_id in {str(view["id"]) for view in DEFAULT_SMART_VIEWS}:
            return None
        payload = self._load_metadata_payload()
        store = payload.setdefault("smart_views", {})
        removed = store.pop(normalized_id, None)
        self._write_metadata_payload(payload)
        return removed

    def query_assets(
        self,
        *,
        asset_type: str = "all",
        query: str = "",
        filter_key: str = "all",
        sort: str = "newest",
        offset: int = 0,
        limit: int = 80,
    ) -> Dict[str, Any]:
        """Return a paginated, filtered asset slice."""
        normalized_query = " ".join(str(query or "").lower().split())
        normalized_type = self._normalize_asset_type(asset_type)
        normalized_filter = self._normalize_filter(filter_key)
        normalized_sort = self._normalize_sort(sort)
        normalized_offset = max(0, int(offset or 0))
        normalized_limit = max(1, min(200, int(limit or 80)))
        store = self._load_metadata_store()
        items = [self._apply_metadata(item, store) for item in self._all_items(normalized_type)]

        if normalized_query:
            query_parts = normalized_query.split()
            items = [
                item
                for item in items
                if all(part in f"{item.get('_search', '')} {' '.join(item.get('tags') or [])}".lower() for part in query_parts)
            ]

        if normalized_filter == "recent":
            newest_timestamp = max((item.get("_timestamp") or 0 for item in items), default=0)
            recent_cutoff = newest_timestamp - (14 * 24 * 60 * 60) if newest_timestamp else 0
            items = [item for item in items if (item.get("_timestamp") or 0) >= recent_cutoff]
        else:
            items = [item for item in items if self._matches_filter(item, normalized_filter)]
        sorted_items = self._sort_items(items, normalized_sort)
        total_count = len(sorted_items)
        page_items = sorted_items[normalized_offset : normalized_offset + normalized_limit]
        cleaned_items = [
            {key: value for key, value in item.items() if not key.startswith("_")}
            for item in page_items
        ]
        has_more = normalized_offset + normalized_limit < total_count
        page_count = (total_count + normalized_limit - 1) // normalized_limit if total_count else 0
        return {
            "items": cleaned_items,
            "total_count": total_count,
            "offset": normalized_offset,
            "limit": normalized_limit,
            "has_more": has_more,
            "next_offset": normalized_offset + normalized_limit if has_more else None,
            "previous_offset": max(0, normalized_offset - normalized_limit) if normalized_offset else None,
            "loaded_count": len(cleaned_items),
            "page_count": page_count,
            "asset_type": normalized_type,
            "filter": normalized_filter,
            "sort": normalized_sort,
            "query": query or "",
            "available_filters": sorted(SUPPORTED_FILTERS),
            "available_sorts": sorted(SUPPORTED_SORTS),
            "smart_views": self.list_smart_views(normalized_type),
        }

    def bulk_update(
        self,
        *,
        item_ids: Iterable[str],
        action: str,
        tags: Optional[List[str]] = None,
        review_status: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Update non-destructive metadata for a group of asset ids."""
        clean_ids = []
        seen = set()
        for raw_id in item_ids:
            item_id = str(raw_id or "").strip()
            if not item_id or item_id in seen:
                continue
            seen.add(item_id)
            clean_ids.append(item_id)

        store = self._load_metadata_store()
        clean_tags = []
        for tag in tags or []:
            cleaned = " ".join(str(tag or "").split()).strip()
            if cleaned and cleaned not in clean_tags:
                clean_tags.append(cleaned)

        normalized_action = str(action or "").strip().lower()
        for item_id in clean_ids:
            metadata = store.setdefault(item_id, {})
            existing_tags = [
                str(tag)
                for tag in metadata.get("tags", [])
                if str(tag).strip()
            ]
            if normalized_action == "favorite":
                metadata["favorite"] = True
            elif normalized_action == "unfavorite":
                metadata["favorite"] = False
            elif normalized_action == "lock":
                metadata["locked"] = True
            elif normalized_action == "unlock":
                metadata["locked"] = False
            elif normalized_action == "set-tags":
                metadata["tags"] = clean_tags
            elif normalized_action == "add-tags":
                metadata["tags"] = [*existing_tags, *[tag for tag in clean_tags if tag not in existing_tags]][:30]
            elif normalized_action == "remove-tags":
                remove = {tag.lower() for tag in clean_tags}
                metadata["tags"] = [tag for tag in existing_tags if tag.lower() not in remove]
            elif normalized_action == "set-review-status":
                metadata["review_status"] = " ".join(str(review_status or "Needs Review").split()).strip()
            elif normalized_action == "clear-review-status":
                metadata.pop("review_status", None)
            elif normalized_action == "mark-used":
                metadata["last_used"] = time.time()
                metadata["use_count"] = int(metadata.get("use_count") or 0) + 1
            metadata["updated_at"] = time.time()

        self._write_metadata_store(store)
        return {
            "updated_count": len(clean_ids),
            "item_ids": clean_ids,
            "metadata": {item_id: self._metadata_for_item(item_id, store) for item_id in clean_ids},
        }

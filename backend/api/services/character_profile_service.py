"""
Character Profile service for Script Canvas.

Characters are the production objects Script Canvas should cast. Each character
must link to a prepared speaker WAV, then adds writing/rhythm guidance for the
LLM harness.
"""

import json
import re
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

from ..core.app_paths import APP_SETTINGS_FILE, SPEAKERS_DIR
from ..exceptions import FileNotFoundError, ValidationError


class CharacterProfileService:
    """Manage Script Canvas character profiles stored in shared data."""

    def __init__(
        self,
        store_path: Optional[Path] = None,
        speakers_dir: Optional[Path] = None,
    ):
        self.store_path = Path(store_path or APP_SETTINGS_FILE.parent / "character_profiles.json")
        self.speakers_dir = Path(speakers_dir or SPEAKERS_DIR)
        self.store_path.parent.mkdir(parents=True, exist_ok=True)
        self.speakers_dir.mkdir(parents=True, exist_ok=True)

    def _load_store(self) -> Dict[str, Any]:
        if not self.store_path.exists():
            return {"characters": []}
        try:
            data = json.loads(self.store_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {"characters": []}
        if isinstance(data, list):
            return {"characters": data}
        if not isinstance(data, dict):
            return {"characters": []}
        characters = data.get("characters")
        return {"characters": characters if isinstance(characters, list) else []}

    def _write_store(self, store: Dict[str, Any]) -> None:
        self.store_path.write_text(json.dumps(store, indent=2, sort_keys=True), encoding="utf-8")

    def _clean_text(self, value: Any) -> str:
        return " ".join(str(value or "").split()).strip()

    def _normalize_voice_filename(self, value: Any) -> str:
        filename = Path(str(value or "").strip()).name
        if filename and not filename.lower().endswith(".wav"):
            filename += ".wav"
        return filename

    def _voice_path(self, voice_filename: str) -> Path:
        return self.speakers_dir / self._normalize_voice_filename(voice_filename)

    def _normalize_aliases(self, value: Any) -> List[str]:
        aliases = value or []
        if isinstance(aliases, str):
            aliases = [item.strip() for item in aliases.split(",")]
        if not isinstance(aliases, list):
            return []

        cleaned_aliases = []
        seen = set()
        for alias in aliases:
            cleaned = self._clean_text(alias)
            key = cleaned.lower()
            if cleaned and key not in seen:
                seen.add(key)
                cleaned_aliases.append(cleaned)
        return cleaned_aliases[:12]

    def _normalize_example_lines(self, value: Any) -> List[str]:
        lines = value or []
        if isinstance(lines, str):
            lines = lines.splitlines()
        if not isinstance(lines, list):
            return []

        cleaned_lines = []
        seen = set()
        for line in lines:
            cleaned = self._clean_text(str(line or "").lstrip("-* "))
            key = cleaned.lower()
            if cleaned and key not in seen:
                seen.add(key)
                cleaned_lines.append(cleaned)
        return cleaned_lines[:6]

    def _slugify_id(self, script_label: str, voice_filename: str) -> str:
        base = re.sub(r"[^a-z0-9]+", "-", f"{script_label}-{Path(voice_filename).stem}".lower()).strip("-")
        return f"char-{base or uuid.uuid4().hex[:10]}"

    def _build_unique_id(self, profile: Dict[str, Any], existing_ids: set[str]) -> str:
        candidate = self._clean_text(profile.get("id"))
        if candidate and candidate not in existing_ids:
            return candidate

        base = self._slugify_id(profile["script_label"], profile["voice_filename"])
        candidate = base
        suffix = 2
        while candidate in existing_ids:
            candidate = f"{base}-{suffix}"
            suffix += 1
        return candidate

    def _normalize_profile(
        self,
        payload: Dict[str, Any],
        existing_ids: Optional[set[str]] = None,
        current_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        if not isinstance(payload, dict):
            raise ValidationError("Character profile payload must be an object.")

        script_label = self._clean_text(payload.get("script_label") or payload.get("scriptLabel"))
        voice_filename = self._normalize_voice_filename(payload.get("voice_filename") or payload.get("voiceFilename"))
        if not script_label:
            raise ValidationError("Character profile needs a script label.")
        if not voice_filename:
            raise ValidationError("Character profile needs a linked prepared voice.")

        voice_path = self._voice_path(voice_filename)
        if not voice_path.exists():
            raise FileNotFoundError(f"Prepared voice not found: {voice_filename}")

        normalized = {
            "id": current_id or self._clean_text(payload.get("id")),
            "script_label": script_label,
            "voice_filename": voice_path.name,
            "role_aliases": self._normalize_aliases(payload.get("role_aliases") or payload.get("roleAliases")),
            "speaking_style": self._clean_text(payload.get("speaking_style") or payload.get("speakingStyle")),
            "rhythm": self._clean_text(payload.get("rhythm")),
            "example_lines": self._normalize_example_lines(payload.get("example_lines") or payload.get("exampleLines")),
            "catchphrases": self._clean_text(payload.get("catchphrases")),
            "avoid_wording": self._clean_text(payload.get("avoid_wording") or payload.get("avoidWording")),
            "comedy_function": self._clean_text(payload.get("comedy_function") or payload.get("comedyFunction")),
            "emotional_range": self._clean_text(payload.get("emotional_range") or payload.get("emotionalRange")),
            "relationship_notes": self._clean_text(payload.get("relationship_notes") or payload.get("relationshipNotes")),
            "scene_role": self._clean_text(payload.get("scene_role") or payload.get("sceneRole")),
            "best_use": self._clean_text(payload.get("best_use") or payload.get("bestUse")),
        }
        normalized["id"] = self._build_unique_id(normalized, existing_ids or set())
        normalized["voice_exists"] = True
        return normalized

    def _with_voice_status(self, profile: Dict[str, Any]) -> Dict[str, Any]:
        normalized = dict(profile)
        normalized["voice_filename"] = self._normalize_voice_filename(normalized.get("voice_filename"))
        normalized["voice_exists"] = bool(normalized["voice_filename"] and self._voice_path(normalized["voice_filename"]).exists())
        return normalized

    def list_profiles(self) -> List[Dict[str, Any]]:
        profiles = [
            self._with_voice_status(profile)
            for profile in self._load_store().get("characters", [])
            if isinstance(profile, dict)
        ]
        profiles.sort(key=lambda item: str(item.get("script_label") or "").lower())
        return profiles

    def save_profile(self, payload: Dict[str, Any], profile_id: Optional[str] = None) -> Dict[str, Any]:
        store = self._load_store()
        profiles = [profile for profile in store.get("characters", []) if isinstance(profile, dict)]
        existing_ids = {str(profile.get("id") or "") for profile in profiles if str(profile.get("id") or "")}
        if profile_id:
            existing_ids.discard(profile_id)

        normalized = self._normalize_profile(payload, existing_ids=existing_ids, current_id=profile_id)
        replaced = False
        next_profiles = []
        for profile in profiles:
            if str(profile.get("id") or "") == normalized["id"]:
                next_profiles.append(normalized)
                replaced = True
            else:
                next_profiles.append(profile)
        if not replaced:
            next_profiles.append(normalized)

        store["characters"] = next_profiles
        self._write_store(store)
        return normalized

    def delete_profile(self, profile_id: str) -> bool:
        cleaned_id = self._clean_text(profile_id)
        store = self._load_store()
        profiles = [profile for profile in store.get("characters", []) if isinstance(profile, dict)]
        next_profiles = [profile for profile in profiles if str(profile.get("id") or "") != cleaned_id]
        if len(next_profiles) == len(profiles):
            return False
        store["characters"] = next_profiles
        self._write_store(store)
        return True

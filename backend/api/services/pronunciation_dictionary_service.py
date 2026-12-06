"""Literal word-alias dictionaries applied only to text sent to TTS."""

from __future__ import annotations

import json
import os
import threading
import uuid
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

from ..core.app_paths import GLOBAL_PRONUNCIATIONS_FILE
from ..exceptions import ValidationError


MAX_PRONUNCIATION_ENTRIES = 500
MAX_SOURCE_LENGTH = 120
MAX_REPLACEMENT_LENGTH = 240


def _entry_value(entry: Any, key: str, default: Any = None) -> Any:
    if isinstance(entry, dict):
        return entry.get(key, default)
    return getattr(entry, key, default)


def normalize_pronunciation_entry(entry: Any, *, scope: str = "project") -> Dict[str, Any]:
    """Validate and normalize one literal pronunciation alias."""
    source = " ".join(str(_entry_value(entry, "source", "") or "").split()).strip()
    replacement = " ".join(str(_entry_value(entry, "replacement", "") or "").split()).strip()
    if not source:
        raise ValidationError("Pronunciation rule source cannot be empty")
    if not replacement:
        raise ValidationError("Pronunciation rule replacement cannot be empty")
    if len(source) > MAX_SOURCE_LENGTH:
        raise ValidationError(f"Pronunciation rule source is too long (max {MAX_SOURCE_LENGTH} characters)")
    if len(replacement) > MAX_REPLACEMENT_LENGTH:
        raise ValidationError(
            f"Pronunciation rule replacement is too long (max {MAX_REPLACEMENT_LENGTH} characters)"
        )

    entry_id = str(_entry_value(entry, "id", "") or "").strip() or str(uuid.uuid4())
    return {
        "id": entry_id,
        "source": source,
        "replacement": replacement,
        "case_sensitive": bool(_entry_value(entry, "case_sensitive", False)),
        "whole_word": bool(_entry_value(entry, "whole_word", True)),
        "enabled": bool(_entry_value(entry, "enabled", True)),
        "scope": scope,
    }


def normalize_pronunciation_entries(
    entries: Optional[Iterable[Any]],
    *,
    scope: str,
) -> List[Dict[str, Any]]:
    raw_entries = list(entries or [])
    if len(raw_entries) > MAX_PRONUNCIATION_ENTRIES:
        raise ValidationError(
            f"Too many pronunciation rules (max {MAX_PRONUNCIATION_ENTRIES})"
        )

    normalized: List[Dict[str, Any]] = []
    seen_ids = set()
    for entry in raw_entries:
        item = normalize_pronunciation_entry(entry, scope=scope)
        if item["id"] in seen_ids:
            raise ValidationError(f"Duplicate pronunciation rule id: {item['id']}")
        seen_ids.add(item["id"])
        normalized.append(item)
    return normalized


def _entry_key(entry: Dict[str, Any]) -> str:
    return str(entry.get("source") or "").casefold()


def merge_pronunciation_entries(
    global_entries: Optional[Iterable[Any]],
    project_entries: Optional[Iterable[Any]],
) -> List[Dict[str, Any]]:
    """Merge dictionaries with project aliases overriding global aliases."""
    global_rules = normalize_pronunciation_entries(global_entries, scope="global")
    project_rules = normalize_pronunciation_entries(project_entries, scope="project")
    project_keys = {_entry_key(entry) for entry in project_rules}
    merged = [entry for entry in global_rules if _entry_key(entry) not in project_keys]
    merged.extend(project_rules)
    return sorted(
        (entry for entry in merged if entry.get("enabled", True)),
        key=lambda entry: (-len(entry["source"]), entry["source"].casefold()),
    )


def _is_word_character(value: str) -> bool:
    return bool(value) and (value.isalnum() or value == "_")


def _matches_at(text: str, index: int, entry: Dict[str, Any]) -> bool:
    source = entry["source"]
    candidate = text[index:index + len(source)]
    if len(candidate) != len(source):
        return False
    if entry.get("case_sensitive", False):
        if candidate != source:
            return False
    elif candidate.casefold() != source.casefold():
        return False

    if not entry.get("whole_word", True):
        return True
    before = text[index - 1] if index > 0 else ""
    after_index = index + len(source)
    after = text[after_index] if after_index < len(text) else ""
    return not _is_word_character(before) and not _is_word_character(after)


def apply_pronunciation_entries(
    text: str,
    entries: Optional[Iterable[Any]],
) -> Tuple[str, List[Dict[str, Any]]]:
    """Apply aliases in one pass so replacements never cascade into other rules."""
    visible_text = str(text or "")
    rules = sorted(
        (entry for entry in list(entries or []) if entry.get("enabled", True)),
        key=lambda entry: (-len(str(entry.get("source") or "")), str(entry.get("source") or "").casefold()),
    )
    if not visible_text or not rules:
        return visible_text, []

    output: List[str] = []
    match_counts: Dict[str, int] = {}
    index = 0
    while index < len(visible_text):
        matched = None
        for entry in rules:
            if _matches_at(visible_text, index, entry):
                matched = entry
                break
        if matched is None:
            output.append(visible_text[index])
            index += 1
            continue
        output.append(matched["replacement"])
        match_counts[matched["id"]] = match_counts.get(matched["id"], 0) + 1
        index += len(matched["source"])

    matches = [
        {
            "id": entry["id"],
            "source": entry["source"],
            "replacement": entry["replacement"],
            "scope": entry.get("scope", "project"),
            "count": match_counts[entry["id"]],
        }
        for entry in rules
        if match_counts.get(entry["id"], 0) > 0
    ]
    return "".join(output), matches


class PronunciationDictionaryService:
    """Persist global rules and preview the exact text sent to IndexTTS2."""

    def __init__(self, global_file: Path | str = GLOBAL_PRONUNCIATIONS_FILE):
        self.global_file = Path(global_file)
        self._lock = threading.RLock()

    def list_global_entries(self) -> List[Dict[str, Any]]:
        with self._lock:
            if not self.global_file.is_file():
                return []
            try:
                payload = json.loads(self.global_file.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError) as exc:
                raise ValidationError(f"Could not read global pronunciation dictionary: {exc}") from exc
            return normalize_pronunciation_entries(payload.get("entries", []), scope="global")

    def save_global_entries(self, entries: Optional[Iterable[Any]]) -> List[Dict[str, Any]]:
        normalized = normalize_pronunciation_entries(entries, scope="global")
        payload = {"schema_version": 1, "entries": normalized}
        with self._lock:
            self.global_file.parent.mkdir(parents=True, exist_ok=True)
            temporary = self.global_file.with_suffix(f"{self.global_file.suffix}.tmp")
            temporary.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
            os.replace(temporary, self.global_file)
        return normalized

    def apply(
        self,
        text: str,
        project_entries: Optional[Iterable[Any]] = None,
    ) -> Dict[str, Any]:
        rules = merge_pronunciation_entries(self.list_global_entries(), project_entries)
        spoken_text, matches = apply_pronunciation_entries(text, rules)
        return {
            "visible_text": str(text or ""),
            "spoken_text": spoken_text,
            "matches": matches,
            "rules": rules,
        }


pronunciation_dictionary_service = PronunciationDictionaryService()

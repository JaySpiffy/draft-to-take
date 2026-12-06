"""Shared timeline export path, placement, and naming helpers."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from ..exceptions import ValidationError
from .app_paths import (
    AMBIENCE_ASSETS_DIR,
    MUSIC_ASSETS_DIR,
    OUTPUT_DIR,
    SFX_ASSETS_DIR,
    TEMP_CONVERSATION_SEGMENTS_DIR,
)
from .path_security import clean_filename, safe_child_path


SUPPORTED_TIMELINE_EXPORT_FORMATS = {"wav", "mp3", "ogg", "flac"}
TIMELINE_EXPORT_CATEGORIES = ("dialogue", "sfx", "ambience", "music")


def normalize_timeline_media_type(value: Any, fallback: str = "dialogue") -> str:
    normalized = str(getattr(value, "value", value) or fallback).strip().lower()
    if normalized in {"ambient", "background", "bg"}:
        return "ambience"
    return normalized if normalized in TIMELINE_EXPORT_CATEGORIES else fallback


def resolve_timeline_export_audio_path(project_id: str, audio_filename: str) -> Optional[str]:
    """Find dialogue or sound-design audio attached to a timeline segment."""
    safe_project_id = clean_filename(project_id)
    safe_filename = clean_filename(Path(audio_filename or "").name)
    if not safe_filename:
        return None

    for possible_path in [
        OUTPUT_DIR / safe_filename,
        OUTPUT_DIR / "timeline_assets" / safe_project_id / safe_filename,
        TEMP_CONVERSATION_SEGMENTS_DIR / safe_filename,
        SFX_ASSETS_DIR / safe_filename,
        AMBIENCE_ASSETS_DIR / safe_filename,
        MUSIC_ASSETS_DIR / safe_filename,
    ]:
        if possible_path.is_file():
            return str(possible_path)
    return None


def resolve_timeline_export_output(output_filename: str, output_format: str) -> Tuple[str, Path]:
    """Resolve a user-facing export name under the app output directory."""
    safe_format = str(output_format or "").strip().lower()
    if safe_format not in SUPPORTED_TIMELINE_EXPORT_FORMATS:
        raise ValidationError("Invalid export format")

    safe_filename = clean_filename(str(output_filename or "").strip())
    expected_suffix = f".{safe_format}"
    if not safe_filename.lower().endswith(expected_suffix):
        safe_filename = clean_filename(f"{safe_filename}{expected_suffix}")
    return safe_filename, safe_child_path(OUTPUT_DIR, safe_filename)


def timeline_export_placement_should_loop(track: Dict[str, Any], segment: Dict[str, Any]) -> bool:
    """Scene beds use shorter source assets while occupying longer timeline regions."""
    segment_type = normalize_timeline_media_type(
        segment.get("segment_type") or track.get("track_type") or "dialogue"
    )
    asset_category = normalize_timeline_media_type(segment.get("asset_category"), "")
    marker_kind = normalize_timeline_media_type(segment.get("script_canvas_marker_kind"), "")
    track_name = str(track.get("track_name") or "").lower()
    if segment_type == "music" or asset_category == "music":
        return True
    return segment_type in {"sfx", "ambience"} and (
        asset_category == "ambience"
        or marker_kind == "ambience"
        or "ambience" in track_name
        or "ambient" in track_name
        or "background" in track_name
    )


def coerce_timeline_volume(value: Any, fallback: float = 1.0) -> float:
    try:
        volume = float(value)
    except (TypeError, ValueError):
        volume = float(fallback)
    return max(0.0, min(2.0, volume))


def timeline_export_volume_metadata(track: Dict[str, Any], segment: Dict[str, Any]) -> Dict[str, float]:
    track_volume = coerce_timeline_volume(track.get("volume", 1.0), 1.0)
    segment_volume = coerce_timeline_volume(segment.get("volume", 1.0), 1.0)
    return {
        "track_volume": track_volume,
        "segment_volume": segment_volume,
        "effective_volume": max(0.0, min(4.0, track_volume * segment_volume)),
    }


def timeline_segment_export_category(track: Dict[str, Any], segment: Dict[str, Any]) -> str:
    segment_type = normalize_timeline_media_type(
        segment.get("segment_type") or track.get("track_type") or "dialogue"
    )
    asset_category = normalize_timeline_media_type(segment.get("asset_category"), "")
    return asset_category if asset_category in TIMELINE_EXPORT_CATEGORIES else segment_type


def collect_timeline_export_placements(
    project_id: str,
    project: Dict[str, Any],
    audio_resolver: Callable[[str, str], Optional[str]] = resolve_timeline_export_audio_path,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Collect active-track placements and unresolved media in stable order."""
    tracks = list(project.get("tracks") or [])
    solo_tracks = [track for track in tracks if track.get("solo") and not track.get("muted")]
    active_tracks = solo_tracks if solo_tracks else [track for track in tracks if not track.get("muted")]
    placements: List[Dict[str, Any]] = []
    unresolved: List[Dict[str, Any]] = []

    for track_index, track in enumerate(active_tracks):
        for segment_index, segment in enumerate(track.get("segments") or []):
            audio_filename = str(segment.get("audio_filename") or "").strip()
            base_metadata = {
                "track_id": str(track.get("track_id") or ""),
                "track_name": str(track.get("track_name") or "Untitled track"),
                "track_index": track_index,
                "segment_id": str(segment.get("segment_id") or ""),
                "segment_index": segment_index,
                "category": timeline_segment_export_category(track, segment),
                "audio_filename": audio_filename,
                "text": str(segment.get("text") or ""),
                "start_time": float(segment.get("start_time", 0.0) or 0.0),
                "duration": float(segment.get("duration", 0.0) or 0.0),
                "script_canvas_chapter_id": segment.get("script_canvas_chapter_id"),
                "script_canvas_chapter_title": segment.get("script_canvas_chapter_title"),
                "script_canvas_chapter_index": segment.get("script_canvas_chapter_index"),
                "script_canvas_scene_id": segment.get("script_canvas_scene_id"),
                "script_canvas_scene_title": segment.get("script_canvas_scene_title"),
                "script_canvas_scene_index": segment.get("script_canvas_scene_index"),
                "script_canvas_line_id": segment.get("script_canvas_line_id"),
                "script_canvas_line_index": segment.get("script_canvas_line_index"),
                "speaker_filename": str(segment.get("speaker_filename") or track.get("speaker_filename") or ""),
                "active_take_id": segment.get("active_take_id"),
                "takes": list(segment.get("takes") or []),
            }
            if not audio_filename:
                unresolved.append({**base_metadata, "reason": "audio_not_generated"})
                continue
            audio_path = audio_resolver(project_id, audio_filename)
            if not audio_path:
                unresolved.append({**base_metadata, "reason": "audio_file_missing"})
                continue

            volume_metadata = timeline_export_volume_metadata(track, segment)
            placements.append(
                {
                    **base_metadata,
                    "audio_path": audio_path,
                    "start_ms": int(round(base_metadata["start_time"] * 1000)),
                    "duration_ms": int(round(base_metadata["duration"] * 1000)),
                    "source_offset_ms": int(round(float(segment.get("source_offset", 0.0) or 0.0) * 1000)),
                    "volume": volume_metadata["effective_volume"],
                    "track_volume": volume_metadata["track_volume"],
                    "segment_volume": volume_metadata["segment_volume"],
                    "loop_to_duration": timeline_export_placement_should_loop(track, segment),
                }
            )

    placements.sort(key=lambda item: (item["start_ms"], item["track_index"], item["segment_index"], item["segment_id"]))
    unresolved.sort(key=lambda item: (item["start_time"], item["track_index"], item["segment_index"], item["segment_id"]))
    return placements, unresolved

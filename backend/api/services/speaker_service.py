"""
Speaker Service for Draft to Take API.
Handles speaker file management and operations.
"""

import os
import json
import shutil
from pathlib import Path
from typing import List, Dict, Any, Optional, Tuple

from ..core.app_paths import SOURCE_CLIPS_DIR, SPEAKERS_DIR
from ..core.path_security import clean_filename, safe_child_path
from ..exceptions import SpeakerError, FileNotFoundError, ValidationError
from ..config import settings


class SpeakerService:
    """Service for handling speaker management operations."""
    
    def __init__(self):
        """Initialize speaker service."""
        self.speakers_dir = SPEAKERS_DIR
        self.source_clips_dir = SOURCE_CLIPS_DIR
        print(f"DEBUG: speakers_dir: {self.speakers_dir}")
        print(f"DEBUG: source_clips_dir: {self.source_clips_dir}")
        self._ensure_directories()
    
    def _ensure_directories(self):
        """Ensure required directories exist."""
        self.speakers_dir.mkdir(parents=True, exist_ok=True)
        self.source_clips_dir.mkdir(parents=True, exist_ok=True)

    def _get_character_profile_path(self, speaker_path: Path) -> Path:
        return speaker_path.with_suffix(".profile.json")

    def _get_voice_metadata_path(self, speaker_path: Path) -> Path:
        return speaker_path.with_suffix(".voice.json")

    def _load_voice_metadata(self, speaker_path: Path) -> Dict[str, Any]:
        metadata_path = self._get_voice_metadata_path(speaker_path)
        if not metadata_path.exists():
            return {}
        try:
            metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}
        return metadata if isinstance(metadata, dict) else {}

    def _voice_origin_info(self, speaker_path: Path) -> Dict[str, Any]:
        metadata = self._load_voice_metadata(speaker_path)
        raw_origin = str(
            metadata.get("voice_origin")
            or metadata.get("origin")
            or metadata.get("source_type")
            or metadata.get("engine")
            or ""
        ).strip().lower()
        filename_key = f"{speaker_path.stem} {speaker_path.name}".lower()
        synthetic_markers = ("ai_synth", "ai-synth", "synthetic", "omnivoice")
        clone_markers = ("audio_clone", "audio-clone", "cloned_audio", "source_clip", "clone")

        if any(marker in raw_origin for marker in synthetic_markers) or any(
            marker in filename_key for marker in ("_synth", "synth_", "synthetic", "omnivoice")
        ):
            origin = "ai_synth"
        elif any(marker in raw_origin for marker in clone_markers):
            origin = "audio_clone"
        else:
            origin = "audio_clone"

        return {
            "voice_origin": origin,
            "voice_origin_label": "AI Synth" if origin == "ai_synth" else "Audio Clone",
            "voice_origin_engine": metadata.get("engine") or metadata.get("model_id"),
        }

    def _clean_voice_attribute(self, value: Any) -> Optional[str]:
        normalized = str(value or "").replace("_", " ").replace("-", " ")
        normalized = "".join(char if char.isalnum() or char.isspace() else " " for char in normalized)
        cleaned = " ".join(normalized.split()).strip().lower()
        return cleaned or None

    def _find_voice_attribute(self, text: str, candidates: List[Tuple[str, Tuple[str, ...]]]) -> Optional[str]:
        haystack = f" {self._clean_voice_attribute(text) or ''} "
        for value, aliases in candidates:
            for alias in aliases:
                needle = f" {self._clean_voice_attribute(alias) or ''} "
                if needle.strip() and needle in haystack:
                    return value
        return None

    def _voice_attribute_info(self, speaker_path: Path) -> Dict[str, Any]:
        metadata = self._load_voice_metadata(speaker_path)
        prompt = str(
            metadata.get("voice_prompt")
            or metadata.get("prompt")
            or metadata.get("instruct")
            or metadata.get("instruction")
            or ""
        ).strip()
        filename_text = f"{speaker_path.stem} {speaker_path.name}".replace("_", " ").replace("-", " ")
        text = " ".join(
            str(value or "")
            for value in [
                prompt,
                metadata.get("script_label"),
                metadata.get("label"),
                metadata.get("voice_asset_label"),
                filename_text,
            ]
        )

        gender = (
            self._clean_voice_attribute(metadata.get("voice_gender") or metadata.get("gender"))
            or self._find_voice_attribute(text, [
                ("female", ("female", "woman")),
                ("male", ("male", "man")),
            ])
        )
        age = (
            self._clean_voice_attribute(metadata.get("voice_age") or metadata.get("age"))
            or self._find_voice_attribute(text, [
                ("teenager", ("teenager", "teen")),
                ("young adult", ("young adult", "young-adult")),
                ("middle aged", ("middle aged", "middle-aged")),
                ("elderly", ("elderly", "older adult", "senior")),
            ])
        )
        pitch = (
            self._clean_voice_attribute(metadata.get("voice_pitch") or metadata.get("pitch"))
            or self._find_voice_attribute(text, [
                ("very low pitch", ("very low pitch", "very-low pitch")),
                ("very high pitch", ("very high pitch", "very-high pitch")),
                ("low pitch", ("low pitch",)),
                ("moderate pitch", ("moderate pitch", "medium pitch")),
                ("high pitch", ("high pitch",)),
            ])
        )
        accent = (
            self._clean_voice_attribute(metadata.get("voice_accent") or metadata.get("accent") or metadata.get("english_accent"))
            or self._find_voice_attribute(text, [
                ("american accent", ("american accent", "american")),
                ("australian accent", ("australian accent", "australian")),
                ("british accent", ("british accent", "british")),
                ("canadian accent", ("canadian accent", "canadian")),
                ("indian accent", ("indian accent", "indian")),
            ])
        )
        style = self._clean_voice_attribute(metadata.get("voice_style") or metadata.get("style"))

        compact_metadata = {
            key: metadata.get(key)
            for key in (
                "engine",
                "model_id",
                "sample_text",
                "script_label",
                "voice_origin",
                "voice_origin_label",
                "voice_prompt",
            )
            if metadata.get(key) not in (None, "")
        }

        return {
            "voice_prompt": prompt or None,
            "voice_gender": gender,
            "voice_age": age,
            "voice_pitch": pitch,
            "voice_accent": accent,
            "voice_style": style,
            "voice_metadata": compact_metadata or None,
        }

    def _clean_speaker_filename(self, speaker_filename: str) -> str:
        clean_name = str(speaker_filename or "").strip()
        if not clean_name.lower().endswith(".wav"):
            clean_name += ".wav"
        clean_name = clean_filename(clean_name)
        if Path(clean_name).suffix.lower() != ".wav":
            raise ValidationError("Only WAV files are supported for speakers")
        return clean_name

    def _speaker_path(self, speaker_filename: str) -> Path:
        return safe_child_path(self.speakers_dir, self._clean_speaker_filename(speaker_filename))

    def _source_clip_path(self, speaker_filename: str) -> Path:
        return safe_child_path(self.source_clips_dir, self._clean_speaker_filename(speaker_filename))

    def _normalize_character_profile(self, payload: Optional[Dict[str, Any]], default_script_label: str) -> Optional[Dict[str, Any]]:
        if not isinstance(payload, dict):
            return None

        def clean_text(value: Any) -> str:
            return " ".join(str(value or "").split()).strip()

        role_aliases = payload.get("role_aliases") or payload.get("roleAliases") or []
        if isinstance(role_aliases, str):
            role_aliases = [item.strip() for item in role_aliases.split(",")]
        if not isinstance(role_aliases, list):
            role_aliases = []

        example_lines = payload.get("example_lines") or payload.get("exampleLines") or []
        if isinstance(example_lines, str):
            example_lines = example_lines.splitlines()
        if not isinstance(example_lines, list):
            example_lines = []

        normalized = {
            "script_label": clean_text(payload.get("script_label") or payload.get("scriptLabel") or default_script_label),
            "role_aliases": [clean_text(item) for item in role_aliases if clean_text(item)][:12],
            "speaking_style": clean_text(payload.get("speaking_style") or payload.get("speakingStyle")),
            "rhythm": clean_text(payload.get("rhythm")),
            "example_lines": [clean_text(str(item or "").lstrip("-* ")) for item in example_lines if clean_text(str(item or "").lstrip("-* "))][:6],
            "catchphrases": clean_text(payload.get("catchphrases")),
            "avoid_wording": clean_text(payload.get("avoid_wording") or payload.get("avoidWording")),
            "comedy_function": clean_text(payload.get("comedy_function") or payload.get("comedyFunction")),
            "emotional_range": clean_text(payload.get("emotional_range") or payload.get("emotionalRange")),
            "relationship_notes": clean_text(payload.get("relationship_notes") or payload.get("relationshipNotes")),
            "scene_role": clean_text(payload.get("scene_role") or payload.get("sceneRole")),
            "best_use": clean_text(payload.get("best_use") or payload.get("bestUse")),
        }

        if not any(value for key, value in normalized.items() if key != "script_label"):
            return None
        return normalized

    def _load_character_profile(self, speaker_path: Path) -> Optional[Dict[str, Any]]:
        profile_path = self._get_character_profile_path(speaker_path)
        if not profile_path.exists():
            return None
        try:
            raw_profile = json.loads(profile_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None
        return self._normalize_character_profile(raw_profile, speaker_path.stem)

    def save_character_profile(self, speaker_filename: str, profile: Dict[str, Any]) -> Dict[str, Any]:
        speaker_info = self.get_speaker_info(speaker_filename)
        speaker_path = Path(speaker_info["path"])
        normalized_profile = self._normalize_character_profile(profile, speaker_path.stem)
        if normalized_profile is None:
            raise ValidationError("Character profile needs at least one writing guidance field.")

        profile_path = self._get_character_profile_path(speaker_path)
        profile_path.write_text(json.dumps(normalized_profile, indent=2, sort_keys=True), encoding="utf-8")
        return normalized_profile
    
    def list_speakers(self) -> List[Dict[str, Any]]:
        """
        List all available speaker files.
        
        Returns:
            List: Speaker information
        """
        speakers = []
        
        for speaker_path in self.speakers_dir.glob("*.wav"):
            if speaker_path.is_file():
                stat = speaker_path.stat()
                speakers.append({
                    "filename": speaker_path.name,
                    "name": speaker_path.stem,
                    "size_bytes": stat.st_size,
                    "size_kb": round(stat.st_size / 1024, 1),
                    "path": str(speaker_path),
                    "created_time": stat.st_ctime,
                    "modified_time": stat.st_mtime,
                    **self._voice_origin_info(speaker_path),
                    **self._voice_attribute_info(speaker_path),
                    "character_profile": self._load_character_profile(speaker_path),
                })
        
        # Sort by filename
        speakers.sort(key=lambda x: x["filename"])
        return speakers
    
    def get_speaker_info(self, speaker_filename: str) -> Dict[str, Any]:
        """
        Get information about a specific speaker.
        
        Args:
            speaker_filename: Name of the speaker file
        
        Returns:
            Dict: Speaker information
        """
        speaker_filename = self._clean_speaker_filename(speaker_filename)
        speaker_path = self._speaker_path(speaker_filename)
        
        if not speaker_path.exists():
            raise FileNotFoundError(f"Speaker file not found: {speaker_filename}")
        
        stat = speaker_path.stat()
        
        return {
            "filename": speaker_path.name,
            "name": speaker_path.stem,
            "size_bytes": stat.st_size,
            "size_kb": round(stat.st_size / 1024, 1),
            "path": str(speaker_path),
            "created_time": stat.st_ctime,
            "modified_time": stat.st_mtime,
            **self._voice_origin_info(speaker_path),
            **self._voice_attribute_info(speaker_path),
            "character_profile": self._load_character_profile(speaker_path),
        }
    
    def upload_speaker(
        self, 
        source_path: str, 
        custom_name: Optional[str] = None,
        overwrite: bool = False
    ) -> Dict[str, Any]:
        """
        Upload a new speaker audio file.
        
        Args:
            source_path: Path to source audio file
            custom_name: Optional custom name for the speaker
            overwrite: Whether to overwrite existing file
        
        Returns:
            Dict: Upload result
        """
        source_file = Path(source_path)
        
        if not source_file.exists():
            raise FileNotFoundError(f"Source file not found: {source_path}")
        
        # Validate file type
        if source_file.suffix.lower() != '.wav':
            raise ValidationError("Only WAV files are supported for speakers")
        
        # Validate file size
        if source_file.stat().st_size > settings.max_file_size:
            raise ValidationError(f"File too large (max {settings.max_file_size // (1024*1024)}MB)")
        
        # Determine filename
        if custom_name:
            filename = custom_name.strip()
            if not filename.lower().endswith('.wav'):
                filename += '.wav'
            filename = clean_filename(filename)
        else:
            filename = clean_filename(source_file.name)
        
        speaker_path = safe_child_path(self.speakers_dir, filename)
        
        # Handle existing file
        if speaker_path.exists() and not overwrite:
            # Create unique filename
            counter = 1
            stem = Path(filename).stem
            while speaker_path.exists():
                speaker_path = safe_child_path(self.speakers_dir, f"{stem}_{counter}.wav")
                counter += 1
        
        # Copy file
        try:
            shutil.copy2(source_file, speaker_path)
        except Exception as e:
            raise SpeakerError(f"Failed to copy speaker file: {str(e)}")
        
        return self.get_speaker_info(speaker_path.name)
    
    def delete_speaker(self, speaker_filename: str) -> Dict[str, Any]:
        """
        Delete a speaker file.
        
        Args:
            speaker_filename: Name of the speaker file to delete
        
        Returns:
            Dict: Deletion result
        """
        speaker_filename = self._clean_speaker_filename(speaker_filename)
        speaker_path = self._speaker_path(speaker_filename)
        
        if not speaker_path.exists():
            raise FileNotFoundError(f"Speaker file not found: {speaker_filename}")
        
        # Get info before deletion
        speaker_info = self.get_speaker_info(speaker_filename)
        
        try:
            speaker_path.unlink()
            self._get_character_profile_path(speaker_path).unlink(missing_ok=True)
            self._get_voice_metadata_path(speaker_path).unlink(missing_ok=True)
        except Exception as e:
            raise SpeakerError(f"Failed to delete speaker file: {str(e)}")
        
        return {
            "success": True,
            "message": f"Speaker deleted successfully: {speaker_filename}",
            "deleted_speaker": speaker_info
        }
    
    def validate_speaker(self, speaker_filename: str) -> Dict[str, Any]:
        """
        Validate a speaker file for compatibility.
        
        Args:
            speaker_filename: Name of the speaker file to validate
        
        Returns:
            Dict: Validation result
        """
        speaker_filename = self._clean_speaker_filename(speaker_filename)
        speaker_path = self._speaker_path(speaker_filename)
        
        if not speaker_path.exists():
            raise FileNotFoundError(f"Speaker file not found: {speaker_filename}")
        
        # Basic validation
        stat = speaker_path.stat()
        validation_results = {
            "filename": speaker_filename,
            "valid": True,
            "errors": [],
            "warnings": [],
            "info": {}
        }
        
        # Check file size
        if stat.st_size == 0:
            validation_results["valid"] = False
            validation_results["errors"].append("Speaker file is empty")
        elif stat.st_size > 100 * 1024 * 1024:  # 100MB
            validation_results["warnings"].append("Speaker file is very large (>100MB)")
        
        validation_results["info"]["size_bytes"] = stat.st_size
        validation_results["info"]["size_kb"] = round(stat.st_size / 1024, 1)
        
        # Try to get audio info
        try:
            from backend.api.core.audio_processing import check_audio_quality
            quality_info = check_audio_quality(str(speaker_path))
            validation_results["info"]["audio_quality"] = quality_info
        except Exception as e:
            validation_results["warnings"].append(f"Could not analyze audio quality: {str(e)}")
        
        return validation_results
    
    def refresh_speaker_database(self) -> Dict[str, Any]:
        """
        Refresh the speaker database and return updated lists.
        
        Returns:
            Dict: Refresh result with speaker lists
        """
        try:
            # Import here to avoid circular imports
            from backend.api.core.audio_processing import refresh_speaker_lists
            
            source_list, speaker_list = refresh_speaker_lists()
            
            return {
                "success": True,
                "message": "Speaker database refreshed successfully",
                "source_clips": source_list,
                "speakers": speaker_list,
                "total_speakers": len(self.list_speakers())
            }
            
        except Exception as e:
            raise SpeakerError(f"Failed to refresh speaker database: {str(e)}")
    
    def get_speaker_statistics(self) -> Dict[str, Any]:
        """
        Get statistics about the speaker collection.
        
        Returns:
            Dict: Speaker statistics
        """
        speakers = self.list_speakers()
        
        if not speakers:
            return {
                "total_speakers": 0,
                "total_size_bytes": 0,
                "total_size_mb": 0.0,
                "average_size_kb": 0.0,
                "largest_speaker": None,
                "smallest_speaker": None
            }
        
        total_size = sum(s["size_bytes"] for s in speakers)
        average_size = total_size / len(speakers)
        
        largest = max(speakers, key=lambda x: x["size_bytes"])
        smallest = min(speakers, key=lambda x: x["size_bytes"])
        
        return {
            "total_speakers": len(speakers),
            "total_size_bytes": total_size,
            "total_size_mb": round(total_size / (1024 * 1024), 2),
            "average_size_kb": round(average_size / 1024, 1),
            "largest_speaker": {
                "filename": largest["filename"],
                "size_kb": largest["size_kb"]
            },
            "smallest_speaker": {
                "filename": smallest["filename"],
                "size_kb": smallest["size_kb"]
            }
        }
    
    def search_speakers(self, query: str) -> List[Dict[str, Any]]:
        """
        Search for speakers by name.
        
        Args:
            query: Search query
        
        Returns:
            List: Matching speakers
        """
        speakers = self.list_speakers()
        query_lower = query.lower()
        
        matching_speakers = []
        for speaker in speakers:
            if (query_lower in speaker["name"].lower() or 
                query_lower in speaker["filename"].lower()):
                matching_speakers.append(speaker)
        
        return matching_speakers
    
    def batch_validate_speakers(self, speaker_filenames: List[str]) -> Dict[str, Any]:
        """
        Validate multiple speaker files.
        
        Args:
            speaker_filenames: List of speaker filenames to validate
        
        Returns:
            Dict: Batch validation results
        """
        results = {
            "total_files": len(speaker_filenames),
            "valid_files": 0,
            "invalid_files": 0,
            "validation_results": []
        }
        
        for filename in speaker_filenames:
            try:
                validation = self.validate_speaker(filename)
                results["validation_results"].append(validation)
                
                if validation["valid"]:
                    results["valid_files"] += 1
                else:
                    results["invalid_files"] += 1
                    
            except Exception as e:
                results["validation_results"].append({
                    "filename": filename,
                    "valid": False,
                    "errors": [str(e)],
                    "warnings": [],
                    "info": {}
                })
                results["invalid_files"] += 1
        
        return results
    
    def copy_speaker_to_source_clips(self, speaker_filename: str) -> Dict[str, Any]:
        """
        Copy a speaker file to source clips directory.
        
        Args:
            speaker_filename: Name of the speaker file to copy
        
        Returns:
            Dict: Copy result
        """
        speaker_filename = self._clean_speaker_filename(speaker_filename)
        speaker_path = self._speaker_path(speaker_filename)
        
        if not speaker_path.exists():
            raise FileNotFoundError(f"Speaker file not found: {speaker_filename}")
        
        target_path = self._source_clip_path(speaker_filename)
        
        # Handle existing file
        if target_path.exists():
            counter = 1
            stem = Path(speaker_filename).stem
            while target_path.exists():
                target_path = safe_child_path(self.source_clips_dir, f"{stem}_{counter}.wav")
                counter += 1
        
        try:
            shutil.copy2(speaker_path, target_path)
        except Exception as e:
            raise SpeakerError(f"Failed to copy speaker to source clips: {str(e)}")
        
        return {
            "success": True,
            "message": f"Speaker copied to source clips: {target_path.name}",
            "source_path": str(speaker_path),
            "target_path": str(target_path)
        }


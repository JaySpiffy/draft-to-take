"""Audio generation and waveform mixin for TimelineService."""

import copy
import re
import secrets
import time
import wave
from contextlib import closing
from pathlib import Path
from typing import Any, Dict, List, Optional

from pydub import AudioSegment

from ..exceptions import TimelineError, ValidationError, ModelNotLoadedError
from ..core.app_paths import AMBIENCE_ASSETS_DIR, MUSIC_ASSETS_DIR, OUTPUT_DIR, SFX_ASSETS_DIR, SPEAKERS_DIR, TEMP_CONVERSATION_SEGMENTS_DIR
from ..core.path_security import clean_filename, clean_storage_category, path_is_relative_to, resolve_existing_audio_path, safe_child_path
from ..core.pacing import apply_delivery_rate_to_file, clamp_delivery_rate
from ..core.tts_text import normalize_tts_spoken_text
from ..language_capabilities import require_supported_production_language
from ..models import TimelineSegment
from .pronunciation_dictionary_service import pronunciation_dictionary_service


class TimelineAudioMixin:
    """Timeline segment audio generation, path resolution, and waveform helpers."""

    _RIPPLE_EPSILON_SECONDS = 1e-6

    def _timeline_media_value(self, value: Any, fallback: str = "dialogue") -> str:
        raw_value = getattr(value, "value", value)
        if raw_value is None or raw_value == "":
            raw_value = fallback
        return str(raw_value).lower()

    def _timeline_segment_is_loopable_bed(self, track: Dict[str, Any], segment: Dict[str, Any]) -> bool:
        segment_type = self._timeline_media_value(segment.get("segment_type") or track.get("track_type"))
        asset_category = self._timeline_media_value(segment.get("asset_category"), "")
        marker_kind = self._timeline_media_value(segment.get("script_canvas_marker_kind"), "")
        track_name = str(track.get("track_name") or "").lower()
        if segment_type == "music" or asset_category == "music":
            return True
        return segment_type in {"sfx", "ambience"} and (
            asset_category == "ambience"
            or asset_category == "ambient"
            or marker_kind in {"ambience", "ambient", "background", "bg"}
            or "ambience" in track_name
            or "ambient" in track_name
            or "background" in track_name
        )

    def _audio_resolution_roots(self) -> List[Path]:
        """Return roots trusted for internally stored timeline audio paths."""
        roots = [TEMP_CONVERSATION_SEGMENTS_DIR, OUTPUT_DIR, SFX_ASSETS_DIR, AMBIENCE_ASSETS_DIR, MUSIC_ASSETS_DIR]
        timeline_dir = getattr(self, "timeline_dir", None)
        if timeline_dir:
            roots.append(Path(timeline_dir).resolve().parent)
        return roots

    def generate_segment_audio(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        dialogue_engine_selection: Optional[Dict[str, Any]] = None,
        seed: Optional[int] = None,
    ) -> Dict[str, Any]:
        """
        Generate audio for a specific segment.

        Args:
            project_id: ID of the timeline project
            track_id: ID of the track
            segment_id: ID of the segment

        Returns:
            Dict: Generation result
        """
        if project_id not in self.active_projects:
            # Try to load from file
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        project_data = self.active_projects[project_id]
        project = project_data["project"]
        try:
            production_language = require_supported_production_language(
                project.get("production_language", "en")
            )
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc
        project["production_language"] = production_language

        # Find the track
        track = None
        for t in project["tracks"]:
            if t["track_id"] == track_id:
                track = t
                break

        if not track:
            raise ValidationError(f"Track not found: {track_id}")

        # Find the segment
        segment = None
        for s in track["segments"]:
            if s["segment_id"] == segment_id:
                segment = s
                break

        if not segment:
            raise ValidationError(f"Segment not found: {segment_id}")

        try:
            raw_segment_type = segment.get("segment_type") or track.get("track_type") or "dialogue"
            segment_type = str(getattr(raw_segment_type, "value", raw_segment_type)).lower()
            if segment_type == "visual":
                raise ValidationError("Visual shots do not generate audio. Open Visual Storyboard to edit this clip.")
            if segment_type in {"title", "caption"}:
                raise ValidationError("Titles and captions do not generate audio. Edit the text overlay on the timeline.")
            if segment_type in {"sfx", "ambience", "music"}:
                return self._attach_existing_asset_audio_to_segment(
                    project_data=project_data,
                    project=project,
                    track=track,
                    track_id=track_id,
                    segment=segment,
                    segment_id=segment_id,
                    project_id=project_id,
                )

            dialogue_selection = dialogue_engine_selection or project.get("dialogue_engine_selection") or {"provider_id": "indextts2"}
            dialogue_provider_id = str(dialogue_selection.get("provider_id") or "indextts2").lower()
            if not self.tts_service and dialogue_provider_id not in {"indextts2", "indextts2-dialogue"}:
                from .tts_service import TTSService
                self.tts_service = TTSService(tts_core=None)
            if not self.tts_service:
                raise ModelNotLoadedError("TTS service not available")

            self._normalize_segment_take_history(segment)
            active_take = next(
                (item for item in segment.get("takes", []) if item.get("take_id") == segment.get("active_take_id")),
                None,
            )
            if active_take and active_take.get("locked"):
                raise ValidationError("Unlock the active take before generating another one")
            generation_seed = seed if seed is not None else segment.get("seed")
            if generation_seed is None:
                generation_seed = secrets.randbelow(2 ** 32)
            if not 0 <= int(generation_seed) <= (2 ** 32 - 1):
                raise ValidationError("Generation seed must be between 0 and 4294967295")
            generation_seed = int(generation_seed)
            performance_direction = self.resolve_timeline_performance_direction(project, segment)
            engine_emotion_text = self.build_timeline_engine_emotion_text(performance_direction)
            generation_started_at = time.perf_counter()

            # Check if emotion timeline is enabled for this segment
            if (
                segment.get("emotion_timeline_enabled", False)
                and self.emotion_service
                and dialogue_provider_id in {"indextts2", "indextts2-dialogue"}
            ):
                # Generate emotion timeline for this segment
                segment_obj = TimelineSegment(**segment)
                emotion_timeline = self.emotion_service.generate_emotion_timeline(
                    segment=segment_obj,
                    sample_rate=10  # 10 samples per second
                )

                # Generate TTS with emotion timeline
                tts_result = self._generate_with_emotion_timeline(
                    segment=segment,
                    emotion_timeline=emotion_timeline,
                    pronunciation_entries=project.get("pronunciation_entries", []),
                    seed=generation_seed,
                    performance_direction=performance_direction,
                )
            else:
                # Generate standard TTS for the segment
                tts_result = self.tts_service.generate_single_tts(
                    speaker_filename=segment["speaker_filename"],
                    text=segment["text"],
                    emotion_control_method=performance_direction.get("emotion_control_method", "from_speaker"),
                    emotion_reference_filename=performance_direction.get("emotion_reference_filename"),
                    emotion_weight=performance_direction.get("emotion_weight", 1.0),
                    emotion_vectors=performance_direction.get("emotion_vectors", []),
                    emotion_text=engine_emotion_text,
                    use_random_sampling=segment.get("use_random_sampling", False),
                    max_text_tokens_per_segment=segment.get("max_text_tokens_per_segment", 120),
                    do_sample=segment.get("do_sample", True),
                    top_p=segment.get("top_p", 0.8),
                    top_k=segment.get("top_k", 30),
                    temperature=segment.get("temperature", 0.8),
                    length_penalty=segment.get("length_penalty", 0.0),
                    num_beams=segment.get("num_beams", 3),
                    repetition_penalty=segment.get("repetition_penalty", 10.0),
                    max_mel_tokens=segment.get("max_mel_tokens", 1500),
                    pronunciation_entries=project.get("pronunciation_entries", []),
                    pronunciation_enabled=segment.get("pronunciation_enabled", True),
                    seed=generation_seed,
                    delivery_rate=performance_direction.get("delivery_rate", 1.0),
                    production_language=production_language,
                    dialogue_engine_selection=dialogue_selection,
                )

            if tts_result["success"]:
                generation_time_seconds = round(
                    float(tts_result.get("generation_time_seconds") or (time.perf_counter() - generation_started_at)),
                    3,
                )
                tts_result["generation_time_seconds"] = generation_time_seconds
                tts_result.setdefault("generation_parameters", {})["production_language"] = production_language
                tts_result["generation_parameters"]["dialogue_engine_provider"] = dialogue_provider_id
                previous_start_time = float(segment.get("start_time", 0.0) or 0.0)
                previous_duration = float(segment.get("duration", 2.0) or 2.0)

                # Update segment with audio information
                segment["spoken_text"] = tts_result.get("spoken_text", segment.get("text", ""))
                segment["pronunciation_matches"] = tts_result.get("pronunciation_matches", [])
                segment["source_offset"] = 0.0
                resolved_audio_path = (
                    self._resolve_segment_audio_path(tts_result.get("audio_path"))
                    or self.resolve_project_audio_path(project_id, tts_result.get("audio_filename"))
                )
                segment["duration"] = round(
                    self._get_segment_duration_seconds(
                        tts_result,
                        resolved_audio_path,
                        fallback=float(segment.get("duration", 2.0) or 2.0),
                    ),
                    3,
                )
                take = self._record_generated_timeline_take(
                    segment,
                    tts_result,
                    duration=segment["duration"],
                    seed=generation_seed,
                    performance_direction=performance_direction,
                )
                ripple_details = self._ripple_shift_later_segments_after_generated_duration_change(
                    project=project,
                    segment_id=segment_id,
                    previous_start_time=previous_start_time,
                    previous_duration=previous_duration,
                    generated_duration=float(segment["duration"]),
                )
                project["total_duration"] = self._calculate_total_duration(project["tracks"])
                project_data["updated_at"] = time.time()
                project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")

                # Save project to file
                self._save_project_to_file(project_id)

                print(f"DEBUG: TimelineService - Generated audio for segment {segment_id}")

                return {
                    "segment_id": segment_id,
                    "track_id": track_id,
                    "project_id": project_id,
                    "audio_filename": tts_result["audio_filename"],
                    "audio_path": tts_result["audio_path"],
                    "duration": segment["duration"],
                    "spoken_text": segment["spoken_text"],
                    "pronunciation_matches": segment["pronunciation_matches"],
                    "take_id": take["take_id"],
                    "take_count": len(segment.get("takes", [])),
                    "generation_time_seconds": take.get("generation_time_seconds"),
                    "generation_provenance": copy.deepcopy(take.get("generation_provenance") or {}),
                    "details": ripple_details,
                    "message": "Audio generated successfully"
                }
            else:
                raise TimelineError(f"TTS generation failed: {tts_result.get('error', 'Unknown error')}")

        except ModelNotLoadedError:
            raise
        except Exception as e:
            raise TimelineError(f"Failed to generate audio for segment: {str(e)}")

    def _attach_existing_asset_audio_to_segment(
        self,
        project_data: Dict[str, Any],
        project: Dict[str, Any],
        track: Dict[str, Any],
        track_id: str,
        segment: Dict[str, Any],
        segment_id: str,
        project_id: str,
    ) -> Dict[str, Any]:
        """Attach an existing sound asset without resequencing dialogue."""
        asset_filename = segment.get("asset_filename") or segment.get("audio_filename")
        if not asset_filename:
            raise ValidationError("Generate or choose a sound asset before placing this segment on the timeline")

        previous_duration = float(segment.get("duration", 1.0) or 1.0)
        segment["audio_filename"] = asset_filename
        segment["source_offset"] = 0.0
        resolved_audio_path = self.resolve_project_audio_path(project_id, asset_filename)
        if not resolved_audio_path:
            raise ValidationError(f"Sound asset audio not found: {asset_filename}")

        asset_duration = self._get_segment_duration_seconds(None, resolved_audio_path, fallback=previous_duration)
        segment["duration"] = round(
            previous_duration
            if self._timeline_segment_is_loopable_bed(track, segment) and previous_duration > asset_duration
            else asset_duration,
            3,
        )
        project["total_duration"] = self._calculate_total_duration(project["tracks"])
        project_data["updated_at"] = time.time()
        project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        self._save_project_to_file(project_id)

        return {
            "segment_id": segment_id,
            "track_id": track_id,
            "project_id": project_id,
            "audio_filename": asset_filename,
            "audio_path": str(resolved_audio_path),
            "duration": segment["duration"],
            "details": {
                "ripple_shift_seconds": 0.0,
                "ripple_shifted_segment_count": 0,
                "overlay_asset": True,
            },
            "message": "Sound asset attached successfully",
        }

    def _ripple_shift_later_segments_after_generated_duration_change(
        self,
        project: Dict[str, Any],
        segment_id: str,
        previous_start_time: float,
        previous_duration: float,
        generated_duration: float,
    ) -> Dict[str, Any]:
        """
        Push later dialogue segments forward when generated dialogue grows.

        Script Canvas timelines are usually split across speaker tracks, so this
        ripple runs project-wide rather than track-only. SFX, ambience, and music
        are overlay beds/hits, so their cue times are not treated like sequenced dialogue.
        """
        previous_start = self._normalize_timeline_seconds(previous_start_time)
        previous_duration = self._normalize_timeline_seconds(previous_duration)
        generated_duration = self._normalize_timeline_seconds(generated_duration)
        duration_delta = self._normalize_timeline_seconds(generated_duration - previous_duration)

        if duration_delta <= self._RIPPLE_EPSILON_SECONDS:
            return {
                "ripple_shift_seconds": 0.0,
                "ripple_shifted_segment_count": 0,
            }

        previous_end = self._normalize_timeline_seconds(previous_start + previous_duration)
        shifted_count = 0

        for track in project.get("tracks", []):
            track_media_type = self._timeline_media_value(track.get("track_type"))
            for candidate in track.get("segments", []):
                if candidate.get("segment_id") == segment_id:
                    continue
                candidate_media_type = self._timeline_media_value(
                    candidate.get("segment_type") or track_media_type
                )
                if candidate_media_type != "dialogue":
                    continue
                candidate_start = self._normalize_timeline_seconds(candidate.get("start_time", 0.0) or 0.0)
                if candidate_start + self._RIPPLE_EPSILON_SECONDS < previous_end:
                    continue
                candidate["start_time"] = self._normalize_timeline_seconds(candidate_start + duration_delta)
                shifted_count += 1
            track.get("segments", []).sort(
                key=lambda item: (
                    float(item.get("start_time", 0.0) or 0.0),
                    str(item.get("segment_id", "")),
                )
            )

        return {
            "ripple_shift_seconds": duration_delta,
            "ripple_shifted_segment_count": shifted_count,
        }

    def _generate_with_emotion_timeline(
        self,
        segment: Dict[str, Any],
        emotion_timeline: List[Dict[str, Any]],
        pronunciation_entries: Optional[List[Dict[str, Any]]] = None,
        seed: Optional[int] = None,
        performance_direction: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Generate TTS audio with emotion timeline support.

        Args:
            segment: Segment data
            emotion_timeline: Emotion timeline data

        Returns:
            Dict: Generation result
        """
        if not self.tts_service:
            raise TimelineError("TTS service not available")

        try:
            # Get speaker audio path
            speaker_path = SPEAKERS_DIR / segment["speaker_filename"]
            print(f"DEBUG: TimelineService._generate_with_emotion_timeline - Checking speaker path: {speaker_path}")
            if not speaker_path.exists():
                raise ValidationError(f"Speaker file not found: {segment['speaker_filename']}")

            # Get TTS core from service
            tts_core = getattr(self.tts_service, 'tts_core', None)
            if not tts_core:
                raise TimelineError("TTS core not available")

            normalized_text = normalize_tts_spoken_text(segment["text"])
            pronunciation_result = (
                pronunciation_dictionary_service.apply(normalized_text, pronunciation_entries)
                if segment.get("pronunciation_enabled", True)
                else {
                    "spoken_text": normalized_text,
                    "matches": [],
                }
            )

            # Use TTS core to generate with emotion timeline
            effective_direction = performance_direction or self._default_performance_direction()
            result = tts_core.generate_with_emotion_timeline(
                prompt=str(speaker_path),
                text=pronunciation_result["spoken_text"],
                emotion_timeline=emotion_timeline,
                segment_duration=segment["duration"],
                emotion_control_method=effective_direction.get("emotion_control_method", "from_speaker"),
                emo_ref_path=effective_direction.get("emotion_reference_filename"),
                emo_weight=effective_direction.get("emotion_weight", 1.0),
                use_random_sampling=segment.get("use_random_sampling", False),
                max_text_tokens_per_segment=segment.get("max_text_tokens_per_segment", 120),
                do_sample=segment.get("do_sample", True),
                top_p=segment.get("top_p", 0.8),
                top_k=segment.get("top_k", 30),
                temperature=segment.get("temperature", 0.8),
                length_penalty=segment.get("length_penalty", 0.0),
                num_beams=segment.get("num_beams", 3),
                repetition_penalty=segment.get("repetition_penalty", 10.0),
                max_mel_tokens=segment.get("max_mel_tokens", 1500),
                seed=seed,
            )

            if result and result.get("audio_path"):
                applied_delivery_rate = clamp_delivery_rate(effective_direction.get("delivery_rate", 1.0))
                if abs(applied_delivery_rate - 1.0) > 0.005:
                    apply_delivery_rate_to_file(result["audio_path"], applied_delivery_rate)
                return {
                    "success": True,
                    "audio_filename": Path(result["audio_path"]).name,
                    "audio_path": result["audio_path"],
                    "text": segment["text"],
                    "spoken_text": pronunciation_result["spoken_text"],
                    "pronunciation_matches": pronunciation_result["matches"],
                    "generation_parameters": {
                        "seed": seed,
                        "emotion_timeline_enabled": True,
                        "delivery_rate": applied_delivery_rate,
                    },
                }
            else:
                raise TimelineError("TTS generation with emotion timeline failed")

        except Exception as e:
            raise TimelineError(f"Failed to generate audio with emotion timeline: {str(e)}")

    def _resolve_segment_audio_path(self, audio_path: Optional[str]) -> Optional[Path]:
        if not audio_path:
            return None

        raw_path = Path(audio_path)
        return resolve_existing_audio_path(str(raw_path), self._audio_resolution_roots())

    def resolve_project_audio_path(self, project_id: str, audio_filename: Optional[str]) -> Optional[Path]:
        if not audio_filename:
            return None

        safe_project_id = clean_storage_category(project_id)
        safe_audio_filename = clean_filename(Path(str(audio_filename)).name)
        timeline_asset_root = (OUTPUT_DIR / "timeline_assets" / safe_project_id).resolve()
        candidate = safe_child_path(timeline_asset_root, safe_audio_filename)
        if path_is_relative_to(candidate, timeline_asset_root) and candidate.is_file():
            return candidate

        return self._resolve_segment_audio_path(str(audio_filename)) or self._resolve_segment_audio_path(safe_audio_filename)

    def _count_alignment_words(self, text: str) -> int:
        matches = re.findall(r"[A-Za-z0-9]+(?:'[A-Za-z0-9]+)?", str(text or ""))
        return len(matches)

    def _estimate_marker_offset_from_ratio(
        self,
        line_text: str,
        marker_word_index: Optional[int],
        duration: float,
    ) -> float:
        word_count = max(1, self._count_alignment_words(line_text))
        safe_marker_word_index = max(0, int(marker_word_index or 0))
        ratio = min(1.0, safe_marker_word_index / float(word_count))
        return self._normalize_timeline_seconds(max(0.0, float(duration or 0.0)) * ratio)

    def _segment_media_type(self, track: Dict[str, Any], segment: Dict[str, Any]) -> str:
        return self._timeline_media_value(segment.get("segment_type") or track.get("track_type"))

    def align_sound_cues_to_dialogue(
        self,
        project_id: str,
        alignment_service: Optional[Any] = None,
        use_whisper: bool = True,
        fallback_to_ratio: bool = True,
    ) -> Dict[str, Any]:
        """
        Snap SFX, ambience, and music markers to generated dialogue word timing.

        Script Canvas initially places cues by rough line percentages. Once dialogue
        audio exists, this pass can use Whisper word timestamps to move each cue to
        the marker's real spoken-word anchor. If Whisper is unavailable, the
        ratio-based placement remains as a safe fallback.
        """
        if project_id not in self.active_projects:
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        project_data = self.active_projects[project_id]
        project = project_data["project"]
        tracks = project.get("tracks", [])

        dialogue_by_line_id: Dict[str, Dict[str, Any]] = {}
        sound_cues: List[Dict[str, Any]] = []

        for track in tracks:
            for segment in track.get("segments", []):
                line_id = segment.get("script_canvas_line_id")
                media_type = self._segment_media_type(track, segment)
                if media_type == "dialogue" and line_id and segment.get("audio_filename"):
                    dialogue_by_line_id[line_id] = {"track": track, "segment": segment}
                elif media_type in {"sfx", "ambience", "music"} and line_id:
                    sound_cues.append({"track": track, "segment": segment})

        whisper_service = alignment_service
        if use_whisper and whisper_service is None:
            try:
                from .whisper_alignment_service import WhisperAlignmentService

                whisper_service = WhisperAlignmentService()
            except Exception:
                whisper_service = None

        aligned_count = 0
        skipped_count = 0
        fallback_count = 0
        alignments: List[Dict[str, Any]] = []

        for cue_entry in sound_cues:
            cue_track = cue_entry["track"]
            cue_segment = cue_entry["segment"]
            line_id = cue_segment.get("script_canvas_line_id")
            dialogue_entry = dialogue_by_line_id.get(line_id)
            marker_word_index = cue_segment.get("script_canvas_marker_word_index")

            if not dialogue_entry or marker_word_index is None:
                skipped_count += 1
                continue

            dialogue_segment = dialogue_entry["segment"]
            dialogue_audio_path = self.resolve_project_audio_path(project_id, dialogue_segment.get("audio_filename"))
            if not dialogue_audio_path:
                skipped_count += 1
                continue

            dialogue_start = float(dialogue_segment.get("start_time", 0.0) or 0.0)
            dialogue_duration = float(dialogue_segment.get("duration", 0.0) or 0.0)
            line_text = str(dialogue_segment.get("text") or "")
            anchor_text = str(cue_segment.get("script_canvas_marker_anchor_text") or "")
            method = "ratio"
            offset_seconds: Optional[float] = None
            alignment_error: Optional[str] = None

            if use_whisper and whisper_service is not None:
                try:
                    alignment = whisper_service.align_marker(
                        audio_path=dialogue_audio_path,
                        marker_word_index=marker_word_index,
                        line_text=line_text,
                        anchor_text=anchor_text,
                    )
                    offset_seconds = float(alignment.get("offset_seconds", 0.0) or 0.0)
                    method = alignment.get("method") or "whisper"
                except Exception as exc:
                    alignment_error = str(exc)
                    offset_seconds = None

            if offset_seconds is None:
                if not fallback_to_ratio:
                    skipped_count += 1
                    continue
                offset_seconds = self._estimate_marker_offset_from_ratio(
                    line_text=line_text,
                    marker_word_index=marker_word_index,
                    duration=dialogue_duration,
                )
                method = "ratio"
                fallback_count += 1

            offset_seconds = max(0.0, min(float(dialogue_duration or 0.0), float(offset_seconds or 0.0)))
            previous_start = float(cue_segment.get("start_time", 0.0) or 0.0)
            next_start = self._normalize_timeline_seconds(dialogue_start + offset_seconds)
            cue_segment["start_time"] = next_start
            aligned_count += 1
            alignments.append({
                "track_id": cue_track.get("track_id"),
                "segment_id": cue_segment.get("segment_id"),
                "line_id": line_id,
                "previous_start_time": previous_start,
                "start_time": next_start,
                "offset_seconds": self._normalize_timeline_seconds(offset_seconds),
                "method": method,
                "fallback": method == "ratio",
                "error": alignment_error,
            })

        if aligned_count:
            for track in tracks:
                track["segments"].sort(key=lambda item: float(item.get("start_time", 0.0) or 0.0))
            project["total_duration"] = self._calculate_total_duration(tracks)
            project_data["updated_at"] = time.time()
            project["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
            self._save_project_to_file(project_id)

        return {
            "project_id": project_id,
            "aligned_count": aligned_count,
            "skipped_count": skipped_count,
            "fallback_count": fallback_count,
            "alignments": alignments,
            "message": (
                f"Aligned {aligned_count} sound cue{'s' if aligned_count != 1 else ''}"
                f" ({fallback_count} fallback{'s' if fallback_count != 1 else ''})."
            ),
        }

    def get_segment_waveform(
        self,
        project_id: str,
        track_id: str,
        segment_id: str,
        bars: int = 64,
    ) -> Dict[str, Any]:
        if project_id not in self.active_projects:
            if not self._load_project_from_file(project_id):
                raise ValidationError(f"Timeline project not found: {project_id}")

        project = self.active_projects[project_id]["project"]
        track = self._find_track(project, track_id)
        if not track:
            raise ValidationError(f"Track not found: {track_id}")

        segment = self._find_segment(track, segment_id)
        if not segment:
            raise ValidationError(f"Segment not found: {segment_id}")

        audio_filename = segment.get("audio_filename")
        audio_path = self.resolve_project_audio_path(project_id, audio_filename)
        if not audio_path or not audio_path.exists():
            raise ValidationError("Generate audio for this segment before requesting a waveform preview")

        bar_count = max(16, min(int(bars or 64), 256))
        with open(audio_path, "rb") as audio_handle:
            audio = AudioSegment.from_file(audio_handle).set_channels(1)
        samples = audio.get_array_of_samples()
        if not samples:
            peaks = [0.0] * bar_count
        else:
            max_possible = float(1 << (8 * audio.sample_width - 1))
            chunk_size = max(1, len(samples) // bar_count)
            peaks = []
            for index in range(bar_count):
                start = index * chunk_size
                end = len(samples) if index == bar_count - 1 else min(len(samples), start + chunk_size)
                chunk = samples[start:end]
                if not chunk:
                    peaks.append(0.0)
                    continue
                chunk_peak = max(abs(sample) for sample in chunk)
                peaks.append(round(min(1.0, chunk_peak / max_possible), 4))

        return {
            "project_id": project_id,
            "track_id": track_id,
            "segment_id": segment_id,
            "audio_filename": audio_filename,
            "duration_ms": len(audio),
            "bar_count": bar_count,
            "peaks": peaks,
        }

    def _get_segment_duration_seconds(
        self,
        version: Optional[Dict[str, Any]],
        resolved_audio_path: Optional[Path],
        fallback: float = 2.0,
    ) -> float:
        if version:
            for key in ("duration", "duration_seconds"):
                raw_duration = version.get(key)
                try:
                    if raw_duration is not None and float(raw_duration) > 0:
                        return float(raw_duration)
                except (TypeError, ValueError):
                    pass

        if resolved_audio_path and resolved_audio_path.exists():
            try:
                with closing(wave.open(str(resolved_audio_path), "rb")) as wav_file:
                    frame_rate = wav_file.getframerate()
                    if frame_rate > 0:
                        return wav_file.getnframes() / float(frame_rate)
            except (wave.Error, OSError):
                pass

        return fallback

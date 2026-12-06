"""Deterministic still-image motion and MP4 timeline export."""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import textwrap
import time
import uuid
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

from ..core.app_paths import OUTPUT_DIR, VIDEO_ASSETS_DIR, VISUAL_ASSETS_DIR, VISUAL_IMPORTS_DIR
from ..core.audio_mixing import mix_audio_files_at_positions
from ..core.path_security import clean_filename, safe_child_path
from ..core.timeline_export import collect_timeline_export_placements
from ..exceptions import ValidationError


VISUAL_MOTION_PRESETS = {
    "static",
    "push_in",
    "pull_out",
    "pan_left",
    "pan_right",
    "drift_up",
    "drift_down",
}


class TimelineVideoExportService:
    """Render visual timeline clips over the existing authoritative audio mix."""

    def __init__(
        self,
        output_dir: Path | str = OUTPUT_DIR,
        ffmpeg_binary: str = "ffmpeg",
        ffprobe_binary: str = "ffprobe",
    ):
        self.output_dir = Path(output_dir)
        self.ffmpeg_binary = ffmpeg_binary
        self.ffprobe_binary = ffprobe_binary

    @staticmethod
    def _enum_value(value: Any) -> str:
        return str(getattr(value, "value", value) or "").strip().lower()

    @staticmethod
    def _bounded_float(value: Any, default: float, minimum: float, maximum: float) -> float:
        try:
            normalized = float(value)
        except (TypeError, ValueError):
            normalized = default
        if not math.isfinite(normalized):
            normalized = default
        return max(minimum, min(maximum, normalized))

    @staticmethod
    def _is_visual_track(track: Dict[str, Any]) -> bool:
        if TimelineVideoExportService._enum_value(track.get("track_type")) == "visual":
            return True
        return any(
            TimelineVideoExportService._enum_value(segment.get("segment_type")) == "visual"
            for segment in track.get("segments") or []
        )

    @staticmethod
    def _is_text_overlay_track(track: Dict[str, Any]) -> bool:
        track_type = TimelineVideoExportService._enum_value(track.get("track_type"))
        if track_type in {"title", "caption"}:
            return True
        return any(
            TimelineVideoExportService._enum_value(segment.get("segment_type")) in {"title", "caption"}
            for segment in track.get("segments") or []
        )

    @staticmethod
    def _active_tracks(tracks: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
        candidates = [track for track in tracks if not track.get("muted")]
        solo = [track for track in candidates if track.get("solo")]
        return solo or candidates

    @staticmethod
    def _resolve_visual_path(filename: str, media_type: str = "image") -> Path:
        raw_name = Path(str(filename or "").strip()).name
        if not raw_name:
            raise ValidationError("A visual clip is missing its source filename.")
        safe_name = clean_filename(raw_name)
        roots = (
            (VIDEO_ASSETS_DIR.resolve(),)
            if str(media_type or "image").lower() == "video"
            else (VISUAL_ASSETS_DIR.resolve(), VISUAL_IMPORTS_DIR.resolve())
        )
        for root in roots:
            candidate = (root / safe_name).resolve()
            if candidate.parent == root and candidate.is_file():
                return candidate
        raise ValidationError(f"Visual asset was not found: {safe_name}")

    def collect_visual_clips(self, project: Dict[str, Any]) -> List[Dict[str, Any]]:
        visual_tracks = [track for track in project.get("tracks") or [] if self._is_visual_track(track)]
        clips: List[Dict[str, Any]] = []
        for track_index, track in enumerate(self._active_tracks(visual_tracks)):
            for segment_index, segment in enumerate(track.get("segments") or []):
                if self._enum_value(segment.get("segment_type") or track.get("track_type")) != "visual":
                    continue
                duration = max(0.1, float(segment.get("duration", 0.0) or 0.0))
                start_time = max(0.0, float(segment.get("start_time", 0.0) or 0.0))
                motion = self._enum_value(segment.get("visual_motion") or "static")
                if motion not in VISUAL_MOTION_PRESETS:
                    motion = "static"
                media_type = self._enum_value(segment.get("visual_media_type") or "image")
                if media_type not in {"image", "video"}:
                    media_type = "image"
                clips.append(
                    {
                        "track_id": str(track.get("track_id") or ""),
                        "segment_id": str(segment.get("segment_id") or ""),
                        "track_index": track_index,
                        "segment_index": segment_index,
                        "filename": Path(str(segment.get("visual_filename") or "")).name,
                        "path": self._resolve_visual_path(
                            str(segment.get("visual_filename") or ""),
                            media_type,
                        ),
                        "media_type": media_type,
                        "start_time": start_time,
                        "duration": duration,
                        "motion": motion,
                        "fit": "contain" if self._enum_value(segment.get("visual_fit") or "cover") == "contain" else "cover",
                        "scale": self._bounded_float(segment.get("visual_scale"), 1.0, 1.0, 3.0),
                        "position_x": self._bounded_float(segment.get("visual_position_x"), 0.5, 0.0, 1.0),
                        "position_y": self._bounded_float(segment.get("visual_position_y"), 0.5, 0.0, 1.0),
                        "transition": self._enum_value(segment.get("visual_transition") or "crossfade"),
                        "fade_seconds": max(0.0, min(2.0, float(segment.get("visual_fade_seconds", 0.35) or 0.0))),
                        "prompt": str(segment.get("text") or ""),
                        "provenance": dict(segment.get("visual_provenance") or {}),
                    }
                )
        clips.sort(key=lambda clip: (clip["start_time"], clip["track_index"], clip["segment_index"]))
        return clips

    def collect_text_overlays(self, project: Dict[str, Any]) -> List[Dict[str, Any]]:
        overlay_tracks = [
            track for track in project.get("tracks") or []
            if self._is_text_overlay_track(track)
        ]
        overlays: List[Dict[str, Any]] = []
        for track_index, track in enumerate(self._active_tracks(overlay_tracks)):
            for segment_index, segment in enumerate(track.get("segments") or []):
                kind = self._enum_value(segment.get("segment_type") or track.get("track_type"))
                if kind not in {"title", "caption"}:
                    continue
                text = str(segment.get("text") or "").strip()
                if not text:
                    continue
                overlays.append({
                    "track_id": str(track.get("track_id") or ""),
                    "segment_id": str(segment.get("segment_id") or ""),
                    "track_index": track_index,
                    "segment_index": segment_index,
                    "kind": kind,
                    "text": text,
                    "start_time": max(0.0, float(segment.get("start_time", 0.0) or 0.0)),
                    "duration": max(0.1, float(segment.get("duration", 0.0) or 0.0)),
                    "position": self._enum_value(segment.get("text_overlay_position") or ("center" if kind == "title" else "bottom")),
                    "alignment": self._enum_value(segment.get("text_overlay_alignment") or "center"),
                    "font_size": int(self._bounded_float(segment.get("text_overlay_font_size"), 72 if kind == "title" else 44, 16, 160)),
                    "text_color": str(segment.get("text_overlay_text_color") or "#FFFFFF").upper(),
                    "background_color": str(segment.get("text_overlay_background_color") or "#000000").upper(),
                    "background_opacity": self._bounded_float(segment.get("text_overlay_background_opacity"), 0.45 if kind == "title" else 0.65, 0, 1),
                    "source_segment_id": str(segment.get("text_overlay_source_segment_id") or ""),
                })
        overlays.sort(key=lambda overlay: (overlay["start_time"], overlay["track_index"], overlay["segment_index"]))
        return overlays

    @staticmethod
    def _escape_filter_path(path: Path) -> str:
        return path.resolve().as_posix().replace("\\", "/").replace(":", r"\:").replace("'", r"\'")

    @staticmethod
    def _resolve_overlay_font() -> Optional[Path]:
        windows_root = Path(os.environ.get("WINDIR", "C:/Windows"))
        candidates = (
            windows_root / "Fonts" / "arial.ttf",
            windows_root / "Fonts" / "segoeui.ttf",
            Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
            Path("/usr/share/fonts/dejavu/DejaVuSans.ttf"),
        )
        return next((path for path in candidates if path.is_file()), None)

    def _prepare_text_overlay_files(
        self,
        overlays: List[Dict[str, Any]],
        *,
        width: int,
        height: int,
    ) -> List[Path]:
        prepared: List[Path] = []
        self.output_dir.mkdir(parents=True, exist_ok=True)
        for overlay in overlays:
            scaled_font_size = max(14, int(round(float(overlay["font_size"]) * height / 1080)))
            overlay["render_font_size"] = scaled_font_size
            max_characters = max(12, int((width * 0.86) / max(1.0, scaled_font_size * 0.56)))
            wrapped_lines: List[str] = []
            for paragraph in str(overlay["text"]).replace("\r", "").split("\n"):
                if not paragraph.strip():
                    wrapped_lines.append("")
                    continue
                wrapped_lines.extend(textwrap.wrap(
                    paragraph.strip(),
                    width=max_characters,
                    break_long_words=False,
                    break_on_hyphens=False,
                ) or [paragraph.strip()])
            text_path = self.output_dir / f".video-overlay-{uuid.uuid4().hex}.txt"
            text_path.write_text("\n".join(wrapped_lines), encoding="utf-8")
            overlay["text_path"] = text_path
            prepared.append(text_path)
        return prepared

    def _text_overlay_filter(self, overlay: Dict[str, Any], width: int, height: int) -> str:
        margin_x = max(24, int(round(width * 0.04)))
        margin_y = max(24, int(round(height * 0.05)))
        alignment = str(overlay.get("alignment") or "center")
        position = str(overlay.get("position") or "bottom")
        x = str(margin_x) if alignment == "left" else f"w-text_w-{margin_x}" if alignment == "right" else "(w-text_w)/2"
        y = str(margin_y) if position == "top" else f"h-text_h-{margin_y}" if position == "bottom" else "(h-text_h)/2"
        font_size = max(14, int(overlay.get("render_font_size") or overlay.get("font_size") or 44))
        font_path = self._resolve_overlay_font()
        font = f"fontfile='{self._escape_filter_path(font_path)}'" if font_path else "font='Sans'"
        text_path = Path(overlay["text_path"])
        text_color = str(overlay.get("text_color") or "#FFFFFF").lstrip("#")
        box_color = str(overlay.get("background_color") or "#000000").lstrip("#")
        opacity = self._bounded_float(overlay.get("background_opacity"), 0.65, 0, 1)
        start = float(overlay["start_time"])
        end = start + float(overlay["duration"])
        return (
            f"drawtext={font}:textfile='{self._escape_filter_path(text_path)}':reload=0:"
            f"fontcolor=0x{text_color}:fontsize={font_size}:line_spacing={max(2, font_size // 6)}:"
            f"x='{x}':y='{y}':box=1:boxcolor=0x{box_color}@{opacity:.3f}:"
            f"boxborderw={max(6, font_size // 3)}:enable='between(t,{start:.3f},{end:.3f})'"
        )

    @staticmethod
    def _framing_filter(clip: Dict[str, Any], width: int, height: int) -> str:
        """Build one bounded framing transform shared by stills and videos."""
        fit = str(clip.get("fit") or "cover")
        scale = TimelineVideoExportService._bounded_float(clip.get("scale"), 1.0, 1.0, 3.0)
        position_x = TimelineVideoExportService._bounded_float(clip.get("position_x"), 0.5, 0.0, 1.0)
        position_y = TimelineVideoExportService._bounded_float(clip.get("position_y"), 0.5, 0.0, 1.0)
        background = "0x0b1020"
        if fit == "contain":
            filters = (
                f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
                f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color={background}"
            )
            if scale <= 1.000001:
                return filters
            return (
                f"{filters},scale='trunc(iw*{scale:.4f}/2)*2':'trunc(ih*{scale:.4f}/2)*2',"
                f"crop={width}:{height}:x='(iw-{width})*{position_x:.4f}':y='(ih-{height})*{position_y:.4f}'"
            )
        return (
            f"scale='trunc({width}*{scale:.4f}/2)*2':'trunc({height}*{scale:.4f}/2)*2':"
            f"force_original_aspect_ratio=increase,"
            f"crop={width}:{height}:x='(iw-{width})*{position_x:.4f}':y='(ih-{height})*{position_y:.4f}'"
        )

    @staticmethod
    def _frame_span(clip: Dict[str, Any], fps: int) -> tuple[int, int, int]:
        start_time = max(0.0, float(clip.get("start_time", 0.0) or 0.0))
        duration = max(0.1, float(clip.get("duration", 0.0) or 0.0))
        start_frame = max(0, int(round(start_time * fps)))
        end_frame = max(start_frame + 1, int(round((start_time + duration) * fps)))
        return start_frame, end_frame, end_frame - start_frame

    @staticmethod
    def _transition_filter(
        clip: Dict[str, Any],
        duration: float,
        *,
        fade_in: bool = True,
        fade_out: bool = True,
    ) -> str:
        transition = str(clip.get("transition") or "crossfade")
        fade = min(float(clip.get("fade_seconds", 0.35) or 0.0), duration / 2.0)
        if transition == "cut" or fade <= 0.0 or (not fade_in and not fade_out):
            return ",format=rgba"
        fade_out_start = max(0.0, duration - fade)
        if transition in {"fade_black", "fade_white"}:
            color = "black" if transition == "fade_black" else "white"
            parts: List[str] = []
            if fade_in:
                parts.append(f"fade=t=in:st=0:d={fade:.3f}:color={color}")
            if fade_out:
                parts.append(f"fade=t=out:st={fade_out_start:.3f}:d={fade:.3f}:color={color}")
            parts.append("format=rgba")
            return "," + ",".join(parts)
        parts = ["format=rgba"]
        if fade_in:
            parts.append(f"fade=t=in:st=0:d={fade:.3f}:alpha=1")
        if fade_out:
            parts.append(f"fade=t=out:st={fade_out_start:.3f}:d={fade:.3f}:alpha=1")
        return "," + ",".join(parts)

    @staticmethod
    def _motion_filter(
        clip: Dict[str, Any],
        width: int,
        height: int,
        fps: int,
        *,
        fade_in: bool = True,
        fade_out: bool = True,
    ) -> str:
        start_frame, _, frames = TimelineVideoExportService._frame_span(clip, fps)
        aligned_duration = frames / float(fps)
        framing = TimelineVideoExportService._framing_filter(clip, width, height)

        motion = str(clip.get("motion") or "static")
        progress = f"on/{max(1, frames - 1)}"
        if motion == "push_in":
            animated = f"zoompan=z='1+0.10*{progress}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={fps}"
        elif motion == "pull_out":
            animated = f"zoompan=z='1.10-0.10*{progress}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={fps}"
        elif motion == "pan_left":
            animated = f"zoompan=z=1.08:x='(iw-iw/zoom)*(1-{progress})':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={fps}"
        elif motion == "pan_right":
            animated = f"zoompan=z=1.08:x='(iw-iw/zoom)*{progress}':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={fps}"
        elif motion == "drift_up":
            animated = f"zoompan=z=1.08:x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*(1-{progress})':d={frames}:s={width}x{height}:fps={fps}"
        elif motion == "drift_down":
            animated = f"zoompan=z=1.08:x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*{progress}':d={frames}:s={width}x{height}:fps={fps}"
        else:
            animated = f"fps={fps},trim=end_frame={frames}"

        transition_filter = TimelineVideoExportService._transition_filter(
            clip,
            aligned_duration,
            fade_in=fade_in,
            fade_out=fade_out,
        )
        return f"{framing},{animated},setpts=N/({fps}*TB){transition_filter},setpts=(N+{start_frame})/({fps}*TB)"

    @staticmethod
    def _video_filter(
        clip: Dict[str, Any],
        width: int,
        height: int,
        fps: int,
        *,
        fade_in: bool = True,
        fade_out: bool = True,
    ) -> str:
        start_frame, _, frames = TimelineVideoExportService._frame_span(clip, fps)
        aligned_duration = frames / float(fps)
        framing = TimelineVideoExportService._framing_filter(clip, width, height)
        transition_filter = TimelineVideoExportService._transition_filter(
            clip,
            aligned_duration,
            fade_in=fade_in,
            fade_out=fade_out,
        )
        return (
            f"setpts=PTS-STARTPTS,{framing},fps={fps},trim=end_frame={frames},setpts=N/({fps}*TB)"
            f"{transition_filter},setpts=(N+{start_frame})/({fps}*TB)"
        )

    def _build_filter_graph(
        self,
        clips: List[Dict[str, Any]],
        overlays: Optional[List[Dict[str, Any]]] = None,
        *,
        width: int,
        height: int,
        fps: int,
        duration: float,
        background_color: str,
    ) -> tuple[str, str]:
        color = f"0x{background_color.lstrip('#')}"
        total_frames = max(1, int(round(duration * fps)))
        aligned_total_duration = max(duration, total_frames / float(fps))
        filters = [f"color=c={color}:s={width}x{height}:r={fps}:d={aligned_total_duration:.6f}[visualbase]"]
        previous = "visualbase"
        spans = [self._frame_span(clip, fps) for clip in clips]
        for index, clip in enumerate(clips):
            start_frame, end_frame, _ = spans[index]
            transition = str(clip.get("transition") or "crossfade")
            if transition == "crossfade":
                # Only alpha-fade over another active underlying clip; butt-joined cuts
                # must stay opaque so they never dip through the background canvas.
                fade_in = any(prev_s < start_frame and prev_e > start_frame for prev_s, prev_e, _ in spans[:index])
                fade_out = any(prev_s < end_frame and prev_e > end_frame for prev_s, prev_e, _ in spans[:index])
            else:
                fade_in = True
                fade_out = True
            clip_label = f"visualclip{index}"
            output_label = f"visualmix{index}"
            source_filter = (
                self._video_filter(clip, width, height, fps, fade_in=fade_in, fade_out=fade_out)
                if clip.get("media_type") == "video"
                else self._motion_filter(clip, width, height, fps, fade_in=fade_in, fade_out=fade_out)
            )
            filters.append(f"[{index}:v]{source_filter}[{clip_label}]")
            filters.append(
                f"[{previous}][{clip_label}]overlay=eof_action=pass:repeatlast=0[{output_label}]"
            )
            previous = output_label
        for index, overlay in enumerate(overlays or []):
            output_label = f"textmix{index}"
            filters.append(f"[{previous}]{self._text_overlay_filter(overlay, width, height)}[{output_label}]")
            previous = output_label
        return ";".join(filters), previous

    def _build_audio_mix(self, project_id: str, project: Dict[str, Any], duration: float) -> Optional[Path]:
        audio_tracks = [
            track for track in project.get("tracks") or []
            if not self._is_visual_track(track) and not self._is_text_overlay_track(track)
        ]
        audio_project = {**project, "tracks": audio_tracks}
        placements, _ = collect_timeline_export_placements(project_id, audio_project)
        if not placements:
            return None
        temp_audio = self.output_dir / f".video-audio-{uuid.uuid4().hex}.wav"
        mix_audio_files_at_positions(
            placements,
            str(temp_audio),
            output_format="wav",
            total_duration_ms=max(1, int(round(duration * 1000))),
            duck_overlaps=True,
            duck_amount_db=6.0,
            duck_fade_ms=120,
            normalize_segments=True,
            target_level_dbfs=-19.0,
            peak_limit_dbfs=-1.0,
            normalize_final_mix=True,
            trim_leading_silence=False,
            trim_trailing_silence=False,
            fade_in_ms=0,
            fade_out_ms=60,
            sample_rate=48000,
            bit_depth=24,
            channels=2,
        )
        return temp_audio

    def _probe_video_duration(self, path: Path) -> float:
        ffprobe_path = shutil.which(self.ffprobe_binary)
        if not ffprobe_path:
            raise ValidationError("FFprobe is not available in the Draft to Take backend.")
        completed = subprocess.run(
            [
                ffprobe_path,
                "-v", "error",
                "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1",
                str(path),
            ],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        if completed.returncode != 0:
            detail = (completed.stderr or completed.stdout or "Could not read video duration").strip()
            raise ValidationError(f"Could not inspect generated video {path.name}: {detail[-500:]}")
        try:
            duration = float((completed.stdout or "").strip())
        except (TypeError, ValueError) as exc:
            raise ValidationError(f"Could not read the duration of generated video {path.name}.") from exc
        if duration <= 0.0:
            raise ValidationError(f"Generated video {path.name} has no usable duration.")
        return duration

    def _validate_video_clip_durations(self, clips: List[Dict[str, Any]]) -> None:
        short_clips: List[str] = []
        for clip in clips:
            if clip.get("media_type") != "video":
                continue
            source_duration = self._probe_video_duration(Path(clip["path"]))
            clip["source_duration"] = round(source_duration, 3)
            assigned_duration = float(clip["duration"])
            if source_duration + 0.08 < assigned_duration:
                short_clips.append(
                    f"{clip['filename']} is {source_duration:.2f}s but its timeline shot is {assigned_duration:.2f}s"
                )
        if short_clips:
            raise ValidationError(
                "Final export will not repeat generated footage. Generate a longer quality shot, "
                "shorten the timeline shot, or split it into additional planned shots. "
                + "; ".join(short_clips)
            )

    @staticmethod
    def _validate_planned_visual_take_approvals(
        project: Dict[str, Any],
        clips: List[Dict[str, Any]],
    ) -> None:
        """Require each Production Studio shot clip to use its exact approved take."""
        studio = project.get("production_studio") or {}
        shots_by_id = {
            str(shot.get("shot_id") or ""): shot
            for shot in studio.get("shots") or []
            if str(shot.get("shot_id") or "")
        }
        takes_by_id = {
            str(take.get("take_id") or ""): take
            for take in studio.get("visual_takes") or []
            if str(take.get("take_id") or "")
        }
        failures: List[str] = []

        for clip in clips:
            provenance = clip.get("provenance") or {}
            shot_id = str(provenance.get("production_studio_shot_id") or "").strip()
            if not shot_id:
                continue
            segment_label = str(clip.get("segment_id") or shot_id)
            shot = shots_by_id.get(shot_id)
            if shot is None:
                failures.append(f"{segment_label} references missing shot {shot_id}")
                continue
            approved_take_id = str(shot.get("approved_take_id") or "").strip()
            if not approved_take_id:
                failures.append(f"{segment_label} has no approved storyboard take")
                continue
            approved_take = takes_by_id.get(approved_take_id)
            if approved_take is None or str(approved_take.get("shot_id") or "") != shot_id:
                failures.append(f"{segment_label} references missing approved take {approved_take_id}")
                continue
            if TimelineVideoExportService._enum_value(approved_take.get("review_state")) != "approved":
                failures.append(f"{segment_label} take {approved_take_id} is not approved")
                continue
            clip_take_id = str(provenance.get("production_studio_take_id") or "").strip()
            approved_filename = Path(str(approved_take.get("asset_filename") or "")).name
            if clip_take_id != approved_take_id or str(clip.get("filename") or "") != approved_filename:
                failures.append(f"{segment_label} is not using approved take {approved_take_id}")

        if failures:
            raise ValidationError(
                "Final export is blocked until every planned visual shot uses its approved take. "
                + "; ".join(failures)
            )

    def export(self, project_id: str, project: Dict[str, Any], request: Dict[str, Any]) -> Dict[str, Any]:
        started_at = time.perf_counter()
        ffmpeg_path = shutil.which(self.ffmpeg_binary)
        if not ffmpeg_path:
            raise ValidationError("FFmpeg is not available in the Draft to Take backend.")

        clips = self.collect_visual_clips(project)
        overlays = self.collect_text_overlays(project)
        if not clips:
            raise ValidationError("Add at least one image or video to a visual timeline track before exporting.")
        self._validate_planned_visual_take_approvals(project, clips)
        self._validate_video_clip_durations(clips)

        width = max(640, min(3840, int(request.get("width") or 1920))) // 2 * 2
        height = max(360, min(2160, int(request.get("height") or 1080))) // 2 * 2
        fps = max(24, min(60, int(request.get("fps") or 30)))
        duration = max(
            float(project.get("total_duration", 0.0) or 0.0),
            max(clip["start_time"] + clip["duration"] for clip in clips),
            max((overlay["start_time"] + overlay["duration"] for overlay in overlays), default=0.0),
        )
        if duration <= 0.0:
            raise ValidationError("The timeline has no exportable duration.")

        output_name = clean_filename(str(request.get("output_filename") or "draft-to-take-video.mp4").strip())
        if not output_name.lower().endswith(".mp4"):
            output_name = clean_filename(f"{output_name}.mp4")
        self.output_dir.mkdir(parents=True, exist_ok=True)
        output_path = safe_child_path(self.output_dir, output_name)
        audio_path: Optional[Path] = None
        overlay_text_paths: List[Path] = []

        try:
            overlay_text_paths = self._prepare_text_overlay_files(overlays, width=width, height=height)
            audio_path = self._build_audio_mix(project_id, project, duration)
            command: List[str] = [ffmpeg_path, "-hide_banner", "-loglevel", "error", "-y"]
            for clip in clips:
                if clip.get("media_type") == "video":
                    command.extend(["-i", str(clip["path"])])
                elif str(clip.get("motion") or "static") != "static":
                    command.extend(["-i", str(clip["path"])])
                else:
                    _, _, still_frames = self._frame_span(clip, fps)
                    still_input_seconds = max(float(clip["duration"]), (still_frames + 1) / float(fps))
                    command.extend([
                        "-loop", "1",
                        "-framerate", str(fps),
                        "-t", f"{still_input_seconds:.4f}",
                        "-i", str(clip["path"]),
                    ])

            audio_input_index = len(clips)
            if audio_path:
                command.extend(["-i", str(audio_path)])
            else:
                command.extend(["-f", "lavfi", "-t", f"{duration:.3f}", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"])

            filter_graph, video_label = self._build_filter_graph(
                clips,
                overlays,
                width=width,
                height=height,
                fps=fps,
                duration=duration,
                background_color=str(request.get("background_color") or "#0b1020"),
            )
            command.extend(
                [
                    "-filter_complex", filter_graph,
                    "-map", f"[{video_label}]",
                    "-map", f"{audio_input_index}:a:0",
                    "-af", f"apad=pad_dur={duration:.3f}",
                    "-t", f"{duration:.3f}",
                    "-c:v", "libx264",
                    "-preset", "medium",
                    "-crf", "20",
                    "-pix_fmt", "yuv420p",
                    "-c:a", "aac",
                    "-b:a", "192k",
                    "-movflags", "+faststart",
                    str(output_path),
                ]
            )
            completed = subprocess.run(command, capture_output=True, text=True, timeout=3600, check=False)
            if completed.returncode != 0:
                detail = (completed.stderr or completed.stdout or "FFmpeg video export failed").strip()
                raise ValidationError(f"Video export failed: {detail[-1200:]}")
            if not output_path.is_file() or output_path.stat().st_size <= 0:
                raise ValidationError("FFmpeg did not create the video output.")

            manifest = {
                "schema_version": 1,
                "project_id": project_id,
                "output_filename": output_name,
                "duration": round(duration, 3),
                "width": width,
                "height": height,
                "fps": fps,
                "visual_clips": [
                    {key: value for key, value in clip.items() if key != "path"}
                    for clip in clips
                ],
                "text_overlays": [
                    {key: value for key, value in overlay.items() if key not in {"text_path", "render_font_size"}}
                    for overlay in overlays
                ],
            }
            output_path.with_suffix(".video.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
            return {
                "output_filename": output_name,
                "output_path": str(output_path),
                "file_size": output_path.stat().st_size,
                "duration": round(duration, 3),
                "visual_clip_count": len(clips),
                "export_time_seconds": round(time.perf_counter() - started_at, 3),
                "manifest_filename": output_path.with_suffix(".video.json").name,
            }
        finally:
            if audio_path and audio_path.exists():
                audio_path.unlink(missing_ok=True)
            for text_path in overlay_text_paths:
                text_path.unlink(missing_ok=True)

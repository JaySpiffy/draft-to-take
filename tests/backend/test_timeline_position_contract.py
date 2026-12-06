import tempfile
import unittest
from contextlib import contextmanager
from pathlib import Path
from pydub import AudioSegment
from pydub.generators import Sine

import backend.api.services.timeline_service as timeline_service_module
from backend.api.core.audio_mixing import mix_audio_files_at_positions
from backend.api.models import TimelineMediaType, TimelineSegment, TimelineTrack
from backend.api.services.timeline_service import TimelineService


class FakeConversationService:
    def __init__(self, lines):
        self.lines = lines

    def get_conversation_status(self, conversation_id):
        return {
            "status": "completed",
            "lines": self.lines,
        }


class FakeDurationTTSService:
    def __init__(self, duration):
        self.duration = duration

    def generate_single_tts(self, **_kwargs):
        return {
            "success": True,
            "audio_filename": "generated.wav",
            "audio_path": "",
            "duration": self.duration,
        }


class FakeCueAlignmentService:
    def __init__(self, offset_seconds):
        self.offset_seconds = offset_seconds
        self.calls = []

    def align_marker(self, **kwargs):
        self.calls.append(kwargs)
        return {
            "offset_seconds": self.offset_seconds,
            "method": "whisper",
        }


def measure_first_audible_offset_ms(audio: AudioSegment, threshold: int = 350) -> int | None:
    samples = audio.set_channels(1).get_array_of_samples()
    for index, value in enumerate(samples):
        if abs(int(value)) >= threshold:
            return int(round((index / float(audio.frame_rate)) * 1000))
    return None


@contextmanager
def isolated_test_speaker_library(temp_path: Path):
    original_speakers_dir = timeline_service_module.SPEAKERS_DIR
    speakers_dir = temp_path / "speakers"
    speakers_dir.mkdir(parents=True, exist_ok=True)
    speaker_filename = "test_speaker.wav"
    export = AudioSegment.silent(duration=250).export(speakers_dir / speaker_filename, format="wav")
    export.close()
    timeline_service_module.SPEAKERS_DIR = speakers_dir
    try:
        yield speaker_filename
    finally:
        timeline_service_module.SPEAKERS_DIR = original_speakers_dir


class TimelinePositionContractTests(unittest.TestCase):
    def test_mix_audio_files_at_positions_respects_explicit_start_times(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            first = temp_path / "first.wav"
            second = temp_path / "second.wav"
            output = temp_path / "timeline.wav"

            first_export = AudioSegment.silent(duration=1000).export(first, format="wav")
            second_export = AudioSegment.silent(duration=1000).export(second, format="wav")
            first_export.close()
            second_export.close()

            result = mix_audio_files_at_positions(
                [
                    {"audio_path": str(first), "start_ms": 0},
                    {"audio_path": str(second), "start_ms": 700},
                ],
                str(output),
            )

            self.assertTrue(result["success"])
            self.assertEqual(result["duration_ms"], 1700)
            self.assertEqual(result["timeline"][1]["start_ms"], 700)

    def test_imported_timeline_uses_global_sequence_not_per_speaker_reset(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            first = temp_path / "first.wav"
            second = temp_path / "second.wav"

            first_export = AudioSegment.silent(duration=1000).export(first, format="wav")
            second_export = AudioSegment.silent(duration=1500).export(second, format="wav")
            first_export.close()
            second_export.close()

            lines = [
                {
                    "speaker_filename": "speaker_a.wav",
                    "text": "Line A1",
                    "versions": [
                        {
                            "audio_path": str(first),
                            "quality_score": 0.8,
                        }
                    ],
                    "best_version_index": 0,
                },
                {
                    "speaker_filename": "speaker_b.wav",
                    "text": "Line B1",
                    "versions": [
                        {
                            "audio_path": str(second),
                            "quality_score": 0.7,
                            "is_selected": True,
                        }
                    ],
                    "best_version_index": 0,
                },
                {
                    "speaker_filename": "speaker_a.wav",
                    "text": "Line A2",
                    "versions": [
                        {
                            "audio_path": str(first),
                            "quality_score": 0.9,
                            "is_selected": True,
                        }
                    ],
                    "best_version_index": 0,
                },
            ]

            service = TimelineService(conversation_service=FakeConversationService(lines))
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            created = service.create_timeline_project("Import Test", conversation_id="conversation-1")
            project = service.get_timeline_project(created["project_id"])["project"]

            speaker_a_track = next(track for track in project["tracks"] if track["speaker_filename"] == "speaker_a.wav")
            speaker_b_track = next(track for track in project["tracks"] if track["speaker_filename"] == "speaker_b.wav")

            self.assertAlmostEqual(speaker_a_track["segments"][0]["start_time"], 0.0, places=2)
            self.assertAlmostEqual(speaker_b_track["segments"][0]["start_time"], 1.0, places=2)
            self.assertAlmostEqual(speaker_a_track["segments"][1]["start_time"], 2.5, places=2)
            self.assertEqual(speaker_b_track["segments"][0]["audio_filename"], second.name)
            self.assertAlmostEqual(project["total_duration"], 3.5, places=2)

    def test_mix_audio_files_at_positions_applies_track_volume(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            tone = temp_path / "tone.wav"
            full_output = temp_path / "full.wav"
            reduced_output = temp_path / "reduced.wav"

            tone_segment = Sine(440).to_audio_segment(duration=600).apply_gain(-6)
            tone_export = tone_segment.export(tone, format="wav")
            tone_export.close()

            mix_audio_files_at_positions(
                [{"audio_path": str(tone), "start_ms": 0, "volume": 1.0}],
                str(full_output),
            )
            mix_audio_files_at_positions(
                [{"audio_path": str(tone), "start_ms": 0, "volume": 0.5}],
                str(reduced_output),
            )

            full_mix = AudioSegment.from_file(full_output, format="wav")
            reduced_mix = AudioSegment.from_file(reduced_output, format="wav")

            self.assertLess(reduced_mix.dBFS, full_mix.dBFS - 5.5)

    def test_mix_audio_files_at_positions_respects_explicit_duration_trim(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            tone = temp_path / "tone.wav"
            output = temp_path / "trimmed.wav"

            tone_segment = Sine(440).to_audio_segment(duration=1500).apply_gain(-6)
            tone_segment.export(tone, format="wav").close()

            result = mix_audio_files_at_positions(
                [{"audio_path": str(tone), "start_ms": 0, "duration_ms": 900, "volume": 1.0}],
                str(output),
                normalize_segments=False,
                normalize_final_mix=False,
                trim_leading_silence=False,
                trim_trailing_silence=False,
                fade_in_ms=0,
                fade_out_ms=0,
            )

            exported = AudioSegment.from_file(output, format="wav")

            self.assertEqual(result["duration_ms"], 900)
            self.assertEqual(result["timeline"][0]["duration_ms"], 900)
            self.assertAlmostEqual(len(exported), 900, delta=5)

    def test_mix_audio_files_at_positions_can_loop_bed_to_requested_duration(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            tone = temp_path / "ambience_seed.wav"
            output = temp_path / "looped_ambience.wav"

            tone_segment = Sine(220).to_audio_segment(duration=400).apply_gain(-12)
            tone_segment.export(tone, format="wav").close()

            result = mix_audio_files_at_positions(
                [{"audio_path": str(tone), "start_ms": 0, "duration_ms": 1200, "loop_to_duration": True, "volume": 1.0}],
                str(output),
                normalize_segments=False,
                normalize_final_mix=False,
                trim_leading_silence=False,
                trim_trailing_silence=False,
                fade_in_ms=0,
                fade_out_ms=0,
            )

            exported = AudioSegment.from_file(output, format="wav")

            self.assertEqual(result["duration_ms"], 1200)
            self.assertEqual(result["timeline"][0]["duration_ms"], 1200)
            self.assertTrue(result["normalization"]["segment_adjustments"][0]["looped_to_duration"])
            self.assertAlmostEqual(len(exported), 1200, delta=5)

    def test_mix_audio_files_at_positions_respects_source_offset_trim(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            staged = temp_path / "staged.wav"
            output = temp_path / "left-trimmed.wav"

            staged_audio = AudioSegment.silent(duration=1000) + Sine(440).to_audio_segment(duration=1000).apply_gain(-6)
            staged_audio.export(staged, format="wav").close()

            result = mix_audio_files_at_positions(
                [{
                    "audio_path": str(staged),
                    "start_ms": 0,
                    "source_offset_ms": 500,
                    "duration_ms": 1500,
                    "volume": 1.0,
                }],
                str(output),
                normalize_segments=False,
                normalize_final_mix=False,
                trim_leading_silence=False,
                trim_trailing_silence=False,
                fade_in_ms=0,
                fade_out_ms=0,
            )

            exported = AudioSegment.from_file(output, format="wav")
            first_audible_offset_ms = measure_first_audible_offset_ms(exported)

            self.assertEqual(result["timeline"][0]["source_offset_ms"], 500)
            self.assertEqual(result["duration_ms"], 1500)
            self.assertEqual(result["timeline"][0]["duration_ms"], 1500)
            self.assertIsNotNone(first_audible_offset_ms)
            self.assertAlmostEqual(first_audible_offset_ms, 500, delta=25)

    def test_update_track_volume_persists_value(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            service = TimelineService()
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            project_id = "project-volume"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Volume Test",
                    "description": None,
                    "conversation_id": None,
                    "tracks": [
                        {
                            "track_id": "track-1",
                            "track_name": "Lead",
                            "speaker_filename": "Pr.D.Trump.wav",
                            "segments": [],
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        }
                    ],
                    "total_duration": 0.0,
                    "created_at": "2026-04-03 00:00:00",
                    "updated_at": "2026-04-03 00:00:00",
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            result = service.update_track_volume(project_id, "track-1", 0.65)

            self.assertAlmostEqual(result["volume"], 0.65, places=3)
            project = service.get_timeline_project(project_id)["project"]
            self.assertAlmostEqual(project["tracks"][0]["volume"], 0.65, places=3)
            self.assertTrue((service.timeline_dir / f"{project_id}.json").exists())

    def test_segment_emotion_provenance_round_trips(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            service = TimelineService()
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            created = service.create_timeline_project("Emotion Provenance Test")
            project_id = created["project_id"]
            with isolated_test_speaker_library(temp_path) as speaker_filename:
                track = service.add_track_to_project(project_id, "Test Speaker", speaker_filename)
                segment = service.add_segment_to_track(
                    project_id,
                    track["track_id"],
                    "Blackmere Road ended without warning.",
                    0.0,
                    4.0,
                    emotion_control_method="from_vectors",
                    emotion_vectors=[0, 0, 0, 0.24, 0, 0.16, 0, 0.08],
                    emotion_weight=1.0,
                    script_canvas_emotion_source="inline",
                    script_canvas_emotion_label="fear",
                    script_canvas_emotion_auto_detected=False,
                )

            project = service.get_timeline_project(project_id)["project"]
            persisted_segment = project["tracks"][0]["segments"][0]
            self.assertEqual(segment["segment_id"], persisted_segment["segment_id"])
            self.assertEqual(persisted_segment["script_canvas_emotion_source"], "inline")
            self.assertEqual(persisted_segment["script_canvas_emotion_label"], "fear")
            self.assertFalse(persisted_segment["script_canvas_emotion_auto_detected"])
            self.assertAlmostEqual(persisted_segment["emotion_weight"], 1.0, places=3)

            service.update_segment_properties(
                project_id,
                track["track_id"],
                segment["segment_id"],
                {
                    "emotion_vectors": [0.1, 0.2, 0, 0, 0, 0, 0, 0],
                    "script_canvas_emotion_source": "manual",
                    "script_canvas_emotion_label": None,
                    "script_canvas_emotion_auto_detected": False,
                },
            )

            updated = service.get_timeline_project(project_id)["project"]["tracks"][0]["segments"][0]
            self.assertEqual(updated["script_canvas_emotion_source"], "manual")
            self.assertIsNone(updated["script_canvas_emotion_label"])
            self.assertFalse(updated["script_canvas_emotion_auto_detected"])
            self.assertEqual(updated["emotion_vectors"], [0.1, 0.2, 0, 0, 0, 0, 0, 0])

    def test_segment_property_duration_update_recalculates_project_duration(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            service = TimelineService()
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            created = service.create_timeline_project("Duration Update Test")
            project_id = created["project_id"]
            with isolated_test_speaker_library(temp_path) as speaker_filename:
                track = service.add_track_to_project(project_id, "Narrator", speaker_filename)
                segment = service.add_segment_to_track(
                    project_id,
                    track["track_id"],
                    "Extended bed placeholder.",
                    0.0,
                    19.0,
                )

            project = service.get_timeline_project(project_id)["project"]
            self.assertAlmostEqual(project["total_duration"], 19.0, places=3)

            service.update_segment_properties(
                project_id,
                track["track_id"],
                segment["segment_id"],
                {"duration": 21.0},
            )

            updated_project = service.get_timeline_project(project_id)["project"]
            self.assertAlmostEqual(updated_project["total_duration"], 21.0, places=3)

    def test_bulk_update_track_segment_timings_resequences_track_atomically(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            service = TimelineService()
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            created = service.create_timeline_project("Bulk Timing Test")
            project_id = created["project_id"]
            with isolated_test_speaker_library(temp_path) as speaker_filename:
                track = service.add_track_to_project(project_id, "Test Speaker", speaker_filename)
            track_id = track["track_id"]

            first = service.add_segment_to_track(project_id, track_id, "Line one", 0.0, 2.30)
            second = service.add_segment_to_track(project_id, track_id, "Line two", 2.30, 3.40)
            third = service.add_segment_to_track(project_id, track_id, "Line three", 5.70, 2.60)

            result = service.bulk_update_track_segment_timings(
                project_id,
                track_id,
                [
                    {"segment_id": first["segment_id"], "start_time": 0.0},
                    {"segment_id": second["segment_id"], "start_time": 2.75},
                    {"segment_id": third["segment_id"], "start_time": 6.16},
                ],
            )

            self.assertEqual(result["track_id"], track_id)
            project = service.get_timeline_project(project_id)["project"]
            persisted_track = next(track for track in project["tracks"] if track["track_id"] == track_id)
            persisted_segments = persisted_track["segments"]

            self.assertAlmostEqual(persisted_segments[0]["start_time"], 0.0, places=2)
            self.assertAlmostEqual(persisted_segments[1]["start_time"], 2.75, places=2)
            self.assertAlmostEqual(persisted_segments[2]["start_time"], 6.16, places=2)
            self.assertAlmostEqual(
                persisted_track["segments"][1]["start_time"] - persisted_track["segments"][0]["start_time"],
                2.75,
                places=2,
            )

    def test_add_segment_allows_back_to_back_boundaries_after_rounding(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            service = TimelineService()
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            created = service.create_timeline_project("Boundary Precision Test")
            project_id = created["project_id"]
            with isolated_test_speaker_library(temp_path) as speaker_filename:
                track = service.add_track_to_project(project_id, "Test Speaker", speaker_filename)
            track_id = track["track_id"]

            first = service.add_segment_to_track(project_id, track_id, "Line one", 8.3, 2.3)
            second = service.add_segment_to_track(project_id, track_id, "Line two", 10.6, 4.2)

            project = service.get_timeline_project(project_id)["project"]
            persisted_track = next(candidate for candidate in project["tracks"] if candidate["track_id"] == track_id)

            self.assertEqual(first["segment_id"], persisted_track["segments"][0]["segment_id"])
            self.assertEqual(second["segment_id"], persisted_track["segments"][1]["segment_id"])
            self.assertAlmostEqual(persisted_track["segments"][0]["start_time"], 8.3, places=3)
            self.assertAlmostEqual(persisted_track["segments"][1]["start_time"], 10.6, places=3)

    def test_generated_longer_segment_ripple_shifts_later_project_segments(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            service = TimelineService(tts_service=FakeDurationTTSService(duration=4.25))
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            project_id = "project-ripple"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Ripple Test",
                    "description": None,
                    "conversation_id": None,
                    "tracks": [
                        {
                            "track_id": "track-a",
                            "track_name": "Speaker A",
                            "speaker_filename": "speaker_a.wav",
                            "segments": [
                                {
                                    "segment_id": "segment-a1",
                                    "text": "This regenerated line gets much longer",
                                    "speaker_filename": "speaker_a.wav",
                                    "start_time": 0.0,
                                    "duration": 2.0,
                                    "audio_filename": "old.wav",
                                    "emotion_control_method": "from_speaker",
                                },
                                {
                                    "segment_id": "segment-a2",
                                    "text": "Later same track line",
                                    "speaker_filename": "speaker_a.wav",
                                    "start_time": 3.5,
                                    "duration": 1.0,
                                    "audio_filename": None,
                                    "emotion_control_method": "from_speaker",
                                },
                            ],
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        },
                        {
                            "track_id": "track-b",
                            "track_name": "Speaker B",
                            "speaker_filename": "speaker_b.wav",
                            "segments": [
                                {
                                    "segment_id": "segment-b1",
                                    "text": "The next speaker should move too",
                                    "speaker_filename": "speaker_b.wav",
                                    "start_time": 2.1,
                                    "duration": 1.0,
                                    "audio_filename": None,
                                    "emotion_control_method": "from_speaker",
                                }
                            ],
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        },
                    ],
                    "total_duration": 4.5,
                    "created_at": "2026-04-28 00:00:00",
                    "updated_at": "2026-04-28 00:00:00",
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            result = service.generate_segment_audio(project_id, "track-a", "segment-a1")
            project = service.get_timeline_project(project_id)["project"]
            track_a = next(track for track in project["tracks"] if track["track_id"] == "track-a")
            track_b = next(track for track in project["tracks"] if track["track_id"] == "track-b")
            segment_a1 = next(segment for segment in track_a["segments"] if segment["segment_id"] == "segment-a1")
            segment_a2 = next(segment for segment in track_a["segments"] if segment["segment_id"] == "segment-a2")
            segment_b1 = track_b["segments"][0]

            self.assertAlmostEqual(result["duration"], 4.25, places=3)
            self.assertEqual(result["details"]["ripple_shifted_segment_count"], 2)
            self.assertAlmostEqual(result["details"]["ripple_shift_seconds"], 2.25, places=3)
            self.assertAlmostEqual(segment_a1["duration"], 4.25, places=3)
            self.assertAlmostEqual(segment_b1["start_time"], 4.35, places=3)
            self.assertAlmostEqual(segment_a2["start_time"], 5.75, places=3)
            self.assertAlmostEqual(project["total_duration"], 6.75, places=3)

    def test_dialogue_ripple_leaves_overlay_sound_cues_anchored(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            service = TimelineService(tts_service=FakeDurationTTSService(duration=4.25))
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            project_id = "project-ripple-overlays"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Ripple Overlay Test",
                    "description": None,
                    "conversation_id": None,
                    "tracks": [
                        {
                            "track_id": "dialogue-track",
                            "track_name": "Speaker A",
                            "track_type": "dialogue",
                            "speaker_filename": "speaker_a.wav",
                            "segments": [
                                {
                                    "segment_id": "dialogue-1",
                                    "text": "This generated line grows",
                                    "speaker_filename": "speaker_a.wav",
                                    "segment_type": "dialogue",
                                    "start_time": 0.0,
                                    "duration": 2.0,
                                    "audio_filename": "old.wav",
                                    "emotion_control_method": "from_speaker",
                                },
                                {
                                    "segment_id": "dialogue-2",
                                    "text": "The later dialogue should move",
                                    "speaker_filename": "speaker_a.wav",
                                    "segment_type": "dialogue",
                                    "start_time": 2.2,
                                    "duration": 1.0,
                                    "audio_filename": None,
                                    "emotion_control_method": "from_speaker",
                                },
                            ],
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        },
                        {
                            "track_id": "sfx-track",
                            "track_name": "SFX",
                            "track_type": "sfx",
                            "speaker_filename": "",
                            "segments": [
                                {
                                    "segment_id": "sfx-1",
                                    "text": "door scrape under the first line",
                                    "speaker_filename": "",
                                    "segment_type": "sfx",
                                    "start_time": 1.0,
                                    "duration": 1.5,
                                    "audio_filename": None,
                                    "asset_filename": None,
                                }
                            ],
                            "volume": 0.55,
                            "muted": False,
                            "solo": False,
                        },
                    ],
                    "total_duration": 3.2,
                    "created_at": "2026-04-29 00:00:00",
                    "updated_at": "2026-04-29 00:00:00",
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            result = service.generate_segment_audio(project_id, "dialogue-track", "dialogue-1")
            project = service.get_timeline_project(project_id)["project"]
            dialogue_track = next(track for track in project["tracks"] if track["track_id"] == "dialogue-track")
            sfx_track = next(track for track in project["tracks"] if track["track_id"] == "sfx-track")

            self.assertAlmostEqual(result["duration"], 4.25, places=3)
            self.assertEqual(result["details"]["ripple_shifted_segment_count"], 1)
            self.assertAlmostEqual(dialogue_track["segments"][1]["start_time"], 4.45, places=3)
            self.assertAlmostEqual(sfx_track["segments"][0]["start_time"], 1.0, places=3)

    def test_dialogue_ripple_handles_pydantic_enum_payloads(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            service = TimelineService(tts_service=FakeDurationTTSService(duration=4.25))
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            dialogue_track = TimelineTrack(
                track_id="dialogue-track",
                track_name="Speaker A",
                track_type=TimelineMediaType.DIALOGUE,
                speaker_filename="speaker_a.wav",
                segments=[
                    TimelineSegment(
                        segment_id="dialogue-1",
                        text="This generated line grows",
                        speaker_filename="speaker_a.wav",
                        segment_type=TimelineMediaType.DIALOGUE,
                        start_time=0.0,
                        duration=2.0,
                        audio_filename="old.wav",
                    ),
                    TimelineSegment(
                        segment_id="dialogue-2",
                        text="The later dialogue should move",
                        speaker_filename="speaker_a.wav",
                        segment_type=TimelineMediaType.DIALOGUE,
                        start_time=2.2,
                        duration=1.0,
                    ),
                ],
            ).model_dump()
            sfx_track = TimelineTrack(
                track_id="sfx-track",
                track_name="SFX",
                track_type=TimelineMediaType.SFX,
                speaker_filename="",
                segments=[
                    TimelineSegment(
                        segment_id="sfx-1",
                        text="door scrape under the first line",
                        speaker_filename="",
                        segment_type=TimelineMediaType.SFX,
                        asset_category=TimelineMediaType.SFX,
                        start_time=1.0,
                        duration=1.5,
                    )
                ],
                volume=0.55,
            ).model_dump()

            project_id = "project-enum-ripple"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Enum Ripple Test",
                    "description": None,
                    "conversation_id": None,
                    "tracks": [dialogue_track, sfx_track],
                    "total_duration": 3.2,
                    "created_at": "2026-05-02 00:00:00",
                    "updated_at": "2026-05-02 00:00:00",
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            result = service.generate_segment_audio(project_id, "dialogue-track", "dialogue-1")
            project = service.get_timeline_project(project_id)["project"]
            dialogue_track = next(track for track in project["tracks"] if track["track_id"] == "dialogue-track")
            sfx_track = next(track for track in project["tracks"] if track["track_id"] == "sfx-track")

            self.assertEqual(result["details"]["ripple_shifted_segment_count"], 1)
            self.assertAlmostEqual(dialogue_track["segments"][1]["start_time"], 4.45, places=3)
            self.assertAlmostEqual(sfx_track["segments"][0]["start_time"], 1.0, places=3)

    def test_align_sound_cues_to_dialogue_uses_word_timestamp_service(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            dialogue_audio = temp_path / "dialogue.wav"
            AudioSegment.silent(duration=3000).export(dialogue_audio, format="wav").close()

            service = TimelineService()
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            project_id = "project-cue-align"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Cue Align Test",
                    "description": None,
                    "conversation_id": None,
                    "tracks": [
                        {
                            "track_id": "dialogue-track",
                            "track_name": "Speaker A",
                            "track_type": "dialogue",
                            "speaker_filename": "speaker_a.wav",
                            "segments": [
                                {
                                    "segment_id": "dialogue-1",
                                    "text": "Open the hatch before it jams",
                                    "speaker_filename": "speaker_a.wav",
                                    "segment_type": "dialogue",
                                    "start_time": 5.0,
                                    "duration": 3.0,
                                    "audio_filename": dialogue_audio.name,
                                    "script_canvas_line_id": "scene-1:line:0",
                                    "emotion_control_method": "from_speaker",
                                }
                            ],
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        },
                        {
                            "track_id": "sfx-track",
                            "track_name": "SFX",
                            "track_type": "sfx",
                            "speaker_filename": "",
                            "segments": [
                                {
                                    "segment_id": "sfx-1",
                                    "text": "dry door hiss",
                                    "speaker_filename": "",
                                    "segment_type": "sfx",
                                    "start_time": 5.75,
                                    "duration": 1.5,
                                    "audio_filename": None,
                                    "asset_filename": None,
                                    "script_canvas_line_id": "scene-1:line:0",
                                    "script_canvas_marker_word_index": 3,
                                    "script_canvas_marker_anchor_text": "Open the hatch before it jams",
                                }
                            ],
                            "volume": 0.55,
                            "muted": False,
                            "solo": False,
                        },
                    ],
                    "total_duration": 8.0,
                    "created_at": "2026-04-29 00:00:00",
                    "updated_at": "2026-04-29 00:00:00",
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            alignment_service = FakeCueAlignmentService(offset_seconds=1.23)
            result = service.align_sound_cues_to_dialogue(
                project_id,
                alignment_service=alignment_service,
                use_whisper=True,
                fallback_to_ratio=True,
            )
            project = service.get_timeline_project(project_id)["project"]
            sfx_track = next(track for track in project["tracks"] if track["track_id"] == "sfx-track")

            self.assertEqual(result["aligned_count"], 1)
            self.assertEqual(result["fallback_count"], 0)
            self.assertEqual(len(alignment_service.calls), 1)
            self.assertAlmostEqual(sfx_track["segments"][0]["start_time"], 6.23, places=3)

    def test_align_sound_cues_to_dialogue_falls_back_to_word_ratio(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            dialogue_audio = temp_path / "dialogue.wav"
            AudioSegment.silent(duration=4000).export(dialogue_audio, format="wav").close()

            service = TimelineService()
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            project_id = "project-cue-ratio-align"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Cue Ratio Align Test",
                    "description": None,
                    "conversation_id": None,
                    "tracks": [
                        {
                            "track_id": "dialogue-track",
                            "track_name": "Speaker A",
                            "track_type": "dialogue",
                            "speaker_filename": "speaker_a.wav",
                            "segments": [
                                {
                                    "segment_id": "dialogue-1",
                                    "text": "One two three four",
                                    "speaker_filename": "speaker_a.wav",
                                    "segment_type": "dialogue",
                                    "start_time": 10.0,
                                    "duration": 4.0,
                                    "audio_filename": dialogue_audio.name,
                                    "script_canvas_line_id": "scene-1:line:0",
                                    "emotion_control_method": "from_speaker",
                                }
                            ],
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        },
                        {
                            "track_id": "music-track",
                            "track_name": "Music",
                            "track_type": "music",
                            "speaker_filename": "",
                            "segments": [
                                {
                                    "segment_id": "music-1",
                                    "text": "cold drone",
                                    "speaker_filename": "",
                                    "segment_type": "music",
                                    "start_time": 10.2,
                                    "duration": 2.0,
                                    "audio_filename": None,
                                    "asset_filename": None,
                                    "script_canvas_line_id": "scene-1:line:0",
                                    "script_canvas_marker_word_index": 2,
                                }
                            ],
                            "volume": 0.28,
                            "muted": False,
                            "solo": False,
                        },
                    ],
                    "total_duration": 14.0,
                    "created_at": "2026-04-29 00:00:00",
                    "updated_at": "2026-04-29 00:00:00",
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            result = service.align_sound_cues_to_dialogue(
                project_id,
                alignment_service=None,
                use_whisper=False,
                fallback_to_ratio=True,
            )
            project = service.get_timeline_project(project_id)["project"]
            music_track = next(track for track in project["tracks"] if track["track_id"] == "music-track")

            self.assertEqual(result["aligned_count"], 1)
            self.assertEqual(result["fallback_count"], 1)
            self.assertAlmostEqual(music_track["segments"][0]["start_time"], 12.0, places=3)

    def test_align_sound_cues_to_dialogue_handles_ambience_track_type(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            dialogue_audio = temp_path / "dialogue.wav"
            AudioSegment.silent(duration=4000).export(dialogue_audio, format="wav").close()

            service = TimelineService()
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            project_id = "project-ambience-ratio-align"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Ambience Cue Ratio Align Test",
                    "description": None,
                    "conversation_id": None,
                    "tracks": [
                        {
                            "track_id": "dialogue-track",
                            "track_name": "Speaker A",
                            "track_type": "dialogue",
                            "speaker_filename": "speaker_a.wav",
                            "segments": [
                                {
                                    "segment_id": "dialogue-1",
                                    "text": "Rain starts before the window opens",
                                    "speaker_filename": "speaker_a.wav",
                                    "segment_type": "dialogue",
                                    "start_time": 20.0,
                                    "duration": 4.0,
                                    "audio_filename": dialogue_audio.name,
                                    "script_canvas_line_id": "scene-1:line:0",
                                    "emotion_control_method": "from_speaker",
                                }
                            ],
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        },
                        {
                            "track_id": "ambience-track",
                            "track_name": "Ambience",
                            "track_type": "ambience",
                            "speaker_filename": "",
                            "segments": [
                                {
                                    "segment_id": "ambience-1",
                                    "text": "steady rain on windows",
                                    "speaker_filename": "",
                                    "segment_type": "ambience",
                                    "start_time": 20.1,
                                    "duration": 12.0,
                                    "audio_filename": None,
                                    "asset_filename": None,
                                    "asset_category": "ambience",
                                    "script_canvas_line_id": "scene-1:line:0",
                                    "script_canvas_marker_word_index": 3,
                                }
                            ],
                            "volume": 0.38,
                            "muted": False,
                            "solo": False,
                        },
                    ],
                    "total_duration": 32.0,
                    "created_at": "2026-05-01 00:00:00",
                    "updated_at": "2026-05-01 00:00:00",
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            result = service.align_sound_cues_to_dialogue(
                project_id,
                alignment_service=None,
                use_whisper=False,
                fallback_to_ratio=True,
            )
            project = service.get_timeline_project(project_id)["project"]
            ambience_track = next(track for track in project["tracks"] if track["track_id"] == "ambience-track")

            self.assertEqual(result["aligned_count"], 1)
            self.assertEqual(result["fallback_count"], 1)
            self.assertAlmostEqual(ambience_track["segments"][0]["start_time"], 22.0, places=3)

    def test_align_sound_cues_to_dialogue_handles_pydantic_enum_payloads(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            dialogue_audio = temp_path / "dialogue.wav"
            AudioSegment.silent(duration=4000).export(dialogue_audio, format="wav").close()

            service = TimelineService()
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            dialogue_track = TimelineTrack(
                track_id="dialogue-track",
                track_name="Speaker A",
                track_type=TimelineMediaType.DIALOGUE,
                speaker_filename="speaker_a.wav",
                segments=[
                    TimelineSegment(
                        segment_id="dialogue-1",
                        text="One two three four",
                        speaker_filename="speaker_a.wav",
                        segment_type=TimelineMediaType.DIALOGUE,
                        start_time=10.0,
                        duration=4.0,
                        audio_filename=dialogue_audio.name,
                        script_canvas_line_id="scene-1:line:0",
                    )
                ],
            ).model_dump()
            music_track = TimelineTrack(
                track_id="music-track",
                track_name="Music",
                track_type=TimelineMediaType.MUSIC,
                speaker_filename="",
                segments=[
                    TimelineSegment(
                        segment_id="music-1",
                        text="cold drone",
                        speaker_filename="",
                        segment_type=TimelineMediaType.MUSIC,
                        asset_category=TimelineMediaType.MUSIC,
                        start_time=10.2,
                        duration=2.0,
                        script_canvas_line_id="scene-1:line:0",
                        script_canvas_marker_word_index=2,
                    )
                ],
                volume=0.28,
            ).model_dump()

            project_id = "project-enum-cue-align"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Enum Cue Align Test",
                    "description": None,
                    "conversation_id": None,
                    "tracks": [dialogue_track, music_track],
                    "total_duration": 14.0,
                    "created_at": "2026-05-02 00:00:00",
                    "updated_at": "2026-05-02 00:00:00",
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            result = service.align_sound_cues_to_dialogue(
                project_id,
                alignment_service=None,
                use_whisper=False,
                fallback_to_ratio=True,
            )
            project = service.get_timeline_project(project_id)["project"]
            music_track = next(track for track in project["tracks"] if track["track_id"] == "music-track")

            self.assertEqual(result["aligned_count"], 1)
            self.assertEqual(result["fallback_count"], 1)
            self.assertAlmostEqual(music_track["segments"][0]["start_time"], 12.0, places=3)


if __name__ == "__main__":
    unittest.main()

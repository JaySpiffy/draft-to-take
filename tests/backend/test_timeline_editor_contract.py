import tempfile
import unittest
from pathlib import Path

from pydub import AudioSegment
from pydub.generators import Sine

from backend.api.core.audio_mixing import mix_audio_files_at_positions
from backend.api.exceptions import ValidationError
from backend.api.models import TimelineSegmentDuplicateResponse
from backend.api.services.timeline_service import TimelineService


class TimelineEditorContractTests(unittest.TestCase):
    def test_duplicate_dialogue_segment_preserves_media_and_ripples_later_clips(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = TimelineService()
            service.timeline_dir = Path(temp_dir) / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)
            project_id = "timeline-duplicate"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Duplicate Test",
                    "tracks": [{
                        "track_id": "track-1",
                        "track_name": "Lead",
                        "track_type": "dialogue",
                        "speaker_filename": "voice.wav",
                        "segments": [
                            {
                                "segment_id": "segment-1",
                                "text": "Copy this line",
                                "speaker_filename": "voice.wav",
                                "segment_type": "dialogue",
                                "start_time": 0.0,
                                "duration": 2.0,
                                "audio_filename": "take.wav",
                                "active_take_id": "take-1",
                                "takes": [{"take_id": "take-1", "audio_filename": "take.wav", "created_at": "2026-07-22 00:00:00", "locked": True}],
                                "locked": True,
                                "script_canvas_chapter_id": "chapter-1",
                                "script_canvas_scene_id": "scene-1",
                                "script_canvas_line_id": "line-1",
                                "script_canvas_line_index": 0,
                                "script_canvas_emotion_label": "uneasy",
                            },
                            {
                                "segment_id": "segment-2",
                                "text": "Later line",
                                "speaker_filename": "voice.wav",
                                "segment_type": "dialogue",
                                "start_time": 2.0,
                                "duration": 1.5,
                            },
                        ],
                        "volume": 1.0,
                        "muted": False,
                        "solo": False,
                    }],
                    "total_duration": 3.5,
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            result = service.duplicate_segment(project_id, "track-1", "segment-1")
            project = service.get_timeline_project(project_id)["project"]
            segments = project["tracks"][0]["segments"]
            duplicate = result["segment"]

            self.assertEqual(len(segments), 3)
            self.assertEqual(duplicate["audio_filename"], "take.wav")
            self.assertNotEqual(duplicate["segment_id"], "segment-1")
            self.assertNotEqual(duplicate["active_take_id"], "take-1")
            self.assertFalse(duplicate["locked"])
            self.assertEqual(duplicate["script_canvas_chapter_id"], "chapter-1")
            self.assertEqual(duplicate["script_canvas_scene_id"], "scene-1")
            self.assertIsNone(duplicate["script_canvas_line_id"])
            self.assertIsNone(duplicate["script_canvas_line_index"])
            self.assertEqual(duplicate["script_canvas_emotion_label"], "uneasy")
            self.assertEqual(result["ripple_shifted_segment_count"], 1)
            self.assertAlmostEqual(result["ripple_shift_seconds"], 2.0, places=3)
            self.assertAlmostEqual(next(item for item in segments if item["segment_id"] == "segment-2")["start_time"], 4.0, places=3)
            self.assertAlmostEqual(project["total_duration"], 5.5, places=3)
            TimelineSegmentDuplicateResponse(**result)

    def test_ripple_shift_moves_every_clip_ordered_after_anchor_atomically(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = TimelineService()
            service.timeline_dir = Path(temp_dir) / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)
            project_id = "timeline-ripple-shift"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Ripple Shift",
                    "tracks": [
                        {
                            "track_id": "dialogue",
                            "track_name": "Dialogue",
                            "track_type": "dialogue",
                            "speaker_filename": "voice.wav",
                            "segments": [
                                {"segment_id": "anchor", "text": "Anchor", "segment_type": "dialogue", "start_time": 0.0, "duration": 2.0},
                                {"segment_id": "later-line", "text": "Later", "segment_type": "dialogue", "start_time": 4.0, "duration": 1.0},
                            ],
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        },
                        {
                            "track_id": "visual",
                            "track_name": "Visual",
                            "track_type": "visual",
                            "speaker_filename": "",
                            "segments": [
                                {"segment_id": "later-shot", "text": "Shot", "segment_type": "visual", "start_time": 3.0, "duration": 1.5},
                            ],
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        },
                    ],
                    "total_duration": 5.0,
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            result = service.ripple_shift_after_segment(project_id, "dialogue", "anchor", 1.25)
            project = service.get_timeline_project(project_id)["project"]
            line = next(item for item in project["tracks"][0]["segments"] if item["segment_id"] == "later-line")
            shot = project["tracks"][1]["segments"][0]

            self.assertEqual(result["shifted_segment_count"], 2)
            self.assertAlmostEqual(result["delta_seconds"], 1.25, places=3)
            self.assertAlmostEqual(line["start_time"], 5.25, places=3)
            self.assertAlmostEqual(shot["start_time"], 4.25, places=3)

            line["locked"] = True
            with self.assertRaisesRegex(ValidationError, "Unlock later timeline clips"):
                service.ripple_shift_after_segment(project_id, "dialogue", "anchor", 0.5)

    def test_ripple_delete_closes_only_the_selected_lane_gap(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = TimelineService()
            service.timeline_dir = Path(temp_dir) / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)
            project_id = "timeline-ripple-delete"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Ripple Delete",
                    "tracks": [
                        {
                            "track_id": "dialogue",
                            "track_name": "Dialogue",
                            "track_type": "dialogue",
                            "speaker_filename": "voice.wav",
                            "segments": [
                                {"segment_id": "remove", "text": "Remove", "segment_type": "dialogue", "start_time": 0.0, "duration": 2.0},
                                {"segment_id": "keep-a", "text": "Keep A", "segment_type": "dialogue", "start_time": 3.0, "duration": 1.0},
                                {"segment_id": "keep-b", "text": "Keep B", "segment_type": "dialogue", "start_time": 5.0, "duration": 1.0},
                            ],
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        },
                        {
                            "track_id": "music",
                            "track_name": "Music",
                            "track_type": "music",
                            "speaker_filename": "",
                            "segments": [
                                {"segment_id": "bed", "text": "Bed", "segment_type": "music", "start_time": 3.0, "duration": 4.0},
                            ],
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        },
                    ],
                    "total_duration": 7.0,
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            result = service.ripple_delete_segment(project_id, "dialogue", "remove")
            project = service.get_timeline_project(project_id)["project"]
            dialogue = project["tracks"][0]["segments"]
            music = project["tracks"][1]["segments"][0]

            self.assertEqual(result["shifted_segment_count"], 2)
            self.assertEqual([item["segment_id"] for item in dialogue], ["keep-a", "keep-b"])
            self.assertEqual([item["start_time"] for item in dialogue], [1.0, 3.0])
            self.assertAlmostEqual(music["start_time"], 3.0, places=3)

    def test_track_reorder_and_delete_preserve_authoritative_lane_order(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = TimelineService()
            service.timeline_dir = Path(temp_dir) / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)
            project_id = "timeline-track-order"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Track Order",
                    "tracks": [
                        {"track_id": "a", "track_name": "A", "track_type": "visual", "speaker_filename": "", "segments": [], "volume": 1.0, "muted": False, "solo": False},
                        {"track_id": "b", "track_name": "B", "track_type": "dialogue", "speaker_filename": "voice.wav", "segments": [], "volume": 1.0, "muted": False, "solo": False},
                        {"track_id": "c", "track_name": "C", "track_type": "music", "speaker_filename": "", "segments": [], "volume": 1.0, "muted": False, "solo": False},
                    ],
                    "total_duration": 0.0,
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            moved = service.reorder_track(project_id, "a", "down")
            self.assertEqual(moved["track_index"], 1)
            self.assertEqual([item["track_id"] for item in service.get_timeline_project(project_id)["project"]["tracks"]], ["b", "a", "c"])

            removed = service.delete_track(project_id, "a")
            self.assertEqual(removed["removed_track_name"], "A")
            self.assertEqual([item["track_id"] for item in service.get_timeline_project(project_id)["project"]["tracks"]], ["b", "c"])

    def test_restore_timeline_project_snapshot_replaces_project_without_regenerating(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            service = TimelineService()
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            project_id = "timeline-restore"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Restore Test",
                    "description": None,
                    "conversation_id": None,
                    "tracks": [
                        {
                            "track_id": "track-1",
                            "track_name": "Lead",
                            "track_type": "dialogue",
                            "speaker_filename": "voice.wav",
                            "segments": [
                                {
                                    "segment_id": "segment-1",
                                    "text": "Original line",
                                    "speaker_filename": "voice.wav",
                                    "segment_type": "dialogue",
                                    "start_time": 0.0,
                                    "duration": 2.0,
                                    "audio_filename": "original.wav",
                                }
                            ],
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        }
                    ],
                    "total_duration": 2.0,
                    "sample_rate": 22050,
                    "created_at": "2026-06-19 00:00:00",
                    "updated_at": "2026-06-19 00:00:00",
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            snapshot = {
                **service.get_timeline_project(project_id)["project"],
                "tracks": [
                    {
                        "track_id": "track-1",
                        "track_name": "Lead",
                        "track_type": "dialogue",
                        "speaker_filename": "voice.wav",
                        "segments": [
                            {
                                "segment_id": "segment-1",
                                "text": "Restored line",
                                "speaker_filename": "voice.wav",
                                "segment_type": "dialogue",
                                "start_time": 1.25,
                                "duration": 3.5,
                                "audio_filename": "existing-take.wav",
                                "locked": True,
                            }
                        ],
                        "volume": 1.0,
                        "muted": False,
                        "solo": False,
                    }
                ],
                "total_duration": 999.0,
            }

            result = service.restore_timeline_project_snapshot(project_id, snapshot)
            restored = result["project"]
            segment = restored["tracks"][0]["segments"][0]

            self.assertEqual(segment["text"], "Restored line")
            self.assertEqual(segment["audio_filename"], "existing-take.wav")
            self.assertTrue(segment["locked"])
            self.assertAlmostEqual(restored["total_duration"], 4.75, places=3)
            self.assertTrue((service.timeline_dir / f"{project_id}.json").exists())

    def test_restore_timeline_project_snapshot_rejects_mismatched_project(self):
        service = TimelineService()
        service.active_projects["target-project"] = {
            "project": {
                "project_id": "target-project",
                "project_name": "Target",
                "tracks": [],
                "total_duration": 0.0,
            },
            "status": "created",
            "created_at": 0.0,
            "updated_at": 0.0,
        }

        with self.assertRaises(ValidationError):
            service.restore_timeline_project_snapshot(
                "target-project",
                {
                    "project_id": "other-project",
                    "project_name": "Other",
                    "tracks": [],
                    "total_duration": 0.0,
                },
            )

    def test_restore_timeline_project_snapshot_rejects_duplicate_segment_ids(self):
        service = TimelineService()
        project_id = "duplicate-segment-project"
        service.active_projects[project_id] = {
            "project": {
                "project_id": project_id,
                "project_name": "Duplicate Segment Test",
                "tracks": [],
                "total_duration": 0.0,
            },
            "status": "created",
            "created_at": 0.0,
            "updated_at": 0.0,
        }

        with self.assertRaises(ValidationError):
            service.restore_timeline_project_snapshot(
                project_id,
                {
                    "project_id": project_id,
                    "project_name": "Duplicate Segment Test",
                    "tracks": [
                        {
                            "track_id": "track-1",
                            "track_name": "Lead",
                            "track_type": "dialogue",
                            "speaker_filename": "voice.wav",
                            "segments": [
                                {
                                    "segment_id": "same",
                                    "text": "First",
                                    "speaker_filename": "voice.wav",
                                    "segment_type": "dialogue",
                                    "start_time": 0.0,
                                    "duration": 1.0,
                                },
                                {
                                    "segment_id": "same",
                                    "text": "Second",
                                    "speaker_filename": "voice.wav",
                                    "segment_type": "dialogue",
                                    "start_time": 1.0,
                                    "duration": 1.0,
                                },
                            ],
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        }
                    ],
                    "total_duration": 2.0,
                },
            )

    def test_restore_timeline_project_snapshot_rejects_absolute_filename_references(self):
        service = TimelineService()
        project_id = "absolute-reference-project"
        service.active_projects[project_id] = {
            "project": {
                "project_id": project_id,
                "project_name": "Absolute Reference Test",
                "tracks": [],
                "total_duration": 0.0,
            },
            "status": "created",
            "created_at": 0.0,
            "updated_at": 0.0,
        }

        unsafe_references = [
            "C:\\Users\\tester\\take.wav",
            "\\\\server\\share\\take.wav",
            "/home/tester/take.wav",
        ]
        for unsafe_reference in unsafe_references:
            with self.subTest(unsafe_reference=unsafe_reference):
                with self.assertRaises(ValidationError):
                    service.restore_timeline_project_snapshot(
                        project_id,
                        {
                            "project_id": project_id,
                            "project_name": "Absolute Reference Test",
                            "tracks": [
                                {
                                    "track_id": "track-1",
                                    "track_name": "Lead",
                                    "track_type": "dialogue",
                                    "speaker_filename": "voice.wav",
                                    "segments": [
                                        {
                                            "segment_id": "segment-1",
                                            "text": "Unsafe",
                                            "speaker_filename": "voice.wav",
                                            "segment_type": "dialogue",
                                            "start_time": 0.0,
                                            "duration": 1.0,
                                            "audio_filename": unsafe_reference,
                                        },
                                    ],
                                    "volume": 1.0,
                                    "muted": False,
                                    "solo": False,
                                }
                            ],
                            "total_duration": 1.0,
                        },
                    )

    def test_mix_audio_files_at_positions_ducks_later_overlap_segment(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            tone_path = temp_path / "tone.wav"
            plain_output = temp_path / "plain.wav"
            ducked_output = temp_path / "ducked.wav"

            source_tone = Sine(440).to_audio_segment(duration=1000).apply_gain(-9)
            exported = source_tone.export(tone_path, format="wav")
            exported.close()

            placements = [
                {"audio_path": str(tone_path), "start_ms": 0, "track_id": "lead", "segment_id": "a"},
                {"audio_path": str(tone_path), "start_ms": 500, "track_id": "interrupt", "segment_id": "b"},
            ]

            mix_audio_files_at_positions(placements, str(plain_output))
            mix_audio_files_at_positions(
                placements,
                str(ducked_output),
                duck_overlaps=True,
                duck_amount_db=6.0,
                duck_fade_ms=0,
            )

            with open(plain_output, "rb") as plain_handle:
                plain_mix = AudioSegment.from_file(plain_handle, format="wav")
            with open(ducked_output, "rb") as ducked_handle:
                ducked_mix = AudioSegment.from_file(ducked_handle, format="wav")

            plain_overlap = plain_mix[550:900]
            ducked_overlap = ducked_mix[550:900]
            self.assertLess(ducked_overlap.dBFS, plain_overlap.dBFS - 2.0)

    def test_split_segment_creates_two_regen_required_segments(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            service = TimelineService()
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            project_id = "timeline-split"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Split Test",
                    "description": None,
                    "conversation_id": None,
                    "tracks": [
                        {
                            "track_id": "track-1",
                            "track_name": "Lead",
                            "speaker_filename": "Pr.D.Trump.wav",
                            "segments": [
                                {
                                    "segment_id": "segment-1",
                                    "text": "These are not flowers they are human lives",
                                    "speaker_filename": "Pr.D.Trump.wav",
                                    "start_time": 0.0,
                                    "duration": 4.0,
                                    "audio_filename": "segment.wav",
                                    "locked": True,
                                    "emotion_control_method": "from_speaker",
                                    "emotion_weight": 1.0,
                                    "emotion_vectors": [],
                                    "emotion_text": None,
                                    "use_random_sampling": False,
                                    "emotion_keyframes": [],
                                    "emotion_interpolation_type": "linear",
                                    "emotion_transition_duration": 0.5,
                                    "emotion_timeline_enabled": False,
                                    "max_text_tokens_per_segment": 120,
                                    "do_sample": True,
                                    "top_p": 0.8,
                                    "top_k": 30,
                                    "temperature": 0.8,
                                    "length_penalty": 0.0,
                                    "num_beams": 3,
                                    "repetition_penalty": 10.0,
                                    "max_mel_tokens": 1500,
                                }
                            ],
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        }
                    ],
                    "total_duration": 4.0,
                    "created_at": "2026-04-03 00:00:00",
                    "updated_at": "2026-04-03 00:00:00",
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            result = service.split_segment(project_id, "track-1", "segment-1", split_offset=1.5)
            project = service.get_timeline_project(project_id)["project"]
            segments = project["tracks"][0]["segments"]

            self.assertEqual(len(segments), 2)
            self.assertEqual(result["updated_segment"]["audio_filename"], None)
            self.assertEqual(result["new_segment"]["audio_filename"], None)
            self.assertFalse(result["updated_segment"]["locked"])
            self.assertFalse(result["new_segment"]["locked"])
            self.assertAlmostEqual(segments[0]["duration"], 1.5, places=2)
            self.assertAlmostEqual(segments[1]["start_time"], 1.5, places=2)
            self.assertAlmostEqual(segments[1]["duration"], 2.5, places=2)
            self.assertTrue((service.timeline_dir / f"{project_id}.json").exists())

    def test_get_segment_waveform_returns_requested_bar_count(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            tone_path = temp_path / "waveform-tone.wav"
            exported = Sine(220).to_audio_segment(duration=900).apply_gain(-12).export(tone_path, format="wav")
            exported.close()

            service = TimelineService()
            service.timeline_dir = temp_path / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            project_id = "timeline-waveform"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Waveform Test",
                    "description": None,
                    "conversation_id": None,
                    "tracks": [
                        {
                            "track_id": "track-1",
                            "track_name": "Lead",
                            "speaker_filename": "JoeRogan.wav",
                            "segments": [
                                {
                                    "segment_id": "segment-1",
                                    "text": "Waveform me please",
                                    "speaker_filename": "JoeRogan.wav",
                                    "start_time": 0.0,
                                    "duration": 0.9,
                                    "audio_filename": str(tone_path),
                                }
                            ],
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        }
                    ],
                    "total_duration": 0.9,
                    "created_at": "2026-04-03 00:00:00",
                    "updated_at": "2026-04-03 00:00:00",
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            waveform = service.get_segment_waveform(project_id, "track-1", "segment-1", bars=32)

            self.assertEqual(waveform["bar_count"], 32)
            self.assertEqual(len(waveform["peaks"]), 32)
            self.assertTrue(any(peak > 0.05 for peak in waveform["peaks"]))


if __name__ == "__main__":
    unittest.main()

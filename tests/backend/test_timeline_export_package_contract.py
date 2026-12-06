import hashlib
import json
import tempfile
import time
import unittest
import zipfile
from pathlib import Path

from pydub.generators import Sine

from backend.api.core.audio_mixing import mix_audio_files_at_positions
from backend.api.services.timeline_export_package_service import TimelineExportPackageService


def wait_for_job(service, job_id, timeout=30):
    deadline = time.time() + timeout
    while time.time() < deadline:
        job = service.get_job(job_id)
        if job["state"] in {"completed", "failed", "cancelled"}:
            return job
        time.sleep(0.05)
    raise AssertionError(f"Export job {job_id} did not finish")


class TimelineExportPackageContractTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.audio_dir = self.root / "audio"
        self.audio_dir.mkdir()
        self.audio_paths = {}
        for index, name in enumerate(("dialogue.wav", "sfx.wav", "ambience.wav", "music.wav"), start=1):
            path = self.audio_dir / name
            Sine(180 + index * 70).to_audio_segment(duration=600).apply_gain(-18).export(path, format="wav").close()
            self.audio_paths[name] = path

        self.project = {
            "project_id": "package-project",
            "project_name": "Package Proof",
            "description": "Professional export contract",
            "total_duration": 4.0,
            "sample_rate": 22050,
            "created_at": "2026-07-13T00:00:00+00:00",
            "updated_at": "2026-07-13T00:10:00+00:00",
            "tracks": [
                self._track("dialogue-track", "Narrator", "dialogue", "dialogue.wav", 0.0, "Narrated line"),
                self._track("sfx-track", "Door effects", "sfx", "sfx.wav", 0.8, "Door closes"),
                self._track("ambience-track", "Room ambience", "ambience", "ambience.wav", 0.0, "Quiet room"),
                self._track("music-track", "Score", "music", "music.wav", 1.2, "Low score"),
            ],
        }
        self.request = {
            "project_id": "package-project",
            "package_name": "Package Proof",
            "audio_format": "wav",
            "output_bitrate_kbps": 192,
            "sample_rate": 48000,
            "bit_depth": 24,
            "channels": 2,
            "include_full_mix": True,
            "include_dialogue_stem": True,
            "include_sfx_stem": True,
            "include_ambience_stem": True,
            "include_music_stem": True,
            "include_chapter_exports": True,
            "include_scene_exports": True,
            "include_take_sheet": True,
            "include_cue_sheet": True,
            "include_transcript": True,
            "include_project_manifest": True,
            "duck_overlaps": True,
            "duck_amount_db": 6.0,
            "duck_fade_ms": 80,
            "normalize_segments": True,
            "target_level_dbfs": -19.0,
            "peak_limit_dbfs": -1.0,
            "normalize_final_mix": True,
            "trim_leading_silence": True,
            "trim_trailing_silence": True,
            "trim_silence_threshold_dbfs": -42.0,
            "trim_min_silence_len_ms": 120,
            "fade_in_ms": 0,
            "fade_out_ms": 60,
        }

    def tearDown(self):
        self.temp_dir.cleanup()

    def _track(self, track_id, name, category, filename, start, text):
        segment = {
            "segment_id": f"{track_id}-segment",
            "text": text,
            "speaker_filename": "narrator.wav" if category == "dialogue" else "",
            "segment_type": category,
            "asset_category": category if category != "dialogue" else None,
            "start_time": start,
            "duration": 0.6,
            "source_offset": 0.0,
            "volume": 1.0,
            "audio_filename": filename,
            "active_take_id": "take-1" if category == "dialogue" else None,
            "takes": [{
                "take_id": "take-1",
                "audio_filename": filename,
                "speaker_filename": "narrator.wav",
                "engine": "IndexTTS2",
                "seed": 42,
                "locked": True,
                "rejected": False,
                "authored_text": text,
                "spoken_text": text,
                "emotion_control_method": "from_vector",
                "emotion_vectors": [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.1, 0.3],
                "pronunciation_matches": [{"written": "Proof", "spoken": "Prooff"}],
                "generation_settings": {"temperature": 0.8},
                "quality_score": 0.9,
                "quality_verdict": "pass",
            }] if category == "dialogue" else [],
            "script_canvas_chapter_id": "chapter-1",
            "script_canvas_chapter_title": "Chapter One",
            "script_canvas_chapter_index": 0,
            "script_canvas_scene_id": "scene-1",
            "script_canvas_scene_title": "Opening Scene",
            "script_canvas_scene_index": 0,
            "script_canvas_line_id": "line-1" if category == "dialogue" else None,
            "script_canvas_line_index": 0 if category == "dialogue" else None,
        }
        return {
            "track_id": track_id,
            "track_name": name,
            "track_type": category,
            "speaker_filename": segment["speaker_filename"],
            "volume": 1.0,
            "muted": False,
            "solo": False,
            "segments": [segment],
        }

    def resolve_audio(self, project_id, filename):
        path = self.audio_paths.get(filename)
        return str(path) if path else None

    def test_preflight_blocks_missing_timeline_audio(self):
        service = TimelineExportPackageService(self.root / "exports")
        broken = json.loads(json.dumps(self.project))
        broken["tracks"][0]["segments"][0]["audio_filename"] = "missing.wav"
        result = service.preflight("package-project", broken, self.request, self.resolve_audio)
        self.assertFalse(result["ready"])
        self.assertTrue(any(item["code"] == "audio_file_missing" for item in result["errors"]))

    def test_complete_package_contains_aligned_audio_and_reports_deterministically(self):
        service = TimelineExportPackageService(self.root / "exports")
        preflight = service.preflight("package-project", self.project, self.request, self.resolve_audio)
        self.assertTrue(preflight["ready"], preflight)
        self.assertEqual(preflight["counts"]["dialogue_clips"], 1)
        self.assertEqual(preflight["counts"]["scenes"], 1)

        first = service.start_job("package-project", self.project, self.request, self.resolve_audio)
        first_job = wait_for_job(service, first["id"])
        self.assertEqual(first_job["state"], "completed", first_job)
        first_zip = service.resolve_zip(first["id"], "package-project")
        first_digest = hashlib.sha256(first_zip.read_bytes()).hexdigest()

        with zipfile.ZipFile(first_zip) as archive:
            names = set(archive.namelist())
            self.assertIn("audio/Package-Proof-full-mix.wav", names)
            self.assertIn("audio/stems/Package-Proof-dialogue.wav", names)
            self.assertIn("audio/stems/Package-Proof-sfx.wav", names)
            self.assertIn("audio/stems/Package-Proof-ambience.wav", names)
            self.assertIn("audio/stems/Package-Proof-music.wav", names)
            self.assertIn("audio/chapters/01-Chapter-One.wav", names)
            self.assertIn("audio/scenes/001-Opening-Scene.wav", names)
            self.assertIn("reports/take-sheet.csv", names)
            self.assertIn("reports/cue-sheet.csv", names)
            self.assertIn("reports/transcript.txt", names)
            self.assertIn("reports/project-manifest.json", names)
            manifest = json.loads(archive.read("package-manifest.json"))
            self.assertEqual(manifest["status"], "complete")
            audio_files = [item for item in manifest["files"] if item.get("audio")]
            self.assertTrue(audio_files)
            self.assertTrue(all(item["audio"]["sample_rate"] == 48000 for item in audio_files))
            self.assertTrue(all(item["audio"]["bit_depth"] == 24 for item in audio_files))
            self.assertTrue(all(item["audio"]["channels"] == 2 for item in audio_files))

        second = service.start_job("package-project", self.project, self.request, self.resolve_audio)
        second_job = wait_for_job(service, second["id"])
        self.assertEqual(second_job["state"], "completed", second_job)
        second_zip = service.resolve_zip(second["id"], "package-project")
        self.assertEqual(hashlib.sha256(second_zip.read_bytes()).hexdigest(), first_digest)

    def test_cancel_stops_after_current_file_and_removes_partial_zip(self):
        def slow_mixer(*args, **kwargs):
            time.sleep(0.25)
            return mix_audio_files_at_positions(*args, **kwargs)

        service = TimelineExportPackageService(self.root / "cancel-exports", mixer=slow_mixer)
        started = service.start_job("package-project", self.project, self.request, self.resolve_audio)
        service.cancel_job(started["id"])
        job = wait_for_job(service, started["id"])
        self.assertEqual(job["state"], "cancelled", job)
        with self.assertRaises(FileNotFoundError):
            service.resolve_zip(started["id"], "package-project")


if __name__ == "__main__":
    unittest.main()

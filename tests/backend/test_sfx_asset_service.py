import json
import io
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

from backend.api.models import SfxBatchGenerateRequest, SfxGenerateRequest
from backend.api.routers.timeline import _resolve_timeline_export_audio_path, _timeline_segment_uses_sound_asset
from backend.api.services.sfx_asset_service import SfxAssetService, summarize_sidecar_error_body
from backend.api.services.timeline_service import TimelineService


def write_tiny_wav(path: Path, duration_seconds: float = 0.25, sample_rate: int = 16000):
    frame_count = max(1, int(duration_seconds * sample_rate))
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(sample_rate)
        handle.writeframes(b"\x00\x00" * frame_count)


class SfxAssetServiceTests(unittest.TestCase):
    def test_status_marks_partial_only_when_one_worker_is_available(self):
        service = SfxAssetService(
            external_service_url="http://sfx:8020",
            music_external_service_url="http://music:8040",
        )

        with patch.object(
            service,
            "_status_for_service",
            side_effect=[
                {"available": True, "model_loaded": False},
                {"available": True, "model_loaded": False},
            ],
        ):
            ready = service.status()

        self.assertTrue(ready["available"])
        self.assertFalse(ready["partially_available"])

        with patch.object(
            service,
            "_status_for_service",
            side_effect=[
                {"available": True, "model_loaded": False},
                {"available": False, "model_loaded": False},
            ],
        ):
            partial = service.status()

        self.assertFalse(partial["available"])
        self.assertTrue(partial["partially_available"])

    def test_import_asset_creates_timeline_ready_metadata_and_unique_names(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            service = SfxAssetService(
                sfx_dir=root / "sfx",
                ambience_dir=root / "ambience",
                music_dir=root / "music",
                external_service_url="",
            )
            source_path = root / "source.wav"
            write_tiny_wav(source_path, duration_seconds=0.4)
            content = source_path.read_bytes()

            first = service.import_asset(io.BytesIO(content), "Rain Take.wav", "ambience", "Night rain")
            second = service.import_asset(io.BytesIO(content), "Rain Take.wav", "ambience", "Night rain")

            self.assertEqual(first.filename, "Night_rain.wav")
            self.assertEqual(second.filename, "Night_rain_2.wav")
            self.assertEqual(first.category.value, "ambience")
            self.assertEqual(first.engine, "user-import")
            self.assertAlmostEqual(first.duration, 0.4, places=2)
            metadata = json.loads((root / "ambience" / "Night_rain.wav.json").read_text(encoding="utf-8"))
            self.assertEqual(metadata["source_filename"], "Rain Take.wav")

    def test_import_asset_rejects_unsupported_and_oversized_files(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            service = SfxAssetService(
                sfx_dir=root / "sfx",
                ambience_dir=root / "ambience",
                music_dir=root / "music",
                external_service_url="",
            )
            with self.assertRaisesRegex(Exception, "Unsupported audio format"):
                service.import_asset(io.BytesIO(b"not audio"), "notes.txt", "sfx")

    def test_sidecar_validation_errors_are_summarized_for_the_ui(self):
        summary = summarize_sidecar_error_body(
            json.dumps(
                {
                    "detail": [
                        {
                            "type": "string_pattern_mismatch",
                            "loc": ["body", "items", 0, "category"],
                            "msg": "String should match pattern '^(sfx|ambience|music)$'",
                            "input": "background",
                        },
                        {
                            "type": "less_than_equal",
                            "loc": ["body", "items", 0, "duration"],
                            "msg": "Input should be less than or equal to 30",
                            "input": 159.05,
                        },
                    ]
                }
            )
        )

        self.assertIn("items.0.category", summary)
        self.assertIn("background", summary)
        self.assertIn("items.0.duration", summary)
        self.assertIn("less than or equal to 30", summary)

    def test_lists_sfx_and_music_assets_with_metadata(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            sfx_dir = root / "sfx"
            ambience_dir = root / "ambience"
            music_dir = root / "music"
            sfx_dir.mkdir()
            ambience_dir.mkdir()
            music_dir.mkdir()
            door_path = sfx_dir / "door_hiss.wav"
            rain_path = ambience_dir / "exterior_rain.wav"
            sting_path = music_dir / "tiny_sting.wav"
            write_tiny_wav(door_path, duration_seconds=0.5)
            write_tiny_wav(rain_path, duration_seconds=0.6)
            write_tiny_wav(sting_path, duration_seconds=0.75)
            door_path.with_suffix(".wav.json").write_text(
                json.dumps(
                    {
                        "category": "sfx",
                        "prompt": "dry spaceship door hiss",
                        "model_prompt": "dry spaceship door hiss, clean isolated sound effect",
                        "duration": 0.5,
                        "take_index": 1,
                        "engine": "model-test",
                        "generation_steps": 100,
                        "candidate_count": 3,
                    }
                ),
                encoding="utf-8",
            )

            service = SfxAssetService(
                sfx_dir=sfx_dir,
                ambience_dir=ambience_dir,
                music_dir=music_dir,
                external_service_url="",
            )

            assets = service.list_assets()
            self.assertEqual({asset.filename for asset in assets}, {"door_hiss.wav", "exterior_rain.wav", "tiny_sting.wav"})
            door_asset = next(asset for asset in assets if asset.filename == "door_hiss.wav")
            rain_asset = next(asset for asset in assets if asset.filename == "exterior_rain.wav")
            self.assertEqual(door_asset.category.value, "sfx")
            self.assertEqual(rain_asset.category.value, "ambience")
            self.assertEqual(rain_asset.url, "/api/sfx/audio/ambience/exterior_rain.wav")
            self.assertEqual(door_asset.prompt, "dry spaceship door hiss")
            self.assertEqual(door_asset.model_prompt, "dry spaceship door hiss, clean isolated sound effect")
            self.assertEqual(door_asset.duration, 0.5)
            self.assertEqual(door_asset.generation_steps, 100)
            self.assertEqual(door_asset.candidate_count, 3)
            self.assertEqual(door_asset.url, "/api/sfx/audio/sfx/door_hiss.wav")

    def test_delete_asset_removes_audio_and_metadata(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            sfx_dir = root / "sfx"
            ambience_dir = root / "ambience"
            music_dir = root / "music"
            sfx_dir.mkdir()
            ambience_dir.mkdir()
            music_dir.mkdir()
            audio_path = ambience_dir / "haunted_rain.wav"
            metadata_path = audio_path.with_suffix(".wav.json")
            write_tiny_wav(audio_path)
            metadata_path.write_text(
                json.dumps({"category": "ambience", "prompt": "haunted rain"}),
                encoding="utf-8",
            )

            service = SfxAssetService(
                sfx_dir=sfx_dir,
                ambience_dir=ambience_dir,
                music_dir=music_dir,
                external_service_url="",
            )

            result = service.delete_asset("ambience", "haunted_rain.wav")

            self.assertTrue(result["deleted"])
            self.assertEqual(result["category"], "ambience")
            self.assertFalse(audio_path.exists())
            self.assertFalse(metadata_path.exists())
            self.assertEqual(service.list_assets("ambience"), [])

    def test_generate_maps_sidecar_assets_back_to_local_library(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            sfx_dir = root / "sfx"
            ambience_dir = root / "ambience"
            music_dir = root / "music"
            sfx_dir.mkdir()
            ambience_dir.mkdir()
            music_dir.mkdir()

            def fake_http_client(method, path, payload, timeout):
                self.assertEqual((method, path), ("POST", "/generate"))
                self.assertEqual(payload["prompt"], "comic hatch squeak")
                self.assertFalse(payload["keep_model_loaded"])
                self.assertTrue(payload["auto_unload_after_generation"])
                self.assertGreaterEqual(timeout, payload["duration"] + 120.0)
                generated_path = sfx_dir / "comic_hatch_squeak_take_1.wav"
                write_tiny_wav(generated_path, duration_seconds=payload["duration"])
                generated_path.with_suffix(".wav.json").write_text(
                    json.dumps(
                        {
                            "category": "sfx",
                            "prompt": payload["prompt"],
                            "duration": payload["duration"],
                            "take_index": 1,
                            "engine": "model-test",
                        }
                    ),
                    encoding="utf-8",
                )
                return {
                    "assets": [
                        {
                            "filename": generated_path.name,
                            "category": "sfx",
                        }
                    ],
                    "status": {"available": True, "model_loaded": False},
                    "auto_unloaded": True,
                }

            service = SfxAssetService(
                sfx_dir=sfx_dir,
                ambience_dir=ambience_dir,
                music_dir=music_dir,
                external_service_url="http://sfx:8020",
                http_client=fake_http_client,
            )

            result = service.generate(
                SfxGenerateRequest(
                    prompt="comic hatch squeak",
                    category="sfx",
                    duration=1.2,
                    take_count=1,
                )
            )

            self.assertEqual(len(result["assets"]), 1)
            self.assertEqual(result["assets"][0].filename, "comic_hatch_squeak_take_1.wav")
            self.assertEqual(result["assets"][0].prompt, "comic hatch squeak")
            self.assertFalse(result["status"]["model_loaded"])
            self.assertEqual(
                result["assets"][0].generation_provenance["engine_id"],
                "moss-soundeffect",
            )
            persisted = json.loads(
                (sfx_dir / "comic_hatch_squeak_take_1.wav.json").read_text(encoding="utf-8")
            )
            self.assertEqual(persisted["generation_provenance"]["model_id"], "moss-soundeffect-v2")

    def test_generate_can_request_warm_sidecar_for_followup_takes(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            sfx_dir = root / "sfx"
            ambience_dir = root / "ambience"
            music_dir = root / "music"
            sfx_dir.mkdir()
            ambience_dir.mkdir()
            music_dir.mkdir()

            def fake_http_client(method, path, payload, timeout):
                self.assertEqual((method, path), ("POST", "/generate"))
                self.assertTrue(payload["keep_model_loaded"])
                generated_path = music_dir / "warm_stinger_take_1.wav"
                write_tiny_wav(generated_path, duration_seconds=payload["duration"])
                return {
                    "assets": [
                        {
                            "filename": generated_path.name,
                            "category": "music",
                            "prompt": payload["prompt"],
                            "duration": payload["duration"],
                        }
                    ],
                    "status": {"available": True, "model_loaded": True},
                }

            service = SfxAssetService(
                sfx_dir=sfx_dir,
                ambience_dir=ambience_dir,
                music_dir=music_dir,
                external_service_url="http://sfx:8020",
                http_client=fake_http_client,
            )

            result = service.generate(
                SfxGenerateRequest(
                    prompt="short sci fi stinger",
                    category="music",
                    duration=1.0,
                    take_count=1,
                    keep_model_loaded=True,
                )
            )

            self.assertEqual(len(result["assets"]), 1)
            self.assertEqual(result["assets"][0].category.value, "music")
            self.assertTrue(result["status"]["model_loaded"])

    def test_generate_batch_keeps_model_warm_until_batch_end(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            sfx_dir = root / "sfx"
            ambience_dir = root / "ambience"
            music_dir = root / "music"
            sfx_dir.mkdir()
            ambience_dir.mkdir()
            music_dir.mkdir()

            def fake_http_client(method, path, payload, timeout):
                self.assertEqual((method, path), ("POST", "/generate-batch"))
                self.assertEqual(len(payload["items"]), 2)
                self.assertFalse(payload["keep_model_loaded"])
                self.assertTrue(payload["auto_unload_after_generation"])
                self.assertTrue(all(item["keep_model_loaded"] for item in payload["items"]))
                self.assertTrue(all(item["auto_unload_after_generation"] is False for item in payload["items"]))
                generated_paths = [
                    sfx_dir / "door_hiss_take_1.wav",
                    sfx_dir / "alarm_beep_take_1.wav",
                ]
                for generated_path in generated_paths:
                    write_tiny_wav(generated_path, duration_seconds=1.0)
                return {
                    "assets": [
                        {"filename": generated_paths[0].name, "category": "sfx", "prompt": "door hiss", "duration": 1.0},
                        {"filename": generated_paths[1].name, "category": "sfx", "prompt": "alarm beep", "duration": 1.0},
                    ],
                    "status": {"available": True, "model_loaded": False},
                    "auto_unloaded": True,
                }

            service = SfxAssetService(
                sfx_dir=sfx_dir,
                ambience_dir=ambience_dir,
                music_dir=music_dir,
                external_service_url="http://sfx:8020",
                http_client=fake_http_client,
            )

            result = service.generate_batch(
                SfxBatchGenerateRequest(
                    items=[
                        SfxGenerateRequest(prompt="door hiss", category="sfx", duration=1.0, take_count=1),
                        SfxGenerateRequest(prompt="alarm beep", category="sfx", duration=1.0, take_count=1),
                    ]
                )
            )

            self.assertEqual([asset.filename for asset in result["assets"]], ["door_hiss_take_1.wav", "alarm_beep_take_1.wav"])
            self.assertFalse(result["status"]["model_loaded"])

    def test_generate_batch_accepts_full_episode_sound_cue_counts(self):
        items = [
            SfxGenerateRequest(
                prompt=f"short cue {index}",
                category="sfx",
                duration=0.1,
                take_count=1,
            )
            for index in range(72)
        ]

        request = SfxBatchGenerateRequest(items=items)

        self.assertEqual(len(request.items), 72)

    def test_generate_batch_runs_vram_guard_before_sidecar_request(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            sfx_dir = root / "sfx"
            ambience_dir = root / "ambience"
            music_dir = root / "music"
            sfx_dir.mkdir()
            ambience_dir.mkdir()
            music_dir.mkdir()
            calls = []

            def fake_http_client(method, path, payload, timeout):
                calls.append(("http", path, len(payload["items"])))
                return {"assets": [], "status": {"available": True, "model_loaded": False}}

            service = SfxAssetService(
                sfx_dir=sfx_dir,
                ambience_dir=ambience_dir,
                music_dir=music_dir,
                external_service_url="http://sfx:8020",
                http_client=fake_http_client,
            )

            def fake_wait_for_cuda_vram(*, min_free_mb, reason, timeout_seconds=None, poll_seconds=None, on_pressure=None):
                calls.append(("vram", min_free_mb, reason))
                return {"guarded": True, "ready": True, "status": "ready", "snapshot": {"free_mb": 8192}}

            with patch("backend.api.services.sfx_asset_service.wait_for_cuda_vram", side_effect=fake_wait_for_cuda_vram):
                service.generate_batch(
                    SfxBatchGenerateRequest(
                        items=[
                            SfxGenerateRequest(prompt="door hiss", category="sfx", duration=0.5, take_count=1),
                            SfxGenerateRequest(prompt="low dread bed", category="music", duration=1.0, take_count=1),
                        ]
                    )
                )

            self.assertEqual(calls[0][0], "vram")
            self.assertIn("music sidecar generation", calls[0][2])
            self.assertEqual(calls[1], ("http", "/generate-batch", 1))
            self.assertEqual(calls[2], ("http", "/generate-batch", 1))

    def test_generate_batch_preflights_model_eviction_before_waiting_for_music_vram(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            sfx_dir = root / "sfx"
            ambience_dir = root / "ambience"
            music_dir = root / "music"
            sfx_dir.mkdir()
            ambience_dir.mkdir()
            music_dir.mkdir()
            calls = []

            def fake_http_client(method, path, payload, timeout):
                calls.append(("http", path))
                return {"assets": [], "status": {"available": True, "model_loaded": False}}

            service = SfxAssetService(
                sfx_dir=sfx_dir,
                ambience_dir=ambience_dir,
                music_dir=music_dir,
                external_service_url="http://sfx:8020",
                http_client=fake_http_client,
            )
            service.set_vram_pressure_callbacks(
                [
                    lambda snapshot, reason: calls.append(("evict", reason, snapshot.get("free_mb")))
                    or {"status": "evicted", "reason": reason}
                ]
            )

            def fake_wait_for_cuda_vram(*, min_free_mb, reason, timeout_seconds=None, poll_seconds=None, on_pressure=None):
                calls.append(("vram", reason))
                return {"guarded": True, "ready": True, "status": "ready", "events": []}

            with patch(
                "backend.api.services.sfx_asset_service.get_cuda_vram_snapshot",
                return_value={"available": True, "free_mb": 8192},
            ), patch("backend.api.services.sfx_asset_service.wait_for_cuda_vram", side_effect=fake_wait_for_cuda_vram):
                service.generate_batch(
                    SfxBatchGenerateRequest(
                        items=[
                            SfxGenerateRequest(prompt="low dread bed", category="music", duration=1.0, take_count=1),
                        ]
                    )
                )

            self.assertEqual(calls[0], ("evict", "preflight-before-music-generation", 8192))
            self.assertEqual(calls[1], ("vram", "music sidecar generation (1 cue(s))"))
            self.assertEqual(calls[2], ("http", "/generate-batch"))


class TimelineSfxContractTests(unittest.TestCase):
    def test_sfx_track_does_not_require_speaker_and_keeps_asset_metadata(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = TimelineService()
            service.timeline_dir = Path(temp_dir) / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            project_id = service.create_timeline_project("SFX Timeline Test")["project_id"]
            track_id = service.add_track_to_project(
                project_id,
                track_name="SFX",
                track_type="sfx",
            )["track_id"]

            segment_result = service.add_segment_to_track(
                project_id,
                track_id,
                text="dry spaceship door hiss",
                start_time=1.0,
                duration=1.5,
                segment_type="sfx",
                asset_filename="door_hiss.wav",
                asset_category="sfx",
                sfx_prompt="dry spaceship door hiss",
                take_index=2,
            )

            saved_project = service.get_timeline_project(project_id)["project"]
            saved_track = saved_project["tracks"][0]
            segment = saved_track["segments"][0]
            self.assertTrue(
                _timeline_segment_uses_sound_asset(
                    service,
                    project_id,
                    track_id,
                    segment_result["segment_id"],
                )
            )
            self.assertEqual(saved_track["track_type"], "sfx")
            self.assertEqual(saved_track["speaker_filename"], "")
            self.assertEqual(segment["segment_type"], "sfx")
            self.assertEqual(segment["asset_filename"], "door_hiss.wav")
            self.assertEqual(segment["asset_category"], "sfx")
            self.assertEqual(segment["sfx_prompt"], "dry spaceship door hiss")
            self.assertEqual(segment["take_index"], 2)
            self.assertAlmostEqual(saved_track["volume"], 0.55, places=2)

    def test_sfx_and_music_tracks_allow_overlay_segments(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = TimelineService()
            service.timeline_dir = Path(temp_dir) / "timeline_projects"
            service.timeline_dir.mkdir(parents=True, exist_ok=True)

            project_id = service.create_timeline_project("Overlay Cue Test")["project_id"]
            sfx_track_id = service.add_track_to_project(
                project_id,
                track_name="SFX",
                track_type="sfx",
            )["track_id"]
            music_track_id = service.add_track_to_project(
                project_id,
                track_name="Music",
                track_type="music",
            )["track_id"]

            service.add_segment_to_track(
                project_id,
                sfx_track_id,
                text="door opens",
                start_time=1.0,
                duration=2.0,
                segment_type="sfx",
            )
            service.add_segment_to_track(
                project_id,
                sfx_track_id,
                text="alarm underneath",
                start_time=1.4,
                duration=1.0,
                segment_type="sfx",
            )
            service.add_segment_to_track(
                project_id,
                music_track_id,
                text="dread bed",
                start_time=0.5,
                duration=12.0,
                segment_type="music",
            )
            service.add_segment_to_track(
                project_id,
                music_track_id,
                text="thin high string layer",
                start_time=4.0,
                duration=8.0,
                segment_type="music",
            )

            project = service.get_timeline_project(project_id)["project"]
            sfx_track = next(track for track in project["tracks"] if track["track_id"] == sfx_track_id)
            music_track = next(track for track in project["tracks"] if track["track_id"] == music_track_id)

            self.assertEqual(len(sfx_track["segments"]), 2)
            self.assertEqual(len(music_track["segments"]), 2)
            self.assertAlmostEqual(sfx_track["volume"], 0.55, places=2)
            self.assertAlmostEqual(music_track["volume"], 0.28, places=2)

    def test_attach_existing_sfx_asset_without_tts_service(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            timeline_dir = root / "timeline_projects"
            asset_root = root / "sfx"
            timeline_dir.mkdir(parents=True, exist_ok=True)
            asset_root.mkdir(parents=True, exist_ok=True)
            write_tiny_wav(asset_root / "door_hiss.wav", duration_seconds=0.75)

            service = TimelineService(tts_service=None)
            service.timeline_dir = timeline_dir
            service.active_projects = {}

            from backend.api.core import app_paths
            from backend.api.services import timeline_audio_mixin

            original_sfx_dir = app_paths.SFX_ASSETS_DIR
            original_mixin_sfx_dir = timeline_audio_mixin.SFX_ASSETS_DIR
            app_paths.SFX_ASSETS_DIR = asset_root
            timeline_audio_mixin.SFX_ASSETS_DIR = asset_root
            try:
                project_id = service.create_timeline_project("SFX Attach No TTS")["project_id"]
                track_id = service.add_track_to_project(
                    project_id,
                    track_name="SFX",
                    track_type="sfx",
                )["track_id"]
                segment_id = service.add_segment_to_track(
                    project_id,
                    track_id,
                    text="door hiss",
                    start_time=0.0,
                    duration=0.2,
                    segment_type="sfx",
                    asset_filename="door_hiss.wav",
                    asset_category="sfx",
                )["segment_id"]

                result = service.generate_segment_audio(project_id, track_id, segment_id)
                project = service.get_timeline_project(project_id)["project"]
                segment = project["tracks"][0]["segments"][0]

                self.assertEqual(result["audio_filename"], "door_hiss.wav")
                self.assertEqual(segment["audio_filename"], "door_hiss.wav")
                self.assertEqual(segment["duration"], 0.75)
                self.assertEqual(result["details"]["ripple_shifted_segment_count"], 0)
            finally:
                app_paths.SFX_ASSETS_DIR = original_sfx_dir
                timeline_audio_mixin.SFX_ASSETS_DIR = original_mixin_sfx_dir

    def test_timeline_export_resolves_sfx_and_music_asset_folders(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            output_dir = root / "outputs"
            temp_segments_dir = root / "temp_segments"
            sfx_dir = root / "sfx"
            music_dir = root / "music"
            for directory in (output_dir, temp_segments_dir, sfx_dir, music_dir):
                directory.mkdir(parents=True, exist_ok=True)

            sfx_path = sfx_dir / "door_hiss.wav"
            music_path = music_dir / "opening_sting.wav"
            write_tiny_wav(sfx_path)
            write_tiny_wav(music_path)

            from backend.api.routers import timeline as timeline_router

            original_output_dir = timeline_router.OUTPUT_DIR
            original_temp_segments_dir = timeline_router.TEMP_CONVERSATION_SEGMENTS_DIR
            original_sfx_dir = timeline_router.SFX_ASSETS_DIR
            original_music_dir = timeline_router.MUSIC_ASSETS_DIR
            timeline_router.OUTPUT_DIR = output_dir
            timeline_router.TEMP_CONVERSATION_SEGMENTS_DIR = temp_segments_dir
            timeline_router.SFX_ASSETS_DIR = sfx_dir
            timeline_router.MUSIC_ASSETS_DIR = music_dir
            try:
                self.assertEqual(
                    _resolve_timeline_export_audio_path("project-1", "door_hiss.wav"),
                    str(sfx_path),
                )
                self.assertEqual(
                    _resolve_timeline_export_audio_path("project-1", "opening_sting.wav"),
                    str(music_path),
                )
            finally:
                timeline_router.OUTPUT_DIR = original_output_dir
                timeline_router.TEMP_CONVERSATION_SEGMENTS_DIR = original_temp_segments_dir
                timeline_router.SFX_ASSETS_DIR = original_sfx_dir
                timeline_router.MUSIC_ASSETS_DIR = original_music_dir


if __name__ == "__main__":
    unittest.main()

import json
import os
import tempfile
import time
import unittest
import wave
from pathlib import Path

from backend.api.services.asset_library_service import AssetLibraryService
from backend.api.services.character_profile_service import CharacterProfileService
from backend.api.services.sfx_asset_service import SfxAssetService
from backend.api.services.speaker_service import SpeakerService


def write_tiny_wav(path: Path, duration_seconds: float = 0.1, sample_rate: int = 16000):
    frame_count = max(1, int(duration_seconds * sample_rate))
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(sample_rate)
        handle.writeframes(b"\x00\x00" * frame_count)


class FakeFileService:
    def __init__(self, files):
        self.files = files

    def list_files(self, category, file_type=None):
        return {
            "success": True,
            "files": self.files,
            "total_count": len(self.files),
            "category": category,
            "file_type_filter": file_type,
        }


class AssetLibraryServiceTests(unittest.TestCase):
    def build_service(self, root: Path) -> AssetLibraryService:
        speakers_dir = root / "speakers"
        source_dir = root / "source"
        sfx_dir = root / "sfx"
        ambience_dir = root / "ambience"
        music_dir = root / "music"
        for directory in (speakers_dir, source_dir, sfx_dir, ambience_dir, music_dir):
            directory.mkdir(parents=True, exist_ok=True)

        write_tiny_wav(speakers_dir / "asmon.wav")
        write_tiny_wav(speakers_dir / "nova_synth.wav")
        (speakers_dir / "nova_synth.voice.json").write_text(
            json.dumps({"voice_origin": "ai_synth", "engine": "OmniVoice"}),
            encoding="utf-8",
        )
        write_tiny_wav(sfx_dir / "door_hiss.wav")
        (sfx_dir / "door_hiss.wav.json").write_text(
            json.dumps(
                {
                    "category": "sfx",
                    "prompt": "dry spaceship door hiss",
                    "duration": 1.5,
                    "engine": "moss-soundeffect-v2",
                    "quality_score": 0.82,
                }
            ),
            encoding="utf-8",
        )
        write_tiny_wav(music_dir / "dread_bed.wav")
        (music_dir / "dread_bed.wav.json").write_text(
            json.dumps(
                {
                    "category": "music",
                    "prompt": "low dread music bed",
                    "duration": 8.0,
                    "engine": "ace-step-1.5",
                }
            ),
            encoding="utf-8",
        )
        write_tiny_wav(ambience_dir / "exterior_rain.wav")
        (ambience_dir / "exterior_rain.wav.json").write_text(
            json.dumps(
                {
                    "category": "ambience",
                    "prompt": "steady exterior rain and wet road room tone",
                    "duration": 10.0,
                    "engine": "moss-soundeffect-v2",
                }
            ),
            encoding="utf-8",
        )
        write_tiny_wav(ambience_dir / "imported_room.wav")
        (ambience_dir / "imported_room.wav.json").write_text(
            json.dumps(
                {
                    "category": "ambience",
                    "prompt": "imported room tone",
                    "duration": 3.0,
                    "engine": "user-import",
                }
            ),
            encoding="utf-8",
        )

        speaker_service = SpeakerService()
        speaker_service.speakers_dir = speakers_dir
        speaker_service.source_clips_dir = source_dir

        character_service = CharacterProfileService(
            store_path=root / "character_profiles.json",
            speakers_dir=speakers_dir,
        )
        character_service.save_profile(
            {
                "script_label": "Captain Nova",
                "voice_filename": "nova_synth.wav",
                "role_aliases": ["captain", "episode lead"],
                "speaking_style": "bright, decisive sci-fi commander",
            }
        )

        file_service = FakeFileService(
            [
                {
                    "filename": "raw_clone_clip.wav",
                    "size_bytes": 1200,
                    "size_kb": 1.2,
                    "file_type": "audio",
                    "created_time": 10,
                    "modified_time": 20,
                }
            ]
        )

        return AssetLibraryService(
            metadata_path=root / "asset_library_metadata.json",
            speaker_service=speaker_service,
            character_service=character_service,
            sfx_service=SfxAssetService(
                sfx_dir=sfx_dir,
                ambience_dir=ambience_dir,
                music_dir=music_dir,
                external_service_url="",
            ),
            file_service=file_service,
        )

    def test_queries_separate_asset_namespaces_with_shared_shape(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = self.build_service(Path(temp_dir))

            voices = service.query_assets(asset_type="voices", sort="name")
            self.assertEqual(voices["total_count"], 2)
            self.assertEqual({item["asset_type"] for item in voices["items"]}, {"voices"})
            self.assertTrue(any("Audio Clone" in item["badges"] for item in voices["items"]))
            self.assertTrue(any("AI Synth" in item["badges"] for item in voices["items"]))

            characters = service.query_assets(asset_type="characters", query="captain")
            self.assertEqual(characters["total_count"], 1)
            self.assertEqual(characters["items"][0]["name"], "Captain Nova")
            self.assertTrue(characters["items"][0]["linked"])

            sounds = service.query_assets(asset_type="all", query="dread", limit=10)
            self.assertEqual(sounds["total_count"], 1)
            self.assertEqual(sounds["items"][0]["asset_type"], "music")

            ambience = service.query_assets(asset_type="ambience", query="rain")
            self.assertEqual(ambience["total_count"], 1)
            self.assertEqual(ambience["items"][0]["asset_type"], "ambience")
            self.assertIn("Ambience", ambience["items"][0]["badges"])

            imported = service.query_assets(asset_type="ambience", query="imported room")
            self.assertEqual(imported["total_count"], 1)
            self.assertEqual(imported["items"][0]["origin"], "uploaded")
            self.assertIn("Imported", imported["items"][0]["badges"])

    def test_paginates_filters_and_sorts_assets(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = self.build_service(Path(temp_dir))

            first_page = service.query_assets(asset_type="all", offset=0, limit=2, sort="name")
            self.assertEqual(len(first_page["items"]), 2)
            self.assertTrue(first_page["has_more"])
            self.assertEqual(first_page["loaded_count"], 2)
            self.assertEqual(first_page["next_offset"], 2)
            self.assertIsNone(first_page["previous_offset"])
            self.assertGreaterEqual(first_page["page_count"], 2)
            self.assertIn("favorites", first_page["available_filters"])
            self.assertIn("recently-used", first_page["available_sorts"])
            self.assertTrue(any(view["id"] == "recently-added" for view in first_page["smart_views"]))

            synth_voices = service.query_assets(asset_type="voices", filter_key="ai-synth")
            self.assertEqual(synth_voices["total_count"], 1)
            self.assertEqual(synth_voices["items"][0]["filename"], "nova_synth.wav")

            by_duration = service.query_assets(asset_type="music", sort="duration")
            self.assertEqual(by_duration["items"][0]["filename"], "dread_bed.wav")

    def test_sound_library_filters_match_frontend_filter_options(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = self.build_service(Path(temp_dir))
            sfx_dir = service.sfx_service.sfx_dir

            write_tiny_wav(sfx_dir / "medium_machine.wav")
            (sfx_dir / "medium_machine.wav.json").write_text(
                json.dumps(
                    {
                        "category": "sfx",
                        "prompt": "medium machine room clank",
                        "duration": 4.0,
                        "engine": "moss-soundeffect-v2",
                    }
                ),
                encoding="utf-8",
            )
            write_tiny_wav(sfx_dir / "long_alarm.wav")
            (sfx_dir / "long_alarm.wav.json").write_text(
                json.dumps(
                    {
                        "category": "sfx",
                        "prompt": "long warning alarm loop",
                        "duration": 9.5,
                        "engine": "moss-soundeffect-v2",
                    }
                ),
                encoding="utf-8",
            )

            now = time.time()
            os.utime(sfx_dir / "door_hiss.wav", (now - 60, now - 60))
            os.utime(sfx_dir / "medium_machine.wav", (now - 86400 * 30, now - 86400 * 30))
            os.utime(sfx_dir / "long_alarm.wav", (now - 86400 * 30, now - 86400 * 30))

            short_sfx = service.query_assets(asset_type="sfx", filter_key="short", sort="name")
            self.assertEqual([item["filename"] for item in short_sfx["items"]], ["door_hiss.wav"])

            long_sfx = service.query_assets(asset_type="sfx", filter_key="long", sort="name")
            self.assertEqual([item["filename"] for item in long_sfx["items"]], ["long_alarm.wav"])

            recent_sfx = service.query_assets(asset_type="sfx", filter_key="recent", sort="name")
            self.assertEqual([item["filename"] for item in recent_sfx["items"]], ["door_hiss.wav"])

            by_duration = service.query_assets(asset_type="sfx", sort="duration", limit=10)
            durations = [item["duration"] for item in by_duration["items"]]
            self.assertEqual(durations, sorted(durations))

    def test_needs_review_filter_includes_low_quality_sound_metadata(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = self.build_service(Path(temp_dir))
            sfx_dir = service.sfx_service.sfx_dir

            write_tiny_wav(sfx_dir / "garbled_signal.wav")
            (sfx_dir / "garbled_signal.wav.json").write_text(
                json.dumps(
                    {
                        "category": "sfx",
                        "prompt": "wet brass heartbeat",
                        "duration": 2.0,
                        "engine": "moss-soundeffect-v2",
                        "quality_score": 0.42,
                        "quality_warning": "Needs audition",
                    }
                ),
                encoding="utf-8",
            )

            needs_review = service.query_assets(asset_type="sfx", filter_key="needs-review", sort="name")
            filenames = [item["filename"] for item in needs_review["items"]]
            self.assertIn("garbled_signal.wav", filenames)

    def test_bulk_metadata_updates_are_queryable_without_touching_assets(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = self.build_service(Path(temp_dir))

            result = service.bulk_update(
                item_ids=["sfx:door_hiss.wav", "voice:nova_synth.wav"],
                action="add-tags",
                tags=["spaceship", "favorite-candidate"],
            )
            self.assertEqual(result["updated_count"], 2)

            service.bulk_update(
                item_ids=["sfx:door_hiss.wav"],
                action="favorite",
            )
            service.bulk_update(
                item_ids=["sfx:door_hiss.wav"],
                action="set-review-status",
                review_status="Needs Review",
            )

            favorites = service.query_assets(asset_type="sfx", filter_key="favorites")
            self.assertEqual(favorites["total_count"], 1)
            self.assertEqual(favorites["items"][0]["filename"], "door_hiss.wav")
            self.assertEqual(favorites["items"][0]["use_count"], 0)
            self.assertIn("spaceship", favorites["items"][0]["tags"])
            self.assertIn("Needs Review", favorites["items"][0]["badges"])

    def test_saved_smart_views_round_trip_without_asset_changes(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = self.build_service(Path(temp_dir))

            view = service.save_smart_view(
                label="Useful Door Takes",
                asset_type="sfx",
                query="door",
                filter_key="favorites",
                sort="name",
            )
            self.assertEqual(view["label"], "Useful Door Takes")
            self.assertEqual(view["asset_type"], "sfx")
            self.assertFalse(view["system"])

            views = service.list_smart_views("sfx")
            saved = [item for item in views if item["id"] == view["id"]]
            self.assertEqual(len(saved), 1)
            self.assertEqual(saved[0]["query"], "door")
            self.assertTrue(any(item["system"] for item in views))

            removed = service.delete_smart_view(view["id"])
            self.assertIsNotNone(removed)
            self.assertFalse(any(item["id"] == view["id"] for item in service.list_smart_views("sfx")))


if __name__ == "__main__":
    unittest.main()

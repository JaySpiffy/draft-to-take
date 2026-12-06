import json
import tempfile
import unittest
from pathlib import Path

from backend.api.exceptions import FileNotFoundError, ValidationError
from backend.api.services.character_profile_service import CharacterProfileService


class CharacterProfileServiceTests(unittest.TestCase):
    def test_character_profile_requires_existing_voice_and_saves_guidance(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            speakers_dir = root / "speakers"
            speakers_dir.mkdir()
            (speakers_dir / "Nova.wav").write_bytes(b"RIFF")
            store_path = root / "character_profiles.json"
            service = CharacterProfileService(store_path=store_path, speakers_dir=speakers_dir)

            profile = service.save_profile(
                {
                    "script_label": "Captain Nova",
                    "voice_filename": "Nova.wav",
                    "role_aliases": "commander, narrator",
                    "speaking_style": "deadpan and clipped",
                    "rhythm": "short bursts",
                    "example_lines": ["Status report: the asteroid is rude."],
                    "catchphrases": "opens with technically speaking",
                    "avoid_wording": "avoid heroic speeches",
                    "comedy_function": "dry straight man",
                    "emotional_range": "calm until the ship starts arguing",
                    "relationship_notes": "protective of the rookie",
                    "scene_role": "mission commander",
                    "best_use": "mission control",
                }
            )

            self.assertEqual(profile["script_label"], "Captain Nova")
            self.assertEqual(profile["voice_filename"], "Nova.wav")
            self.assertEqual(profile["role_aliases"], ["commander", "narrator"])
            self.assertEqual(profile["example_lines"], ["Status report: the asteroid is rude."])
            self.assertEqual(profile["catchphrases"], "opens with technically speaking")
            self.assertEqual(profile["avoid_wording"], "avoid heroic speeches")
            self.assertEqual(profile["comedy_function"], "dry straight man")
            self.assertEqual(profile["emotional_range"], "calm until the ship starts arguing")
            self.assertEqual(profile["relationship_notes"], "protective of the rookie")
            self.assertEqual(profile["scene_role"], "mission commander")
            self.assertEqual(profile["best_use"], "mission control")
            self.assertNotIn("tts_limits", profile)
            self.assertNotIn("blocked_use", profile)
            self.assertTrue(profile["voice_exists"])
            self.assertEqual(service.list_profiles()[0]["id"], profile["id"])
            saved = json.loads(store_path.read_text(encoding="utf-8"))["characters"][0]
            self.assertNotIn("tts_limits", saved)
            self.assertNotIn("blocked_use", saved)

    def test_character_profile_rejects_missing_voice(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            speakers_dir = root / "speakers"
            speakers_dir.mkdir()
            service = CharacterProfileService(store_path=root / "profiles.json", speakers_dir=speakers_dir)

            with self.assertRaises(FileNotFoundError):
                service.save_profile({"script_label": "Ghost", "voice_filename": "Missing.wav"})

    def test_character_profile_requires_script_label(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            speakers_dir = root / "speakers"
            speakers_dir.mkdir()
            (speakers_dir / "Voice.wav").write_bytes(b"RIFF")
            service = CharacterProfileService(store_path=root / "profiles.json", speakers_dir=speakers_dir)

            with self.assertRaises(ValidationError):
                service.save_profile({"voice_filename": "Voice.wav"})


if __name__ == "__main__":
    unittest.main()

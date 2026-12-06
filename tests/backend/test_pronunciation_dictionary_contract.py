import ast
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from backend.api.services.pronunciation_dictionary_service import (
    PronunciationDictionaryService,
    apply_pronunciation_entries,
    merge_pronunciation_entries,
)
from backend.api.services.timeline_service import TimelineService
from backend.api.services.tts_service import TTSService
import backend.api.services.tts_service as tts_service_module


class RecordingTTSCore:
    def __init__(self):
        self.calls = []

    def infer(self, **kwargs):
        self.calls.append(kwargs)
        output_path = Path(kwargs["output_path"])
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.touch()
        return str(output_path)


class RecordingTimelineTTSService:
    def __init__(self):
        self.calls = []

    def generate_single_tts(self, **kwargs):
        self.calls.append(kwargs)
        return {
            "success": True,
            "audio_filename": "generated.wav",
            "audio_path": "",
            "spoken_text": "jay-son",
            "pronunciation_matches": [
                {
                    "id": "project-json",
                    "source": "JSON",
                    "replacement": "jay-son",
                    "scope": "project",
                    "count": 1,
                }
            ],
        }


class PronunciationDictionaryContractTests(unittest.TestCase):
    def test_backend_entrypoint_imports_the_registered_pronunciation_router(self):
        main_path = Path(__file__).resolve().parents[2] / "backend" / "main.py"
        tree = ast.parse(main_path.read_text(encoding="utf-8-sig"))
        router_imports = {
            alias.name
            for node in ast.walk(tree)
            if isinstance(node, ast.ImportFrom) and node.module == "backend.api.routers"
            for alias in node.names
        }

        self.assertIn("pronunciations", router_imports)

    def test_longest_match_is_deterministic_and_replacements_do_not_cascade(self):
        rules = [
            {
                "id": "short",
                "source": "New",
                "replacement": "Old",
                "enabled": True,
                "whole_word": True,
                "case_sensitive": False,
            },
            {
                "id": "long",
                "source": "New York",
                "replacement": "NYC",
                "enabled": True,
                "whole_word": True,
                "case_sensitive": False,
            },
            {
                "id": "cascade",
                "source": "NYC",
                "replacement": "Manhattan",
                "enabled": True,
                "whole_word": True,
                "case_sensitive": False,
            },
        ]

        spoken_text, matches = apply_pronunciation_entries("New York and New", rules)

        self.assertEqual(spoken_text, "NYC and Old")
        self.assertEqual([match["id"] for match in matches], ["long", "short"])

    def test_whole_word_and_case_sensitive_rules_are_respected(self):
        rules = [
            {
                "id": "sql",
                "source": "SQL",
                "replacement": "sequel",
                "enabled": True,
                "whole_word": True,
                "case_sensitive": True,
            }
        ]

        spoken_text, matches = apply_pronunciation_entries("SQL sql SQLAlchemy", rules)

        self.assertEqual(spoken_text, "sequel sql SQLAlchemy")
        self.assertEqual(matches[0]["count"], 1)

    def test_project_rule_overrides_global_rule_with_the_same_source(self):
        merged = merge_pronunciation_entries(
            [{"id": "global", "source": "JSON", "replacement": "jay-sawn"}],
            [{"id": "project", "source": "json", "replacement": "jay-son"}],
        )

        self.assertEqual(len(merged), 1)
        self.assertEqual(merged[0]["id"], "project")
        self.assertEqual(merged[0]["scope"], "project")

    def test_global_dictionary_round_trips_through_its_owned_file(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = PronunciationDictionaryService(Path(temp_dir) / "global.json")
            saved = service.save_global_entries(
                [{"id": "api", "source": "API", "replacement": "A P I"}]
            )

            self.assertEqual(service.list_global_entries(), saved)
            self.assertEqual(service.apply("The API works.")["spoken_text"], "The A P I works.")

    def test_tts_receives_spoken_text_but_returns_the_authored_text(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            speakers_dir = temp_path / "speakers"
            output_dir = temp_path / "outputs"
            speakers_dir.mkdir()
            (speakers_dir / "voice.wav").touch()
            dictionary = PronunciationDictionaryService(temp_path / "global.json")
            dictionary.save_global_entries(
                [{"id": "global-json", "source": "JSON", "replacement": "jay-sawn"}]
            )
            core = RecordingTTSCore()
            service = TTSService(tts_core=core)

            with (
                patch.object(tts_service_module, "SPEAKERS_DIR", speakers_dir),
                patch.object(tts_service_module, "OUTPUT_DIR", output_dir),
                patch.object(tts_service_module, "pronunciation_dictionary_service", dictionary),
            ):
                result = service.generate_single_tts(
                    speaker_filename="voice.wav",
                    text="JSON is visible.",
                    pronunciation_entries=[
                        {
                            "id": "project-json",
                            "source": "JSON",
                            "replacement": "jay-son",
                        }
                    ],
                )

            self.assertEqual(core.calls[0]["text"], "jay-son is visible.")
            self.assertEqual(result["text"], "JSON is visible.")
            self.assertEqual(result["spoken_text"], "jay-son is visible.")
            self.assertEqual(result["pronunciation_matches"][0]["scope"], "project")

    def test_timeline_generation_passes_project_rules_and_persists_match_metadata(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            tts_service = RecordingTimelineTTSService()
            service = TimelineService(tts_service=tts_service)
            service.timeline_dir = Path(temp_dir) / "timelines"
            service.timeline_dir.mkdir()
            project_id = "pronunciation-project"
            project_rule = {
                "id": "project-json",
                "source": "JSON",
                "replacement": "jay-son",
                "case_sensitive": False,
                "whole_word": True,
                "enabled": True,
                "scope": "project",
            }
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Pronunciation test",
                    "tracks": [
                        {
                            "track_id": "track-1",
                            "track_name": "Narrator",
                            "track_type": "dialogue",
                            "speaker_filename": "voice.wav",
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                            "segments": [
                                {
                                    "segment_id": "segment-1",
                                    "text": "JSON is visible.",
                                    "speaker_filename": "voice.wav",
                                    "segment_type": "dialogue",
                                    "start_time": 0.0,
                                    "duration": 1.0,
                                    "emotion_control_method": "from_speaker",
                                }
                            ],
                        }
                    ],
                    "pronunciation_entries": [project_rule],
                    "total_duration": 1.0,
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            result = service.generate_segment_audio(project_id, "track-1", "segment-1")

            self.assertEqual(tts_service.calls[0]["pronunciation_entries"], [project_rule])
            segment = service.active_projects[project_id]["project"]["tracks"][0]["segments"][0]
            self.assertEqual(segment["text"], "JSON is visible.")
            self.assertEqual(segment["spoken_text"], "jay-son")
            self.assertEqual(segment["pronunciation_matches"], result["pronunciation_matches"])


if __name__ == "__main__":
    unittest.main()

import tempfile
import unittest
from pathlib import Path

from backend.api.core.tts_text import normalize_tts_spoken_text
import backend.api.services.tts_service as tts_service_module
from backend.api.services.tts_service import TTSService


class RecordingTTS:
    def __init__(self):
        self.calls = []

    def infer(self, **kwargs):
        self.calls.append(kwargs)
        return kwargs["output_path"]


class TtsSpokenTextContractTests(unittest.TestCase):
    def test_normalizer_expands_common_contractions_and_removes_markup(self):
        text = 'We\u2019re *not* saying "it\u2019ll crash" -- I\u2019m calm.'

        normalized = normalize_tts_spoken_text(text)

        self.assertEqual(normalized, "We are not saying it will crash, I am calm.")

    def test_normalizer_keeps_common_question_tags_and_is_contractions_natural(self):
        text = "The printer\u2019s promoted, but it\u2019s already asking for synergy, won\u2019t it?"

        normalized = normalize_tts_spoken_text(text)

        self.assertEqual(
            normalized,
            "The printer is promoted, but it is already asking for synergy, will it not?",
        )

    def test_tts_service_keeps_display_text_but_sends_normalized_text_to_model(self):
        original_speakers_dir = tts_service_module.SPEAKERS_DIR
        original_output_dir = tts_service_module.OUTPUT_DIR

        with tempfile.TemporaryDirectory() as temp_root:
            temp_path = Path(temp_root)
            speakers_dir = temp_path / "speakers"
            output_dir = temp_path / "outputs"
            speakers_dir.mkdir()
            output_dir.mkdir()
            (speakers_dir / "Voice.wav").write_bytes(b"RIFF")

            tts_service_module.SPEAKERS_DIR = speakers_dir
            tts_service_module.OUTPUT_DIR = output_dir
            fake_tts = RecordingTTS()
            service = TTSService(tts_core=fake_tts)

            try:
                result = service.generate_single_tts(
                    speaker_filename="Voice.wav",
                    text="I\u2019m sure the manager\u2019s printer won\u2019t panic.",
                )
            finally:
                tts_service_module.SPEAKERS_DIR = original_speakers_dir
                tts_service_module.OUTPUT_DIR = original_output_dir

        self.assertEqual(fake_tts.calls[0]["text"], "I am sure the managers printer will not panic.")
        self.assertEqual(result["text"], "I\u2019m sure the manager\u2019s printer won\u2019t panic.")
        self.assertEqual(result["spoken_text"], "I am sure the managers printer will not panic.")
        self.assertTrue(result["generation_parameters"]["text_normalized"])


if __name__ == "__main__":
    unittest.main()

import math
import tempfile
import unittest
import wave
from pathlib import Path

import numpy as np

from backend.api.core.audio_quality_judge import (
    analyze_audio_health,
    build_quality_judge_report,
    estimate_expected_duration_seconds,
)


def write_wav(path: Path, samples: np.ndarray, sample_rate: int = 16000) -> None:
    pcm = np.clip(samples, -1.0, 1.0)
    pcm = (pcm * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(pcm.tobytes())


class AudioQualityJudgeTests(unittest.TestCase):
    def test_expected_duration_uses_text_word_count(self):
        duration = estimate_expected_duration_seconds("This is a short line.")

        self.assertIsNotNone(duration)
        self.assertGreater(duration, 1.0)
        self.assertLess(duration, 4.0)

    def test_healthy_audio_has_no_basic_failure_flags(self):
        with tempfile.TemporaryDirectory() as temp_root:
            path = Path(temp_root) / "healthy.wav"
            sample_rate = 16000
            timeline = np.arange(sample_rate * 2, dtype=np.float32) / sample_rate
            samples = 0.25 * np.sin(2.0 * math.pi * 220.0 * timeline)
            write_wav(path, samples, sample_rate)

            health = analyze_audio_health(path, intended_text="This line sounds normal today.")

        self.assertGreaterEqual(health["health_score"], 0.8)
        self.assertFalse(health["flags"]["clipping"])
        self.assertFalse(health["flags"]["near_silent"])

    def test_long_or_rushed_lines_are_flagged_for_review(self):
        with tempfile.TemporaryDirectory() as temp_root:
            path = Path(temp_root) / "rushed.wav"
            sample_rate = 16000
            timeline = np.arange(sample_rate, dtype=np.float32) / sample_rate
            samples = 0.2 * np.sin(2.0 * math.pi * 220.0 * timeline)
            write_wav(path, samples, sample_rate)

            health = analyze_audio_health(
                path,
                intended_text=(
                    "This line is deliberately much too long for one generated take because "
                    "it keeps packing extra words into the same breath instead of splitting naturally."
                ),
            )

        self.assertTrue(health["flags"]["line_too_long"])
        self.assertTrue(health["flags"]["duration_too_short"])
        self.assertLess(health["health_score"], 0.9)

    def test_clipped_audio_is_marked_for_regeneration(self):
        with tempfile.TemporaryDirectory() as temp_root:
            path = Path(temp_root) / "clipped.wav"
            samples = np.ones(16000, dtype=np.float32)
            write_wav(path, samples)

            report = build_quality_judge_report(
                path,
                intended_text="This should not clip.",
                similarity_result={"similarity": 0.85, "backend_used": "speechbrain"},
                robotic_score=0.1,
            )

        self.assertTrue(report["audio_health"]["flags"]["clipping"])
        self.assertEqual(report["verdict"], "regenerate")

    def test_weak_similarity_is_marked_for_regeneration(self):
        with tempfile.TemporaryDirectory() as temp_root:
            path = Path(temp_root) / "weak_match.wav"
            sample_rate = 16000
            timeline = np.arange(sample_rate * 2, dtype=np.float32) / sample_rate
            samples = 0.2 * np.sin(2.0 * math.pi * 180.0 * timeline)
            write_wav(path, samples, sample_rate)

            report = build_quality_judge_report(
                path,
                intended_text="This is a clean but wrong voice.",
                similarity_result={"similarity": 0.32, "backend_used": "speechbrain"},
                robotic_score=0.15,
            )

        self.assertEqual(report["verdict"], "regenerate")
        self.assertIn("speaker_similarity", report["scores"])
        self.assertTrue(any("Voice match is weak" in note for note in report["recommendations"]))

    def test_isolated_full_scale_peaks_do_not_count_as_clipping(self):
        with tempfile.TemporaryDirectory() as temp_root:
            path = Path(temp_root) / "isolated_peak.wav"
            sample_rate = 16000
            timeline = np.arange(sample_rate * 2, dtype=np.float32) / sample_rate
            samples = 0.2 * np.sin(2.0 * math.pi * 180.0 * timeline)
            samples[8000] = 1.0
            write_wav(path, samples, sample_rate)

            health = analyze_audio_health(path, intended_text="A clean take with one isolated peak.")

        self.assertFalse(health["flags"]["clipping"])
        self.assertFalse(health["flags"]["too_loud"])
        self.assertGreaterEqual(health["health_score"], 0.9)

    def test_short_line_similarity_is_advisory_not_an_auto_retry(self):
        with tempfile.TemporaryDirectory() as temp_root:
            path = Path(temp_root) / "short_line.wav"
            sample_rate = 16000
            timeline = np.arange(int(sample_rate * 1.2), dtype=np.float32) / sample_rate
            samples = 0.2 * np.sin(2.0 * math.pi * 180.0 * timeline)
            write_wav(path, samples, sample_rate)

            report = build_quality_judge_report(
                path,
                intended_text="Stay close.",
                similarity_result={"similarity": 0.28, "backend_used": "speechbrain"},
                robotic_score=0.1,
            )

        self.assertEqual(report["verdict"], "review")
        self.assertFalse(report["retry_recommended"])
        self.assertFalse(report["speaker_similarity_reliable"])
        self.assertTrue(any("too short" in note for note in report["recommendations"]))

    def test_long_script_advice_does_not_fail_otherwise_healthy_audio(self):
        with tempfile.TemporaryDirectory() as temp_root:
            path = Path(temp_root) / "long_but_healthy.wav"
            sample_rate = 16000
            timeline = np.arange(sample_rate * 10, dtype=np.float32) / sample_rate
            samples = 0.2 * np.sin(2.0 * math.pi * 180.0 * timeline)
            write_wav(path, samples, sample_rate)

            text = " ".join(["word"] * 24)
            report = build_quality_judge_report(
                path,
                intended_text=text,
                similarity_result={"similarity": 0.85, "backend_used": "speechbrain"},
                robotic_score=0.1,
            )

        self.assertTrue(report["audio_health"]["flags"]["line_too_long"])
        self.assertEqual(report["verdict"], "pass")
        self.assertFalse(report["retry_recommended"])

    def test_borderline_similarity_requests_review_without_forcing_retry(self):
        with tempfile.TemporaryDirectory() as temp_root:
            path = Path(temp_root) / "borderline_match.wav"
            sample_rate = 16000
            timeline = np.arange(sample_rate * 4, dtype=np.float32) / sample_rate
            samples = 0.2 * np.sin(2.0 * math.pi * 180.0 * timeline)
            write_wav(path, samples, sample_rate)

            report = build_quality_judge_report(
                path,
                intended_text="This clean line needs a human voice check.",
                similarity_result={"similarity": 0.59, "backend_used": "speechbrain"},
                robotic_score=0.1,
            )

        self.assertEqual(report["verdict"], "review")
        self.assertFalse(report["retry_recommended"])
        self.assertTrue(any("slightly below target" in note for note in report["recommendations"]))


if __name__ == "__main__":
    unittest.main()

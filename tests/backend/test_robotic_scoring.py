import unittest

from backend.api.core import audio_processing


class RoboticScoringTests(unittest.TestCase):
    def test_robotic_score_penalizes_monotone_and_rushed_profiles(self):
        natural = audio_processing._calculate_robotic_speech_score(
            pitch_variability=2.2,
            flux_variability=0.55,
            energy_variability=0.42,
            zcr_variability=0.31,
            onset_rate=3.4,
        )
        monotone = audio_processing._calculate_robotic_speech_score(
            pitch_variability=0.25,
            flux_variability=0.14,
            energy_variability=0.08,
            zcr_variability=0.07,
            onset_rate=3.2,
        )
        rushed = audio_processing._calculate_robotic_speech_score(
            pitch_variability=1.1,
            flux_variability=1.2,
            energy_variability=0.18,
            zcr_variability=0.16,
            onset_rate=6.8,
        )

        self.assertGreater(monotone, natural)
        self.assertGreater(rushed, natural)
        self.assertLess(natural, 0.35)
        self.assertGreater(monotone, 0.55)
        self.assertGreater(rushed, 0.45)

    def test_robotic_score_stays_inside_unit_interval(self):
        score = audio_processing._calculate_robotic_speech_score(
            pitch_variability=None,
            flux_variability=99.0,
            energy_variability=0.0,
            zcr_variability=0.0,
            onset_rate=99.0,
        )

        self.assertGreaterEqual(score, 0.0)
        self.assertLessEqual(score, 1.0)


if __name__ == "__main__":
    unittest.main()

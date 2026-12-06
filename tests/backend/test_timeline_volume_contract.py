import unittest

from backend.api.routers.timeline import _timeline_export_volume_metadata
from backend.api.services.timeline_service import TimelineService


class TimelineVolumeContractTests(unittest.TestCase):
    def test_export_mix_multiplies_track_and_segment_volume(self):
        metadata = _timeline_export_volume_metadata(
            {"volume": 0.4},
            {"volume": 0.75},
        )

        self.assertAlmostEqual(metadata["track_volume"], 0.4)
        self.assertAlmostEqual(metadata["segment_volume"], 0.75)
        self.assertAlmostEqual(metadata["effective_volume"], 0.3)

    def test_export_mix_defaults_missing_segment_volume_to_full_level(self):
        metadata = _timeline_export_volume_metadata(
            {"volume": 0.55},
            {},
        )

        self.assertAlmostEqual(metadata["track_volume"], 0.55)
        self.assertAlmostEqual(metadata["segment_volume"], 1.0)
        self.assertAlmostEqual(metadata["effective_volume"], 0.55)

    def test_export_mix_clamps_out_of_range_saved_values(self):
        metadata = _timeline_export_volume_metadata(
            {"volume": -1},
            {"volume": 9},
        )

        self.assertAlmostEqual(metadata["track_volume"], 0.0)
        self.assertAlmostEqual(metadata["segment_volume"], 2.0)
        self.assertAlmostEqual(metadata["effective_volume"], 0.0)

    def test_track_volume_service_rejects_values_above_contract(self):
        service = TimelineService()
        service.active_projects["project-1"] = {
            "project": {
                "project_id": "project-1",
                "tracks": [
                    {
                        "track_id": "track-1",
                        "track_name": "Voice",
                        "volume": 1.0,
                        "segments": [],
                    },
                ],
            },
            "updated_at": 0,
        }

        with self.assertRaises(Exception):
            service.update_track_volume("project-1", "track-1", 2.5)


if __name__ == "__main__":
    unittest.main()

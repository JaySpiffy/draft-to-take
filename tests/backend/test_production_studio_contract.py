import asyncio
import copy
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from pydantic import ValidationError as PydanticValidationError

from backend.api.models import (
    ProductionStudioState,
    ProductionStudioStateUpdateRequest,
)
from backend.api.routers.timeline import (
    get_timeline_project_production_studio,
    update_timeline_project_production_studio,
)
from backend.api.services.timeline_service import TimelineService


def build_production_state():
    return {
        "schema_version": 1,
        "reference_packs": [
            {
                "reference_pack_id": "pack-ishmael-v1",
                "name": "Ishmael identity",
                "revision": 1,
                "approved": True,
                "references": [
                    {
                        "reference_id": "ref-ishmael-front",
                        "asset_kind": "generated",
                        "filename": "ishmael-front.png",
                        "content_hash": "sha256:actor-front",
                        "view_label": "front portrait",
                        "approved": True,
                        "locked": True,
                        "ownership": {"owner": "project"},
                        "generation_provenance": {"provider_id": "fixture-provider"},
                    }
                ],
            }
        ],
        "elements": [
            {
                "element_id": "actor-ishmael",
                "element_type": "actor",
                "name": "Ishmael",
                "description": "A young sailor in a weathered wool coat.",
                "reference_pack_id": "pack-ishmael-v1",
                "approved": True,
            },
            {
                "element_id": "location-open-sea",
                "element_type": "location",
                "name": "Open sea",
            },
            {
                "element_id": "wardrobe-sailor-coat",
                "element_type": "wardrobe",
                "name": "Sailor coat",
            },
            {
                "element_id": "prop-lantern",
                "element_type": "prop",
                "name": "Storm lantern",
            },
            {
                "element_id": "vehicle-pequod",
                "element_type": "vehicle",
                "name": "Pequod",
                "traits": {"silhouette": "three masts and dark whaling hull"},
            },
            {
                "element_id": "object-whalebone",
                "element_type": "object",
                "name": "Whalebone rail",
            },
            {
                "element_id": "style-period-cinema",
                "element_type": "style",
                "name": "Period maritime cinema",
            },
        ],
        "role_castings": [
            {
                "casting_id": "casting-ishmael",
                "role_label": "Ishmael",
                "voice_filename": "ishmael-voice.wav",
                "visual_actor_id": "actor-ishmael",
            }
        ],
        "shots": [
            {
                "shot_id": "shot-001",
                "script_canvas_scene_id": "scene-001",
                "script_canvas_line_ids": ["line-001"],
                "timeline_segment_ids": ["segment-001"],
                "start_time_hint": 0.0,
                "duration_hint": 4.0,
                "role_actor_assignments": {"Ishmael": "actor-ishmael"},
                "location_ids": ["location-open-sea"],
                "wardrobe_ids": ["wardrobe-sailor-coat"],
                "prop_ids": ["prop-lantern"],
                "vehicle_ids": ["vehicle-pequod"],
                "object_ids": ["object-whalebone"],
                "style_ids": ["style-period-cinema"],
                "framing": "medium wide",
                "camera_movement": "slow push in",
                "action": "Ishmael grips the rail while the Pequod rises over a swell.",
                "provider_id": "fixture-video-provider",
                "model_id": "fixture/model",
                "take_ids": ["take-shot-001-a"],
                "approved_take_id": "take-shot-001-a",
                "continuity_status": "passed",
            }
        ],
        "visual_takes": [
            {
                "take_id": "take-shot-001-a",
                "shot_id": "shot-001",
                "asset_filename": "shot-001-take-a.mp4",
                "media_type": "video",
                "duration": 4.0,
                "reference_ids": ["ref-ishmael-front"],
                "reference_hashes": ["sha256:actor-front"],
                "provider_id": "fixture-video-provider",
                "model_id": "fixture/model",
                "licence_provenance": {"registry_entry": "fixture/model"},
                "seed": 42,
                "review_state": "approved",
            }
        ],
        "continuity_reviews": [
            {
                "review_id": "review-shot-001-a",
                "shot_id": "shot-001",
                "take_id": "take-shot-001-a",
                "compared_element_ids": ["actor-ishmael", "vehicle-pequod"],
                "compared_reference_ids": ["ref-ishmael-front"],
                "face_body_score": 0.91,
                "object_score": 0.88,
                "overall_score": 0.89,
                "status": "passed",
                "reviewer_decision": "Approved by editor",
            }
        ],
        "visual_bible": {
            "aspect_ratio": "16:9",
            "palette": ["storm blue", "weathered timber", "lantern amber"],
            "lighting": "Overcast daylight with practical lantern warmth.",
            "camera_language": "Measured period-drama compositions.",
            "style_element_id": "style-period-cinema",
            "negative_prompt": "modern ships, modern clothing, repeated frames",
        },
    }


class ProductionStudioContractTests(unittest.TestCase):
    def make_service(self, root: Path) -> TimelineService:
        service = TimelineService()
        service.timeline_dir = root / "timeline_projects"
        service.timeline_dir.mkdir(parents=True, exist_ok=True)
        return service

    def test_existing_project_gets_empty_version_one_state(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = self.make_service(Path(temp_dir))
            project_id = "legacy-project"
            service.active_projects[project_id] = {
                "project": {
                    "project_id": project_id,
                    "project_name": "Legacy",
                    "tracks": [],
                    "total_duration": 0.0,
                },
                "status": "created",
                "created_at": 0.0,
                "updated_at": 0.0,
            }

            state = service.get_project_production_studio(project_id)["production_studio"]

            self.assertEqual(state["schema_version"], 1)
            self.assertEqual(state["elements"], [])
            self.assertEqual(state["shots"], [])

    def test_state_persists_across_reload_and_snapshot_restore(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            service = self.make_service(root)
            project_id = service.create_timeline_project("Moby Dick Studio")["project_id"]
            expected = ProductionStudioState.model_validate(build_production_state()).model_dump(mode="json")

            service.update_project_production_studio(project_id, expected)

            reloaded = self.make_service(root)
            persisted = reloaded.get_project_production_studio(project_id)["production_studio"]
            self.assertEqual(persisted, expected)

            snapshot = reloaded.get_timeline_project(project_id)["project"]
            snapshot["project_name"] = "Moby Dick Restored"
            restored = reloaded.restore_timeline_project_snapshot(project_id, snapshot)["project"]
            self.assertEqual(restored["production_studio"], expected)
            self.assertEqual(restored["project_name"], "Moby Dick Restored")

    def test_project_api_get_and_put_use_the_same_state_contract(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = self.make_service(Path(temp_dir))
            project_id = service.create_timeline_project("API Contract")["project_id"]
            request = ProductionStudioStateUpdateRequest(production_studio=build_production_state())
            http_request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(timeline_service=service)))

            saved = asyncio.run(
                update_timeline_project_production_studio(project_id, request, http_request)
            )
            loaded = asyncio.run(get_timeline_project_production_studio(project_id, http_request))

            self.assertEqual(saved.production_studio, loaded.production_studio)
            self.assertEqual(loaded.production_studio.shots[0].approved_take_id, "take-shot-001-a")

    def assert_invalid_state(self, mutate):
        payload = copy.deepcopy(build_production_state())
        mutate(payload)
        with self.assertRaises(PydanticValidationError):
            ProductionStudioState.model_validate(payload)

    def test_duplicate_ids_are_rejected(self):
        self.assert_invalid_state(lambda payload: payload["elements"].append(copy.deepcopy(payload["elements"][0])))
        self.assert_invalid_state(lambda payload: payload["shots"].append(copy.deepcopy(payload["shots"][0])))
        self.assert_invalid_state(
            lambda payload: payload["reference_packs"][0]["references"].append(
                copy.deepcopy(payload["reference_packs"][0]["references"][0])
            )
        )

    def test_non_actor_and_dangling_references_are_rejected(self):
        self.assert_invalid_state(
            lambda payload: payload["role_castings"][0].update(visual_actor_id="vehicle-pequod")
        )
        self.assert_invalid_state(
            lambda payload: payload["shots"][0].update(location_ids=["location-missing"])
        )
        self.assert_invalid_state(
            lambda payload: payload["visual_takes"][0].update(reference_ids=["ref-missing"])
        )
        self.assert_invalid_state(
            lambda payload: payload["continuity_reviews"][0].update(take_id="take-missing")
        )
        self.assert_invalid_state(
            lambda payload: payload["continuity_reviews"][0].update(compared_take_ids=["take-missing"])
        )

    def test_missing_approved_take_is_rejected(self):
        self.assert_invalid_state(
            lambda payload: payload["shots"][0].update(approved_take_id="take-not-listed")
        )

    def test_motion_take_source_must_be_an_existing_image_from_the_same_shot(self):
        valid = copy.deepcopy(build_production_state())
        valid["visual_takes"].append(
            {
                "take_id": "take-shot-001-storyboard",
                "shot_id": "shot-001",
                "asset_filename": "shot-001-storyboard.png",
                "media_type": "image",
                "provider_id": "fixture-image-provider",
                "model_id": "fixture/image-model",
                "review_state": "approved",
            }
        )
        valid["shots"][0]["take_ids"].append("take-shot-001-storyboard")
        valid["visual_takes"][0]["source_take_id"] = "take-shot-001-storyboard"
        ProductionStudioState.model_validate(valid)

        missing = copy.deepcopy(valid)
        missing["visual_takes"][0]["source_take_id"] = "take-missing"
        with self.assertRaises(PydanticValidationError):
            ProductionStudioState.model_validate(missing)

        non_image = copy.deepcopy(valid)
        non_image["visual_takes"][0]["source_take_id"] = "take-shot-001-a"
        with self.assertRaises(PydanticValidationError):
            ProductionStudioState.model_validate(non_image)

        other_shot = copy.deepcopy(valid)
        other_shot["visual_takes"][-1]["shot_id"] = "shot-002"
        other_shot["shots"][0]["take_ids"].remove("take-shot-001-storyboard")
        other_shot["shots"].append(
            {
                "shot_id": "shot-002",
                "take_ids": ["take-shot-001-storyboard"],
            }
        )
        with self.assertRaises(PydanticValidationError):
            ProductionStudioState.model_validate(other_shot)

    def test_unsafe_asset_filenames_are_rejected(self):
        for unsafe_filename in (
            "C:\\Users\\tester\\actor.png",
            "../actor.png",
            "folder/actor.png",
            "\\\\server\\share\\actor.png",
        ):
            with self.subTest(unsafe_filename=unsafe_filename):
                self.assert_invalid_state(
                    lambda payload, filename=unsafe_filename: payload["reference_packs"][0]["references"][0].update(
                        filename=filename
                    )
                )


if __name__ == "__main__":
    unittest.main()

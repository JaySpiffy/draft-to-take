import copy

import pytest

from backend.api.exceptions import ValidationError
from backend.api.models import ProductionStudioState
from backend.api.services.production_studio_continuity_service import (
    ProductionStudioContinuityService,
)


def build_state(*, current_review_state="approved"):
    return ProductionStudioState.model_validate(
        {
            "reference_packs": [
                {
                    "reference_pack_id": "pack-mara",
                    "name": "Mara approved identity",
                    "approved": True,
                    "locked": True,
                    "references": [
                        {
                            "reference_id": "ref-mara-front",
                            "asset_kind": "generated",
                            "filename": "mara-front.png",
                            "content_hash": "sha256:mara-front",
                            "view_label": "front",
                            "approved": True,
                            "locked": True,
                        }
                    ],
                }
            ],
            "elements": [
                {
                    "element_id": "actor-mara",
                    "element_type": "actor",
                    "name": "Mara",
                    "reference_pack_id": "pack-mara",
                    "approved": True,
                    "locked": True,
                },
                {
                    "element_id": "wardrobe-red-coat",
                    "element_type": "wardrobe",
                    "name": "Red storm coat",
                    "approved": True,
                },
                {
                    "element_id": "location-harbour",
                    "element_type": "location",
                    "name": "Old harbour",
                    "approved": True,
                },
            ],
            "shots": [
                {
                    "shot_id": "shot-previous",
                    "start_time_hint": 0.0,
                    "duration_hint": 4.0,
                    "role_actor_assignments": {"Mara": "actor-mara"},
                    "take_ids": ["take-previous"],
                    "approved_take_id": "take-previous",
                },
                {
                    "shot_id": "shot-current",
                    "start_time_hint": 4.0,
                    "duration_hint": 4.0,
                    "role_actor_assignments": {"Mara": "actor-mara"},
                    "wardrobe_ids": ["wardrobe-red-coat"],
                    "location_ids": ["location-harbour"],
                    "take_ids": ["take-current"],
                    "approved_take_id": "take-current" if current_review_state == "approved" else None,
                },
            ],
            "visual_takes": [
                {
                    "take_id": "take-previous",
                    "shot_id": "shot-previous",
                    "asset_filename": "previous.webm",
                    "media_type": "video",
                    "duration": 4.0,
                    "reference_ids": ["ref-mara-front"],
                    "reference_hashes": ["sha256:mara-front"],
                    "source_frame_hashes": ["sha256:previous"],
                    "provider_id": "fixture-video",
                    "model_id": "fixture/video",
                    "review_state": "approved",
                },
                {
                    "take_id": "take-current",
                    "shot_id": "shot-current",
                    "asset_filename": "current.webm",
                    "media_type": "video",
                    "duration": 4.0,
                    "reference_ids": ["ref-mara-front"],
                    "reference_hashes": ["sha256:mara-front"],
                    "source_frame_hashes": ["sha256:current"],
                    "provider_id": "fixture-video",
                    "model_id": "fixture/video",
                    "review_state": current_review_state,
                },
            ],
        }
    ).model_dump(mode="json")


class FakeTimelineService:
    def __init__(self, state):
        self.state = copy.deepcopy(state)
        self.saved = []

    def get_project_production_studio(self, project_id):
        return {"project_id": project_id, "production_studio": copy.deepcopy(self.state)}

    def update_project_production_studio(self, project_id, state):
        self.state = copy.deepcopy(state)
        self.saved.append((project_id, copy.deepcopy(state)))
        return {"project_id": project_id, "production_studio": copy.deepcopy(state)}


class FakeAssetService:
    def __init__(self, root):
        self.root = root

    def resolve_asset(self, *args):
        filename = args[-1]
        path = self.root / filename
        path.write_bytes(b"fixture")
        return path


class FakeContinuityScorer:
    scorer_id = "fake-local-scorer"

    def score(self, **request):
        assert request["current_path"].name == "current.webm"
        assert request["current_media_type"] == "video"
        assert request["reference_groups"][0]["references"][0]["reference_id"] == "ref-mara-front"
        assert request["adjacent_groups"][0]["take_id"] == "take-previous"
        return {
            "scorer_id": self.scorer_id,
            "model_revision": "fake-revision",
            "scores": {
                "actor_identity": 0.64,
                "wardrobe_colour": None,
                "object": None,
                "location": None,
                "style": None,
                "adjacent_shot": 0.08,
            },
            "overall_score": 0.36,
            "results": {
                "actor_identity": {
                    "status": "scored",
                    "score": 0.64,
                    "minimum_frame_score": 0.61,
                    "review_threshold": 0.20,
                    "drift_flag": False,
                    "comparisons": [],
                },
                "adjacent_shot": {
                    "status": "scored",
                    "score": 0.08,
                    "minimum_frame_score": 0.07,
                    "review_threshold": 0.10,
                    "drift_flag": True,
                    "comparisons": [],
                },
            },
            "model_id": "fixture/model",
            "limitations": ["Fixture scorer only."],
        }


def test_prepare_review_records_evidence_without_fabricating_scores():
    timeline = FakeTimelineService(build_state())
    result = ProductionStudioContinuityService().prepare_review(
        timeline_service=timeline,
        project_id="project-001",
        shot_id="shot-current",
        request={"take_id": "take-current"},
    )

    review = result["review"]
    assert review["scorer_id"] == "reference-evidence-v1"
    assert review["scorer_kind"] == "evidence_only"
    assert review["face_body_score"] is None
    assert review["compared_reference_ids"] == ["ref-mara-front"]
    assert review["compared_take_ids"] == ["take-previous"]
    assert review["evidence"]["categories"]["actor_identity"]["coverage"] == "ready"
    assert review["evidence"]["categories"]["wardrobe_colour"]["coverage"] == "missing_references"
    assert review["evidence"]["scoring"]["actor_identity"]["score"] is None
    assert any(finding["severity"] == "warning" for finding in review["findings"])
    assert any("Red storm coat" in item for item in review["regeneration_guidance"])

    persisted = timeline.saved[-1][1]
    assert persisted["shots"][1]["continuity_status"] == "needs_review"
    assert persisted["continuity_reviews"][0]["take_id"] == "take-current"
    assert persisted["continuity_reviews"][0]["face_body_score"] is None


def test_prepare_review_requires_an_approved_take():
    timeline = FakeTimelineService(build_state(current_review_state="needs_review"))

    with pytest.raises(ValidationError, match="approved visual take"):
        ProductionStudioContinuityService().prepare_review(
            timeline_service=timeline,
            project_id="project-001",
            shot_id="shot-current",
            request={"take_id": "take-current"},
        )

    assert timeline.saved == []


def test_prepare_review_persists_local_scores_without_auto_approval(tmp_path):
    timeline = FakeTimelineService(build_state())
    assets = FakeAssetService(tmp_path)
    service = ProductionStudioContinuityService(
        scorers={"fake-local-scorer": FakeContinuityScorer()},
        image_service=assets,
        video_service=assets,
    )

    result = service.prepare_review(
        timeline_service=timeline,
        project_id="project-001",
        shot_id="shot-current",
        request={"take_id": "take-current", "scorer_id": "fake-local-scorer"},
    )

    review = result["review"]
    assert review["scorer_id"] == "fake-local-scorer"
    assert review["scorer_kind"] == "local_model"
    assert review["scorer_version"] == "fake-revision"
    assert review["face_body_score"] == 0.64
    assert review["adjacent_shot_score"] == 0.08
    assert review["overall_score"] == 0.36
    assert review["status"] == "needs_review"
    assert timeline.state["shots"][1]["continuity_status"] == "needs_review"
    adjacent = next(item for item in review["findings"] if item["category"] == "adjacent_shot")
    assert adjacent["severity"] == "warning"
    assert adjacent["score"] == 0.08
    assert adjacent["review_threshold"] == 0.10


def test_editor_decision_is_authoritative_and_exception_paths_require_notes():
    timeline = FakeTimelineService(build_state())
    service = ProductionStudioContinuityService()
    prepared = service.prepare_review(
        timeline_service=timeline,
        project_id="project-001",
        shot_id="shot-current",
        request={},
    )
    review_id = prepared["review"]["review_id"]

    with pytest.raises(ValidationError, match="Add an editor note"):
        service.record_decision(
            timeline_service=timeline,
            project_id="project-001",
            shot_id="shot-current",
            review_id=review_id,
            request={"status": "overridden", "reviewer_decision": ""},
        )

    result = service.record_decision(
        timeline_service=timeline,
        project_id="project-001",
        shot_id="shot-current",
        review_id=review_id,
        request={"status": "needs_review", "reviewer_decision": "Mara's coat changed colour."},
    )

    assert result["review"]["status"] == "needs_review"
    assert result["review"]["reviewer_decision"] == "Mara's coat changed colour."
    assert result["review"]["reviewed_at"]
    assert result["production_studio"]["shots"][1]["continuity_status"] == "needs_review"

    passed = service.record_decision(
        timeline_service=timeline,
        project_id="project-001",
        shot_id="shot-current",
        review_id=review_id,
        request={"status": "passed", "reviewer_decision": ""},
    )
    assert passed["review"]["status"] == "passed"
    assert passed["production_studio"]["shots"][1]["continuity_status"] == "passed"

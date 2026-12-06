import copy

import pytest

from backend.api.exceptions import ValidationError
from backend.api.models import ProductionStudioState
from backend.api.services.production_studio_video_take_service import (
    ProductionStudioVideoTakeService,
)
from backend.api.services.video_generation_service import (
    LTX_VIDEO_PROFILE_ID,
    WAN_VIDEO_PROFILE_ID,
)


def build_state(*, source_filename="storyboard-source.png", review_state="approved", locked=False, duration=4.0):
    return ProductionStudioState.model_validate(
        {
            "shots": [
                {
                    "shot_id": "shot-001",
                    "duration_hint": duration,
                    "action": "A sailor steadies himself while the camera pushes in.",
                    "take_ids": ["take-image-001"],
                    "approved_take_id": "take-image-001" if review_state == "approved" else None,
                    "locked": locked,
                }
            ],
            "visual_takes": [
                {
                    "take_id": "take-image-001",
                    "shot_id": "shot-001",
                    "asset_filename": source_filename,
                    "media_type": "image",
                    "provider_id": "qwen-image-edit-2511",
                    "model_id": "qwen-image-edit-2511",
                    "reference_ids": [],
                    "reference_hashes": ["sha256:reference"],
                    "generation_provenance": {"extra": {"output_hash": "sha256:storyboard"}},
                    "review_state": review_state,
                }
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


class FakeVideoService:
    def __init__(self):
        self.requests = []

    def generate(self, request):
        self.requests.append(copy.deepcopy(request))
        model_id = request["selection"].get("model") or WAN_VIDEO_PROFILE_ID
        return {
            "filename": "motion-take-001.webm",
            "duration": request["duration"],
            "model_id": model_id,
            "model_revision": "fixture-revision",
            "source_image_hash": "sha256:storyboard",
            "generation_settings": {"seed": 42, "steps": request["steps"]},
            "generation_provenance": {
                "engine_id": "comfyui-video-generation",
                "model_id": model_id,
                "model_license": "Apache-2.0",
                "commercial_status": "allowed",
                "redistribution_status": "allowed",
                "extra": {"output_hash": "sha256:motion"},
            },
        }


def generate(service, timeline, **overrides):
    request = {
        "source_take_id": "take-image-001",
        "selection": {"provider_id": "comfyui-video-generation", "model": WAN_VIDEO_PROFILE_ID},
        "prompt": "Subtle body movement and a slow camera push.",
        "steps": 20,
        "conditioning_strength": 1.0,
        "confirm_imported_source_rights": False,
    }
    request.update(overrides)
    return service.generate(
        timeline_service=timeline,
        project_id="project-001",
        shot_id="shot-001",
        request=request,
    )


def test_generate_persists_immutable_motion_take_with_source_provenance():
    timeline = FakeTimelineService(build_state())
    video = FakeVideoService()
    result = generate(ProductionStudioVideoTakeService(video), timeline)

    assert len(video.requests) == 1
    assert video.requests[0]["source_filename"] == "storyboard-source.png"
    assert video.requests[0]["duration"] == 4.0
    assert video.requests[0]["width"] == 1280
    assert video.requests[0]["height"] == 704

    take = result["take"]
    assert take["media_type"] == "video"
    assert take["review_state"] == "needs_review"
    assert take["source_take_id"] == "take-image-001"
    assert take["source_frame_hashes"] == ["sha256:storyboard"]
    assert take["generation_provenance"]["extra"]["source_take_id"] == "take-image-001"
    assert take["generation_provenance"]["extra"]["source_take_review_state"] == "approved"

    persisted = timeline.saved[-1][1]
    saved_shot = persisted["shots"][0]
    assert take["take_id"] in saved_shot["take_ids"]
    assert saved_shot["approved_take_id"] == "take-image-001"
    assert saved_shot["continuity_status"] == "pending"
    assert persisted["visual_takes"][-1]["take_id"] == take["take_id"]


def test_generate_passes_an_explicit_seed_to_the_video_provider():
    timeline = FakeTimelineService(build_state())
    video = FakeVideoService()

    generate(ProductionStudioVideoTakeService(video), timeline, seed=4294967295)

    assert video.requests[0]["seed"] == 4294967295


@pytest.mark.parametrize(
    ("state", "message"),
    [
        (build_state(review_state="rejected"), "Approve the storyboard image"),
        (build_state(locked=True), "Unlock the approved shot"),
        (build_state(duration=6.0), "Split or shorten the shot first"),
    ],
)
def test_generate_rejects_unsafe_or_unrenderable_shot_state(state, message):
    timeline = FakeTimelineService(state)
    video = FakeVideoService()

    with pytest.raises(ValidationError, match=message):
        generate(ProductionStudioVideoTakeService(video), timeline)

    assert video.requests == []
    assert timeline.saved == []


def test_generate_rejects_a_video_take_as_the_source():
    state = build_state()
    state["visual_takes"][0]["media_type"] = "video"
    timeline = FakeTimelineService(state)
    video = FakeVideoService()

    with pytest.raises(ValidationError, match="approved storyboard image"):
        generate(ProductionStudioVideoTakeService(video), timeline)

    assert video.requests == []


def test_imported_source_requires_an_explicit_rights_confirmation():
    timeline = FakeTimelineService(build_state(source_filename="visual-import-owned-frame.png"))
    video = FakeVideoService()
    service = ProductionStudioVideoTakeService(video)

    with pytest.raises(ValidationError, match="own or are licensed"):
        generate(service, timeline)
    result = generate(service, timeline, confirm_imported_source_rights=True)

    assert result["take"]["generation_provenance"]["extra"]["imported_source_rights_confirmed"] is True
    assert video.requests[-1]["source_kind"] == "imported"


def test_ltx_profile_preserves_its_conditioning_control():
    timeline = FakeTimelineService(build_state(duration=7.0))
    video = FakeVideoService()

    result = generate(
        ProductionStudioVideoTakeService(video),
        timeline,
        selection={"provider_id": "comfyui-video-generation", "model": LTX_VIDEO_PROFILE_ID},
        conditioning_strength=0.72,
        steps=30,
    )

    assert video.requests[0]["conditioning_strength"] == 0.72
    assert video.requests[0]["duration"] == 7.0
    assert result["take"]["model_id"] == LTX_VIDEO_PROFILE_ID

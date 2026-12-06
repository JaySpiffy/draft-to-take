from pathlib import Path

import pytest

from backend.api.exceptions import ValidationError
from backend.api.services.video_generation_service import (
    DEFAULT_VIDEO_PROFILE_ID,
    LTX_VIDEO_FILES,
    LTX_VIDEO_PROFILE_ID,
    VIDEO_PROFILES,
    WAN_VIDEO_FILES,
    WAN_VIDEO_PROFILE_ID,
    VideoGenerationService,
)


class StubVideoGenerationService(VideoGenerationService):
    def __init__(self, *, output_dir: Path, missing: set[str] | None = None):
        super().__init__(output_dir=output_dir, running_in_container=False)
        self.missing = missing or set()

    def _request_json(self, method, url, payload=None, timeout=20.0):
        if url.endswith("/system_stats"):
            return {"system": {"os": "windows"}}
        raise AssertionError(f"Unexpected request: {method} {url}")

    def _folder_models(self, base_url: str, folder: str) -> list[str]:
        filenames = {
            str(profile["required_files"][folder])
            for profile in VIDEO_PROFILES.values()
            if folder in profile["required_files"]
        }
        return sorted(filename for filename in filenames if filename not in self.missing)


def test_video_provider_is_loopback_only_and_profile_bounded(tmp_path):
    service = VideoGenerationService(output_dir=tmp_path, running_in_container=False)

    with pytest.raises(ValidationError, match="loopback"):
        service.normalize_selection({"base_url": "http://example.com:8188"})
    with pytest.raises(ValidationError, match="Unsupported reviewed video profile"):
        service.normalize_selection({"model": "arbitrary-video-model"})
    assert service.normalize_selection({})["model"] == DEFAULT_VIDEO_PROFILE_ID


def test_video_provider_translates_loopback_for_docker(tmp_path):
    service = VideoGenerationService(output_dir=tmp_path, running_in_container=True)
    selection = service.normalize_selection({"base_url": "http://127.0.0.1:8188"})

    assert selection["base_url"] == "http://127.0.0.1:8188"
    assert selection["effective_base_url"] == "http://host.docker.internal:8188"


def test_ltx_workflow_uses_reviewed_image_to_video_nodes(tmp_path):
    workflow = VideoGenerationService(output_dir=tmp_path).build_ltx_workflow(
        {
            "prompt": "Mist drifts through the frame while the camera moves slowly closer.",
            "width": 790,
            "height": 530,
            "duration": 4,
            "steps": 99,
            "conditioning_strength": 0.85,
            "seed": 42,
        },
        "source.png",
    )

    assert workflow["1"]["inputs"]["ckpt_name"] == "ltx-video-2b-v0.9.5.safetensors"
    assert workflow["2"]["inputs"]["clip_name"] == "t5xxl_fp16.safetensors"
    assert workflow["2"]["inputs"]["type"] == "ltxv"
    assert workflow["5"]["inputs"]["image"] == "source.png"
    assert workflow["7"]["class_type"] == "LTXVImgToVideo"
    assert workflow["7"]["inputs"]["width"] == 768
    assert workflow["7"]["inputs"]["height"] == 512
    assert workflow["7"]["inputs"]["length"] == 97
    assert workflow["7"]["inputs"]["strength"] == 0.85
    assert workflow["9"]["inputs"]["steps"] == 40
    assert workflow["11"]["inputs"]["noise_seed"] == 42
    assert workflow["13"]["class_type"] == "SaveWEBM"


def test_wan_workflow_uses_official_ti2v_nodes_and_quality_limits(tmp_path):
    workflow = VideoGenerationService(output_dir=tmp_path).build_wan_workflow(
        {
            "prompt": "A slow deliberate move toward the lantern while rain crosses the frame.",
            "width": 1920,
            "height": 1080,
            "duration": 9,
            "steps": 99,
            "seed": 42,
        },
        "source.png",
    )

    assert workflow["1"]["inputs"]["unet_name"] == WAN_VIDEO_FILES["diffusion_models"]
    assert workflow["2"]["inputs"]["clip_name"] == WAN_VIDEO_FILES["text_encoders"]
    assert workflow["2"]["inputs"]["type"] == "wan"
    assert workflow["3"]["inputs"]["vae_name"] == WAN_VIDEO_FILES["vae"]
    assert workflow["6"]["inputs"]["image"] == "source.png"
    assert workflow["7"]["class_type"] == "Wan22ImageToVideoLatent"
    assert workflow["7"]["inputs"]["width"] == 1280
    assert workflow["7"]["inputs"]["height"] == 704
    assert workflow["7"]["inputs"]["length"] == 121
    assert workflow["8"]["inputs"]["shift"] == 8.0
    assert workflow["9"]["inputs"]["steps"] == 30
    assert workflow["9"]["inputs"]["sampler_name"] == "uni_pc"
    assert workflow["12"]["class_type"] == "SaveVideo"
    assert workflow["12"]["inputs"]["format"] == "mp4"


def test_wan_frame_count_rounds_up_to_cover_requested_duration(tmp_path):
    workflow = VideoGenerationService(output_dir=tmp_path).build_wan_workflow(
        {
            "prompt": "A restrained camera move.",
            "duration": 2.5,
            "seed": 17,
        },
        "source.png",
    )

    assert workflow["7"]["inputs"]["length"] == 65
    assert workflow["7"]["inputs"]["length"] / 24 >= 2.5


@pytest.mark.parametrize(
    ("builder", "seed_node", "seed_key"),
    [
        (VideoGenerationService.build_ltx_workflow, "11", "noise_seed"),
        (VideoGenerationService.build_wan_workflow, "9", "seed"),
    ],
)
def test_video_workflow_random_seeds_fit_persisted_uint32_contract(
    tmp_path, builder, seed_node, seed_key
):
    workflow = builder({"prompt": "A restrained cinematic camera move."}, "source.png")

    assert 0 <= workflow[seed_node]["inputs"][seed_key] <= 4294967295


@pytest.mark.parametrize(
    "builder",
    [VideoGenerationService.build_ltx_workflow, VideoGenerationService.build_wan_workflow],
)
def test_video_workflow_rejects_seeds_outside_persisted_uint32_contract(tmp_path, builder):
    with pytest.raises(ValidationError, match="between 0 and 4294967295"):
        builder(
            {"prompt": "A restrained cinematic camera move.", "seed": 4294967296},
            "source.png",
        )


def test_video_provider_reports_exact_missing_workflow_files(tmp_path):
    service = StubVideoGenerationService(
        output_dir=tmp_path,
        missing={"t5xxl_fp16.safetensors"},
    )

    status = service.test_provider({"model": LTX_VIDEO_PROFILE_ID})

    assert status["available"] is True
    assert status["profile_ready"] is False
    assert status["missing_files"] == ["t5xxl_fp16.safetensors"]
    assert "incomplete" in status["message"]


def test_video_adapter_attaches_openrail_provenance(tmp_path):
    service = VideoGenerationService(output_dir=tmp_path, running_in_container=False)
    service._run_video_workflow = lambda request: {
        "filename": "generated.webm",
        "output_hash": "sha256:video",
        "source_image_hash": "sha256:image",
        "prompt_id": "prompt-1",
        "model_id": LTX_VIDEO_PROFILE_ID,
        "model_revision": "revision-1",
    }

    result = service.generate({
        "prompt": "Subtle natural motion",
        "selection": {"model": LTX_VIDEO_PROFILE_ID},
    })

    provenance = result["generation_provenance"]
    assert provenance["engine_id"] == "comfyui-video-generation"
    assert provenance["domain"] == "video_generation"
    assert provenance["model_id"] == LTX_VIDEO_PROFILE_ID
    assert provenance["model_license"] == "OpenRAIL-M"
    assert provenance["commercial_status"] == "restricted"
    assert provenance["extra"]["runtime_artifacts"]["text_encoder"]["license"] == "Apache-2.0"
    assert provenance["extra"]["runtime_artifacts"]["text_encoder"]["revision"] == "6c189aa65d7ba48dd63f43152c3c7b88660b8aad"
    assert provenance["extra"]["source_image_hash"] == "sha256:image"


def test_wan_adapter_attaches_apache_provenance(tmp_path):
    service = VideoGenerationService(output_dir=tmp_path, running_in_container=False)
    service._run_video_workflow = lambda request: {
        "filename": "generated.mp4",
        "output_hash": "sha256:video",
        "source_image_hash": "sha256:image",
        "prompt_id": "prompt-2",
        "model_id": WAN_VIDEO_PROFILE_ID,
        "model_revision": "revision-2",
    }

    result = service.generate({"prompt": "Cinematic motion"})

    provenance = result["generation_provenance"]
    assert provenance["model_id"] == WAN_VIDEO_PROFILE_ID
    assert provenance["model_license"] == "Apache-2.0"
    assert provenance["commercial_status"] == "allowed"
    assert provenance["extra"]["quality_tier"] == "quality"
    assert provenance["extra"]["runtime_artifacts"]["diffusion_model"]["sha256"]


def test_video_asset_library_lists_only_supported_video_files(tmp_path):
    service = VideoGenerationService(output_dir=tmp_path, running_in_container=False)
    (tmp_path / "shot.webm").write_bytes(b"video")
    (tmp_path / "ignore.txt").write_text("no", encoding="utf-8")

    library = service.list_assets()

    assert library["count"] == 1
    assert library["assets"][0]["media_type"] == "video"
    assert library["assets"][0]["url"].endswith("/shot.webm")

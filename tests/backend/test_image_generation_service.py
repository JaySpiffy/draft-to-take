import hashlib
from pathlib import Path
from types import SimpleNamespace

import pytest

from backend.api.exceptions import ValidationError, VisualGenerationError
from backend.api.services.image_generation_service import (
    ImageGenerationService,
    QWEN_IMAGE_EDIT_FILES,
    QWEN_IMAGE_EDIT_PROFILE_ID,
    Z_IMAGE_FILES,
)


class StubImageGenerationService(ImageGenerationService):
    def __init__(self, *, output_dir: Path, missing: set[str] | None = None):
        super().__init__(output_dir=output_dir, running_in_container=False)
        self.missing = missing or set()

    def _request_json(self, method, url, payload=None, timeout=20.0):
        if url.endswith("/system_stats"):
            return {"system": {"os": "windows"}}
        raise AssertionError(f"Unexpected request: {method} {url}")

    def _folder_models(self, base_url: str, folder: str) -> list[str]:
        filenames = {
            Z_IMAGE_FILES.get(folder),
            QWEN_IMAGE_EDIT_FILES.get(folder),
        }
        return sorted(filename for filename in filenames if filename and filename not in self.missing)


def test_visual_provider_rejects_remote_or_credentialed_urls(tmp_path):
    service = ImageGenerationService(output_dir=tmp_path, running_in_container=False)

    with pytest.raises(ValidationError, match="loopback"):
        service.normalize_selection({"base_url": "http://example.com:8188"})
    with pytest.raises(ValidationError, match="credentials"):
        service.normalize_selection({"base_url": "http://user:secret@127.0.0.1:8188"})
    with pytest.raises(ValidationError, match="reviewed"):
        service.normalize_selection({"model": "unreviewed-model"})


def test_visual_provider_translates_loopback_for_docker(tmp_path):
    service = ImageGenerationService(output_dir=tmp_path, running_in_container=True)
    selection = service.normalize_selection({"base_url": "http://127.0.0.1:8188"})

    assert selection["base_url"] == "http://127.0.0.1:8188"
    assert selection["effective_base_url"] == "http://host.docker.internal:8188"


def test_visual_provider_uses_a_visual_specific_unavailable_error(tmp_path):
    service = ImageGenerationService(output_dir=tmp_path, running_in_container=False)

    with pytest.raises(VisualGenerationError) as exc_info:
        service.test_provider({"base_url": "http://127.0.0.1:1"})

    assert exc_info.value.error_code == "VISUAL_GENERATION_ERROR"
    assert exc_info.value.status_code == 503
    assert "ComfyUI" in exc_info.value.message


def test_z_image_workflow_is_bounded_to_the_reviewed_profile(tmp_path):
    workflow = ImageGenerationService(output_dir=tmp_path).build_z_image_workflow(
        {
            "prompt": "A storm lantern over a black sea",
            "width": 1100,
            "height": 1700,
            "steps": 99,
            "seed": 42,
        }
    )

    assert workflow["30"]["inputs"]["clip_name"] == "qwen_3_4b.safetensors"
    assert workflow["30"]["inputs"]["type"] == "lumina2"
    assert workflow["28"]["inputs"]["unet_name"] == "z_image_turbo_bf16.safetensors"
    assert workflow["29"]["inputs"]["vae_name"] == "ae.safetensors"
    assert workflow["3"]["inputs"]["sampler_name"] == "res_multistep"
    assert workflow["3"]["inputs"]["scheduler"] == "simple"
    assert workflow["3"]["inputs"]["cfg"] == 1.0
    assert workflow["3"]["inputs"]["steps"] == 12
    assert workflow["3"]["inputs"]["seed"] == 42
    assert workflow["13"]["inputs"]["width"] == 1088
    assert workflow["13"]["inputs"]["height"] == 1536


def test_qwen_image_edit_workflow_uses_one_to_three_managed_references(tmp_path):
    service = ImageGenerationService(output_dir=tmp_path)
    workflow = service.build_qwen_image_edit_workflow(
        {
            "prompt": "Keep the actor and lantern consistent in a stormy medium shot.",
            "negative_prompt": "identity drift, duplicate lantern",
            "width": 1344,
            "height": 768,
            "steps": 40,
            "seed": 77,
        },
        ["actor.png", "lantern.png", "ship.png"],
    )

    assert workflow["1"]["inputs"]["unet_name"] == "qwen_image_edit_2511_fp8mixed.safetensors"
    assert workflow["4"]["inputs"]["clip_name"] == "qwen_2.5_vl_7b_fp8_scaled.safetensors"
    assert workflow["4"]["inputs"]["type"] == "qwen_image"
    assert workflow["5"]["inputs"]["vae_name"] == "qwen_image_vae.safetensors"
    assert workflow["15"]["class_type"] == "TextEncodeQwenImageEditPlus"
    assert workflow["15"]["inputs"]["image1"] == ["14", 0]
    assert workflow["15"]["inputs"]["image2"] == ["11", 0]
    assert workflow["15"]["inputs"]["image3"] == ["12", 0]
    assert workflow["16"]["inputs"]["prompt"] == "identity drift, duplicate lantern"
    assert workflow["20"]["inputs"]["steps"] == 40
    assert workflow["20"]["inputs"]["cfg"] == 3.0
    assert workflow["20"]["inputs"]["seed"] == 77

    with pytest.raises(ValidationError, match="one to three"):
        service.build_qwen_image_edit_workflow({"prompt": "test"}, [])


def test_image_workflow_random_seeds_fit_persisted_uint32_contract(tmp_path):
    service = ImageGenerationService(output_dir=tmp_path)

    z_image = service.build_z_image_workflow({"prompt": "A painted lighthouse"})
    qwen = service.build_qwen_image_edit_workflow(
        {"prompt": "Keep the lighthouse consistent"},
        ["lighthouse.png"],
    )

    assert 0 <= z_image["3"]["inputs"]["seed"] <= 4294967295
    assert 0 <= qwen["20"]["inputs"]["seed"] <= 4294967295


@pytest.mark.parametrize("workflow", ["z-image", "qwen-image-edit"])
def test_image_workflow_rejects_seeds_outside_persisted_uint32_contract(tmp_path, workflow):
    service = ImageGenerationService(output_dir=tmp_path)
    request = {"prompt": "A painted lighthouse", "seed": 4294967296}

    with pytest.raises(ValidationError, match="between 0 and 4294967295"):
        if workflow == "z-image":
            service.build_z_image_workflow(request)
        else:
            service.build_qwen_image_edit_workflow(request, ["lighthouse.png"])


def test_qwen_reference_resolution_rejects_changed_or_unmanaged_assets(tmp_path, monkeypatch):
    service = ImageGenerationService(output_dir=tmp_path / "generated", running_in_container=False)
    asset = service.import_dir / "reference.png"
    asset.write_bytes(b"approved-reference")
    digest = f"sha256:{hashlib.sha256(asset.read_bytes()).hexdigest()}"
    monkeypatch.setattr(service, "_upload_reference_image", lambda base_url, path, content: f"uploaded-{path.name}")

    uploaded, provenance = service._prepare_reference_images(
        "http://127.0.0.1:8188",
        {
            "references": [
                {
                    "reference_id": "ref-actor-front",
                    "kind": "imported",
                    "filename": asset.name,
                    "content_hash": digest,
                }
            ]
        },
    )

    assert uploaded == ["uploaded-reference.png"]
    assert provenance[0]["reference_id"] == "ref-actor-front"
    assert provenance[0]["content_hash"] == digest

    with pytest.raises(ValidationError, match="changed on disk"):
        service._prepare_reference_images(
            "http://127.0.0.1:8188",
            {
                "references": [
                    {
                        "reference_id": "ref-actor-front",
                        "kind": "imported",
                        "filename": asset.name,
                        "content_hash": "sha256:not-the-approved-file",
                    }
                ]
            },
        )

    with pytest.raises(ValidationError, match="Visual asset was not found"):
        service._prepare_reference_images(
            "http://127.0.0.1:8188",
            {
                "references": [
                    {
                        "reference_id": "ref-outside",
                        "kind": "imported",
                        "filename": "missing.png",
                        "content_hash": digest,
                    }
                ]
            },
        )


def test_visual_provider_reports_exact_missing_workflow_files(tmp_path):
    missing = {"qwen_3_4b.safetensors", "ae.safetensors"}
    service = StubImageGenerationService(output_dir=tmp_path, missing=missing)

    status = service.test_provider({})

    assert status["available"] is True
    assert status["profile_ready"] is False
    assert set(status["missing_files"]) == missing
    assert "incomplete" in status["message"]


def test_visual_provider_reports_both_reviewed_profiles(tmp_path):
    service = StubImageGenerationService(output_dir=tmp_path)

    details = service.list_models({"model": QWEN_IMAGE_EDIT_PROFILE_ID})

    assert [item["id"] for item in details["models"]] == [
        QWEN_IMAGE_EDIT_PROFILE_ID,
        "z-image-turbo",
    ]
    assert details["models"][0]["reference_limit"] == 3
    assert details["models"][0]["available"] is True


def test_visual_adapter_attaches_model_and_licence_provenance(tmp_path):
    service = ImageGenerationService(output_dir=tmp_path, running_in_container=False)
    service._run_image_workflow = lambda request: {
        "filename": "generated.png",
        "output_hash": "sha256:abc",
        "prompt_id": "prompt-1",
        "model_id": "z-image-turbo",
        "model_revision": "revision-1",
    }

    result = service.generate({"prompt": "A painted lighthouse"})

    assert result["generation_provenance"]["engine_id"] == "comfyui-image-generation"
    assert result["generation_provenance"]["domain"] == "image_generation"
    assert result["generation_provenance"]["model_id"] == "z-image-turbo"
    assert result["generation_provenance"]["model_license"] == "Apache-2.0"
    assert result["generation_provenance"]["extra"]["workflow_profile"] == "z-image-turbo"
    assert result["generation_provenance"]["extra"]["output_hash"] == "sha256:abc"


def test_visual_import_reencodes_and_lists_a_sanitized_asset(tmp_path, monkeypatch):
    service = ImageGenerationService(output_dir=tmp_path / "generated", running_in_container=False)
    monkeypatch.setattr(service, "_probe_image", lambda path: (1600, 900))
    monkeypatch.setattr("backend.api.services.image_generation_service.shutil.which", lambda name: f"/fake/{name}")

    def fake_run(command, **kwargs):
        Path(command[-1]).write_bytes(b"safe-png")
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr("backend.api.services.image_generation_service.subprocess.run", fake_run)

    result = service.import_asset("shot.jpg", b"untrusted-image-bytes")
    library = service.list_assets()

    assert result["kind"] == "imported"
    assert result["width"] == 1600
    assert library["count"] == 1
    assert library["assets"][0]["filename"] == result["filename"]
    assert library["assets"][0]["import_provenance"]["source_filename"] == "shot.jpg"


def test_visual_import_rejects_non_image_extensions(tmp_path):
    service = ImageGenerationService(output_dir=tmp_path / "generated", running_in_container=False)

    with pytest.raises(ValidationError, match="PNG, JPEG, or WebP"):
        service.import_asset("payload.svg", b"<svg></svg>")

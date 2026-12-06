"""Loopback-only ComfyUI image generation with explicit workflow profiles."""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Mapping
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlparse, urlunparse
from urllib.request import HTTPRedirectHandler, Request, build_opener

from ..config import settings
from ..core.app_paths import VISUAL_IMPORTS_DIR
from ..core.path_security import clean_filename, safe_child_path
from ..exceptions import ValidationError, VisualGenerationError
from ..providers.adapters import ComfyUIImageGenerationAdapter
from ..providers import provider_registry


LOCAL_PROVIDER_HOSTS = {"localhost", "127.0.0.1", "::1", "host.docker.internal"}
Z_IMAGE_PROFILE_ID = "z-image-turbo"
QWEN_IMAGE_EDIT_PROFILE_ID = "qwen-image-edit-2511"
MAX_GENERATION_SEED = (2**32) - 1
Z_IMAGE_FILES = {
    "diffusion_models": "z_image_turbo_bf16.safetensors",
    "text_encoders": "qwen_3_4b.safetensors",
    "vae": "ae.safetensors",
}
QWEN_IMAGE_EDIT_FILES = {
    "diffusion_models": "qwen_image_edit_2511_fp8mixed.safetensors",
    "text_encoders": "qwen_2.5_vl_7b_fp8_scaled.safetensors",
    "vae": "qwen_image_vae.safetensors",
}
IMAGE_PROFILES = {
    Z_IMAGE_PROFILE_ID: {
        "label": "Z-Image-Turbo",
        "purpose": "Fast local text-to-image artwork without identity references.",
        "required_files": Z_IMAGE_FILES,
        "reference_limit": 0,
        "recommended_steps": 8,
    },
    QWEN_IMAGE_EDIT_PROFILE_ID: {
        "label": "Qwen Image Edit 2511",
        "purpose": "Multi-reference storyboard stills that preserve approved actors and world elements.",
        "required_files": QWEN_IMAGE_EDIT_FILES,
        "reference_limit": 3,
        "recommended_steps": 40,
    },
}


class _NoRedirectHandler(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _open_without_redirect(request: Request, *, timeout: float):
    return build_opener(_NoRedirectHandler()).open(request, timeout=timeout)


class ImageGenerationService:
    """Runs reviewed image workflows through a user-managed local ComfyUI server."""

    def __init__(
        self,
        *,
        output_dir: str | Path | None = None,
        open_url: Callable[..., Any] | None = None,
        sleep: Callable[[float], None] = time.sleep,
        running_in_container: bool | None = None,
    ) -> None:
        self.output_dir = Path(output_dir or settings.visual_assets_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.import_dir = (
            VISUAL_IMPORTS_DIR
            if output_dir is None
            else self.output_dir.parent / "imported"
        )
        self.import_dir.mkdir(parents=True, exist_ok=True)
        self._open_url = open_url or _open_without_redirect
        self._sleep = sleep
        self._running_in_container = (
            Path("/.dockerenv").exists()
            if running_in_container is None
            else bool(running_in_container)
        )

    @staticmethod
    def provider_catalogue() -> list[dict[str, Any]]:
        descriptor = provider_registry.descriptor("comfyui-image-generation")
        model = provider_registry.model_record(Z_IMAGE_PROFILE_ID) or {}
        profiles = []
        for profile_id, profile in IMAGE_PROFILES.items():
            profile_model = provider_registry.model_record(profile_id) or {}
            profiles.append(
                {
                    "id": profile_id,
                    "label": profile_model.get("display_name", profile["label"]),
                    "purpose": profile["purpose"],
                    "model_license": profile_model.get("license", "Unknown"),
                    "commercial_status": profile_model.get("commercial_status", "unknown"),
                    "redistribution_status": profile_model.get("redistribution_status", "unknown"),
                    "reference_limit": profile["reference_limit"],
                    "recommended_steps": profile["recommended_steps"],
                }
            )
        return [
            {
                "provider_id": descriptor.id,
                "engine_id": descriptor.id,
                "label": descriptor.label,
                "protocol": descriptor.protocol,
                "purpose": "Generate local still images through a trusted ComfyUI workflow profile.",
                "base_url": "http://127.0.0.1:8188",
                "model": Z_IMAGE_PROFILE_ID,
                "model_label": model.get("display_name", "Z-Image-Turbo"),
                "model_license": model.get("license", "Unknown"),
                "commercial_status": model.get("commercial_status", "unknown"),
                "redistribution_status": model.get("redistribution_status", "unknown"),
                "capabilities": list(descriptor.capabilities),
                "profiles": profiles,
                "lifecycle": list(descriptor.lifecycle),
                "user_managed": True,
                "selectable": True,
                "experimental": True,
                "notice": (
                    "ComfyUI and the model files are installed separately. Draft to Take sends "
                    "prompts only to the loopback URL and does not bundle or auto-download these weights."
                ),
            }
        ]

    def normalize_selection(self, selection: Mapping[str, Any] | None) -> dict[str, str]:
        payload = dict(selection or {})
        provider_id = str(payload.get("provider_id") or "comfyui-image-generation").strip()
        if provider_id != "comfyui-image-generation":
            raise ValidationError(f"Unsupported visual provider: {provider_id}")

        model = str(payload.get("model") or Z_IMAGE_PROFILE_ID).strip()
        if model not in IMAGE_PROFILES:
            raise ValidationError(
                "Choose a reviewed Draft to Take visual workflow profile."
            )

        base_url = str(payload.get("base_url") or "http://127.0.0.1:8188").strip().rstrip("/")
        parsed = urlparse(base_url)
        if parsed.scheme != "http" or (parsed.hostname or "").lower() not in LOCAL_PROVIDER_HOSTS:
            raise ValidationError(
                "ComfyUI must use an http:// loopback URL "
                "(localhost, 127.0.0.1, ::1, or host.docker.internal)."
            )
        if parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise ValidationError("ComfyUI loopback URLs cannot contain credentials, queries, or fragments.")

        return {
            "provider_id": provider_id,
            "base_url": base_url,
            "effective_base_url": self._effective_base_url(parsed),
            "model": model,
        }

    def _effective_base_url(self, parsed: Any) -> str:
        hostname = (parsed.hostname or "").lower()
        if not self._running_in_container or hostname not in {"localhost", "127.0.0.1", "::1"}:
            return urlunparse(parsed).rstrip("/")

        port = f":{parsed.port}" if parsed.port else ""
        return f"http://host.docker.internal{port}{parsed.path or ''}".rstrip("/")

    def _request(self, method: str, url: str, payload: Mapping[str, Any] | None = None, timeout: float = 20.0) -> bytes:
        data = None if payload is None else json.dumps(dict(payload)).encode("utf-8")
        attempts = 3 if method.upper() == "GET" else 1
        last_error: Exception | None = None
        for attempt in range(attempts):
            request = Request(
                url,
                data=data,
                method=method,
                headers={"Content-Type": "application/json", "Accept": "application/json, image/*"},
            )
            try:
                with self._open_url(request, timeout=timeout) as response:
                    return response.read()
            except HTTPError as exc:
                detail = exc.read().decode("utf-8", errors="replace") if hasattr(exc, "read") else str(exc)
                raise VisualGenerationError(f"ComfyUI returned HTTP {exc.code}: {detail[:500]}") from exc
            except (URLError, TimeoutError, OSError) as exc:
                last_error = exc
                if attempt + 1 < attempts:
                    self._sleep(1.0 + attempt)
        raise VisualGenerationError(
            "Could not reach ComfyUI after three checks. Start its local server and check the loopback URL.",
            status_code=503,
        ) from last_error

    def _request_json(
        self,
        method: str,
        url: str,
        payload: Mapping[str, Any] | None = None,
        timeout: float = 20.0,
    ) -> Any:
        raw = self._request(method, url, payload=payload, timeout=timeout)
        try:
            return json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise VisualGenerationError("ComfyUI returned an invalid JSON response.") from exc

    def _folder_models(self, base_url: str, folder: str) -> list[str]:
        payload = self._request_json("GET", f"{base_url}/models/{folder}")
        if not isinstance(payload, list):
            raise VisualGenerationError(f"ComfyUI returned an invalid {folder} model list.")
        return sorted({str(item).strip() for item in payload if str(item).strip()})

    def list_models(self, selection: Mapping[str, Any] | None = None) -> dict[str, Any]:
        normalized = self.normalize_selection(selection)
        base_url = normalized["effective_base_url"]
        required_folders = sorted(
            {folder for profile in IMAGE_PROFILES.values() for folder in profile["required_files"]}
        )
        installed = {
            folder: self._folder_models(base_url, folder)
            for folder in required_folders
        }
        profiles = []
        ordered_ids = [normalized["model"], *[item for item in IMAGE_PROFILES if item != normalized["model"]]]
        for profile_id in ordered_ids:
            profile = IMAGE_PROFILES[profile_id]
            required_files = profile["required_files"]
            missing = [
                filename
                for folder, filename in required_files.items()
                if filename not in installed[folder]
            ]
            profiles.append(
                {
                    "id": profile_id,
                    "label": profile["label"],
                    "purpose": profile["purpose"],
                    "available": not missing,
                    "missing_files": missing,
                    "required_files": dict(required_files),
                    "reference_limit": profile["reference_limit"],
                    "recommended_steps": profile["recommended_steps"],
                }
            )
        return {
            "provider_id": normalized["provider_id"],
            "base_url": normalized["base_url"],
            "effective_base_url": base_url,
            "models": profiles,
        }

    def test_provider(self, selection: Mapping[str, Any] | None = None) -> dict[str, Any]:
        normalized = self.normalize_selection(selection)
        stats = self._request_json("GET", f"{normalized['effective_base_url']}/system_stats")
        models = self.list_models(normalized)
        profile = next(item for item in models["models"] if item["id"] == normalized["model"])
        return {
            "available": True,
            "model_loaded": False,
            "profile_ready": bool(profile["available"]),
            "provider_id": normalized["provider_id"],
            "model": normalized["model"],
            "base_url": normalized["base_url"],
            "effective_base_url": normalized["effective_base_url"],
            "missing_files": list(profile["missing_files"]),
            "system": stats if isinstance(stats, dict) else {},
            "message": (
                f"ComfyUI and the {profile['label']} workflow are ready."
                if profile["available"]
                else f"ComfyUI is reachable, but the {profile['label']} workflow files are incomplete."
            ),
        }

    @staticmethod
    def _clamp_dimension(value: Any, default: int) -> int:
        try:
            resolved = int(value)
        except (TypeError, ValueError):
            resolved = default
        resolved = max(512, min(1536, resolved))
        return max(64, (resolved // 64) * 64)

    @staticmethod
    def _resolve_seed(value: Any) -> int:
        if value is None:
            return int.from_bytes(os.urandom(4), "big")
        try:
            seed = int(value)
        except (TypeError, ValueError) as exc:
            raise ValidationError("Generation seed must be an integer.") from exc
        if not 0 <= seed <= MAX_GENERATION_SEED:
            raise ValidationError(
                f"Generation seed must be between 0 and {MAX_GENERATION_SEED}."
            )
        return seed

    @staticmethod
    def build_z_image_workflow(request: Mapping[str, Any]) -> dict[str, Any]:
        prompt = str(request.get("prompt") or "").strip()
        if not prompt:
            raise ValidationError("An image prompt is required.")
        width = ImageGenerationService._clamp_dimension(request.get("width"), 1024)
        height = ImageGenerationService._clamp_dimension(request.get("height"), 1024)
        seed = ImageGenerationService._resolve_seed(request.get("seed"))
        steps = max(4, min(12, int(request.get("steps") or 8)))
        prefix = f"draft-to-take-{uuid.uuid4().hex[:12]}"

        return {
            "30": {"class_type": "CLIPLoader", "inputs": {"clip_name": Z_IMAGE_FILES["text_encoders"], "type": "lumina2", "device": "default"}},
            "29": {"class_type": "VAELoader", "inputs": {"vae_name": Z_IMAGE_FILES["vae"]}},
            "28": {"class_type": "UNETLoader", "inputs": {"unet_name": Z_IMAGE_FILES["diffusion_models"], "weight_dtype": "default"}},
            "27": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["30", 0], "text": prompt}},
            "33": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["27", 0]}},
            "13": {"class_type": "EmptySD3LatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
            "11": {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["28", 0], "shift": 3}},
            "3": {"class_type": "KSampler", "inputs": {"model": ["11", 0], "positive": ["27", 0], "negative": ["33", 0], "latent_image": ["13", 0], "seed": seed, "steps": steps, "cfg": 1.0, "sampler_name": "res_multistep", "scheduler": "simple", "denoise": 1.0}},
            "8": {"class_type": "VAEDecode", "inputs": {"samples": ["3", 0], "vae": ["29", 0]}},
            "9": {"class_type": "SaveImage", "inputs": {"images": ["8", 0], "filename_prefix": prefix}},
        }

    @staticmethod
    def build_qwen_image_edit_workflow(
        request: Mapping[str, Any],
        reference_images: list[str],
    ) -> dict[str, Any]:
        prompt = str(request.get("prompt") or "").strip()
        if not prompt:
            raise ValidationError("An image prompt is required.")
        if not 1 <= len(reference_images) <= 3:
            raise ValidationError("Qwen Image Edit requires one to three approved reference images.")

        negative_prompt = str(request.get("negative_prompt") or "").strip()
        width = ImageGenerationService._clamp_dimension(request.get("width"), 1344)
        height = ImageGenerationService._clamp_dimension(request.get("height"), 768)
        seed = ImageGenerationService._resolve_seed(request.get("seed"))
        steps = max(20, min(50, int(request.get("steps") or 40)))
        prefix = f"draft-to-take-qwen-edit-{uuid.uuid4().hex[:12]}"

        workflow: dict[str, Any] = {
            "1": {"class_type": "UNETLoader", "inputs": {"unet_name": QWEN_IMAGE_EDIT_FILES["diffusion_models"], "weight_dtype": "default"}},
            "2": {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["1", 0], "shift": 3.1}},
            "3": {"class_type": "CFGNorm", "inputs": {"model": ["2", 0], "strength": 1.0, "pre_cfg": False}},
            "4": {"class_type": "CLIPLoader", "inputs": {"clip_name": QWEN_IMAGE_EDIT_FILES["text_encoders"], "type": "qwen_image", "device": "default"}},
            "5": {"class_type": "VAELoader", "inputs": {"vae_name": QWEN_IMAGE_EDIT_FILES["vae"]}},
            "10": {"class_type": "LoadImage", "inputs": {"image": reference_images[0]}},
            "13": {"class_type": "FluxKontextImageScale", "inputs": {"image": ["10", 0]}},
            "14": {"class_type": "ImageScale", "inputs": {"image": ["13", 0], "upscale_method": "lanczos", "width": width, "height": height, "crop": "center"}},
            "15": {"class_type": "TextEncodeQwenImageEditPlus", "inputs": {"clip": ["4", 0], "vae": ["5", 0], "image1": ["14", 0], "prompt": prompt}},
            "16": {"class_type": "TextEncodeQwenImageEditPlus", "inputs": {"clip": ["4", 0], "vae": ["5", 0], "image1": ["14", 0], "prompt": negative_prompt}},
            "17": {"class_type": "FluxKontextMultiReferenceLatentMethod", "inputs": {"conditioning": ["15", 0], "reference_latents_method": "index_timestep_zero"}},
            "18": {"class_type": "FluxKontextMultiReferenceLatentMethod", "inputs": {"conditioning": ["16", 0], "reference_latents_method": "index_timestep_zero"}},
            "19": {"class_type": "VAEEncode", "inputs": {"pixels": ["14", 0], "vae": ["5", 0]}},
            "20": {"class_type": "KSampler", "inputs": {"model": ["3", 0], "positive": ["17", 0], "negative": ["18", 0], "latent_image": ["19", 0], "seed": seed, "steps": steps, "cfg": 3.0, "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0}},
            "21": {"class_type": "VAEDecode", "inputs": {"samples": ["20", 0], "vae": ["5", 0]}},
            "22": {"class_type": "SaveImage", "inputs": {"images": ["21", 0], "filename_prefix": prefix}},
        }
        for index, image_name in enumerate(reference_images[1:], start=2):
            node_id = str(9 + index)
            workflow[node_id] = {"class_type": "LoadImage", "inputs": {"image": image_name}}
            workflow["15"]["inputs"][f"image{index}"] = [node_id, 0]
            workflow["16"]["inputs"][f"image{index}"] = [node_id, 0]
        return workflow

    @staticmethod
    def _first_output_image(history: Mapping[str, Any]) -> dict[str, str] | None:
        outputs = history.get("outputs") if isinstance(history, Mapping) else None
        if not isinstance(outputs, Mapping):
            return None
        for output in outputs.values():
            images = output.get("images") if isinstance(output, Mapping) else None
            if not isinstance(images, list):
                continue
            for image in images:
                if isinstance(image, Mapping) and image.get("filename"):
                    return {
                        "filename": str(image.get("filename")),
                        "subfolder": str(image.get("subfolder") or ""),
                        "type": str(image.get("type") or "output"),
                    }
        return None

    def _prepare_reference_images(
        self,
        base_url: str,
        request: Mapping[str, Any],
    ) -> tuple[list[str], list[dict[str, str]]]:
        raw_references = request.get("references") or []
        if not isinstance(raw_references, list):
            raise ValidationError("Visual references must be a list of managed local assets.")
        if not 1 <= len(raw_references) <= 3:
            raise ValidationError("Choose one to three approved references for Qwen Image Edit.")

        uploaded_names: list[str] = []
        provenance: list[dict[str, str]] = []
        seen_ids: set[str] = set()
        for item in raw_references:
            if not isinstance(item, Mapping):
                raise ValidationError("Each visual reference must be a managed asset record.")
            reference_id = str(item.get("reference_id") or "").strip()
            kind = str(item.get("kind") or "").strip().lower()
            filename = str(item.get("filename") or "").strip()
            expected_hash = str(item.get("content_hash") or "").strip().lower()
            if not reference_id or reference_id in seen_ids:
                raise ValidationError("Every visual reference needs a unique project reference id.")
            seen_ids.add(reference_id)
            asset_path = self.resolve_asset(kind, filename)
            image_bytes = asset_path.read_bytes()
            actual_hash = f"sha256:{hashlib.sha256(image_bytes).hexdigest()}"
            if expected_hash and expected_hash != actual_hash.lower():
                raise ValidationError(
                    f"Approved reference {reference_id} changed on disk. Re-import and approve it again."
                )
            uploaded_names.append(self._upload_reference_image(base_url, asset_path, image_bytes))
            provenance.append(
                {
                    "reference_id": reference_id,
                    "kind": kind,
                    "filename": asset_path.name,
                    "content_hash": actual_hash,
                }
            )
        return uploaded_names, provenance

    def _upload_reference_image(self, base_url: str, asset_path: Path, content: bytes) -> str:
        if len(content) > 25 * 1024 * 1024:
            raise ValidationError("Each storyboard reference must be 25 MB or smaller.")
        boundary = f"----DraftToTake{uuid.uuid4().hex}"
        upload_name = f"dtt-{uuid.uuid4().hex}-{asset_path.name}"
        mime_type = "image/jpeg" if asset_path.suffix.lower() in {".jpg", ".jpeg"} else "image/png"
        parts = [
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{upload_name}\"\r\nContent-Type: {mime_type}\r\n\r\n".encode("ascii"),
            content,
            f"\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"type\"\r\n\r\ninput".encode("ascii"),
            f"\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"overwrite\"\r\n\r\ntrue".encode("ascii"),
            f"\r\n--{boundary}--\r\n".encode("ascii"),
        ]
        request = Request(
            f"{base_url}/upload/image",
            data=b"".join(parts),
            method="POST",
            headers={
                "Content-Type": f"multipart/form-data; boundary={boundary}",
                "Accept": "application/json",
            },
        )
        try:
            with self._open_url(request, timeout=60.0) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace") if hasattr(exc, "read") else str(exc)
            raise VisualGenerationError(f"ComfyUI rejected a trusted reference: {detail[:500]}") from exc
        except (URLError, TimeoutError, OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise VisualGenerationError("Could not upload a trusted reference to local ComfyUI.") from exc
        returned_name = str(payload.get("name") or "") if isinstance(payload, Mapping) else ""
        if not returned_name or Path(returned_name).name != returned_name:
            raise VisualGenerationError("ComfyUI returned an invalid reference image name.")
        return returned_name

    def _run_image_workflow(self, request: Mapping[str, Any]) -> dict[str, Any]:
        selection = self.normalize_selection(request.get("selection") if isinstance(request, Mapping) else None)
        status = self.test_provider(selection)
        if not status["profile_ready"]:
            profile_label = IMAGE_PROFILES[selection["model"]]["label"]
            raise ValidationError(
                f"{profile_label} is not ready in ComfyUI. Missing: "
                + ", ".join(status["missing_files"])
            )

        base_url = selection["effective_base_url"]
        reference_provenance: list[dict[str, str]] = []
        if selection["model"] == QWEN_IMAGE_EDIT_PROFILE_ID:
            reference_images, reference_provenance = self._prepare_reference_images(base_url, request)
            workflow = self.build_qwen_image_edit_workflow(request, reference_images)
            sampler_node_id = "20"
        else:
            workflow = self.build_z_image_workflow(request)
            sampler_node_id = "3"
        submitted = self._request_json(
            "POST",
            f"{base_url}/prompt",
            {"prompt": workflow, "client_id": f"draft-to-take-{uuid.uuid4()}"},
            timeout=30.0,
        )
        prompt_id = str(submitted.get("prompt_id") or "") if isinstance(submitted, Mapping) else ""
        if not prompt_id:
            raise VisualGenerationError("ComfyUI did not return a prompt id.")

        deadline = time.monotonic() + float(settings.visual_generation_timeout)
        output = None
        while time.monotonic() < deadline:
            history_payload = self._request_json("GET", f"{base_url}/history/{prompt_id}", timeout=20.0)
            history = history_payload.get(prompt_id, {}) if isinstance(history_payload, Mapping) else {}
            status_payload = history.get("status") if isinstance(history, Mapping) else {}
            if isinstance(status_payload, Mapping) and status_payload.get("status_str") == "error":
                raise VisualGenerationError(
                    "ComfyUI reported an image-generation error. Check its queue log for details."
                )
            output = self._first_output_image(history)
            if output:
                break
            self._sleep(0.5)
        if not output:
            raise VisualGenerationError("Timed out waiting for ComfyUI image generation.", status_code=504)

        query = urlencode(output)
        image_bytes = self._request("GET", f"{base_url}/view?{query}", timeout=60.0)
        if not image_bytes:
            raise VisualGenerationError("ComfyUI returned an empty image.")
        digest = hashlib.sha256(image_bytes).hexdigest()
        destination = self.output_dir / f"visual-{uuid.uuid4().hex}.png"
        destination.write_bytes(image_bytes)
        return {
            "filename": destination.name,
            "path": destination.as_posix(),
            "output_hash": f"sha256:{digest}",
            "prompt_id": prompt_id,
            "workflow_profile": selection["model"],
            "model_id": selection["model"],
            "model_revision": str((provider_registry.model_record(selection["model"]) or {}).get("revision") or ""),
            "reference_ids": [item["reference_id"] for item in reference_provenance],
            "reference_hashes": [item["content_hash"] for item in reference_provenance],
            "reference_assets": reference_provenance,
            "generation_settings": {
                "prompt": str(request.get("prompt") or "").strip(),
                "negative_prompt": str(request.get("negative_prompt") or "").strip(),
                "width": self._clamp_dimension(request.get("width"), 1024),
                "height": self._clamp_dimension(request.get("height"), 1024),
                "steps": workflow[sampler_node_id]["inputs"]["steps"],
                "seed": workflow[sampler_node_id]["inputs"]["seed"],
                "reference_count": len(reference_provenance),
            },
        }

    def generate(self, request: Mapping[str, Any]) -> dict[str, Any]:
        adapter = ComfyUIImageGenerationAdapter(generate_callback=self._run_image_workflow)
        result = dict(adapter.generate_image(dict(request)))
        result["generation_provenance"]["extra"].update(
            {
                "workflow_profile": result.get("workflow_profile") or result.get("model_id", ""),
                "output_hash": result.get("output_hash", ""),
                "prompt_id": result.get("prompt_id", ""),
                "reference_ids": list(result.get("reference_ids") or []),
                "reference_hashes": list(result.get("reference_hashes") or []),
            }
        )
        filename = str(result.get("filename") or "").strip()
        if filename:
            output_path = safe_child_path(self.output_dir, Path(filename).name)
            if output_path.is_file():
                self._write_asset_metadata(
                    output_path,
                    {
                        "kind": "generated",
                        "prompt": str(request.get("prompt") or "").strip(),
                        "negative_prompt": str(request.get("negative_prompt") or "").strip(),
                        "reference_ids": list(result.get("reference_ids") or []),
                        "reference_hashes": list(result.get("reference_hashes") or []),
                        "reference_assets": list(result.get("reference_assets") or []),
                        "generation_provenance": result.get("generation_provenance") or {},
                        "generation_settings": result.get("generation_settings") or {},
                        "output_hash": result.get("output_hash") or "",
                    },
                )
        return result

    @staticmethod
    def _metadata_path(asset_path: Path) -> Path:
        return asset_path.with_suffix(f"{asset_path.suffix}.json")

    def _write_asset_metadata(self, asset_path: Path, payload: Mapping[str, Any]) -> None:
        metadata = {
            "schema_version": 1,
            "filename": asset_path.name,
            "created_at": datetime.now(timezone.utc).isoformat(),
            **dict(payload),
        }
        self._metadata_path(asset_path).write_text(
            json.dumps(metadata, indent=2, ensure_ascii=True),
            encoding="utf-8",
        )

    def _read_asset_metadata(self, asset_path: Path) -> dict[str, Any]:
        metadata_path = self._metadata_path(asset_path)
        if not metadata_path.is_file():
            return {}
        try:
            payload = json.loads(metadata_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}
        return dict(payload) if isinstance(payload, Mapping) else {}

    def list_assets(self) -> dict[str, Any]:
        assets: list[dict[str, Any]] = []
        for kind, root in (("generated", self.output_dir), ("imported", self.import_dir)):
            root.mkdir(parents=True, exist_ok=True)
            for asset_path in root.iterdir():
                if not asset_path.is_file() or asset_path.suffix.lower() not in {".png", ".jpg", ".jpeg", ".webp"}:
                    continue
                stat = asset_path.stat()
                metadata = self._read_asset_metadata(asset_path)
                assets.append(
                    {
                        "id": f"{kind}:{asset_path.name}",
                        "kind": kind,
                        "filename": asset_path.name,
                        "url": f"/api/visuals/assets/{kind}/{asset_path.name}",
                        "file_size": stat.st_size,
                        "created_at": metadata.get("created_at") or datetime.fromtimestamp(
                            stat.st_mtime,
                            tz=timezone.utc,
                        ).isoformat(),
                        "prompt": str(metadata.get("prompt") or ""),
                        "generation_provenance": metadata.get("generation_provenance") or {},
                        "import_provenance": metadata.get("import_provenance") or {},
                    }
                )
        assets.sort(key=lambda item: str(item.get("created_at") or ""), reverse=True)
        return {"assets": assets, "count": len(assets)}

    @staticmethod
    def _probe_image(path: Path) -> tuple[int, int]:
        ffprobe = shutil.which("ffprobe")
        if not ffprobe:
            raise ValidationError("FFprobe is not available in the Draft to Take backend.")
        command = [
            ffprobe,
            "-v", "error",
            "-select_streams", "v:0",
            "-show_entries", "stream=width,height",
            "-of", "json",
            str(path),
        ]
        completed = subprocess.run(command, capture_output=True, text=True, timeout=30, check=False)
        if completed.returncode != 0:
            raise ValidationError("The selected file is not a readable image.")
        try:
            streams = json.loads(completed.stdout or "{}").get("streams") or []
            width = int(streams[0]["width"])
            height = int(streams[0]["height"])
        except (IndexError, KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
            raise ValidationError("The selected file does not contain a readable image frame.") from exc
        if width <= 0 or height <= 0 or width > 8192 or height > 8192:
            raise ValidationError("Images must be between 1 and 8192 pixels on each side.")
        return width, height

    def import_asset(self, filename: str, content: bytes) -> dict[str, Any]:
        safe_source_name = clean_filename(Path(str(filename or "image")).name)
        source_suffix = Path(safe_source_name).suffix.lower()
        if source_suffix not in {".png", ".jpg", ".jpeg", ".webp"}:
            raise ValidationError("Import a PNG, JPEG, or WebP image.")
        if not content:
            raise ValidationError("The selected image is empty.")
        if len(content) > 25 * 1024 * 1024:
            raise ValidationError("Images must be 25 MB or smaller.")

        self.import_dir.mkdir(parents=True, exist_ok=True)
        temporary_path = self.import_dir / f".upload-{uuid.uuid4().hex}{source_suffix}"
        destination = self.import_dir / f"visual-import-{uuid.uuid4().hex}.png"
        temporary_path.write_bytes(content)
        try:
            width, height = self._probe_image(temporary_path)
            scale = min(1.0, 4096.0 / width, 4096.0 / height)
            output_width = max(2, int(width * scale) // 2 * 2)
            output_height = max(2, int(height * scale) // 2 * 2)
            ffmpeg = shutil.which("ffmpeg")
            if not ffmpeg:
                raise ValidationError("FFmpeg is not available in the Draft to Take backend.")
            completed = subprocess.run(
                [
                    ffmpeg,
                    "-hide_banner", "-loglevel", "error", "-y",
                    "-i", str(temporary_path),
                    "-frames:v", "1",
                    "-vf", f"scale={output_width}:{output_height}:flags=lanczos",
                    str(destination),
                ],
                capture_output=True,
                text=True,
                timeout=120,
                check=False,
            )
            if completed.returncode != 0 or not destination.is_file():
                raise ValidationError("Draft to Take could not safely decode that image.")
            digest = hashlib.sha256(destination.read_bytes()).hexdigest()
            self._write_asset_metadata(
                destination,
                {
                    "kind": "imported",
                    "import_provenance": {
                        "source_filename": safe_source_name,
                        "source_width": width,
                        "source_height": height,
                        "stored_width": output_width,
                        "stored_height": output_height,
                        "output_hash": f"sha256:{digest}",
                    },
                },
            )
            return {
                "filename": destination.name,
                "kind": "imported",
                "url": f"/api/visuals/assets/imported/{destination.name}",
                "file_size": destination.stat().st_size,
                "width": output_width,
                "height": output_height,
                "output_hash": f"sha256:{digest}",
            }
        finally:
            temporary_path.unlink(missing_ok=True)

    def resolve_asset(self, kind: str, filename: str) -> Path:
        roots = {"generated": self.output_dir, "imported": self.import_dir}
        root = roots.get(str(kind or "").strip().lower())
        if root is None:
            raise ValidationError("Invalid visual asset category.")
        path = safe_child_path(root, filename)
        if not path.is_file() or path.suffix.lower() not in {".png", ".jpg", ".jpeg", ".webp"}:
            raise ValidationError("Visual asset was not found.")
        return path


image_generation_service = ImageGenerationService()

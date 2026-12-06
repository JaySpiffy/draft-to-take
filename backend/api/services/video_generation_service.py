"""Loopback-only ComfyUI video generation through reviewed workflow profiles."""

from __future__ import annotations

import hashlib
import json
import math
import os
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Mapping
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlparse, urlunparse
from urllib.request import HTTPRedirectHandler, Request, build_opener

from ..config import settings
from ..core.app_paths import VIDEO_ASSETS_DIR
from ..core.path_security import clean_filename, safe_child_path
from ..exceptions import ValidationError, VisualGenerationError
from ..providers import provider_registry
from ..providers.adapters import ComfyUIVideoGenerationAdapter
from .image_generation_service import LOCAL_PROVIDER_HOSTS, image_generation_service


WAN_VIDEO_PROFILE_ID = "wan2.2-ti2v-5b"
LTX_VIDEO_PROFILE_ID = "ltx-video-2b-0.9.5"
DEFAULT_VIDEO_PROFILE_ID = WAN_VIDEO_PROFILE_ID

WAN_VIDEO_FILES = {
    "diffusion_models": "wan2.2_ti2v_5B_fp16.safetensors",
    "text_encoders": "umt5_xxl_fp8_e4m3fn_scaled.safetensors",
    "vae": "wan2.2_vae.safetensors",
}
LTX_VIDEO_FILES = {
    "checkpoints": "ltx-video-2b-v0.9.5.safetensors",
    "text_encoders": "t5xxl_fp16.safetensors",
}
WAN_RUNTIME_ARTIFACTS = {
    "diffusion_model": {
        "repo_id": "Comfy-Org/Wan_2.2_ComfyUI_Repackaged",
        "revision": "fb1388adc906ab39ffc26ee40e96b22886b56bc4",
        "filename": "split_files/diffusion_models/wan2.2_ti2v_5B_fp16.safetensors",
        "license": "Apache-2.0",
        "sha256": "456f901338bd9eadbded3828b819109a9b68e8a525ca5cf8d0049a69fcfeca1e",
        "size": 9_999_658_848,
    },
    "vae": {
        "repo_id": "Comfy-Org/Wan_2.2_ComfyUI_Repackaged",
        "revision": "fb1388adc906ab39ffc26ee40e96b22886b56bc4",
        "filename": "split_files/vae/wan2.2_vae.safetensors",
        "license": "Apache-2.0",
        "sha256": "e40321bd36b9709991dae2530eb4ac303dd168276980d3e9bc4b6e2b75fed156",
        "size": 1_409_400_960,
    },
    "text_encoder": {
        "repo_id": "Comfy-Org/Wan_2.1_ComfyUI_repackaged",
        "revision": "06e001fc51048fb03433a6fb25334de7836704a5",
        "filename": "split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors",
        "license": "Apache-2.0",
        "sha256": "c3355d30191f1f066b26d93fba017ae9809dce6c627dda5f6a66eaa651204f68",
        "size": 6_735_906_897,
    },
}
LTX_TEXT_ENCODER_PROVENANCE = {
    "repo_id": "Comfy-Org/mochi_preview_repackaged",
    "revision": "6c189aa65d7ba48dd63f43152c3c7b88660b8aad",
    "filename": "split_files/text_encoders/t5xxl_fp16.safetensors",
    "license": "Apache-2.0",
    "sha256": "6e480b09fae049a72d2a8c5fbccb8d3e92febeb233bbe9dfe7256958a9167635",
}
DEFAULT_NEGATIVE_PROMPT = (
    "worst quality, inconsistent motion, distorted subject, duplicate objects, "
    "warped anatomy, flicker, jitter, abrupt camera movement"
)
MAX_GENERATION_SEED = (2**32) - 1

VIDEO_PROFILES = {
    WAN_VIDEO_PROFILE_ID: {
        "label": "Wan2.2 TI2V 5B",
        "quality_tier": "quality",
        "description": "Production-quality 720p image-to-video with true five-second motion.",
        "required_files": WAN_VIDEO_FILES,
        "min_duration": 2.0,
        "max_duration": 5.0,
        "default_duration": 5.0,
        "default_width": 1280,
        "default_height": 704,
        "default_steps": 20,
        "min_steps": 12,
        "max_steps": 30,
        "supports_conditioning_strength": False,
        "runtime_artifacts": WAN_RUNTIME_ARTIFACTS,
    },
    LTX_VIDEO_PROFILE_ID: {
        "label": "LTX-Video 2B 0.9.5",
        "quality_tier": "preview",
        "description": "Fast lower-resolution motion previews for blocking a scene.",
        "required_files": LTX_VIDEO_FILES,
        "min_duration": 2.0,
        "max_duration": 8.0,
        "default_duration": 4.0,
        "default_width": 768,
        "default_height": 512,
        "default_steps": 30,
        "min_steps": 20,
        "max_steps": 40,
        "supports_conditioning_strength": True,
        "runtime_artifacts": {"text_encoder": LTX_TEXT_ENCODER_PROVENANCE},
    },
}


class _NoRedirectHandler(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _open_without_redirect(request: Request, *, timeout: float):
    return build_opener(_NoRedirectHandler()).open(request, timeout=timeout)


class VideoGenerationService:
    """Animate a trusted first-frame image through a user-managed ComfyUI server."""

    def __init__(
        self,
        *,
        output_dir: str | Path | None = None,
        open_url: Callable[..., Any] | None = None,
        sleep: Callable[[float], None] = time.sleep,
        running_in_container: bool | None = None,
    ) -> None:
        self.output_dir = Path(output_dir or VIDEO_ASSETS_DIR)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self._open_url = open_url or _open_without_redirect
        self._sleep = sleep
        self._running_in_container = (
            Path("/.dockerenv").exists()
            if running_in_container is None
            else bool(running_in_container)
        )

    @staticmethod
    def provider_catalogue() -> list[dict[str, Any]]:
        descriptor = provider_registry.descriptor("comfyui-video-generation")
        model = provider_registry.model_record(DEFAULT_VIDEO_PROFILE_ID) or {}
        return [
            {
                "provider_id": descriptor.id,
                "engine_id": descriptor.id,
                "label": descriptor.label,
                "protocol": descriptor.protocol,
                "purpose": "Animate one still image through a reviewed local ComfyUI workflow.",
                "base_url": "http://127.0.0.1:8188",
                "model": DEFAULT_VIDEO_PROFILE_ID,
                "model_label": model.get("display_name", "Wan2.2 TI2V 5B"),
                "model_license": model.get("license", "Unknown"),
                "commercial_status": model.get("commercial_status", "unknown"),
                "redistribution_status": model.get("redistribution_status", "unknown"),
                "capabilities": list(descriptor.capabilities),
                "lifecycle": list(descriptor.lifecycle),
                "user_managed": True,
                "selectable": True,
                "experimental": True,
                "profiles": [
                    {
                        "id": profile_id,
                        "label": profile["label"],
                        "quality_tier": profile["quality_tier"],
                        "description": profile["description"],
                    }
                    for profile_id, profile in VIDEO_PROFILES.items()
                ],
                "notice": "Video model files are installed separately in the user's ComfyUI runtime.",
            }
        ]

    def normalize_selection(self, selection: Mapping[str, Any] | None) -> dict[str, str]:
        payload = dict(selection or {})
        provider_id = str(payload.get("provider_id") or "comfyui-video-generation").strip()
        if provider_id != "comfyui-video-generation":
            raise ValidationError(f"Unsupported video provider: {provider_id}")
        model = str(payload.get("model") or DEFAULT_VIDEO_PROFILE_ID).strip()
        if model not in VIDEO_PROFILES:
            raise ValidationError(
                "Unsupported reviewed video profile. Choose Wan2.2 TI2V 5B or LTX-Video 2B 0.9.5."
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

    def _request(
        self,
        method: str,
        url: str,
        payload: Mapping[str, Any] | None = None,
        timeout: float = 20.0,
    ) -> bytes:
        data = None if payload is None else json.dumps(dict(payload)).encode("utf-8")
        attempts = 3 if method.upper() == "GET" else 1
        last_error: Exception | None = None
        for attempt in range(attempts):
            request = Request(
                url,
                data=data,
                method=method,
                headers={"Content-Type": "application/json", "Accept": "application/json, video/*"},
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

    def _upload_image(self, base_url: str, filename: str, content: bytes) -> dict[str, str]:
        boundary = f"----DraftToTake{uuid.uuid4().hex}"
        safe_name = clean_filename(Path(filename).name)
        parts = [
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{safe_name}\"\r\nContent-Type: image/png\r\n\r\n".encode("ascii"),
            content,
            f"\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"overwrite\"\r\n\r\ntrue".encode("ascii"),
            f"\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"type\"\r\n\r\ninput".encode("ascii"),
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
            raise VisualGenerationError(f"ComfyUI rejected the source image: {detail[:500]}") from exc
        except (URLError, TimeoutError, OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise VisualGenerationError("Could not upload the source image to local ComfyUI.") from exc
        if not isinstance(payload, Mapping) or not payload.get("name"):
            raise VisualGenerationError("ComfyUI did not accept the source image.")
        return {
            "name": str(payload.get("name")),
            "subfolder": str(payload.get("subfolder") or ""),
            "type": str(payload.get("type") or "input"),
        }

    def _folder_models(self, base_url: str, folder: str) -> list[str]:
        payload = self._request_json("GET", f"{base_url}/models/{folder}")
        if not isinstance(payload, list):
            raise VisualGenerationError(f"ComfyUI returned an invalid {folder} model list.")
        return sorted({str(item).strip() for item in payload if str(item).strip()})

    def list_models(self, selection: Mapping[str, Any] | None = None) -> dict[str, Any]:
        normalized = self.normalize_selection(selection)
        base_url = normalized["effective_base_url"]
        folders = sorted({
            folder
            for profile in VIDEO_PROFILES.values()
            for folder in profile["required_files"]
        })
        installed = {folder: self._folder_models(base_url, folder) for folder in folders}
        models = []
        for model_id, profile in VIDEO_PROFILES.items():
            required_files = dict(profile["required_files"])
            missing = [
                filename
                for folder, filename in required_files.items()
                if filename not in installed[folder]
            ]
            record = provider_registry.model_record(model_id) or {}
            models.append(
                {
                    "id": model_id,
                    "label": profile["label"],
                    "quality_tier": profile["quality_tier"],
                    "description": profile["description"],
                    "available": not missing,
                    "missing_files": missing,
                    "required_files": required_files,
                    "model_license": record.get("license", "Unknown"),
                    "commercial_status": record.get("commercial_status", "unknown"),
                    "selected": model_id == normalized["model"],
                }
            )
        return {
            "provider_id": normalized["provider_id"],
            "base_url": normalized["base_url"],
            "effective_base_url": base_url,
            "selected_model": normalized["model"],
            "models": models,
        }

    def test_provider(self, selection: Mapping[str, Any] | None = None) -> dict[str, Any]:
        normalized = self.normalize_selection(selection)
        stats = self._request_json("GET", f"{normalized['effective_base_url']}/system_stats")
        models = self.list_models(normalized)
        profile = next(
            item for item in models["models"] if item["id"] == normalized["model"]
        )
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
                else f"ComfyUI is reachable, but the {profile['label']} files are incomplete."
            ),
        }

    @staticmethod
    def _clamp_dimension(value: Any, default: int, maximum: int = 1280) -> int:
        try:
            resolved = int(value)
        except (TypeError, ValueError):
            resolved = default
        resolved = max(256, min(maximum, resolved))
        return max(64, (resolved // 32) * 32)

    @staticmethod
    def _frame_count(
        duration: Any,
        fps: int = 24,
        *,
        default: float = 4.0,
        minimum: float = 2.0,
        maximum: float = 8.0,
    ) -> int:
        try:
            seconds = float(duration)
        except (TypeError, ValueError):
            seconds = default
        seconds = max(minimum, min(maximum, seconds))
        # Wan/LTX frame counts must be 8n+1. Round upward so generated footage
        # always covers the requested timeline slot instead of ending early.
        return max(9, min(193, int(math.ceil(((seconds * fps) - 1) / 8)) * 8 + 1))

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
    def build_ltx_workflow(request: Mapping[str, Any], uploaded_image: str) -> dict[str, Any]:
        prompt = str(request.get("prompt") or "").strip()
        if not prompt:
            raise ValidationError("A motion prompt is required.")
        width = VideoGenerationService._clamp_dimension(request.get("width"), 768)
        height = VideoGenerationService._clamp_dimension(request.get("height"), 512)
        fps = 24
        length = VideoGenerationService._frame_count(request.get("duration"), fps)
        seed = VideoGenerationService._resolve_seed(request.get("seed"))
        steps = max(20, min(40, int(request.get("steps") or 30)))
        strength = max(0.5, min(1.0, float(request.get("conditioning_strength") or 1.0)))
        negative_prompt = str(request.get("negative_prompt") or DEFAULT_NEGATIVE_PROMPT).strip()
        prefix = f"draft-to-take-motion-{uuid.uuid4().hex[:12]}"

        return {
            "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": LTX_VIDEO_FILES["checkpoints"]}},
            "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": LTX_VIDEO_FILES["text_encoders"], "type": "ltxv", "device": "cpu"}},
            "3": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": prompt}},
            "4": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": negative_prompt}},
            "5": {"class_type": "LoadImage", "inputs": {"image": uploaded_image}},
            "6": {"class_type": "LTXVPreprocess", "inputs": {"image": ["5", 0], "img_compression": 40}},
            "7": {"class_type": "LTXVImgToVideo", "inputs": {"positive": ["3", 0], "negative": ["4", 0], "vae": ["1", 2], "image": ["6", 0], "width": width, "height": height, "length": length, "batch_size": 1, "strength": strength}},
            "8": {"class_type": "LTXVConditioning", "inputs": {"positive": ["7", 0], "negative": ["7", 1], "frame_rate": 25.0}},
            "9": {"class_type": "LTXVScheduler", "inputs": {"steps": steps, "max_shift": 2.05, "base_shift": 0.95, "stretch": True, "terminal": 0.1, "latent": ["7", 2]}},
            "10": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler"}},
            "11": {"class_type": "SamplerCustom", "inputs": {"model": ["1", 0], "add_noise": True, "noise_seed": seed, "cfg": 3.0, "positive": ["8", 0], "negative": ["8", 1], "sampler": ["10", 0], "sigmas": ["9", 0], "latent_image": ["7", 2]}},
            "12": {"class_type": "VAEDecode", "inputs": {"samples": ["11", 0], "vae": ["1", 2]}},
            "13": {"class_type": "SaveWEBM", "inputs": {"images": ["12", 0], "filename_prefix": prefix, "codec": "vp9", "fps": float(fps), "crf": 18.0}},
        }

    @staticmethod
    def build_wan_workflow(request: Mapping[str, Any], uploaded_image: str) -> dict[str, Any]:
        prompt = str(request.get("prompt") or "").strip()
        if not prompt:
            raise ValidationError("A motion prompt is required.")
        profile = VIDEO_PROFILES[WAN_VIDEO_PROFILE_ID]
        width = VideoGenerationService._clamp_dimension(
            request.get("width"),
            int(profile["default_width"]),
            int(profile["default_width"]),
        )
        height = VideoGenerationService._clamp_dimension(
            request.get("height"),
            int(profile["default_height"]),
            int(profile["default_height"]),
        )
        fps = 24
        length = VideoGenerationService._frame_count(
            request.get("duration"),
            fps,
            default=float(profile["default_duration"]),
            minimum=float(profile["min_duration"]),
            maximum=float(profile["max_duration"]),
        )
        seed = VideoGenerationService._resolve_seed(request.get("seed"))
        steps = max(
            int(profile["min_steps"]),
            min(int(profile["max_steps"]), int(request.get("steps") or profile["default_steps"])),
        )
        negative_prompt = str(request.get("negative_prompt") or DEFAULT_NEGATIVE_PROMPT).strip()
        prefix = f"draft-to-take-wan-motion-{uuid.uuid4().hex[:12]}"

        return {
            "1": {"class_type": "UNETLoader", "inputs": {"unet_name": WAN_VIDEO_FILES["diffusion_models"], "weight_dtype": "default"}},
            "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": WAN_VIDEO_FILES["text_encoders"], "type": "wan", "device": "default"}},
            "3": {"class_type": "VAELoader", "inputs": {"vae_name": WAN_VIDEO_FILES["vae"]}},
            "4": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": prompt}},
            "5": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": negative_prompt}},
            "6": {"class_type": "LoadImage", "inputs": {"image": uploaded_image}},
            "7": {"class_type": "Wan22ImageToVideoLatent", "inputs": {"vae": ["3", 0], "start_image": ["6", 0], "width": width, "height": height, "length": length, "batch_size": 1}},
            "8": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["1", 0], "shift": 8.0}},
            "9": {"class_type": "KSampler", "inputs": {"model": ["8", 0], "seed": seed, "steps": steps, "cfg": 5.0, "sampler_name": "uni_pc", "scheduler": "simple", "positive": ["4", 0], "negative": ["5", 0], "latent_image": ["7", 0], "denoise": 1.0}},
            "10": {"class_type": "VAEDecode", "inputs": {"samples": ["9", 0], "vae": ["3", 0]}},
            "11": {"class_type": "CreateVideo", "inputs": {"images": ["10", 0], "fps": float(fps)}},
            "12": {"class_type": "SaveVideo", "inputs": {"video": ["11", 0], "filename_prefix": prefix, "format": "mp4", "codec": "h264"}},
        }

    @staticmethod
    def _first_output_video(history: Mapping[str, Any]) -> dict[str, str] | None:
        outputs = history.get("outputs") if isinstance(history, Mapping) else None
        if not isinstance(outputs, Mapping):
            return None
        for output in outputs.values():
            if not isinstance(output, Mapping):
                continue
            for key in ("videos", "gifs", "images"):
                media_items = output.get(key)
                if not isinstance(media_items, list):
                    continue
                for item in media_items:
                    filename = str(item.get("filename") or "") if isinstance(item, Mapping) else ""
                    if filename.lower().endswith((".webm", ".mp4", ".mov", ".mkv")):
                        return {
                            "filename": filename,
                            "subfolder": str(item.get("subfolder") or ""),
                            "type": str(item.get("type") or "output"),
                        }
        return None

    def _run_video_workflow(self, request: Mapping[str, Any]) -> dict[str, Any]:
        selection = self.normalize_selection(request.get("selection") if isinstance(request, Mapping) else None)
        model_id = selection["model"]
        profile = VIDEO_PROFILES[model_id]
        status = self.test_provider(selection)
        if not status["profile_ready"]:
            raise ValidationError(
                f"{profile['label']} is not ready in ComfyUI. Missing: "
                + ", ".join(status["missing_files"])
            )

        source_kind = str(request.get("source_kind") or "generated").strip().lower()
        source_filename = clean_filename(Path(str(request.get("source_filename") or "")).name)
        if not source_filename:
            raise ValidationError("Select a source image before animating the shot.")
        source_path = image_generation_service.resolve_asset(source_kind, source_filename)
        source_bytes = source_path.read_bytes()
        source_hash = f"sha256:{hashlib.sha256(source_bytes).hexdigest()}"
        base_url = selection["effective_base_url"]
        uploaded = self._upload_image(base_url, f"dtt-{uuid.uuid4().hex}-{source_path.name}", source_bytes)
        uploaded_image = "/".join(part for part in (uploaded["subfolder"], uploaded["name"]) if part)
        workflow = (
            self.build_wan_workflow(request, uploaded_image)
            if model_id == WAN_VIDEO_PROFILE_ID
            else self.build_ltx_workflow(request, uploaded_image)
        )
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
                messages = status_payload.get("messages") or []
                raise VisualGenerationError(
                    "ComfyUI reported a video-generation error. "
                    + (str(messages[-1])[:500] if messages else "Check its queue log for details.")
                )
            output = self._first_output_video(history)
            if output:
                break
            self._sleep(1.0)
        if not output:
            raise VisualGenerationError("Timed out waiting for ComfyUI video generation.", status_code=504)

        video_bytes = self._request("GET", f"{base_url}/view?{urlencode(output)}", timeout=120.0)
        if not video_bytes:
            raise VisualGenerationError("ComfyUI returned an empty video.")
        suffix = Path(output["filename"]).suffix.lower()
        if suffix not in {".webm", ".mp4", ".mov", ".mkv"}:
            suffix = ".webm"
        destination = self.output_dir / f"visual-motion-{uuid.uuid4().hex}{suffix}"
        destination.write_bytes(video_bytes)
        digest = hashlib.sha256(video_bytes).hexdigest()
        fps = 24
        frame_count = int(workflow["7"]["inputs"]["length"])
        duration = frame_count / fps
        if model_id == WAN_VIDEO_PROFILE_ID:
            generation_settings = {
                "prompt": str(request.get("prompt") or "").strip(),
                "negative_prompt": str(request.get("negative_prompt") or DEFAULT_NEGATIVE_PROMPT).strip(),
                "width": int(workflow["7"]["inputs"]["width"]),
                "height": int(workflow["7"]["inputs"]["height"]),
                "frame_count": frame_count,
                "fps": fps,
                "steps": int(workflow["9"]["inputs"]["steps"]),
                "seed": int(workflow["9"]["inputs"]["seed"]),
                "cfg": float(workflow["9"]["inputs"]["cfg"]),
                "sampler": str(workflow["9"]["inputs"]["sampler_name"]),
                "scheduler": str(workflow["9"]["inputs"]["scheduler"]),
            }
        else:
            generation_settings = {
                "prompt": str(request.get("prompt") or "").strip(),
                "negative_prompt": str(request.get("negative_prompt") or DEFAULT_NEGATIVE_PROMPT).strip(),
                "width": int(workflow["7"]["inputs"]["width"]),
                "height": int(workflow["7"]["inputs"]["height"]),
                "frame_count": frame_count,
                "fps": fps,
                "steps": int(workflow["9"]["inputs"]["steps"]),
                "seed": int(workflow["11"]["inputs"]["noise_seed"]),
                "conditioning_strength": float(workflow["7"]["inputs"]["strength"]),
            }
        return {
            "filename": destination.name,
            "path": destination.as_posix(),
            "output_hash": f"sha256:{digest}",
            "source_image_hash": source_hash,
            "source_filename": source_filename,
            "source_kind": source_kind,
            "prompt_id": prompt_id,
            "workflow_profile": model_id,
            "model_id": model_id,
            "model_revision": str((provider_registry.model_record(model_id) or {}).get("revision") or ""),
            "duration": round(duration, 3),
            "generation_settings": generation_settings,
        }

    def _run_ltx_workflow(self, request: Mapping[str, Any]) -> dict[str, Any]:
        payload = dict(request)
        payload["selection"] = {
            **dict(payload.get("selection") or {}),
            "model": LTX_VIDEO_PROFILE_ID,
        }
        return self._run_video_workflow(payload)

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

    def generate(self, request: Mapping[str, Any]) -> dict[str, Any]:
        adapter = ComfyUIVideoGenerationAdapter(generate_callback=self._run_video_workflow)
        result = dict(adapter.generate_video(dict(request)))
        model_id = str(result.get("model_id") or DEFAULT_VIDEO_PROFILE_ID)
        profile = VIDEO_PROFILES[model_id]
        result["generation_provenance"]["extra"].update(
            {
                "workflow_profile": model_id,
                "quality_tier": profile["quality_tier"],
                "runtime_artifacts": dict(profile["runtime_artifacts"]),
                "source_image_hash": result.get("source_image_hash", ""),
                "output_hash": result.get("output_hash", ""),
                "prompt_id": result.get("prompt_id", ""),
            }
        )
        filename = str(result.get("filename") or "").strip()
        if filename:
            output_path = safe_child_path(self.output_dir, Path(filename).name)
            if output_path.is_file():
                self._write_asset_metadata(
                    output_path,
                    {
                        "kind": "video-generated",
                        "media_type": "video",
                        "prompt": str(request.get("prompt") or "").strip(),
                        "duration": result.get("duration") or 0.0,
                        "source_filename": result.get("source_filename") or "",
                        "source_kind": result.get("source_kind") or "generated",
                        "source_image_hash": result.get("source_image_hash") or "",
                        "generation_provenance": result.get("generation_provenance") or {},
                        "generation_settings": result.get("generation_settings") or {},
                        "output_hash": result.get("output_hash") or "",
                    },
                )
        return result

    def list_assets(self) -> dict[str, Any]:
        assets: list[dict[str, Any]] = []
        self.output_dir.mkdir(parents=True, exist_ok=True)
        for asset_path in self.output_dir.iterdir():
            if not asset_path.is_file() or asset_path.suffix.lower() not in {".webm", ".mp4", ".mov", ".mkv"}:
                continue
            stat = asset_path.stat()
            metadata = self._read_asset_metadata(asset_path)
            assets.append(
                {
                    "id": f"video-generated:{asset_path.name}",
                    "kind": "video-generated",
                    "media_type": "video",
                    "filename": asset_path.name,
                    "url": f"/api/visuals/video/assets/{asset_path.name}",
                    "file_size": stat.st_size,
                    "duration": float(metadata.get("duration") or 0.0),
                    "created_at": metadata.get("created_at") or datetime.fromtimestamp(
                        stat.st_mtime,
                        tz=timezone.utc,
                    ).isoformat(),
                    "prompt": str(metadata.get("prompt") or ""),
                    "source_filename": str(metadata.get("source_filename") or ""),
                    "source_kind": str(metadata.get("source_kind") or ""),
                    "generation_provenance": metadata.get("generation_provenance") or {},
                }
            )
        assets.sort(key=lambda item: str(item.get("created_at") or ""), reverse=True)
        return {"assets": assets, "count": len(assets)}

    def interrupt(self, selection: Mapping[str, Any] | None = None) -> dict[str, Any]:
        normalized = self.normalize_selection(selection)
        self._request("POST", f"{normalized['effective_base_url']}/interrupt", payload={}, timeout=20.0)
        return {"interrupted": True, "provider_id": normalized["provider_id"]}

    def resolve_asset(self, filename: str) -> Path:
        path = safe_child_path(self.output_dir, filename)
        if not path.is_file() or path.suffix.lower() not in {".webm", ".mp4", ".mov", ".mkv"}:
            raise ValidationError("Generated video asset was not found.")
        return path


video_generation_service = VideoGenerationService()

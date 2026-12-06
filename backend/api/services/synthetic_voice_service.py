"""
Prepared-voice designer adapters for voice onboarding.

This service never participates in Script Canvas or timeline rendering. It only
creates a prepared WAV in ``shared/audio/speakers`` so IndexTTS2 can use that
file through the normal speaker-reference path.
"""

import base64
import binascii
import gc
import json
import re
import time
from pathlib import Path
from typing import Any, Callable, Dict, Optional
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from urllib.parse import urlparse

from ..config import settings
from ..core.app_paths import SPEAKERS_DIR
from ..exceptions import TTSError, ValidationError
from ..providers.adapters import (
    CompatibleLocalVoiceDesignerAdapter,
    OmniVoiceDesignerAdapter,
    QwenVoiceDesignerAdapter,
)
from ..synthetic_voice_options import (
    OMNIVOICE_BASELINE_AGES,
    OMNIVOICE_BASELINE_ENGLISH_ACCENTS,
    OMNIVOICE_BASELINE_GENDERS,
    OMNIVOICE_BASELINE_PITCHES,
    OMNIVOICE_BASELINE_STYLES,
)
from .voice_designer_policy import (
    get_voice_designer_policy,
    normalize_distribution_tier,
    provider_block_reason,
)


SUPPORTED_OMNIVOICE_ENGLISH_INSTRUCTS = {
    "male",
    "female",
    "teenager",
    "young adult",
    "middle-aged",
    "elderly",
    "very low pitch",
    "low pitch",
    "moderate pitch",
    "high pitch",
    "very high pitch",
    "whisper",
    "american accent",
    "british accent",
    "australian accent",
    "canadian accent",
    "indian accent",
    "korean accent",
    "japanese accent",
    "portuguese accent",
    "russian accent",
}

OMNIVOICE_PROVIDER_ID = "omnivoice"
QWEN_VOICE_PROVIDER_ID = "qwen3-tts-voice-design"
COMPATIBLE_LOCAL_PROVIDER_ID = "compatible-local"
VOICE_DESIGNER_PROTOCOL = "draft-voice-designer-v1"
MAX_EXTERNAL_AUDIO_BYTES = 50 * 1024 * 1024
LOCAL_PROVIDER_HOSTS = {"localhost", "127.0.0.1", "::1", "host.docker.internal"}


class SyntheticVoiceService:
    """Lazy OmniVoice adapter that saves generated voice-design audio as speakers."""

    def __init__(
        self,
        speakers_dir: Optional[Path] = None,
        model_id: Optional[str] = None,
        model_factory: Optional[Callable[..., Any]] = None,
        audio_saver: Optional[Callable[[Any, Path, int], None]] = None,
        external_service_url: Optional[str] = None,
        http_client: Optional[Callable[[str, str, Optional[Dict[str, Any]], float], Dict[str, Any]]] = None,
        http_timeout: Optional[float] = None,
        provider_id: Optional[str] = None,
        distribution_tier: Optional[str] = None,
    ):
        self.speakers_dir = Path(speakers_dir or SPEAKERS_DIR)
        requested_provider_id = provider_id or settings.voice_designer_provider
        self.provider_policy = get_voice_designer_policy(requested_provider_id, model_id)
        self.model_id = str(model_id or self.provider_policy.model_id).strip()
        self.model_factory = model_factory
        self.audio_saver = audio_saver
        if self.provider_policy.provider_id == COMPATIBLE_LOCAL_PROVIDER_ID:
            configured_url = ""
        elif external_service_url is None and (model_factory is not None or audio_saver is not None):
            configured_url = ""
        elif self.provider_policy.provider_id == QWEN_VOICE_PROVIDER_ID:
            configured_url = settings.qwen_voice_service_url or ""
        else:
            configured_url = settings.omnivoice_service_url or ""
        self.external_service_url = (external_service_url if external_service_url is not None else configured_url).rstrip("/")
        self._validate_provider_configuration()
        self.http_client = http_client
        configured_timeout = (
            settings.qwen_voice_service_timeout
            if self.provider_policy.provider_id == QWEN_VOICE_PROVIDER_ID
            else settings.omnivoice_service_timeout
        )
        self.http_timeout = float(http_timeout if http_timeout is not None else configured_timeout)
        self.distribution_tier = normalize_distribution_tier(distribution_tier or settings.distribution_tier)
        self._model = None
        self._model_loaded_at: Optional[float] = None
        self._device_map = ""
        self.speakers_dir.mkdir(parents=True, exist_ok=True)
        if self.provider_policy.provider_id == COMPATIBLE_LOCAL_PROVIDER_ID:
            self.engine_adapter = CompatibleLocalVoiceDesignerAdapter(
                generate_callback=self._synthesize_voice_impl,
                health_callback=self.status,
                model_id=self.model_id,
            )
        elif self.provider_policy.provider_id == QWEN_VOICE_PROVIDER_ID:
            self.engine_adapter = QwenVoiceDesignerAdapter(
                generate_callback=self._synthesize_voice_impl,
                health_callback=self.status,
            )
        else:
            self.engine_adapter = OmniVoiceDesignerAdapter(
                generate_callback=self._synthesize_voice_impl,
                health_callback=self.status,
            )

    def _validate_provider_configuration(self) -> None:
        if self.provider_policy.provider_id != COMPATIBLE_LOCAL_PROVIDER_ID:
            return
        if not self.model_id:
            raise ValueError("Compatible local Voice Designer needs a model identifier.")
        if not self.external_service_url:
            raise ValueError("Compatible local Voice Designer needs a loopback service URL.")
        parsed = urlparse(self.external_service_url)
        hostname = str(parsed.hostname or "").lower()
        if parsed.scheme != "http" or hostname not in LOCAL_PROVIDER_HOSTS:
            raise ValueError(
                "Compatible local Voice Designer must use an http:// loopback URL "
                "(localhost, 127.0.0.1, ::1, or host.docker.internal)."
            )

    def is_available(self) -> bool:
        """Return whether the selected Voice Designer can be reached."""
        if self._provider_block_reason():
            return False
        if self.external_service_url:
            return bool(self.status().get("available"))
        if self.provider_policy.provider_id != OMNIVOICE_PROVIDER_ID:
            return False
        if self.model_factory is not None:
            return True
        try:
            import omnivoice  # noqa: F401
        except Exception:
            return False
        return True

    def _purpose(self) -> str:
        return self.provider_policy.purpose

    def _provider_block_reason(self) -> str:
        return provider_block_reason(self.provider_policy, self.distribution_tier)

    def _provider_details(self) -> Dict[str, Any]:
        return {
            **self.provider_policy.as_dict(),
            "distribution_tier": self.distribution_tier,
            "blocked_reason": self._provider_block_reason(),
        }

    def _external_revision_error(self, status: Dict[str, Any]) -> str:
        if self.provider_policy.provider_id not in {OMNIVOICE_PROVIDER_ID, QWEN_VOICE_PROVIDER_ID}:
            return ""
        expected = self._clean_text(self.provider_policy.model_revision)
        actual = self._clean_text(status.get("model_revision"))
        if not expected:
            return ""
        if not actual:
            return (
                f"{self.provider_policy.label} did not report its loaded model revision. "
                "Repair or update the Voice Designer runtime before generating a prepared voice."
            )
        if actual != expected:
            return (
                f"{self.provider_policy.label} revision mismatch: expected {expected}, but the sidecar reported "
                f"{actual}. Repair the Voice Designer model pack before generating."
            )
        return ""

    def _external_compatibility_error(self, status: Dict[str, Any]) -> str:
        revision_error = self._external_revision_error(status)
        if revision_error:
            return revision_error
        if self.provider_policy.provider_id == QWEN_VOICE_PROVIDER_ID:
            protocol = self._clean_text(status.get("protocol"))
            if protocol != VOICE_DESIGNER_PROTOCOL:
                return (
                    f"Qwen VoiceDesign must report protocol {VOICE_DESIGNER_PROTOCOL}; "
                    f"it reported {protocol or 'no protocol'}."
                )
            reported_model = self._clean_text(status.get("model_id") or status.get("model"))
            if reported_model != self.model_id:
                return (
                    f"Qwen VoiceDesign reported model {reported_model or 'unknown'}, but Draft to Take "
                    f"requires {self.model_id}."
                )
            return ""
        if self.provider_policy.provider_id != COMPATIBLE_LOCAL_PROVIDER_ID:
            return ""

        protocol = self._clean_text(status.get("protocol"))
        if protocol != VOICE_DESIGNER_PROTOCOL:
            return (
                f"The local Voice Designer must report protocol {VOICE_DESIGNER_PROTOCOL}; "
                f"it reported {protocol or 'no protocol'}."
            )
        reported_model = self._clean_text(status.get("model_id") or status.get("model"))
        advertised_models = status.get("models") or []
        model_ids = {
            self._clean_text(item.get("id") if isinstance(item, dict) else item)
            for item in advertised_models
        }
        model_ids.discard("")
        if reported_model and reported_model != self.model_id and self.model_id not in model_ids:
            return (
                f"The local Voice Designer reported model {reported_model}, but this project selected "
                f"{self.model_id}."
            )
        if not reported_model and self.model_id not in model_ids:
            return f"The local Voice Designer did not report the selected model {self.model_id}."
        return ""

    def _assert_provider_allowed(self) -> None:
        reason = self._provider_block_reason()
        if reason:
            raise TTSError(reason, details=self._provider_details())

    def _external_request(
        self,
        method: str,
        path: str,
        payload: Optional[Dict[str, Any]] = None,
        timeout: Optional[float] = None,
    ) -> Dict[str, Any]:
        if not self.external_service_url:
            raise TTSError(f"{self.provider_policy.label} service URL is not configured.")

        request_timeout = float(timeout if timeout is not None else self.http_timeout)
        if self.http_client is not None:
            return self.http_client(method, path, payload, request_timeout)

        url = f"{self.external_service_url}{path}"
        data = None if payload is None else json.dumps(payload).encode("utf-8")
        headers = {"Accept": "application/json"}
        if data is not None:
            headers["Content-Type"] = "application/json"

        request = Request(url, data=data, headers=headers, method=method)
        try:
            with urlopen(request, timeout=request_timeout) as response:
                body = response.read().decode("utf-8")
        except HTTPError as exc:
            error_body = exc.read().decode("utf-8", errors="replace")
            raise TTSError(
                f"{self.provider_policy.label} returned HTTP {exc.code}",
                details={"service_url": self.external_service_url, "response": error_body[:1000]},
            ) from exc
        except URLError as exc:
            raise TTSError(
                f"{self.provider_policy.label} is not reachable: {exc.reason}",
                details={"service_url": self.external_service_url},
            ) from exc
        except TimeoutError as exc:
            raise TTSError(
                f"{self.provider_policy.label} request timed out.",
                details={"service_url": self.external_service_url, "timeout": request_timeout},
            ) from exc

        try:
            return json.loads(body or "{}")
        except json.JSONDecodeError as exc:
            raise TTSError(
                f"{self.provider_policy.label} returned invalid JSON.",
                details={"service_url": self.external_service_url, "response": body[:1000]},
            ) from exc

    def status(self) -> Dict[str, Any]:
        """Return lightweight availability/loading status for the UI."""
        provider_details = self._provider_details()
        if provider_details["blocked_reason"]:
            return {
                "available": False,
                "model_loaded": False,
                "model_id": self.provider_policy.model_id,
                "device": "",
                "purpose": self._purpose(),
                "mode": "policy-blocked",
                **provider_details,
            }
        if self.external_service_url:
            try:
                status = self._external_request("GET", "/status", timeout=min(self.http_timeout, 10.0))
                loaded_revision = self._clean_text(status.get("model_revision"))
                compatibility_error = self._external_compatibility_error(status)
                status.setdefault("available", False)
                status.setdefault("model_loaded", False)
                status.setdefault("model_id", self.model_id)
                status["purpose"] = self._purpose()
                status["mode"] = (
                    "external-local"
                    if self.provider_policy.provider_id == COMPATIBLE_LOCAL_PROVIDER_ID
                    else "external-container"
                )
                status["service_url"] = self.external_service_url
                status.update(provider_details)
                status["loaded_model_revision"] = loaded_revision
                status["revision_match"] = not compatibility_error
                if compatibility_error:
                    status["available"] = False
                    status["service_error"] = compatibility_error
                return status
            except Exception as exc:
                message = getattr(exc, "message", str(exc))
                if message.startswith("TTS generation error: "):
                    message = message.replace("TTS generation error: ", "", 1)
                return {
                    "available": False,
                    "model_loaded": False,
                    "model_id": self.model_id,
                    "device": "",
                    "purpose": self._purpose(),
                    "mode": (
                        "external-local"
                        if self.provider_policy.provider_id == COMPATIBLE_LOCAL_PROVIDER_ID
                        else "external-container"
                    ),
                    "service_url": self.external_service_url,
                    "service_error": message,
                    **provider_details,
                }

        return {
            "available": self.is_available(),
            "model_loaded": self._model is not None,
            "model_id": self.model_id,
            "device": self._device_map,
            "purpose": self._purpose(),
            "mode": "in-process",
            **provider_details,
        }

    def unload_model(self) -> Dict[str, Any]:
        """Unload the selected prepared-voice designer if it is resident."""
        if self.external_service_url:
            result = self._external_request("POST", "/unload")
            result.setdefault("model_loaded", False)
            return result

        was_loaded = self._model is not None
        self._model = None
        self._model_loaded_at = None
        gc.collect()
        try:
            import torch

            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        except Exception:
            pass
        return {"model_loaded": False, "unloaded": was_loaded}

    def _resolve_device_map(self) -> str:
        try:
            import torch

            if settings.use_gpu and torch.cuda.is_available():
                return "cuda:0"
            if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
                return "mps"
        except Exception:
            pass
        return "cpu"

    def _resolve_dtype(self, device_map: str):
        import torch

        return torch.float16 if str(device_map).startswith("cuda") else torch.float32

    def _load_model(self):
        if self._model is not None:
            return self._model

        device_map = self._resolve_device_map()
        self._device_map = device_map
        try:
            if self.model_factory is None:
                from omnivoice import OmniVoice

                self.model_factory = OmniVoice.from_pretrained
            self._model = self.model_factory(
                self.model_id,
                device_map=device_map,
                dtype=self._resolve_dtype(device_map),
            )
            self._model_loaded_at = time.time()
            return self._model
        except ImportError as exc:
            raise TTSError(
                "OmniVoice is not installed in the backend. Install the optional `omnivoice` package to enable synthetic character voices.",
                details={"model_id": self.model_id},
            ) from exc
        except Exception as exc:
            raise TTSError(f"Failed to load OmniVoice: {exc}", details={"model_id": self.model_id}) from exc

    def _clean_text(self, value: Any) -> str:
        return " ".join(str(value or "").split()).strip()

    def _safe_stem(self, value: str) -> str:
        stem = Path(self._clean_text(value)).stem
        stem = re.sub(r"[^A-Za-z0-9._-]+", "_", stem).strip("._-")
        return (stem or f"synthetic_voice_{int(time.time())}")[:80]

    def _unique_output_path(self, output_name: str) -> Path:
        stem = self._safe_stem(output_name)
        candidate = self.speakers_dir / f"{stem}.wav"
        suffix = 2
        while candidate.exists():
            candidate = self.speakers_dir / f"{stem}_{suffix}.wav"
            suffix += 1
        return candidate

    def _materialize_external_audio(
        self,
        result: Dict[str, Any],
        output_name: str,
    ) -> Dict[str, Any]:
        """Persist contract-returned audio without trusting arbitrary filesystem paths."""
        encoded_audio = result.pop("audio_base64", None) or result.pop("audioBase64", None)
        if encoded_audio:
            try:
                audio_bytes = base64.b64decode(str(encoded_audio), validate=True)
            except (binascii.Error, ValueError) as exc:
                raise TTSError(f"{self.provider_policy.label} returned invalid base64 audio.") from exc
            if not audio_bytes:
                raise TTSError(f"{self.provider_policy.label} returned an empty audio file.")
            if len(audio_bytes) > MAX_EXTERNAL_AUDIO_BYTES:
                raise TTSError(
                    f"{self.provider_policy.label} returned audio larger than 50 MB.",
                    details={"size_bytes": len(audio_bytes)},
                )
            requested_name = Path(str(result.get("filename") or output_name or "prepared_voice")).stem
            output_path = self._unique_output_path(requested_name)
            output_path.write_bytes(audio_bytes)
            result["filename"] = output_path.name
            result["file_path"] = str(output_path)
            result["size_bytes"] = len(audio_bytes)
            return result

        filename = Path(str(result.get("filename") or "")).name
        raw_path = str(result.get("file_path") or "").strip()
        output_path = Path(raw_path) if raw_path else (self.speakers_dir / filename if filename else Path())
        if self.provider_policy.provider_id == COMPATIBLE_LOCAL_PROVIDER_ID:
            if not filename and not raw_path:
                raise TTSError(
                    f"{self.provider_policy.label} must return audio_base64 or a prepared-voice file path."
                )
            try:
                resolved_path = output_path.resolve()
                resolved_speakers = self.speakers_dir.resolve()
                resolved_path.relative_to(resolved_speakers)
            except (OSError, ValueError) as exc:
                raise TTSError(
                    f"{self.provider_policy.label} returned a file outside Draft to Take's prepared-voice folder."
                ) from exc
            if not resolved_path.is_file():
                raise TTSError(
                    f"{self.provider_policy.label} did not provide audio bytes and its prepared-voice file was not found."
                )
            result["filename"] = resolved_path.name
            result["file_path"] = str(resolved_path)
            result["size_bytes"] = resolved_path.stat().st_size
        return result

    def _write_voice_origin_metadata(self, output_path: Path, voice_result: Dict[str, Any]) -> None:
        metadata = {
            "voice_origin": "ai_synth",
            "voice_origin_label": "AI Synth",
            "engine": voice_result.get("engine") or self.engine_adapter.descriptor.adapter_family,
            "model_id": voice_result.get("model_id") or self.model_id,
            "voice_prompt": voice_result.get("voice_prompt"),
            "sample_text": voice_result.get("sample_text"),
            "script_label": voice_result.get("script_label"),
            "voice_designer_provider": self.provider_policy.provider_id,
            "model_revision": (
                voice_result.get("loaded_model_revision")
                or voice_result.get("model_revision")
                or self.provider_policy.model_revision
            ),
            "expected_model_revision": self.provider_policy.model_revision,
            "model_license": self.provider_policy.license_label,
            "model_commercial_use": self.provider_policy.commercial_use,
            "distribution_tier": self.distribution_tier,
            "generation_provenance": voice_result.get("generation_provenance") or {},
        }
        try:
            output_path.with_suffix(".voice.json").write_text(
                json.dumps(metadata, indent=2, sort_keys=True),
                encoding="utf-8",
            )
        except OSError:
            return

    def _save_audio(self, audio: Any, output_path: Path, sample_rate: int = 24000) -> None:
        if self.audio_saver is not None:
            self.audio_saver(audio, output_path, sample_rate)
            return

        import torch
        import torchaudio

        audio_tensor = audio[0] if isinstance(audio, (list, tuple)) else audio
        if hasattr(audio_tensor, "detach"):
            audio_tensor = audio_tensor.detach().cpu()
        else:
            audio_tensor = torch.as_tensor(audio_tensor)
        if audio_tensor.ndim == 1:
            audio_tensor = audio_tensor.unsqueeze(0)
        torchaudio.save(str(output_path), audio_tensor.float(), sample_rate)

    def _payload_option(self, payload: Dict[str, Any], snake_name: str, camel_name: str, default: Any = None) -> Any:
        if snake_name in payload:
            return payload.get(snake_name)
        if camel_name in payload:
            return payload.get(camel_name)
        return default

    def _bool_option(self, payload: Dict[str, Any], snake_name: str, camel_name: str, default: bool) -> bool:
        value = self._payload_option(payload, snake_name, camel_name, default)
        if isinstance(value, str):
            return value.strip().lower() not in {"0", "false", "no", "off"}
        return bool(value)

    def _generation_kwargs(self, payload: Dict[str, Any], sample_text: str, voice_prompt: str) -> Dict[str, Any]:
        language = self._clean_text(self._payload_option(payload, "language", "language", "English"))
        generation_kwargs = {
            "text": sample_text,
            "instruct": voice_prompt,
            "num_step": int(self._payload_option(payload, "num_step", "numStep", 32) or 32),
            "guidance_scale": float(self._payload_option(payload, "guidance_scale", "guidanceScale", 2.0) or 2.0),
            "denoise": self._bool_option(payload, "denoise", "denoise", True),
            "speed": float(self._payload_option(payload, "speed", "speed", 1.0) or 1.0),
            "preprocess_prompt": self._bool_option(payload, "preprocess_prompt", "preprocessPrompt", True),
            "postprocess_output": self._bool_option(payload, "postprocess_output", "postprocessOutput", True),
        }
        if language and language.lower() != "auto":
            generation_kwargs["language"] = language

        duration = self._payload_option(payload, "duration", "duration")
        if duration is not None:
            generation_kwargs["duration"] = float(duration)

        return generation_kwargs

    def _validate_voice_prompt(self, voice_prompt: str) -> None:
        # English OmniVoice voice design is an attribute picker, not a freeform character prompt.
        if not voice_prompt or any(ord(character) > 127 for character in voice_prompt):
            return

        requested = [part.strip().lower() for part in voice_prompt.split(",") if part.strip()]
        unsupported = [part for part in requested if part not in SUPPORTED_OMNIVOICE_ENGLISH_INSTRUCTS]
        if unsupported:
            allowed_preview = ", ".join(sorted(SUPPORTED_OMNIVOICE_ENGLISH_INSTRUCTS))
            raise ValidationError(
                "OmniVoice voice design only accepts supported speaker attributes. "
                f"Remove unsupported item{'s' if len(unsupported) != 1 else ''}: {', '.join(unsupported)}.",
                details={
                    "unsupported_items": unsupported,
                    "supported_english_items": allowed_preview,
                },
            )

    def synthesize_voice(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Generate through the trusted Voice Designer adapter."""
        result = dict(self.engine_adapter.design_voice(payload))
        file_path = Path(str(result.get("file_path") or ""))
        if file_path.is_file():
            self._write_voice_origin_metadata(file_path, result)
        return result

    def _synthesize_voice_impl(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Generate one synthetic voice prompt WAV and save it as a prepared speaker."""
        self._assert_provider_allowed()
        script_label = self._clean_text(payload.get("script_label") or payload.get("scriptLabel"))
        voice_prompt = self._clean_text(payload.get("voice_prompt") or payload.get("voicePrompt") or payload.get("instruct"))
        sample_text = self._clean_text(payload.get("sample_text") or payload.get("sampleText"))
        output_name = self._clean_text(payload.get("output_name") or payload.get("outputName") or script_label)

        if not script_label:
            raise ValidationError("Synthetic character voice needs a script label.")
        if not voice_prompt:
            raise ValidationError("Synthetic character voice needs a voice design prompt.")
        if not sample_text:
            raise ValidationError("Synthetic character voice needs sample text to render.")
        if self.provider_policy.provider_id == OMNIVOICE_PROVIDER_ID:
            self._validate_voice_prompt(voice_prompt)

        normalized_payload = dict(payload)
        normalized_payload.pop("provider_selection", None)
        normalized_payload.pop("providerSelection", None)
        normalized_payload.update(
            {
                "script_label": script_label,
                "voice_prompt": voice_prompt,
                "sample_text": sample_text,
                "output_name": output_name,
            }
        )

        if self.external_service_url:
            provider_status = self._external_request(
                "GET",
                "/status",
                timeout=min(self.http_timeout, 10.0),
            )
            compatibility_error = self._external_compatibility_error(provider_status)
            if compatibility_error:
                raise TTSError(
                    compatibility_error,
                    details={
                        "service_url": self.external_service_url,
                        "expected_model_revision": self.provider_policy.model_revision,
                        "loaded_model_revision": provider_status.get("model_revision"),
                    },
                )
            if self.provider_policy.provider_id == COMPATIBLE_LOCAL_PROVIDER_ID:
                normalized_payload["model_id"] = self.model_id
            result = self._external_request(
                "POST",
                "/generate",
                normalized_payload,
                timeout=max(self.http_timeout, 600.0),
            )
            result = self._materialize_external_audio(result, output_name)
            if not result.get("filename"):
                raise TTSError(
                    f"{self.provider_policy.label} did not return a generated filename.",
                    details={"service_url": self.external_service_url, "response": result},
                )
            result.setdefault("file_path", str(self.speakers_dir / result["filename"]))
            result.setdefault("size_bytes", 0)
            result.setdefault("size_kb", round(float(result.get("size_bytes") or 0) / 1024, 1))
            result.setdefault("sample_rate", 24000)
            result.setdefault("model_id", self.model_id)
            result.setdefault("engine", self.engine_adapter.descriptor.adapter_family)
            result.setdefault("voice_prompt", voice_prompt)
            result.setdefault("sample_text", sample_text)
            result.setdefault("script_label", script_label)
            result.setdefault("voice_origin", "ai_synth")
            result.setdefault("voice_origin_label", "AI Synth")
            result.setdefault("provider_version", provider_status.get("provider_version") or provider_status.get("version") or "")
            loaded_revision = self._clean_text(result.get("model_revision"))
            result.update(self._provider_details())
            result["loaded_model_revision"] = loaded_revision
            result["revision_match"] = (
                not self.provider_policy.model_revision
                or loaded_revision == self.provider_policy.model_revision
            )
            result.setdefault(
                "generation_options",
                {
                    key: value
                    for key, value in normalized_payload.items()
                    if key
                    in {
                        "language",
                        "num_step",
                        "guidance_scale",
                        "denoise",
                        "speed",
                        "duration",
                        "preprocess_prompt",
                        "postprocess_output",
                    }
                },
            )
            self._write_voice_origin_metadata(Path(result["file_path"]), result)
            return result

        model = self._load_model()
        output_path = self._unique_output_path(output_name)
        generation_kwargs = self._generation_kwargs(payload, sample_text, voice_prompt)

        try:
            audio = model.generate(**generation_kwargs)
            self._save_audio(audio, output_path, 24000)
        except Exception as exc:
            if output_path.exists():
                output_path.unlink(missing_ok=True)
            raise TTSError(f"OmniVoice synthetic voice generation failed: {exc}") from exc
        finally:
            if not bool(payload.get("keep_model_loaded") or payload.get("keepModelLoaded")):
                self.unload_model()

        result = {
            "filename": output_path.name,
            "file_path": str(output_path),
            "size_bytes": output_path.stat().st_size,
            "size_kb": round(output_path.stat().st_size / 1024, 1),
            "sample_rate": 24000,
            "model_id": self.model_id,
            "engine": "omnivoice",
            "voice_origin": "ai_synth",
            "voice_origin_label": "AI Synth",
            "voice_prompt": voice_prompt,
            "sample_text": sample_text,
            "script_label": script_label,
            **self._provider_details(),
            "generation_options": {
                key: value
                for key, value in generation_kwargs.items()
                if key
                in {
                    "language",
                    "num_step",
                    "guidance_scale",
                    "denoise",
                    "speed",
                    "duration",
                    "preprocess_prompt",
                    "postprocess_output",
                }
            },
        }
        self._write_voice_origin_metadata(output_path, result)
        return result

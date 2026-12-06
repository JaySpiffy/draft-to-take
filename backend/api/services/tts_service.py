"""
TTS Service for Draft to Take API.
Handles core TTS generation functionality with emotion control.
"""

import base64
import binascii
import io
import json
import os
import time
import wave
from pathlib import Path
from typing import Callable, Dict, Any, List, Mapping, Optional, Tuple
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from ..exceptions import TTSError, ValidationError, ModelNotLoadedError
from ..config import settings
from ..core.app_paths import OUTPUT_DIR, SPEAKERS_DIR
from ..core.path_security import safe_child_path
from ..core.pacing import apply_delivery_rate_to_file, clamp_delivery_rate
from ..core.tts_text import normalize_tts_spoken_text
from ..language_capabilities import require_supported_production_language
from ..models import EMOTION_VECTOR_MAX_SUM, EMOTION_VECTOR_MAX_VALUE
from ..providers.adapters import (
    CompatibleLocalDialogueAdapter,
    CosyVoice3DialogueAdapter,
    IndexTTS2DialogueAdapter,
    Qwen3BaseDialogueAdapter,
)
from .dialogue_engine_policy import (
    COMPATIBLE_LOCAL_DIALOGUE_PROVIDER_ID,
    COSYVOICE3_DIALOGUE_PROVIDER_ID,
    DEFAULT_DIALOGUE_PROVIDER_ID,
    DIALOGUE_PROTOCOL,
    QWEN3_BASE_DIALOGUE_PROVIDER_ID,
    get_dialogue_engine_policy,
    normalize_dialogue_selection,
)
from .pronunciation_dictionary_service import pronunciation_dictionary_service


LOCAL_DIALOGUE_HOSTS = {"localhost", "127.0.0.1", "::1", "host.docker.internal"}
MAX_DIALOGUE_REFERENCE_BYTES = 50 * 1024 * 1024
MAX_DIALOGUE_OUTPUT_BYTES = 100 * 1024 * 1024
MAX_DIALOGUE_JSON_BYTES = ((MAX_DIALOGUE_OUTPUT_BYTES + 2) // 3 * 4) + (1024 * 1024)


class TTSService:
    """Service for handling TTS generation operations."""
    
    def __init__(
        self,
        tts_core=None,
        cmd_args=None,
        dialogue_http_client: Optional[
            Callable[[str, str, Optional[Dict[str, Any]], float], Dict[str, Any]]
        ] = None,
    ):
        """
        Initialize TTS service.
        
        Args:
            tts_core: TTSCore instance from webui
            cmd_args: Command line arguments
        """
        self.tts_core = tts_core
        self.cmd_args = cmd_args or self._create_default_cmd_args()
        self.dialogue_http_client = dialogue_http_client
        self.engine_adapter = IndexTTS2DialogueAdapter(
            generate_callback=self._generate_single_tts_impl,
            health_callback=lambda: {
                "available": self.tts_core is not None,
                "model_loaded": self.tts_core is not None,
                "purpose": "Production English dialogue generation",
            },
        )
        
    def _create_default_cmd_args(self):
        """Create default command line arguments."""
        class DefaultArgs:
            def __init__(self):
                self.verbose = False
                
        return DefaultArgs()
    
    def generate_single_tts(
        self,
        speaker_filename: str,
        text: str,
        emotion_control_method: str = "from_speaker",
        emotion_reference_filename: Optional[str] = None,
        emotion_weight: float = 1.0,
        emotion_vectors: List[float] = None,
        emotion_text: Optional[str] = None,
        use_random_sampling: bool = False,
        max_text_tokens_per_segment: int = 120,
        do_sample: bool = True,
        top_p: float = 0.8,
        top_k: int = 30,
        temperature: float = 0.8,
        length_penalty: float = 0.0,
        num_beams: int = 3,
        repetition_penalty: float = 10.0,
        max_mel_tokens: int = 1500,
        seed: Optional[int] = None,
        delivery_rate: float = 1.0,
        pronunciation_entries: Optional[List[Dict[str, Any]]] = None,
        pronunciation_enabled: bool = True,
        production_language: str = "en",
        dialogue_engine_selection: Optional[Mapping[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Generate production dialogue through the selected trusted adapter."""
        selection = normalize_dialogue_selection(dialogue_engine_selection)
        request = {
            "speaker_filename": speaker_filename,
            "text": text,
            "emotion_control_method": emotion_control_method,
            "emotion_reference_filename": emotion_reference_filename,
            "emotion_weight": emotion_weight,
            "emotion_vectors": emotion_vectors,
            "emotion_text": emotion_text,
            "use_random_sampling": use_random_sampling,
            "max_text_tokens_per_segment": max_text_tokens_per_segment,
            "do_sample": do_sample,
            "top_p": top_p,
            "top_k": top_k,
            "temperature": temperature,
            "length_penalty": length_penalty,
            "num_beams": num_beams,
            "repetition_penalty": repetition_penalty,
            "max_mel_tokens": max_mel_tokens,
            "seed": seed,
            "delivery_rate": delivery_rate,
            "pronunciation_entries": pronunciation_entries,
            "pronunciation_enabled": pronunciation_enabled,
            "production_language": production_language,
        }
        if selection["provider_id"] == DEFAULT_DIALOGUE_PROVIDER_ID:
            return dict(self.engine_adapter.generate_dialogue(request))

        if selection["provider_id"] == COSYVOICE3_DIALOGUE_PROVIDER_ID:
            adapter = CosyVoice3DialogueAdapter(
                generate_callback=lambda payload: self._generate_compatible_local_dialogue(payload, selection),
                health_callback=lambda: self.get_dialogue_provider_status(selection),
            )
        elif selection["provider_id"] == QWEN3_BASE_DIALOGUE_PROVIDER_ID:
            adapter = Qwen3BaseDialogueAdapter(
                generate_callback=lambda payload: self._generate_compatible_local_dialogue(payload, selection),
                health_callback=lambda: self.get_dialogue_provider_status(selection),
            )
        else:
            adapter = CompatibleLocalDialogueAdapter(
                generate_callback=lambda payload: self._generate_compatible_local_dialogue(payload, selection),
                health_callback=lambda: self.get_dialogue_provider_status(selection),
                model_id=selection["model"],
            )
        return dict(adapter.generate_dialogue(request))

    @staticmethod
    def _is_managed_cosy_dialogue(selection: Mapping[str, Any]) -> bool:
        return str(selection.get("provider_id") or "") == COSYVOICE3_DIALOGUE_PROVIDER_ID

    @staticmethod
    def _is_managed_qwen_dialogue(selection: Mapping[str, Any]) -> bool:
        return str(selection.get("provider_id") or "") == QWEN3_BASE_DIALOGUE_PROVIDER_ID

    @classmethod
    def _is_managed_dialogue(cls, selection: Mapping[str, Any]) -> bool:
        return cls._is_managed_cosy_dialogue(selection) or cls._is_managed_qwen_dialogue(selection)

    def _dialogue_request_timeout(self, selection: Mapping[str, Any]) -> float:
        if self._is_managed_cosy_dialogue(selection):
            return float(settings.cosy_dialogue_service_timeout)
        if self._is_managed_qwen_dialogue(selection):
            return float(settings.qwen_dialogue_service_timeout)
        return 900.0

    def _validate_compatible_dialogue_selection(self, selection: Mapping[str, Any]) -> None:
        model_id = str(selection.get("model") or "").strip()
        base_url = str(selection.get("base_url") or "").strip().rstrip("/")
        if not model_id:
            raise ValidationError("The selected dialogue engine needs a model identifier.")
        if not base_url:
            raise ValidationError("The selected dialogue engine needs a local service URL.")
        if self._is_managed_dialogue(selection):
            is_cosy = self._is_managed_cosy_dialogue(selection)
            configured_url = settings.cosy_dialogue_service_url if is_cosy else settings.qwen_dialogue_service_url
            expected_url = str(configured_url or "").strip().rstrip("/")
            if not expected_url or base_url != expected_url:
                engine_label = "CosyVoice3" if is_cosy else "Qwen3-TTS Base"
                raise ValidationError(f"{engine_label} must use the configured managed service URL.")
            return
        parsed = urlparse(base_url)
        if parsed.scheme != "http" or str(parsed.hostname or "").lower() not in LOCAL_DIALOGUE_HOSTS:
            raise ValidationError(
                "Compatible local dialogue must use an http:// loopback URL "
                "(localhost, 127.0.0.1, ::1, or host.docker.internal)."
            )
        if parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise ValidationError("Compatible local dialogue service URLs cannot contain credentials, queries, or fragments.")

    def _dialogue_external_request(
        self,
        selection: Mapping[str, Any],
        method: str,
        path: str,
        payload: Optional[Dict[str, Any]] = None,
        timeout: float = 900.0,
    ) -> Dict[str, Any]:
        self._validate_compatible_dialogue_selection(selection)
        if self.dialogue_http_client is not None:
            return dict(self.dialogue_http_client(method, path, payload, timeout))
        url = f"{str(selection['base_url']).rstrip('/')}{path}"
        body = None if payload is None else json.dumps(payload).encode("utf-8")
        request = Request(url, data=body, method=method)
        request.add_header("Accept", "application/json")
        if body is not None:
            request.add_header("Content-Type", "application/json")
        try:
            with urlopen(request, timeout=timeout) as response:
                raw = response.read(MAX_DIALOGUE_JSON_BYTES + 1)
        except HTTPError as exc:
            detail = exc.read(16 * 1024).decode("utf-8", errors="replace")
            raise TTSError(f"Compatible local dialogue returned HTTP {exc.code}: {detail[:500]}") from exc
        except (URLError, TimeoutError, OSError) as exc:
            raise TTSError(f"Could not reach the compatible local dialogue service: {exc}") from exc
        if len(raw) > MAX_DIALOGUE_JSON_BYTES:
            raise TTSError("Compatible local dialogue returned an oversized JSON response.")
        try:
            result = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise TTSError("Compatible local dialogue returned invalid JSON.") from exc
        if not isinstance(result, dict):
            raise TTSError("Compatible local dialogue must return a JSON object.")
        return result

    def _compatible_dialogue_status(
        self,
        selection: Mapping[str, Any],
        *,
        timeout: float = 10.0,
    ) -> Dict[str, Any]:
        status = self._dialogue_external_request(selection, "GET", "/status", timeout=timeout)
        protocol = str(status.get("protocol") or "").strip()
        if protocol != DIALOGUE_PROTOCOL:
            raise TTSError(
                f"The local dialogue service must report protocol {DIALOGUE_PROTOCOL}; "
                f"it reported {protocol or 'no protocol'}."
            )
        requested_model = str(selection.get("model") or "").strip()
        reported_model = str(status.get("model_id") or status.get("model") or "").strip()
        reported_models = {
            str(item.get("id") if isinstance(item, dict) else item).strip()
            for item in (status.get("models") or [])
        }
        reported_models.discard("")
        if reported_model != requested_model and requested_model not in reported_models:
            raise TTSError(
                f"The local dialogue service did not report the selected model {requested_model}."
            )
        capabilities = sorted({str(item).strip() for item in (status.get("capabilities") or []) if str(item).strip()})
        if "reference_audio" not in capabilities:
            raise TTSError("The selected dialogue engine does not advertise required reference_audio support.")
        return {
            **status,
            "available": bool(status.get("available", True)),
            "protocol": protocol,
            "model_id": requested_model,
            "capabilities": capabilities,
        }

    def get_dialogue_provider_status(
        self,
        dialogue_engine_selection: Optional[Mapping[str, Any]] = None,
        *,
        timeout: float = 10.0,
    ) -> Dict[str, Any]:
        selection = normalize_dialogue_selection(dialogue_engine_selection)
        policy = get_dialogue_engine_policy(selection)
        if selection["provider_id"] == DEFAULT_DIALOGUE_PROVIDER_ID:
            return {
                "available": True,
                "model_loaded": self.tts_core is not None,
                "protocol": DIALOGUE_PROTOCOL,
                "model_id": policy.model_id,
                "model_revision": policy.model_revision,
                "capabilities": list(policy.capabilities),
                "provider": policy.as_dict(),
                "detail": "IndexTTS2 is ready." if self.tts_core is not None else "IndexTTS2 will load on first generation.",
            }
        status = self._compatible_dialogue_status(selection, timeout=timeout)
        status["provider"] = get_dialogue_engine_policy(selection).as_dict()
        return status

    def manage_dialogue_provider_lifecycle(
        self,
        dialogue_engine_selection: Mapping[str, Any],
        action: str,
    ) -> Dict[str, Any]:
        selection = normalize_dialogue_selection(dialogue_engine_selection)
        requested_action = str(action or "").strip().lower()
        if selection["provider_id"] == DEFAULT_DIALOGUE_PROVIDER_ID:
            raise ValidationError("IndexTTS2 lifecycle is managed by the Draft to Take backend runtime.")
        if not self._is_managed_dialogue(selection):
            raise ValidationError("This local dialogue engine manages its own downloads and memory lifecycle.")
        if self._is_managed_qwen_dialogue(selection) and requested_action == "cancel_download":
            raise ValidationError(
                "Qwen3-TTS Base downloads cannot be interrupted safely. The current model file will finish first."
            )
        endpoint = {
            "download": "/download",
            "cancel_download": "/download/cancel",
            "load": "/load",
            "unload": "/unload",
        }.get(requested_action)
        if not endpoint:
            raise ValidationError(f"Unsupported dialogue lifecycle action: {requested_action or 'missing'}")
        return self._dialogue_external_request(
            selection,
            "POST",
            endpoint,
            timeout=15.0,
        )

    @staticmethod
    def _required_dialogue_capabilities(request: Mapping[str, Any]) -> set[str]:
        required = {"reference_audio"}
        method = str(request.get("emotion_control_method") or "from_speaker")
        if method == "from_vectors" and any(float(value or 0.0) for value in (request.get("emotion_vectors") or [])):
            required.add("emotion_vectors")
        elif method == "from_reference" and request.get("emotion_reference_filename"):
            required.add("emotion_reference")
        elif method == "from_text" and str(request.get("emotion_text") or "").strip():
            required.add("emotion_text")
        return required

    @staticmethod
    def _encode_dialogue_reference(path: Path) -> str:
        size = path.stat().st_size
        if size <= 0:
            raise ValidationError(f"Reference audio is empty: {path.name}")
        if size > MAX_DIALOGUE_REFERENCE_BYTES:
            raise ValidationError(f"Reference audio is larger than 50 MB: {path.name}")
        return base64.b64encode(path.read_bytes()).decode("ascii")

    @staticmethod
    def _dialogue_reference_text(path: Path) -> str:
        metadata_path = path.with_suffix(".voice.json")
        if not metadata_path.is_file():
            return ""
        try:
            metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return ""
        if not isinstance(metadata, dict):
            return ""
        return " ".join(str(metadata.get("sample_text") or "").split()).strip()

    def _materialize_compatible_dialogue_audio(self, result: Mapping[str, Any]) -> Path:
        encoded = result.get("audio_base64") or result.get("audioBase64")
        if not encoded:
            raise TTSError("Compatible local dialogue must return audio_base64; filesystem paths are not trusted.")
        try:
            audio_bytes = base64.b64decode(str(encoded), validate=True)
        except (binascii.Error, ValueError) as exc:
            raise TTSError("Compatible local dialogue returned invalid base64 audio.") from exc
        if not audio_bytes or len(audio_bytes) > MAX_DIALOGUE_OUTPUT_BYTES:
            raise TTSError("Compatible local dialogue returned empty audio or audio larger than 100 MB.")
        try:
            with wave.open(io.BytesIO(audio_bytes), "rb") as reader:
                if reader.getnchannels() not in {1, 2} or reader.getframerate() < 8000:
                    raise TTSError("Compatible local dialogue returned an unsupported WAV format.")
                reader.readframes(1)
        except (EOFError, wave.Error) as exc:
            raise TTSError("Compatible local dialogue must return a valid PCM WAV file.") from exc
        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        output_path = OUTPUT_DIR / f"spk_{time.time_ns()}.wav"
        output_path.write_bytes(audio_bytes)
        return output_path

    def _generate_compatible_local_dialogue(
        self,
        request: Mapping[str, Any],
        selection: Mapping[str, Any],
    ) -> Dict[str, Any]:
        status = self._compatible_dialogue_status(selection)
        if not status.get("available"):
            raise TTSError("The selected compatible local dialogue engine is unavailable.")
        required = self._required_dialogue_capabilities(request)
        available = set(status.get("capabilities") or [])
        missing = sorted(required - available)
        if missing:
            raise ValidationError(
                "The selected dialogue engine cannot honor this generation request. "
                f"Missing capabilities: {', '.join(missing)}."
            )

        validation = self.validate_tts_inputs(str(request.get("speaker_filename") or ""), str(request.get("text") or ""))
        if not validation["valid"]:
            raise ValidationError(validation["error"])
        speaker_path = safe_child_path(SPEAKERS_DIR, str(request["speaker_filename"]))
        authored_text = normalize_tts_spoken_text(str(request["text"]))
        pronunciation_result = (
            pronunciation_dictionary_service.apply(authored_text, request.get("pronunciation_entries"))
            if request.get("pronunciation_enabled", True)
            else {"spoken_text": authored_text, "matches": []}
        )
        payload = {
            "protocol": DIALOGUE_PROTOCOL,
            "model_id": str(selection["model"]),
            "text": pronunciation_result["spoken_text"],
            "authored_text": str(request["text"]),
            "speaker_filename": speaker_path.name,
            "speaker_audio_base64": self._encode_dialogue_reference(speaker_path),
            "production_language": str(request.get("production_language") or "en"),
            "emotion_control_method": str(request.get("emotion_control_method") or "from_speaker"),
            "emotion_weight": float(request.get("emotion_weight") or 1.0),
            "emotion_vectors": list(request.get("emotion_vectors") or []),
            "emotion_text": request.get("emotion_text"),
            "seed": request.get("seed"),
        }
        if "reference_text" in available:
            payload["reference_text"] = self._dialogue_reference_text(speaker_path)
        if "sampling_controls" in available:
            payload["sampling"] = {
                "do_sample": bool(request.get("do_sample", True)),
                "top_p": float(request.get("top_p") or 0.8),
                "top_k": int(request.get("top_k") or 30),
                "temperature": float(request.get("temperature") or 0.8),
            }
        emotion_reference = request.get("emotion_reference_filename")
        if emotion_reference:
            emotion_path = safe_child_path(SPEAKERS_DIR, str(emotion_reference))
            if not emotion_path.is_file():
                raise ValidationError(f"Emotion reference file not found: {emotion_reference}")
            payload["emotion_reference_filename"] = emotion_path.name
            payload["emotion_reference_audio_base64"] = self._encode_dialogue_reference(emotion_path)

        result = self._dialogue_external_request(
            selection,
            "POST",
            "/generate",
            payload,
            timeout=self._dialogue_request_timeout(selection),
        )
        output_path = self._materialize_compatible_dialogue_audio(result)
        result_metadata = dict(result)
        result_metadata.pop("audio_base64", None)
        result_metadata.pop("audioBase64", None)
        delivery_rate = clamp_delivery_rate(float(request.get("delivery_rate") or 1.0))
        if abs(delivery_rate - 1.0) > 0.005:
            apply_delivery_rate_to_file(str(output_path), delivery_rate)
        return {
            **result_metadata,
            "success": True,
            "audio_path": str(output_path),
            "audio_filename": output_path.name,
            "speaker_filename": speaker_path.name,
            "text": str(request["text"]),
            "spoken_text": pronunciation_result["spoken_text"],
            "pronunciation_matches": pronunciation_result.get("matches") or [],
            "emotion_control_method": str(request.get("emotion_control_method") or "from_speaker"),
            "generation_parameters": {
                "production_language": str(request.get("production_language") or "en"),
                "delivery_rate": delivery_rate,
                "emotion_weight": float(request.get("emotion_weight") or 1.0),
                "emotion_vectors": list(request.get("emotion_vectors") or []),
                "capabilities_used": sorted(required),
                "sampling_controls_used": "sampling_controls" in available,
            },
        }

    def _generate_single_tts_impl(
        self,
        speaker_filename: str,
        text: str,
        emotion_control_method: str = "from_speaker",
        emotion_reference_filename: Optional[str] = None,
        emotion_weight: float = 1.0,
        emotion_vectors: List[float] = None,
        emotion_text: Optional[str] = None,
        use_random_sampling: bool = False,
        max_text_tokens_per_segment: int = 120,
        do_sample: bool = True,
        top_p: float = 0.8,
        top_k: int = 30,
        temperature: float = 0.8,
        length_penalty: float = 0.0,
        num_beams: int = 3,
        repetition_penalty: float = 10.0,
        max_mel_tokens: int = 1500,
        seed: Optional[int] = None,
        delivery_rate: float = 1.0,
        pronunciation_entries: Optional[List[Dict[str, Any]]] = None,
        pronunciation_enabled: bool = True,
        production_language: str = "en",
    ) -> Dict[str, Any]:
        """
        Generate single TTS output with emotion control.
        
        Args:
            speaker_filename: Speaker audio filename
            text: Text to synthesize
            emotion_control_method: Emotion control method
            emotion_reference_filename: Emotion reference audio filename
            emotion_weight: Emotion weight
            emotion_vectors: Emotion vector components
            emotion_text: Emotion description text
            use_random_sampling: Whether to use random sampling
            max_text_tokens_per_segment: Max tokens per segment
            **kwargs: Additional generation parameters
        
        Returns:
            Dict: Generation result with audio path and metadata
        """
        production_language = require_supported_production_language(production_language)
        print(f"DEBUG: TTSService.generate_single_tts - tts_core is None: {self.tts_core is None}")
        if not self.tts_core:
            print("DEBUG: TTS model not loaded in TTSService, raising ModelNotLoadedError")
            raise ModelNotLoadedError("TTS model not loaded")
        
        print(f"DEBUG: TTSService.generate_single_tts - tts_core type: {type(self.tts_core)}")
        print(f"DEBUG: TTSService.generate_single_tts - tts_core has infer method: {hasattr(self.tts_core, 'infer')}")
        print(f"DEBUG: TTSService.generate_single_tts - tts_core has generate_single method: {hasattr(self.tts_core, 'generate_single')}")
        
        # Validate inputs
        validation_result = self.validate_tts_inputs(speaker_filename, text)
        if not validation_result["valid"]:
            raise ValidationError(validation_result["error"])
        
        # Create output path
        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        output_path = OUTPUT_DIR / f"spk_{time.time_ns()}.wav"
        
        # Convert emotion control method to integer
        emo_control_method_map = {
            "from_speaker": 0,
            "from_reference": 1,
            "from_vectors": 2,
            "from_text": 3
        }
        emo_control_method_int = emo_control_method_map.get(emotion_control_method, 0)
        
        # Process emotion reference path
        emo_ref_path = None
        if emotion_reference_filename:
            emo_ref_path = str(SPEAKERS_DIR / emotion_reference_filename)
            if not Path(emo_ref_path).exists():
                raise ValidationError(f"Emotion reference file not found: {emotion_reference_filename}")
        
        # Process emotion vectors
        vec_args = [0.0] * 8
        if emotion_vectors:
            for i, vec in enumerate(emotion_vectors[:8]):
                vec_args[i] = vec
        
        # Add emotion text if needed (pass None instead of empty string for from_text method)
        emo_text = emotion_text
        
        tts_instance = getattr(self.tts_core, 'tts', None) or self.tts_core

        try:
            # Generate TTS using the TTSCore
            # Note: IndexTTS2 uses 'infer' method, not 'generate_single'
            print(f"DEBUG: Calling tts_core.infer with parameters...")
            normalized_text = normalize_tts_spoken_text(text)
            pronunciation_result = (
                pronunciation_dictionary_service.apply(normalized_text, pronunciation_entries)
                if pronunciation_enabled
                else {
                    "visible_text": normalized_text,
                    "spoken_text": normalized_text,
                    "matches": [],
                    "rules": [],
                }
            )
            spoken_text = pronunciation_result["spoken_text"]
            result = tts_instance.infer(
                spk_audio_prompt=str(SPEAKERS_DIR / speaker_filename),
                text=spoken_text,
                output_path=str(output_path),
                emo_audio_prompt=emo_ref_path,
                emo_alpha=emotion_weight,
                emo_vector=emotion_vectors if emotion_vectors and any(v != 0 for v in emotion_vectors) else None,
                use_emo_text=emotion_control_method == "from_text",
                emo_text=emotion_text,
                use_random=use_random_sampling,
                max_text_tokens_per_segment=max_text_tokens_per_segment,
                do_sample=do_sample,
                top_p=top_p,
                top_k=top_k,
                temperature=temperature,
                length_penalty=length_penalty,
                num_beams=num_beams,
                repetition_penalty=repetition_penalty,
                max_mel_tokens=max_mel_tokens,
                seed=seed,
                verbose=False
            )
            print(f"DEBUG: tts_core.infer returned: {result}")
            
            # The infer method returns the output path directly
            actual_output_path = result if isinstance(result, str) else str(output_path)
            print(f"DEBUG: Actual output path: {actual_output_path}")

            applied_delivery_rate = clamp_delivery_rate(delivery_rate)
            if abs(applied_delivery_rate - 1.0) > 0.005:
                apply_delivery_rate_to_file(actual_output_path, applied_delivery_rate)
            
            return {
                "success": True,
                "audio_path": actual_output_path,
                "audio_filename": Path(actual_output_path).name,
                "speaker_filename": speaker_filename,
                "text": text,
                "spoken_text": spoken_text,
                "pronunciation_matches": pronunciation_result["matches"],
                "emotion_control_method": emotion_control_method,
                "generation_parameters": {
                    "production_language": production_language,
                    "text_normalized": spoken_text != text,
                    "spoken_text": spoken_text,
                    "pronunciation_matches": pronunciation_result["matches"],
                    "pronunciation_enabled": pronunciation_enabled,
                    "emotion_weight": emotion_weight,
                    "emotion_vectors": emotion_vectors,
                    "emotion_text": emotion_text,
                    "use_random_sampling": use_random_sampling,
                    "max_text_tokens_per_segment": max_text_tokens_per_segment,
                    "do_sample": do_sample,
                    "top_p": top_p,
                    "top_k": top_k,
                    "temperature": temperature,
                    "length_penalty": length_penalty,
                    "num_beams": num_beams,
                    "repetition_penalty": repetition_penalty,
                    "max_mel_tokens": max_mel_tokens,
                    "seed": seed
                    ,
                    "delivery_rate": applied_delivery_rate,
                }
            }
            
        except Exception as e:
            raise TTSError(f"TTS generation failed: {str(e)}")
        finally:
            try:
                if hasattr(tts_instance, "release_unused_memory"):
                    tts_instance.release_unused_memory(clear_prompt_cache=True)
            except Exception as cleanup_error:
                print(f"DEBUG: Failed to release TTS memory after single generation: {cleanup_error}")
    
    def validate_tts_inputs(self, speaker_filename: str, text: str) -> Dict[str, Any]:
        """
        Validate TTS generation inputs.
        
        Args:
            speaker_filename: Speaker audio filename
            text: Text to synthesize
        
        Returns:
            Dict: Validation result
        """
        if not speaker_filename:
            return {"valid": False, "error": "Speaker filename is required"}
        
        if not text or not text.strip():
            return {"valid": False, "error": "Text cannot be empty"}
        
        # Check if speaker file exists
        speaker_path = SPEAKERS_DIR / speaker_filename
        print(f"DEBUG: Looking for speaker file at: {speaker_path.absolute()}")
        print(f"DEBUG: Current working directory: {Path.cwd()}")
        print(f"DEBUG: Speaker file exists: {speaker_path.exists()}")
        if not speaker_path.exists():
            return {"valid": False, "error": f"Speaker file not found: {speaker_filename}"}
        
        # Check text length
        if len(text) > 10000:
            return {"valid": False, "error": "Text too long (max 10000 characters)"}
        
        return {"valid": True, "error": None}
    
    def validate_emotion_vectors(self, emotion_vectors: List[float]) -> Dict[str, Any]:
        """
        Validate emotion vector components.
        
        Args:
            emotion_vectors: List of emotion vector components
        
        Returns:
            Dict: Validation result
        """
        if not emotion_vectors:
            return {"valid": True, "error": None}
        
        if len(emotion_vectors) > 8:
            return {"valid": False, "error": "Maximum 8 emotion vector components allowed"}
        
        if any(x < 0.0 or x > EMOTION_VECTOR_MAX_VALUE for x in emotion_vectors):
            return {"valid": False, "error": "Each emotion vector component must be between 0 and 0.5"}

        if sum(abs(x) for x in emotion_vectors) > EMOTION_VECTOR_MAX_SUM:
            return {"valid": False, "error": "Sum of emotion vector components cannot exceed 1.5"}
        
        return {"valid": True, "error": None}
    
    def process_emotion_control_parameters(
        self,
        emotion_control_method: str,
        emotion_reference_filename: Optional[str],
        emotion_weight: float,
        emotion_vectors: List[float]
    ) -> Tuple[Optional[List[float]], Optional[str], float]:
        """
        Process emotion control parameters based on selected method.
        
        Args:
            emotion_control_method: Selected emotion control method
            emotion_reference_filename: Emotion reference audio filename
            emotion_weight: Emotion weight
            emotion_vectors: Emotion vector components
        
        Returns:
            Tuple: (emo_vector, emo_ref_path, emo_weight)
        """
        emo_vector = None
        emo_ref_path = None
        
        if emotion_control_method == "from_speaker":
            # Emotion from speaker
            emo_ref_path = None
            emo_weight = 1.0
        elif emotion_control_method == "from_reference":
            # Emotion from reference audio
            if emotion_reference_filename:
                emo_ref_path = str(SPEAKERS_DIR / emotion_reference_filename)
            # emo_weight remains as provided
        elif emotion_control_method == "from_vectors":
            # Emotion from custom vectors
            emo_vector = emotion_vectors[:8] if emotion_vectors else [0.0] * 8
            if any(value < 0.0 or value > EMOTION_VECTOR_MAX_VALUE for value in emo_vector):
                raise ValidationError("Each emotion vector component must be between 0 and 0.5")
            if sum(abs(value) for value in emo_vector) > EMOTION_VECTOR_MAX_SUM:
                raise ValidationError("The sum of emotion vectors cannot exceed 1.5")
        elif emotion_control_method == "from_text":
            # Emotion from text description
            # emo_weight remains as provided
            pass
        
        return emo_vector, emo_ref_path, emo_weight
    
    def get_supported_emotion_methods(self) -> List[Dict[str, Any]]:
        """
        Get list of supported emotion control methods.
        
        Returns:
            List: Emotion control methods with descriptions
        """
        return [
            {
                "id": "from_speaker",
                "name": "From Speaker",
                "description": "Use emotion from the speaker audio prompt"
            },
            {
                "id": "from_reference",
                "name": "From Reference Audio",
                "description": "Use emotion from a separate reference audio file"
            },
            {
                "id": "from_vectors",
                "name": "From Custom Vectors",
                "description": "Use custom emotion vector parameters"
            },
            {
                "id": "from_text",
                "name": "From Text Description",
                "description": "Use emotion from text description"
            }
        ]
    
    def get_default_generation_parameters(self) -> Dict[str, Any]:
        """
        Get default TTS generation parameters.
        
        Returns:
            Dict: Default parameters
        """
        return {
            "max_text_tokens_per_segment": 120,
            "do_sample": True,
            "top_p": 0.8,
            "top_k": 30,
            "temperature": 0.8,
            "length_penalty": 0.0,
            "num_beams": 3,
            "repetition_penalty": 10.0,
            "max_mel_tokens": 1500,
            "emotion_weight": 1.0,
            "use_random_sampling": False
        }


"""Thin adapters that preserve existing engine behavior behind typed contracts."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from typing import Any, Optional

from ..descriptors import (
    CommercialStatus,
    EngineDescriptor,
    EngineHealth,
    GenerationProvenance,
    HealthState,
    RedistributionStatus,
)
from ..emotion_profiles import dialogue_emotion_profile
from ..registry import ProviderRegistry, provider_registry


def _normalize_health(engine_id: str, payload: Mapping[str, Any]) -> EngineHealth:
    available = bool(payload.get("available", False))
    loaded = bool(payload.get("model_loaded", False))
    blocked = bool(payload.get("blocked_reason")) or str(payload.get("mode") or "") == "policy-blocked"
    error = str(payload.get("service_error") or payload.get("error") or "").strip()
    if blocked:
        state = HealthState.BLOCKED
    elif error and not available:
        state = HealthState.ERROR
    elif not available:
        state = HealthState.UNAVAILABLE
    elif loaded:
        state = HealthState.READY
    else:
        state = HealthState.IDLE
    return EngineHealth(
        engine_id=engine_id,
        state=state,
        available=available,
        model_loaded=loaded,
        detail=error or str(payload.get("message") or payload.get("purpose") or "").strip(),
        raw=dict(payload),
    )


def _with_provenance(
    result: Mapping[str, Any],
    descriptor: EngineDescriptor,
    registry: ProviderRegistry,
    model_id: str = "",
    registry_model_id: str = "",
) -> dict[str, Any]:
    payload = dict(result)
    resolved_model_id = str(model_id or payload.get("model_id") or (descriptor.model_ids[0] if descriptor.model_ids else ""))
    policy_model_id = str(registry_model_id or resolved_model_id)
    decision = registry.model_use_decision(descriptor.id, policy_model_id) if policy_model_id else {}
    model_record = registry.model_record(policy_model_id) or {}
    provenance = GenerationProvenance(
        engine_id=descriptor.id,
        adapter_family=descriptor.adapter_family,
        domain=descriptor.domain,
        model_id=resolved_model_id,
        model_revision=str(
            payload.get("model_revision")
            or payload.get("loaded_model_revision")
            or model_record.get("revision")
            or ""
        ),
        model_license=str(payload.get("model_license") or model_record.get("license") or ""),
        commercial_status=CommercialStatus(decision.get("commercial_status", CommercialStatus.UNKNOWN.value)),
        redistribution_status=RedistributionStatus(
            decision.get("redistribution_status", RedistributionStatus.UNKNOWN.value)
        ),
        provider_version=str(payload.get("provider_version") or payload.get("engine_version") or ""),
    ).as_dict()
    payload.setdefault("engine", descriptor.adapter_family)
    payload.setdefault("provider_engine_id", descriptor.id)
    payload.setdefault("adapter_family", descriptor.adapter_family)
    payload.setdefault("model_id", resolved_model_id)
    payload.setdefault("generation_provenance", provenance)
    return payload


def _with_emotion_provenance(payload: dict[str, Any], model_id: str) -> dict[str, Any]:
    profile = dialogue_emotion_profile(model_id)
    if profile is None:
        return payload
    payload.setdefault("emotion_transport", profile.transport.value)
    payload.setdefault("emotion_profile", profile.id)
    if profile.translation_profile:
        payload.setdefault("vector_translation_profile", profile.translation_profile)
    payload["generation_provenance"]["extra"].update(
        {
            "emotion_transport": profile.transport.value,
            "emotion_profile": profile.id,
            "vector_translation_profile": profile.translation_profile,
        }
    )
    return payload


class _Adapter:
    engine_id = ""

    def __init__(
        self,
        *,
        registry: ProviderRegistry = provider_registry,
        health_callback: Optional[Callable[[], Mapping[str, Any]]] = None,
    ) -> None:
        self.registry = registry
        self._health_callback = health_callback

    @property
    def descriptor(self) -> EngineDescriptor:
        return self.registry.descriptor(self.engine_id)

    def health(self) -> EngineHealth:
        if self._health_callback is None:
            return EngineHealth(
                engine_id=self.engine_id,
                state=HealthState.UNKNOWN,
                available=False,
                detail="No live health callback is attached to this adapter instance.",
            )
        return _normalize_health(self.engine_id, self._health_callback())

    def managed_model_id(self) -> str:
        """Return the registry identity for a fixed, Draft-managed engine model."""
        return self.descriptor.model_ids[0] if self.descriptor.model_ids else ""


class OmniVoiceDesignerAdapter(_Adapter):
    engine_id = "omnivoice-voice-designer"

    def __init__(self, generate_callback: Callable[[Mapping[str, Any]], Mapping[str, Any]], **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._generate_callback = generate_callback

    def design_voice(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        result = self._generate_callback(dict(request))
        return _with_provenance(
            result,
            self.descriptor,
            self.registry,
            self.managed_model_id(),
        )


class QwenVoiceDesignerAdapter(_Adapter):
    engine_id = "qwen3-tts-voice-design"

    def __init__(self, generate_callback: Callable[[Mapping[str, Any]], Mapping[str, Any]], **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._generate_callback = generate_callback

    def design_voice(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        result = self._generate_callback(dict(request))
        return _with_emotion_provenance(
            _with_provenance(
                result,
                self.descriptor,
                self.registry,
                self.managed_model_id(),
            ),
            self.managed_model_id(),
        )


class CompatibleLocalVoiceDesignerAdapter(_Adapter):
    """Trusted adapter for user-managed local Voice Designer v1 services."""

    engine_id = "compatible-local-voice-designer"

    def __init__(
        self,
        generate_callback: Callable[[Mapping[str, Any]], Mapping[str, Any]],
        model_id: str,
        **kwargs: Any,
    ) -> None:
        super().__init__(**kwargs)
        self._generate_callback = generate_callback
        self.model_id = str(model_id or "").strip()

    def design_voice(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        result = self._generate_callback(dict(request))
        return _with_provenance(
            result,
            self.descriptor,
            self.registry,
            self.model_id,
        )


class OpenAICompatibleScriptAdapter(_Adapter):
    def __init__(
        self,
        engine_id: str,
        completion_callback: Callable[[list[dict[str, str]], dict[str, Any]], Mapping[str, Any]],
        **kwargs: Any,
    ) -> None:
        self.engine_id = engine_id
        super().__init__(**kwargs)
        self._completion_callback = completion_callback

    def complete(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        config = dict(request.get("config") or {})
        messages = [dict(message) for message in (request.get("messages") or [])]
        result = self._completion_callback(messages, config)
        requested_model = str(config.get("model") or "")
        registry_model_id = str(config.get("_registry_model_id") or "")
        model_id = registry_model_id or (
            self.descriptor.model_ids[0] if self.descriptor.model_ids else requested_model
        )
        payload = _with_provenance(
            result,
            self.descriptor,
            self.registry,
            model_id,
            registry_model_id=registry_model_id,
        )
        if requested_model and requested_model != model_id:
            payload["generation_provenance"]["extra"]["requested_model"] = requested_model
        return payload


class IndexTTS2DialogueAdapter(_Adapter):
    engine_id = "indextts2-dialogue"

    def __init__(self, generate_callback: Callable[..., Mapping[str, Any]], **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._generate_callback = generate_callback

    def generate_dialogue(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        result = self._generate_callback(**dict(request))
        return _with_emotion_provenance(
            _with_provenance(
                result,
                self.descriptor,
                self.registry,
                self.managed_model_id(),
            ),
            self.managed_model_id(),
        )


class CosyVoice3DialogueAdapter(_Adapter):
    """Trusted adapter for the pinned, managed CosyVoice3 sidecar."""

    engine_id = "cosyvoice3-dialogue"

    def __init__(self, generate_callback: Callable[[Mapping[str, Any]], Mapping[str, Any]], **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._generate_callback = generate_callback

    def generate_dialogue(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        result = self._generate_callback(dict(request))
        return _with_emotion_provenance(
            _with_provenance(
                result,
                self.descriptor,
                self.registry,
                str(result.get("model_id") or ""),
                self.managed_model_id(),
            ),
            self.managed_model_id(),
        )


class Qwen3BaseDialogueAdapter(_Adapter):
    """Trusted adapter for the pinned, managed Qwen3-TTS Base sidecar."""

    engine_id = "qwen3-tts-base-dialogue"

    def __init__(self, generate_callback: Callable[[Mapping[str, Any]], Mapping[str, Any]], **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._generate_callback = generate_callback

    def generate_dialogue(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        result = self._generate_callback(dict(request))
        return _with_emotion_provenance(
            _with_provenance(
                result,
                self.descriptor,
                self.registry,
                str(result.get("model_id") or ""),
                self.managed_model_id(),
            ),
            self.managed_model_id(),
        )


class CompatibleLocalDialogueAdapter(_Adapter):
    """Trusted adapter for user-managed local Dialogue v1 services."""

    engine_id = "compatible-local-dialogue"

    def __init__(
        self,
        generate_callback: Callable[[Mapping[str, Any]], Mapping[str, Any]],
        model_id: str,
        **kwargs: Any,
    ) -> None:
        super().__init__(**kwargs)
        self._generate_callback = generate_callback
        self.model_id = str(model_id or "").strip()

    def generate_dialogue(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        result = self._generate_callback(dict(request))
        return _with_provenance(
            result,
            self.descriptor,
            self.registry,
            self.model_id,
        )


class SidecarSoundEffectAdapter(_Adapter):
    engine_id = "moss-soundeffect"

    def __init__(
        self,
        generate_callback: Callable[[Mapping[str, Any]], Mapping[str, Any]],
        batch_callback: Optional[Callable[[Mapping[str, Any]], Mapping[str, Any]]] = None,
        **kwargs: Any,
    ) -> None:
        super().__init__(**kwargs)
        self._generate_callback = generate_callback
        self._batch_callback = batch_callback or generate_callback

    def generate_sound_effect(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        return _with_provenance(
            self._generate_callback(dict(request)),
            self.descriptor,
            self.registry,
            self.managed_model_id(),
        )

    def generate_batch(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        return _with_provenance(
            self._batch_callback(dict(request)),
            self.descriptor,
            self.registry,
            self.managed_model_id(),
        )


class SidecarMusicAdapter(_Adapter):
    engine_id = "ace-step-music"

    def __init__(
        self,
        generate_callback: Callable[[Mapping[str, Any]], Mapping[str, Any]],
        batch_callback: Optional[Callable[[Mapping[str, Any]], Mapping[str, Any]]] = None,
        **kwargs: Any,
    ) -> None:
        super().__init__(**kwargs)
        self._generate_callback = generate_callback
        self._batch_callback = batch_callback or generate_callback

    def generate_music(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        return _with_provenance(
            self._generate_callback(dict(request)),
            self.descriptor,
            self.registry,
            self.managed_model_id(),
        )

    def generate_batch(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        return _with_provenance(
            self._batch_callback(dict(request)),
            self.descriptor,
            self.registry,
            self.managed_model_id(),
        )


class FasterWhisperTranscriptionAdapter(_Adapter):
    engine_id = "faster-whisper-transcription"

    def __init__(self, transcribe_callback: Callable[[Mapping[str, Any]], Mapping[str, Any]], **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._transcribe_callback = transcribe_callback

    def transcribe(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        return _with_provenance(
            self._transcribe_callback(dict(request)),
            self.descriptor,
            self.registry,
            self.managed_model_id(),
        )


class WhisperLargeV3TurboTranscriptionAdapter(FasterWhisperTranscriptionAdapter):
    engine_id = "whisper-large-v3-turbo-transcription"


class SpeechBrainDiarizationAdapter(_Adapter):
    engine_id = "speechbrain-ecapa-diarization"

    def __init__(self, diarize_callback: Callable[[Mapping[str, Any]], Mapping[str, Any]], **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._diarize_callback = diarize_callback

    def diarize(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        return _with_provenance(
            self._diarize_callback(dict(request)),
            self.descriptor,
            self.registry,
            self.managed_model_id(),
        )


class PyannoteCommunityDiarizationAdapter(_Adapter):
    """Trusted adapter for the isolated pyannote Community-1 worker."""

    engine_id = "pyannote-community-1-diarization"

    def __init__(self, diarize_callback: Callable[[Mapping[str, Any]], Mapping[str, Any]], **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._diarize_callback = diarize_callback

    def diarize(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        request_payload = dict(request)
        source_audio_hash = str(request_payload.get("source_audio_hash") or "").strip()
        if not source_audio_hash:
            raise ValueError("pyannote Community-1 diarization requires source_audio_hash provenance.")
        diarization_settings = dict(request_payload.get("diarization_settings") or {})
        payload = _with_provenance(
            self._diarize_callback(request_payload),
            self.descriptor,
            self.registry,
            self.managed_model_id(),
        )
        payload["source_audio_hash"] = source_audio_hash
        payload["diarization_settings"] = diarization_settings
        payload["generation_provenance"]["extra"].update(
            {
                "source_audio_hash": source_audio_hash,
                "diarization_settings": diarization_settings,
                "speaker_labels": "anonymous_human_review_required",
            }
        )
        return payload


class DeepFilterNetRestorationAdapter(_Adapter):
    """Trusted adapter for the managed DeepFilterNet speech-restoration path."""

    engine_id = "deepfilternet-restoration"

    def __init__(
        self,
        restore_callback: Callable[[Mapping[str, Any]], Mapping[str, Any]],
        **kwargs: Any,
    ) -> None:
        super().__init__(**kwargs)
        self._restore_callback = restore_callback

    def restore_audio(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        request_payload = dict(request)
        source_audio_hash = str(request_payload.get("source_audio_hash") or "").strip()
        if not source_audio_hash:
            raise ValueError("DeepFilterNet restoration requires source_audio_hash provenance.")

        restoration_settings = dict(request_payload.get("restoration_settings") or {})
        result = self._restore_callback(request_payload)
        payload = _with_provenance(
            result,
            self.descriptor,
            self.registry,
            self.managed_model_id(),
        )
        payload["restoration_settings"] = restoration_settings
        payload["source_audio_hash"] = source_audio_hash
        payload["generation_provenance"]["extra"].update(
            {
                "processor_id": self.engine_id,
                "restoration_settings": restoration_settings,
                "source_audio_hash": source_audio_hash,
            }
        )
        return payload


class ComfyUIImageGenerationAdapter(_Adapter):
    """Trusted reviewed image-workflow adapter for a loopback ComfyUI runtime."""

    engine_id = "comfyui-image-generation"

    def __init__(
        self,
        generate_callback: Callable[[Mapping[str, Any]], Mapping[str, Any]],
        **kwargs: Any,
    ) -> None:
        super().__init__(**kwargs)
        self._generate_callback = generate_callback

    def generate_image(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        result = self._generate_callback(dict(request))
        model_id = str(
            result.get("model_id")
            or (request.get("selection") or {}).get("model")
            or self.managed_model_id()
        ).strip()
        return _with_provenance(
            result,
            self.descriptor,
            self.registry,
            model_id,
        )


class ComfyUIVideoGenerationAdapter(_Adapter):
    """Trusted reviewed video-workflow adapter for loopback ComfyUI."""

    engine_id = "comfyui-video-generation"

    def __init__(
        self,
        generate_callback: Callable[[Mapping[str, Any]], Mapping[str, Any]],
        **kwargs: Any,
    ) -> None:
        super().__init__(**kwargs)
        self._generate_callback = generate_callback

    def generate_video(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        result = self._generate_callback(dict(request))
        model_id = str(
            result.get("model_id")
            or (request.get("selection") or {}).get("model")
            or self.managed_model_id()
        ).strip()
        return _with_provenance(
            result,
            self.descriptor,
            self.registry,
            model_id,
        )

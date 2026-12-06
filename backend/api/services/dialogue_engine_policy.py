"""Project-scoped production dialogue provider policy.

The trusted adapter controls runtime compatibility. Model records inform the
user and official packaging policy; they do not block an unregistered model
that a user-managed compatible service can carry.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any, Mapping, Optional

from ..config import settings
from ..providers import provider_registry


DEFAULT_DIALOGUE_PROVIDER_ID = "indextts2"
COSYVOICE3_DIALOGUE_PROVIDER_ID = "cosyvoice3"
QWEN3_BASE_DIALOGUE_PROVIDER_ID = "qwen3-tts-base"
COMPATIBLE_LOCAL_DIALOGUE_PROVIDER_ID = "compatible-local"
DIALOGUE_PROTOCOL = "draft-dialogue-v1"


@dataclass(frozen=True)
class DialogueEnginePolicy:
    provider_id: str
    engine_id: str
    label: str
    model_id: str
    model_revision: str
    capabilities: tuple[str, ...]
    lifecycle: tuple[str, ...]
    estimated_download_size_bytes: int
    storage_location: str
    license_label: str
    commercial_status: str
    redistribution_status: str
    commercial_use: bool
    user_managed: bool
    registered: bool
    runtime_selection_status: str
    selectable: bool
    purpose: str
    notice: str

    def as_dict(self) -> dict[str, Any]:
        payload = asdict(self)
        payload["capabilities"] = list(self.capabilities)
        payload["lifecycle"] = list(self.lifecycle)
        return payload


def _indextts2_policy() -> DialogueEnginePolicy:
    descriptor = provider_registry.descriptor("indextts2-dialogue")
    model = provider_registry.model_record("indextts2") or {}
    decision = provider_registry.model_use_decision(descriptor.id, "indextts2")
    return DialogueEnginePolicy(
        provider_id=DEFAULT_DIALOGUE_PROVIDER_ID,
        engine_id=descriptor.id,
        label=descriptor.label,
        model_id=str(model.get("repo_id") or "IndexTeam/IndexTTS-2"),
        model_revision=str(model.get("revision") or ""),
        capabilities=tuple(descriptor.capabilities),
        lifecycle=tuple(descriptor.lifecycle),
        estimated_download_size_bytes=15_970_178_290,
        storage_location="shared/models/checkpoints",
        license_label=str(model.get("license") or "Unknown"),
        commercial_status=str(decision.get("commercial_status") or "unknown"),
        redistribution_status=str(decision.get("redistribution_status") or "unknown"),
        commercial_use=bool(decision.get("commercial_permission")),
        user_managed=False,
        registered=True,
        runtime_selection_status=str(decision.get("runtime_selection_status") or "incompatible"),
        selectable=bool(decision.get("runtime_selection_allowed")),
        purpose="Renders Script Canvas and timeline dialogue from prepared reference voices.",
        notice=str(model.get("notes") or "Review the upstream model terms for your intended use."),
    )


def _compatible_local_policy(model_id: str = "", capabilities: Optional[list[str]] = None) -> DialogueEnginePolicy:
    descriptor = provider_registry.descriptor("compatible-local-dialogue")
    requested_model = str(model_id or "").strip()
    decision = (
        provider_registry.model_use_decision(descriptor.id, requested_model)
        if requested_model
        else {}
    )
    model = provider_registry.model_record(requested_model) or {}
    return DialogueEnginePolicy(
        provider_id=COMPATIBLE_LOCAL_DIALOGUE_PROVIDER_ID,
        engine_id=descriptor.id,
        label=descriptor.label,
        model_id=requested_model,
        model_revision=str(model.get("revision") or ""),
        capabilities=tuple(capabilities or descriptor.capabilities),
        lifecycle=tuple(descriptor.lifecycle),
        estimated_download_size_bytes=0,
        storage_location="Managed by the connected local service",
        license_label=str(model.get("license") or "Unverified"),
        commercial_status=str(decision.get("commercial_status") or "unknown"),
        redistribution_status=str(decision.get("redistribution_status") or "unknown"),
        commercial_use=bool(decision.get("commercial_permission")),
        user_managed=True,
        registered=bool(decision.get("registered")),
        runtime_selection_status=str(decision.get("runtime_selection_status") or "model_required"),
        selectable=bool(requested_model and decision.get("runtime_selection_allowed")),
        purpose="Renders production dialogue through a user-managed local Dialogue v1 service.",
        notice=str(decision.get("warning") or (
            "Choose a model exposed by your compatible local service. Draft to Take has not verified "
            "that model's licence, commercial rights, capabilities, or output quality."
        )),
    )


def _cosyvoice3_policy() -> DialogueEnginePolicy:
    descriptor = provider_registry.descriptor("cosyvoice3-dialogue")
    model = provider_registry.model_record("cosyvoice3-dialogue") or {}
    decision = provider_registry.model_use_decision(descriptor.id, "cosyvoice3-dialogue")
    return DialogueEnginePolicy(
        provider_id=COSYVOICE3_DIALOGUE_PROVIDER_ID,
        engine_id=descriptor.id,
        label=descriptor.label,
        model_id=str(model.get("repo_id") or "FunAudioLLM/Fun-CosyVoice3-0.5B-2512"),
        model_revision=str(model.get("revision") or ""),
        capabilities=tuple(descriptor.capabilities),
        lifecycle=tuple(descriptor.lifecycle),
        estimated_download_size_bytes=9_747_516_745,
        storage_location="shared/models/checkpoints/hf_cache",
        license_label=str(model.get("license") or "Unknown"),
        commercial_status=str(decision.get("commercial_status") or "unknown"),
        redistribution_status=str(decision.get("redistribution_status") or "unknown"),
        commercial_use=bool(decision.get("commercial_permission")),
        user_managed=False,
        registered=True,
        runtime_selection_status=str(decision.get("runtime_selection_status") or "incompatible"),
        selectable=bool(decision.get("runtime_selection_allowed")),
        purpose="Renders prepared-voice dialogue through the optional managed CosyVoice3 worker.",
        notice=str(model.get("notes") or "Review the upstream model terms for your intended use."),
    )


def _qwen3_base_policy() -> DialogueEnginePolicy:
    descriptor = provider_registry.descriptor("qwen3-tts-base-dialogue")
    model = provider_registry.model_record("qwen3-tts-0.6b-base") or {}
    decision = provider_registry.model_use_decision(descriptor.id, "qwen3-tts-0.6b-base")
    return DialogueEnginePolicy(
        provider_id=QWEN3_BASE_DIALOGUE_PROVIDER_ID,
        engine_id=descriptor.id,
        label=descriptor.label,
        model_id=str(model.get("repo_id") or "Qwen/Qwen3-TTS-12Hz-0.6B-Base"),
        model_revision=str(model.get("revision") or ""),
        capabilities=tuple(descriptor.capabilities),
        lifecycle=tuple(descriptor.lifecycle),
        estimated_download_size_bytes=2_705_823_826,
        storage_location="shared/models/checkpoints/hf_cache",
        license_label=str(model.get("license") or "Unknown"),
        commercial_status=str(decision.get("commercial_status") or "unknown"),
        redistribution_status=str(decision.get("redistribution_status") or "unknown"),
        commercial_use=bool(decision.get("commercial_permission")),
        user_managed=False,
        registered=True,
        runtime_selection_status=str(decision.get("runtime_selection_status") or "incompatible"),
        selectable=bool(decision.get("runtime_selection_allowed")),
        purpose="Clones prepared reference voices with Qwen3-TTS Base for dialogue and dubbing.",
        notice=str(model.get("notes") or "Review the upstream model terms for your intended use."),
    )


def normalize_dialogue_selection(selection: Optional[Mapping[str, Any]]) -> dict[str, str]:
    payload = dict(selection or {})
    provider_id = str(payload.get("provider_id") or DEFAULT_DIALOGUE_PROVIDER_ID).strip().lower()
    if provider_id in {"indextts2-dialogue", DEFAULT_DIALOGUE_PROVIDER_ID}:
        return {
            "provider_id": DEFAULT_DIALOGUE_PROVIDER_ID,
            "base_url": "",
            "model": "IndexTeam/IndexTTS-2",
        }
    if provider_id in {"cosyvoice3-dialogue", COSYVOICE3_DIALOGUE_PROVIDER_ID}:
        return {
            "provider_id": COSYVOICE3_DIALOGUE_PROVIDER_ID,
            "base_url": str(settings.cosy_dialogue_service_url or "").strip().rstrip("/"),
            "model": "FunAudioLLM/Fun-CosyVoice3-0.5B-2512",
        }
    if provider_id in {"qwen3-tts-base-dialogue", QWEN3_BASE_DIALOGUE_PROVIDER_ID}:
        return {
            "provider_id": QWEN3_BASE_DIALOGUE_PROVIDER_ID,
            "base_url": str(settings.qwen_dialogue_service_url or "").strip().rstrip("/"),
            "model": "Qwen/Qwen3-TTS-12Hz-0.6B-Base",
        }
    if provider_id in {"compatible-local-dialogue", COMPATIBLE_LOCAL_DIALOGUE_PROVIDER_ID}:
        return {
            "provider_id": COMPATIBLE_LOCAL_DIALOGUE_PROVIDER_ID,
            "base_url": str(payload.get("base_url") or "").strip().rstrip("/"),
            "model": str(payload.get("model") or "").strip(),
        }
    raise ValueError(f"Unsupported production dialogue provider: {provider_id}")


def get_dialogue_engine_policy(selection: Optional[Mapping[str, Any]] = None) -> DialogueEnginePolicy:
    normalized = normalize_dialogue_selection(selection)
    if normalized["provider_id"] == DEFAULT_DIALOGUE_PROVIDER_ID:
        return _indextts2_policy()
    if normalized["provider_id"] == COSYVOICE3_DIALOGUE_PROVIDER_ID:
        return _cosyvoice3_policy()
    if normalized["provider_id"] == QWEN3_BASE_DIALOGUE_PROVIDER_ID:
        return _qwen3_base_policy()
    return _compatible_local_policy(normalized["model"])


def list_dialogue_engine_policies() -> list[dict[str, Any]]:
    return [
        _indextts2_policy().as_dict(),
        _cosyvoice3_policy().as_dict(),
        _qwen3_base_policy().as_dict(),
        _compatible_local_policy().as_dict(),
    ]

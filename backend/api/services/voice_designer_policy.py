"""Voice Designer provider and distribution policy.

The production Script Canvas renderer is deliberately outside this boundary.
Voice Designer providers only create reusable prepared WAV assets.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass

from ..providers import provider_registry


FREE_BETA_TIER = "free-beta"
COMMERCIAL_TIER = "commercial"


@dataclass(frozen=True)
class VoiceDesignerProviderPolicy:
    provider_id: str
    engine_id: str
    registry_model_id: str
    label: str
    model_id: str
    model_revision: str
    license_label: str
    commercial_status: str
    redistribution_status: str
    commercial_use: bool
    implemented: bool
    user_managed: bool
    registered: bool
    runtime_selection_status: str
    purpose: str
    notice: str

    def as_dict(self) -> dict[str, object]:
        return asdict(self)


def _model_record(model_id: str) -> dict[str, object]:
    for model in provider_registry.model_registry().get("models", []):
        if model.get("id") == model_id:
            return model
    raise RuntimeError(f"Voice Designer model is missing from compliance/model-registry.json: {model_id}")


def _provider_policy(
    *,
    provider_id: str,
    engine_id: str,
    registry_model_id: str,
    label: str,
    purpose: str,
    notice: str,
) -> VoiceDesignerProviderPolicy:
    model = _model_record(registry_model_id)
    return VoiceDesignerProviderPolicy(
        provider_id=provider_id,
        engine_id=engine_id,
        registry_model_id=registry_model_id,
        label=label,
        model_id=str(model.get("repo_id") or ""),
        model_revision=str(model.get("revision") or ""),
        license_label=str(model.get("license") or "Unknown"),
        commercial_status=str(model.get("commercial_status") or ("allowed" if model.get("commercial_use") else "noncommercial")),
        redistribution_status=str(model.get("redistribution_status") or "unknown"),
        commercial_use=bool(model.get("commercial_use")),
        implemented=bool(model.get("compatible_adapter_ids")),
        user_managed=False,
        registered=True,
        runtime_selection_status="allowed" if model.get("compatible_adapter_ids") else "incompatible",
        purpose=purpose,
        notice=notice,
    )


PROVIDERS = {
    "omnivoice": _provider_policy(
        provider_id="omnivoice",
        engine_id="omnivoice-voice-designer",
        registry_model_id="omnivoice-pretrained",
        label="OmniVoice Voice Designer",
        purpose="Creates prepared speaker WAVs; Script Canvas still renders dialogue with IndexTTS2.",
        notice=(
            "Recorded model licence: non-commercial. Review the upstream model terms "
            "for your intended use; Draft to Take does not grant additional model or output rights."
        ),
    ),
    "qwen3-tts-voice-design": _provider_policy(
        provider_id="qwen3-tts-voice-design",
        engine_id="qwen3-tts-voice-design",
        registry_model_id="qwen3-tts-voice-design",
        label="Qwen3-TTS VoiceDesign",
        purpose="Creates free-form prepared speaker WAVs; Script Canvas still renders dialogue with IndexTTS2.",
        notice=(
            "Recorded model licence: Apache-2.0. This optional provider downloads its model on the user's "
            "machine; review the upstream terms for your intended use."
        ),
    ),
}


def normalize_distribution_tier(value: str | None) -> str:
    normalized = str(value or FREE_BETA_TIER).strip().lower()
    if normalized not in {FREE_BETA_TIER, COMMERCIAL_TIER}:
        raise ValueError(f"Unsupported Draft to Take distribution tier: {value}")
    return normalized


def _compatible_local_policy(model_id: str | None) -> VoiceDesignerProviderPolicy:
    requested_model = str(model_id or "").strip()
    if not requested_model:
        return VoiceDesignerProviderPolicy(
            provider_id="compatible-local",
            engine_id="compatible-local-voice-designer",
            registry_model_id="",
            label="Compatible Local Voice Designer",
            model_id="",
            model_revision="",
            license_label="Unverified",
            commercial_status="unknown",
            redistribution_status="unknown",
            commercial_use=False,
            implemented=True,
            user_managed=True,
            registered=False,
            runtime_selection_status="model_required",
            purpose="Creates prepared speaker WAVs through a user-managed local Voice Designer v1 service.",
            notice=(
                "Choose a model exposed by your compatible local service. Draft to Take has not verified "
                "that model's licence, commercial rights, capabilities, or output quality."
            ),
        )

    decision = provider_registry.model_use_decision("compatible-local-voice-designer", requested_model)
    model = provider_registry.model_record(requested_model) or {}
    warning = str(decision.get("warning") or "").strip()
    return VoiceDesignerProviderPolicy(
        provider_id="compatible-local",
        engine_id="compatible-local-voice-designer",
        registry_model_id=requested_model if decision.get("registered") else "",
        label="Compatible Local Voice Designer",
        model_id=requested_model,
        model_revision=str(model.get("revision") or ""),
        license_label=str(model.get("license") or "Unverified"),
        commercial_status=str(decision.get("commercial_status") or "unknown"),
        redistribution_status=str(decision.get("redistribution_status") or "unknown"),
        commercial_use=bool(decision.get("commercial_permission")),
        implemented=bool(decision.get("runtime_selection_allowed")),
        user_managed=True,
        registered=bool(decision.get("registered")),
        runtime_selection_status=str(decision.get("runtime_selection_status") or "incompatible"),
        purpose="Creates prepared speaker WAVs through a user-managed local Voice Designer v1 service.",
        notice=warning or "Review the selected model's upstream terms before using its outputs.",
    )


def get_voice_designer_policy(
    provider_id: str | None,
    model_id: str | None = None,
) -> VoiceDesignerProviderPolicy:
    normalized = str(provider_id or "omnivoice").strip().lower()
    if normalized in {"compatible-local", "compatible-local-voice-designer"}:
        return _compatible_local_policy(model_id)
    try:
        return PROVIDERS[normalized]
    except KeyError as exc:
        raise ValueError(f"Unsupported Voice Designer provider: {provider_id}") from exc


def provider_block_reason(
    policy: VoiceDesignerProviderPolicy,
    distribution_tier: str,
) -> str:
    if not policy.implemented:
        return f"{policy.label} is recorded as a research candidate but is not implemented."
    if distribution_tier == COMMERCIAL_TIER and not policy.user_managed and not policy.commercial_use:
        return (
            f"{policy.label} is disabled in commercial packages because its published "
            "pretrained weights are non-commercial."
        )
    return ""


def list_voice_designer_policies() -> list[dict[str, object]]:
    """Return selectable providers plus recorded-but-unimplemented candidates."""
    return [
        PROVIDERS["omnivoice"].as_dict(),
        _compatible_local_policy(None).as_dict(),
        PROVIDERS["qwen3-tts-voice-design"].as_dict(),
    ]

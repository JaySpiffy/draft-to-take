"""API-level production language capabilities and future engine contract."""

from __future__ import annotations

import copy
from dataclasses import dataclass
from typing import Any, Dict, Protocol, runtime_checkable

from .providers import provider_registry


PRODUCTION_LANGUAGE_ERROR = (
    "Draft to Take production dialogue currently supports English only through IndexTTS2. "
    "OmniVoice creates prepared synthetic voices but does not expand the language used for "
    "Script Canvas dialogue. Choose English or wait for a validated production dialogue engine."
)

_ENGLISH_ALIASES = {
    "en",
    "eng",
    "english",
    "en-gb",
    "en-us",
    "en-au",
    "en-ca",
    "en-ie",
    "en-nz",
}

LANGUAGE_VALIDATION_DIMENSIONS = (
    "pronunciation",
    "intelligibility",
    "speaker_similarity",
    "emotion_retention",
    "punctuation_and_numbers",
    "long_form_stability",
    "mixed_language_behavior",
    "hardware_reproducibility",
    "commercial_license_review",
    "human_listening_review",
)


@dataclass(frozen=True)
class ProductionDialogueEngineCapabilities:
    """Minimum capability record required from a production dialogue engine."""

    engine_id: str
    display_name: str
    engine_version: str
    default_language: str
    supported_languages: tuple[str, ...]
    validation_status: str


@runtime_checkable
class ProductionDialogueEngine(Protocol):
    """Future engine boundary; implementations must declare support before use."""

    def capabilities(self) -> ProductionDialogueEngineCapabilities:
        ...

    def generate_dialogue(self, request: Dict[str, Any]) -> Dict[str, Any]:
        ...


_DIALOGUE_DESCRIPTOR = provider_registry.descriptor("indextts2-dialogue")
_VOICE_DESIGNER_DESCRIPTOR = provider_registry.descriptor("omnivoice-voice-designer")


INDEXTTS2_CAPABILITIES = ProductionDialogueEngineCapabilities(
    engine_id=_DIALOGUE_DESCRIPTOR.adapter_family,
    display_name=_DIALOGUE_DESCRIPTOR.label,
    engine_version="official-checkpoints",
    default_language="en",
    supported_languages=("en",),
    validation_status="production_supported",
)

_CAPABILITY_SNAPSHOT: Dict[str, Any] = {
    "schema_version": 1,
    "production_dialogue": {
        "engine_id": INDEXTTS2_CAPABILITIES.engine_id,
        "engine_name": INDEXTTS2_CAPABILITIES.display_name,
        "engine_version": INDEXTTS2_CAPABILITIES.engine_version,
        "role": "Renders Script Canvas, audiobook, speech, and timeline dialogue",
        "default_language": "en",
        "supported_languages": [
            {
                "code": "en",
                "label": "English",
                "status": "supported",
                "production_ready": True,
            }
        ],
        "unsupported_language_behavior": "blocked",
        "validation_status": INDEXTTS2_CAPABILITIES.validation_status,
    },
    "prepared_voice_design": {
        "engine_id": _VOICE_DESIGNER_DESCRIPTOR.adapter_family,
        "engine_name": _VOICE_DESIGNER_DESCRIPTOR.label.replace(" Voice Designer", ""),
        "role": "Creates reusable prepared synthetic voice WAVs",
        "changes_production_dialogue_engine": False,
        "expands_production_language_support": False,
        "notice": (
            "OmniVoice creates prepared voices. IndexTTS2 still renders the final script dialogue "
            "and therefore defines production language support."
        ),
    },
    "future_dubbing": {
        "enabled": False,
        "status": "research_only",
        "reason": (
            "No multilingual production dialogue engine has passed the complete technical, "
            "listening, hardware, and commercial-license validation gate."
        ),
        "required_stages": [
            "source_transcription",
            "translation",
            "human_script_review",
            "pronunciation_review",
            "speaker_mapping",
            "timing_adaptation",
            "validated_production_generation",
            "human_listening_and_export_qa",
        ],
    },
    "validation_matrix": {
        "status": "defined",
        "dimensions": list(LANGUAGE_VALIDATION_DIMENSIONS),
        "candidate_languages": [],
        "policy": (
            "A language remains unavailable until every required dimension has recorded evidence "
            "for multiple voices and supported hardware profiles."
        ),
    },
}


def normalize_production_language(value: Any) -> str:
    """Normalize a declared language without pretending to detect script text."""
    raw = str(value or "en").strip().lower().replace("_", "-")
    if raw in _ENGLISH_ALIASES or raw.startswith("en-"):
        return "en"
    return raw


def require_supported_production_language(value: Any) -> str:
    """Return canonical English or fail before a production model is loaded."""
    normalized = normalize_production_language(value)
    if normalized not in INDEXTTS2_CAPABILITIES.supported_languages:
        raise ValueError(PRODUCTION_LANGUAGE_ERROR)
    return normalized


def get_language_capability_snapshot() -> Dict[str, Any]:
    """Return a caller-safe copy of the product's current language boundary."""
    return copy.deepcopy(_CAPABILITY_SNAPSHOT)

"""Model-specific emotion and structured-output profiles.

Draft to Take stores one canonical performance intent, but providers do not
consume that intent in the same way. These profiles keep native controls,
application translations, and unsupported paths explicit.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from pathlib import PurePath
from typing import Any, Mapping, Optional


class EmotionTransport(str, Enum):
    NATIVE_VECTOR = "native_vector"
    NATURAL_LANGUAGE_INSTRUCTION = "natural_language_instruction"
    REFERENCE_STYLE_ONLY = "reference_style_only"
    VOICE_DESCRIPTION = "voice_description"


class StructuredOutputMode(str, Enum):
    JSON_OBJECT = "json_object"
    JSON_SCHEMA = "json_schema"


@dataclass(frozen=True)
class DialogueEmotionProfile:
    id: str
    model_id: str
    transport: EmotionTransport
    supports_authored_vectors: bool
    supports_authored_text: bool
    supports_emotion_reference: bool
    selectable_for_authored_emotion: bool
    translation_profile: str = ""
    notes: str = ""

    def as_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "model_id": self.model_id,
            "transport": self.transport.value,
            "supports_authored_vectors": self.supports_authored_vectors,
            "supports_authored_text": self.supports_authored_text,
            "supports_emotion_reference": self.supports_emotion_reference,
            "selectable_for_authored_emotion": self.selectable_for_authored_emotion,
            "translation_profile": self.translation_profile,
            "notes": self.notes,
        }


@dataclass(frozen=True)
class ScriptEmotionProfile:
    id: str
    registry_model_id: str
    aliases: tuple[str, ...]
    qualified: bool
    structured_output_mode: StructuredOutputMode
    temperature: float
    chunk_size: int = 6
    thinking_directive: str = ""
    chat_template_kwargs: Mapping[str, Any] | None = None
    qualification_evidence: str = ""
    notes: str = ""

    def completion_overrides(self) -> dict[str, Any]:
        overrides: dict[str, Any] = {
            "temperature": self.temperature,
            "response_format": {"type": self.structured_output_mode.value},
        }
        if self.chat_template_kwargs:
            overrides["chat_template_kwargs"] = dict(self.chat_template_kwargs)
        return overrides

    def as_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "registry_model_id": self.registry_model_id,
            "qualified": self.qualified,
            "structured_output_mode": self.structured_output_mode.value,
            "temperature": self.temperature,
            "chunk_size": self.chunk_size,
            "thinking_directive": self.thinking_directive,
            "chat_template_kwargs": dict(self.chat_template_kwargs or {}),
            "qualification_evidence": self.qualification_evidence,
            "notes": self.notes,
        }


DIALOGUE_EMOTION_PROFILES: dict[str, DialogueEmotionProfile] = {
    "indextts2": DialogueEmotionProfile(
        id="indextts2-native-v1",
        model_id="indextts2",
        transport=EmotionTransport.NATIVE_VECTOR,
        supports_authored_vectors=True,
        supports_authored_text=True,
        supports_emotion_reference=True,
        selectable_for_authored_emotion=True,
        notes="Consumes Draft to Take's eight-value vector in the model's native order.",
    ),
    "cosyvoice3-dialogue": DialogueEmotionProfile(
        id="cosyvoice3-instruction-v1",
        model_id="cosyvoice3-dialogue",
        transport=EmotionTransport.NATURAL_LANGUAGE_INSTRUCTION,
        supports_authored_vectors=True,
        supports_authored_text=True,
        supports_emotion_reference=False,
        selectable_for_authored_emotion=True,
        translation_profile="draft-vector-to-cosy-instruction-v1",
        notes="Draft vectors are translated into a bounded natural-language instruction; they are not native CosyVoice vectors.",
    ),
    "qwen3-tts-0.6b-base": DialogueEmotionProfile(
        id="qwen3-base-reference-style-v1",
        model_id="qwen3-tts-0.6b-base",
        transport=EmotionTransport.REFERENCE_STYLE_ONLY,
        supports_authored_vectors=False,
        supports_authored_text=False,
        supports_emotion_reference=False,
        selectable_for_authored_emotion=False,
        notes="The Base model clones from reference audio and transcript but does not expose a verified per-line instruction control.",
    ),
    "qwen3-tts-voice-design": DialogueEmotionProfile(
        id="qwen3-voice-design-description-v1",
        model_id="qwen3-tts-voice-design",
        transport=EmotionTransport.VOICE_DESCRIPTION,
        supports_authored_vectors=False,
        supports_authored_text=True,
        supports_emotion_reference=False,
        selectable_for_authored_emotion=False,
        notes="Natural-language emotion and prosody describe a prepared voice; this is not a production-dialogue renderer.",
    ),
}


SCRIPT_EMOTION_PROFILES: tuple[ScriptEmotionProfile, ...] = (
    ScriptEmotionProfile(
        id="qwen3-8b-emotion-json-v1",
        registry_model_id="qwen3-8b-gguf",
        aliases=("qwen3-8b-gguf", "qwen3-8b", "qwen3-8b-q4_k_m.gguf"),
        qualified=True,
        structured_output_mode=StructuredOutputMode.JSON_OBJECT,
        temperature=0.0,
        thinking_directive="/no_think",
        qualification_evidence="docs/testing/runs/2026-07-14-phase-9c-script-ai-model-manager.md",
        notes="Qualified Draft to Take baseline using non-thinking JSON output.",
    ),
    ScriptEmotionProfile(
        id="smollm3-3b-emotion-json-v1",
        registry_model_id="smollm3-3b",
        aliases=("smollm3-3b", "smollm3-q4_k_m.gguf"),
        qualified=True,
        structured_output_mode=StructuredOutputMode.JSON_SCHEMA,
        temperature=0.0,
        chunk_size=3,
        thinking_directive="/no_think",
        chat_template_kwargs={"enable_thinking": False},
        qualification_evidence="docs/testing/runs/2026-07-16-script-emotion-model-qualification.md",
        notes="Fast profile. Uses Jinja non-thinking controls, three-line chunks, and a JSON schema. It can flatten subtle sarcasm or disgust and is not the quality default.",
    ),
    ScriptEmotionProfile(
        id="ministral-3-14b-emotion-json-v1",
        registry_model_id="ministral-3-14b-instruct-2512-gguf",
        aliases=(
            "ministral-3-14b-instruct-2512-gguf",
            "ministral-3-14b-instruct-2512-q4_k_m.gguf",
        ),
        qualified=True,
        structured_output_mode=StructuredOutputMode.JSON_SCHEMA,
        temperature=0.05,
        chunk_size=6,
        qualification_evidence="docs/testing/runs/2026-07-16-script-emotion-model-qualification.md",
        notes="Quality profile. Uses the native Mistral chat template plus a llama.cpp JSON schema; json_object alone failed the Draft emotion contract during qualification.",
    ),
)


def _normalize_model_name(model_id: str) -> tuple[str, str]:
    normalized = str(model_id or "").replace("\\", "/").strip("/").lower()
    return normalized, PurePath(normalized).name


def resolve_script_emotion_profile(model_id: str) -> Optional[ScriptEmotionProfile]:
    normalized, basename = _normalize_model_name(model_id)
    for profile in SCRIPT_EMOTION_PROFILES:
        aliases = {alias.lower() for alias in profile.aliases}
        if normalized in aliases or basename in aliases:
            return profile
        if profile.registry_model_id == "smollm3-3b" and "smollm3" in basename:
            return profile
        if profile.registry_model_id == "ministral-3-14b-instruct-2512-gguf" and "ministral-3-14b" in basename:
            return profile
        if profile.registry_model_id == "qwen3-8b-gguf" and "qwen3-8b" in basename:
            return profile
    return None


def dialogue_emotion_profile(model_id: str) -> Optional[DialogueEmotionProfile]:
    normalized, _ = _normalize_model_name(model_id)
    aliases = {
        "indextts2-dialogue": "indextts2",
        "indexteam/indextts-2": "indextts2",
        "funaudiollm/fun-cosyvoice3-0.5b-2512": "cosyvoice3-dialogue",
        "qwen/qwen3-tts-12hz-0.6b-base": "qwen3-tts-0.6b-base",
        "qwen/qwen3-tts-12hz-1.7b-voicedesign": "qwen3-tts-voice-design",
    }
    return DIALOGUE_EMOTION_PROFILES.get(aliases.get(normalized, normalized))

"""Runtime-checkable contracts for distinct Draft to Take engine domains."""

from __future__ import annotations

from typing import Any, Mapping, Protocol, runtime_checkable

from .descriptors import EngineDescriptor, EngineHealth


class EngineContract(Protocol):
    @property
    def descriptor(self) -> EngineDescriptor:
        ...

    def health(self) -> EngineHealth:
        ...


@runtime_checkable
class ScriptAIProvider(EngineContract, Protocol):
    def complete(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        ...


@runtime_checkable
class DialogueEngine(EngineContract, Protocol):
    def generate_dialogue(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        ...


@runtime_checkable
class VoiceDesignerEngine(EngineContract, Protocol):
    def design_voice(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        ...


@runtime_checkable
class SoundEffectEngine(EngineContract, Protocol):
    def generate_sound_effect(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        ...


@runtime_checkable
class MusicEngine(EngineContract, Protocol):
    def generate_music(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        ...


@runtime_checkable
class TranscriptionEngine(EngineContract, Protocol):
    def transcribe(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        ...


@runtime_checkable
class DiarizationEngine(EngineContract, Protocol):
    def diarize(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        ...


@runtime_checkable
class RestorationEngine(EngineContract, Protocol):
    def restore_audio(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        ...


@runtime_checkable
class ImageGenerationEngine(EngineContract, Protocol):
    def generate_image(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        ...


@runtime_checkable
class VideoGenerationEngine(EngineContract, Protocol):
    def generate_video(self, request: Mapping[str, Any]) -> Mapping[str, Any]:
        ...

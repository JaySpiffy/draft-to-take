"""Provider-specific contracts for performance-directed video generation.

Performance models do not all consume the same controls. These profiles keep
their required conditioning, consent, and unsupported paths explicit without
making an unqualified model selectable in the runtime.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Any, Iterable, Mapping


class PerformanceVideoMode(str, Enum):
    CHARACTER_ANIMATION = "character_animation"
    CHARACTER_REPLACEMENT = "character_replacement"


class PerformanceConditioningArtifact(str, Enum):
    CHARACTER_IMAGE = "character_image"
    PERFORMANCE_VIDEO = "performance_video"
    POSE_VIDEO = "pose_video"
    FACE_VIDEO = "face_video"
    BACKGROUND_VIDEO = "background_video"
    MASK_VIDEO = "mask_video"


@dataclass(frozen=True)
class PerformanceVideoProfile:
    id: str
    registry_model_id: str
    qualified: bool
    selectable: bool
    modes: tuple[PerformanceVideoMode, ...]
    required_artifacts: Mapping[PerformanceVideoMode, tuple[PerformanceConditioningArtifact, ...]]
    required_confirmations: tuple[str, ...]
    supported_controls: tuple[str, ...]
    unsupported_controls: tuple[str, ...]
    preprocessing_profile: str
    qualification_evidence: str = ""
    notes: str = ""

    def requirements_for(self, mode: PerformanceVideoMode | str) -> tuple[PerformanceConditioningArtifact, ...]:
        normalized = PerformanceVideoMode(mode)
        if normalized not in self.modes:
            raise ValueError(f"{self.id} does not support performance mode: {normalized.value}")
        return self.required_artifacts[normalized]

    def validate_conditioning(
        self,
        mode: PerformanceVideoMode | str,
        artifacts: Iterable[PerformanceConditioningArtifact | str],
        confirmations: Mapping[str, bool],
    ) -> None:
        normalized_artifacts = {
            PerformanceConditioningArtifact(artifact)
            for artifact in artifacts
        }
        missing_artifacts = [
            artifact.value
            for artifact in self.requirements_for(mode)
            if artifact not in normalized_artifacts
        ]
        if missing_artifacts:
            raise ValueError(
                "Performance conditioning is incomplete; missing: "
                + ", ".join(missing_artifacts)
            )

        missing_confirmations = [
            confirmation
            for confirmation in self.required_confirmations
            if confirmations.get(confirmation) is not True
        ]
        if missing_confirmations:
            raise ValueError(
                "Performance generation needs explicit confirmation for: "
                + ", ".join(missing_confirmations)
            )

    def as_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "registry_model_id": self.registry_model_id,
            "qualified": self.qualified,
            "selectable": self.selectable,
            "modes": [mode.value for mode in self.modes],
            "required_artifacts": {
                mode.value: [artifact.value for artifact in artifacts]
                for mode, artifacts in self.required_artifacts.items()
            },
            "required_confirmations": list(self.required_confirmations),
            "supported_controls": list(self.supported_controls),
            "unsupported_controls": list(self.unsupported_controls),
            "preprocessing_profile": self.preprocessing_profile,
            "qualification_evidence": self.qualification_evidence,
            "notes": self.notes,
        }


WAN22_ANIMATE_PROFILE = PerformanceVideoProfile(
    id="wan2.2-animate-performance-v1",
    registry_model_id="wan2.2-animate-14b",
    qualified=False,
    selectable=False,
    modes=(
        PerformanceVideoMode.CHARACTER_ANIMATION,
        PerformanceVideoMode.CHARACTER_REPLACEMENT,
    ),
    required_artifacts={
        PerformanceVideoMode.CHARACTER_ANIMATION: (
            PerformanceConditioningArtifact.CHARACTER_IMAGE,
            PerformanceConditioningArtifact.PERFORMANCE_VIDEO,
            PerformanceConditioningArtifact.POSE_VIDEO,
            PerformanceConditioningArtifact.FACE_VIDEO,
        ),
        PerformanceVideoMode.CHARACTER_REPLACEMENT: (
            PerformanceConditioningArtifact.CHARACTER_IMAGE,
            PerformanceConditioningArtifact.PERFORMANCE_VIDEO,
            PerformanceConditioningArtifact.POSE_VIDEO,
            PerformanceConditioningArtifact.FACE_VIDEO,
            PerformanceConditioningArtifact.BACKGROUND_VIDEO,
            PerformanceConditioningArtifact.MASK_VIDEO,
        ),
    },
    required_confirmations=(
        "reference_image_rights",
        "performance_video_rights",
        "likeness_and_performance_consent",
    ),
    supported_controls=(
        "mode",
        "reference_character_image",
        "performance_video",
        "preprocessed_pose_video",
        "preprocessed_face_video",
        "preprocessed_background_video",
        "preprocessed_mask_video",
        "reference_frame_count",
        "motion_retargeting",
        "replacement_relighting",
    ),
    unsupported_controls=(
        "text_prompt",
        "negative_prompt",
        "native_audio_generation",
        "raw_video_without_preprocessing",
        "arbitrary_comfyui_workflows",
        "automatic_custom_node_installation",
        "unverified_lora",
    ),
    preprocessing_profile="wan2.2-animate-official-preprocess-v1",
    qualification_evidence=(
        "docs/testing/runs/2026-07-22-wan22-animate-provider-qualification.md"
    ),
    notes=(
        "Catalogue-only research profile. Raw performer video must be converted "
        "into the official pose/face controls before inference; replacement also "
        "requires background and mask controls. No 16 GB runtime claim has passed."
    ),
)

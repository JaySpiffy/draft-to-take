"""Serializable provider descriptors shared across every generation domain."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Mapping, Optional


class EngineDomain(str, Enum):
    SCRIPT_AI = "script_ai"
    DIALOGUE = "dialogue"
    VOICE_DESIGNER = "voice_designer"
    SOUND_EFFECT = "sound_effect"
    MUSIC = "music"
    TRANSCRIPTION = "transcription"
    DIARIZATION = "diarization"
    AUDIO_RESTORATION = "audio_restoration"
    IMAGE_GENERATION = "image_generation"
    VIDEO_GENERATION = "video_generation"
    CONTINUITY_REVIEW = "continuity_review"


class ModelDomain(str, Enum):
    """User-facing catalogue capabilities, broader than runtime engine contracts."""

    SCRIPT_AI = "script_ai"
    DIALOGUE = "dialogue"
    VOICE_DESIGNER = "voice_designer"
    VOICE_CLONING = "voice_cloning"
    SOUND_EFFECT = "sound_effect"
    MUSIC = "music"
    TRANSCRIPTION = "transcription"
    DIARIZATION = "diarization"
    AUDIO_RESTORATION = "audio_restoration"
    MULTILINGUAL_DUBBING = "multilingual_dubbing"
    IMAGE_GENERATION = "image_generation"
    VIDEO_GENERATION = "video_generation"
    CONTINUITY_REVIEW = "continuity_review"


class ExecutionLocation(str, Enum):
    BACKEND_PROCESS = "backend_process"
    LOCAL_SIDECAR = "local_sidecar"
    USER_MANAGED_LOCAL = "user_managed_local"
    CLOUD = "cloud"


class SupportStatus(str, Enum):
    SUPPORTED = "supported"
    EXPERIMENTAL = "experimental"
    LEGACY_BLOCKED = "legacy_blocked"


class CatalogueStatus(str, Enum):
    """Static research/integration state; installed/loaded remain runtime state."""

    QUALIFIED = "qualified"
    COMPATIBLE = "compatible"
    EXPERIMENTAL = "experimental"
    CATALOGUED = "catalogued"
    ADAPTER_NEEDED = "adapter_needed"
    UNAVAILABLE = "unavailable"
    LEGACY_BLOCKED = "legacy_blocked"


class CommercialStatus(str, Enum):
    ALLOWED = "allowed"
    RESTRICTED = "restricted"
    NONCOMMERCIAL = "noncommercial"
    UNKNOWN = "unknown"


class RedistributionStatus(str, Enum):
    DOWNLOAD_ON_USER_MACHINE = "download_on_user_machine"
    BUNDLING_ALLOWED = "bundling_allowed"
    BUNDLING_BLOCKED = "bundling_blocked"
    UNKNOWN = "unknown"


class HealthState(str, Enum):
    READY = "ready"
    IDLE = "idle"
    LOADING = "loading"
    BUSY = "busy"
    UNAVAILABLE = "unavailable"
    BLOCKED = "blocked"
    ERROR = "error"
    UNKNOWN = "unknown"


class JobState(str, Enum):
    QUEUED = "queued"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    CANCELLED = "cancelled"


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass(frozen=True)
class EngineDescriptor:
    id: str
    label: str
    domain: EngineDomain
    adapter_family: str
    protocol: str
    execution_location: ExecutionLocation
    model_ids: tuple[str, ...]
    capabilities: tuple[str, ...]
    support_status: SupportStatus = SupportStatus.SUPPORTED
    trusted_adapter: bool = True
    accepts_user_models: bool = False
    lifecycle: tuple[str, ...] = ("health",)
    notes: str = ""

    def as_dict(self) -> dict[str, Any]:
        payload = asdict(self)
        for key in ("domain", "execution_location", "support_status"):
            payload[key] = getattr(self, key).value
        payload["model_ids"] = list(self.model_ids)
        payload["capabilities"] = list(self.capabilities)
        payload["lifecycle"] = list(self.lifecycle)
        return payload


@dataclass(frozen=True)
class EngineHealth:
    engine_id: str
    state: HealthState
    available: bool
    model_loaded: bool = False
    detail: str = ""
    checked_at: str = field(default_factory=utc_now)
    raw: Mapping[str, Any] = field(default_factory=dict)

    def as_dict(self) -> dict[str, Any]:
        payload = asdict(self)
        payload["state"] = self.state.value
        payload["raw"] = dict(self.raw)
        return payload


@dataclass(frozen=True)
class EngineProgress:
    job_id: str
    engine_id: str
    percent: float
    stage: str
    detail: str = ""
    occurred_at: str = field(default_factory=utc_now)

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class EngineJobStatus:
    id: str
    engine_id: str
    state: JobState
    progress: Optional[EngineProgress] = None
    error_code: str = ""
    error_message: str = ""
    cancellable: bool = False
    created_at: str = field(default_factory=utc_now)
    updated_at: str = field(default_factory=utc_now)

    def as_dict(self) -> dict[str, Any]:
        payload = asdict(self)
        payload["state"] = self.state.value
        if self.progress is not None:
            payload["progress"] = self.progress.as_dict()
        return payload


@dataclass(frozen=True)
class GenerationProvenance:
    engine_id: str
    adapter_family: str
    domain: EngineDomain
    model_id: str
    model_revision: str = ""
    model_license: str = ""
    commercial_status: CommercialStatus = CommercialStatus.UNKNOWN
    redistribution_status: RedistributionStatus = RedistributionStatus.UNKNOWN
    provider_version: str = ""
    generated_at: str = field(default_factory=utc_now)
    extra: Mapping[str, Any] = field(default_factory=dict)

    def as_dict(self) -> dict[str, Any]:
        payload = asdict(self)
        payload["domain"] = self.domain.value
        payload["commercial_status"] = self.commercial_status.value
        payload["redistribution_status"] = self.redistribution_status.value
        payload["extra"] = dict(self.extra)
        return payload

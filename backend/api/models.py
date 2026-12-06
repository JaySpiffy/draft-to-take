"""
Pydantic models for Draft to Take API request/response data structures.
"""

from typing import List, Optional, Dict, Any, Union
from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator, model_validator
from enum import Enum
import uuid

from .language_capabilities import require_supported_production_language

INDEXTTS2_EMOTION_VECTOR_KEYS = (
    "happy",
    "angry",
    "sad",
    "afraid",
    "disgusted",
    "melancholic",
    "surprised",
    "calm",
)
EMOTION_VECTOR_MAX_SUM = 1.5
EMOTION_VECTOR_MAX_VALUE = 0.5
EMOTION_VECTOR_DEFAULT_CALM = 0.35


def validate_indextts2_emotion_vectors(v):
    """Validate the official 8-slot IndexTTS2 emotion vector contract."""
    if len(v) > len(INDEXTTS2_EMOTION_VECTOR_KEYS):
        raise ValueError('Maximum 8 emotion vector components allowed')
    values = [float(x) for x in v]
    if any(x < 0.0 or x > EMOTION_VECTOR_MAX_VALUE for x in values):
        raise ValueError('Each emotion vector component must be between 0 and 0.5')
    if sum(abs(x) for x in values) > EMOTION_VECTOR_MAX_SUM:
        raise ValueError('Sum of emotion vector components cannot exceed 1.5')
    return values


def normalize_indextts2_emotion_dict(emotion_dict: Dict[str, Any]) -> Dict[str, float]:
    """Return emotion values in the official IndexTTS2 order and cap total intensity."""
    normalized = {
        key: max(0.0, min(EMOTION_VECTOR_MAX_VALUE, float((emotion_dict or {}).get(key, 0.0) or 0.0)))
        for key in INDEXTTS2_EMOTION_VECTOR_KEYS
    }
    total = sum(normalized.values())
    if total <= 0:
        normalized["calm"] = EMOTION_VECTOR_DEFAULT_CALM
        return normalized
    if total > EMOTION_VECTOR_MAX_SUM:
        scale = EMOTION_VECTOR_MAX_SUM / total
        normalized = {
            key: round(value * scale, 4)
            for key, value in normalized.items()
        }
    return normalized


# Base models
class BaseResponse(BaseModel):
    """Base response model."""
    success: bool = True
    message: Optional[str] = None
    details: Optional[Dict[str, Any]] = None


class ErrorResponse(BaseResponse):
    """Error response model."""
    success: bool = False
    error_code: str
    details: Optional[Dict[str, Any]] = None


class AssetLibraryItem(BaseModel):
    """Neutral library item shape shared by voice, character, SFX, ambience, and music pages."""
    id: str
    asset_type: str
    name: str
    filename: Optional[str] = None
    description: Optional[str] = None
    origin: Optional[str] = None
    origin_label: Optional[str] = None
    category: Optional[str] = None
    engine: Optional[str] = None
    duration: Optional[float] = None
    size_bytes: Optional[int] = None
    created_time: Optional[float] = None
    modified_time: Optional[float] = None
    url: Optional[str] = None
    badges: List[str] = Field(default_factory=list)
    tags: List[str] = Field(default_factory=list)
    favorite: bool = False
    locked: bool = False
    review_status: Optional[str] = None
    linked: bool = False
    missing_dependency: bool = False
    last_used: Optional[float] = None
    use_count: int = 0
    raw: Dict[str, Any] = Field(default_factory=dict)


class AssetLibrarySmartView(BaseModel):
    """Saved/searchable asset-library view shared by each library workspace."""
    id: str
    label: str
    asset_type: str = "all"
    query: str = ""
    filter: str = "all"
    sort: str = "newest"
    system: bool = False


class AssetLibrarySmartViewRequest(BaseModel):
    """Create or update a saved asset-library view."""
    id: Optional[str] = None
    label: str
    asset_type: str = "all"
    query: str = ""
    filter: str = "all"
    sort: str = "newest"

    @field_validator("label")
    def validate_label(cls, v):
        label = " ".join(str(v or "").split()).strip()
        if not label:
            raise ValueError("Smart view label is required")
        if len(label) > 80:
            raise ValueError("Smart view label too long (max 80 characters)")
        return label

    @field_validator("query")
    def validate_query(cls, v):
        return " ".join(str(v or "").split()).strip()[:200]


class AssetLibraryQueryResponse(BaseResponse):
    """Paginated asset library response for scalable browsing."""
    items: List[AssetLibraryItem] = Field(default_factory=list)
    total_count: int = 0
    offset: int = 0
    limit: int = 80
    has_more: bool = False
    next_offset: Optional[int] = None
    previous_offset: Optional[int] = None
    loaded_count: int = 0
    page_count: int = 0
    asset_type: str = "all"
    filter: str = "all"
    sort: str = "newest"
    query: str = ""
    available_filters: List[str] = Field(default_factory=list)
    available_sorts: List[str] = Field(default_factory=list)
    smart_views: List[AssetLibrarySmartView] = Field(default_factory=list)


class AssetLibraryBulkActionRequest(BaseModel):
    """Non-destructive bulk metadata update for library assets."""
    item_ids: List[str] = Field(default_factory=list, min_length=1, max_length=500)
    action: str
    tags: List[str] = Field(default_factory=list)
    review_status: Optional[str] = None

    @field_validator("action")
    def validate_action(cls, v):
        action = str(v or "").strip().lower()
        allowed = {
            "favorite",
            "unfavorite",
            "lock",
            "unlock",
            "set-tags",
            "add-tags",
            "remove-tags",
            "set-review-status",
            "clear-review-status",
            "mark-used",
        }
        if action not in allowed:
            raise ValueError(f"Unsupported asset library bulk action: {action}")
        return action

    @field_validator("tags", mode="before")
    def normalize_tags(cls, v):
        if not v:
            return []
        if isinstance(v, str):
            v = [item.strip() for item in v.split(",")]
        return [" ".join(str(item or "").split()).strip() for item in v if str(item or "").strip()]


class AssetLibraryBulkActionResponse(BaseResponse):
    """Result for a bulk metadata update."""
    updated_count: int = 0
    item_ids: List[str] = Field(default_factory=list)
    metadata: Dict[str, Dict[str, Any]] = Field(default_factory=dict)


class AssetLibrarySmartViewsResponse(BaseResponse):
    """Saved smart views available for an asset library namespace."""
    views: List[AssetLibrarySmartView] = Field(default_factory=list)


class AssetLibrarySmartViewResponse(BaseResponse):
    """Saved smart view mutation response."""
    view: AssetLibrarySmartView


# Health check models
class HealthResponse(BaseModel):
    """Health check response."""
    status: str
    version: str
    model_loaded: bool
    lazy_loading_enabled: bool = False
    requested_device: str
    runtime_device: Optional[str] = None
    using_gpu: bool = False
    gpu_available: bool = False
    using_deepspeed: bool = False


# Speaker models
class CharacterVoiceProfile(BaseModel):
    """Production-safe character profile attached to a prepared speaker voice."""
    script_label: Optional[str] = None
    role_aliases: List[str] = Field(default_factory=list)
    speaking_style: Optional[str] = None
    rhythm: Optional[str] = None
    example_lines: List[str] = Field(default_factory=list)
    catchphrases: Optional[str] = None
    avoid_wording: Optional[str] = None
    comedy_function: Optional[str] = None
    emotional_range: Optional[str] = None
    relationship_notes: Optional[str] = None
    scene_role: Optional[str] = None
    best_use: Optional[str] = None


class CharacterProfile(BaseModel):
    """Script Canvas character with required voice routing and writing guidance."""
    id: Optional[str] = None
    script_label: str
    voice_filename: str
    role_aliases: List[str] = Field(default_factory=list)
    speaking_style: Optional[str] = None
    rhythm: Optional[str] = None
    example_lines: List[str] = Field(default_factory=list)
    catchphrases: Optional[str] = None
    avoid_wording: Optional[str] = None
    comedy_function: Optional[str] = None
    emotional_range: Optional[str] = None
    relationship_notes: Optional[str] = None
    scene_role: Optional[str] = None
    best_use: Optional[str] = None
    voice_exists: bool = True


class CharacterProfileListResponse(BaseResponse):
    """Character profile list response."""
    characters: List[CharacterProfile]
    total_count: int


class CharacterProfileResponse(BaseResponse):
    """Single character profile response."""
    character: CharacterProfile


class VoiceDesignerProviderSelection(BaseModel):
    """Credential-free project choice for a trusted Voice Designer adapter."""

    provider_id: str = Field(default="omnivoice", min_length=1, max_length=80)
    base_url: Optional[str] = Field(default=None, max_length=500)
    model: Optional[str] = Field(default=None, max_length=300)

    @field_validator("provider_id", "base_url", "model", mode="before")
    @classmethod
    def strip_voice_designer_selection(cls, value):
        return str(value or "").strip() or None

    @model_validator(mode="after")
    def validate_compatible_local_selection(self):
        if self.provider_id in {"compatible-local", "compatible-local-voice-designer"}:
            if not self.base_url or not self.model:
                raise ValueError("Compatible local Voice Designer needs a service URL and model identifier.")
        return self


class DialogueEngineSelection(BaseModel):
    """Credential-free project choice for a trusted production dialogue adapter."""

    provider_id: str = Field(default="indextts2", min_length=1, max_length=80)
    base_url: Optional[str] = Field(default=None, max_length=500)
    model: Optional[str] = Field(default=None, max_length=300)

    @field_validator("provider_id", "base_url", "model", mode="before")
    @classmethod
    def strip_dialogue_selection(cls, value):
        return str(value or "").strip() or None

    @model_validator(mode="after")
    def validate_compatible_local_selection(self):
        if self.provider_id in {"compatible-local", "compatible-local-dialogue"}:
            if not self.base_url or not self.model:
                raise ValueError("Compatible local dialogue needs a service URL and model identifier.")
        return self


class DialogueEngineLifecycleAction(str, Enum):
    DOWNLOAD = "download"
    CANCEL_DOWNLOAD = "cancel_download"
    LOAD = "load"
    UNLOAD = "unload"


class DialogueEngineLifecycleRequest(BaseModel):
    selection: DialogueEngineSelection
    action: DialogueEngineLifecycleAction


class SyntheticCharacterVoiceRequest(BaseModel):
    """Request to generate a synthetic prepared voice for a character."""
    script_label: str
    voice_prompt: str
    sample_text: str = "This is a new character voice for Draft to Take."
    output_name: Optional[str] = None
    role_aliases: List[str] = Field(default_factory=list)
    speaking_style: Optional[str] = None
    rhythm: Optional[str] = None
    example_lines: List[str] = Field(default_factory=list)
    catchphrases: Optional[str] = None
    avoid_wording: Optional[str] = None
    comedy_function: Optional[str] = None
    emotional_range: Optional[str] = None
    relationship_notes: Optional[str] = None
    scene_role: Optional[str] = None
    best_use: Optional[str] = None
    language: str = Field(default="English", max_length=80)
    num_step: int = Field(default=32, ge=4, le=64)
    guidance_scale: float = Field(default=2.0, ge=0.0, le=4.0)
    denoise: bool = True
    speed: float = Field(default=1.0, ge=0.5, le=1.5)
    duration: Optional[float] = Field(default=None, ge=0.5, le=60.0)
    preprocess_prompt: bool = True
    postprocess_output: bool = True
    keep_model_loaded: bool = False
    provider_selection: Optional[VoiceDesignerProviderSelection] = None


class SyntheticVoiceBaselineRequest(BaseModel):
    """Request to generate the reusable OmniVoice baseline voice matrix."""
    takes_per_combo: int = Field(default=1, ge=1, le=3)
    limit: Optional[int] = Field(default=None, ge=1, le=1440)
    offset: int = Field(default=0, ge=0)
    sample_text: str = (
        "This is a reusable Draft to Take voice. Keep the delivery clear, steady, "
        "and natural for script production."
    )
    num_step: int = Field(default=32, ge=4, le=64)
    guidance_scale: float = Field(default=2.0, ge=0.0, le=4.0)
    denoise: bool = True
    speed: float = Field(default=1.0, ge=0.5, le=1.5)
    duration: Optional[float] = Field(default=None, ge=0.5, le=60.0)
    preprocess_prompt: bool = True
    postprocess_output: bool = True
    skip_existing: bool = True
    stop_on_error: bool = False


class SpeakerInfo(BaseModel):
    """Speaker information."""
    filename: str
    name: str
    size_bytes: int
    size_kb: float
    duration_seconds: Optional[float] = None
    created_time: Optional[float] = None
    modified_time: Optional[float] = None
    voice_origin: str = "audio_clone"
    voice_origin_label: str = "Audio Clone"
    voice_origin_engine: Optional[str] = None
    voice_prompt: Optional[str] = None
    voice_gender: Optional[str] = None
    voice_age: Optional[str] = None
    voice_pitch: Optional[str] = None
    voice_accent: Optional[str] = None
    voice_style: Optional[str] = None
    voice_metadata: Optional[Dict[str, Any]] = None
    character_profile: Optional[CharacterVoiceProfile] = None


class SyntheticCharacterVoiceResponse(BaseResponse):
    """Synthetic voice generation response."""
    character: CharacterProfile
    speaker_info: SpeakerInfo
    details: Optional[Dict[str, Any]] = None


class SyntheticVoiceResponse(BaseResponse):
    """Synthetic prepared voice generation response without creating a character."""
    speaker_info: SpeakerInfo
    details: Optional[Dict[str, Any]] = None


class SpeakerListResponse(BaseResponse):
    """Speaker list response."""
    speakers: List[SpeakerInfo]
    total_count: int


class SpeakerUploadResponse(BaseResponse):
    """Speaker upload response."""
    speaker_info: SpeakerInfo


class SpeakerCharacterProfileResponse(BaseResponse):
    """Saved character profile response."""
    speaker_filename: str
    profile: CharacterVoiceProfile


# Audio processing models
class AudioProcessingOptions(BaseModel):
    """Audio processing options."""
    use_noise_reduction: bool = False
    use_vocal_separation: bool = False
    normalization_strength: float = Field(default=0.5, ge=0.0, le=1.0)
    noise_reduction_strength: float = Field(default=0.5, ge=0.0, le=1.0)
    noise_reduction_backend: str = Field(default="auto", pattern="^(auto|classic|deepfilter)$")


class VideoExtractionRequest(BaseModel):
    """Video to audio extraction request."""
    video_filename: str
    output_name: str
    
    @field_validator('output_name')
    def validate_output_name(cls, v):
        if not v or not v.strip():
            raise ValueError('Output name cannot be empty')
        return v.strip()


class AudioTrimRequest(BaseModel):
    """Audio trimming request."""
    original_filename: str
    output_name: str
    start_time: Optional[float] = None
    end_time: Optional[float] = None
    
    @field_validator('output_name')
    def validate_output_name(cls, v):
        if not v or not v.strip():
            raise ValueError('Output name cannot be empty')
        return v.strip()


class BatchProcessingRequest(BaseModel):
    """Batch processing request."""
    options: AudioProcessingOptions


class SourceClipPreparationRequest(BaseModel):
    """Request to prepare a source clip for cloning."""
    source_filename: str
    output_name: Optional[str] = None
    target_category: str = Field(default="speakers", pattern="^(source_clips|speakers)$")
    start_time: Optional[float] = Field(default=None, ge=0.0)
    end_time: Optional[float] = Field(default=None, ge=0.0)
    convert_to_mono: bool = True
    normalize_audio: bool = True
    target_peak_dbfs: float = Field(default=-1.0, ge=-12.0, le=0.0)
    use_noise_reduction: bool = False
    noise_reduction_strength: float = Field(default=0.35, ge=0.0, le=1.0)
    noise_reduction_backend: str = Field(default="auto", pattern="^(auto|classic|deepfilter)$")
    use_vocal_separation: bool = False

    @field_validator("output_name")
    def validate_output_name(cls, v):
        if v is None:
            return v
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Output name cannot be empty")
        return cleaned

    @field_validator("end_time")
    def validate_trim_window(cls, v, info: ValidationInfo):
        start_time = info.data.get("start_time")
        if v is not None and start_time is not None and v <= start_time:
            raise ValueError("end_time must be greater than start_time")
        return v


class ProcessingProgress(BaseModel):
    """Processing progress information."""
    current_file: str
    progress_percent: float
    status_message: str
    files_processed: int
    total_files: int


# TTS generation models
class EmotionControlMethod(str, Enum):
    """Emotion control methods."""
    FROM_SPEAKER = "from_speaker"
    FROM_REFERENCE = "from_reference"
    FROM_VECTORS = "from_vectors"
    FROM_TEXT = "from_text"


class PerformanceDirectionSource(str, Enum):
    """Provenance for performance controls saved against a production scope."""
    DEFAULT = "default"
    QWEN = "qwen"
    USER = "user"


class PerformanceDirection(BaseModel):
    """Non-destructive speech direction inherited by project, scene, and line."""
    delivery_rate: Optional[float] = Field(default=None, ge=0.85, le=1.15)
    pause_before_seconds: Optional[float] = Field(default=None, ge=0.0, le=10.0)
    pause_after_seconds: Optional[float] = Field(default=None, ge=0.0, le=10.0)
    emphasis_phrases: Optional[List[str]] = Field(default=None, max_length=20)
    delivery_notes: Optional[str] = Field(default=None, max_length=1000)
    emotion_control_method: Optional[EmotionControlMethod] = None
    emotion_reference_filename: Optional[str] = None
    emotion_weight: Optional[float] = Field(default=None, ge=0.0, le=2.0)
    emotion_vectors: Optional[List[float]] = Field(default=None, max_length=8)
    emotion_text: Optional[str] = Field(default=None, max_length=1000)
    source: PerformanceDirectionSource = PerformanceDirectionSource.DEFAULT
    authoritative: bool = False
    updated_at: Optional[str] = None

    @field_validator('emotion_vectors')
    def validate_performance_emotion_vectors(cls, value):
        if value is None:
            return value
        return validate_indextts2_emotion_vectors(value)

    @field_validator('emphasis_phrases')
    def validate_emphasis_phrases(cls, value):
        if value is None:
            return value
        cleaned = []
        for phrase in value:
            normalized = str(phrase or '').strip()
            if normalized and normalized not in cleaned:
                if len(normalized) > 120:
                    raise ValueError('Emphasis phrases must be 120 characters or fewer')
                cleaned.append(normalized)
        return cleaned

    @field_validator('delivery_notes', 'emotion_text', 'emotion_reference_filename', mode='before')
    def normalize_optional_performance_text(cls, value):
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned or None


class EmotionInterpolationType(str, Enum):
    """Emotion interpolation types."""
    LINEAR = "linear"
    EASE_IN = "ease_in"
    EASE_OUT = "ease_out"
    EASE_IN_OUT = "ease_in_out"


class SeedStrategy(str, Enum):
    """Seed strategies carried over from v1 for reproducible generation."""
    FULLY_RANDOM = "fully_random"
    RANDOM_BASE_SEQUENTIAL = "random_base_sequential"
    FIXED_BASE_SEQUENTIAL = "fixed_base_sequential"
    FIXED_BASE_REUSED_LIST = "fixed_base_reused_list"
    RANDOM_BASE_REUSED_LIST = "random_base_reused_list"


class ScenePacingProfile(str, Enum):
    """Scene-level pacing presets for conversation rendering."""
    RELAXED = "relaxed"
    BALANCED = "balanced"
    SNAPPY = "snappy"
    TENSE = "tense"


class DialoguePacingPreset(str, Enum):
    """Named conversation pacing presets exposed in the workflow UI."""
    NATURAL = "natural"
    CALM = "calm"
    ARGUMENT = "argument"
    PANIC = "panic"


class SpeakerPacingSetting(BaseModel):
    """Per-speaker delivery-rate override applied after generation."""
    speaker_filename: str
    delivery_rate: float = Field(default=1.0, ge=0.85, le=1.15)


class EmotionKeyframe(BaseModel):
    """Emotion keyframe for timeline-based emotion control."""
    keyframe_id: str
    timestamp: float = Field(ge=0.0, description="Timestamp in seconds from segment start")
    emotion_vectors: List[float] = Field(default=[], max_length=8, description="8-dimensional emotion vector")
    interpolation_type: EmotionInterpolationType = EmotionInterpolationType.LINEAR
    transition_duration: float = Field(default=0.5, ge=0.0, description="Transition duration in seconds")
    
    @field_validator('emotion_vectors')
    def validate_emotion_vectors(cls, v):
        return validate_indextts2_emotion_vectors(v)


class EmotionTransitionSettings(BaseModel):
    """Settings for emotion transitions."""
    default_interpolation_type: EmotionInterpolationType = EmotionInterpolationType.LINEAR
    default_transition_duration: float = Field(default=0.5, ge=0.0, le=5.0)
    smooth_transitions: bool = True
    preserve_emotion_intensity: bool = True
    transition_curve_strength: float = Field(default=1.0, ge=0.1, le=3.0)


class TTSGenerationRequest(BaseModel):
    """TTS generation request."""
    speaker_filename: str
    text: str
    emotion_control_method: EmotionControlMethod = EmotionControlMethod.FROM_SPEAKER
    emotion_reference_filename: Optional[str] = None
    emotion_weight: float = Field(default=1.0, ge=0.0, le=2.0)
    emotion_vectors: List[float] = Field(default=[], max_length=8)
    emotion_text: Optional[str] = Field(None, description="Emotion description text. Optional when using from_text method.")
    use_random_sampling: bool = False
    
    # Generation parameters
    max_text_tokens_per_segment: int = Field(default=120, ge=1, le=500)
    do_sample: bool = True
    top_p: float = Field(default=0.8, ge=0.0, le=1.0)
    top_k: int = Field(default=30, ge=0)
    temperature: float = Field(default=0.8, ge=0.1, le=2.0)
    length_penalty: float = Field(default=0.0, ge=-5.0, le=5.0)
    num_beams: int = Field(default=3, ge=1, le=10)
    repetition_penalty: float = Field(default=10.0, ge=1.0, le=50.0)
    max_mel_tokens: int = Field(default=1500, ge=100, le=5000)

    seed: Optional[int] = Field(default=None, ge=0, le=4294967295)
    delivery_rate: float = Field(default=1.0, ge=0.85, le=1.15)
    production_language: str = Field(default="en", max_length=32)
    dialogue_engine_selection: Optional[DialogueEngineSelection] = None
    
    @field_validator('text')
    def validate_text(cls, v):
        if not v or not v.strip():
            raise ValueError('Text cannot be empty')
        if len(v) > 10000:
            raise ValueError('Text too long (max 10000 characters)')
        return v.strip()
    
    @field_validator('emotion_vectors')
    def validate_emotion_vectors(cls, v):
        return validate_indextts2_emotion_vectors(v)

    @field_validator('production_language', mode='before')
    def validate_production_language(cls, value):
        return require_supported_production_language(value)


class TTSGenerationResponse(BaseResponse):
    """TTS generation response."""
    audio_filename: str
    audio_path: str
    generation_time_seconds: Optional[float] = None
    generation_provenance: Dict[str, Any] = Field(default_factory=dict)


# Conversation models
class ConversationLine(BaseModel):
    """Single line in a conversation."""
    model_config = ConfigDict(populate_by_name=True)

    speaker_filename: str
    text: str
    line_number: Optional[int] = None
    # Accept the frontend's existing `emo_vector` payload while exposing a
    # clearer backend field name.
    emotion_vectors: List[float] = Field(default_factory=list, alias="emo_vector", max_length=8)
    emotion_control_method: Optional[EmotionControlMethod] = None
    emotion_reference_filename: Optional[str] = None
    emotion_weight: Optional[float] = Field(default=None, ge=0.0, le=2.0)
    emotion_text: Optional[str] = None

    @field_validator('emotion_vectors')
    def validate_emotion_vectors(cls, v):
        return validate_indextts2_emotion_vectors(v)


class ConversationScript(BaseModel):
    """Conversation script."""
    lines: List[ConversationLine]
    title: Optional[str] = None
    
    @field_validator('lines')
    def validate_lines(cls, v):
        if not v:
            raise ValueError('Conversation must have at least one line')
        if len(v) > 100:
            raise ValueError('Conversation too long (max 100 lines)')
        return v


class ConversationGenerationRequest(BaseModel):
    """Conversation generation request."""
    script: ConversationScript
    versions_per_line: int = Field(default=3, ge=1, le=5)
    similarity_threshold: float = Field(default=0.60, ge=0.0, le=1.0)
    robotic_threshold: float = Field(default=0.70, ge=0.0, le=1.0)
    auto_regen_attempts: int = Field(default=1, ge=0, le=5)
    seed_strategy: SeedStrategy = SeedStrategy.FULLY_RANDOM
    fixed_base_seed: Optional[int] = Field(default=1234, ge=0, le=4294967295)
    pacing_preset: DialoguePacingPreset = DialoguePacingPreset.NATURAL
    scene_pacing_profile: ScenePacingProfile = ScenePacingProfile.BALANCED
    scene_gap_ms: int = Field(default=140, ge=0, le=1200)
    respect_punctuation_pauses: bool = True
    speaker_pacing: List[SpeakerPacingSetting] = Field(default_factory=list)
    
    # Inherit TTS parameters
    emotion_control_method: EmotionControlMethod = EmotionControlMethod.FROM_SPEAKER
    emotion_reference_filename: Optional[str] = None
    emotion_weight: float = Field(default=1.0, ge=0.0, le=2.0)
    emotion_vectors: List[float] = Field(default=[], max_length=8)
    emotion_text: Optional[str] = Field(None, description="Emotion description text. Optional when using from_text method.")
    use_random_sampling: bool = False
    
    # Generation parameters
    max_text_tokens_per_segment: int = Field(default=120, ge=1, le=500)
    do_sample: bool = True
    top_p: float = Field(default=0.8, ge=0.0, le=1.0)
    top_k: int = Field(default=30, ge=0)
    temperature: float = Field(default=0.8, ge=0.1, le=2.0)
    length_penalty: float = Field(default=0.0, ge=-5.0, le=5.0)
    num_beams: int = Field(default=3, ge=1, le=10)
    repetition_penalty: float = Field(default=10.0, ge=1.0, le=50.0)
    max_mel_tokens: int = Field(default=1500, ge=100, le=5000)
    production_language: str = Field(default="en", max_length=32)
    dialogue_engine_selection: Optional[DialogueEngineSelection] = None

    @field_validator('emotion_vectors')
    def validate_emotion_vectors(cls, v):
        return validate_indextts2_emotion_vectors(v)

    @field_validator('production_language', mode='before')
    def validate_conversation_production_language(cls, value):
        return require_supported_production_language(value)


class LineVersion(BaseModel):
    """Single version of a conversation line."""
    audio_filename: str
    audio_path: str
    similarity_score: float
    robotic_score: float
    quality_score: float
    is_selected: bool = False
    meets_quality_gate: Optional[bool] = None
    quality_gate_failures: List[str] = Field(default_factory=list)
    seed: Optional[int] = None
    seed_origin: Optional[str] = None
    seed_strategy: Optional[str] = None
    delivery_rate: float = 1.0
    duration_seconds: Optional[float] = None
    expected_duration_seconds: Optional[float] = None
    pacing_score: Optional[float] = None
    pacing_label: Optional[str] = None
    pacing_notes: List[str] = Field(default_factory=list)
    review_score: Optional[float] = None


class ConversationLineResult(BaseModel):
    """Result for a single conversation line."""
    line_number: int
    speaker_filename: str
    text: str
    versions: List[LineVersion]
    best_version_index: int


class ConversationGenerationResponse(BaseResponse):
    """Conversation generation response."""
    conversation_id: str
    lines: List[ConversationLineResult]
    total_versions: int
    generation_time_seconds: Optional[float] = None


class ConversationConcatenationRequest(BaseModel):
    """Optional export-time overlap plan for conversation mixing."""
    overlap_plan_text: Optional[str] = Field(default=None, max_length=50000)
    output_format: str = Field(default="wav", pattern="^(wav|mp3|ogg)$")
    output_bitrate_kbps: int = Field(default=192, ge=64, le=320)
    normalize_segments: bool = True
    target_level_dbfs: float = Field(default=-19.0, ge=-40.0, le=-3.0)
    peak_limit_dbfs: float = Field(default=-1.0, ge=-12.0, le=0.0)
    normalize_final_mix: bool = True
    trim_leading_silence: bool = True
    trim_trailing_silence: bool = True
    trim_silence_threshold_dbfs: float = Field(default=-42.0, ge=-70.0, le=-12.0)
    trim_min_silence_len_ms: int = Field(default=120, ge=20, le=2000)
    fade_in_ms: int = Field(default=0, ge=0, le=4000)
    fade_out_ms: int = Field(default=60, ge=0, le=4000)
    scene_pacing_profile: ScenePacingProfile = ScenePacingProfile.BALANCED
    scene_gap_ms: int = Field(default=140, ge=0, le=1200)
    respect_punctuation_pauses: bool = True


# Similarity analysis models
class SimilarityAnalysisRequest(BaseModel):
    """Speaker similarity analysis request."""
    reference_filename: str
    generated_filename: str
    similarity_backend: Optional[str] = Field(default=None, pattern="^(auto|speechbrain|campplus|fusion)$")


class SimilarityAnalysisResponse(BaseResponse):
    """Speaker similarity analysis response."""
    similarity_score: float
    robotic_score: float
    quality_score: float
    analysis_details: Optional[Dict[str, Any]] = None


class BatchSimilarityRequest(BaseModel):
    """Batch similarity analysis request."""
    reference_filename: str
    generated_filenames: List[str]
    similarity_backend: Optional[str] = Field(default=None, pattern="^(auto|speechbrain|campplus|fusion)$")
    
    @field_validator('generated_filenames')
    def validate_filenames(cls, v):
        if not v:
            raise ValueError('At least one generated filename must be provided')
        if len(v) > 50:
            raise ValueError('Too many files for batch analysis (max 50)')
        return v


class BatchSimilarityResponse(BaseResponse):
    """Batch similarity analysis response."""
    results: List[SimilarityAnalysisResponse]


# File management models
class FileUploadResponse(BaseResponse):
    """File upload response."""
    filename: str
    file_path: str
    size_bytes: int
    content_type: str


class FileListResponse(BaseResponse):
    """File list response."""
    files: List[Dict[str, Any]]
    total_count: int


# Model management models
class ModelLoadRequest(BaseModel):
    """Model load request."""
    model_path: Optional[str] = None
    use_gpu: Optional[bool] = None


class ModelLoadResponse(BaseResponse):
    """Model load response."""
    model_loaded: bool
    model_info: Optional[Dict[str, Any]] = None


# Progress tracking models
class GenerationProgress(BaseModel):
    """Generation progress information."""
    task_id: str
    status: str  # "pending", "running", "completed", "failed"
    progress_percent: float
    current_step: str
    queue_position: Optional[int] = None
    queued_jobs_ahead: Optional[int] = None
    active_generation_slots: Optional[int] = None
    queued_generation_tasks: Optional[int] = None
    estimated_time_remaining: Optional[int] = None
    result: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


class TaskStatusResponse(BaseResponse):
    """Task status response."""
    task: GenerationProgress


# Line regeneration models
class LineRegenerationMode(str, Enum):
    """Supported review-time regeneration flows."""
    REPLACE_ALL = "replace_all"
    BELOW_THRESHOLD = "below_threshold"


class LineRegenerationRequest(BaseModel):
    """Line regeneration request."""
    regen_count: int = Field(default=1, ge=1, le=5, description="Number of new versions to generate")
    mode: LineRegenerationMode = LineRegenerationMode.REPLACE_ALL
    edited_text: Optional[str] = None
    manual_similarity_threshold: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    max_manual_attempts: Optional[int] = Field(default=None, ge=0, le=10)

    @field_validator("edited_text")
    def validate_edited_text(cls, v):
        if v is None:
            return v
        normalized = v.strip()
        if not normalized:
            raise ValueError("Edited text cannot be empty")
        if len(normalized) > 10000:
            raise ValueError("Edited text too long (max 10000 characters)")
        return normalized


class LineRegenerationResponse(BaseResponse):
    """Line regeneration response."""
    regeneration_id: str
    conversation_id: str
    line_index: int
    regen_count: int
    message: str


class LineRegenerationStatusResponse(BaseResponse):
    """Line regeneration status response."""
    regeneration_id: str
    conversation_id: str
    line_index: int
    status: str  # "pending", "running", "completed", "failed"
    progress_percent: float
    current_step: str
    new_versions: Optional[List[Dict[str, Any]]] = None
    error: Optional[str] = None


class ConversationProjectSaveRequest(BaseModel):
    """Request to save a conversation workflow project."""
    save_name: Optional[str] = None
    project_data: Dict[str, Any]


class PronunciationEntry(BaseModel):
    """Literal word alias applied only to text sent to the speech engine."""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()), min_length=1, max_length=120)
    source: str = Field(min_length=1, max_length=120)
    replacement: str = Field(min_length=1, max_length=240)
    case_sensitive: bool = False
    whole_word: bool = True
    enabled: bool = True

    @field_validator("source", "replacement")
    def validate_pronunciation_text(cls, value):
        normalized = " ".join(str(value or "").split()).strip()
        if not normalized:
            raise ValueError("Pronunciation text cannot be empty")
        return normalized


class PronunciationDictionaryUpdateRequest(BaseModel):
    entries: List[PronunciationEntry] = Field(default_factory=list, max_length=500)


class PronunciationPreviewRequest(BaseModel):
    text: str = Field(min_length=1, max_length=10000)
    project_entries: List[PronunciationEntry] = Field(default_factory=list, max_length=500)


class TimelinePronunciationUpdateRequest(BaseModel):
    entries: List[PronunciationEntry] = Field(default_factory=list, max_length=500)


# Timeline and media asset models
class TimelineMediaType(str, Enum):
    """Supported timeline media track/segment types."""
    DIALOGUE = "dialogue"
    SFX = "sfx"
    AMBIENCE = "ambience"
    MUSIC = "music"
    VISUAL = "visual"
    TITLE = "title"
    CAPTION = "caption"


class TextOverlayPosition(str, Enum):
    """Vertical placement for timed title and caption overlays."""
    TOP = "top"
    CENTER = "center"
    BOTTOM = "bottom"


class TextOverlayAlignment(str, Enum):
    """Horizontal alignment for timed title and caption overlays."""
    LEFT = "left"
    CENTER = "center"
    RIGHT = "right"


class VisualMotionPreset(str, Enum):
    """Reviewed deterministic motion treatments for still-image timeline clips."""
    STATIC = "static"
    PUSH_IN = "push_in"
    PULL_OUT = "pull_out"
    PAN_LEFT = "pan_left"
    PAN_RIGHT = "pan_right"
    DRIFT_UP = "drift_up"
    DRIFT_DOWN = "drift_down"


class VisualFitMode(str, Enum):
    """How a still image is framed inside the video canvas."""
    COVER = "cover"
    CONTAIN = "contain"


class VisualTransitionPreset(str, Enum):
    """Deterministic transitions supported by the local film exporter."""
    CUT = "cut"
    CROSSFADE = "crossfade"
    FADE_BLACK = "fade_black"
    FADE_WHITE = "fade_white"


class VisualMediaType(str, Enum):
    """Source media carried by a visual timeline segment."""
    IMAGE = "image"
    VIDEO = "video"


class ProductionElementType(str, Enum):
    """Reusable visual identities that belong to one production."""
    ACTOR = "actor"
    LOCATION = "location"
    PROP = "prop"
    VEHICLE = "vehicle"
    OBJECT = "object"
    WARDROBE = "wardrobe"
    STYLE = "style"


class ProductionAssetKind(str, Enum):
    """How a trusted production asset entered the project."""
    GENERATED = "generated"
    IMPORTED = "imported"


class ProductionReviewState(str, Enum):
    """Human review state for immutable generated visual takes."""
    DRAFT = "draft"
    NEEDS_REVIEW = "needs_review"
    APPROVED = "approved"
    REJECTED = "rejected"


class ContinuityStatus(str, Enum):
    """Advisory continuity outcome; human approval remains authoritative."""
    PENDING = "pending"
    NEEDS_REVIEW = "needs_review"
    PASSED = "passed"
    OVERRIDDEN = "overridden"


class ContinuityScorerKind(str, Enum):
    """How continuity evidence was produced."""
    EVIDENCE_ONLY = "evidence_only"
    LOCAL_MODEL = "local_model"


class ContinuityFindingSeverity(str, Enum):
    """Advisory severity for one continuity observation."""
    INFO = "info"
    WARNING = "warning"


def validate_production_id(value: Any) -> str:
    """Normalize a stable project-local id without accepting path-like values."""
    normalized = str(value or "").strip()
    if not normalized:
        raise ValueError("Production id cannot be empty")
    if len(normalized) > 128:
        raise ValueError("Production id is too long (max 128 characters)")
    if any(character in normalized for character in ("/", "\\", "\x00")) or normalized in {".", ".."}:
        raise ValueError("Production id cannot contain path characters")
    return normalized


def validate_production_filename(value: Any) -> str:
    """Accept one managed asset filename, never an arbitrary filesystem path."""
    normalized = str(value or "").strip()
    if not normalized:
        raise ValueError("Production asset filename cannot be empty")
    if len(normalized) > 255:
        raise ValueError("Production asset filename is too long (max 255 characters)")
    if any(character in normalized for character in ("/", "\\", "\x00")) or normalized in {".", ".."}:
        raise ValueError("Production asset filename must not contain a path")
    if len(normalized) >= 2 and normalized[1] == ":":
        raise ValueError("Production asset filename must not be absolute")
    return normalized


class VisualReference(BaseModel):
    """One approved or candidate view used to preserve a visual identity."""
    model_config = ConfigDict(extra="forbid")

    reference_id: str
    asset_kind: ProductionAssetKind
    filename: str
    content_hash: str = Field(min_length=8, max_length=128)
    view_label: str = Field(min_length=1, max_length=120)
    approved: bool = False
    locked: bool = False
    ownership: Dict[str, Any] = Field(default_factory=dict)
    source_provenance: Dict[str, Any] = Field(default_factory=dict)
    generation_provenance: Dict[str, Any] = Field(default_factory=dict)

    @field_validator("reference_id", mode="before")
    @classmethod
    def validate_reference_id(cls, value):
        return validate_production_id(value)

    @field_validator("filename", mode="before")
    @classmethod
    def validate_reference_filename(cls, value):
        return validate_production_filename(value)

    @field_validator("view_label")
    @classmethod
    def normalize_view_label(cls, value):
        return " ".join(value.split())


class ReferencePack(BaseModel):
    """Versioned views that collectively describe one production identity."""
    model_config = ConfigDict(extra="forbid")

    reference_pack_id: str
    name: str = Field(min_length=1, max_length=160)
    references: List[VisualReference] = Field(default_factory=list, max_length=100)
    revision: int = Field(default=1, ge=1)
    approved: bool = False
    locked: bool = False

    @field_validator("reference_pack_id", mode="before")
    @classmethod
    def validate_pack_id(cls, value):
        return validate_production_id(value)

    @field_validator("name")
    @classmethod
    def normalize_pack_name(cls, value):
        return " ".join(value.split())


class ProductionElement(BaseModel):
    """Reusable actor, place, object, wardrobe, vehicle, or visual style."""
    model_config = ConfigDict(extra="forbid")

    element_id: str
    element_type: ProductionElementType
    name: str = Field(min_length=1, max_length=160)
    aliases: List[str] = Field(default_factory=list, max_length=100)
    description: str = Field(default="", max_length=4000)
    traits: Dict[str, Any] = Field(default_factory=dict)
    colours: List[str] = Field(default_factory=list, max_length=50)
    reference_pack_id: Optional[str] = None
    revision: int = Field(default=1, ge=1)
    approved: bool = False
    locked: bool = False
    ownership: Dict[str, Any] = Field(default_factory=dict)
    source_provenance: Dict[str, Any] = Field(default_factory=dict)

    @field_validator("element_id", "reference_pack_id", mode="before")
    @classmethod
    def validate_element_ids(cls, value):
        if value is None:
            return None
        return validate_production_id(value)

    @field_validator("name")
    @classmethod
    def normalize_element_name(cls, value):
        return " ".join(value.split())

    @field_validator("aliases")
    @classmethod
    def normalize_aliases(cls, values):
        normalized = [" ".join(str(value or "").split()) for value in values]
        return [value for value in dict.fromkeys(normalized) if value]


class RoleCasting(BaseModel):
    """Independent voice and visual-actor assignments for a readable script role."""
    model_config = ConfigDict(extra="forbid")

    casting_id: str
    role_label: str = Field(min_length=1, max_length=160)
    voice_filename: Optional[str] = None
    visual_actor_id: Optional[str] = None
    voice_assignment_provenance: Dict[str, Any] = Field(default_factory=dict)
    visual_assignment_provenance: Dict[str, Any] = Field(default_factory=dict)

    @field_validator("casting_id", "visual_actor_id", mode="before")
    @classmethod
    def validate_casting_ids(cls, value):
        if value is None:
            return None
        return validate_production_id(value)

    @field_validator("voice_filename", mode="before")
    @classmethod
    def validate_voice_filename(cls, value):
        if value in (None, ""):
            return None
        return validate_production_filename(value)

    @field_validator("role_label")
    @classmethod
    def normalize_role_label(cls, value):
        return " ".join(value.split())


class VisualTake(BaseModel):
    """Immutable generated or imported visual media for one planned shot."""
    model_config = ConfigDict(extra="forbid")

    take_id: str
    shot_id: str
    source_take_id: Optional[str] = None
    asset_filename: str
    media_type: VisualMediaType
    duration: float = Field(default=0.0, ge=0.0)
    source_frame_hashes: List[str] = Field(default_factory=list, max_length=100)
    reference_hashes: List[str] = Field(default_factory=list, max_length=100)
    reference_ids: List[str] = Field(default_factory=list, max_length=100)
    provider_id: str = Field(min_length=1, max_length=160)
    model_id: str = Field(min_length=1, max_length=240)
    model_revision: Optional[str] = Field(default=None, max_length=160)
    licence_provenance: Dict[str, Any] = Field(default_factory=dict)
    prompt: str = Field(default="", max_length=10000)
    negative_prompt: str = Field(default="", max_length=5000)
    seed: Optional[int] = Field(default=None, ge=0, le=4294967295)
    generation_settings: Dict[str, Any] = Field(default_factory=dict)
    generation_provenance: Dict[str, Any] = Field(default_factory=dict)
    created_at: Optional[str] = None
    review_state: ProductionReviewState = ProductionReviewState.DRAFT

    @field_validator("take_id", "shot_id", "source_take_id", mode="before")
    @classmethod
    def validate_take_ids(cls, value):
        if value is None:
            return None
        return validate_production_id(value)

    @field_validator("reference_ids", mode="before")
    @classmethod
    def validate_take_reference_ids(cls, values):
        return [validate_production_id(value) for value in (values or [])]

    @field_validator("asset_filename", mode="before")
    @classmethod
    def validate_take_filename(cls, value):
        return validate_production_filename(value)


class ShotPlan(BaseModel):
    """Project-owned visual direction aligned to authored script and timeline timing."""
    model_config = ConfigDict(extra="forbid")

    shot_id: str
    script_canvas_chapter_id: Optional[str] = None
    script_canvas_scene_id: Optional[str] = None
    script_canvas_line_ids: List[str] = Field(default_factory=list, max_length=500)
    timeline_segment_ids: List[str] = Field(default_factory=list, max_length=500)
    start_time_hint: float = Field(default=0.0, ge=0.0)
    duration_hint: float = Field(default=0.0, ge=0.0)
    role_actor_assignments: Dict[str, str] = Field(default_factory=dict)
    location_ids: List[str] = Field(default_factory=list, max_length=20)
    wardrobe_ids: List[str] = Field(default_factory=list, max_length=50)
    prop_ids: List[str] = Field(default_factory=list, max_length=100)
    vehicle_ids: List[str] = Field(default_factory=list, max_length=50)
    object_ids: List[str] = Field(default_factory=list, max_length=100)
    style_ids: List[str] = Field(default_factory=list, max_length=20)
    framing: str = Field(default="", max_length=240)
    camera_movement: str = Field(default="", max_length=240)
    action: str = Field(default="", max_length=4000)
    prompt: str = Field(default="", max_length=10000)
    negative_prompt: str = Field(default="", max_length=5000)
    provider_id: Optional[str] = Field(default=None, max_length=160)
    model_id: Optional[str] = Field(default=None, max_length=240)
    take_ids: List[str] = Field(default_factory=list, max_length=500)
    approved_take_id: Optional[str] = None
    locked: bool = False
    continuity_status: ContinuityStatus = ContinuityStatus.PENDING

    @field_validator("shot_id", "approved_take_id", mode="before")
    @classmethod
    def validate_shot_ids(cls, value):
        if value is None:
            return None
        return validate_production_id(value)

    @field_validator(
        "script_canvas_line_ids",
        "timeline_segment_ids",
        "location_ids",
        "wardrobe_ids",
        "prop_ids",
        "vehicle_ids",
        "object_ids",
        "style_ids",
        "take_ids",
        mode="before",
    )
    @classmethod
    def validate_shot_reference_ids(cls, values):
        return [validate_production_id(value) for value in (values or [])]

    @field_validator("role_actor_assignments", mode="before")
    @classmethod
    def validate_role_actor_assignments(cls, assignments):
        return {
            " ".join(str(role or "").split()): validate_production_id(actor_id)
            for role, actor_id in (assignments or {}).items()
            if " ".join(str(role or "").split())
        }


class ContinuityFinding(BaseModel):
    """Typed evidence or drift guidance for one continuity dimension."""
    model_config = ConfigDict(extra="forbid")

    category: str = Field(min_length=1, max_length=80)
    severity: ContinuityFindingSeverity = ContinuityFindingSeverity.INFO
    title: str = Field(min_length=1, max_length=240)
    summary: str = Field(default="", max_length=2000)
    element_ids: List[str] = Field(default_factory=list, max_length=100)
    reference_ids: List[str] = Field(default_factory=list, max_length=100)
    compared_take_ids: List[str] = Field(default_factory=list, max_length=20)
    score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    review_threshold: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    regeneration_guidance: str = Field(default="", max_length=2000)

    @field_validator("element_ids", "reference_ids", "compared_take_ids", mode="before")
    @classmethod
    def validate_finding_reference_ids(cls, values):
        return [validate_production_id(value) for value in (values or [])]


class ContinuityReview(BaseModel):
    """Model-independent continuity evidence with an explicit human decision."""
    model_config = ConfigDict(extra="forbid")

    review_id: str
    shot_id: str
    take_id: str
    compared_element_ids: List[str] = Field(default_factory=list, max_length=100)
    compared_reference_ids: List[str] = Field(default_factory=list, max_length=100)
    compared_take_ids: List[str] = Field(default_factory=list, max_length=20)
    scorer_id: str = Field(default="reference-evidence-v1", min_length=1, max_length=160)
    scorer_version: str = Field(default="1", min_length=1, max_length=80)
    scorer_kind: ContinuityScorerKind = ContinuityScorerKind.EVIDENCE_ONLY
    face_body_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    wardrobe_colour_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    object_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    location_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    style_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    adjacent_shot_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    overall_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    evidence: Dict[str, Any] = Field(default_factory=dict)
    findings: List[ContinuityFinding] = Field(default_factory=list, max_length=200)
    regeneration_guidance: List[str] = Field(default_factory=list, max_length=100)
    status: ContinuityStatus = ContinuityStatus.PENDING
    reviewer_decision: Optional[str] = Field(default=None, max_length=1000)
    created_at: Optional[str] = None
    reviewed_at: Optional[str] = None

    @field_validator("review_id", "shot_id", "take_id", mode="before")
    @classmethod
    def validate_review_ids(cls, value):
        return validate_production_id(value)

    @field_validator("compared_element_ids", "compared_reference_ids", "compared_take_ids", mode="before")
    @classmethod
    def validate_review_reference_ids(cls, values):
        return [validate_production_id(value) for value in (values or [])]


class ProductionVisualBible(BaseModel):
    """Project defaults shared by storyboard and generated-video providers."""
    model_config = ConfigDict(extra="forbid")

    aspect_ratio: str = Field(default="16:9", max_length=32)
    palette: List[str] = Field(default_factory=list, max_length=50)
    lighting: str = Field(default="", max_length=1000)
    camera_language: str = Field(default="", max_length=2000)
    style_element_id: Optional[str] = None
    negative_prompt: str = Field(default="", max_length=5000)

    @field_validator("style_element_id", mode="before")
    @classmethod
    def validate_style_id(cls, value):
        if value is None:
            return None
        return validate_production_id(value)


class ProductionStudioState(BaseModel):
    """Versioned visual-production state embedded in the authoritative timeline project."""
    model_config = ConfigDict(extra="forbid")

    schema_version: int = Field(default=1, ge=1, le=1)
    reference_packs: List[ReferencePack] = Field(default_factory=list, max_length=1000)
    elements: List[ProductionElement] = Field(default_factory=list, max_length=5000)
    role_castings: List[RoleCasting] = Field(default_factory=list, max_length=1000)
    shots: List[ShotPlan] = Field(default_factory=list, max_length=10000)
    visual_takes: List[VisualTake] = Field(default_factory=list, max_length=50000)
    continuity_reviews: List[ContinuityReview] = Field(default_factory=list, max_length=50000)
    visual_bible: ProductionVisualBible = Field(default_factory=ProductionVisualBible)
    migration_notes: List[str] = Field(default_factory=list, max_length=100)
    updated_at: Optional[str] = None

    @model_validator(mode="after")
    def validate_production_graph(self):
        def index_unique(records, attribute, label):
            indexed = {}
            for record in records:
                record_id = getattr(record, attribute)
                if record_id in indexed:
                    raise ValueError(f"Duplicate {label} id: {record_id}")
                indexed[record_id] = record
            return indexed

        packs_by_id = index_unique(self.reference_packs, "reference_pack_id", "reference pack")
        elements_by_id = index_unique(self.elements, "element_id", "production element")
        castings_by_id = index_unique(self.role_castings, "casting_id", "role casting")
        shots_by_id = index_unique(self.shots, "shot_id", "shot")
        takes_by_id = index_unique(self.visual_takes, "take_id", "visual take")
        index_unique(self.continuity_reviews, "review_id", "continuity review")

        references_by_id = {}
        for pack in self.reference_packs:
            seen_in_pack = set()
            for reference in pack.references:
                if reference.reference_id in seen_in_pack or reference.reference_id in references_by_id:
                    raise ValueError(f"Duplicate visual reference id: {reference.reference_id}")
                seen_in_pack.add(reference.reference_id)
                references_by_id[reference.reference_id] = reference

        seen_role_labels = set()
        for casting in castings_by_id.values():
            role_key = casting.role_label.casefold()
            if role_key in seen_role_labels:
                raise ValueError(f"Duplicate role casting label: {casting.role_label}")
            seen_role_labels.add(role_key)
            if casting.visual_actor_id:
                actor = elements_by_id.get(casting.visual_actor_id)
                if actor is None:
                    raise ValueError(f"Role casting references missing actor: {casting.visual_actor_id}")
                if actor.element_type != ProductionElementType.ACTOR:
                    raise ValueError(f"Role casting target is not an actor: {casting.visual_actor_id}")

        for element in elements_by_id.values():
            if element.reference_pack_id and element.reference_pack_id not in packs_by_id:
                raise ValueError(f"Production element references missing pack: {element.reference_pack_id}")

        expected_types = {
            "location_ids": ProductionElementType.LOCATION,
            "wardrobe_ids": ProductionElementType.WARDROBE,
            "prop_ids": ProductionElementType.PROP,
            "vehicle_ids": ProductionElementType.VEHICLE,
            "object_ids": ProductionElementType.OBJECT,
            "style_ids": ProductionElementType.STYLE,
        }
        for shot in shots_by_id.values():
            for role_label, actor_id in shot.role_actor_assignments.items():
                actor = elements_by_id.get(actor_id)
                if actor is None:
                    raise ValueError(f"Shot {shot.shot_id} role {role_label} references missing actor: {actor_id}")
                if actor.element_type != ProductionElementType.ACTOR:
                    raise ValueError(f"Shot {shot.shot_id} role {role_label} target is not an actor: {actor_id}")
            for field_name, expected_type in expected_types.items():
                for element_id in getattr(shot, field_name):
                    element = elements_by_id.get(element_id)
                    if element is None:
                        raise ValueError(f"Shot {shot.shot_id} references missing element: {element_id}")
                    if element.element_type != expected_type:
                        raise ValueError(
                            f"Shot {shot.shot_id} expected {expected_type.value} element for {element_id}"
                        )
            for take_id in shot.take_ids:
                take = takes_by_id.get(take_id)
                if take is None:
                    raise ValueError(f"Shot {shot.shot_id} references missing take: {take_id}")
                if take.shot_id != shot.shot_id:
                    raise ValueError(f"Visual take {take_id} belongs to a different shot")
            if shot.approved_take_id and shot.approved_take_id not in shot.take_ids:
                raise ValueError(f"Shot {shot.shot_id} approved take is not in its take list")

        for take in takes_by_id.values():
            if take.shot_id not in shots_by_id:
                raise ValueError(f"Visual take references missing shot: {take.shot_id}")
            if take.source_take_id:
                source_take = takes_by_id.get(take.source_take_id)
                if source_take is None:
                    raise ValueError(f"Visual take references missing source take: {take.source_take_id}")
                if source_take.shot_id != take.shot_id:
                    raise ValueError(f"Visual take source belongs to a different shot: {take.source_take_id}")
                if source_take.media_type != VisualMediaType.IMAGE:
                    raise ValueError(f"Visual take source is not an image: {take.source_take_id}")
            for reference_id in take.reference_ids:
                if reference_id not in references_by_id:
                    raise ValueError(f"Visual take references missing visual reference: {reference_id}")

        for review in self.continuity_reviews:
            if review.shot_id not in shots_by_id:
                raise ValueError(f"Continuity review references missing shot: {review.shot_id}")
            take = takes_by_id.get(review.take_id)
            if take is None:
                raise ValueError(f"Continuity review references missing take: {review.take_id}")
            if take.shot_id != review.shot_id:
                raise ValueError(f"Continuity review take does not belong to shot: {review.shot_id}")
            for element_id in review.compared_element_ids:
                if element_id not in elements_by_id:
                    raise ValueError(f"Continuity review references missing element: {element_id}")
            for reference_id in review.compared_reference_ids:
                if reference_id not in references_by_id:
                    raise ValueError(f"Continuity review references missing visual reference: {reference_id}")
            for compared_take_id in review.compared_take_ids:
                if compared_take_id not in takes_by_id:
                    raise ValueError(f"Continuity review references missing comparison take: {compared_take_id}")
            for finding in review.findings:
                for element_id in finding.element_ids:
                    if element_id not in elements_by_id:
                        raise ValueError(f"Continuity finding references missing element: {element_id}")
                for reference_id in finding.reference_ids:
                    if reference_id not in references_by_id:
                        raise ValueError(f"Continuity finding references missing visual reference: {reference_id}")
                for compared_take_id in finding.compared_take_ids:
                    if compared_take_id not in takes_by_id:
                        raise ValueError(f"Continuity finding references missing comparison take: {compared_take_id}")

        style_element_id = self.visual_bible.style_element_id
        if style_element_id:
            style = elements_by_id.get(style_element_id)
            if style is None:
                raise ValueError(f"Visual bible references missing style: {style_element_id}")
            if style.element_type != ProductionElementType.STYLE:
                raise ValueError(f"Visual bible target is not a style: {style_element_id}")

        return self


class ProductionStudioVideoTakeGenerationRequest(BaseModel):
    """Generate one motion take from an approved project-owned image take."""
    model_config = ConfigDict(extra="forbid")

    source_take_id: str
    selection: Dict[str, Any] = Field(default_factory=dict)
    prompt: str = Field(default="", max_length=6000)
    negative_prompt: str = Field(default="", max_length=6000)
    steps: int = Field(default=20, ge=12, le=40)
    conditioning_strength: float = Field(default=1.0, ge=0.5, le=1.0)
    seed: Optional[int] = Field(default=None, ge=0, le=4294967295)
    confirm_imported_source_rights: bool = False

    @field_validator("source_take_id", mode="before")
    @classmethod
    def validate_source_take_id(cls, value):
        return validate_production_id(value)


class ProductionStudioContinuityReviewRequest(BaseModel):
    """Prepare traceable continuity evidence for one approved visual take."""
    model_config = ConfigDict(extra="forbid")

    take_id: Optional[str] = None
    scorer_id: str = Field(default="reference-evidence-v1", min_length=1, max_length=160)

    @field_validator("take_id", mode="before")
    @classmethod
    def validate_take_id(cls, value):
        if value in (None, ""):
            return None
        return validate_production_id(value)

    @field_validator("scorer_id", mode="before")
    @classmethod
    def validate_scorer_id(cls, value):
        return validate_production_id(value or "reference-evidence-v1")


class ProductionStudioContinuityDecisionRequest(BaseModel):
    """Record the editor's authoritative continuity decision."""
    model_config = ConfigDict(extra="forbid")

    status: ContinuityStatus
    reviewer_decision: str = Field(default="", max_length=1000)


class ProductionStudioStateUpdateRequest(BaseModel):
    """Replace the versioned production state for one timeline project."""
    production_studio: ProductionStudioState


class ProductionStudioStateResponse(BaseResponse):
    """Project-scoped production studio state response."""
    production_studio: ProductionStudioState


class SfxAssetInfo(BaseModel):
    """Generated or imported sound-design asset metadata."""
    filename: str
    category: TimelineMediaType = TimelineMediaType.SFX
    prompt: Optional[str] = None
    model_prompt: Optional[str] = None
    duration: float = Field(default=0.0, ge=0.0)
    size_bytes: int = Field(default=0, ge=0)
    locked: bool = False
    take_index: Optional[int] = None
    engine: Optional[str] = None
    generation_steps: Optional[int] = None
    candidate_count: Optional[int] = None
    quality_score: Optional[float] = None
    quality_warning: Optional[str] = None
    generation_provenance: Dict[str, Any] = Field(default_factory=dict)
    created_at: Optional[str] = None
    url: Optional[str] = None


class SfxGenerateRequest(BaseModel):
    """Request to generate auditionable SFX, ambience, or music takes."""
    prompt: str
    category: TimelineMediaType = TimelineMediaType.SFX
    duration: float = Field(default=1.5, ge=0.1, le=30.0)
    take_count: int = Field(default=3, ge=1, le=6)
    output_name: Optional[str] = None
    keep_model_loaded: bool = False

    @field_validator('prompt')
    def validate_prompt(cls, v):
        cleaned = " ".join(str(v or "").split()).strip()
        if not cleaned:
            raise ValueError('Prompt cannot be empty')
        if len(cleaned) > 500:
            raise ValueError('Prompt too long (max 500 characters)')
        return cleaned


class SfxGenerateResponse(BaseResponse):
    """Response for sound-design generation."""
    assets: List[SfxAssetInfo] = Field(default_factory=list)
    status: Optional[Dict[str, Any]] = None
    generation_provenance: Any = None


class SfxBatchGenerateRequest(BaseModel):
    """Request to generate multiple sound-design cues as one model-warm batch."""
    items: List[SfxGenerateRequest] = Field(default_factory=list, min_length=1, max_length=200)
    keep_model_loaded: bool = False


class SfxAssetListResponse(BaseResponse):
    """Response for listing sound-design assets."""
    assets: List[SfxAssetInfo] = Field(default_factory=list)


class TimelineTake(BaseModel):
    """Durable generated-audio provenance for one timeline segment take."""
    take_id: str
    audio_filename: str
    created_at: str
    duration: float = Field(default=0.0, ge=0.0)
    engine: str = "IndexTTS2"
    engine_id: str = ""
    model_id: str = ""
    generation_time_seconds: Optional[float] = Field(default=None, ge=0.0)
    production_language: str = "en"
    voice_filename: str = ""
    visible_text: str = ""
    spoken_text: str = ""
    pronunciation_enabled: bool = True
    pronunciation_matches: List[Dict[str, Any]] = Field(default_factory=list)
    emotion_controls: Dict[str, Any] = Field(default_factory=dict)
    performance_direction: Dict[str, Any] = Field(default_factory=dict)
    generation_settings: Dict[str, Any] = Field(default_factory=dict)
    generation_provenance: Dict[str, Any] = Field(default_factory=dict)
    seed: Optional[int] = Field(default=None, ge=0, le=4294967295)
    locked: bool = False
    rejected: bool = False
    rejected_at: Optional[str] = None
    quality_report: Optional[Dict[str, Any]] = None
    quality_score: Optional[float] = None
    quality_verdict: Optional[str] = None
    quality_recommendations: List[str] = Field(default_factory=list)
    retry_recommended: Optional[bool] = None


class TimelineSegment(BaseModel):
    """Single segment in a timeline track."""
    segment_id: str
    text: str
    speaker_filename: str
    segment_type: TimelineMediaType = TimelineMediaType.DIALOGUE
    start_time: float  # Position in timeline (seconds)
    duration: float  # Duration of segment (seconds)
    source_offset: float = Field(default=0.0, ge=0.0)  # Offset into the source audio (seconds)
    volume: float = Field(default=1.0, ge=0.0, le=2.0)  # Per-segment playback multiplier
    audio_filename: Optional[str] = None  # Generated audio file
    active_take_id: Optional[str] = None
    takes: List[TimelineTake] = Field(default_factory=list, max_length=500)
    asset_filename: Optional[str] = None  # Non-dialogue reusable asset file
    asset_category: Optional[TimelineMediaType] = None
    sfx_prompt: Optional[str] = None
    take_index: Optional[int] = None
    visual_filename: Optional[str] = None
    visual_placeholder: bool = False
    visual_media_type: VisualMediaType = VisualMediaType.IMAGE
    visual_motion: VisualMotionPreset = VisualMotionPreset.STATIC
    visual_fit: VisualFitMode = VisualFitMode.COVER
    visual_scale: float = Field(default=1.0, ge=1.0, le=3.0)
    visual_position_x: float = Field(default=0.5, ge=0.0, le=1.0)
    visual_position_y: float = Field(default=0.5, ge=0.0, le=1.0)
    visual_transition: VisualTransitionPreset = VisualTransitionPreset.CROSSFADE
    visual_fade_seconds: float = Field(default=0.35, ge=0.0, le=2.0)
    visual_provenance: Dict[str, Any] = Field(default_factory=dict)
    text_overlay_position: TextOverlayPosition = TextOverlayPosition.BOTTOM
    text_overlay_alignment: TextOverlayAlignment = TextOverlayAlignment.CENTER
    text_overlay_font_size: int = Field(default=48, ge=16, le=160)
    text_overlay_text_color: str = Field(default="#FFFFFF", pattern=r"^#[0-9A-Fa-f]{6}$")
    text_overlay_background_color: str = Field(default="#000000", pattern=r"^#[0-9A-Fa-f]{6}$")
    text_overlay_background_opacity: float = Field(default=0.65, ge=0.0, le=1.0)
    text_overlay_source_segment_id: Optional[str] = None
    locked: bool = False  # Protect approved takes from bulk regeneration
    script_canvas_chapter_id: Optional[str] = None
    script_canvas_scene_id: Optional[str] = None
    script_canvas_line_id: Optional[str] = None
    script_canvas_chapter_title: Optional[str] = None
    script_canvas_scene_title: Optional[str] = None
    script_canvas_chapter_index: Optional[int] = None
    script_canvas_scene_index: Optional[int] = None
    script_canvas_line_index: Optional[int] = None
    script_canvas_marker_index: Optional[int] = None
    script_canvas_marker_char_index: Optional[int] = None
    script_canvas_marker_word_index: Optional[int] = None
    script_canvas_marker_anchor_text: Optional[str] = None
    script_canvas_marker_kind: Optional[str] = None
    script_canvas_marker_duration_mode: Optional[str] = None
    pronunciation_enabled: bool = True
    spoken_text: Optional[str] = None
    pronunciation_matches: List[Dict[str, Any]] = Field(default_factory=list)
    emotion_control_method: EmotionControlMethod = EmotionControlMethod.FROM_SPEAKER
    emotion_reference_filename: Optional[str] = None
    emotion_weight: float = Field(default=1.0, ge=0.0, le=2.0)
    emotion_vectors: List[float] = Field(default=[], max_length=8)
    emotion_text: Optional[str] = None
    script_canvas_emotion_source: Optional[str] = None
    script_canvas_emotion_label: Optional[str] = None
    script_canvas_emotion_auto_detected: Optional[bool] = None
    performance_direction: Optional[PerformanceDirection] = None
    use_random_sampling: bool = False
    seed: Optional[int] = Field(default=None, ge=0, le=4294967295)
    quality_reported_filename: Optional[str] = None
    quality_score: Optional[float] = None
    quality_verdict: Optional[str] = None
    quality_recommendations: List[str] = Field(default_factory=list)
    quality_retry_recommended: Optional[bool] = None
    audio_health: Optional[Dict[str, Any]] = None
    judge_report: Optional[Dict[str, Any]] = None
    
    # Emotion timeline fields
    emotion_keyframes: List[EmotionKeyframe] = Field(default=[], description="Emotion keyframes for this segment")
    emotion_interpolation_type: EmotionInterpolationType = EmotionInterpolationType.LINEAR
    emotion_transition_duration: float = Field(default=0.5, ge=0.0, le=5.0, description="Default transition duration in seconds")
    emotion_timeline_enabled: bool = False
    
    # TTS generation parameters
    max_text_tokens_per_segment: int = Field(default=120, ge=1, le=500)
    do_sample: bool = True
    top_p: float = Field(default=0.8, ge=0.0, le=1.0)
    top_k: int = Field(default=30, ge=0)
    temperature: float = Field(default=0.8, ge=0.1, le=2.0)
    length_penalty: float = Field(default=0.0, ge=-5.0, le=5.0)
    num_beams: int = Field(default=3, ge=1, le=10)
    repetition_penalty: float = Field(default=10.0, ge=1.0, le=50.0)
    max_mel_tokens: int = Field(default=1500, ge=100, le=5000)
    
    @field_validator('text')
    def validate_text(cls, v):
        if not v or not v.strip():
            raise ValueError('Text cannot be empty')
        if len(v) > 10000:
            raise ValueError('Text too long (max 10000 characters)')
        return v.strip()
    
    @field_validator('start_time', 'duration')
    def validate_time(cls, v):
        if v < 0:
            raise ValueError('Time values must be non-negative')
        return v

    @field_validator('emotion_vectors')
    def validate_emotion_vectors(cls, v):
        return validate_indextts2_emotion_vectors(v)
    
    @field_validator('emotion_keyframes')
    def validate_emotion_keyframes(cls, v):
        # Sort keyframes by timestamp
        if v:
            v.sort(key=lambda x: x.timestamp)
        return v


class TimelineTrack(BaseModel):
    """Single track in a timeline project."""
    track_id: str
    track_name: str
    track_type: TimelineMediaType = TimelineMediaType.DIALOGUE
    speaker_filename: str = ""  # Default speaker for dialogue tracks
    segments: List[TimelineSegment] = []
    volume: float = Field(default=1.0, ge=0.0, le=2.0)
    muted: bool = False
    solo: bool = False
    
    @field_validator('track_name')
    def validate_track_name(cls, v):
        if not v or not v.strip():
            raise ValueError('Track name cannot be empty')
        return v.strip()


class TimelineProject(BaseModel):
    """Complete timeline project with multiple tracks."""
    project_id: str
    project_name: str
    description: Optional[str] = None
    conversation_id: Optional[str] = None  # Link to conversation if created from one
    tracks: List[TimelineTrack] = []
    total_duration: float = 0.0  # Total timeline duration in seconds
    sample_rate: int = 22050  # Audio sample rate
    production_language: str = Field(default="en", max_length=32)
    dialogue_engine_selection: DialogueEngineSelection = Field(default_factory=DialogueEngineSelection)
    pronunciation_entries: List[PronunciationEntry] = Field(default_factory=list, max_length=500)
    performance_direction: Optional[PerformanceDirection] = None
    scene_performance_directions: Dict[str, PerformanceDirection] = Field(default_factory=dict)
    production_studio: ProductionStudioState = Field(default_factory=ProductionStudioState)
    created_at: Optional[str] = None
    updated_at: Optional[str] = None
    
    @field_validator('project_name')
    def validate_project_name(cls, v):
        if not v or not v.strip():
            raise ValueError('Project name cannot be empty')
        return v.strip()

    @field_validator('production_language', mode='before')
    def validate_project_production_language(cls, value):
        return require_supported_production_language(value)


class TimelineProjectRequest(BaseModel):
    """Request to create a new timeline project."""
    project_name: str
    description: Optional[str] = None
    conversation_id: Optional[str] = None
    production_language: str = Field(default="en", max_length=32)
    dialogue_engine_selection: DialogueEngineSelection = Field(default_factory=DialogueEngineSelection)
    pronunciation_entries: List[PronunciationEntry] = Field(default_factory=list, max_length=500)
    performance_direction: Optional[PerformanceDirection] = None
    scene_performance_directions: Dict[str, PerformanceDirection] = Field(default_factory=dict)
    production_studio: ProductionStudioState = Field(default_factory=ProductionStudioState)

    @field_validator('production_language', mode='before')
    def validate_request_production_language(cls, value):
        return require_supported_production_language(value)


class TimelineProjectResponse(BaseResponse):
    """Response for timeline project creation/retrieval."""
    project: TimelineProject


class TimelineProjectRestoreRequest(BaseModel):
    """Request to restore a complete timeline project snapshot."""
    project: TimelineProject


class TimelineTrackRequest(BaseModel):
    """Request to add a track to a timeline project."""
    track_name: str
    speaker_filename: Optional[str] = None
    track_type: TimelineMediaType = TimelineMediaType.DIALOGUE


class TimelineTrackResponse(BaseResponse):
    """Response for track creation/retrieval."""
    track: TimelineTrack


class TimelineTrackVolumeRequest(BaseModel):
    """Request to update a track's playback level."""
    volume: float = Field(default=1.0, ge=0.0, le=2.0)


class TimelineTrackReorderRequest(BaseModel):
    """Move one timeline lane up or down in the authoritative track order."""
    direction: str = Field(pattern="^(up|down)$")


class TimelineRippleShiftRequest(BaseModel):
    """Shift every project clip ordered after one anchor clip."""
    anchor_track_id: str
    anchor_segment_id: str
    delta_seconds: float = Field(ge=-3600.0, le=3600.0)


class TimelineSegmentRequest(BaseModel):
    """Request to add a segment to a timeline track."""
    track_id: str
    text: str
    segment_type: TimelineMediaType = TimelineMediaType.DIALOGUE
    start_time: float
    duration: float
    volume: float = Field(default=1.0, ge=0.0, le=2.0)
    audio_filename: Optional[str] = None
    asset_filename: Optional[str] = None
    asset_category: Optional[TimelineMediaType] = None
    sfx_prompt: Optional[str] = None
    take_index: Optional[int] = None
    visual_filename: Optional[str] = None
    visual_placeholder: bool = False
    visual_media_type: VisualMediaType = VisualMediaType.IMAGE
    visual_motion: VisualMotionPreset = VisualMotionPreset.STATIC
    visual_fit: VisualFitMode = VisualFitMode.COVER
    visual_scale: float = Field(default=1.0, ge=1.0, le=3.0)
    visual_position_x: float = Field(default=0.5, ge=0.0, le=1.0)
    visual_position_y: float = Field(default=0.5, ge=0.0, le=1.0)
    visual_transition: VisualTransitionPreset = VisualTransitionPreset.CROSSFADE
    visual_fade_seconds: float = Field(default=0.35, ge=0.0, le=2.0)
    visual_provenance: Dict[str, Any] = Field(default_factory=dict)
    text_overlay_position: TextOverlayPosition = TextOverlayPosition.BOTTOM
    text_overlay_alignment: TextOverlayAlignment = TextOverlayAlignment.CENTER
    text_overlay_font_size: int = Field(default=48, ge=16, le=160)
    text_overlay_text_color: str = Field(default="#FFFFFF", pattern=r"^#[0-9A-Fa-f]{6}$")
    text_overlay_background_color: str = Field(default="#000000", pattern=r"^#[0-9A-Fa-f]{6}$")
    text_overlay_background_opacity: float = Field(default=0.65, ge=0.0, le=1.0)
    text_overlay_source_segment_id: Optional[str] = None
    emotion_control_method: EmotionControlMethod = EmotionControlMethod.FROM_SPEAKER
    emotion_reference_filename: Optional[str] = None
    emotion_weight: float = Field(default=1.0, ge=0.0, le=2.0)
    emotion_vectors: List[float] = Field(default=[], max_length=8)
    emotion_text: Optional[str] = None
    script_canvas_emotion_source: Optional[str] = None
    script_canvas_emotion_label: Optional[str] = None
    script_canvas_emotion_auto_detected: Optional[bool] = None
    performance_direction: Optional[PerformanceDirection] = None
    use_random_sampling: bool = False
    locked: bool = False
    script_canvas_chapter_id: Optional[str] = None
    script_canvas_scene_id: Optional[str] = None
    script_canvas_line_id: Optional[str] = None
    script_canvas_chapter_title: Optional[str] = None
    script_canvas_scene_title: Optional[str] = None
    script_canvas_chapter_index: Optional[int] = None
    script_canvas_scene_index: Optional[int] = None
    script_canvas_line_index: Optional[int] = None
    script_canvas_marker_index: Optional[int] = None
    script_canvas_marker_char_index: Optional[int] = None
    script_canvas_marker_word_index: Optional[int] = None
    script_canvas_marker_anchor_text: Optional[str] = None
    script_canvas_marker_kind: Optional[str] = None
    script_canvas_marker_duration_mode: Optional[str] = None
    
    # TTS generation parameters
    max_text_tokens_per_segment: int = Field(default=120, ge=1, le=500)
    do_sample: bool = True
    top_p: float = Field(default=0.8, ge=0.0, le=1.0)
    top_k: int = Field(default=30, ge=0)
    temperature: float = Field(default=0.8, ge=0.1, le=2.0)
    length_penalty: float = Field(default=0.0, ge=-5.0, le=5.0)
    num_beams: int = Field(default=3, ge=1, le=10)
    repetition_penalty: float = Field(default=10.0, ge=1.0, le=50.0)
    max_mel_tokens: int = Field(default=1500, ge=100, le=5000)

    @field_validator('emotion_vectors')
    def validate_emotion_vectors(cls, v):
        return validate_indextts2_emotion_vectors(v)


class TimelineSegmentResponse(BaseResponse):
    """Response for segment creation/retrieval."""
    segment: TimelineSegment


class TimelineSegmentGenerationRequest(BaseModel):
    """Optional one-shot overrides for a durable timeline take generation."""

    dialogue_engine_selection: Optional[DialogueEngineSelection] = None
    seed: Optional[int] = Field(default=None, ge=0, le=4294967295)


class TimelineTakeRejectRequest(BaseModel):
    """Reject or restore one durable timeline take."""
    rejected: bool = True


class TimelineTakeLockRequest(BaseModel):
    """Lock or unlock one durable timeline take."""
    locked: bool = True


class TimelineTakeQualityRequest(BaseModel):
    """Persist judge evidence against the exact take that was evaluated."""
    audio_filename: str
    quality_report: Dict[str, Any] = Field(default_factory=dict)
    quality_score: Optional[float] = None
    quality_verdict: Optional[str] = None
    quality_recommendations: List[str] = Field(default_factory=list, max_length=100)
    retry_recommended: Optional[bool] = None

    @field_validator('audio_filename')
    def validate_audio_filename(cls, value):
        cleaned = str(value or '').strip()
        if not cleaned:
            raise ValueError('Audio filename is required')
        if len(cleaned) > 255:
            raise ValueError('Audio filename is too long')
        return cleaned


class TimelinePerformanceDirectionUpdateRequest(BaseModel):
    """Update one project, scene, or line performance-direction scope."""
    scope: str = Field(pattern="^(project|scene|line)$")
    direction: PerformanceDirection
    scene_id: Optional[str] = None
    track_id: Optional[str] = None
    segment_id: Optional[str] = None

    @model_validator(mode='after')
    def validate_performance_scope(self):
        if self.scope == 'scene' and not str(self.scene_id or '').strip():
            raise ValueError('scene_id is required for scene performance direction')
        if self.scope == 'line' and (
            not str(self.track_id or '').strip() or not str(self.segment_id or '').strip()
        ):
            raise ValueError('track_id and segment_id are required for line performance direction')
        return self


class TimelineSegmentUpdateRequest(BaseModel):
    """Request to update segment timing."""
    start_time: float = Field(ge=0.0)
    duration: float = Field(gt=0.0)
    source_offset: Optional[float] = Field(default=None, ge=0.0)


class TimelineTrackSegmentTimingRequest(BaseModel):
    """Single segment timing update for a bulk track resequence."""
    segment_id: str
    start_time: float = Field(ge=0.0)


class TimelineTrackBulkTimingRequest(BaseModel):
    """Atomic timing update for all segments on a track."""
    segments: List[TimelineTrackSegmentTimingRequest] = Field(default_factory=list)

    @field_validator('segments')
    def validate_segments(cls, v):
        if not v:
            raise ValueError('At least one segment timing update is required')
        return v


class TimelineSoundCueAlignmentRequest(BaseModel):
    """Request to align SFX, ambience, and music markers to generated dialogue audio."""
    use_whisper: bool = True
    fallback_to_ratio: bool = True


class TimelineCaptionGenerationRequest(BaseModel):
    """Create timed caption clips from the current active dialogue arrangement."""
    replace_generated: bool = True


class TimelineSegmentSplitRequest(BaseModel):
    """Request to split a timeline segment into two pieces."""
    split_offset: float = Field(..., gt=0.0, description="Seconds from the segment start where the split should happen")
    first_text: Optional[str] = None
    second_text: Optional[str] = None

    @field_validator('first_text', 'second_text')
    def validate_split_text(cls, v):
        if v is None:
            return v
        cleaned = v.strip()
        return cleaned or None


class TimelineSegmentSplitResponse(BaseResponse):
    """Response for a segment split operation."""
    updated_segment: TimelineSegment
    new_segment: TimelineSegment


class TimelineSegmentDuplicateRequest(BaseModel):
    """Request to duplicate one timeline segment without regenerating its media."""

    start_time: Optional[float] = Field(default=None, ge=0.0)
    ripple_dialogue: bool = True


class TimelineSegmentDuplicateResponse(BaseResponse):
    """Response for an atomic timeline segment duplication."""

    segment: TimelineSegment
    ripple_shifted_segment_count: int = Field(default=0, ge=0)
    ripple_shift_seconds: float = Field(default=0.0, ge=0.0)


class TimelineExportRequest(BaseModel):
    """Request to export timeline as audio."""
    project_id: str
    output_filename: str
    format: str = Field(default="wav", pattern="^(wav|mp3|ogg|flac)$")
    output_bitrate_kbps: int = Field(default=192, ge=64, le=320)
    sample_rate: int = Field(default=22050, ge=16000, le=48000)
    bit_depth: int = Field(default=16)
    channels: int = Field(default=1, ge=1, le=2)
    duck_overlaps: bool = True
    duck_amount_db: float = Field(default=6.0, ge=0.0, le=24.0)
    duck_fade_ms: int = Field(default=120, ge=0, le=2000)
    normalize_segments: bool = True
    target_level_dbfs: float = Field(default=-19.0, ge=-40.0, le=-3.0)
    peak_limit_dbfs: float = Field(default=-1.0, ge=-12.0, le=0.0)
    normalize_final_mix: bool = True
    trim_leading_silence: bool = True
    trim_trailing_silence: bool = True
    trim_silence_threshold_dbfs: float = Field(default=-42.0, ge=-70.0, le=-12.0)
    trim_min_silence_len_ms: int = Field(default=120, ge=20, le=2000)
    fade_in_ms: int = Field(default=0, ge=0, le=4000)
    fade_out_ms: int = Field(default=60, ge=0, le=4000)
    
    @field_validator('output_filename')
    def validate_output_filename(cls, v):
        if not v or not v.strip():
            raise ValueError('Output filename cannot be empty')
        return v.strip()

    @field_validator('bit_depth')
    def validate_bit_depth(cls, v):
        if int(v) not in {16, 24}:
            raise ValueError('Bit depth must be 16 or 24')
        return int(v)


class TimelineExportResponse(BaseResponse):
    """Response for timeline export."""
    output_filename: str
    output_path: str
    file_size: int
    duration: float
    export_time_seconds: Optional[float] = None


class TimelineVideoExportRequest(BaseModel):
    """Render visual timeline clips and the authoritative audio mix as MP4."""
    output_filename: str = "draft-to-take-video.mp4"
    width: int = Field(default=1920, ge=640, le=3840)
    height: int = Field(default=1080, ge=360, le=2160)
    fps: int = Field(default=30, ge=24, le=60)
    background_color: str = Field(default="#0b1020", pattern=r"^#[0-9A-Fa-f]{6}$")

    @field_validator('output_filename')
    def validate_video_output_filename(cls, value):
        cleaned = str(value or "").strip()
        if not cleaned:
            raise ValueError('Video output filename cannot be empty')
        return cleaned


class TimelineVideoExportResponse(BaseResponse):
    """Completed MP4 timeline export."""
    output_filename: str
    output_path: str
    file_size: int = Field(default=0, ge=0)
    duration: float = Field(default=0.0, ge=0.0)
    visual_clip_count: int = Field(default=0, ge=0)
    export_time_seconds: float = Field(default=0.0, ge=0.0)


class TimelineExportPackageRequest(BaseModel):
    """Request a preflighted professional timeline export package."""
    project_id: str
    package_name: str = Field(default="draft-to-take-export", min_length=1, max_length=120)
    audio_format: str = Field(default="wav", pattern="^(wav|mp3|ogg|flac)$")
    output_bitrate_kbps: int = Field(default=192, ge=64, le=320)
    sample_rate: int = Field(default=48000, ge=16000, le=48000)
    bit_depth: int = Field(default=24)
    channels: int = Field(default=2, ge=1, le=2)
    include_full_mix: bool = True
    include_dialogue_stem: bool = True
    include_sfx_stem: bool = True
    include_ambience_stem: bool = True
    include_music_stem: bool = True
    include_chapter_exports: bool = True
    include_scene_exports: bool = True
    include_take_sheet: bool = True
    include_cue_sheet: bool = True
    include_transcript: bool = True
    include_project_manifest: bool = True
    duck_overlaps: bool = True
    duck_amount_db: float = Field(default=6.0, ge=0.0, le=24.0)
    duck_fade_ms: int = Field(default=120, ge=0, le=2000)
    normalize_segments: bool = True
    target_level_dbfs: float = Field(default=-19.0, ge=-40.0, le=-3.0)
    peak_limit_dbfs: float = Field(default=-1.0, ge=-12.0, le=0.0)
    normalize_final_mix: bool = True
    trim_leading_silence: bool = True
    trim_trailing_silence: bool = True
    trim_silence_threshold_dbfs: float = Field(default=-42.0, ge=-70.0, le=-12.0)
    trim_min_silence_len_ms: int = Field(default=120, ge=20, le=2000)
    fade_in_ms: int = Field(default=0, ge=0, le=4000)
    fade_out_ms: int = Field(default=60, ge=0, le=4000)

    @field_validator('package_name')
    def validate_package_name(cls, value):
        cleaned = str(value or '').strip()
        if not cleaned:
            raise ValueError('Package name cannot be empty')
        return cleaned

    @field_validator('bit_depth')
    def validate_package_bit_depth(cls, value):
        if int(value) not in {16, 24}:
            raise ValueError('Bit depth must be 16 or 24')
        return int(value)

    @model_validator(mode='after')
    def validate_package_outputs(self):
        audio_outputs = (
            self.include_full_mix,
            self.include_dialogue_stem,
            self.include_sfx_stem,
            self.include_ambience_stem,
            self.include_music_stem,
            self.include_chapter_exports,
            self.include_scene_exports,
        )
        report_outputs = (
            self.include_take_sheet,
            self.include_cue_sheet,
            self.include_transcript,
            self.include_project_manifest,
        )
        if not any(audio_outputs) and not any(report_outputs):
            raise ValueError('Select at least one package output')
        return self


class TimelineWaveformResponse(BaseResponse):
    """Waveform preview payload for a generated timeline segment."""
    project_id: str
    track_id: str
    segment_id: str
    audio_filename: str
    duration_ms: int
    bar_count: int
    peaks: List[float]


class ScriptAssistantSettingsRequest(BaseModel):
    """Persisted provider settings for the script assistant."""
    provider_id: str = Field(default="draft-local-qwen")
    base_url: str = Field(default="http://script-llm:8030/v1")
    model: str = Field(default="")
    api_key: Optional[str] = None
    clear_api_key: bool = False
    temperature: float = Field(default=0.7, ge=0.0, le=2.0)
    max_completion_tokens: int = Field(default=900, ge=128, le=4000)
    request_timeout_seconds: int = Field(default=60, ge=5, le=300)
    local_auto_load_model: bool = True
    local_unload_after_request: bool = True
    local_context_window: int = Field(default=10000, ge=1024, le=131072)
    script_canvas_auto_detect_emotions: bool = True
    script_canvas_ai_thread_enabled: bool = False

    @field_validator("provider_id", "base_url", "model", mode="before")
    def strip_text_fields(cls, v):
        if v is None:
            return ""
        return str(v).strip()


class ScriptAssistantLocalModelActionRequest(BaseModel):
    """Managed local script model request."""
    provider_id: str = Field(default="draft-local-qwen")
    base_url: str = Field(default="http://script-llm:8030/v1")
    model: str = Field(default="")
    api_key: Optional[str] = None
    request_timeout_seconds: int = Field(default=60, ge=5, le=300)
    local_context_window: int = Field(default=10000, ge=1024, le=131072)
    instance_id: str = Field(default="")

    @field_validator("provider_id", "base_url", "model", "instance_id", mode="before")
    def strip_local_model_fields(cls, v):
        if v is None:
            return ""
        return str(v).strip()


class ScriptAssistantProviderSelection(BaseModel):
    """Credential-free provider/model selection saved with a project."""
    provider_id: str = Field(default="draft-local-qwen")
    base_url: str = Field(default="")
    model: str = Field(default="")

    @field_validator("provider_id", "base_url", "model", mode="before")
    def strip_provider_selection_fields(cls, v):
        if v is None:
            return ""
        return str(v).strip()


class ScriptAssistantGenerateRequest(BaseModel):
    """Request to draft or extend a script in the canvas."""
    user_prompt: str
    current_script: str = Field(default="")
    use_case: str = Field(default="podcast")
    tone: str = Field(default="")
    target_length: str = Field(default="")
    cast: List[str] = Field(default_factory=list)
    available_cast: List[str] = Field(default_factory=list)
    blocked_cast: List[str] = Field(default_factory=list)
    allow_invented_labels: bool = False
    always_include_narrator: bool = True
    current_chapter_title: str = Field(default="")
    current_scene_title: str = Field(default="")
    story_outline: str = Field(default="")
    scene_position: str = Field(default="")
    upcoming_scene_targets: List[str] = Field(default_factory=list)
    character_profiles: List[Dict[str, Any]] = Field(default_factory=list)
    chat_history: List[Dict[str, str]] = Field(default_factory=list)
    provider_selection: Optional[ScriptAssistantProviderSelection] = None

    @field_validator("user_prompt")
    def validate_user_prompt(cls, v):
        cleaned = str(v or "").strip()
        if not cleaned:
            raise ValueError("user_prompt cannot be empty")
        return cleaned

    @field_validator(
        "current_script",
        "use_case",
        "tone",
        "target_length",
        "current_chapter_title",
        "current_scene_title",
        "story_outline",
        "scene_position",
        mode="before",
    )
    def normalize_text_inputs(cls, v):
        if v is None:
            return ""
        return str(v).strip()


class ScriptAssistantOutlineRequest(BaseModel):
    """Request to plan a Script Canvas episode as chapters and scenes."""
    user_prompt: str
    current_script: str = Field(default="")
    use_case: str = Field(default="podcast")
    tone: str = Field(default="")
    target_length: str = Field(default="")
    cast: List[str] = Field(default_factory=list)
    available_cast: List[str] = Field(default_factory=list)
    blocked_cast: List[str] = Field(default_factory=list)
    allow_invented_labels: bool = False
    always_include_narrator: bool = True
    chapter_count: Optional[int] = Field(default=None, ge=1, le=20)
    scenes_per_chapter: Optional[int] = Field(default=None, ge=1, le=20)
    narrator_scene_setter: bool = True
    character_profiles: List[Dict[str, Any]] = Field(default_factory=list)
    chat_history: List[Dict[str, str]] = Field(default_factory=list)
    provider_selection: Optional[ScriptAssistantProviderSelection] = None

    @field_validator("user_prompt")
    def validate_outline_user_prompt(cls, v):
        cleaned = str(v or "").strip()
        if not cleaned:
            raise ValueError("user_prompt cannot be empty")
        return cleaned

    @field_validator("current_script", "use_case", "tone", "target_length", mode="before")
    def normalize_outline_text_inputs(cls, v):
        if v is None:
            return ""
        return str(v).strip()


class ScriptAssistantClarifyRequest(BaseModel):
    """Request one structured multiple-choice question for building a script brief."""
    user_prompt: str
    current_brief: Dict[str, Any] = Field(default_factory=dict)
    current_script: str = Field(default="")
    cast: List[str] = Field(default_factory=list)
    available_cast: List[str] = Field(default_factory=list)
    character_profiles: List[Dict[str, Any]] = Field(default_factory=list)
    chat_history: List[Dict[str, str]] = Field(default_factory=list)
    provider_selection: Optional[ScriptAssistantProviderSelection] = None

    @field_validator("user_prompt")
    def validate_clarify_user_prompt(cls, v):
        cleaned = str(v or "").strip()
        if not cleaned:
            raise ValueError("user_prompt cannot be empty")
        return cleaned

    @field_validator("current_script", mode="before")
    def normalize_clarify_current_script(cls, v):
        return "" if v is None else str(v).strip()


class ScriptAssistantRewriteSelectionRequest(BaseModel):
    """Request to rewrite only the selected script region."""
    instruction: str
    script_text: str
    selection_text: str
    selection_start: int = Field(default=0, ge=0)
    selection_end: int = Field(default=0, ge=0)
    use_case: str = Field(default="podcast")
    tone: str = Field(default="")
    cast: List[str] = Field(default_factory=list)
    available_cast: List[str] = Field(default_factory=list)
    blocked_cast: List[str] = Field(default_factory=list)
    allow_invented_labels: bool = False
    always_include_narrator: bool = True
    current_chapter_title: str = Field(default="")
    current_scene_title: str = Field(default="")
    story_outline: str = Field(default="")
    scene_position: str = Field(default="")
    upcoming_scene_targets: List[str] = Field(default_factory=list)
    character_profiles: List[Dict[str, Any]] = Field(default_factory=list)
    chat_history: List[Dict[str, str]] = Field(default_factory=list)
    preserve_speaker_labels: bool = True
    provider_selection: Optional[ScriptAssistantProviderSelection] = None

    @field_validator("instruction")
    def validate_instruction(cls, v):
        cleaned = str(v or "").strip()
        if not cleaned:
            raise ValueError("instruction cannot be empty")
        return cleaned

    @field_validator("script_text")
    def validate_script_text(cls, v):
        raw = "" if v is None else str(v)
        if not raw.strip():
            raise ValueError("script_text cannot be empty")
        return raw

    @field_validator("selection_text")
    def validate_selection_text(cls, v):
        raw = "" if v is None else str(v)
        if not raw.strip():
            raise ValueError("selection_text cannot be empty")
        return raw

    @field_validator("selection_end")
    def validate_selection_window(cls, v, info: ValidationInfo):
        selection_start = int(info.data.get("selection_start") or 0)
        if v <= selection_start:
            raise ValueError("selection_end must be greater than selection_start")
        script_text = info.data.get("script_text") or ""
        if script_text and v > len(script_text):
            raise ValueError("selection_end exceeds script length")
        return v


class ScriptAssistantSoundDesignRequest(BaseModel):
    """Request an LLM second pass that inserts SFX, ambience, and music cue markers into a script."""
    current_script: str
    user_prompt: str = Field(default="")
    use_case: str = Field(default="podcast")
    tone: str = Field(default="")
    target_length: str = Field(default="")
    cast: List[str] = Field(default_factory=list)
    available_cast: List[str] = Field(default_factory=list)
    current_chapter_title: str = Field(default="")
    current_scene_title: str = Field(default="")
    story_outline: str = Field(default="")
    scene_position: str = Field(default="")
    upcoming_scene_targets: List[str] = Field(default_factory=list)
    character_profiles: List[Dict[str, Any]] = Field(default_factory=list)
    chat_history: List[Dict[str, str]] = Field(default_factory=list)
    provider_selection: Optional[ScriptAssistantProviderSelection] = None

    @field_validator("current_script")
    def validate_sound_design_script(cls, v):
        raw = "" if v is None else str(v)
        if not raw.strip():
            raise ValueError("current_script cannot be empty")
        return raw

    @field_validator(
        "user_prompt",
        "use_case",
        "tone",
        "target_length",
        "current_chapter_title",
        "current_scene_title",
        "story_outline",
        "scene_position",
        mode="before",
    )
    def normalize_sound_design_text(cls, v):
        return "" if v is None else str(v).strip()


class ScriptAssistantEmotionLine(BaseModel):
    """Single Script Canvas line for Qwen-backed emotion vector classification."""
    speaker_label: str = Field(default="")
    text: str

    @field_validator("speaker_label", mode="before")
    def normalize_speaker_label(cls, v):
        return "" if v is None else str(v).strip()

    @field_validator("text")
    def validate_line_text(cls, v):
        cleaned = str(v or "").strip()
        if not cleaned:
            raise ValueError("line text cannot be empty")
        return cleaned


class ScriptAssistantEmotionDetectionRequest(BaseModel):
    """Request to classify Script Canvas line emotions with the script assistant LLM."""
    text: Optional[str] = None
    batch_texts: List[str] = Field(default_factory=list)
    lines: List[ScriptAssistantEmotionLine] = Field(default_factory=list)
    workflow_mode: str = Field(default="script")
    current_chapter_title: str = Field(default="")
    current_scene_title: str = Field(default="")
    provider_selection: Optional[ScriptAssistantProviderSelection] = None

    @model_validator(mode="before")
    def normalize_emotion_detection_payload(cls, values):
        values = dict(values or {})
        if values.get("batch_texts") is None and values.get("batchTexts") is not None:
            values["batch_texts"] = values.get("batchTexts")
        return values

    @field_validator("text", "workflow_mode", "current_chapter_title", "current_scene_title", mode="before")
    def normalize_optional_text(cls, v):
        return "" if v is None else str(v).strip()

    @field_validator("batch_texts", mode="before")
    def normalize_batch_texts(cls, v):
        if not v:
            return []
        return [str(item or "").strip() for item in v if str(item or "").strip()]

    @model_validator(mode="after")
    def require_detection_input(self):
        if self.lines or self.batch_texts or self.text:
            return self
        raise ValueError("Provide text, batch_texts, or lines for emotion detection")


import asyncio
import json
from pathlib import Path

import pytest
from pydantic import ValidationError as PydanticValidationError

from backend.api.language_capabilities import (
    LANGUAGE_VALIDATION_DIMENSIONS,
    PRODUCTION_LANGUAGE_ERROR,
    get_language_capability_snapshot,
    normalize_production_language,
    require_supported_production_language,
)
from backend.api.exceptions import ValidationError
from backend.api.models import (
    ConversationGenerationRequest,
    TTSGenerationRequest,
    TimelineProjectRequest,
)
from backend.api.routers.runtime import get_language_capabilities
from backend.api.services.timeline_service import TimelineService


REPO_ROOT = Path(__file__).resolve().parents[2]


def test_capability_snapshot_keeps_engine_roles_separate():
    snapshot = get_language_capability_snapshot()

    assert snapshot["production_dialogue"]["engine_id"] == "indextts2"
    assert snapshot["production_dialogue"]["supported_languages"] == [
        {
            "code": "en",
            "label": "English",
            "status": "supported",
            "production_ready": True,
        }
    ]
    assert snapshot["production_dialogue"]["unsupported_language_behavior"] == "blocked"
    assert snapshot["prepared_voice_design"]["engine_id"] == "omnivoice"
    assert snapshot["prepared_voice_design"]["expands_production_language_support"] is False
    assert snapshot["future_dubbing"]["enabled"] is False
    assert snapshot["future_dubbing"]["status"] == "research_only"
    assert snapshot["validation_matrix"]["dimensions"] == list(LANGUAGE_VALIDATION_DIMENSIONS)


def test_compliance_matrix_matches_runtime_contract():
    matrix = json.loads(
        (REPO_ROOT / "compliance" / "language-capability-matrix.json").read_text(
            encoding="utf-8"
        )
    )

    assert matrix["production_dialogue_engine"] == "indextts2"
    assert matrix["prepared_voice_designer"] == "omnivoice"
    assert [item["code"] for item in matrix["current_supported_languages"]] == ["en"]
    assert matrix["candidate_languages"] == []
    assert [item["id"] for item in matrix["required_dimensions"]] == list(
        LANGUAGE_VALIDATION_DIMENSIONS
    )


def test_language_capability_route_returns_snapshot_without_loading_models():
    response = asyncio.run(get_language_capabilities())
    assert response.success is True
    assert response.details["production_dialogue"]["engine_name"] == "IndexTTS2"
    assert response.details["future_dubbing"]["enabled"] is False


@pytest.mark.parametrize("value", ["en", "English", "EN_gb", "en-US"])
def test_english_aliases_normalize_to_one_production_language(value):
    assert normalize_production_language(value) == "en"
    assert require_supported_production_language(value) == "en"


@pytest.mark.parametrize("value", ["fr", "French", "es", "de-DE", "ja"])
def test_unsupported_languages_fail_with_product_boundary(value):
    with pytest.raises(ValueError, match="production dialogue currently supports English only") as error:
        require_supported_production_language(value)
    assert str(error.value) == PRODUCTION_LANGUAGE_ERROR


def test_all_production_request_models_reject_unsupported_languages():
    with pytest.raises(PydanticValidationError, match="English only through IndexTTS2"):
        TTSGenerationRequest(speaker_filename="voice.wav", text="Bonjour", production_language="fr")

    with pytest.raises(PydanticValidationError, match="English only through IndexTTS2"):
        ConversationGenerationRequest(
            script={"lines": [{"speaker_filename": "voice.wav", "text": "Bonjour"}]},
            production_language="fr",
        )

    with pytest.raises(PydanticValidationError, match="English only through IndexTTS2"):
        TimelineProjectRequest(project_name="French draft", production_language="fr")


def test_timeline_generation_blocks_unsupported_legacy_project_before_tts(tmp_path):
    service = TimelineService(tts_service=None)
    service.timeline_dir = tmp_path
    service.active_projects["project-1"] = {
        "project": {
            "project_id": "project-1",
            "project_name": "Unsupported language",
            "production_language": "fr",
            "tracks": [],
        }
    }

    with pytest.raises(ValidationError, match="OmniVoice creates prepared synthetic voices"):
        service.generate_segment_audio("project-1", "track-1", "segment-1")


def test_english_is_default_for_existing_request_contracts():
    tts_request = TTSGenerationRequest(speaker_filename="voice.wav", text="Hello")
    timeline_request = TimelineProjectRequest(project_name="English project")

    assert tts_request.production_language == "en"
    assert timeline_request.production_language == "en"

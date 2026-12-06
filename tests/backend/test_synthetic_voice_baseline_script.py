import argparse
import tempfile
from pathlib import Path
from unittest.mock import patch

from backend.api.models import SyntheticVoiceBaselineRequest
from backend.api.routers.characters import (
    _baseline_plan_details,
    _run_synthetic_voice_baseline_job,
)
from backend.scripts.generate_synthetic_voice_baseline import (
    build_combo_label,
    build_voice_prompt,
    iter_combos,
    planned_entry,
)
from backend.api.synthetic_voice_options import omnivoice_baseline_voice_count


def _args(**overrides):
    defaults = {
        "offset": 0,
        "limit": None,
        "only_gender": None,
        "only_age": None,
        "only_pitch": None,
        "only_style": None,
        "only_accent": None,
    }
    defaults.update(overrides)
    return argparse.Namespace(**defaults)


def test_full_ui_safe_synthetic_voice_matrix_has_480_combinations():
    assert len(iter_combos(_args())) == 480
    assert omnivoice_baseline_voice_count(takes_per_combo=3) == 1440


def test_synthetic_voice_baseline_prompt_skips_auto_style_and_accent():
    combo = {
        "gender": "male",
        "age": "young adult",
        "pitch": "very low pitch",
        "style": "",
        "accent": "",
    }

    assert build_combo_label(combo) == "Young Adult Male Very Low Pitch"
    assert build_voice_prompt(combo) == "male, young adult, very low pitch"
    assert planned_entry(1, combo)["filename"] == "young_adult_male_very_low_pitch.wav"


def test_synthetic_voice_baseline_names_multiple_takes_cleanly():
    combo = {
        "gender": "male",
        "age": "young adult",
        "pitch": "very low pitch",
        "style": "",
        "accent": "",
    }

    first = planned_entry(1, combo, take_number=1, takes_per_combo=3)
    second = planned_entry(1, combo, take_number=2, takes_per_combo=3)

    assert first["label"] == "Young Adult Male Very Low Pitch Take 01"
    assert first["base_label"] == "Young Adult Male Very Low Pitch"
    assert first["filename"] == "young_adult_male_very_low_pitch_take_01.wav"
    assert second["index"] == 2
    assert second["filename"] == "young_adult_male_very_low_pitch_take_02.wav"


def test_synthetic_voice_baseline_can_filter_to_one_combo():
    combos = iter_combos(
        _args(
            only_gender="female",
            only_age="teenager",
            only_pitch="high pitch",
            only_style="whisper",
            only_accent="british",
        )
    )

    assert combos == [
        {
            "gender": "female",
            "age": "teenager",
            "pitch": "high pitch",
            "style": "whisper",
            "accent": "british accent",
        }
    ]


def test_synthetic_voice_baseline_plan_supports_one_and_three_sets():
    one_set = _baseline_plan_details(SyntheticVoiceBaselineRequest(takes_per_combo=1))
    three_sets = _baseline_plan_details(SyntheticVoiceBaselineRequest(takes_per_combo=3, limit=2))

    assert one_set["total_selected"] == 480
    assert one_set["full_ui_voice_count"] == 480
    assert three_sets["selected_recipe_count"] == 2
    assert three_sets["total_selected"] == 6
    assert three_sets["full_ui_voice_count"] == 1440


def test_synthetic_voice_baseline_job_generates_multiple_takes_and_unloads():
    calls = []
    unloads = []

    class FakeSyntheticVoiceService:
        def synthesize_voice(self, payload):
            calls.append(payload)
            return {
                "filename": f"{payload['output_name']}.wav",
                "size_bytes": 10,
                "size_kb": 0.01,
                "sample_rate": 24000,
                "engine": "omnivoice",
                "model_id": "fake",
                "voice_prompt": payload["voice_prompt"],
                "sample_text": payload["sample_text"],
            }

        def unload_model(self):
            unloads.append(True)
            return {"model_loaded": False, "unloaded": True}

    with tempfile.TemporaryDirectory() as temp_dir:
        jobs = {}
        payload = SyntheticVoiceBaselineRequest(takes_per_combo=2, limit=1)
        with patch("backend.api.routers.characters.SyntheticVoiceService", FakeSyntheticVoiceService), patch(
            "backend.api.routers.characters.SPEAKERS_DIR",
            Path(temp_dir),
        ):
            _run_synthetic_voice_baseline_job("job-1", jobs, payload.model_dump())

    assert jobs["job-1"]["status"] == "completed"
    assert jobs["job-1"]["total_count"] == 2
    assert jobs["job-1"]["generated_count"] == 2
    assert unloads == [True]
    assert [call["output_name"] for call in calls] == [
        "teenager_male_very_low_pitch_take_01",
        "teenager_male_very_low_pitch_take_02",
    ]
    assert all(call["keep_model_loaded"] for call in calls)

from backend.scripts.dialogue_engine_benchmark import (
    BenchmarkCase,
    build_listening_review_html,
    blind_engine_labels,
    deterministic_seed,
    generation_payload,
    parse_nvidia_smi_csv,
    select_representative_speakers,
    selected_cases,
    summarize_gpu_samples,
    summarize_results,
)
from backend.scripts.finalize_dialogue_engine_gate import main as finalize_gate_main
from backend.scripts.finalize_dialogue_engine_gate import validate_listening_review


def _speaker(filename, gender, age, pitch, accent):
    return {
        "filename": filename,
        "voice_gender": gender,
        "voice_age": age,
        "voice_pitch": pitch,
        "voice_accent": accent,
        "voice_origin": "ai_synth",
    }


def test_profiles_cover_short_emotion_smoke_and_full_length_matrix():
    smoke = selected_cases("smoke")
    full = selected_cases("full")

    assert [case.emotion_intensity for case in smoke] == ["neutral", "subtle", "extreme"]
    assert {case.length_class for case in smoke} == {"short"}
    assert len(full) == 6
    assert {case.length_class for case in full} == {"short", "long"}
    assert {case.emotion_intensity for case in full} == {"neutral", "subtle", "extreme"}


def test_representative_speaker_selection_prefers_diverse_targets_and_take_one():
    speakers = [
        _speaker("middle_aged_male_low_pitch_british_accent_take_02.wav", "male", "middle aged", "low pitch", "british accent"),
        _speaker("middle_aged_male_low_pitch_british_accent_take_01.wav", "male", "middle aged", "low pitch", "british accent"),
        _speaker("young_adult_female_moderate_pitch_american_accent_take_01.wav", "female", "young adult", "moderate pitch", "american accent"),
        _speaker("elderly_female_high_pitch_australian_accent_take_01.wav", "female", "elderly", "high pitch", "australian accent"),
    ]

    selected = select_representative_speakers(speakers, 3)

    assert [item["filename"] for item in selected] == [
        "middle_aged_male_low_pitch_british_accent_take_01.wav",
        "young_adult_female_moderate_pitch_american_accent_take_01.wav",
        "elderly_female_high_pitch_australian_accent_take_01.wav",
    ]


def test_shared_seed_and_blind_labels_are_deterministic_across_engines():
    first = deterministic_seed("Voice.wav", "subtle-short")
    second = deterministic_seed("Voice.wav", "subtle-short")
    labels = blind_engine_labels("voice-01-subtle-short", ["indextts2", "cosyvoice3"])

    assert first == second
    assert 0 <= first <= 4294967295
    assert set(labels) == {"indextts2", "cosyvoice3"}
    assert set(labels.values()) == {"A", "B"}


def test_generation_payload_preserves_text_and_translatable_emotion_controls():
    case = BenchmarkCase(
        case_id="test",
        emotion_intensity="subtle",
        length_class="short",
        text="Do not change these words.",
        emotion_vectors=(0.0, 0.1, 0.0, 0.2, 0.0, 0.0, 0.0, 0.2),
        direction="Controlled concern.",
    )

    payload = generation_payload("Voice.wav", case, "cosyvoice3", 41)

    assert payload["text"] == case.text
    assert payload["emotion_vectors"] == list(case.emotion_vectors)
    assert payload["emotion_text"] == "Controlled concern."
    assert payload["dialogue_engine_selection"] == {"provider_id": "cosyvoice3"}
    assert payload["seed"] == 41


def test_nvidia_smi_parser_and_peak_summary_report_whole_gpu_delta():
    first = {"available": True, "gpus": parse_nvidia_smi_csv("0, RTX Test, 2000, 16000, 4")}
    peak = {"available": True, "gpus": parse_nvidia_smi_csv("0, RTX Test, 6200, 16000, 93")}

    summary = summarize_gpu_samples([first, peak])

    assert summary["available"] is True
    assert summary["gpus"][0]["peak_memory_used_mb"] == 6200
    assert summary["gpus"][0]["peak_memory_delta_mb"] == 4200
    assert summary["gpus"][0]["peak_utilization_percent"] == 93


def test_result_summary_keeps_automatic_scores_separate_from_human_emotion_review():
    results = [
        {
            "status": "success",
            "engine_id": "indextts2",
            "run_phase": "cold_start",
            "generation_time_seconds": 12.0,
            "api_generation_time_seconds": 11.0,
            "request_elapsed_seconds": 80.0,
            "audio_duration_seconds": 3.0,
            "gpu": {"gpus": [{"peak_memory_used_mb": 7000, "peak_memory_delta_mb": 3000}]},
            "quality": {"scores": {"speaker_similarity": 0.8, "overall": 0.75}, "verdict": "pass"},
        },
        {
            "status": "success",
            "engine_id": "indextts2",
            "run_phase": "warmed",
            "generation_time_seconds": 8.0,
            "api_generation_time_seconds": 7.5,
            "request_elapsed_seconds": 8.0,
            "audio_duration_seconds": 4.0,
            "gpu": {"gpus": [{"peak_memory_used_mb": 7200, "peak_memory_delta_mb": 200}]},
            "quality": {"scores": {"speaker_similarity": 0.7, "overall": 0.65}, "verdict": "review"},
        },
    ]

    summary = summarize_results(results, ["indextts2"])[0]

    assert summary["average_end_to_end_seconds"] == 44.0
    assert summary["cold_start_end_to_end_seconds"] == 80.0
    assert summary["average_warmed_end_to_end_seconds"] == 8.0
    assert summary["average_api_generation_seconds"] == 9.25
    assert summary["max_peak_vram_mb"] == 7200.0
    assert summary["max_peak_vram_delta_mb"] == 3000.0
    assert summary["gpu_memory_scope"] == "whole GPU; delta is relative to each request baseline"
    assert summary["average_voice_similarity"] == 0.75
    assert summary["quality_verdicts"] == {"pass": 1, "review": 1}
    assert summary["emotion_delivery"] == "pending blind human review"


def test_listening_review_html_is_blind_and_neutralizes_script_closing_text():
    html = build_listening_review_html(
        [
            {
                "pair_id": "voice-01-test",
                "speaker_filename": "voice.wav",
                "emotion_intensity": "subtle",
                "length_class": "short",
                "expected_direction": "Concerned </script> but controlled.",
                "authored_text": "Stay here.",
                "reference_audio": "references/voice.wav",
                "sample_a_audio": "audio/a.wav",
                "sample_b_audio": "audio/b.wav",
            }
        ]
    )

    assert "Blind dialogue engine listening review" in html
    assert "listening-review-completed.json" in html
    assert "Concerned <\\/script> but controlled." in html
    assert "indextts2" not in html.lower()
    assert "cosyvoice3" not in html.lower()


def test_single_engine_listening_review_only_requires_the_available_sample():
    html = build_listening_review_html(
        [
            {
                "pair_id": "voice-01-test",
                "speaker_filename": "voice.wav",
                "emotion_intensity": "subtle",
                "length_class": "short",
                "expected_direction": "Controlled concern.",
                "authored_text": "Stay here.",
                "reference_audio": "references/voice.wav",
                "sample_a_audio": "audio/a.wav",
                "sample_b_audio": "",
            }
        ]
    )

    assert "availableSamples(row)" in html
    assert "available.length === 1" in html
    assert "available.forEach(sample" in html


def test_gate_review_requires_complete_scores_and_two_usable_voices():
    rows = []
    listening_key = {}
    for index, speaker in enumerate(("voice-a.wav", "voice-b.wav"), start=1):
        pair_id = f"voice-{index:02d}-subtle-short"
        listening_key[pair_id] = {"A": "cosyvoice3"}
        rows.append(
            {
                "pair_id": pair_id,
                "speaker_filename": speaker,
                "sample_a_audio": f"audio/{pair_id}.wav",
                "sample_a_emotion_delivery_1_to_5": "4",
                "sample_a_identity_match_1_to_5": "3",
                "preferred_sample": "A",
                "notes": "",
            }
        )

    summary = validate_listening_review(rows, listening_key, engine_id="cosyvoice3")

    assert summary["pair_count"] == 2
    assert summary["usable_voice_count"] == 2
    assert summary["average_emotion_delivery"] == 4.0
    assert summary["average_identity_match"] == 3.0


def test_gate_review_requires_notes_for_a_weak_case():
    row = {
        "pair_id": "voice-01-extreme-short",
        "speaker_filename": "voice-a.wav",
        "sample_a_audio": "audio/a.wav",
        "sample_a_emotion_delivery_1_to_5": 2,
        "sample_a_identity_match_1_to_5": 4,
        "notes": "",
    }

    try:
        validate_listening_review(
            [row],
            {row["pair_id"]: {"A": "cosyvoice3"}},
            engine_id="cosyvoice3",
            minimum_usable_voices=1,
        )
    except ValueError as exc:
        assert "record a listening note" in str(exc)
    else:
        raise AssertionError("Weak listening scores without notes should fail the gate")


def test_gate_finalizer_writes_an_installer_authorization_record(tmp_path, monkeypatch):
    run_dir = tmp_path / "gate-run"
    run_dir.mkdir()
    (run_dir / "gate-host-evidence.json").write_text(
        """{
          "gate": "cosyvoice3-dialogue-qualification",
          "automatic_status": "passed_awaiting_listening_review",
          "preflight": {
            "source": {"commit": "abc123", "dirty": false},
            "gpu_before": {"name": "RTX 5070 Ti", "memory_total_mb": 16303}
          },
          "checks": {"all_generations_passed": true, "vram_headroom_passed": true},
          "measured": {"peak_vram_mb": 7000}
        }""",
        encoding="utf-8",
    )
    listening_key = {}
    review = []
    for index, speaker in enumerate(("voice-a.wav", "voice-b.wav"), start=1):
        pair_id = f"pair-{index}"
        listening_key[pair_id] = {"A": "cosyvoice3"}
        review.append(
            {
                "pair_id": pair_id,
                "speaker_filename": speaker,
                "sample_a_audio": f"audio/{pair_id}.wav",
                "sample_a_emotion_delivery_1_to_5": 4,
                "sample_a_identity_match_1_to_5": 4,
                "preferred_sample": "A",
                "notes": "",
            }
        )
    import json

    (run_dir / "listening_key.json").write_text(json.dumps(listening_key), encoding="utf-8")
    (run_dir / "listening-review-completed.json").write_text(json.dumps(review), encoding="utf-8")
    monkeypatch.setattr(
        "sys.argv",
        [
            "finalize_dialogue_engine_gate.py",
            "--run-dir",
            str(run_dir),
            "--reviewer",
            "Test Reviewer",
            "--decision",
            "pass",
        ],
    )

    assert finalize_gate_main() == 0
    decision = json.loads((run_dir / "gate-final-decision.json").read_text(encoding="utf-8"))
    assert decision["status"] == "passed"
    assert decision["installer_inclusion_authorized"] is True
    assert decision["source"]["commit"] == "abc123"
    assert decision["evidence"]["listening_review_sha256"]

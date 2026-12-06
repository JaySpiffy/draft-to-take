"""Finalize a hardware dialogue-engine gate from blind listening evidence."""

from __future__ import annotations

import argparse
import hashlib
import json
import statistics
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Mapping, Sequence


FINAL_DECISION_FILENAME = "gate-final-decision.json"


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8-sig"))


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest().upper()


def score_value(value: Any, field_name: str) -> int:
    if isinstance(value, bool):
        raise ValueError(f"{field_name} must be a score from 1 to 5")
    try:
        score = int(str(value).strip())
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{field_name} must be a score from 1 to 5") from exc
    if score < 1 or score > 5:
        raise ValueError(f"{field_name} must be a score from 1 to 5")
    return score


def engine_sample_label(key_entry: Mapping[str, Any], engine_id: str) -> str:
    labels = [str(label).upper() for label, value in key_entry.items() if value == engine_id]
    if len(labels) != 1:
        raise ValueError(f"Expected exactly one blind sample for {engine_id}; found {len(labels)}")
    return labels[0]


def validate_listening_review(
    review_rows: Sequence[Mapping[str, Any]],
    listening_key: Mapping[str, Mapping[str, Any]],
    *,
    engine_id: str,
    minimum_score: float = 3.0,
    minimum_usable_voices: int = 2,
) -> dict[str, Any]:
    if not review_rows:
        raise ValueError("The listening review is empty")
    expected_pair_ids = set(listening_key)
    rows_by_pair: dict[str, Mapping[str, Any]] = {}
    for row in review_rows:
        pair_id = str(row.get("pair_id") or "").strip()
        if not pair_id:
            raise ValueError("Every listening-review row needs a pair_id")
        if pair_id in rows_by_pair:
            raise ValueError(f"Duplicate listening-review pair_id: {pair_id}")
        rows_by_pair[pair_id] = row

    missing = sorted(expected_pair_ids - set(rows_by_pair))
    unexpected = sorted(set(rows_by_pair) - expected_pair_ids)
    if missing:
        raise ValueError(f"Listening review is missing {len(missing)} pair(s): {', '.join(missing[:5])}")
    if unexpected:
        raise ValueError(f"Listening review contains unexpected pair(s): {', '.join(unexpected[:5])}")

    emotion_scores: list[int] = []
    identity_scores: list[int] = []
    voice_scores: dict[str, dict[str, list[int]]] = {}
    weak_cases: list[dict[str, Any]] = []
    for pair_id in sorted(expected_pair_ids):
        row = rows_by_pair[pair_id]
        label = engine_sample_label(listening_key[pair_id], engine_id)
        prefix = f"sample_{label.lower()}"
        if not str(row.get(f"{prefix}_audio") or "").strip():
            raise ValueError(f"{pair_id} has no audio path for sample {label}")
        emotion = score_value(row.get(f"{prefix}_emotion_delivery_1_to_5"), f"{pair_id} emotion delivery")
        identity = score_value(row.get(f"{prefix}_identity_match_1_to_5"), f"{pair_id} identity match")
        emotion_scores.append(emotion)
        identity_scores.append(identity)

        speaker = str(row.get("speaker_filename") or "").strip()
        if not speaker:
            raise ValueError(f"{pair_id} has no speaker_filename")
        bucket = voice_scores.setdefault(speaker, {"emotion": [], "identity": []})
        bucket["emotion"].append(emotion)
        bucket["identity"].append(identity)

        if emotion < minimum_score or identity < minimum_score:
            notes = str(row.get("notes") or "").strip()
            if not notes:
                raise ValueError(f"{pair_id} scored below {minimum_score:g}; record a listening note for the weak case")
            weak_cases.append(
                {
                    "pair_id": pair_id,
                    "speaker_filename": speaker,
                    "emotion_delivery": emotion,
                    "identity_match": identity,
                    "notes": notes,
                }
            )

    per_voice: list[dict[str, Any]] = []
    for speaker, values in sorted(voice_scores.items()):
        average_emotion = round(statistics.fmean(values["emotion"]), 3)
        average_identity = round(statistics.fmean(values["identity"]), 3)
        usable = average_emotion >= minimum_score and average_identity >= minimum_score
        per_voice.append(
            {
                "speaker_filename": speaker,
                "average_emotion_delivery": average_emotion,
                "average_identity_match": average_identity,
                "usable": usable,
            }
        )

    usable_voices = [row["speaker_filename"] for row in per_voice if row["usable"]]
    if len(usable_voices) < minimum_usable_voices:
        raise ValueError(
            f"Only {len(usable_voices)} representative voice(s) met the {minimum_score:g}/5 "
            f"emotion and identity threshold; {minimum_usable_voices} are required"
        )

    return {
        "engine_id": engine_id,
        "pair_count": len(expected_pair_ids),
        "average_emotion_delivery": round(statistics.fmean(emotion_scores), 3),
        "average_identity_match": round(statistics.fmean(identity_scores), 3),
        "minimum_score": minimum_score,
        "minimum_usable_voices": minimum_usable_voices,
        "usable_voice_count": len(usable_voices),
        "usable_voices": usable_voices,
        "per_voice": per_voice,
        "weak_cases": weak_cases,
    }


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run-dir", required=True)
    parser.add_argument("--review")
    parser.add_argument("--engine", default="cosyvoice3")
    parser.add_argument("--reviewer", required=True)
    parser.add_argument("--decision", required=True, choices=("pass", "fail"))
    parser.add_argument("--notes", default="")
    parser.add_argument("--minimum-score", type=float, default=3.0)
    parser.add_argument("--minimum-usable-voices", type=int, default=2)
    return parser


def main() -> int:
    args = build_parser().parse_args()
    run_dir = Path(args.run_dir).resolve()
    review_path = Path(args.review).resolve() if args.review else run_dir / "listening-review-completed.json"
    gate_path = run_dir / "gate-host-evidence.json"
    key_path = run_dir / "listening_key.json"
    for path in (gate_path, key_path, review_path):
        if not path.is_file():
            raise FileNotFoundError(f"Required gate evidence was not found: {path}")

    reviewer = str(args.reviewer).strip()
    if not reviewer:
        raise ValueError("A reviewer name is required")
    notes = str(args.notes).strip()
    if args.decision == "fail" and not notes:
        raise ValueError("A failed gate decision needs a short reason in --notes")

    gate_evidence = load_json(gate_path)
    if gate_evidence.get("automatic_status") != "passed_awaiting_listening_review":
        raise ValueError("The automatic hardware gate has not passed and cannot be finalized")
    if bool((((gate_evidence.get("preflight") or {}).get("source") or {}).get("dirty"))):
        raise ValueError("The hardware gate used a dirty source tree and cannot authorize installer inclusion")

    review_summary = validate_listening_review(
        load_json(review_path),
        load_json(key_path),
        engine_id=args.engine,
        minimum_score=args.minimum_score,
        minimum_usable_voices=args.minimum_usable_voices,
    )
    status = "passed" if args.decision == "pass" else "failed_after_listening_review"
    decision = {
        "schema_version": 1,
        "gate": gate_evidence.get("gate"),
        "status": status,
        "engine_id": args.engine,
        "reviewer": reviewer,
        "reviewed_at": datetime.now(timezone.utc).isoformat(),
        "notes": notes,
        "source": (gate_evidence.get("preflight") or {}).get("source") or {},
        "gpu": (gate_evidence.get("preflight") or {}).get("gpu_before") or {},
        "automatic_checks": gate_evidence.get("checks") or {},
        "measured": gate_evidence.get("measured") or {},
        "listening_review": review_summary,
        "evidence": {
            "automatic_gate": gate_path.name,
            "automatic_gate_sha256": file_sha256(gate_path),
            "listening_review": review_path.name,
            "listening_review_sha256": file_sha256(review_path),
            "listening_key": key_path.name,
            "listening_key_sha256": file_sha256(key_path),
        },
        "installer_inclusion_authorized": status == "passed",
    }
    output_path = run_dir / FINAL_DECISION_FILENAME
    output_path.write_text(json.dumps(decision, indent=2), encoding="utf-8")
    print(f"[{status.upper()}] Final gate decision written to {output_path}")
    return 0 if status == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())

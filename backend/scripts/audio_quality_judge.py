"""
Run the Draft to Take audio quality judge for an existing WAV file.

Usage inside the backend container:

    python3 backend/scripts/audio_quality_judge.py \
        --audio shared/audio/outputs/spk_1777013836.wav \
        --reference shared/audio/speakers/Pr.D.Trump.wav \
        --text "The line that should be spoken."
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Optional

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.api.core.audio_quality_judge import build_quality_judge_report  # noqa: E402
import backend.api.core.audio_processing as audio_processing  # noqa: E402


SEARCH_DIRS = [
    PROJECT_ROOT,
    PROJECT_ROOT / "shared" / "audio" / "outputs",
    PROJECT_ROOT / "shared" / "audio" / "speakers",
    PROJECT_ROOT / "shared" / "audio" / "temp_conversation_segments",
    PROJECT_ROOT / "shared" / "audio" / "source_clips",
]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Judge a generated audio clip")
    parser.add_argument("--audio", required=True, help="Generated audio path or filename")
    parser.add_argument("--reference", help="Optional reference speaker audio path or filename")
    parser.add_argument("--text", help="Optional intended spoken text")
    parser.add_argument("--similarity-backend", default=None, choices=["auto", "speechbrain", "campplus", "fusion"])
    parser.add_argument("--output", help="Optional path to write JSON")
    return parser.parse_args()


def resolve_audio_path(value: Optional[str]) -> Optional[Path]:
    if not value:
        return None

    candidate = Path(value)
    if candidate.exists():
        return candidate.resolve()

    for directory in SEARCH_DIRS:
        direct = directory / value
        if direct.exists():
            return direct.resolve()
        if not value.lower().endswith(".wav"):
            wav_candidate = directory / f"{value}.wav"
            if wav_candidate.exists():
                return wav_candidate.resolve()

    raise FileNotFoundError(f"Audio file not found: {value}")


def main() -> int:
    args = parse_args()
    generated_path = resolve_audio_path(args.audio)
    reference_path = resolve_audio_path(args.reference)

    similarity_result = None
    if reference_path is not None:
        if not audio_processing.initialize_speaker_model():
            raise RuntimeError("Speaker similarity model could not be initialized")
        similarity_result = audio_processing.analyze_speaker_similarity_multi_backend(
            audio_processing.speaker_similarity_model,
            str(reference_path),
            str(generated_path),
            similarity_backend=args.similarity_backend,
        )

    robotic_score = audio_processing.detect_robotic_speech(str(generated_path))
    report = build_quality_judge_report(
        generated_path,
        reference_audio_path=reference_path,
        intended_text=args.text,
        similarity_result=similarity_result,
        robotic_score=robotic_score,
    )

    output_text = json.dumps(report, indent=2)
    if args.output:
        output_path = Path(args.output)
        output_path.write_text(output_text, encoding="utf-8")
        print(f"Wrote quality judge report to {output_path}")
    else:
        print(output_text)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

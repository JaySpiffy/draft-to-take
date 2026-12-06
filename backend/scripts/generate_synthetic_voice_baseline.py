"""
Generate a reusable OmniVoice baseline library for Draft to Take.

Run this inside the backend container so it uses the same Docker-first paths and
OmniVoice sidecar configuration as the app:

    python3 backend/scripts/generate_synthetic_voice_baseline.py --dry-run
    python3 backend/scripts/generate_synthetic_voice_baseline.py --limit 5
    python3 backend/scripts/generate_synthetic_voice_baseline.py --takes-per-combo 3 --limit 30

The full UI-safe matrix currently creates 480 voice recipes:
2 genders x 4 teen/adult ages x 5 pitches x 2 styles x 6 accent choices.
Use --takes-per-combo 3 to generate 1,440 voice files from those recipes.
"""

from __future__ import annotations

import argparse
import json
import re
import time
from datetime import datetime, timezone
from itertools import product
from pathlib import Path
from typing import Any, Dict, Iterable, List

from backend.api.synthetic_voice_options import (
    OMNIVOICE_BASELINE_AGES,
    OMNIVOICE_BASELINE_ENGLISH_ACCENTS,
    OMNIVOICE_BASELINE_GENDERS,
    OMNIVOICE_BASELINE_PITCHES,
    OMNIVOICE_BASELINE_STYLES,
    omnivoice_baseline_matrix_count,
    omnivoice_baseline_voice_count,
)


REPORTS_DIR = Path("shared/data/synthetic_voice_baselines")
DEFAULT_SAMPLE_TEXT = (
    "This is a reusable Draft to Take voice. Keep the delivery clear, steady, "
    "and natural for script production."
)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Generate the full UI-safe OmniVoice synthetic voice baseline matrix."
    )
    parser.add_argument("--dry-run", action="store_true", help="Print/report planned voices without generating audio.")
    parser.add_argument("--limit", type=int, default=None, help="Generate only the first N selected combinations.")
    parser.add_argument("--offset", type=int, default=0, help="Skip the first N combinations before applying --limit.")
    parser.add_argument(
        "--takes-per-combo",
        type=int,
        default=1,
        help="Generate this many variant takes for each selected voice recipe.",
    )
    parser.add_argument(
        "--sample-text",
        default=DEFAULT_SAMPLE_TEXT,
        help="Audition text rendered for every baseline voice.",
    )
    parser.add_argument("--num-step", type=int, default=32, help="OmniVoice inference steps.")
    parser.add_argument("--guidance-scale", type=float, default=2.0, help="OmniVoice guidance scale.")
    parser.add_argument("--speed", type=float, default=1.0, help="Generated voice speed.")
    parser.add_argument("--duration", type=float, default=None, help="Optional duration override in seconds.")
    parser.add_argument(
        "--skip-existing",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Skip voices whose deterministic output filename already exists.",
    )
    parser.add_argument(
        "--unload-each",
        action="store_true",
        help="Unload OmniVoice after every voice. Slower, but uses less persistent VRAM.",
    )
    parser.add_argument(
        "--stop-on-error",
        action="store_true",
        help="Stop the batch on the first failed voice instead of recording the error and continuing.",
    )
    parser.add_argument("--only-gender", choices=OMNIVOICE_BASELINE_GENDERS, help="Restrict generation to one gender.")
    parser.add_argument("--only-age", choices=OMNIVOICE_BASELINE_AGES, help="Restrict generation to one age range.")
    parser.add_argument("--only-pitch", choices=OMNIVOICE_BASELINE_PITCHES, help="Restrict generation to one pitch.")
    parser.add_argument(
        "--only-style",
        choices=("auto", "whisper"),
        help="Restrict generation to auto/no style or whisper.",
    )
    parser.add_argument(
        "--only-accent",
        choices=("auto", "american", "australian", "british", "canadian", "indian"),
        help="Restrict generation to one accent choice.",
    )
    return parser


def pretty_part(value: str) -> str:
    return " ".join(part.capitalize() for part in str(value or "").split())


def slugify(value: str) -> str:
    return (
        re.sub(r"[^a-z0-9]+", "_", str(value or "").strip().lower())
        .strip("_")
        or "synthetic_voice"
    )


def normalize_style(value: str | None) -> str:
    raw = str(value or "").strip().lower()
    return "" if raw in {"", "auto"} else raw


def normalize_accent(value: str | None) -> str:
    raw = str(value or "").strip().lower()
    if raw in {"", "auto"}:
        return ""
    return raw if raw.endswith(" accent") else f"{raw} accent"


def selected_values(values: Iterable[str], selected: str | None, normalizer=lambda value: value) -> List[str]:
    if selected is None:
        return list(values)
    normalized = normalizer(selected)
    return [normalized]


def build_combo_label(combo: Dict[str, str]) -> str:
    parts = [
        pretty_part(combo["age"]),
        pretty_part(combo["gender"]),
        pretty_part(combo["pitch"]),
    ]
    if combo["style"]:
        parts.append(pretty_part(combo["style"]))
    if combo["accent"]:
        parts.append(pretty_part(combo["accent"]))
    return " ".join(parts)


def build_voice_prompt(combo: Dict[str, str]) -> str:
    return ", ".join(
        part
        for part in (
            combo["gender"],
            combo["age"],
            combo["pitch"],
            combo["style"],
            combo["accent"],
        )
        if part
    )


def iter_combos(args: argparse.Namespace) -> List[Dict[str, str]]:
    genders = selected_values(OMNIVOICE_BASELINE_GENDERS, args.only_gender)
    ages = selected_values(OMNIVOICE_BASELINE_AGES, args.only_age)
    pitches = selected_values(OMNIVOICE_BASELINE_PITCHES, args.only_pitch)
    styles = selected_values(OMNIVOICE_BASELINE_STYLES, args.only_style, normalize_style)
    accents = selected_values(OMNIVOICE_BASELINE_ENGLISH_ACCENTS, args.only_accent, normalize_accent)

    combos = [
        {
            "gender": gender,
            "age": age,
            "pitch": pitch,
            "style": style,
            "accent": accent,
        }
        for gender, age, pitch, style, accent in product(genders, ages, pitches, styles, accents)
    ]
    start = max(0, int(args.offset or 0))
    end = None if args.limit is None else start + max(0, int(args.limit))
    return combos[start:end]


def planned_entry(combo_index: int, combo: Dict[str, str], take_number: int = 1, takes_per_combo: int = 1) -> Dict[str, Any]:
    label = build_combo_label(combo)
    output_name = slugify(label)
    display_label = label
    if takes_per_combo > 1:
        output_name = f"{output_name}_take_{take_number:02d}"
        display_label = f"{label} Take {take_number:02d}"
    return {
        "index": ((combo_index - 1) * max(1, takes_per_combo)) + take_number,
        "combo_index": combo_index,
        "take_number": take_number,
        "takes_per_combo": takes_per_combo,
        "label": display_label,
        "base_label": label,
        "output_name": output_name,
        "filename": f"{output_name}.wav",
        "voice_prompt": build_voice_prompt(combo),
        "combo": combo,
    }


def existing_voice_path(output_name: str, speakers_dir: Path) -> Path:
    return speakers_dir / f"{output_name}.wav"


def write_report(report: Dict[str, Any], report_path: Path) -> None:
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=True), encoding="utf-8")


def main() -> int:
    args = build_parser().parse_args()
    args.takes_per_combo = max(1, int(args.takes_per_combo or 1))
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    report_path = REPORTS_DIR / f"synthetic-voice-baseline-{timestamp}.json"

    combos = iter_combos(args)
    offset = max(0, int(args.offset or 0))
    entries = [
        planned_entry(offset + combo_index + 1, combo, take_number, args.takes_per_combo)
        for combo_index, combo in enumerate(combos)
        for take_number in range(1, args.takes_per_combo + 1)
    ]
    report: Dict[str, Any] = {
        "created_at_utc": timestamp,
        "dry_run": bool(args.dry_run),
        "total_selected": len(entries),
        "selected_recipe_count": len(combos),
        "takes_per_combo": args.takes_per_combo,
        "full_ui_recipe_count": omnivoice_baseline_matrix_count(),
        "full_ui_matrix_count": omnivoice_baseline_matrix_count(),
        "full_ui_voice_count": omnivoice_baseline_voice_count(args.takes_per_combo),
        "skip_existing": bool(args.skip_existing),
        "entries": [],
    }

    if args.dry_run:
        for entry in entries:
            entry["status"] = "planned"
            report["entries"].append(entry)
        write_report(report, report_path)
        print(
            json.dumps(
                {
                    "planned": len(entries),
                    "selected_recipe_count": report["selected_recipe_count"],
                    "takes_per_combo": report["takes_per_combo"],
                    "full_ui_recipe_count": report["full_ui_recipe_count"],
                    "full_ui_voice_count": report["full_ui_voice_count"],
                    "report": str(report_path),
                },
                indent=2,
            )
        )
        return 0

    from backend.api.core.app_paths import SPEAKERS_DIR
    from backend.api.services.synthetic_voice_service import SyntheticVoiceService

    service = SyntheticVoiceService()
    generated = 0
    skipped = 0
    failed = 0

    try:
        for entry in entries:
            started = time.time()
            output_name = entry["output_name"]
            if args.skip_existing and existing_voice_path(output_name, SPEAKERS_DIR).exists():
                entry["status"] = "skipped_existing"
                entry["seconds"] = 0.0
                report["entries"].append(entry)
                skipped += 1
                print(f"[skip] {entry['index']}: {entry['filename']}")
                continue

            payload = {
                "script_label": entry["label"],
                "output_name": output_name,
                "voice_prompt": entry["voice_prompt"],
                "sample_text": args.sample_text,
                "language": "English",
                "num_step": args.num_step,
                "guidance_scale": args.guidance_scale,
                "denoise": True,
                "speed": args.speed,
                "preprocess_prompt": True,
                "postprocess_output": True,
                "keep_model_loaded": not args.unload_each,
            }
            if args.duration is not None:
                payload["duration"] = args.duration

            try:
                result = service.synthesize_voice(payload)
                entry["status"] = "generated"
                entry["result"] = {
                    "filename": result.get("filename"),
                    "size_bytes": result.get("size_bytes"),
                    "sample_rate": result.get("sample_rate"),
                    "engine": result.get("engine"),
                    "model_id": result.get("model_id"),
                }
                generated += 1
                print(f"[ok] {entry['index']}: {result.get('filename')}")
            except Exception as exc:
                entry["status"] = "error"
                entry["error"] = str(exc)
                failed += 1
                print(f"[error] {entry['index']}: {entry['filename']} - {exc}")
                if args.stop_on_error:
                    report["entries"].append(entry)
                    raise
            finally:
                entry["seconds"] = round(time.time() - started, 3)
                if entry not in report["entries"]:
                    report["entries"].append(entry)
                write_report(report, report_path)
    finally:
        if not args.unload_each:
            try:
                report["final_unload"] = service.unload_model()
            except Exception as exc:
                report["final_unload_error"] = str(exc)
        report["summary"] = {
            "generated": generated,
            "skipped_existing": skipped,
            "failed": failed,
            "report": str(report_path),
        }
        write_report(report, report_path)

    print(json.dumps(report["summary"], indent=2))
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())

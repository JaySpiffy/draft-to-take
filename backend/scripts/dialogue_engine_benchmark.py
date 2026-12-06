"""Repeatable quality benchmark for Draft to Take dialogue engines.

Run this inside the backend container so it uses the same judge and speaker
similarity stack as the app::

    python3 backend/scripts/dialogue_engine_benchmark.py --profile smoke

Generated evidence is written under ``shared/data/benchmarks`` by default.
That directory is intentionally ignored by git.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import platform
import shutil
import statistics
import subprocess
import sys
import threading
import time
import wave
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Mapping, Optional, Sequence
from urllib.parse import quote

import requests


PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))


EMOTION_KEYS = (
    "happy",
    "angry",
    "sad",
    "afraid",
    "disgusted",
    "melancholic",
    "surprised",
    "calm",
)


@dataclass(frozen=True)
class BenchmarkCase:
    case_id: str
    emotion_intensity: str
    length_class: str
    text: str
    emotion_vectors: tuple[float, ...]
    direction: str


BENCHMARK_CASES: tuple[BenchmarkCase, ...] = (
    BenchmarkCase(
        case_id="neutral-short",
        emotion_intensity="neutral",
        length_class="short",
        text="The package arrived just before noon.",
        emotion_vectors=(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.35),
        direction="Natural, steady, and emotionally neutral.",
    ),
    BenchmarkCase(
        case_id="subtle-short",
        emotion_intensity="subtle",
        length_class="short",
        text="Keep your voice down; something is moving behind the wall.",
        emotion_vectors=(0.0, 0.0, 0.0, 0.18, 0.0, 0.05, 0.05, 0.2),
        direction="Controlled unease, held under the surface rather than openly panicked.",
    ),
    BenchmarkCase(
        case_id="extreme-short",
        emotion_intensity="extreme",
        length_class="short",
        text="Run! The bridge is collapsing beneath us!",
        emotion_vectors=(0.0, 0.12, 0.0, 0.5, 0.0, 0.0, 0.38, 0.0),
        direction="Immediate fear and shock with urgent, high-stakes delivery.",
    ),
    BenchmarkCase(
        case_id="neutral-long",
        emotion_intensity="neutral",
        length_class="long",
        text=(
            "At the end of the afternoon, the research team packed the final instruments, "
            "checked the inventory twice, and left the quiet station exactly as they had found it."
        ),
        emotion_vectors=(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.35),
        direction="Measured documentary narration with an even pace and no dramatic emphasis.",
    ),
    BenchmarkCase(
        case_id="subtle-long",
        emotion_intensity="subtle",
        length_class="long",
        text=(
            "She smiled as she closed the old notebook, but her hand stayed on the cover for a moment, "
            "as though letting go would finally admit that the journey was over."
        ),
        emotion_vectors=(0.05, 0.0, 0.12, 0.0, 0.0, 0.18, 0.0, 0.18),
        direction="Bittersweet restraint: warm on the surface, with quiet sadness underneath.",
    ),
    BenchmarkCase(
        case_id="extreme-long",
        emotion_intensity="extreme",
        length_class="long",
        text=(
            "I warned you the chamber was unstable, and now the doors are sealing, the alarms are rising, "
            "and every second we waste brings that fire closer to the people above us!"
        ),
        emotion_vectors=(0.0, 0.38, 0.0, 0.48, 0.0, 0.0, 0.22, 0.0),
        direction="Furious fear under extreme pressure, forceful but still intelligible.",
    ),
)


PROFILE_CASE_IDS = {
    "smoke": ("neutral-short", "subtle-short", "extreme-short"),
    "full": tuple(case.case_id for case in BENCHMARK_CASES),
}


ENGINE_SELECTIONS: Dict[str, Dict[str, str]] = {
    "indextts2": {"provider_id": "indextts2"},
    "cosyvoice3": {"provider_id": "cosyvoice3"},
}


REPRESENTATIVE_TARGETS: tuple[Dict[str, str], ...] = (
    {
        "voice_gender": "male",
        "voice_age": "middle aged",
        "voice_pitch": "low pitch",
        "voice_accent": "british accent",
    },
    {
        "voice_gender": "female",
        "voice_age": "young adult",
        "voice_pitch": "moderate pitch",
        "voice_accent": "american accent",
    },
    {
        "voice_gender": "female",
        "voice_age": "elderly",
        "voice_pitch": "high pitch",
        "voice_accent": "australian accent",
    },
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Benchmark Draft to Take dialogue engines")
    parser.add_argument("--profile", choices=sorted(PROFILE_CASE_IDS), default="smoke")
    parser.add_argument("--engine", action="append", choices=sorted(ENGINE_SELECTIONS))
    parser.add_argument("--speaker", action="append", help="Prepared speaker WAV filename; repeat for several voices")
    parser.add_argument("--speaker-count", type=int, help="Auto-selected voice count (smoke=1, full=3)")
    parser.add_argument("--case", action="append", choices=[case.case_id for case in BENCHMARK_CASES])
    parser.add_argument(
        "--api-base",
        default=os.getenv("DRAFT_TO_TAKE_BENCHMARK_API_BASE", "http://127.0.0.1:8000"),
        help="Backend root URL",
    )
    parser.add_argument(
        "--cosy-base",
        default=os.getenv("INDTEXTS_COSY_DIALOGUE_SERVICE_URL", "http://cosy-dialogue:8065"),
        help="Managed CosyVoice worker URL, used only for lifecycle isolation",
    )
    parser.add_argument("--output-dir", help="Exact run directory; defaults below shared/data/benchmarks")
    parser.add_argument("--timeout", type=float, default=900.0, help="Per-generation HTTP timeout")
    parser.add_argument("--gpu-poll-seconds", type=float, default=0.2)
    parser.add_argument("--skip-quality", action="store_true", help="Skip speaker similarity and audio judging")
    parser.add_argument("--keep-source-audio", action="store_true", help="Keep generate-single files in shared/audio/outputs")
    parser.add_argument("--fail-fast", action="store_true")
    return parser.parse_args()


def selected_cases(profile: str, requested_case_ids: Optional[Sequence[str]] = None) -> List[BenchmarkCase]:
    case_ids = tuple(requested_case_ids or PROFILE_CASE_IDS[profile])
    by_id = {case.case_id: case for case in BENCHMARK_CASES}
    return [by_id[case_id] for case_id in case_ids]


def deterministic_seed(speaker_filename: str, case_id: str) -> int:
    digest = hashlib.sha256(f"{speaker_filename}|{case_id}".encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "big", signed=False)


def pair_id(speaker_index: int, case: BenchmarkCase) -> str:
    return f"voice-{speaker_index + 1:02d}-{case.case_id}"


def blind_engine_labels(pair_name: str, engines: Sequence[str]) -> Dict[str, str]:
    ordered = list(engines)
    if len(ordered) == 2 and hashlib.sha256(pair_name.encode("utf-8")).digest()[0] % 2:
        ordered.reverse()
    return {engine_id: chr(ord("A") + index) for index, engine_id in enumerate(ordered)}


def _speaker_score(speaker: Mapping[str, Any], target: Mapping[str, str]) -> float:
    filename = str(speaker.get("filename") or "").lower()
    score = 0.0
    for key, expected in target.items():
        if str(speaker.get(key) or "").strip().lower() == expected:
            score += 20.0
    if "take_01" in filename:
        score += 4.0
    if "whisper" in filename:
        score -= 12.0
    if str(speaker.get("voice_origin") or "") in {"ai_synth", "audio_clone"}:
        score += 1.0
    return score


def select_representative_speakers(speakers: Sequence[Mapping[str, Any]], count: int) -> List[Dict[str, Any]]:
    candidates = [dict(item) for item in speakers if str(item.get("filename") or "").lower().endswith(".wav")]
    if not candidates:
        raise RuntimeError("No prepared voices are available for the benchmark.")

    selected: List[Dict[str, Any]] = []
    used_filenames: set[str] = set()
    for target in REPRESENTATIVE_TARGETS:
        remaining = [item for item in candidates if str(item["filename"]) not in used_filenames]
        if not remaining or len(selected) >= count:
            break
        winner = max(remaining, key=lambda item: (_speaker_score(item, target), str(item["filename"])))
        selected.append(winner)
        used_filenames.add(str(winner["filename"]))

    if len(selected) < count:
        for item in sorted(candidates, key=lambda value: str(value["filename"])):
            filename = str(item["filename"])
            if filename in used_filenames:
                continue
            selected.append(item)
            used_filenames.add(filename)
            if len(selected) >= count:
                break
    return selected[:count]


def parse_nvidia_smi_csv(output: str) -> List[Dict[str, Any]]:
    snapshots: List[Dict[str, Any]] = []
    for line in str(output or "").splitlines():
        fields = [field.strip() for field in line.split(",")]
        if len(fields) < 5:
            continue
        try:
            snapshots.append(
                {
                    "index": int(fields[0]),
                    "name": fields[1],
                    "memory_used_mb": float(fields[2]),
                    "memory_total_mb": float(fields[3]),
                    "utilization_percent": float(fields[4]),
                }
            )
        except ValueError:
            continue
    return snapshots


def query_gpu_snapshot() -> Dict[str, Any]:
    executable = shutil.which("nvidia-smi")
    if not executable:
        return {"available": False, "gpus": [], "error": "nvidia-smi was not found"}
    try:
        completed = subprocess.run(
            [
                executable,
                "--query-gpu=index,name,memory.used,memory.total,utilization.gpu",
                "--format=csv,noheader,nounits",
            ],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        if completed.returncode != 0:
            return {"available": False, "gpus": [], "error": completed.stderr.strip()}
        gpus = parse_nvidia_smi_csv(completed.stdout)
        return {"available": bool(gpus), "gpus": gpus}
    except Exception as exc:
        return {"available": False, "gpus": [], "error": str(exc)}


class GpuSampler:
    def __init__(self, poll_seconds: float = 0.2, snapshot_fn: Callable[[], Dict[str, Any]] = query_gpu_snapshot):
        self.poll_seconds = max(0.05, float(poll_seconds))
        self.snapshot_fn = snapshot_fn
        self.samples: List[Dict[str, Any]] = []
        self._stop = threading.Event()
        self._thread: Optional[threading.Thread] = None

    def start(self) -> None:
        self.samples = [self.snapshot_fn()]
        self._stop.clear()
        self._thread = threading.Thread(target=self._sample_loop, name="dialogue-benchmark-gpu", daemon=True)
        self._thread.start()

    def _sample_loop(self) -> None:
        while not self._stop.wait(self.poll_seconds):
            self.samples.append(self.snapshot_fn())

    def stop(self) -> Dict[str, Any]:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=max(1.0, self.poll_seconds * 3))
        self.samples.append(self.snapshot_fn())
        return summarize_gpu_samples(self.samples)


def summarize_gpu_samples(samples: Sequence[Mapping[str, Any]]) -> Dict[str, Any]:
    available = [sample for sample in samples if sample.get("available") and sample.get("gpus")]
    if not available:
        last_error = next((sample.get("error") for sample in reversed(samples) if sample.get("error")), None)
        return {"available": False, "sample_count": len(samples), "gpus": [], "error": last_error}

    baseline_by_index = {int(gpu["index"]): gpu for gpu in available[0]["gpus"]}
    result = []
    indexes = sorted({int(gpu["index"]) for sample in available for gpu in sample["gpus"]})
    for index in indexes:
        gpu_samples = [gpu for sample in available for gpu in sample["gpus"] if int(gpu["index"]) == index]
        baseline = baseline_by_index.get(index, gpu_samples[0])
        peak_used = max(float(gpu["memory_used_mb"]) for gpu in gpu_samples)
        result.append(
            {
                "index": index,
                "name": gpu_samples[-1]["name"],
                "memory_total_mb": float(gpu_samples[-1]["memory_total_mb"]),
                "baseline_memory_used_mb": float(baseline["memory_used_mb"]),
                "peak_memory_used_mb": peak_used,
                "peak_memory_delta_mb": max(0.0, peak_used - float(baseline["memory_used_mb"])),
                "peak_utilization_percent": max(float(gpu["utilization_percent"]) for gpu in gpu_samples),
            }
        )
    return {"available": True, "sample_count": len(available), "gpus": result}


def request_json(method: str, url: str, *, timeout: float = 30.0, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    response = requests.request(method, url, json=payload, timeout=timeout)
    response.raise_for_status()
    result = response.json()
    if not isinstance(result, dict):
        raise RuntimeError(f"Expected a JSON object from {url}")
    return result


def best_effort_post(url: str, timeout: float = 30.0) -> Dict[str, Any]:
    try:
        return request_json("POST", url, timeout=timeout)
    except Exception as exc:
        return {"success": False, "error": str(exc), "url": url}


def isolate_engine_runtime(engine_id: str, api_base: str, cosy_base: str) -> Dict[str, Any]:
    if engine_id == "indextts2":
        return {"unload_other_engine": best_effort_post(f"{cosy_base.rstrip('/')}/unload")}
    if engine_id == "cosyvoice3":
        return {"unload_other_engine": best_effort_post(f"{api_base.rstrip('/')}/api/runtime/tts/unload")}
    return {"unload_other_engine": {"success": True, "message": "No managed lifecycle action"}}


def fetch_speakers(api_base: str) -> List[Dict[str, Any]]:
    payload = request_json("GET", f"{api_base.rstrip('/')}/api/speakers/", timeout=120.0)
    speakers = payload.get("speakers") or []
    if not isinstance(speakers, list):
        raise RuntimeError("The speakers endpoint did not return a list.")
    return [dict(item) for item in speakers if isinstance(item, dict)]


def resolve_requested_speakers(
    all_speakers: Sequence[Mapping[str, Any]],
    requested: Optional[Sequence[str]],
    count: int,
) -> List[Dict[str, Any]]:
    by_filename = {str(item.get("filename") or ""): dict(item) for item in all_speakers}
    if requested:
        missing = [filename for filename in requested if filename not in by_filename]
        if missing:
            raise RuntimeError(f"Prepared voice files were not found: {', '.join(missing)}")
        return [by_filename[filename] for filename in requested]
    return select_representative_speakers(all_speakers, count)


def download_file(url: str, destination: Path, *, timeout: float) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    with requests.get(url, stream=True, timeout=timeout) as response:
        response.raise_for_status()
        with destination.open("wb") as output:
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    output.write(chunk)


def wave_duration_seconds(path: Path) -> float:
    with wave.open(str(path), "rb") as handle:
        return round(handle.getnframes() / float(max(handle.getframerate(), 1)), 3)


def generation_payload(
    speaker_filename: str,
    case: BenchmarkCase,
    engine_id: str,
    seed: int,
) -> Dict[str, Any]:
    return {
        "speaker_filename": speaker_filename,
        "text": case.text,
        "emotion_control_method": "from_vectors",
        "emotion_weight": 1.0,
        "emotion_vectors": list(case.emotion_vectors),
        "emotion_text": case.direction,
        "use_random_sampling": False,
        "max_text_tokens_per_segment": 180,
        "do_sample": True,
        "top_p": 0.8,
        "top_k": 30,
        "temperature": 0.8,
        "length_penalty": 0.0,
        "num_beams": 3,
        "repetition_penalty": 10.0,
        "max_mel_tokens": 2000,
        "seed": seed,
        "production_language": "en",
        "dialogue_engine_selection": ENGINE_SELECTIONS[engine_id],
    }


def _safe_unlink_generated_source(api_result: Mapping[str, Any], target_path: Path) -> None:
    raw_path = str(api_result.get("audio_path") or "").strip()
    if not raw_path:
        return
    source = Path(raw_path)
    try:
        if source.is_file() and source.resolve() != target_path.resolve():
            source.unlink()
    except OSError:
        pass


def generate_one(
    *,
    api_base: str,
    engine_id: str,
    speaker: Mapping[str, Any],
    speaker_index: int,
    case: BenchmarkCase,
    target_path: Path,
    blind_label: str,
    timeout: float,
    gpu_poll_seconds: float,
    run_phase: str,
    keep_source_audio: bool,
) -> Dict[str, Any]:
    filename = str(speaker["filename"])
    seed = deterministic_seed(filename, case.case_id)
    sampler = GpuSampler(gpu_poll_seconds)
    started_at = time.perf_counter()
    sampler.start()
    try:
        api_result = request_json(
            "POST",
            f"{api_base.rstrip('/')}/api/conversation/generate-single",
            timeout=timeout,
            payload=generation_payload(filename, case, engine_id, seed),
        )
        elapsed = round(time.perf_counter() - started_at, 3)
    finally:
        gpu = sampler.stop()

    output_filename = str(api_result["audio_filename"])
    download_file(
        f"{api_base.rstrip('/')}/api/files/download/outputs/{quote(output_filename, safe='')}",
        target_path,
        timeout=timeout,
    )
    if not keep_source_audio:
        _safe_unlink_generated_source(api_result, target_path)

    return {
        "status": "success",
        "pair_id": pair_id(speaker_index, case),
        "blind_label": blind_label,
        "engine_id": engine_id,
        "engine_selection": dict(ENGINE_SELECTIONS[engine_id]),
        "speaker_filename": filename,
        "speaker_metadata": {
            key: speaker.get(key)
            for key in (
                "voice_origin",
                "voice_origin_engine",
                "voice_gender",
                "voice_age",
                "voice_pitch",
                "voice_accent",
                "voice_style",
            )
        },
        "case": asdict(case),
        "seed": seed,
        "run_phase": run_phase,
        "generation_time_seconds": elapsed,
        "api_generation_time_seconds": (
            round(float(api_result["generation_time_seconds"]), 3)
            if api_result.get("generation_time_seconds") is not None
            else None
        ),
        "request_elapsed_seconds": elapsed,
        "audio_duration_seconds": wave_duration_seconds(target_path),
        "audio_relative_path": target_path.as_posix(),
        "generation_provenance": api_result.get("generation_provenance") or {},
        "gpu": gpu,
        "quality": None,
        "emotion_delivery": {
            "method": "blind_human_review",
            "status": "pending",
            "expected_direction": case.direction,
            "rating_scale": "1-5",
            "rating": None,
        },
    }


def judge_results(results: List[Dict[str, Any]], run_dir: Path, references: Mapping[str, Path]) -> None:
    import backend.api.core.audio_processing as audio_processing
    from backend.api.core.audio_quality_judge import build_quality_judge_report

    if not audio_processing.initialize_speaker_model():
        raise RuntimeError("The speaker similarity model could not be initialized.")

    for index, result in enumerate(results, start=1):
        if result.get("status") != "success":
            continue
        audio_path = run_dir / str(result["audio_relative_path"])
        reference_path = references[str(result["speaker_filename"])]
        print(f"[judge {index}/{len(results)}] {result['engine_id']} {result['pair_id']}", flush=True)
        similarity = audio_processing.analyze_speaker_similarity_multi_backend(
            audio_processing.speaker_similarity_model,
            str(reference_path),
            str(audio_path),
            similarity_backend="auto",
        )
        robotic_score = audio_processing.detect_robotic_speech(str(audio_path))
        report = build_quality_judge_report(
            audio_path,
            reference_audio_path=reference_path,
            intended_text=str(result["case"]["text"]),
            similarity_result=similarity,
            robotic_score=robotic_score,
        )
        result["quality"] = {
            "scores": report.get("scores") or {},
            "verdict": report.get("verdict"),
            "retry_recommended": report.get("retry_recommended"),
            "recommendations": report.get("recommendations") or [],
            "audio_health": report.get("audio_health") or {},
            "similarity": report.get("similarity") or {},
            "speaker_similarity_reliable": report.get("speaker_similarity_reliable"),
            "speaker_similarity_note": report.get("speaker_similarity_note"),
            "robotic_score": report.get("robotic_score"),
        }


def _average(values: Iterable[Optional[float]]) -> Optional[float]:
    numbers = [float(value) for value in values if value is not None]
    return round(statistics.fmean(numbers), 4) if numbers else None


def _percentile_95(values: Iterable[Optional[float]]) -> Optional[float]:
    numbers = sorted(float(value) for value in values if value is not None)
    if not numbers:
        return None
    index = max(0, min(len(numbers) - 1, int(round(0.95 * (len(numbers) - 1)))))
    return round(numbers[index], 4)


def _maximum(values: Iterable[Optional[float]]) -> Optional[float]:
    numbers = [float(value) for value in values if value is not None]
    return round(max(numbers), 4) if numbers else None


def _primary_gpu_metric(result: Mapping[str, Any], key: str) -> Optional[float]:
    gpus = ((result.get("gpu") or {}).get("gpus") or [])
    if not gpus:
        return None
    value = gpus[0].get(key)
    return float(value) if value is not None else None


def summarize_results(results: Sequence[Mapping[str, Any]], engines: Sequence[str]) -> List[Dict[str, Any]]:
    summary: List[Dict[str, Any]] = []
    for engine_id in engines:
        rows = [row for row in results if row.get("engine_id") == engine_id]
        successful = [row for row in rows if row.get("status") == "success"]
        cold = [row for row in successful if row.get("run_phase") == "cold_start"]
        warmed = [row for row in successful if row.get("run_phase") == "warmed"]
        judged = [row for row in successful if row.get("quality")]
        verdicts: Dict[str, int] = {}
        for row in judged:
            verdict = str((row.get("quality") or {}).get("verdict") or "unknown")
            verdicts[verdict] = verdicts.get(verdict, 0) + 1
        summary.append(
            {
                "engine_id": engine_id,
                "attempted": len(rows),
                "successful": len(successful),
                "failed": len(rows) - len(successful),
                "average_end_to_end_seconds": _average(row.get("request_elapsed_seconds") for row in successful),
                "p95_end_to_end_seconds": _percentile_95(row.get("request_elapsed_seconds") for row in successful),
                "cold_start_end_to_end_seconds": _average(
                    row.get("request_elapsed_seconds") for row in cold
                ),
                "average_warmed_end_to_end_seconds": _average(row.get("request_elapsed_seconds") for row in warmed),
                "average_api_generation_seconds": _average(
                    row.get("api_generation_time_seconds") for row in successful
                ),
                "average_audio_duration_seconds": _average(row.get("audio_duration_seconds") for row in successful),
                "average_peak_vram_mb": _average(_primary_gpu_metric(row, "peak_memory_used_mb") for row in successful),
                "average_peak_vram_delta_mb": _average(
                    _primary_gpu_metric(row, "peak_memory_delta_mb") for row in successful
                ),
                "max_peak_vram_mb": _maximum(
                    _primary_gpu_metric(row, "peak_memory_used_mb") for row in successful
                ),
                "max_peak_vram_delta_mb": _maximum(
                    _primary_gpu_metric(row, "peak_memory_delta_mb") for row in successful
                ),
                "gpu_memory_scope": "whole GPU; delta is relative to each request baseline",
                "average_voice_similarity": _average(
                    ((row.get("quality") or {}).get("scores") or {}).get("speaker_similarity") for row in judged
                ),
                "average_quality_score": _average(
                    ((row.get("quality") or {}).get("scores") or {}).get("overall") for row in judged
                ),
                "quality_verdicts": verdicts,
                "emotion_delivery": "pending blind human review",
            }
        )
    return summary


def write_csv(path: Path, rows: Sequence[Mapping[str, Any]], fieldnames: Sequence[str]) -> None:
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow({name: row.get(name) for name in fieldnames})


def build_listening_review_html(rows: Sequence[Mapping[str, Any]]) -> str:
    """Build a blind, local-only listening worksheet without engine identities."""
    review_json = json.dumps(list(rows), ensure_ascii=True).replace("</", "<\\/")
    return f"""<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Draft to Take dialogue engine listening review</title>
    <style>
        :root {{ color-scheme: dark; font-family: Inter, Segoe UI, sans-serif; background: #0b1020; color: #eef3ff; }}
        * {{ box-sizing: border-box; }}
        body {{ margin: 0; background: #0b1020; }}
        header {{ position: sticky; top: 0; z-index: 3; padding: 18px 24px; background: #111a2d; border-bottom: 1px solid #30405f; }}
        h1 {{ margin: 0 0 6px; font-size: 22px; }}
        header p {{ margin: 0; color: #bdc9de; }}
        .toolbar {{ display: flex; align-items: center; gap: 12px; margin-top: 14px; }}
        .progress {{ color: #91a6ca; }}
        button {{ border: 1px solid #5277bd; border-radius: 6px; padding: 9px 13px; background: #2468e5; color: white; font-weight: 650; cursor: pointer; }}
        main {{ width: min(1220px, calc(100% - 32px)); margin: 22px auto 48px; display: grid; gap: 18px; }}
        article {{ padding: 18px; background: #131d31; border: 1px solid #30405f; border-radius: 8px; }}
        h2 {{ margin: 0; font-size: 17px; }}
        .meta {{ margin: 5px 0 14px; color: #91a6ca; font-size: 13px; }}
        .direction {{ margin: 0 0 15px; padding: 10px 12px; background: #0c1527; border-left: 3px solid #62a1ff; white-space: pre-line; }}
        .samples {{ display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }}
        .sample {{ padding: 14px; background: #0f1829; border: 1px solid #30405f; border-radius: 7px; }}
        .sample h3 {{ margin: 0 0 9px; font-size: 15px; }}
        audio {{ width: 100%; margin-bottom: 10px; }}
        label {{ display: grid; gap: 5px; margin-top: 9px; color: #c8d3e6; font-size: 13px; }}
        select, textarea {{ width: 100%; border: 1px solid #435778; border-radius: 5px; padding: 8px; background: #0a1221; color: #eef3ff; }}
        textarea {{ min-height: 72px; resize: vertical; }}
        .preference {{ display: flex; gap: 8px; margin-top: 13px; }}
        .preference label {{ display: inline-flex; align-items: center; flex-direction: row; margin: 0; padding: 7px 10px; background: #0c1527; border: 1px solid #30405f; border-radius: 5px; }}
        .reference {{ margin-bottom: 13px; color: #bdc9de; }}
        .reference summary {{ cursor: pointer; }}
        @media (max-width: 760px) {{ .samples {{ grid-template-columns: 1fr; }} }}
    </style>
</head>
<body>
<header>
    <h1>Blind dialogue engine listening review</h1>
    <p>Score emotional delivery and voice identity before opening <code>listening_key.json</code>.</p>
    <div class="toolbar"><button id="export" type="button">Export completed review</button><span class="progress" id="progress"></span></div>
</header>
<main id="reviews"></main>
<script type="application/json" id="review-data">{review_json}</script>
<script>
const rows = JSON.parse(document.getElementById('review-data').textContent);
const storageKey = `draft-to-take-listening-review:${{location.pathname}}`;
const saved = JSON.parse(localStorage.getItem(storageKey) || '{{}}');
const root = document.getElementById('reviews');
const scoreOptions = '<option value="">Not scored</option>' + [1,2,3,4,5].map(value => `<option value="${{value}}">${{value}}</option>`).join('');
const make = (tag, className, text) => {{ const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node; }};
function availableSamples(row) {{ return ['A', 'B'].filter(sample => Boolean(row[`sample_${{sample.toLowerCase()}}_audio`])); }}
rows.forEach(row => {{ const samples = availableSamples(row); if (samples.length === 1 && !row.preferred_sample) row.preferred_sample = samples[0]; }});
function field(row, name, value) {{
    row[name] = value;
    saved[row.pair_id] = row;
    localStorage.setItem(storageKey, JSON.stringify(saved));
    updateProgress();
}}
function scoreField(row, sample, key, labelText) {{
    const label = make('label', '', labelText);
    const select = document.createElement('select');
    select.innerHTML = scoreOptions;
    const name = `sample_${{sample.toLowerCase()}}_${{key}}_1_to_5`;
    select.value = row[name] || '';
    select.addEventListener('change', () => field(row, name, select.value));
    label.append(select);
    return label;
}}
function renderSample(row, sample) {{
    const panel = make('section', 'sample');
    panel.append(make('h3', '', `Sample ${{sample}}`));
    const audio = document.createElement('audio');
    audio.controls = true;
    audio.preload = 'metadata';
    audio.src = row[`sample_${{sample.toLowerCase()}}_audio`];
    panel.append(audio, scoreField(row, sample, 'emotion_delivery', 'Emotion delivery (1 poor - 5 exact)'), scoreField(row, sample, 'identity_match', 'Voice identity match (1 poor - 5 exact)'));
    return panel;
}}
rows.forEach(source => {{
    const row = Object.assign({{}}, source, saved[source.pair_id] || {{}});
    const available = availableSamples(row);
    const card = make('article');
    card.append(make('h2', '', row.pair_id), make('p', 'meta', `${{row.speaker_filename}} | ${{row.emotion_intensity}} | ${{row.length_class}}`));
    card.append(make('p', 'direction', `Target: ${{row.expected_direction}}\nLine: ${{row.authored_text}}`));
    if (row.reference_audio) {{
        const details = make('details', 'reference');
        details.append(make('summary', '', 'Listen to prepared voice reference'));
        const audio = document.createElement('audio'); audio.controls = true; audio.preload = 'metadata'; audio.src = row.reference_audio; details.append(audio); card.append(details);
    }}
    const samples = make('div', 'samples'); available.forEach(sample => samples.append(renderSample(row, sample))); card.append(samples);
    if (available.length > 1) {{
        const preference = make('div', 'preference');
        [...available, 'Tie'].forEach(value => {{ const label = make('label'); const input = document.createElement('input'); input.type = 'radio'; input.name = `${{row.pair_id}}-preferred`; input.value = value; input.checked = row.preferred_sample === value; input.addEventListener('change', () => field(row, 'preferred_sample', value)); label.append(input, document.createTextNode(value)); preference.append(label); }});
        card.append(preference);
    }}
    const notesLabel = make('label', '', 'Listening notes'); const notes = document.createElement('textarea'); notes.value = row.notes || ''; notes.addEventListener('input', () => field(row, 'notes', notes.value)); notesLabel.append(notes); card.append(notesLabel);
    root.append(card);
}});
function completed(row) {{
    const available = availableSamples(row);
    const preferenceComplete = available.length === 1 || Boolean(row.preferred_sample);
    return available.length > 0 && preferenceComplete && available.every(sample => {{
        const prefix = `sample_${{sample.toLowerCase()}}`;
        return row[`${{prefix}}_emotion_delivery_1_to_5`] && row[`${{prefix}}_identity_match_1_to_5`];
    }});
}}
function updateProgress() {{ const merged = rows.map(row => Object.assign({{}}, row, saved[row.pair_id] || {{}})); document.getElementById('progress').textContent = `${{merged.filter(completed).length}} of ${{rows.length}} pairs scored`; }}
document.getElementById('export').addEventListener('click', () => {{ const output = rows.map(row => Object.assign({{}}, row, saved[row.pair_id] || {{}})); const blob = new Blob([JSON.stringify(output, null, 2)], {{type: 'application/json'}}); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = 'listening-review-completed.json'; link.click(); URL.revokeObjectURL(link.href); }});
updateProgress();
</script>
</body>
</html>
"""


def write_evidence(
    *,
    run_dir: Path,
    payload: Dict[str, Any],
    engines: Sequence[str],
    speakers: Sequence[Mapping[str, Any]],
    cases: Sequence[BenchmarkCase],
) -> None:
    results = payload["results"]
    summary = payload["summary"]
    (run_dir / "results.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")

    summary_rows = []
    for row in summary:
        summary_rows.append({**row, "quality_verdicts": json.dumps(row.get("quality_verdicts") or {}, sort_keys=True)})
    write_csv(run_dir / "summary.csv", summary_rows, list(summary_rows[0].keys()) if summary_rows else ["engine_id"])

    result_by_pair_label = {
        (str(row.get("pair_id")), str(row.get("blind_label"))): row
        for row in results
        if row.get("status") == "success"
    }
    listening_rows = []
    listening_key: Dict[str, Any] = {}
    for speaker_index, speaker in enumerate(speakers):
        for case in cases:
            current_pair_id = pair_id(speaker_index, case)
            labels = blind_engine_labels(current_pair_id, engines)
            row: Dict[str, Any] = {
                "pair_id": current_pair_id,
                "speaker_filename": speaker["filename"],
                "case_id": case.case_id,
                "emotion_intensity": case.emotion_intensity,
                "length_class": case.length_class,
                "expected_direction": case.direction,
                "authored_text": case.text,
                "reference_audio": f"references/{speaker['filename']}",
                "preferred_sample": "",
                "sample_a_emotion_delivery_1_to_5": "",
                "sample_b_emotion_delivery_1_to_5": "",
                "sample_a_identity_match_1_to_5": "",
                "sample_b_identity_match_1_to_5": "",
                "notes": "",
            }
            key_entry: Dict[str, str] = {}
            for engine_id, label in labels.items():
                result = result_by_pair_label.get((current_pair_id, label))
                row[f"sample_{label.lower()}_audio"] = str((result or {}).get("audio_relative_path") or "")
                key_entry[label] = engine_id
            listening_rows.append(row)
            listening_key[current_pair_id] = key_entry

    listening_fields = [
        "pair_id",
        "speaker_filename",
        "case_id",
        "emotion_intensity",
        "length_class",
        "expected_direction",
        "authored_text",
        "reference_audio",
        "sample_a_audio",
        "sample_b_audio",
        "preferred_sample",
        "sample_a_emotion_delivery_1_to_5",
        "sample_b_emotion_delivery_1_to_5",
        "sample_a_identity_match_1_to_5",
        "sample_b_identity_match_1_to_5",
        "notes",
    ]
    write_csv(run_dir / "listening_review.csv", listening_rows, listening_fields)
    (run_dir / "listening_review.html").write_text(
        build_listening_review_html(listening_rows),
        encoding="utf-8",
    )
    (run_dir / "listening_key.json").write_text(json.dumps(listening_key, indent=2), encoding="utf-8")


def default_run_dir() -> Path:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    root = Path(os.getenv("DRAFT_TO_TAKE_BENCHMARK_OUTPUT_ROOT", PROJECT_ROOT / "shared" / "data" / "benchmarks"))
    return root / f"dialogue-engines-{stamp}"


def main() -> int:
    args = parse_args()
    api_base = args.api_base.rstrip("/")
    cosy_base = args.cosy_base.rstrip("/")
    run_dir = Path(args.output_dir).resolve() if args.output_dir else default_run_dir().resolve()
    run_dir.mkdir(parents=True, exist_ok=False)
    (run_dir / "audio").mkdir()
    (run_dir / "references").mkdir()

    engines = list(dict.fromkeys(args.engine or ["indextts2", "cosyvoice3"]))
    cases = selected_cases(args.profile, args.case)
    speaker_count = args.speaker_count or (1 if args.profile == "smoke" else 3)
    if speaker_count < 1:
        raise RuntimeError("speaker-count must be at least 1")

    health = request_json("GET", f"{api_base}/health", timeout=30.0)
    all_speakers = fetch_speakers(api_base)
    speakers = resolve_requested_speakers(all_speakers, args.speaker, speaker_count)

    references: Dict[str, Path] = {}
    for speaker in speakers:
        filename = str(speaker["filename"])
        reference_path = run_dir / "references" / filename
        download_file(f"{api_base}/api/speakers/{quote(filename, safe='')}/audio", reference_path, timeout=120.0)
        references[filename] = reference_path

    preflight: Dict[str, Any] = {}
    for engine_id in engines:
        preflight[engine_id] = request_json(
            "POST",
            f"{api_base}/api/conversation/dialogue-provider/test",
            timeout=60.0,
            payload=ENGINE_SELECTIONS[engine_id],
        )

    results: List[Dict[str, Any]] = []
    lifecycle: Dict[str, Any] = {}
    total = len(engines) * len(speakers) * len(cases)
    attempt = 0
    for engine_id in engines:
        lifecycle[engine_id] = isolate_engine_runtime(engine_id, api_base, cosy_base)
        first_success = True
        for speaker_index, speaker in enumerate(speakers):
            for case in cases:
                attempt += 1
                current_pair_id = pair_id(speaker_index, case)
                labels = blind_engine_labels(current_pair_id, engines)
                blind_label = labels[engine_id]
                relative_audio = Path("audio") / f"{current_pair_id}-{blind_label.lower()}.wav"
                print(
                    f"[generate {attempt}/{total}] {engine_id} | {speaker['filename']} | {case.case_id}",
                    flush=True,
                )
                try:
                    result = generate_one(
                        api_base=api_base,
                        engine_id=engine_id,
                        speaker=speaker,
                        speaker_index=speaker_index,
                        case=case,
                        target_path=run_dir / relative_audio,
                        blind_label=blind_label,
                        timeout=args.timeout,
                        gpu_poll_seconds=args.gpu_poll_seconds,
                        run_phase="cold_start" if first_success else "warmed",
                        keep_source_audio=args.keep_source_audio,
                    )
                    result["audio_relative_path"] = relative_audio.as_posix()
                    results.append(result)
                    first_success = False
                except Exception as exc:
                    results.append(
                        {
                            "status": "error",
                            "pair_id": current_pair_id,
                            "blind_label": blind_label,
                            "engine_id": engine_id,
                            "speaker_filename": speaker["filename"],
                            "case": asdict(case),
                            "seed": deterministic_seed(str(speaker["filename"]), case.case_id),
                            "error": str(exc),
                        }
                    )
                    print(f"[error] {engine_id} {current_pair_id}: {exc}", file=sys.stderr, flush=True)
                    if args.fail_fast:
                        raise

    if not args.skip_quality:
        judge_results(results, run_dir, references)

    summary = summarize_results(results, engines)
    payload = {
        "schema_version": 1,
        "benchmark": "draft-to-take-dialogue-engines",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "profile": args.profile,
        "api_base": api_base,
        "health": health,
        "hardware": {
            "platform": platform.platform(),
            "python": platform.python_version(),
            "gpu": query_gpu_snapshot(),
        },
        "engines": engines,
        "preflight": preflight,
        "lifecycle": lifecycle,
        "speakers": speakers,
        "cases": [asdict(case) for case in cases],
        "results": results,
        "summary": summary,
        "notes": [
            "Generation uses one deterministic seed per speaker/case pair across engines.",
            "The first successful result per engine is marked cold_start; later results are warmed.",
            "VRAM values are whole-GPU nvidia-smi observations, not per-process allocations.",
            "Emotion delivery requires the blind human listening sheet; automatic scores do not claim semantic emotion accuracy.",
        ],
    }
    write_evidence(run_dir=run_dir, payload=payload, engines=engines, speakers=speakers, cases=cases)
    print(json.dumps(summary, indent=2), flush=True)
    print(f"Evidence written to {run_dir}", flush=True)
    return 1 if any(result.get("status") == "error" for result in results) else 0


if __name__ == "__main__":
    raise SystemExit(main())

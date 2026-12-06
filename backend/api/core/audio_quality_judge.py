"""
Audio quality judge helpers for generated TTS clips.

This module intentionally stays deterministic and lightweight. It does not try
to replace human listening or SpeechBrain speaker similarity; it catches the
basic failure modes that are cheap to measure: clipping, near-silence, long
dropouts, odd pacing, and overly long script lines.
"""

from __future__ import annotations

import math
import re
import wave
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

import numpy as np

try:
    from scipy.io import wavfile

    SCIPY_WAV_AVAILABLE = True
except ImportError:
    wavfile = None
    SCIPY_WAV_AVAILABLE = False


WORD_RE = re.compile(r"[A-Za-z0-9]+(?:'[A-Za-z0-9]+)?")
DEFAULT_SILENCE_THRESHOLD_DBFS = -42.0
DEFAULT_WORDS_PER_MINUTE = 155.0
MIN_RELIABLE_SIMILARITY_DURATION_SECONDS = 1.5
MIN_RELIABLE_SIMILARITY_WORDS = 3


def _dbfs(amplitude: float) -> float:
    """Convert a 0..1 amplitude value to dBFS."""
    return 20.0 * math.log10(max(float(amplitude), 1e-12))


def _clamp_unit(value: float) -> float:
    return max(0.0, min(1.0, float(value)))


def _word_count(text: Optional[str]) -> int:
    if not text:
        return 0
    return len(WORD_RE.findall(text))


def estimate_expected_duration_seconds(
    text: Optional[str],
    *,
    words_per_minute: float = DEFAULT_WORDS_PER_MINUTE,
) -> Optional[float]:
    """
    Estimate a natural spoken duration for script text.

    This is only a pacing heuristic. It helps flag rushed or dragged takes, but
    it should not be used as an exact timing target.
    """
    words = _word_count(text)
    if words <= 0:
        return None

    base_seconds = words * 60.0 / max(words_per_minute, 1.0)
    punctuation_pause = 0.0
    if text:
        punctuation_pause += min(0.7, text.count(",") * 0.07)
        punctuation_pause += min(0.8, (text.count(".") + text.count("?") + text.count("!")) * 0.12)
        punctuation_pause += min(0.6, text.count(";") * 0.1)

    return max(0.35, base_seconds + punctuation_pause)


def _read_wave_with_stdlib(audio_path: Path) -> Tuple[int, int, np.ndarray]:
    with wave.open(str(audio_path), "rb") as wav_handle:
        sample_rate = wav_handle.getframerate()
        channels = wav_handle.getnchannels()
        sample_width = wav_handle.getsampwidth()
        raw = wav_handle.readframes(wav_handle.getnframes())

    if sample_width == 1:
        data = np.frombuffer(raw, dtype=np.uint8).astype(np.float32)
        data = (data - 128.0) / 128.0
    elif sample_width == 2:
        data = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    elif sample_width == 4:
        data = np.frombuffer(raw, dtype=np.int32).astype(np.float32) / 2147483648.0
    else:
        raise ValueError(f"Unsupported WAV sample width: {sample_width}")

    if channels > 1:
        data = data.reshape(-1, channels)

    return sample_rate, channels, data


def _read_audio_samples(audio_path: str | Path) -> Tuple[int, int, np.ndarray]:
    path = Path(audio_path)
    if not path.exists():
        raise FileNotFoundError(f"Audio file not found: {path}")

    if SCIPY_WAV_AVAILABLE and wavfile is not None:
        sample_rate, raw_data = wavfile.read(path)
        data = np.asarray(raw_data)
        channels = int(data.shape[1]) if data.ndim > 1 else 1

        if np.issubdtype(data.dtype, np.integer):
            info = np.iinfo(data.dtype)
            scale = float(max(abs(info.min), info.max))
            samples = data.astype(np.float32) / scale
        else:
            samples = data.astype(np.float32)
    else:
        sample_rate, channels, samples = _read_wave_with_stdlib(path)

    if samples.ndim > 1:
        samples = np.mean(samples, axis=1)

    samples = np.asarray(samples, dtype=np.float32)
    if samples.size == 0:
        raise ValueError(f"Audio file is empty: {path}")

    return int(sample_rate), int(channels), samples


def _frame_rms(samples: np.ndarray, sample_rate: int, *, frame_ms: float = 20.0, hop_ms: float = 10.0) -> np.ndarray:
    frame_length = max(1, int(sample_rate * frame_ms / 1000.0))
    hop_length = max(1, int(sample_rate * hop_ms / 1000.0))

    if samples.size <= frame_length:
        return np.array([float(np.sqrt(np.mean(np.square(samples))))], dtype=np.float32)

    frame_count = 1 + ((samples.size - frame_length) // hop_length)
    frames = np.lib.stride_tricks.as_strided(
        samples,
        shape=(frame_count, frame_length),
        strides=(samples.strides[0] * hop_length, samples.strides[0]),
    )
    return np.sqrt(np.mean(np.square(frames), axis=1)).astype(np.float32)


def _count_consecutive(items: np.ndarray, value: bool, *, from_end: bool = False) -> int:
    sequence = items[::-1] if from_end else items
    count = 0
    for item in sequence:
        if bool(item) is value:
            count += 1
        else:
            break
    return count


def _silent_run_stats(silent_frames: np.ndarray, start_index: int, end_index: int, hop_seconds: float) -> Dict[str, Any]:
    longest_run = 0
    current_run = 0
    long_run_count = 0
    in_long_run = False

    for is_silent in silent_frames[start_index : end_index + 1]:
        if is_silent:
            current_run += 1
            if current_run > longest_run:
                longest_run = current_run
            if current_run * hop_seconds >= 0.3 and not in_long_run:
                long_run_count += 1
                in_long_run = True
        else:
            current_run = 0
            in_long_run = False

    return {
        "longest_internal_silence_seconds": round(longest_run * hop_seconds, 3),
        "internal_silent_run_count": int(long_run_count),
    }


def analyze_audio_health(
    audio_path: str | Path,
    *,
    intended_text: Optional[str] = None,
    silence_threshold_dbfs: float = DEFAULT_SILENCE_THRESHOLD_DBFS,
) -> Dict[str, Any]:
    """Return deterministic health metrics for one generated audio file."""
    sample_rate, channels, samples = _read_audio_samples(audio_path)
    duration_seconds = samples.size / float(sample_rate)

    abs_samples = np.abs(samples)
    peak_amplitude = float(np.max(abs_samples))
    rms_amplitude = float(np.sqrt(np.mean(np.square(samples))))
    clipping_ratio = float(np.mean(abs_samples >= 0.995))
    zeroish_ratio = float(np.mean(abs_samples <= 1e-5))
    click_ratio = 0.0
    if samples.size > 1:
        click_ratio = float(np.mean(np.abs(np.diff(samples)) >= 0.6))

    frame_rms = _frame_rms(samples, sample_rate)
    silence_threshold_amplitude = 10.0 ** (silence_threshold_dbfs / 20.0)
    silent_frames = frame_rms <= silence_threshold_amplitude
    hop_seconds = 0.01

    voiced_indexes = np.where(~silent_frames)[0]
    if voiced_indexes.size:
        first_voiced = int(voiced_indexes[0])
        last_voiced = int(voiced_indexes[-1])
        leading_silence_seconds = _count_consecutive(silent_frames, True) * hop_seconds
        trailing_silence_seconds = _count_consecutive(silent_frames, True, from_end=True) * hop_seconds
        internal_slice = silent_frames[first_voiced : last_voiced + 1]
        internal_silence_ratio = float(np.mean(internal_slice)) if internal_slice.size else 0.0
        run_stats = _silent_run_stats(silent_frames, first_voiced, last_voiced, hop_seconds)

        voiced_rms = frame_rms[~silent_frames]
        if voiced_rms.size >= 3:
            frame_db = np.array([_dbfs(value) for value in voiced_rms])
            dynamic_range_db = float(np.percentile(frame_db, 95) - np.percentile(frame_db, 10))
        else:
            dynamic_range_db = 0.0
    else:
        leading_silence_seconds = duration_seconds
        trailing_silence_seconds = duration_seconds
        internal_silence_ratio = 1.0
        run_stats = {
            "longest_internal_silence_seconds": round(duration_seconds, 3),
            "internal_silent_run_count": 1,
        }
        dynamic_range_db = 0.0

    words = _word_count(intended_text)
    expected_duration = estimate_expected_duration_seconds(intended_text)
    speaking_rate_wpm = None
    duration_ratio = None
    if words > 0 and duration_seconds > 0.2:
        speaking_rate_wpm = words / duration_seconds * 60.0
    if expected_duration and expected_duration > 0:
        duration_ratio = duration_seconds / expected_duration

    flags = {
        # A normalized TTS file can touch full scale for a handful of samples
        # without audible clipping. Treat sustained near-full-scale samples as
        # clipping instead of failing a take because of one isolated peak.
        "clipping": clipping_ratio > 0.001,
        "near_silent": rms_amplitude < 0.003 or peak_amplitude < 0.01,
        "too_quiet": rms_amplitude < 0.018 and peak_amplitude < 0.12,
        "too_loud": rms_amplitude > 0.25 or clipping_ratio > 0.001,
        "long_internal_silence": run_stats["longest_internal_silence_seconds"] >= 0.65 and duration_seconds >= 1.0,
        "dropout_risk": internal_silence_ratio > 0.25 or run_stats["internal_silent_run_count"] >= 3,
        "click_risk": click_ratio > 0.005,
        "line_too_long": words > 22,
        "rushed_delivery": speaking_rate_wpm is not None and words >= 4 and speaking_rate_wpm > 210.0,
        "slow_delivery": speaking_rate_wpm is not None and words >= 4 and speaking_rate_wpm < 80.0,
        "duration_too_short": duration_ratio is not None and words >= 4 and duration_ratio < 0.65,
        "duration_too_long": duration_ratio is not None and words >= 4 and duration_ratio > 1.6,
    }

    penalties = 0.0
    if flags["clipping"]:
        penalties += 0.35
    if flags["near_silent"]:
        penalties += 0.65
    elif flags["too_quiet"]:
        penalties += 0.15
    if flags["too_loud"]:
        penalties += 0.10
    if flags["long_internal_silence"]:
        penalties += 0.20
    if flags["dropout_risk"]:
        penalties += 0.20
    if flags["click_risk"]:
        penalties += 0.20
    if flags["rushed_delivery"] or flags["slow_delivery"]:
        penalties += 0.10
    if flags["duration_too_short"] or flags["duration_too_long"]:
        penalties += 0.10

    health_score = _clamp_unit(1.0 - penalties)
    notes = []
    if flags["clipping"]:
        notes.append("Audio is clipping or pressed against full scale.")
    if flags["near_silent"]:
        notes.append("Audio is near silent.")
    elif flags["too_quiet"]:
        notes.append("Audio is quiet enough to need review.")
    if flags["long_internal_silence"] or flags["dropout_risk"]:
        notes.append("Detected long or repeated silent gaps inside the take.")
    if flags["click_risk"]:
        notes.append("Detected abrupt sample jumps that may sound like clicks or breakup.")
    if flags["line_too_long"]:
        notes.append("Script line is long for TTS; split it at a natural phrase boundary.")
    if flags["rushed_delivery"]:
        notes.append("Delivery appears rushed for the amount of text.")
    if flags["slow_delivery"]:
        notes.append("Delivery appears slow for the amount of text.")
    if flags["duration_too_short"]:
        notes.append("Rendered duration is short for the expected natural pacing.")
    if flags["duration_too_long"]:
        notes.append("Rendered duration is long for the expected natural pacing.")

    return {
        "audio_path": str(Path(audio_path)),
        "sample_rate": sample_rate,
        "channels": channels,
        "duration_seconds": round(duration_seconds, 3),
        "peak_amplitude": round(peak_amplitude, 6),
        "peak_dbfs": round(_dbfs(peak_amplitude), 2),
        "rms_amplitude": round(rms_amplitude, 6),
        "rms_dbfs": round(_dbfs(rms_amplitude), 2),
        "clipping_ratio": round(clipping_ratio, 6),
        "zeroish_sample_ratio": round(zeroish_ratio, 6),
        "click_ratio": round(click_ratio, 6),
        "leading_silence_seconds": round(leading_silence_seconds, 3),
        "trailing_silence_seconds": round(trailing_silence_seconds, 3),
        "internal_silence_ratio": round(internal_silence_ratio, 4),
        "dynamic_range_db": round(dynamic_range_db, 2),
        "word_count": words,
        "expected_duration_seconds": round(expected_duration, 3) if expected_duration is not None else None,
        "duration_ratio": round(duration_ratio, 3) if duration_ratio is not None else None,
        "speaking_rate_wpm": round(speaking_rate_wpm, 1) if speaking_rate_wpm is not None else None,
        "flags": flags,
        "notes": notes,
        "health_score": round(health_score, 4),
        **run_stats,
    }


def _extract_similarity_score(similarity_result: Optional[Dict[str, Any]]) -> Optional[float]:
    if not similarity_result:
        return None
    raw_value = similarity_result.get("similarity", similarity_result.get("similarity_score"))
    try:
        score = float(raw_value)
    except (TypeError, ValueError):
        return None
    return score if score >= 0.0 else None


def _speaker_similarity_reliability(
    health: Dict[str, Any],
    similarity_score: Optional[float],
) -> Dict[str, Any]:
    if similarity_score is None:
        return {
            "reliable": False,
            "reason": "Speaker similarity was not run.",
        }

    duration_seconds = float(health.get("duration_seconds") or 0.0)
    word_count = int(health.get("word_count") or 0)
    reasons = []
    if duration_seconds < MIN_RELIABLE_SIMILARITY_DURATION_SECONDS:
        reasons.append(
            f"the clip is shorter than {MIN_RELIABLE_SIMILARITY_DURATION_SECONDS:.1f} seconds"
        )
    if 0 < word_count < MIN_RELIABLE_SIMILARITY_WORDS:
        reasons.append(f"the line has fewer than {MIN_RELIABLE_SIMILARITY_WORDS} words")

    if reasons:
        return {
            "reliable": False,
            "reason": "Speaker similarity is low-confidence because " + " and ".join(reasons) + ".",
        }

    return {
        "reliable": True,
        "reason": "Speaker similarity had enough speech for automatic gating.",
    }


def _verdict_from_scores(
    *,
    health: Dict[str, Any],
    similarity_score: Optional[float],
    robotic_score: Optional[float],
    overall_score: float,
) -> str:
    flags = health.get("flags", {})
    if (
        flags.get("clipping")
        or flags.get("near_silent")
        or health.get("health_score", 0.0) < 0.55
        or (similarity_score is not None and similarity_score < 0.50)
        or (robotic_score is not None and robotic_score > 0.78)
    ):
        return "regenerate"

    review_flags = (
        "too_quiet",
        "too_loud",
        "long_internal_silence",
        "dropout_risk",
        "click_risk",
        "rushed_delivery",
        "slow_delivery",
        "duration_too_short",
        "duration_too_long",
    )
    if (
        overall_score < 0.72
        or any(flags.get(name) for name in review_flags)
        or (similarity_score is not None and similarity_score < 0.60)
    ):
        return "review"

    return "pass"


def build_quality_judge_report(
    generated_audio_path: str | Path,
    *,
    reference_audio_path: Optional[str | Path] = None,
    intended_text: Optional[str] = None,
    similarity_result: Optional[Dict[str, Any]] = None,
    robotic_score: Optional[float] = None,
) -> Dict[str, Any]:
    """
    Combine audio health, speaker similarity, and roboticity into one report.

    Similarity should usually come from SpeechBrain. This function accepts the
    score as an input so the judge remains testable and does not load models.
    """
    health = analyze_audio_health(generated_audio_path, intended_text=intended_text)
    similarity_score = _extract_similarity_score(similarity_result)
    similarity_reliability = _speaker_similarity_reliability(health, similarity_score)
    reliable_similarity_score = similarity_score if similarity_reliability["reliable"] else None
    naturalness_score = None if robotic_score is None else _clamp_unit(1.0 - float(robotic_score))

    weighted_scores = [(health["health_score"], 0.40)]
    if reliable_similarity_score is not None:
        weighted_scores.append((_clamp_unit(reliable_similarity_score), 0.42))
    if naturalness_score is not None:
        weighted_scores.append((naturalness_score, 0.18))

    total_weight = sum(weight for _, weight in weighted_scores)
    overall_score = sum(score * weight for score, weight in weighted_scores) / max(total_weight, 1e-6)
    overall_score = _clamp_unit(overall_score)

    verdict = _verdict_from_scores(
        health=health,
        similarity_score=reliable_similarity_score,
        robotic_score=robotic_score,
        overall_score=overall_score,
    )

    if similarity_score is not None and not similarity_reliability["reliable"] and verdict == "pass":
        verdict = "review"

    flags = health.get("flags", {})
    retry_recommended = verdict == "regenerate" or (
        verdict == "review"
        and (
            any(
                flags.get(name)
                for name in (
                    "too_quiet",
                    "too_loud",
                    "long_internal_silence",
                    "dropout_risk",
                    "click_risk",
                    "rushed_delivery",
                    "slow_delivery",
                    "duration_too_short",
                    "duration_too_long",
                )
            )
            or (reliable_similarity_score is not None and reliable_similarity_score < 0.55)
            or (robotic_score is not None and robotic_score > 0.70)
        )
    )

    recommendations = list(health.get("notes", []))
    if similarity_score is not None and not similarity_reliability["reliable"]:
        recommendations.append(
            "This line is too short for a reliable automatic voice match; listen before locking it."
        )
    elif similarity_score is not None and similarity_score < 0.50:
        recommendations.append("Voice match is weak; try Clone Fidelity or improve the speaker prompt.")
    elif similarity_score is not None and similarity_score < 0.60:
        recommendations.append(
            "Voice match is slightly below target; listen before deciding whether to retry."
        )
    if robotic_score is not None and robotic_score > 0.70:
        recommendations.append("Roboticity is high; try shorter lines or a less aggressive generation preset.")
    if not recommendations and verdict == "pass":
        recommendations.append("Take looks healthy by automatic checks. Human listening still decides final lock.")

    return {
        "generated_audio_path": str(Path(generated_audio_path)),
        "reference_audio_path": str(Path(reference_audio_path)) if reference_audio_path else None,
        "intended_text": intended_text,
        "audio_health": health,
        "similarity": similarity_result,
        "speaker_similarity_reliable": similarity_reliability["reliable"],
        "speaker_similarity_note": similarity_reliability["reason"],
        "robotic_score": robotic_score,
        "scores": {
            "audio_health": health["health_score"],
            "speaker_similarity": round(similarity_score, 4) if similarity_score is not None else None,
            "naturalness_proxy": round(naturalness_score, 4) if naturalness_score is not None else None,
            "overall": round(overall_score, 4),
        },
        "verdict": verdict,
        "retry_recommended": retry_recommended,
        "recommendations": recommendations,
    }

"""Trusted local continuity scorers for managed Production Studio media."""

from __future__ import annotations

import gc
import hashlib
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping, Protocol, Sequence

from ..exceptions import ValidationError


DINO_V2_SCORER_ID = "dinov2-visual-similarity-v1"
DINO_V2_MODEL_ID = "facebook/dinov2-base"
DINO_V2_MODEL_REVISION = "f9e44c814b77203eaa57a6bdbbd535f21ede1415"

# Conservative screening thresholds, not acceptance thresholds. Scores below
# these values are surfaced for editor attention and never mutate a take.
DINO_V2_REVIEW_THRESHOLDS = {
    "actor_identity": 0.20,
    "wardrobe_colour": 0.20,
    "object": 0.18,
    "location": 0.12,
    "style": 0.12,
    "adjacent_shot": 0.10,
}


class ContinuityScorer(Protocol):
    """Provider-neutral scoring contract over already-resolved local media."""

    scorer_id: str

    def score(
        self,
        *,
        current_path: Path,
        current_media_type: str,
        reference_groups: Sequence[Mapping[str, Any]],
        adjacent_groups: Sequence[Mapping[str, Any]],
        source_group: Mapping[str, Any] | None = None,
    ) -> dict[str, Any]: ...


@dataclass(frozen=True)
class _FrameView:
    frame_index: int
    image: Any


class DinoV2ContinuityScorer:
    """Advisory DINOv2 whole-image and multi-crop visual similarity screen."""

    scorer_id = DINO_V2_SCORER_ID
    scorer_version = "1"
    model_id = DINO_V2_MODEL_ID
    model_revision = DINO_V2_MODEL_REVISION

    def __init__(self, *, cache_dir: Path, batch_size: int = 16) -> None:
        self.cache_dir = Path(cache_dir)
        self.batch_size = max(1, min(32, int(batch_size)))

    @staticmethod
    def _file_hash(path: Path) -> str:
        digest = hashlib.sha256()
        with path.open("rb") as handle:
            for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                digest.update(chunk)
        return f"sha256:{digest.hexdigest()}"

    @staticmethod
    def _load_image(path: Path):
        from PIL import Image

        try:
            with Image.open(path) as image:
                return image.convert("RGB")
        except Exception as exc:
            raise ValidationError(f"Continuity scorer could not read image: {path.name}") from exc

    @staticmethod
    def _load_video_frames(path: Path):
        import cv2
        from PIL import Image

        capture = cv2.VideoCapture(str(path))
        if not capture.isOpened():
            raise ValidationError(f"Continuity scorer could not read video: {path.name}")
        try:
            frame_count = max(1, int(capture.get(cv2.CAP_PROP_FRAME_COUNT) or 1))
            indices = sorted({0, max(0, frame_count // 2), max(0, frame_count - 1)})
            frames = []
            for index in indices:
                capture.set(cv2.CAP_PROP_POS_FRAMES, index)
                ok, frame = capture.read()
                if not ok or frame is None:
                    continue
                frames.append(Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)))
            if not frames:
                raise ValidationError(f"Continuity scorer could not decode frames from: {path.name}")
            return frames
        finally:
            capture.release()

    def _load_frames(self, path: Path, media_type: str):
        if not path.is_file():
            raise ValidationError(f"Continuity media was not found: {path.name}")
        if str(media_type or "").strip().lower() == "video":
            return self._load_video_frames(path)
        return [self._load_image(path)]

    @staticmethod
    def _detail_views(image: Any) -> list[Any]:
        width, height = image.size
        if width < 64 or height < 64:
            return [image]
        horizontal_margin = max(1, width // 8)
        vertical_margin = max(1, height // 8)
        half_width = max(32, width // 2)
        return [
            image,
            image.crop((horizontal_margin, vertical_margin, width - horizontal_margin, height - vertical_margin)),
            image.crop((0, 0, min(width, half_width + horizontal_margin), height)),
            image.crop((max(0, width - half_width - horizontal_margin), 0, width, height)),
        ]

    def _embed(self, images: Sequence[Any], processor: Any, model: Any, torch: Any, device: str):
        if not images:
            return torch.empty((0, 0), device=device)
        batches = []
        for offset in range(0, len(images), self.batch_size):
            inputs = processor(
                images=list(images[offset : offset + self.batch_size]),
                return_tensors="pt",
            )
            inputs = {key: value.to(device) for key, value in inputs.items()}
            with torch.inference_mode():
                output = model(**inputs)
                embeddings = output.last_hidden_state[:, 0, :]
                embeddings = torch.nn.functional.normalize(embeddings.float(), p=2, dim=-1)
            batches.append(embeddings)
        return torch.cat(batches, dim=0)

    @staticmethod
    def _bounded_cosine(value: Any) -> float:
        return round(max(0.0, min(1.0, float(value))), 6)

    def _score_reference_group(
        self,
        *,
        current_embeddings: Any,
        current_frame_indices: Sequence[int],
        reference_embeddings: Any,
    ) -> dict[str, Any]:
        matrix = current_embeddings @ reference_embeddings.T
        frame_scores = []
        for frame_index in sorted(set(current_frame_indices)):
            indices = [index for index, value in enumerate(current_frame_indices) if value == frame_index]
            if not indices:
                continue
            frame_scores.append(self._bounded_cosine(matrix[indices].max().item()))
        if not frame_scores:
            raise ValidationError("Continuity scorer did not produce a comparison score.")
        return {
            "score": round(sum(frame_scores) / len(frame_scores), 6),
            "minimum_frame_score": min(frame_scores),
            "frame_scores": frame_scores,
            "current_frame_count": len(frame_scores),
            "reference_count": int(reference_embeddings.shape[0]),
        }

    def score(
        self,
        *,
        current_path: Path,
        current_media_type: str,
        reference_groups: Sequence[Mapping[str, Any]],
        adjacent_groups: Sequence[Mapping[str, Any]],
        source_group: Mapping[str, Any] | None = None,
    ) -> dict[str, Any]:
        import torch
        from transformers import AutoImageProcessor, AutoModel

        started = time.monotonic()
        device = "cuda" if torch.cuda.is_available() else "cpu"
        processor = None
        model = None
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        try:
            processor = AutoImageProcessor.from_pretrained(
                self.model_id,
                revision=self.model_revision,
                cache_dir=str(self.cache_dir),
                use_fast=False,
            )
            model = AutoModel.from_pretrained(
                self.model_id,
                revision=self.model_revision,
                cache_dir=str(self.cache_dir),
                use_safetensors=True,
            ).eval().to(device)

            current_frames = self._load_frames(current_path, current_media_type)
            full_views = [_FrameView(index, image) for index, image in enumerate(current_frames)]
            detail_views = [
                _FrameView(index, view)
                for index, image in enumerate(current_frames)
                for view in self._detail_views(image)
            ]
            full_embeddings = self._embed([item.image for item in full_views], processor, model, torch, device)
            detail_embeddings = self._embed([item.image for item in detail_views], processor, model, torch, device)
            full_frame_indices = [item.frame_index for item in full_views]
            detail_frame_indices = [item.frame_index for item in detail_views]

            reference_cache: dict[str, Any] = {}

            def reference_embedding(path: Path):
                key = str(path.resolve()).lower()
                if key not in reference_cache:
                    image = self._load_image(path)
                    reference_cache[key] = self._embed([image], processor, model, torch, device)[0]
                return reference_cache[key]

            results: dict[str, Any] = {}
            score_values: dict[str, float | None] = {}
            for category in ("actor_identity", "wardrobe_colour", "object", "location", "style"):
                category_groups = [group for group in reference_groups if group.get("category") == category]
                comparison_rows = []
                for group in category_groups:
                    references = [item for item in group.get("references", []) if Path(item["path"]).is_file()]
                    if not references:
                        continue
                    embeddings = torch.stack([reference_embedding(Path(item["path"])) for item in references])
                    use_detail = category in {"actor_identity", "wardrobe_colour", "object"}
                    row = self._score_reference_group(
                        current_embeddings=detail_embeddings if use_detail else full_embeddings,
                        current_frame_indices=detail_frame_indices if use_detail else full_frame_indices,
                        reference_embeddings=embeddings,
                    )
                    row.update(
                        {
                            "element_id": str(group.get("element_id") or ""),
                            "element_name": str(group.get("element_name") or ""),
                            "reference_ids": [str(item.get("reference_id") or "") for item in references],
                            "reference_hashes": [str(item.get("content_hash") or "") for item in references],
                        }
                    )
                    comparison_rows.append(row)
                if comparison_rows:
                    score = round(sum(item["score"] for item in comparison_rows) / len(comparison_rows), 6)
                    minimum = min(item["minimum_frame_score"] for item in comparison_rows)
                    threshold = DINO_V2_REVIEW_THRESHOLDS[category]
                    results[category] = {
                        "status": "scored",
                        "score": score,
                        "minimum_frame_score": minimum,
                        "review_threshold": threshold,
                        "drift_flag": minimum < threshold,
                        "comparisons": comparison_rows,
                        "method": "dinov2_cosine_similarity",
                        "scope": "whole_image_and_multi_crop_visual_similarity",
                    }
                    score_values[category] = score
                else:
                    results[category] = {
                        "status": "not_scored",
                        "score": None,
                        "reason": "No readable approved reference image was available.",
                    }
                    score_values[category] = None

            adjacent_rows = []
            for group in adjacent_groups:
                path = Path(str(group.get("path") or ""))
                media_type = str(group.get("media_type") or "image")
                adjacent_frames = self._load_frames(path, media_type)
                adjacent_embeddings = self._embed(adjacent_frames, processor, model, torch, device)
                row = self._score_reference_group(
                    current_embeddings=full_embeddings,
                    current_frame_indices=full_frame_indices,
                    reference_embeddings=adjacent_embeddings,
                )
                row.update({"shot_id": group.get("shot_id"), "take_id": group.get("take_id")})
                adjacent_rows.append(row)
            if adjacent_rows:
                adjacent_score = round(sum(item["score"] for item in adjacent_rows) / len(adjacent_rows), 6)
                adjacent_minimum = min(item["minimum_frame_score"] for item in adjacent_rows)
                adjacent_threshold = DINO_V2_REVIEW_THRESHOLDS["adjacent_shot"]
                results["adjacent_shot"] = {
                    "status": "scored",
                    "score": adjacent_score,
                    "minimum_frame_score": adjacent_minimum,
                    "review_threshold": adjacent_threshold,
                    "drift_flag": adjacent_minimum < adjacent_threshold,
                    "comparisons": adjacent_rows,
                    "method": "dinov2_cosine_similarity",
                    "scope": "whole_image_visual_similarity",
                }
                score_values["adjacent_shot"] = adjacent_score
            else:
                results["adjacent_shot"] = {
                    "status": "not_scored",
                    "score": None,
                    "reason": "No approved adjacent take was available.",
                }
                score_values["adjacent_shot"] = None

            source_fidelity = None
            if source_group and Path(str(source_group.get("path") or "")).is_file():
                source_path = Path(str(source_group["path"]))
                source_embedding = self._embed(
                    [self._load_image(source_path)], processor, model, torch, device
                )
                source_fidelity = self._score_reference_group(
                    current_embeddings=full_embeddings,
                    current_frame_indices=full_frame_indices,
                    reference_embeddings=source_embedding,
                )
                source_fidelity.update(
                    {
                        "source_take_id": source_group.get("take_id"),
                        "source_asset_hash": self._file_hash(source_path),
                        "method": "dinov2_cosine_similarity",
                    }
                )

            available_scores = [value for value in score_values.values() if value is not None]
            overall_score = (
                round(sum(available_scores) / len(available_scores), 6)
                if available_scores
                else None
            )
            return {
                "scorer_id": self.scorer_id,
                "scorer_version": self.scorer_version,
                "model_id": self.model_id,
                "model_revision": self.model_revision,
                "model_license": "Apache-2.0",
                "commercial_status": "allowed",
                "redistribution_status": "download_on_user_machine",
                "device": device,
                "duration_seconds": round(time.monotonic() - started, 3),
                "current_asset_hash": self._file_hash(current_path),
                "current_frame_count": len(current_frames),
                "scores": score_values,
                "overall_score": overall_score,
                "results": results,
                "source_fidelity": source_fidelity,
                "thresholds": dict(DINO_V2_REVIEW_THRESHOLDS),
                "limitations": [
                    "Visual similarity screening is not face recognition or biometric identity verification.",
                    "Legitimate changes in angle, crop, composition, or lighting can lower a score.",
                    "Scores are advisory; editor approval remains authoritative.",
                ],
            }
        except ValidationError:
            raise
        except Exception as exc:
            raise ValidationError(
                "The local DINOv2 continuity scorer could not run. Check the model download and backend log."
            ) from exc
        finally:
            if model is not None:
                model.to("cpu")
            del model
            del processor
            gc.collect()
            if torch.cuda.is_available():
                torch.cuda.empty_cache()

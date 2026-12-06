"""Project-aware generation of immutable Production Studio video takes."""

from __future__ import annotations

import copy
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Mapping

from ..exceptions import ValidationError
from ..models import ProductionReviewState, ProductionStudioState, VisualMediaType
from .video_generation_service import (
    DEFAULT_VIDEO_PROFILE_ID,
    VIDEO_PROFILES,
    VideoGenerationService,
    video_generation_service,
)


def _enum_value(value: Any) -> str:
    return str(getattr(value, "value", value) or "").strip().lower()


def _recorded_output_hash(take: Any) -> str:
    provenance = take.generation_provenance or {}
    extra = provenance.get("extra") if isinstance(provenance, Mapping) else {}
    candidates = [
        *(take.source_frame_hashes or []),
        extra.get("output_hash") if isinstance(extra, Mapping) else None,
        provenance.get("output_hash") if isinstance(provenance, Mapping) else None,
    ]
    return str(next((value for value in candidates if str(value or "").startswith("sha256:")), ""))


class ProductionStudioVideoTakeService:
    """Verify the source frame, generate motion, and persist its take graph."""

    def __init__(self, video_service: VideoGenerationService | None = None) -> None:
        self.video_service = video_service or video_generation_service

    def generate(
        self,
        *,
        timeline_service: Any,
        project_id: str,
        shot_id: str,
        request: Mapping[str, Any],
    ) -> Dict[str, Any]:
        state_payload = timeline_service.get_project_production_studio(project_id)["production_studio"]
        state = ProductionStudioState.model_validate(state_payload)
        shot = next((candidate for candidate in state.shots if candidate.shot_id == shot_id), None)
        if shot is None:
            raise ValidationError(f"Production Studio shot was not found: {shot_id}")
        if shot.locked:
            raise ValidationError("Unlock the approved shot before generating another motion take.")

        source_take_id = str(request.get("source_take_id") or "").strip()
        source_take = next(
            (
                candidate
                for candidate in state.visual_takes
                if candidate.take_id == source_take_id and candidate.shot_id == shot.shot_id
            ),
            None,
        )
        if source_take is None or source_take_id not in shot.take_ids:
            raise ValidationError("Choose an image take that belongs to this shot.")
        if source_take.media_type != VisualMediaType.IMAGE:
            raise ValidationError("Motion takes must start from an approved storyboard image.")
        if source_take.review_state != ProductionReviewState.APPROVED:
            raise ValidationError("Approve the storyboard image before generating motion from it.")

        source_filename = source_take.asset_filename
        source_kind = "imported" if source_filename.startswith("visual-import-") else "generated"
        if source_kind == "imported" and not bool(request.get("confirm_imported_source_rights")):
            raise ValidationError(
                "Confirm that you own or are licensed to animate this imported image before generating motion."
            )

        selection = dict(request.get("selection") or {})
        model_id = str(selection.get("model") or DEFAULT_VIDEO_PROFILE_ID).strip()
        profile = VIDEO_PROFILES.get(model_id)
        if profile is None:
            raise ValidationError("Choose a reviewed local video profile before generating motion.")
        assigned_duration = max(0.5, float(shot.duration_hint or 0.0))
        if assigned_duration > float(profile["max_duration"]) + 0.001:
            raise ValidationError(
                f"{profile['label']} can create at most {profile['max_duration']:.0f} seconds per take, "
                f"but this shot is {assigned_duration:.2f} seconds. Split or shorten the shot first."
            )

        prompt = str(request.get("prompt") or shot.action or shot.prompt or "").strip()
        if not prompt:
            raise ValidationError("Describe the subject motion and camera movement before generating the take.")
        negative_prompt = str(request.get("negative_prompt") or shot.negative_prompt or "").strip()
        video_request = {
            "selection": selection,
            "source_kind": source_kind,
            "source_filename": source_filename,
            "prompt": prompt,
            "negative_prompt": negative_prompt,
            "width": int(profile["default_width"]),
            "height": int(profile["default_height"]),
            "duration": max(float(profile["min_duration"]), assigned_duration),
            "steps": int(request.get("steps") or profile["default_steps"]),
        }
        if request.get("seed") is not None:
            video_request["seed"] = int(request["seed"])
        if profile["supports_conditioning_strength"]:
            video_request["conditioning_strength"] = float(request.get("conditioning_strength") or 1.0)

        result = self.video_service.generate(video_request)
        generation_provenance = copy.deepcopy(result.get("generation_provenance") or {})
        generation_extra = generation_provenance.setdefault("extra", {})
        source_hash = str(result.get("source_image_hash") or _recorded_output_hash(source_take))
        generation_extra.update(
            {
                "production_studio_shot_id": shot.shot_id,
                "source_take_id": source_take.take_id,
                "source_take_review_state": _enum_value(source_take.review_state),
                "source_image_hash": source_hash,
                "imported_source_rights_confirmed": bool(
                    source_kind == "imported" and request.get("confirm_imported_source_rights")
                ),
            }
        )
        take_payload = {
            "take_id": f"visual-take-{uuid.uuid4()}",
            "shot_id": shot.shot_id,
            "source_take_id": source_take.take_id,
            "asset_filename": str(result.get("filename") or ""),
            "media_type": "video",
            "duration": float(result.get("duration") or 0.0),
            "source_frame_hashes": [source_hash] if source_hash else [],
            "reference_hashes": list(source_take.reference_hashes or []),
            "reference_ids": list(source_take.reference_ids or []),
            "provider_id": str(
                generation_provenance.get("engine_id")
                or selection.get("provider_id")
                or "comfyui-video-generation"
            ),
            "model_id": str(result.get("model_id") or model_id),
            "model_revision": str(
                result.get("model_revision")
                or generation_provenance.get("model_revision")
                or ""
            ) or None,
            "licence_provenance": {
                "model_license": generation_provenance.get("model_license") or "",
                "commercial_status": generation_provenance.get("commercial_status") or "unknown",
                "redistribution_status": generation_provenance.get("redistribution_status") or "unknown",
            },
            "prompt": prompt,
            "negative_prompt": negative_prompt,
            "seed": (result.get("generation_settings") or {}).get("seed"),
            "generation_settings": copy.deepcopy(result.get("generation_settings") or {}),
            "generation_provenance": generation_provenance,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "review_state": "needs_review",
        }

        next_payload = state.model_dump(mode="json")
        next_payload["visual_takes"].append(take_payload)
        next_shot = next(item for item in next_payload["shots"] if item["shot_id"] == shot.shot_id)
        next_shot["take_ids"] = list(dict.fromkeys([*next_shot.get("take_ids", []), take_payload["take_id"]]))
        next_shot["provider_id"] = take_payload["provider_id"]
        next_shot["model_id"] = take_payload["model_id"]
        next_shot["continuity_status"] = "pending"
        next_payload["updated_at"] = datetime.now(timezone.utc).isoformat()
        validated = ProductionStudioState.model_validate(next_payload).model_dump(mode="json")
        saved = timeline_service.update_project_production_studio(project_id, validated)
        return {
            "take": take_payload,
            "production_studio": saved["production_studio"],
            "source_take_id": source_take.take_id,
            "shot_id": shot.shot_id,
            "generation": result,
            "message": "Motion take generated and saved for review.",
        }


production_studio_video_take_service = ProductionStudioVideoTakeService()

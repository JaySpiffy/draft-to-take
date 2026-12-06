"""Traceable, model-independent continuity review for Production Studio shots."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Mapping, Sequence

from ..core.app_paths import HF_CACHE_DIR
from ..exceptions import ValidationError
from ..models import ProductionReviewState, ProductionStudioState
from ..providers.continuity import (
    DINO_V2_SCORER_ID,
    ContinuityScorer,
    DinoV2ContinuityScorer,
)
from .image_generation_service import image_generation_service
from .video_generation_service import video_generation_service


CONTINUITY_DIMENSIONS = (
    "actor_identity",
    "wardrobe_colour",
    "object",
    "location",
    "style",
    "adjacent_shot",
)


def _unique(values: Iterable[str]) -> List[str]:
    return list(dict.fromkeys(str(value) for value in values if str(value or "").strip()))


def _enum_value(value: Any) -> str:
    return str(getattr(value, "value", value) or "")


class ProductionStudioContinuityService:
    """Build evidence records without pretending an unqualified scorer ran."""

    def __init__(
        self,
        scorers: Mapping[str, ContinuityScorer] | None = None,
        *,
        image_service: Any = None,
        video_service: Any = None,
    ) -> None:
        self.scorers = dict(
            scorers
            or {
                DINO_V2_SCORER_ID: DinoV2ContinuityScorer(cache_dir=HF_CACHE_DIR),
            }
        )
        self.image_service = image_service or image_generation_service
        self.video_service = video_service or video_generation_service

    def prepare_review(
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

        take_id = str(request.get("take_id") or shot.approved_take_id or "").strip()
        take = next(
            (
                candidate
                for candidate in state.visual_takes
                if candidate.take_id == take_id and candidate.shot_id == shot.shot_id
            ),
            None,
        )
        if take is None or take_id not in shot.take_ids:
            raise ValidationError("Approve a visual take for this shot before reviewing continuity.")
        if take.review_state != ProductionReviewState.APPROVED:
            raise ValidationError("Continuity review requires an approved visual take.")

        elements_by_id = {element.element_id: element for element in state.elements}
        packs_by_id = {pack.reference_pack_id: pack for pack in state.reference_packs}
        takes_by_id = {candidate.take_id: candidate for candidate in state.visual_takes}

        category_elements = {
            "actor_identity": _unique(shot.role_actor_assignments.values()),
            "wardrobe_colour": _unique(shot.wardrobe_ids),
            "object": _unique([*shot.prop_ids, *shot.vehicle_ids, *shot.object_ids]),
            "location": _unique(shot.location_ids),
            "style": _unique([
                *shot.style_ids,
                *([state.visual_bible.style_element_id] if state.visual_bible.style_element_id else []),
            ]),
        }

        evidence_categories: Dict[str, Any] = {}
        compared_element_ids: List[str] = []
        compared_reference_ids: List[str] = []
        findings: List[Dict[str, Any]] = []
        regeneration_guidance: List[str] = []

        for category, element_ids in category_elements.items():
            evidence = self._build_category_evidence(
                category=category,
                element_ids=element_ids,
                elements_by_id=elements_by_id,
                packs_by_id=packs_by_id,
            )
            evidence_categories[category] = evidence
            compared_element_ids.extend(evidence["element_ids"])
            compared_reference_ids.extend(evidence["reference_ids"])
            findings.append(self._build_category_finding(evidence))
            if evidence["regeneration_guidance"]:
                regeneration_guidance.append(evidence["regeneration_guidance"])

        adjacent_evidence = self._build_adjacent_evidence(state, shot, take, takes_by_id)
        evidence_categories["adjacent_shot"] = adjacent_evidence
        findings.append(self._build_adjacent_finding(adjacent_evidence))
        if adjacent_evidence["regeneration_guidance"]:
            regeneration_guidance.append(adjacent_evidence["regeneration_guidance"])

        compared_take_ids = [item["take_id"] for item in adjacent_evidence["takes"]]
        scorer_id = str(request.get("scorer_id") or "reference-evidence-v1").strip()
        scoring_payload = {
            dimension: {
                "status": "not_automatically_scored",
                "score": None,
                "reason": "No qualified local continuity scorer was requested for this dimension.",
            }
            for dimension in CONTINUITY_DIMENSIONS
        }
        scorer_result = None
        if scorer_id != "reference-evidence-v1":
            scorer = self.scorers.get(scorer_id)
            if scorer is None:
                raise ValidationError(f"Continuity scorer is not available: {scorer_id}")
            scorer_result = scorer.score(
                **self._build_scorer_inputs(
                    take=take,
                    takes_by_id=takes_by_id,
                    evidence_categories=evidence_categories,
                    adjacent_evidence=adjacent_evidence,
                )
            )
            scoring_payload = dict(scorer_result.get("results") or {})
            findings = self._apply_scorer_findings(
                findings=findings,
                evidence_categories=evidence_categories,
                scorer_result=scorer_result,
            )
            for category, result in scoring_payload.items():
                if result.get("drift_flag") and evidence_categories.get(category, {}).get("regeneration_guidance"):
                    regeneration_guidance.append(evidence_categories[category]["regeneration_guidance"])
        now = datetime.now(timezone.utc).isoformat()
        review_payload = {
            "review_id": f"continuity-review-{uuid.uuid4()}",
            "shot_id": shot.shot_id,
            "take_id": take.take_id,
            "compared_element_ids": _unique(compared_element_ids),
            "compared_reference_ids": _unique(compared_reference_ids),
            "compared_take_ids": _unique(compared_take_ids),
            "scorer_id": str(scorer_result.get("scorer_id") if scorer_result else "reference-evidence-v1"),
            "scorer_version": str(scorer_result.get("model_revision") if scorer_result else "1"),
            "scorer_kind": "local_model" if scorer_result else "evidence_only",
            "face_body_score": (scorer_result.get("scores") or {}).get("actor_identity") if scorer_result else None,
            "wardrobe_colour_score": (scorer_result.get("scores") or {}).get("wardrobe_colour") if scorer_result else None,
            "object_score": (scorer_result.get("scores") or {}).get("object") if scorer_result else None,
            "location_score": (scorer_result.get("scores") or {}).get("location") if scorer_result else None,
            "style_score": (scorer_result.get("scores") or {}).get("style") if scorer_result else None,
            "adjacent_shot_score": (scorer_result.get("scores") or {}).get("adjacent_shot") if scorer_result else None,
            "overall_score": scorer_result.get("overall_score") if scorer_result else None,
            "evidence": {
                "take": {
                    "take_id": take.take_id,
                    "asset_filename": take.asset_filename,
                    "media_type": _enum_value(take.media_type),
                    "provider_id": take.provider_id,
                    "model_id": take.model_id,
                    "source_frame_hashes": list(take.source_frame_hashes or []),
                    "reference_hashes": list(take.reference_hashes or []),
                    "reference_ids": list(take.reference_ids or []),
                },
                "categories": evidence_categories,
                "scoring": scoring_payload,
                "scorer": ({
                    key: value
                    for key, value in scorer_result.items()
                    if key not in {"results", "scores"}
                } if scorer_result else {
                    "scorer_id": "reference-evidence-v1",
                    "kind": "evidence_only",
                    "limitations": ["No local similarity model ran for this review."],
                }),
            },
            "findings": findings,
            "regeneration_guidance": _unique(regeneration_guidance),
            "status": "needs_review",
            "created_at": now,
        }

        next_payload = state.model_dump(mode="json")
        next_payload["continuity_reviews"].append(review_payload)
        next_shot = next(item for item in next_payload["shots"] if item["shot_id"] == shot.shot_id)
        next_shot["continuity_status"] = "needs_review"
        next_payload["updated_at"] = now
        validated = ProductionStudioState.model_validate(next_payload).model_dump(mode="json")
        saved = timeline_service.update_project_production_studio(project_id, validated)
        return {
            "review": review_payload,
            "production_studio": saved["production_studio"],
            "message": (
                "Local continuity similarity screen prepared for editor review."
                if scorer_result
                else "Continuity evidence prepared for editor review."
            ),
        }

    def _resolve_take_path(self, take: Any):
        if _enum_value(take.media_type).strip().lower() == "video":
            return self.video_service.resolve_asset(take.asset_filename)
        kind = "imported" if str(take.asset_filename).startswith("visual-import-") else "generated"
        return self.image_service.resolve_asset(kind, take.asset_filename)

    def _build_scorer_inputs(
        self,
        *,
        take: Any,
        takes_by_id: Mapping[str, Any],
        evidence_categories: Mapping[str, Any],
        adjacent_evidence: Mapping[str, Any],
    ) -> Dict[str, Any]:
        reference_groups: List[Dict[str, Any]] = []
        for category, evidence in evidence_categories.items():
            if category == "adjacent_shot":
                continue
            records_by_element: Dict[str, List[Dict[str, Any]]] = {}
            for reference in evidence.get("references", []):
                path = self.image_service.resolve_asset(
                    reference["asset_kind"],
                    reference["filename"],
                )
                records_by_element.setdefault(reference["element_id"], []).append(
                    {**reference, "path": str(path)}
                )
            for element_id, references in records_by_element.items():
                reference_groups.append(
                    {
                        "category": category,
                        "element_id": element_id,
                        "element_name": references[0].get("element_name") or element_id,
                        "references": references,
                    }
                )

        adjacent_groups: List[Dict[str, Any]] = []
        for record in adjacent_evidence.get("takes", []):
            adjacent_take = takes_by_id.get(record["take_id"])
            if adjacent_take is None:
                continue
            adjacent_groups.append(
                {
                    "shot_id": record["shot_id"],
                    "take_id": adjacent_take.take_id,
                    "media_type": _enum_value(adjacent_take.media_type),
                    "path": str(self._resolve_take_path(adjacent_take)),
                }
            )

        source_group = None
        if take.source_take_id:
            source_take = takes_by_id.get(take.source_take_id)
            if source_take is not None and _enum_value(source_take.media_type) == "image":
                source_group = {
                    "take_id": source_take.take_id,
                    "path": str(self._resolve_take_path(source_take)),
                }

        return {
            "current_path": self._resolve_take_path(take),
            "current_media_type": _enum_value(take.media_type),
            "reference_groups": reference_groups,
            "adjacent_groups": adjacent_groups,
            "source_group": source_group,
        }

    def _apply_scorer_findings(
        self,
        *,
        findings: Sequence[Mapping[str, Any]],
        evidence_categories: Mapping[str, Any],
        scorer_result: Mapping[str, Any],
    ) -> List[Dict[str, Any]]:
        results = scorer_result.get("results") or {}
        next_findings = [dict(finding) for finding in findings]
        for finding in next_findings:
            if finding.get("category") == "adjacent_shot":
                continue
            result = results.get(finding.get("category")) or {}
            if result.get("status") != "scored":
                continue
            score = float(result["score"])
            threshold = float(result["review_threshold"])
            finding["score"] = score
            finding["review_threshold"] = threshold
            if result.get("drift_flag"):
                finding["severity"] = "warning"
                finding["title"] = f"{finding['title'].replace(' evidence ready', '')} similarity needs review"
                finding["summary"] = (
                    f"Local visual similarity was {score:.0%}; the conservative review threshold is "
                    f"{threshold:.0%}. Check the approved references before accepting this take."
                )
            else:
                finding["summary"] = (
                    f"Local visual similarity was {score:.0%}. This is an advisory whole-image screen, "
                    "not identity verification; editor review is still required."
                )

        adjacent_result = results.get("adjacent_shot") or {}
        if adjacent_result.get("status") == "scored":
            adjacent_finding = next(
                (finding for finding in next_findings if finding.get("category") == "adjacent_shot"),
                None,
            )
            if adjacent_finding is not None:
                score = float(adjacent_result["score"])
                threshold = float(adjacent_result["review_threshold"])
                adjacent_finding["score"] = score
                adjacent_finding["review_threshold"] = threshold
                adjacent_finding["severity"] = "warning" if adjacent_result.get("drift_flag") else "info"
                adjacent_finding["summary"] = (
                    f"Nearby approved-shot similarity was {score:.0%}. Different framing can lower this "
                    "score, so use it only to find cuts that deserve a closer look."
                )
        return next_findings

    def record_decision(
        self,
        *,
        timeline_service: Any,
        project_id: str,
        shot_id: str,
        review_id: str,
        request: Mapping[str, Any],
    ) -> Dict[str, Any]:
        state_payload = timeline_service.get_project_production_studio(project_id)["production_studio"]
        state = ProductionStudioState.model_validate(state_payload)
        shot = next((candidate for candidate in state.shots if candidate.shot_id == shot_id), None)
        review = next(
            (
                candidate
                for candidate in state.continuity_reviews
                if candidate.review_id == review_id and candidate.shot_id == shot_id
            ),
            None,
        )
        if shot is None or review is None:
            raise ValidationError("Continuity review was not found for this shot.")

        status = _enum_value(request.get("status")).strip().lower()
        decision = " ".join(str(request.get("reviewer_decision") or "").split())
        if status not in {"passed", "needs_review", "overridden"}:
            raise ValidationError("Choose Passed, Needs regeneration, or Override and accept.")
        if status in {"needs_review", "overridden"} and not decision:
            raise ValidationError("Add an editor note explaining this continuity decision.")

        now = datetime.now(timezone.utc).isoformat()
        next_payload = state.model_dump(mode="json")
        next_review = next(
            candidate for candidate in next_payload["continuity_reviews"] if candidate["review_id"] == review.review_id
        )
        next_review["status"] = status
        next_review["reviewer_decision"] = decision or None
        next_review["reviewed_at"] = now
        next_shot = next(candidate for candidate in next_payload["shots"] if candidate["shot_id"] == shot.shot_id)
        next_shot["continuity_status"] = status
        next_payload["updated_at"] = now
        validated = ProductionStudioState.model_validate(next_payload).model_dump(mode="json")
        saved = timeline_service.update_project_production_studio(project_id, validated)
        return {
            "review": next_review,
            "production_studio": saved["production_studio"],
            "message": {
                "passed": "Continuity marked passed by the editor.",
                "needs_review": "Take marked for targeted regeneration.",
                "overridden": "Continuity warning overridden with an editor note.",
            }[status],
        }

    def _build_category_evidence(
        self,
        *,
        category: str,
        element_ids: Sequence[str],
        elements_by_id: Mapping[str, Any],
        packs_by_id: Mapping[str, Any],
    ) -> Dict[str, Any]:
        labels = {
            "actor_identity": "Actor identity",
            "wardrobe_colour": "Wardrobe and colour",
            "object": "Objects and vehicles",
            "location": "Location",
            "style": "Visual style",
        }
        elements = [elements_by_id[element_id] for element_id in element_ids if element_id in elements_by_id]
        reference_records: List[Dict[str, str]] = []
        missing_element_names: List[str] = []
        for element in elements:
            pack = packs_by_id.get(element.reference_pack_id or "")
            approved_references = [] if not element.approved or not pack or not pack.approved else [
                reference for reference in pack.references if reference.approved
            ]
            if not approved_references:
                missing_element_names.append(element.name)
            for reference in approved_references:
                reference_records.append({
                    "reference_id": reference.reference_id,
                    "element_id": element.element_id,
                    "element_name": element.name,
                    "asset_kind": _enum_value(reference.asset_kind),
                    "filename": reference.filename,
                    "view_label": reference.view_label,
                    "content_hash": reference.content_hash,
                })

        coverage = "not_applicable" if not elements else "ready" if not missing_element_names else "missing_references"
        names = ", ".join(element.name for element in elements)
        reference_ids = _unique(record["reference_id"] for record in reference_records)
        guidance = self._build_regeneration_guidance(category, names, reference_ids, missing_element_names)
        return {
            "category": category,
            "label": labels[category],
            "coverage": coverage,
            "element_ids": [element.element_id for element in elements],
            "element_names": [element.name for element in elements],
            "reference_ids": reference_ids,
            "references": reference_records,
            "missing_element_names": missing_element_names,
            "automatic_score_status": "not_automatically_scored",
            "regeneration_guidance": guidance,
        }

    def _build_category_finding(self, evidence: Mapping[str, Any]) -> Dict[str, Any]:
        if evidence["coverage"] == "not_applicable":
            title = f"{evidence['label']} not assigned"
            summary = "This shot has no assigned production element in this continuity category."
            severity = "info"
        elif evidence["coverage"] == "missing_references":
            title = f"{evidence['label']} needs trusted references"
            summary = "Approve and lock reference views for: " + ", ".join(evidence["missing_element_names"])
            severity = "warning"
        else:
            title = f"{evidence['label']} evidence ready"
            summary = (
                f"{len(evidence['reference_ids'])} approved reference view(s) are recorded. "
                "No local scorer is qualified for this dimension yet; compare them visually."
            )
            severity = "info"
        return {
            "category": evidence["category"],
            "severity": severity,
            "title": title,
            "summary": summary,
            "element_ids": list(evidence["element_ids"]),
            "reference_ids": list(evidence["reference_ids"]),
            "regeneration_guidance": evidence["regeneration_guidance"],
        }

    def _build_adjacent_evidence(self, state, shot, take, takes_by_id: Mapping[str, Any]) -> Dict[str, Any]:
        candidates = []
        for candidate_shot in state.shots:
            if candidate_shot.shot_id == shot.shot_id or not candidate_shot.approved_take_id:
                continue
            candidate_take = takes_by_id.get(candidate_shot.approved_take_id)
            if candidate_take is None or candidate_take.review_state != ProductionReviewState.APPROVED:
                continue
            candidates.append((candidate_shot, candidate_take))
        candidates.sort(key=lambda item: (abs(item[0].start_time_hint - shot.start_time_hint), item[0].start_time_hint))
        selected = candidates[:2]
        records = [
            {
                "shot_id": candidate_shot.shot_id,
                "take_id": candidate_take.take_id,
                "start_time_hint": candidate_shot.start_time_hint,
                "asset_filename": candidate_take.asset_filename,
                "shared_reference_ids": sorted(set(take.reference_ids) & set(candidate_take.reference_ids)),
                "source_frame_hashes": list(candidate_take.source_frame_hashes or []),
            }
            for candidate_shot, candidate_take in selected
        ]
        guidance = ""
        if records:
            guidance = "Match composition, screen direction, lighting, and recurring details from approved adjacent take(s): " + ", ".join(
                record["take_id"] for record in records
            ) + "."
        return {
            "category": "adjacent_shot",
            "label": "Adjacent shots",
            "coverage": "ready" if records else "not_available",
            "takes": records,
            "automatic_score_status": "not_automatically_scored",
            "regeneration_guidance": guidance,
        }

    def _build_adjacent_finding(self, evidence: Mapping[str, Any]) -> Dict[str, Any]:
        take_ids = [record["take_id"] for record in evidence["takes"]]
        return {
            "category": "adjacent_shot",
            "severity": "info",
            "title": "Adjacent-shot evidence ready" if take_ids else "No adjacent approved take yet",
            "summary": (
                f"Compare this take with {len(take_ids)} nearby approved take(s)."
                if take_ids
                else "Approve a nearby shot to add sequence-level continuity evidence."
            ),
            "compared_take_ids": take_ids,
            "regeneration_guidance": evidence["regeneration_guidance"],
        }

    def _build_regeneration_guidance(
        self,
        category: str,
        names: str,
        reference_ids: Sequence[str],
        missing_names: Sequence[str],
    ) -> str:
        if not names:
            return ""
        if missing_names:
            return "Approve trusted reference views before regenerating: " + ", ".join(missing_names) + "."
        guidance = {
            "actor_identity": "Preserve face, body proportions, hair, and distinguishing details for {names}.",
            "wardrobe_colour": "Preserve garment silhouette, material, accessories, and colour for {names}.",
            "object": "Preserve silhouette, scale, materials, and identifying details for {names}.",
            "location": "Preserve architecture, layout, palette, weather, and lighting for {names}.",
            "style": "Preserve palette, lighting, lens language, texture, and rendering style for {names}.",
        }[category].format(names=names)
        if reference_ids:
            guidance += " Use approved reference IDs: " + ", ".join(reference_ids) + "."
        return guidance


production_studio_continuity_service = ProductionStudioContinuityService()

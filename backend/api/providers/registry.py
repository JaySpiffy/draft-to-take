"""Authoritative read-only view over built-in adapters and compliance registries."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any, Iterable, Optional

from .catalog import BUILTIN_ENGINE_DESCRIPTORS
from .descriptors import (
    CatalogueStatus,
    CommercialStatus,
    EngineDescriptor,
    EngineDomain,
    ModelDomain,
    RedistributionStatus,
)


REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_MODEL_REGISTRY = REPO_ROOT / "compliance" / "model-registry.json"
DEFAULT_COMMERCIAL_POLICY = REPO_ROOT / "compliance" / "commercial-build-policy.json"

CATALOGUE_REQUIRED_FIELDS = {
    "id",
    "display_name",
    "publisher",
    "repo_id",
    "revision",
    "license",
    "domains",
    "capabilities",
    "languages",
    "controls",
    "catalogue_status",
    "commercial_status",
    "redistribution_status",
    "operating_paths",
    "source_urls",
    "resource_requirements",
}

CATALOGUE_V4_REQUIRED_FIELDS = {
    "unsupported_controls",
    "access",
    "provenance_requirements",
    "limitations",
    "evidence",
}

CATALOGUE_EVIDENCE_CATEGORIES = {
    "license",
    "capabilities",
    "architecture",
    "languages",
    "resources",
    "limitations",
}


def _commercial_status(model: dict[str, Any]) -> CommercialStatus:
    decision = str(model.get("decision") or "").strip().lower()
    if decision.startswith("blocked_noncommercial") or model.get("commercial_use") is False:
        return CommercialStatus.NONCOMMERCIAL
    if decision in {"approved", "approved_with_obligations", "approved_with_quality_limits"} and model.get("commercial_use") is True:
        return CommercialStatus.ALLOWED
    if "restricted" in decision:
        return CommercialStatus.RESTRICTED
    return CommercialStatus.UNKNOWN


def _redistribution_status(model: dict[str, Any]) -> RedistributionStatus:
    explicit = str(model.get("redistribution_status") or "").strip()
    if explicit:
        try:
            return RedistributionStatus(explicit)
        except ValueError:
            return RedistributionStatus.UNKNOWN
    if model.get("weights_bundled") is True:
        return RedistributionStatus.BUNDLING_ALLOWED
    if model.get("weights_bundled") is False:
        return RedistributionStatus.DOWNLOAD_ON_USER_MACHINE
    return RedistributionStatus.UNKNOWN


class ProviderRegistry:
    """Merge trusted code adapters with the existing model and release policy files."""

    def __init__(
        self,
        *,
        model_registry_path: Path = DEFAULT_MODEL_REGISTRY,
        commercial_policy_path: Path = DEFAULT_COMMERCIAL_POLICY,
        descriptors: Iterable[EngineDescriptor] = BUILTIN_ENGINE_DESCRIPTORS,
    ) -> None:
        self.model_registry_path = Path(model_registry_path)
        self.commercial_policy_path = Path(commercial_policy_path)
        self._descriptors = {descriptor.id: descriptor for descriptor in descriptors}

    @staticmethod
    def _read_json(path: Path) -> dict[str, Any]:
        payload = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            raise ValueError(f"Registry must contain a JSON object: {path}")
        return payload

    def model_registry(self) -> dict[str, Any]:
        payload = self._read_json(self.model_registry_path)
        self._validate_model_registry(payload)
        return payload

    @staticmethod
    def _validate_model_registry(payload: dict[str, Any]) -> None:
        models = payload.get("models")
        if not isinstance(models, list):
            raise ValueError("Model registry models must be a list")

        ids: set[str] = set()
        valid_domains = {domain.value for domain in ModelDomain}
        valid_statuses = {status.value for status in CatalogueStatus}
        schema_version = int(payload.get("schema_version") or 0)
        for index, model in enumerate(models):
            if not isinstance(model, dict):
                raise ValueError(f"Model registry entry {index} must be an object")
            model_id = str(model.get("id") or "").strip()
            if not model_id:
                raise ValueError(f"Model registry entry {index} is missing id")
            if model_id in ids:
                raise ValueError(f"Duplicate model registry id: {model_id}")
            ids.add(model_id)

            if schema_version >= 3:
                missing = sorted(CATALOGUE_REQUIRED_FIELDS - set(model))
                if missing:
                    raise ValueError(f"Model registry entry {model_id} is missing: {', '.join(missing)}")
                unknown_domains = set(model.get("domains") or []) - valid_domains
                if unknown_domains:
                    raise ValueError(
                        f"Model registry entry {model_id} has unknown domains: {', '.join(sorted(unknown_domains))}"
                    )
                if model.get("catalogue_status") not in valid_statuses:
                    raise ValueError(
                        f"Model registry entry {model_id} has invalid catalogue_status: "
                        f"{model.get('catalogue_status')}"
                    )

            if schema_version >= 4:
                missing = sorted(CATALOGUE_V4_REQUIRED_FIELDS - set(model))
                if missing:
                    raise ValueError(f"Model registry entry {model_id} is missing: {', '.join(missing)}")

                for field_name in ("unsupported_controls", "provenance_requirements", "limitations"):
                    if not isinstance(model.get(field_name), list):
                        raise ValueError(f"Model registry entry {model_id} {field_name} must be a list")

                access = model.get("access")
                if not isinstance(access, dict):
                    raise ValueError(f"Model registry entry {model_id} access must be an object")
                for field_name in ("gated", "custom_code_required"):
                    if field_name not in access or access[field_name] not in {True, False, None}:
                        raise ValueError(
                            f"Model registry entry {model_id} access.{field_name} must be true, false, or null"
                        )

                evidence = model.get("evidence")
                if not isinstance(evidence, dict):
                    raise ValueError(f"Model registry entry {model_id} evidence must be an object")
                missing_evidence = sorted(CATALOGUE_EVIDENCE_CATEGORIES - set(evidence))
                if missing_evidence:
                    raise ValueError(
                        f"Model registry entry {model_id} evidence is missing: {', '.join(missing_evidence)}"
                    )
                for category in CATALOGUE_EVIDENCE_CATEGORIES:
                    urls = evidence.get(category)
                    if not isinstance(urls, list) or any(
                        not isinstance(url, str) or not url.startswith(("https://", "http://"))
                        for url in urls
                    ):
                        raise ValueError(
                            f"Model registry entry {model_id} evidence.{category} must be a list of HTTP URLs"
                        )

    def commercial_policy(self) -> dict[str, Any]:
        return self._read_json(self.commercial_policy_path)

    def descriptor(self, engine_id: str) -> EngineDescriptor:
        try:
            return self._descriptors[str(engine_id)]
        except KeyError as exc:
            raise KeyError(f"Unknown provider engine: {engine_id}") from exc

    def descriptors(self) -> tuple[EngineDescriptor, ...]:
        return tuple(self._descriptors.values())

    def script_descriptor_for_provider(self, provider_id: str) -> Optional[EngineDescriptor]:
        mapping = {
            "draft-local-qwen": "draft-local-qwen-script",
            "lm-studio-local": "lm-studio-script",
        }
        engine_id = mapping.get(str(provider_id or "").strip())
        return self._descriptors.get(engine_id) if engine_id else None

    def _model_map(self) -> dict[str, dict[str, Any]]:
        models = self.model_registry().get("models") or []
        return {
            str(model.get("id")): model
            for model in models
            if isinstance(model, dict) and model.get("id")
        }

    def model_record(self, model_id: str) -> Optional[dict[str, Any]]:
        """Return one registered model with normalized policy fields."""
        model = self._model_map().get(str(model_id or "").strip())
        if model is None:
            return None
        record = copy.deepcopy(model)
        record["commercial_status"] = _commercial_status(record).value
        record["redistribution_status"] = _redistribution_status(record).value
        return record

    @staticmethod
    def _catalogue_record(record: dict[str, Any]) -> dict[str, Any]:
        normalized = copy.deepcopy(record)
        repo_id = str(normalized.get("repo_id") or normalized.get("id") or "")
        normalized.setdefault("display_name", repo_id.rsplit("/", 1)[-1])
        normalized.setdefault("publisher", repo_id.split("/", 1)[0] if "/" in repo_id else "Unknown")
        normalized.setdefault("architecture", str(normalized.get("adapter_family") or "Unknown"))
        normalized.setdefault("capabilities", [])
        normalized.setdefault("languages", [])
        normalized.setdefault("controls", [])
        normalized.setdefault("unsupported_controls", [])
        normalized.setdefault("access", {"gated": None, "custom_code_required": None})
        normalized.setdefault("provenance_requirements", [])
        normalized.setdefault("limitations", [])
        normalized.setdefault(
            "evidence",
            {category: [] for category in sorted(CATALOGUE_EVIDENCE_CATEGORIES)},
        )
        normalized.setdefault("catalogue_status", CatalogueStatus.CATALOGUED.value)
        normalized.setdefault("operating_paths", ["catalogue_only"])
        normalized.setdefault("source_urls", [f"https://huggingface.co/{repo_id}"] if "/" in repo_id else [])
        normalized.setdefault(
            "resource_requirements",
            {
                "download_size_gb": None,
                "minimum_vram_gb": None,
                "recommended_vram_gb": None,
                "minimum_ram_gb": None,
                "evidence": "Not recorded yet.",
            },
        )
        normalized.setdefault("qualification", {"tested": False, "hardware": [], "evidence": ""})
        return normalized

    def catalogue_model(self, model_id: str) -> Optional[dict[str, Any]]:
        """Return one model using the same normalized shape as catalogue results."""

        record = self.model_record(model_id)
        return self._catalogue_record(record) if record is not None else None

    def catalogue(
        self,
        *,
        domain: str = "",
        status: str = "",
        commercial_status: str = "",
        language: str = "",
        query: str = "",
    ) -> dict[str, Any]:
        """Return the authoritative static catalogue with optional discovery filters."""

        models = [self.catalogue_model(model["id"]) for model in self.model_registry().get("models") or []]
        records = [model for model in models if model is not None]
        domain = str(domain or "").strip().lower()
        status = str(status or "").strip().lower()
        commercial_status = str(commercial_status or "").strip().lower()
        language = str(language or "").strip().lower()
        query = str(query or "").strip().lower()

        if domain:
            records = [record for record in records if domain in (record.get("domains") or [])]
        if status:
            records = [record for record in records if record.get("catalogue_status") == status]
        if commercial_status:
            records = [record for record in records if record.get("commercial_status") == commercial_status]
        if language:
            records = [
                record
                for record in records
                if language in {str(item).lower() for item in (record.get("languages") or [])}
            ]
        if query:
            records = [
                record
                for record in records
                if query in " ".join(
                    [
                        str(record.get("id") or ""),
                        str(record.get("display_name") or ""),
                        str(record.get("publisher") or ""),
                        str(record.get("repo_id") or ""),
                        str(record.get("architecture") or ""),
                        " ".join(record.get("capabilities") or []),
                    ]
                ).lower()
            ]

        records.sort(key=lambda record: (str(record.get("display_name") or "").lower(), record["id"]))
        domain_counts = {
            item.value: sum(item.value in (record.get("domains") or []) for record in records)
            for item in ModelDomain
        }
        status_counts = {
            item.value: sum(record.get("catalogue_status") == item.value for record in records)
            for item in CatalogueStatus
        }
        return {
            "models": records,
            "total": len(records),
            "filters": {
                "domain": domain,
                "status": status,
                "commercial_status": commercial_status,
                "language": language,
                "query": query,
            },
            "counts": {
                "domains": domain_counts,
                "statuses": status_counts,
            },
            "runtime_state_note": (
                "Installed and loaded are live runtime states and are intentionally not stored in the static catalogue."
            ),
        }

    def model_use_decision(self, engine_id: str, model_id: str) -> dict[str, Any]:
        descriptor = self.descriptor(engine_id)
        normalized_model_id = str(model_id or "").strip()
        model = self.model_record(normalized_model_id)
        if model is None:
            compatible = bool(descriptor.trusted_adapter and descriptor.accepts_user_models and normalized_model_id)
            return {
                "compatible": compatible,
                "runtime_selection_allowed": compatible,
                "runtime_selection_status": "allowed_with_notice" if compatible else "incompatible",
                "engine_id": descriptor.id,
                "model_id": normalized_model_id,
                "registered": False,
                "commercial_status": CommercialStatus.UNKNOWN.value,
                "redistribution_status": RedistributionStatus.UNKNOWN.value,
                "commercial_permission": False,
                "draft_to_take_distribution_approved": False,
                "warning": (
                    "This user-selected model can use the trusted adapter protocol, but its licence, "
                    "commercial rights, capabilities, and output quality have not been verified by Draft to Take."
                ),
            }

        compatible_adapters = set(model.get("compatible_adapter_ids") or [])
        compatible = descriptor.id in compatible_adapters or normalized_model_id in descriptor.model_ids
        commercial = _commercial_status(model)
        redistribution = _redistribution_status(model)
        distribution_approved = commercial == CommercialStatus.ALLOWED and redistribution not in {
            RedistributionStatus.BUNDLING_BLOCKED,
            RedistributionStatus.UNKNOWN,
        }
        return {
            "compatible": compatible,
            "runtime_selection_allowed": compatible,
            "runtime_selection_status": "allowed" if compatible else "incompatible",
            "engine_id": descriptor.id,
            "model_id": normalized_model_id,
            "registered": True,
            "commercial_status": commercial.value,
            "redistribution_status": redistribution.value,
            "commercial_permission": commercial == CommercialStatus.ALLOWED,
            "draft_to_take_distribution_approved": distribution_approved,
            "warning": str(model.get("notes") or ""),
        }

    def engine_record(self, engine_id: str) -> dict[str, Any]:
        descriptor = self.descriptor(engine_id)
        models = self._model_map()
        model_records = []
        for model_id in descriptor.model_ids:
            model = copy.deepcopy(models.get(model_id) or {"id": model_id, "decision": "unregistered"})
            model["commercial_status"] = _commercial_status(model).value
            model["redistribution_status"] = _redistribution_status(model).value
            model_records.append(model)
        return {**descriptor.as_dict(), "models": model_records}

    def snapshot(self) -> dict[str, Any]:
        model_registry = self.model_registry()
        policy = self.commercial_policy()
        return {
            "schema_version": 1,
            "source": {
                "model_registry": str(self.model_registry_path.relative_to(REPO_ROOT)).replace("\\", "/"),
                "commercial_policy": str(self.commercial_policy_path.relative_to(REPO_ROOT)).replace("\\", "/"),
            },
            "policy": {
                "release_freeze": copy.deepcopy(policy.get("release_freeze") or {}),
                "allow_arbitrary_python_plugins": bool(
                    (policy.get("provider_engine_policy") or {}).get("allow_arbitrary_python_plugins", False)
                ),
                "user_models_require_trusted_adapter": bool(
                    (policy.get("provider_engine_policy") or {}).get("user_models_require_trusted_adapter", True)
                ),
                "allow_compatible_user_models_with_notice": bool(
                    (policy.get("provider_engine_policy") or {}).get(
                        "allow_compatible_user_models_with_notice", True
                    )
                ),
                "unknown_user_model_runtime_blocked": bool(
                    (policy.get("provider_engine_policy") or {}).get(
                        "unknown_user_model_runtime_blocked", False
                    )
                ),
            },
            "engines": [self.engine_record(descriptor.id) for descriptor in self.descriptors()],
            "registered_model_count": len(model_registry.get("models") or []),
            "catalogue_statuses": [status.value for status in CatalogueStatus],
            "engine_domains": [domain.value for domain in EngineDomain],
            "model_domains": [domain.value for domain in ModelDomain],
        }


provider_registry = ProviderRegistry()

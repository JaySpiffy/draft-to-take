"""
Script Assistant service for provider-backed script drafting and targeted rewrites.
"""

import ast
import json
import math
import re
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib import error as urllib_error
from urllib import request as urllib_request

from ..config import settings
from ..core.app_paths import APP_SETTINGS_FILE, APP_SETTINGS_KEY_FILE
from ..core.vram_guard import wait_for_cuda_vram
from ..exceptions import ScriptAssistantError, ValidationError
from ..providers import provider_registry
from ..providers.adapters import OpenAICompatibleScriptAdapter
from ..providers.descriptors import ExecutionLocation
from ..providers.emotion_profiles import (
    ScriptEmotionProfile,
    StructuredOutputMode,
    resolve_script_emotion_profile,
)
from ..models import (
    EMOTION_VECTOR_DEFAULT_CALM,
    EMOTION_VECTOR_MAX_SUM,
    EMOTION_VECTOR_MAX_VALUE,
    INDEXTTS2_EMOTION_VECTOR_KEYS,
    normalize_indextts2_emotion_dict,
)

from cryptography.fernet import Fernet, InvalidToken


class ScriptAssistantService:
    """Persist provider settings and call OpenAI-compatible chat APIs."""

    def __init__(self, settings_path: Optional[Path] = None, secret_key_path: Optional[Path] = None):
        self.settings_path = Path(settings_path or APP_SETTINGS_FILE)
        self.secret_key_path = Path(secret_key_path or APP_SETTINGS_KEY_FILE)
        self.settings_path.parent.mkdir(parents=True, exist_ok=True)
        self.secret_key_path.parent.mkdir(parents=True, exist_ok=True)
        self._fernet: Optional[Fernet] = None
        self._local_model_lock = threading.Lock()
        self._local_model_load_lock = threading.RLock()
        self._local_model_usage: Dict[str, Dict[str, Any]] = {}
        self._vram_pressure_callbacks: List[Callable[[Dict[str, Any], str], Any]] = []
        script_llm_base_url = self._normalize_base_url(f"{settings.script_llm_service_url or 'http://script-llm:8030'}/v1")
        self.provider_presets = [
            {
                "id": "draft-local-qwen",
                "label": "Draft to Take Local Script AI",
                "description": "Use Draft to Take's managed local GGUF provider for writing, rewrites, and model-qualified emotion detection. Models can use different prompt and structured-output contracts.",
                "base_url": script_llm_base_url,
                "requires_api_key": False,
                "model_required": True,
                "managed_local": True,
            },
            {
                "id": "lm-studio-local",
                "label": "LM Studio (Local)",
                "description": "Use LM Studio's local server for script writing. When the backend runs in Docker, localhost is routed back to the host automatically.",
                "base_url": "http://127.0.0.1:1234/v1",
                "requires_api_key": False,
                "model_required": True,
                "managed_local": True,
            },
            {
                "id": "openai-cloud",
                "label": "Hosted OpenAI-Compatible",
                "description": "Use a hosted OpenAI-compatible API with your own key.",
                "base_url": "https://api.openai.com/v1",
                "requires_api_key": True,
                "model_required": True,
            },
            {
                "id": "custom-openai-compatible",
                "label": "Custom OpenAI-Compatible",
                "description": "Point the script writer at another compatible endpoint.",
                "base_url": "",
                "requires_api_key": False,
                "model_required": True,
            },
        ]
        self.provider_map = {preset["id"]: preset for preset in self.provider_presets}
        for preset in self.provider_presets:
            descriptor = provider_registry.script_descriptor_for_provider(preset["id"])
            if descriptor is not None:
                preset["provider_engine_id"] = descriptor.id
                preset["adapter_family"] = descriptor.adapter_family
                preset["capabilities"] = list(descriptor.capabilities)

    def set_vram_pressure_callbacks(self, callbacks: Optional[List[Callable[[Dict[str, Any], str], Any]]] = None) -> None:
        """Register app-level model evictors used before local LLM loads."""
        self._vram_pressure_callbacks = [callback for callback in (callbacks or []) if callable(callback)]

    def _run_vram_pressure_callbacks(self, snapshot: Dict[str, Any], reason: str) -> List[Dict[str, Any]]:
        events: List[Dict[str, Any]] = []
        for callback in self._vram_pressure_callbacks:
            try:
                result = callback(snapshot, reason)
                if isinstance(result, list):
                    events.extend(item for item in result if isinstance(item, dict))
                elif isinstance(result, dict):
                    events.append(result)
            except Exception as exc:
                events.append({"status": "callback-error", "reason": reason, "error": str(exc)})
        return events

    def _get_cipher(self) -> Fernet:
        if self._fernet is not None:
            return self._fernet

        if self.secret_key_path.exists():
            key = self.secret_key_path.read_text(encoding="utf-8").strip().encode("utf-8")
        else:
            key = Fernet.generate_key()
            self.secret_key_path.write_text(key.decode("utf-8"), encoding="utf-8")
            try:
                self.secret_key_path.chmod(0o600)
            except OSError:
                pass

        self._fernet = Fernet(key)
        return self._fernet

    def _encrypt_api_key(self, api_key: str) -> str:
        cleaned = str(api_key or "").strip()
        if not cleaned:
            return ""
        return self._get_cipher().encrypt(cleaned.encode("utf-8")).decode("utf-8")

    def _decrypt_api_key(self, encrypted_api_key: str) -> str:
        cleaned = str(encrypted_api_key or "").strip()
        if not cleaned:
            return ""
        try:
            return self._get_cipher().decrypt(cleaned.encode("utf-8")).decode("utf-8")
        except InvalidToken as exc:
            raise ScriptAssistantError(
                "Saved API key could not be decrypted.",
                {"path": str(self.secret_key_path)},
                status_code=500,
            ) from exc

    def _is_lm_studio_local(self, config: Dict[str, Any]) -> bool:
        descriptor = provider_registry.script_descriptor_for_provider(config.get("provider_id"))
        return bool(descriptor and descriptor.execution_location == ExecutionLocation.USER_MANAGED_LOCAL)

    def _is_draft_local_qwen(self, config: Dict[str, Any]) -> bool:
        descriptor = provider_registry.script_descriptor_for_provider(config.get("provider_id"))
        return bool(descriptor and descriptor.execution_location == ExecutionLocation.LOCAL_SIDECAR)

    def _is_managed_local_provider(self, config: Dict[str, Any]) -> bool:
        descriptor = provider_registry.script_descriptor_for_provider(config.get("provider_id"))
        if descriptor is not None:
            return descriptor.execution_location in {
                ExecutionLocation.LOCAL_SIDECAR,
                ExecutionLocation.USER_MANAGED_LOCAL,
            }
        provider_id = str(config.get("provider_id") or "").strip()
        return bool(self.provider_map.get(provider_id, {}).get("managed_local"))

    def _managed_local_provider_label(self, config: Dict[str, Any]) -> str:
        preset = self.provider_map.get(str(config.get("provider_id") or "").strip(), {})
        return str(preset.get("label") or "Local script model").strip()

    def _get_native_base_url(self, config: Dict[str, Any]) -> str:
        base_url = self._get_request_base_url(config).rstrip("/")
        if base_url.endswith("/api/v1"):
            return base_url[: -len("/api/v1")]
        if base_url.endswith("/v1"):
            return base_url[: -len("/v1")]
        return base_url

    def _is_running_in_docker(self) -> bool:
        return Path("/.dockerenv").exists()

    def _resolve_portable_local_base_url(self, provider_id: str, base_url: str) -> str:
        cleaned = self._normalize_base_url(base_url)
        if provider_id != "draft-local-qwen" or not cleaned:
            return cleaned

        managed_default = self._normalize_base_url(
            self.provider_map.get("draft-local-qwen", {}).get("base_url", "")
        )
        if not managed_default:
            return cleaned

        in_docker = self._is_running_in_docker()
        lower = cleaned.lower()
        if not in_docker and lower.startswith(("http://script-llm:8030", "https://script-llm:8030")):
            return managed_default
        if in_docker and lower.startswith(("http://127.0.0.1:8030", "http://localhost:8030")):
            return managed_default
        return cleaned

    def _get_request_base_url(self, config: Dict[str, Any]) -> str:
        provider_id = str(config.get("provider_id") or "").strip()
        base_url = self._resolve_portable_local_base_url(
            provider_id,
            str(config.get("base_url") or "").rstrip("/"),
        )
        if not self._is_lm_studio_local(config):
            return base_url
        if not self._is_running_in_docker():
            return base_url

        replacements = {
            "http://127.0.0.1": "http://host.docker.internal",
            "https://127.0.0.1": "https://host.docker.internal",
            "http://localhost": "http://host.docker.internal",
            "https://localhost": "https://host.docker.internal",
        }
        for source, replacement in replacements.items():
            if base_url.startswith(source):
                return replacement + base_url[len(source):]
        return base_url

    def _default_settings(self) -> Dict[str, Any]:
        default_script_llm_base_url = self.provider_map["draft-local-qwen"]["base_url"]
        return {
            "provider_id": "draft-local-qwen",
            "base_url": default_script_llm_base_url,
            "model": "",
            "api_key": "",
            "temperature": 0.7,
            "max_completion_tokens": 900,
            "request_timeout_seconds": 60,
            "local_auto_load_model": True,
            "local_unload_after_request": True,
            "local_context_window": 10000,
            "script_canvas_auto_detect_emotions": True,
            "script_canvas_ai_thread_enabled": False,
            "updated_at": None,
        }

    def _load_store(self) -> Dict[str, Any]:
        if not self.settings_path.exists():
            return {}

        try:
            raw = self.settings_path.read_text(encoding="utf-8").strip()
        except OSError as exc:
            raise ScriptAssistantError("Could not read app settings file", {"path": str(self.settings_path), "error": str(exc)})

        if not raw:
            return {}

        try:
            data = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise ScriptAssistantError("App settings file is not valid JSON", {"path": str(self.settings_path), "error": str(exc)})

        return data if isinstance(data, dict) else {}

    def _write_store(self, store: Dict[str, Any]) -> None:
        try:
            self.settings_path.write_text(json.dumps(store, indent=2, sort_keys=True), encoding="utf-8")
        except OSError as exc:
            raise ScriptAssistantError("Could not write app settings file", {"path": str(self.settings_path), "error": str(exc)})

    def _mask_api_key(self, api_key: str) -> Optional[str]:
        cleaned = str(api_key or "").strip()
        if not cleaned:
            return None
        if len(cleaned) <= 8:
            return "*" * len(cleaned)
        return f"{cleaned[:4]}{'*' * max(4, len(cleaned) - 8)}{cleaned[-4:]}"

    def _normalize_provider_id(self, provider_id: str) -> str:
        cleaned = str(provider_id or "").strip()
        if cleaned in self.provider_map:
            return cleaned
        return "custom-openai-compatible"

    def _normalize_base_url(self, base_url: str) -> str:
        cleaned = str(base_url or "").strip()
        if not cleaned:
            return ""
        if "://" not in cleaned:
            cleaned = f"http://{cleaned}"
        return cleaned.rstrip("/")

    def _coerce_float(self, value: Any, default: float, minimum: float, maximum: float) -> float:
        try:
            numeric = float(value)
        except (TypeError, ValueError):
            numeric = default
        return max(minimum, min(maximum, numeric))

    def _coerce_int(self, value: Any, default: int, minimum: int, maximum: int) -> int:
        try:
            numeric = int(value)
        except (TypeError, ValueError):
            numeric = default
        return max(minimum, min(maximum, numeric))

    def _get_stored_settings(self) -> Dict[str, Any]:
        store = self._load_store()
        stored = store.get("script_assistant") if isinstance(store.get("script_assistant"), dict) else {}
        stored = dict(stored)
        encrypted_api_key = stored.pop("api_key_encrypted", "")
        if encrypted_api_key and not stored.get("api_key"):
            stored["api_key"] = self._decrypt_api_key(encrypted_api_key)
        return self._normalize_settings(stored, self._default_settings())

    def _normalize_settings(self, payload: Dict[str, Any], existing: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        existing_settings = dict(existing or self._default_settings())
        payload = payload or {}

        provider_id = self._normalize_provider_id(payload.get("provider_id") or existing_settings.get("provider_id"))
        preset = self.provider_map[provider_id]

        base_url = payload.get("base_url")
        if base_url is None or not str(base_url).strip():
            base_url = existing_settings.get("base_url") or preset.get("base_url", "")
        base_url = self._normalize_base_url(base_url)
        if not base_url and preset.get("base_url"):
            base_url = self._normalize_base_url(preset["base_url"])
        base_url = self._resolve_portable_local_base_url(provider_id, base_url)

        incoming_api_key = payload.get("api_key")
        clear_api_key = bool(payload.get("clear_api_key"))
        if incoming_api_key is None:
            api_key = "" if clear_api_key else str(existing_settings.get("api_key") or "")
        else:
            cleaned_api_key = str(incoming_api_key).strip()
            if cleaned_api_key:
                api_key = cleaned_api_key
            else:
                api_key = "" if clear_api_key else str(existing_settings.get("api_key") or "")

        normalized = {
            "provider_id": provider_id,
            "base_url": base_url,
            "model": str(payload.get("model") if payload.get("model") is not None else existing_settings.get("model") or "").strip(),
            "api_key": api_key,
            "temperature": self._coerce_float(payload.get("temperature", existing_settings.get("temperature", 0.7)), 0.7, 0.0, 2.0),
            "max_completion_tokens": self._coerce_int(payload.get("max_completion_tokens", existing_settings.get("max_completion_tokens", 900)), 900, 128, 4000),
            "request_timeout_seconds": self._coerce_int(payload.get("request_timeout_seconds", existing_settings.get("request_timeout_seconds", 60)), 60, 5, 300),
            "local_context_window": self._coerce_int(payload.get("local_context_window", existing_settings.get("local_context_window", 10000)), 10000, 1024, 131072),
            "local_auto_load_model": bool(
                payload.get("local_auto_load_model")
                if payload.get("local_auto_load_model") is not None
                else existing_settings.get("local_auto_load_model", True)
            ),
            "local_unload_after_request": bool(
                payload.get("local_unload_after_request")
                if payload.get("local_unload_after_request") is not None
                else existing_settings.get("local_unload_after_request", True)
            ),
            "script_canvas_auto_detect_emotions": bool(
                payload.get("script_canvas_auto_detect_emotions")
                if payload.get("script_canvas_auto_detect_emotions") is not None
                else existing_settings.get("script_canvas_auto_detect_emotions", True)
            ),
            "script_canvas_ai_thread_enabled": bool(
                payload.get("script_canvas_ai_thread_enabled")
                if payload.get("script_canvas_ai_thread_enabled") is not None
                else existing_settings.get("script_canvas_ai_thread_enabled", False)
            ),
            "updated_at": payload.get("updated_at") or existing_settings.get("updated_at"),
        }

        if not normalized["base_url"]:
            raise ValidationError("Choose a provider base URL for the script assistant.")

        return normalized

    def _build_settings_view(self, config: Dict[str, Any]) -> Dict[str, Any]:
        preset = self.provider_map.get(config.get("provider_id"), self.provider_map["custom-openai-compatible"])
        return {
            "provider_id": config.get("provider_id"),
            "base_url": config.get("base_url"),
            "model": config.get("model"),
            "temperature": config.get("temperature"),
            "max_completion_tokens": config.get("max_completion_tokens"),
            "request_timeout_seconds": config.get("request_timeout_seconds"),
            "local_auto_load_model": bool(config.get("local_auto_load_model", True)),
            "local_unload_after_request": bool(config.get("local_unload_after_request", True)),
            "local_context_window": int(config.get("local_context_window") or 10000),
            "script_canvas_auto_detect_emotions": bool(config.get("script_canvas_auto_detect_emotions", True)),
            "script_canvas_ai_thread_enabled": bool(config.get("script_canvas_ai_thread_enabled", False)),
            "api_key_configured": bool(config.get("api_key")),
            "api_key_hint": self._mask_api_key(config.get("api_key")),
            "provider_requires_api_key": bool(preset.get("requires_api_key")),
            "updated_at": config.get("updated_at"),
        }

    def get_provider_presets(self) -> List[Dict[str, Any]]:
        return [dict(preset) for preset in self.provider_presets]

    def get_settings(self) -> Dict[str, Any]:
        return self._build_settings_view(self._get_stored_settings())

    def save_settings(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        stored_settings = self._get_stored_settings()
        normalized = self._normalize_settings(payload, stored_settings)
        normalized["updated_at"] = datetime.now(timezone.utc).isoformat()

        store = self._load_store()
        persisted = dict(normalized)
        persisted["api_key_encrypted"] = self._encrypt_api_key(normalized.get("api_key") or "")
        persisted.pop("api_key", None)
        store["script_assistant"] = persisted
        self._write_store(store)
        return self._build_settings_view(normalized)

    def _resolve_runtime_config(self, override: Optional[Dict[str, Any]] = None, require_model: bool = True) -> Dict[str, Any]:
        config = self._get_stored_settings()
        if override:
            config = self._normalize_settings(override, config)

        preset = self.provider_map.get(config["provider_id"], self.provider_map["custom-openai-compatible"])
        if preset.get("requires_api_key") and not config.get("api_key"):
            raise ValidationError("This provider needs an API key. Add one in Settings first.")
        if require_model and self._is_managed_local_provider(config) and not config.get("model"):
            config["model"] = self._resolve_default_managed_local_model_id(config)
        if require_model and not config.get("model"):
            raise ValidationError("Choose a script model in Settings before generating or rewriting.")
        return config

    def _provider_selection_from_payload(self, payload: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        selection = (payload or {}).get("provider_selection")
        if not isinstance(selection, dict):
            return None

        normalized = {
            key: str(selection.get(key) or "").strip()
            for key in ("provider_id", "base_url", "model")
        }
        if not normalized["provider_id"] and not normalized["base_url"] and not normalized["model"]:
            return None
        return normalized

    def _registered_script_model_id(self, config: Dict[str, Any], model_id: str) -> str:
        selected = str(model_id or "").strip()
        if not selected:
            return ""

        normalized = selected.replace("\\", "/").rstrip("/").lower()
        basename = normalized.rsplit("/", 1)[-1]
        for record in provider_registry.catalogue(domain="script_ai").get("models", []):
            if not isinstance(record, dict):
                continue
            registry_id = str(record.get("id") or "").strip()
            aliases = {
                registry_id.lower(),
                str(record.get("repo_id") or "").strip().lower(),
                str(record.get("filename") or "").strip().lower(),
            }
            aliases.discard("")
            if normalized in aliases or basename in aliases:
                return registry_id
        return selected

    def _script_model_policy(self, config: Dict[str, Any], model_id: str) -> Optional[Dict[str, Any]]:
        descriptor = provider_registry.script_descriptor_for_provider(config.get("provider_id"))
        if descriptor is None or not str(model_id or "").strip():
            return None

        registry_model_id = self._registered_script_model_id(config, model_id)
        decision = provider_registry.model_use_decision(descriptor.id, registry_model_id)
        registry_record = provider_registry.model_record(registry_model_id) or {}
        return {
            **decision,
            "selected_model_id": str(model_id or "").strip(),
            "registry_model_id": registry_model_id,
            "license": registry_record.get("license"),
            "support_status": registry_record.get("support_status"),
        }

    def _resolve_default_managed_local_model_id(self, config: Dict[str, Any]) -> str:
        configured_model = str(config.get("model") or "").strip()
        if configured_model:
            return configured_model

        native_base_url = self._get_native_base_url(config)
        try:
            model_info = self.list_local_models(override={**config, "model": ""})
            models = model_info.get("models") if isinstance(model_info, dict) else []
            loaded_model = next(
                (
                    str(model.get("id") or "").strip()
                    for model in models
                    if isinstance(model, dict) and model.get("loaded_instances")
                ),
                "",
            )
            if loaded_model:
                return loaded_model
            first_model = next(
                (
                    str(model.get("id") or "").strip()
                    for model in models
                    if isinstance(model, dict) and str(model.get("id") or "").strip()
                ),
                "",
            )
            if first_model:
                return first_model
        except Exception:
            # The managed sidecar can still auto-download the configured default;
            # fall through to an explicit filename so the backend owns the load.
            pass

        if self._is_lm_studio_local(config):
            try:
                data = self._send_json_request("GET", f"{self._get_request_base_url(config)}/models", config)
                for item in data.get("data", []):
                    model_id = str((item or {}).get("id") or "").strip() if isinstance(item, dict) else ""
                    if model_id:
                        return model_id
            except Exception:
                return ""
            return ""

        try:
            health = self._send_json_request("GET", f"{native_base_url}/health", config)
            download = health.get("download") if isinstance(health, dict) else {}
            filename = str((download or {}).get("filename") or "").strip()
            if filename:
                return filename
            active_model = str((health or {}).get("active_model") or "").strip()
            if active_model:
                return active_model
        except Exception:
            pass

        return str(settings.script_llm_default_model or "Qwen3-8B-Q4_K_M.gguf").strip()

    def _build_headers(self, config: Dict[str, Any]) -> Dict[str, str]:
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        if config.get("api_key"):
            headers["Authorization"] = f"Bearer {config['api_key']}"
        return headers

    def _extract_error_message(self, raw_body: str) -> str:
        if not raw_body:
            return "Provider request failed"
        try:
            payload = json.loads(raw_body)
        except json.JSONDecodeError:
            return raw_body.strip()

        error_payload = payload.get("error")
        if isinstance(error_payload, dict):
            return str(error_payload.get("message") or error_payload.get("code") or raw_body).strip()
        if isinstance(error_payload, str):
            return error_payload.strip()
        if payload.get("message"):
            return str(payload["message"]).strip()
        if payload.get("detail"):
            return str(payload["detail"]).strip()
        return raw_body.strip()

    def _send_json_request(
        self,
        method: str,
        url: str,
        config: Dict[str, Any],
        payload: Optional[Dict[str, Any]] = None,
        timeout_seconds: Optional[float] = None,
    ) -> Dict[str, Any]:
        body = None if payload is None else json.dumps(payload).encode("utf-8")
        request = urllib_request.Request(url, data=body, method=method, headers=self._build_headers(config))
        try:
            timeout = float(timeout_seconds if timeout_seconds is not None else config["request_timeout_seconds"])
        except (TypeError, ValueError):
            timeout = 60.0

        try:
            with urllib_request.urlopen(request, timeout=timeout) as response:
                raw_body = response.read().decode("utf-8", errors="replace")
        except urllib_error.HTTPError as exc:
            raw_body = exc.read().decode("utf-8", errors="replace")
            message = self._extract_error_message(raw_body) or f"HTTP {exc.code}"
            raise ScriptAssistantError(message, {"status_code": exc.code, "url": url})
        except urllib_error.URLError as exc:
            raise ScriptAssistantError(
                "Could not reach the script provider. Check the base URL and make sure the server is running.",
                {"url": url, "reason": str(exc.reason)},
            )
        except TimeoutError:
            raise ScriptAssistantError("The script provider timed out before replying.", {"url": url})

        if not raw_body.strip():
            return {}

        try:
            data = json.loads(raw_body)
        except json.JSONDecodeError as exc:
            raise ScriptAssistantError("Provider returned invalid JSON.", {"url": url, "error": str(exc)})

        return data if isinstance(data, dict) else {}

    def list_models(self, override: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        config = self._resolve_runtime_config(override=override, require_model=False)
        if self._is_managed_local_provider(config):
            try:
                return self.list_local_models(override=config)
            except ScriptAssistantError:
                if not self._is_lm_studio_local(config):
                    raise

        request_base_url = self._get_request_base_url(config)
        data = self._send_json_request("GET", f"{request_base_url}/models", config)
        model_entries = []
        for item in data.get("data", []):
            if not isinstance(item, dict):
                continue
            model_id = str(item.get("id") or "").strip()
            if not model_id:
                continue
            model_entries.append(
                {
                    "id": model_id,
                    "label": model_id,
                    "owned_by": item.get("owned_by"),
                    "model_policy": self._script_model_policy(config, model_id),
                }
            )

        return {
            "models": model_entries,
            "active_model": config.get("model", ""),
            "effective_base_url": request_base_url,
        }

    def list_local_models(self, override: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        config = self._resolve_runtime_config(override=override, require_model=False)
        if not self._is_managed_local_provider(config):
            raise ValidationError("Local model management is only available for Draft to Take Local Script AI or LM Studio.")

        native_base_url = self._get_native_base_url(config)
        data = self._send_json_request("GET", f"{native_base_url}/api/v1/models", config)
        model_entries: List[Dict[str, Any]] = []
        loaded_model_entries: List[Dict[str, Any]] = []

        for item in data.get("models", []):
            if not isinstance(item, dict):
                continue

            if str(item.get("type") or "").strip().lower() != "llm":
                continue

            key = str(item.get("key") or "").strip()
            if not key:
                continue

            loaded_instances = item.get("loaded_instances") or []
            normalized_instances = []
            for loaded in loaded_instances:
                if isinstance(loaded, dict):
                    normalized_instance_id = str(loaded.get("instance_id") or loaded.get("id") or key).strip()
                    usage_state = self._local_model_usage.get(normalized_instance_id) or {}
                    normalized_instances.append(
                        {
                            "instance_id": normalized_instance_id,
                            "status": str(loaded.get("status") or "loaded").strip(),
                            "load_config": loaded.get("load_config") if isinstance(loaded.get("load_config"), dict) else None,
                            "auto_loaded": bool(usage_state.get("auto_loaded")),
                        }
                    )
                elif isinstance(loaded, str):
                    normalized_instance_id = loaded.strip()
                    usage_state = self._local_model_usage.get(normalized_instance_id) or {}
                    normalized_instances.append(
                        {
                            "instance_id": normalized_instance_id,
                            "status": "loaded",
                            "load_config": None,
                            "auto_loaded": bool(usage_state.get("auto_loaded")),
                        }
                    )

            entry = {
                "id": key,
                "label": str(item.get("display_name") or key).strip(),
                "publisher": item.get("publisher"),
                "architecture": item.get("architecture"),
                "quantization_label": (item.get("quantization") or {}).get("name") if isinstance(item.get("quantization"), dict) else None,
                "bits_per_weight": (item.get("quantization") or {}).get("bits_per_weight") if isinstance(item.get("quantization"), dict) else None,
                "params_string": item.get("params_string"),
                "size_bytes": item.get("size_bytes"),
                "max_context_length": item.get("max_context_length"),
                "format": item.get("format"),
                "capabilities": item.get("capabilities") if isinstance(item.get("capabilities"), dict) else {},
                "is_loaded": bool(normalized_instances),
                "loaded_instances": normalized_instances,
                "model_policy": self._script_model_policy(config, key),
            }
            model_entries.append(entry)
            if entry["is_loaded"]:
                loaded_model_entries.append(entry)

        active_model = config.get("model") or ""
        if not active_model and loaded_model_entries:
            active_model = loaded_model_entries[0]["id"]

        return {
            "models": model_entries,
            "active_model": active_model,
            "loaded_model_count": len(loaded_model_entries),
            "loaded_models": loaded_model_entries,
            "provider_id": config["provider_id"],
            "base_url": config["base_url"],
            "native_base_url": native_base_url,
            "effective_base_url": self._get_request_base_url(config),
        }

    def load_local_model(self, override: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        config = self._resolve_runtime_config(override=override, require_model=True)
        if not self._is_managed_local_provider(config):
            raise ValidationError("Local model loading is only available for Draft to Take Local Script AI or LM Studio.")

        native_base_url = self._get_native_base_url(config)
        payload = {
            "model": config["model"],
            "echo_load_config": True,
        }
        context_window = int(config.get("local_context_window") or 0)
        if context_window > 0:
            payload["load_config"] = {"context_length": context_window}
        with self._local_model_load_lock:
            if not bool((override or {}).get("skip_vram_guard")):
                model_info = self.list_local_models(override=config)
                model_entry = self._find_local_model_entry(model_info, config["model"])
                loaded_instances = model_entry.get("loaded_instances") if isinstance(model_entry, dict) else []
                if not loaded_instances:
                    self._prepare_vram_for_local_model_load(config, model_entry)
        result = self._send_json_request(
            "POST",
            f"{native_base_url}/api/v1/models/load",
            config,
            payload=payload,
            timeout_seconds=max(settings.script_llm_service_timeout, settings.script_llm_load_timeout_seconds),
        )
        return {
            "provider_id": config["provider_id"],
            "base_url": config["base_url"],
            "native_base_url": native_base_url,
            "effective_base_url": self._get_request_base_url(config),
            "model": config["model"],
            "instance_id": result.get("instance_id") or config["model"],
            "status": result.get("status") or "loaded",
            "load_time_seconds": result.get("load_time_seconds"),
            "load_config": result.get("load_config") if isinstance(result.get("load_config"), dict) else None,
        }

    def unload_local_model(self, override: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        config = self._resolve_runtime_config(override=override, require_model=False)
        if not self._is_managed_local_provider(config):
            raise ValidationError("Local model unloading is only available for Draft to Take Local Script AI or LM Studio.")

        instance_id = str((override or {}).get("instance_id") or config.get("model") or "").strip()
        if not instance_id:
            raise ValidationError("Choose a loaded local script model before unloading it.")

        native_base_url = self._get_native_base_url(config)
        result = self._send_json_request(
            "POST",
            f"{native_base_url}/api/v1/models/unload",
            config,
            payload={"instance_id": instance_id},
        )
        status = str(result.get("status") or "unloaded").strip().lower()
        if status == "busy":
            return {
                "provider_id": config["provider_id"],
                "base_url": config["base_url"],
                "native_base_url": native_base_url,
                "effective_base_url": self._get_request_base_url(config),
                "instance_id": result.get("instance_id") or instance_id,
                "status": "busy",
                "active_requests": int(result.get("active_requests") or 0),
            }
        with self._local_model_lock:
            self._local_model_usage.pop(instance_id, None)
        return {
            "provider_id": config["provider_id"],
            "base_url": config["base_url"],
            "native_base_url": native_base_url,
            "effective_base_url": self._get_request_base_url(config),
            "instance_id": result.get("instance_id") or instance_id,
            "status": status or "unloaded",
        }

    def test_provider(self, override: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        config = self._resolve_runtime_config(override=override, require_model=False)
        model_info = self.list_models(override=config)
        models = model_info.get("models", [])
        return {
            "connected": True,
            "provider_id": config["provider_id"],
            "base_url": config["base_url"],
            "effective_base_url": model_info.get("effective_base_url", self._get_request_base_url(config)),
            "model_count": len(models),
            "models": models[:50],
            "active_model": config.get("model") or (models[0]["id"] if models else ""),
            "loaded_model_count": model_info.get("loaded_model_count", 0),
            "loaded_models": model_info.get("loaded_models", [])[:10],
        }

    def _normalize_message_content(self, content: Any) -> str:
        if isinstance(content, str):
            return content
        if isinstance(content, list):
            text_chunks = []
            for item in content:
                if isinstance(item, dict) and item.get("type") == "text":
                    text_chunks.append(str(item.get("text") or ""))
            return "\n".join(chunk for chunk in text_chunks if chunk)
        return ""

    def _strip_markdown_fences(self, text: str) -> str:
        cleaned = str(text or "").strip()
        cleaned = re.sub(r"<think>.*?</think>", "", cleaned, flags=re.IGNORECASE | re.DOTALL).strip()
        if cleaned.startswith("```") and cleaned.endswith("```"):
            lines = cleaned.splitlines()
            if len(lines) >= 2:
                cleaned = "\n".join(lines[1:-1]).strip()
        return cleaned

    def _find_local_model_entry(self, model_info: Dict[str, Any], model_id: str) -> Optional[Dict[str, Any]]:
        for item in model_info.get("models", []):
            if not isinstance(item, dict):
                continue
            if str(item.get("id") or "").strip() == model_id:
                return item
        return None

    def _get_local_model_usage_state(self, instance_id: str) -> Dict[str, Any]:
        with self._local_model_lock:
            return dict(self._local_model_usage.get(instance_id) or {})

    def get_active_local_model_session_count(self) -> int:
        """Return how many managed local script-model requests Draft to Take is actively using."""
        with self._local_model_lock:
            return sum(
                max(0, int((usage_state or {}).get("count") or 0))
                for usage_state in self._local_model_usage.values()
            )

    def _estimate_local_model_required_mb(
        self,
        model_entry: Optional[Dict[str, Any]],
        config: Dict[str, Any],
    ) -> int:
        minimum_mb = max(0, int(settings.vram_guard_llm_min_free_mb or 0))
        size_mb = 0.0
        if isinstance(model_entry, dict):
            try:
                size_mb = max(0.0, float(model_entry.get("size_bytes") or 0) / (1024 * 1024))
            except (TypeError, ValueError):
                size_mb = 0.0

        estimated_mb = int(size_mb * 1.10) + (512 if size_mb else 0)
        try:
            context_window = int(config.get("local_context_window") or 0)
        except (TypeError, ValueError):
            context_window = 0
        if context_window > 8192:
            estimated_mb += min(2048, int((context_window - 8192) / 1024) * 128)
        return max(minimum_mb, estimated_mb)

    def unload_idle_local_models(
        self,
        override: Optional[Dict[str, Any]] = None,
        *,
        keep_model_id: str = "",
        reason: str = "vram-pressure",
        unload_manual: Optional[bool] = None,
    ) -> Dict[str, Any]:
        """
        Unload managed local script models that Draft to Take auto-loaded and no longer uses.

        Manually loaded models are left alone by default so the app does not
        surprise the user or another local workflow.
        """
        config = self._resolve_runtime_config(override=override, require_model=False)
        if not self._is_managed_local_provider(config):
            return {
                "status": "skipped",
                "reason": "not-managed-local-provider",
                "unloaded": [],
                "blocked": [],
                "skipped": [],
            }
        if not settings.vram_guard_unload_idle_lm_studio:
            return {
                "status": "disabled",
                "reason": reason,
                "unloaded": [],
                "blocked": [],
                "skipped": [],
            }

        allow_manual = bool(settings.vram_guard_unload_manual_lm_studio if unload_manual is None else unload_manual)
        keep_key = str(keep_model_id or "").strip().lower()
        unloaded: List[Dict[str, Any]] = []
        blocked: List[Dict[str, Any]] = []
        skipped: List[Dict[str, Any]] = []

        with self._local_model_load_lock:
            model_info = self.list_local_models(override=config)
            native_base_url = self._get_native_base_url(config)

            for model_entry in model_info.get("loaded_models", []):
                if not isinstance(model_entry, dict):
                    continue
                model_id = str(model_entry.get("id") or "").strip()
                for instance in model_entry.get("loaded_instances") or []:
                    if not isinstance(instance, dict):
                        continue
                    instance_id = str(instance.get("instance_id") or model_id).strip()
                    if not instance_id:
                        continue
                    if keep_key and keep_key in {model_id.lower(), instance_id.lower()}:
                        skipped.append({"model": model_id, "instance_id": instance_id, "status": "kept-target"})
                        continue

                    usage_state = self._get_local_model_usage_state(instance_id)
                    active_count = max(0, int(usage_state.get("count") or 0))
                    auto_loaded = bool(usage_state.get("auto_loaded") or instance.get("auto_loaded"))
                    if active_count:
                        blocked.append(
                            {
                                "model": model_id,
                                "instance_id": instance_id,
                                "active_sessions": active_count,
                                "status": "in-use",
                            }
                        )
                        continue
                    if not auto_loaded and not allow_manual:
                        skipped.append({"model": model_id, "instance_id": instance_id, "status": "manual-load"})
                        continue

                    result = self._send_json_request(
                        "POST",
                        f"{native_base_url}/api/v1/models/unload",
                        config,
                        payload={"instance_id": instance_id},
                    )
                    result_status = str(result.get("status") or "unloaded").strip().lower()
                    if result_status == "busy":
                        blocked.append(
                            {
                                "model": model_id,
                                "instance_id": result.get("instance_id") or instance_id,
                                "active_requests": int(result.get("active_requests") or 0),
                                "status": "busy",
                            }
                        )
                        continue
                    with self._local_model_lock:
                        self._local_model_usage.pop(instance_id, None)
                    unloaded.append(
                        {
                            "model": model_id,
                            "instance_id": result.get("instance_id") or instance_id,
                            "status": result_status or "unloaded",
                        }
                    )

        return {
            "status": "ok",
            "reason": reason,
            "unloaded": unloaded,
            "blocked": blocked,
            "skipped": skipped,
        }

    def _prepare_vram_for_local_model_load(
        self,
        config: Dict[str, Any],
        model_entry: Optional[Dict[str, Any]],
    ) -> Optional[Dict[str, Any]]:
        if not settings.vram_guard_enabled:
            return None

        model_id = str(config.get("model") or "").strip()
        required_mb = self._estimate_local_model_required_mb(model_entry, config)

        def _on_pressure(snapshot: Dict[str, Any]) -> Dict[str, Any]:
            result = self.unload_idle_local_models(
                override=config,
                keep_model_id=model_id,
                reason="before-llm-load",
            )
            external_events = self._run_vram_pressure_callbacks(snapshot, "before-llm-load")
            return {
                "status": "idle-llm-eviction",
                "free_mb_before": snapshot.get("free_mb"),
                "unloaded_count": len(result.get("unloaded") or []),
                "blocked_count": len(result.get("blocked") or []),
                "skipped_count": len(result.get("skipped") or []),
                "details": result,
                "external_events": external_events,
            }

        readiness = wait_for_cuda_vram(
            min_free_mb=required_mb,
            reason=f"Local script model load: {model_id}",
            on_pressure=_on_pressure,
        )
        if not readiness.get("ready", True):
            raise ScriptAssistantError(
                "Not enough free GPU VRAM to load the selected local script model. "
                "Draft to Take unloaded idle app-managed models where it safely could; "
                "active or manually loaded models are still using VRAM.",
                details={
                    "model": model_id,
                    "required_free_mb": required_mb,
                    "active_local_model_sessions": self.get_active_local_model_session_count(),
                    "vram_guard": readiness,
                },
            )
        return readiness

    def _begin_local_model_session(self, config: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        if not self._is_managed_local_provider(config):
            return None

        model_id = str(config.get("model") or "").strip()
        if not model_id:
            return None

        try:
            with self._local_model_load_lock:
                model_info = self.list_local_models(override=config)
                model_entry = self._find_local_model_entry(model_info, model_id)
                loaded_instances = model_entry.get("loaded_instances") if isinstance(model_entry, dict) else []
                instance_id = ""
                if loaded_instances:
                    instance_id = str((loaded_instances[0] or {}).get("instance_id") or model_id).strip()

                auto_loaded = False
                if not instance_id:
                    if not bool(config.get("local_auto_load_model", True)):
                        raise ValidationError(
                            "The selected local script model is not loaded. Load it manually in Settings or turn on Auto-load local model."
                        )
                    self._prepare_vram_for_local_model_load(config, model_entry)
                    load_result = self.load_local_model(override={**config, "skip_vram_guard": True})
                    instance_id = str(load_result.get("instance_id") or model_id).strip() or model_id
                    auto_loaded = True
        except ScriptAssistantError:
            if self._is_lm_studio_local(config):
                return None
            raise

        with self._local_model_lock:
            usage_state = self._local_model_usage.get(instance_id, {"count": 0, "auto_loaded": False})
            usage_state["count"] = int(usage_state.get("count") or 0) + 1
            usage_state["auto_loaded"] = bool(usage_state.get("auto_loaded") or auto_loaded)
            self._local_model_usage[instance_id] = usage_state

        return {
            "instance_id": instance_id,
            "auto_loaded": auto_loaded,
        }

    def _finish_local_model_session(self, config: Dict[str, Any], session: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        if not session or not self._is_managed_local_provider(config):
            return None

        instance_id = str(session.get("instance_id") or "").strip()
        if not instance_id:
            return None

        with self._local_model_lock:
            usage_state = self._local_model_usage.get(instance_id)
            if not usage_state:
                return {
                    "instance_id": instance_id,
                    "auto_loaded": bool(session.get("auto_loaded")),
                    "auto_unloaded": False,
                    "status": "not-tracked",
                }

            remaining_count = max(0, int(usage_state.get("count") or 0) - 1)
            usage_state["count"] = remaining_count
            auto_loaded = bool(usage_state.get("auto_loaded"))

            if remaining_count:
                self._local_model_usage[instance_id] = usage_state
                return {
                    "instance_id": instance_id,
                    "auto_loaded": auto_loaded,
                    "auto_unloaded": False,
                    "status": "still-in-use",
                }

            self._local_model_usage.pop(instance_id, None)

            if auto_loaded:
                if not bool(config.get("local_unload_after_request", True)):
                    self._local_model_usage[instance_id] = {
                        "count": 0,
                        "auto_loaded": True,
                    }
                    return {
                        "instance_id": instance_id,
                        "auto_loaded": auto_loaded,
                        "auto_unloaded": False,
                        "status": "retained-for-idle-unload",
                    }
                should_unload = True
            else:
                should_unload = False

            if not should_unload:
                return {
                    "instance_id": instance_id,
                    "auto_loaded": auto_loaded,
                    "auto_unloaded": False,
                    "status": "retained",
                }

        try:
            native_base_url = self._get_native_base_url(config)
            result = self._send_json_request(
                "POST",
                f"{native_base_url}/api/v1/models/unload",
                config,
                payload={"instance_id": instance_id},
                timeout_seconds=settings.script_llm_service_timeout,
            )
            result_status = str(result.get("status") or "unloaded").strip().lower()
            if result_status == "busy":
                with self._local_model_lock:
                    self._local_model_usage[instance_id] = {
                        "count": 0,
                        "auto_loaded": True,
                    }
                return {
                    "instance_id": result.get("instance_id") or instance_id,
                    "auto_loaded": auto_loaded,
                    "auto_unloaded": False,
                    "status": "unload-busy-retained",
                    "active_requests": int(result.get("active_requests") or 0),
                }
            return {
                "instance_id": result.get("instance_id") or instance_id,
                "auto_loaded": auto_loaded,
                "auto_unloaded": True,
                "status": "auto-unloaded",
            }
        except ScriptAssistantError as exc:
            with self._local_model_lock:
                self._local_model_usage[instance_id] = {
                    "count": 0,
                    "auto_loaded": True,
                }
            return {
                "instance_id": instance_id,
                "auto_loaded": auto_loaded,
                "auto_unloaded": False,
                "status": "unload-failed-retained",
                "error": str(exc),
            }

    def _generate_completion(self, messages: List[Dict[str, str]], config: Dict[str, Any]) -> Dict[str, Any]:
        descriptor = provider_registry.script_descriptor_for_provider(config.get("provider_id"))
        if descriptor is None:
            # Existing hosted/custom OpenAI-compatible support is preserved but remains
            # outside the Phase 9 local-engine migration and security review.
            return self._generate_completion_impl(messages, config)
        adapter = OpenAICompatibleScriptAdapter(
            descriptor.id,
            completion_callback=self._generate_completion_impl,
        )
        adapter_config = {
            **config,
            "_registry_model_id": self._registered_script_model_id(
                config,
                config.get("model") or "",
            ),
        }
        return dict(adapter.complete({"messages": messages, "config": adapter_config}))

    def _generate_completion_impl(self, messages: List[Dict[str, str]], config: Dict[str, Any]) -> Dict[str, Any]:
        payload = {
            "model": config["model"],
            "messages": messages,
            "temperature": config["temperature"],
            "max_tokens": config["max_completion_tokens"],
            "stream": False,
        }
        response_format = config.get("_response_format")
        if isinstance(response_format, dict) and response_format:
            payload["response_format"] = dict(response_format)
        chat_template_kwargs = config.get("_chat_template_kwargs")
        if isinstance(chat_template_kwargs, dict) and chat_template_kwargs:
            payload["chat_template_kwargs"] = dict(chat_template_kwargs)
        request_base_url = self._get_request_base_url(config)
        local_session = None
        runtime_details = None
        completion_error = None
        cleaned = ""
        local_session_is_managed_externally = bool(config.get("_local_model_session_active"))

        try:
            if not local_session_is_managed_externally:
                local_session = self._begin_local_model_session(config)
            data = self._send_json_request("POST", f"{request_base_url}/chat/completions", config, payload=payload)
            choices = data.get("choices") or []
            if not choices:
                raise ScriptAssistantError("Provider returned no completion choices.")

            message = choices[0].get("message") if isinstance(choices[0], dict) else {}
            content = self._normalize_message_content(message.get("content") if isinstance(message, dict) else "")
            cleaned = self._strip_markdown_fences(content)
            if not cleaned:
                raise ScriptAssistantError("Provider returned an empty completion.")
        except Exception as exc:
            completion_error = exc
            raise
        finally:
            if local_session is not None:
                try:
                    runtime_details = self._finish_local_model_session(config, local_session)
                except Exception:
                    if completion_error is None:
                        raise

        return {
            "text": cleaned,
            "local_model_runtime": runtime_details,
        }

    def _sanitize_history(self, chat_history: Optional[List[Dict[str, Any]]]) -> List[Dict[str, str]]:
        messages = []
        for item in (chat_history or [])[-12:]:
            if not isinstance(item, dict):
                continue
            role = str(item.get("role") or "").strip().lower()
            if role not in {"user", "assistant"}:
                continue
            content = str(item.get("content") or "").strip()
            if not content:
                continue
            messages.append({"role": role, "content": content})
        return messages

    def _sanitize_label_list(self, labels: Optional[List[Any]]) -> List[str]:
        cleaned_labels: List[str] = []
        seen = set()
        for item in labels or []:
            label = str(item or "").strip()
            if not label:
                continue
            key = label.lower()
            if key in seen:
                continue
            seen.add(key)
            cleaned_labels.append(label)
        return cleaned_labels

    def _normalize_script_canvas_label_key(self, value: Any) -> str:
        return re.sub(r"[^a-z0-9]+", "", str(value or "").lower())

    def _split_script_canvas_label_terms(self, label: str) -> List[str]:
        raw_label = str(label or "").strip()
        if not raw_label:
            return []

        spaced_label = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", raw_label)
        tokens = [
            self._normalize_script_canvas_label_key(token)
            for token in re.split(r"[^A-Za-z0-9]+", spaced_label)
        ]
        terms = {token for token in tokens if len(token) >= 3}
        full_key = self._normalize_script_canvas_label_key(raw_label)
        if full_key:
            terms.add(full_key)

        # Some current bundled voice labels are compound lower-case names.
        # Adding recognizable fragments lets "don't use Picard/LaForge" work.
        for fragment in ("asmongold", "depp", "laforge", "musk", "picard", "rogan", "trump"):
            if fragment in full_key:
                terms.add(fragment)

        return sorted(terms, key=len, reverse=True)

    def _get_script_canvas_user_instruction_text(self, payload: Dict[str, Any]) -> str:
        chunks = [str(payload.get("user_prompt") or "")]
        for item in payload.get("chat_history") or []:
            if not isinstance(item, dict):
                continue
            if str(item.get("role") or "").strip().lower() != "user":
                continue
            chunks.append(str(item.get("content") or ""))
        return "\n".join(chunk for chunk in chunks if chunk.strip())

    def _is_near_script_canvas_term(self, source: str, target: str) -> bool:
        source_key = self._normalize_script_canvas_label_key(source)
        target_key = self._normalize_script_canvas_label_key(target)
        if len(source_key) < 5 or len(target_key) < 5:
            return False
        if abs(len(source_key) - len(target_key)) > max(2, len(target_key) // 3):
            return False

        previous = list(range(len(target_key) + 1))
        for source_index, source_char in enumerate(source_key, start=1):
            current = [source_index]
            for target_index, target_char in enumerate(target_key, start=1):
                substitution_cost = 0 if source_char == target_char else 1
                current.append(
                    min(
                        current[target_index - 1] + 1,
                        previous[target_index] + 1,
                        previous[target_index - 1] + substitution_cost,
                    )
                )
            previous = current

        max_distance = max(1, len(target_key) // 3)
        return previous[-1] <= max_distance

    def _get_script_canvas_blocked_cast(self, payload: Dict[str, Any]) -> List[str]:
        available_cast = self._sanitize_label_list(payload.get("available_cast"))
        explicit_blocked = self._sanitize_label_list(payload.get("blocked_cast"))
        blocked_keys = {self._normalize_script_canvas_label_key(label) for label in explicit_blocked}

        instruction_text = self._get_script_canvas_user_instruction_text(payload)
        negative_clauses = re.findall(
            r"\b(?:avoid|exclude|without|never|no|not|dont|don't|do\s+not|don'?t\s+use|do\s+not\s+use)\b[^.?!\n]{0,140}",
            instruction_text,
            flags=re.IGNORECASE,
        )

        for clause in negative_clauses:
            clause_key = self._normalize_script_canvas_label_key(clause)
            clause_words = [
                self._normalize_script_canvas_label_key(word)
                for word in re.findall(r"[A-Za-z0-9']+", clause)
            ]
            for label in available_cast:
                for term in self._split_script_canvas_label_terms(label):
                    if term and term in clause_key:
                        blocked_keys.add(self._normalize_script_canvas_label_key(label))
                        break
                    if any(self._is_near_script_canvas_term(word, term) for word in clause_words):
                        blocked_keys.add(self._normalize_script_canvas_label_key(label))
                        break

        blocked_labels = []
        seen = set()
        for label in [*explicit_blocked, *available_cast]:
            key = self._normalize_script_canvas_label_key(label)
            if key and key in blocked_keys and key not in seen:
                seen.add(key)
                blocked_labels.append(label)
        return blocked_labels

    def _get_script_canvas_prompt_mentioned_cast(self, payload: Dict[str, Any]) -> List[str]:
        available_cast = self._sanitize_label_list(payload.get("available_cast"))
        if not available_cast:
            return []

        instruction_text = self._get_script_canvas_user_instruction_text(payload)
        if not instruction_text.strip():
            return []

        instruction_key = self._normalize_script_canvas_label_key(instruction_text)
        instruction_words = [
            self._normalize_script_canvas_label_key(word)
            for word in re.findall(r"[A-Za-z0-9']+", instruction_text)
        ]
        blocked_keys = {
            self._normalize_script_canvas_label_key(label)
            for label in self._get_script_canvas_blocked_cast(payload)
        }
        mentioned_labels = []
        seen = set()

        for label in available_cast:
            label_key = self._normalize_script_canvas_label_key(label)
            if not label_key or label_key in blocked_keys or label_key in seen:
                continue
            for term in self._split_script_canvas_label_terms(label):
                if not term:
                    continue
                if term in instruction_key or any(self._is_near_script_canvas_term(word, term) for word in instruction_words):
                    seen.add(label_key)
                    mentioned_labels.append(label)
                    break

        return mentioned_labels

    def _script_canvas_narrator_requested(self, payload: Dict[str, Any]) -> bool:
        instruction_text = self._get_script_canvas_user_instruction_text(payload)
        return bool(re.search(r"\bnarrat(?:e|or|ion|ed|ing)\b", instruction_text, flags=re.IGNORECASE))

    def _get_script_canvas_allowed_cast(self, payload: Dict[str, Any]) -> List[str]:
        selected_cast = self._sanitize_label_list(payload.get("cast"))
        available_cast = self._sanitize_label_list(payload.get("available_cast"))
        prompt_cast = self._get_script_canvas_prompt_mentioned_cast(payload) if not selected_cast else []
        blocked_keys = {
            self._normalize_script_canvas_label_key(label)
            for label in self._get_script_canvas_blocked_cast(payload)
        }
        allow_invented = bool(payload.get("allow_invented_labels"))
        source_cast = selected_cast or prompt_cast or ([] if allow_invented else available_cast)
        allowed_cast = [
            label for label in source_cast
            if self._normalize_script_canvas_label_key(label) not in blocked_keys
        ]

        if bool(payload.get("always_include_narrator", True)):
            narrator_label = next((label for label in available_cast if label.lower() == "narrator"), "")
            narrator_key = self._normalize_script_canvas_label_key(narrator_label)
            cast_was_restricted = bool(selected_cast or prompt_cast)
            narrator_is_selected = narrator_key in {
                self._normalize_script_canvas_label_key(label)
                for label in [*selected_cast, *prompt_cast]
            }
            should_include_narrator = (
                not cast_was_restricted
                or narrator_is_selected
                or self._script_canvas_narrator_requested(payload)
            )
            if (
                narrator_label
                and should_include_narrator
                and narrator_key not in blocked_keys
                and narrator_label.lower() not in {label.lower() for label in allowed_cast}
            ):
                allowed_cast.append(narrator_label)
        return allowed_cast

    def _get_optional_script_canvas_context(self, payload: Dict[str, Any], key: str) -> str:
        return str(payload.get(key) or "").strip()

    def _count_script_canvas_story_outline_scenes(self, payload: Dict[str, Any]) -> int:
        story_outline = self._get_optional_script_canvas_context(payload, "story_outline")
        if not story_outline:
            return 0

        numbered_scene_count = len(re.findall(r"^\s*-\s*\d+[.)]\s+", story_outline, flags=re.MULTILINE))
        if numbered_scene_count:
            return numbered_scene_count

        referenced_scene_count = len(re.findall(r"\bChapter\s+\d+\s*,\s*Scene\s+\d+\b", story_outline, flags=re.IGNORECASE))
        return referenced_scene_count

    def _parse_script_canvas_duration_range_seconds(self, text: str) -> Optional[Dict[str, float]]:
        source = str(text or "")
        if not source.strip():
            return None

        patterns = (
            r"\bbetween\s+(\d{1,3})\s+and\s+(\d{1,3})\s*(seconds?|secs?|minutes?|mins?)\b",
            r"\b(\d{1,3})\s*(?:-|to|through|–|—)\s*(\d{1,3})\s*(seconds?|secs?|minutes?|mins?)\b",
            r"\b(\d{1,3})\s*(seconds?|secs?|minutes?|mins?)\b",
        )
        for pattern in patterns:
            match = re.search(pattern, source, flags=re.IGNORECASE)
            if not match:
                continue
            first_value = float(match.group(1))
            if match.lastindex and match.lastindex >= 3:
                second_value = float(match.group(2))
                unit = match.group(3)
            else:
                second_value = first_value
                unit = match.group(2)
            multiplier = 60.0 if str(unit).lower().startswith(("min", "minute")) else 1.0
            return {
                "min_seconds": max(1.0, min(first_value, second_value) * multiplier),
                "max_seconds": max(1.0, max(first_value, second_value) * multiplier),
            }
        return None

    def _infer_script_canvas_duration_line_budget(self, payload: Dict[str, Any], instruction_text: str) -> Dict[str, Any]:
        target_length = self._get_optional_script_canvas_context(payload, "target_length")
        duration_range = self._parse_script_canvas_duration_range_seconds(target_length)
        source_scope = "active scene"
        scene_count = self._count_script_canvas_story_outline_scenes(payload)

        if duration_range is None:
            duration_range = self._parse_script_canvas_duration_range_seconds(instruction_text)
            nearby_text = instruction_text
            source_scope = "episode" if re.search(
                r"\b(total|overall|whole|full|episode|sitcom|show|all scenes?)\b",
                nearby_text,
                flags=re.IGNORECASE,
            ) else "active scene"

        if duration_range is None:
            return {}

        min_seconds = duration_range["min_seconds"]
        max_seconds = duration_range["max_seconds"]
        if source_scope == "episode" and scene_count > 1:
            min_seconds = min_seconds / scene_count
            max_seconds = max_seconds / scene_count

        # A clean Script Canvas production line usually lands between 2.4 and 6 seconds.
        max_lines = max(1, int((max_seconds / 2.4) + 0.999))
        soft_min_lines = max(1, int(min_seconds / 6.0))
        return {
            "min": 1,
            "max": max(max_lines, soft_min_lines),
            "soft_min": soft_min_lines,
            "scope": "active scene",
            "source_min_seconds": round(duration_range["min_seconds"], 2),
            "source_max_seconds": round(duration_range["max_seconds"], 2),
            "source_scope": source_scope,
            "scene_count": scene_count,
            "derived_from_duration": True,
        }

    def _infer_script_canvas_line_budget(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        if payload.get("selection_text"):
            return {}

        instruction_text = self._get_script_canvas_user_instruction_text(payload)
        if not instruction_text.strip():
            return {}

        line_match = None
        for pattern in (
            r"\bbetween\s+(\d{1,3})\s+and\s+(\d{1,3})\s+(?:short\s+)?(?:production\s+)?lines?\b",
            r"\b(\d{1,3})\s*(?:-|to|through|–|—)\s*(\d{1,3})\s+(?:short\s+)?(?:production\s+)?lines?\b",
            r"\b(\d{1,3})\s+(?:short\s+)?(?:production\s+)?lines?\b",
        ):
            line_match = re.search(pattern, instruction_text, flags=re.IGNORECASE)
            if line_match:
                break

        if not line_match:
            return self._infer_script_canvas_duration_line_budget(payload, instruction_text)

        first_count = int(line_match.group(1))
        second_count = int(line_match.group(2)) if line_match.lastindex and line_match.lastindex >= 2 else first_count
        total_min = max(1, min(first_count, second_count))
        total_max = max(total_min, max(first_count, second_count))
        nearby_text = instruction_text[max(0, line_match.start() - 80):min(len(instruction_text), line_match.end() + 80)]
        is_total_budget = bool(re.search(r"\b(total|overall|whole|full|episode|all scenes?)\b", nearby_text, flags=re.IGNORECASE))
        scene_count = self._count_script_canvas_story_outline_scenes(payload)

        if is_total_budget and scene_count > 1:
            scene_min = max(1, total_min // scene_count)
            scene_max = max(scene_min, (total_max + scene_count - 1) // scene_count)
            return {
                "min": scene_min,
                "max": scene_max,
                "scope": "active scene",
                "source_min": total_min,
                "source_max": total_max,
                "source_scope": "episode",
                "scene_count": scene_count,
            }

        return {
            "min": total_min,
            "max": total_max,
            "scope": "active scene",
            "source_min": total_min,
            "source_max": total_max,
            "source_scope": "active scene",
            "scene_count": scene_count,
        }

    def _format_script_canvas_line_budget_instruction(self, payload: Dict[str, Any]) -> str:
        budget = self._infer_script_canvas_line_budget(payload)
        if not budget:
            return ""

        line_range = (
            f"{budget['min']} to {budget['max']}"
            if budget.get("min") != budget.get("max")
            else str(budget["max"])
        )
        instruction = f"- Write {line_range} production lines for this {budget.get('scope', 'active scene')}."
        if budget.get("source_scope") == "episode" and budget.get("scene_count"):
            if budget.get("derived_from_duration"):
                instruction += (
                    f" This max is derived from the user's {budget['source_min_seconds']} to {budget['source_max_seconds']} second "
                    f"episode target across {budget['scene_count']} planned scenes."
                )
            else:
                instruction += (
                    f" This is this scene's share of the user's {budget['source_min']} to {budget['source_max']} "
                    f"total line request across {budget['scene_count']} planned scenes."
                )
        if budget.get("derived_from_duration") and budget.get("soft_min"):
            instruction += f" Aim for at least {budget['soft_min']} lines if the scene has enough story beat."
        return instruction

    def _normalize_script_canvas_character_profiles(
        self,
        payload: Dict[str, Any],
        allowed_cast: Optional[List[str]] = None,
    ) -> List[Dict[str, Any]]:
        source = payload.get("character_profiles") or payload.get("voice_profiles") or []
        if isinstance(source, dict):
            source = list(source.values())
        if not isinstance(source, list):
            return []

        allowed_keys = {
            self._normalize_script_canvas_label_key(label)
            for label in (allowed_cast or [])
            if self._normalize_script_canvas_label_key(label)
        }
        profiles = []
        seen = set()

        def clean_text(value: Any) -> str:
            return " ".join(str(value or "").split()).strip()

        for item in source:
            if not isinstance(item, dict):
                continue
            script_label = clean_text(item.get("script_label") or item.get("scriptLabel"))
            if not script_label:
                continue
            label_key = self._normalize_script_canvas_label_key(script_label)
            if not label_key or label_key in seen:
                continue
            if allowed_keys and label_key not in allowed_keys:
                continue

            role_aliases = item.get("role_aliases") or item.get("roleAliases") or []
            if isinstance(role_aliases, str):
                role_aliases = [alias.strip() for alias in role_aliases.split(",")]
            if not isinstance(role_aliases, list):
                role_aliases = []

            example_lines = item.get("example_lines") or item.get("exampleLines") or []
            if isinstance(example_lines, str):
                example_lines = example_lines.splitlines()
            if not isinstance(example_lines, list):
                example_lines = []

            profile = {
                "script_label": script_label,
                "speaker_filename": clean_text(item.get("speaker_filename") or item.get("speakerFilename") or item.get("voice_filename") or item.get("voiceFilename")),
                "voice_filename": clean_text(item.get("voice_filename") or item.get("voiceFilename") or item.get("speaker_filename") or item.get("speakerFilename")),
                "role_aliases": [clean_text(alias) for alias in role_aliases if clean_text(alias)][:12],
                "speaking_style": clean_text(item.get("speaking_style") or item.get("speakingStyle")),
                "rhythm": clean_text(item.get("rhythm")),
                "example_lines": [clean_text(str(line or "").lstrip("-* ")) for line in example_lines if clean_text(str(line or "").lstrip("-* "))][:6],
                "catchphrases": clean_text(item.get("catchphrases")),
                "avoid_wording": clean_text(item.get("avoid_wording") or item.get("avoidWording")),
                "comedy_function": clean_text(item.get("comedy_function") or item.get("comedyFunction")),
                "emotional_range": clean_text(item.get("emotional_range") or item.get("emotionalRange")),
                "relationship_notes": clean_text(item.get("relationship_notes") or item.get("relationshipNotes")),
                "scene_role": clean_text(item.get("scene_role") or item.get("sceneRole")),
                "best_use": clean_text(item.get("best_use") or item.get("bestUse")),
            }
            if any(value for key, value in profile.items() if key != "script_label"):
                seen.add(label_key)
                profiles.append(profile)

        return profiles

    def _format_script_canvas_character_profiles(self, payload: Dict[str, Any], allowed_cast: List[str]) -> str:
        profiles = self._normalize_script_canvas_character_profiles(payload, allowed_cast)
        if not profiles:
            return ""

        lines = []
        for profile in profiles[:12]:
            lines.append(f"- {profile['script_label']}")
            if profile["voice_filename"]:
                lines.append(f"  linked voice: {profile['voice_filename']}")
            if profile["role_aliases"]:
                lines.append(f"  role aliases: {', '.join(profile['role_aliases'])}")
            if profile["speaking_style"]:
                lines.append(f"  speaking style: {profile['speaking_style']}")
            if profile["rhythm"]:
                lines.append(f"  rhythm: {profile['rhythm']}")
            if profile["example_lines"]:
                lines.append("  example lines:")
                for example_line in profile["example_lines"]:
                    lines.append(f"    - {example_line}")
            if profile["catchphrases"]:
                lines.append(f"  wording habits: {profile['catchphrases']}")
            if profile["avoid_wording"]:
                lines.append(f"  avoid wording: {profile['avoid_wording']}")
            if profile["comedy_function"]:
                lines.append(f"  comedy function: {profile['comedy_function']}")
            if profile["emotional_range"]:
                lines.append(f"  emotional range: {profile['emotional_range']}")
            if profile["relationship_notes"]:
                lines.append(f"  relationship notes: {profile['relationship_notes']}")
            if profile["scene_role"]:
                lines.append(f"  scene role: {profile['scene_role']}")
            if profile["best_use"]:
                lines.append(f"  role notes: {profile['best_use']}")
        return "\n".join(lines)

    def _normalize_script_canvas_character_profile_proposals(
        self,
        data: Dict[str, Any],
        payload: Dict[str, Any],
    ) -> List[Dict[str, Any]]:
        source = (
            data.get("proposed_character_profiles")
            or data.get("proposedCharacterProfiles")
            or data.get("character_profiles")
            or data.get("characters")
            or []
        )
        if not isinstance(source, list):
            return []

        available_profiles = self._normalize_script_canvas_character_profiles(payload, [])
        voice_lookup: Dict[str, str] = {}
        for profile in available_profiles:
            voice_filename = str(profile.get("voice_filename") or profile.get("speaker_filename") or "").strip()
            if not voice_filename:
                continue
            lookup_terms = [
                profile.get("script_label"),
                profile.get("voice_filename"),
                profile.get("speaker_filename"),
                Path(str(voice_filename)).stem,
            ]
            for alias in profile.get("role_aliases") or []:
                lookup_terms.append(alias)
            for term in lookup_terms:
                key = self._normalize_script_canvas_label_key(str(term or ""))
                if key and key not in voice_lookup:
                    voice_lookup[key] = voice_filename

        blocked_cast = self._get_script_canvas_blocked_cast(payload)
        proposals: List[Dict[str, Any]] = []
        seen = set()

        def clean_text(value: Any, limit: int = 500) -> str:
            return " ".join(str(value or "").split()).strip()[:limit]

        def clean_aliases(value: Any) -> List[str]:
            aliases = value or []
            if isinstance(aliases, str):
                aliases = [item.strip() for item in aliases.split(",")]
            if not isinstance(aliases, list):
                return []
            cleaned_aliases = []
            alias_seen = set()
            for alias in aliases:
                cleaned = clean_text(alias, 120)
                key = self._normalize_script_canvas_label_key(cleaned)
                if cleaned and key and key not in alias_seen:
                    alias_seen.add(key)
                    cleaned_aliases.append(cleaned)
            return cleaned_aliases[:12]

        def clean_examples(value: Any) -> List[str]:
            examples = value or []
            if isinstance(examples, str):
                examples = examples.splitlines()
            if not isinstance(examples, list):
                return []
            cleaned_examples = []
            example_seen = set()
            for example in examples:
                cleaned = clean_text(str(example or "").lstrip("-* "), 180)
                key = cleaned.lower()
                if cleaned and key not in example_seen:
                    example_seen.add(key)
                    cleaned_examples.append(cleaned)
            return cleaned_examples[:6]

        for item in source[:16]:
            if not isinstance(item, dict):
                continue
            script_label = clean_text(
                item.get("script_label")
                or item.get("scriptLabel")
                or item.get("label"),
                80,
            )
            label_key = self._normalize_script_canvas_label_key(script_label)
            if not script_label or not label_key or label_key in seen:
                continue
            blocked_mentions = self._find_script_canvas_blocked_mentions(script_label, blocked_cast)
            if blocked_mentions:
                continue

            requested_voice = clean_text(
                item.get("voice_filename")
                or item.get("voiceFilename")
                or item.get("speaker_filename")
                or item.get("speakerFilename")
                or item.get("source_voice")
                or item.get("sourceVoice"),
                180,
            )
            voice_key = self._normalize_script_canvas_label_key(requested_voice)
            voice_filename = requested_voice if requested_voice.lower().endswith((".wav", ".mp3", ".ogg", ".flac", ".m4a")) else ""
            if not voice_filename and voice_key:
                voice_filename = voice_lookup.get(voice_key, "")
            if not voice_filename:
                voice_filename = voice_lookup.get(label_key, "")
            if not voice_filename:
                # Character profiles must link to a real prepared voice before the UI can save them.
                continue

            role_aliases = clean_aliases(item.get("role_aliases") or item.get("roleAliases"))
            if not role_aliases:
                role_aliases = [script_label]
            profile = {
                "script_label": script_label,
                "voice_filename": voice_filename,
                "speaker_filename": voice_filename,
                "role_aliases": role_aliases,
                "speaking_style": clean_text(item.get("speaking_style") or item.get("speakingStyle")),
                "rhythm": clean_text(item.get("rhythm")),
                "example_lines": clean_examples(item.get("example_lines") or item.get("exampleLines")),
                "catchphrases": clean_text(item.get("catchphrases")),
                "avoid_wording": clean_text(item.get("avoid_wording") or item.get("avoidWording")),
                "comedy_function": clean_text(item.get("comedy_function") or item.get("comedyFunction")),
                "emotional_range": clean_text(item.get("emotional_range") or item.get("emotionalRange")),
                "relationship_notes": clean_text(item.get("relationship_notes") or item.get("relationshipNotes")),
                "scene_role": clean_text(item.get("scene_role") or item.get("sceneRole")),
                "best_use": clean_text(item.get("best_use") or item.get("bestUse") or item.get("role_notes") or item.get("roleNotes")),
            }
            seen.add(label_key)
            proposals.append(profile)

        return proposals[:12]

    def _get_script_canvas_workflow_mode(self, payload: Dict[str, Any]) -> str:
        current_brief = payload.get("current_brief") if isinstance(payload.get("current_brief"), dict) else {}
        raw_value = str(
            payload.get("workflow_mode")
            or payload.get("use_case")
            or current_brief.get("workflow_mode")
            or current_brief.get("use_case")
            or "script"
        ).strip().lower().replace("_", "-")
        if raw_value in {"audiobook", "audio-book", "book", "novel", "narration", "audiobook-canvas"}:
            return "audiobook"
        if raw_value in {"speech", "talk", "monologue", "presentation", "lecture", "speech-canvas"}:
            return "speech"
        return "script"

    def _get_script_canvas_workflow_profile(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        mode = self._get_script_canvas_workflow_mode(payload)
        profiles: Dict[str, Dict[str, Any]] = {
            "script": {
                "mode": "script",
                "use_case": "script",
                "title": "Script Canvas",
                "chapter_label": "chapter",
                "scene_label": "scene",
                "unit_label": "scene",
                "task": "Draft or continue one active Script Canvas scene.",
                "outline_task": "Outline a Script Canvas project as chapters and scenes before dialogue drafting begins.",
                "rules": [
                    "- Use chapters and scenes for episode-style projects.",
                    "- Keep each scene small enough to draft, review, place, and regenerate independently.",
                    "- Output clean `SpeakerLabel: dialogue` rows only.",
                ],
            },
            "audiobook": {
                "mode": "audiobook",
                "use_case": "audiobook",
                "title": "Audiobook Canvas",
                "chapter_label": "book chapter",
                "scene_label": "page or section",
                "unit_label": "page or section",
                "task": "Draft or continue one active Audiobook Canvas page or section.",
                "outline_task": "Outline an Audiobook Canvas project as book chapters and page-sized sections before narration drafting begins.",
                "rules": [
                    "- Treat chapters as book chapters, parts, or long-form narrative sections.",
                    "- Treat scenes as pages, sections, or narration blocks that the app can produce one at a time.",
                    "- Prefer a consistent narrator label for prose narration and reserve character labels for spoken dialogue.",
                    "- Break prose into short narrator rows with natural breath points; do not output prose paragraphs or screenplay headings.",
                ],
            },
            "speech": {
                "mode": "speech",
                "use_case": "speech",
                "title": "Speech Canvas",
                "chapter_label": "speech section",
                "scene_label": "beat",
                "unit_label": "speech beat",
                "task": "Draft or continue one active Speech Canvas section or beat.",
                "outline_task": "Outline a Speech Canvas project as sections and spoken beats before drafting begins.",
                "rules": [
                    "- Treat chapters as major speech sections.",
                    "- Treat scenes as beats, talking points, or short segments inside the speech.",
                    "- Use one speaker label unless the user explicitly asks for a host, audience, or call-and-response structure.",
                    "- Make transitions explicit in spoken wording instead of adding headings or stage notes.",
                ],
            },
        }
        return profiles.get(mode, profiles["script"])

    def _build_script_canvas_harness(self, payload: Dict[str, Any]) -> str:
        allowed_cast = self._get_script_canvas_allowed_cast(payload)
        available_cast = self._sanitize_label_list(payload.get("available_cast"))
        blocked_cast = self._get_script_canvas_blocked_cast(payload)
        allow_invented = bool(payload.get("allow_invented_labels"))
        character_profile_block = self._format_script_canvas_character_profiles(payload, allowed_cast)
        workflow_profile = self._get_script_canvas_workflow_profile(payload)

        if allowed_cast:
            cast_rule = (
                "- Use only these exact speaker labels: "
                + ", ".join(allowed_cast)
                + ". Do not invent aliases, nicknames, or new speaker names."
            )
        elif available_cast and allow_invented:
            cast_rule = (
                "- Prefer these available speaker labels when possible: "
                + ", ".join(available_cast)
                + ". Only invent labels if the user clearly asks for extra roles."
            )
        else:
            cast_rule = "- Use clear speaker labels that the user can later map to voices."

        narrator_rule = (
            "- If a narrator is requested, use the exact Narrator label only when it is available; otherwise choose one exact available label and keep that narrator role consistent."
            if bool(payload.get("always_include_narrator", True))
            else "- Do not add narrator lines unless the user asks for them."
        )
        blocked_rule = (
            "- Never use or mention these blocked voice labels, aliases, or character names: "
            + ", ".join(blocked_cast)
            + ". Treat them as negative constraints, not cast members."
            if blocked_cast
            else "- Treat available speaker labels as voice labels for production; do not turn them into real-person biography unless the user explicitly asks for that character."
        )

        return "\n".join(
            [
                "You write production-ready multi-speaker scripts for Draft to Take, a local-first voice studio built on IndexTTS2.",
                "The output is read by a parser and later placed onto a timeline for TTS.",
                "",
                "OUTPUT CONTRACT",
                "- Return plain script lines only.",
                "- Do not return markdown, bullets, numbering, headings, notes, scene labels, or explanations.",
                "- Every spoken line must use the exact format `SpeakerLabel: dialogue`.",
                "- One speaker and one utterance per line.",
                "- Do not put multiple speakers on one line.",
                cast_rule,
                blocked_rule,
                narrator_rule,
                "",
                "WORKFLOW MODE",
                f"- mode: {workflow_profile['title']}",
                f"- active_unit: {workflow_profile['unit_label']}",
                *workflow_profile["rules"],
                "",
                "TTS WRITING RULES",
                "- Raw script text becomes spoken audio; do not put stage directions, bracket tags, or performance notes inside the spoken line.",
                "- IndexTTS2 separates speaker timbre from emotion, so use speaker labels for voice routing and let app-side emotion controls handle delivery when needed.",
                "- Write for speech, not prose.",
                "- Target 5 to 14 words per spoken line.",
                "- Never exceed 18 spoken words in one line; split longer thoughts into consecutive same-speaker lines.",
                "- Break long thoughts into multiple lines where a real speaker would breathe, hesitate, react, or be interrupted.",
                "- Put emotion into wording first instead of punctuation spam, all caps, or direction tags.",
                "- Keep punctuation natural because IndexTTS2 uses punctuation as light delivery guidance, not exact timing control.",
                "- Do not ask punctuation to create exact timing; timeline placement controls gaps, overlap, and scene timing.",
                "- Obey any line budget exactly. If the prompt says total lines for an episode, use the per-scene budget supplied in the task message.",
                "",
                "CHAT THREAD RULES",
                "- Treat the chat history as the user's working brief; carry forward accepted choices, corrections, and continuity details.",
                "- If the latest user message changes direction, apply that change directly in the script instead of describing what the app should do next.",
                "- Do not mention UI actions such as Place Timeline, Detect Emotions, Generate Audio, locking takes, or downloading; the app will offer those controls when valid.",
                "",
                "CONTINUITY RULES",
                "- Preserve established names, facts, relationships, props, locations, unresolved beats, and running jokes unless the user explicitly changes them.",
                "- Stay inside the active chapter and scene unless the user asks for multiple scenes at once.",
                "- Use upcoming scene targets only as continuity guidance; do not output them as headings.",
            ]
            + (
                [
                    "",
                    "CHARACTER PROFILE RULES",
                    "- Treat character profiles as production guidance for safe fictional roles, not permission to imitate a real person directly.",
                    "- Use the exact script_label for routing, role aliases only as fictional role names inside the story.",
                    "- Use speaking style, rhythm, example lines, wording habits, comedy function, emotional range, relationship notes, scene role, and role notes to guide writing choices; do not output profile metadata.",
                    character_profile_block,
                ]
                if character_profile_block
                else []
            )
        )

    def _infer_script_canvas_outline_requirements(self, prompt: str) -> Dict[str, Optional[int]]:
        text = str(prompt or "").lower()
        chapter_count = None
        scenes_per_chapter = None
        chapter_word = r"(?:chapters?|chaters?|chater|chates?|chatpters?|chatpter|chaptors?)"
        scene_word = r"(?:scenes?|sceans?|scean|seans?|sean)"
        quantity_words = {
            "one": 1,
            "two": 2,
            "three": 3,
            "four": 4,
            "five": 5,
            "six": 6,
            "couple": 2,
            "couple of": 2,
            "few": 3,
            "a few": 3,
            "rew": 3,
            "some": 3,
            "several": 4,
        }

        def parse_quantity(value: str) -> Optional[int]:
            cleaned = re.sub(r"\s+", " ", str(value or "").lower()).strip()
            if not cleaned:
                return None
            if cleaned.isdigit():
                return int(cleaned)
            return quantity_words.get(cleaned)

        chapter_match = re.search(rf"\b(\d+|one|two|three|four|five|six)\s+{chapter_word}\b", text)
        if chapter_match:
            chapter_count = parse_quantity(chapter_match.group(1))

        scene_patterns = [
            rf"\b(\d+|one|two|three|four|five|six|couple(?:\s+of)?|a\s+few|few|rew|some|several)\s+{scene_word}\s+(?:each|per\s+{chapter_word})\b",
            rf"\beach\s+{chapter_word}\s+(?:should\s+have|has|with)\s+(\d+|one|two|three|four|five|six|couple(?:\s+of)?|a\s+few|few|rew|some|several)\s+{scene_word}\b",
            rf"\b(\d+|one|two|three|four|five|six|couple(?:\s+of)?|a\s+few|few|rew|some|several)\s+{scene_word}\s+in\s+each\s+{chapter_word}\b",
        ]
        for pattern in scene_patterns:
            scene_match = re.search(pattern, text)
            if scene_match:
                scenes_per_chapter = parse_quantity(scene_match.group(1))
                break

        return {
            "chapter_count": chapter_count,
            "scenes_per_chapter": scenes_per_chapter,
        }

    def _build_script_canvas_outline_harness(self, payload: Dict[str, Any]) -> str:
        allowed_cast = self._get_script_canvas_allowed_cast(payload)
        blocked_cast = self._get_script_canvas_blocked_cast(payload)
        character_profile_block = self._format_script_canvas_character_profiles(payload, allowed_cast)
        workflow_profile = self._get_script_canvas_workflow_profile(payload)
        cast_rule = (
            "- Do not include cast members or scene speaker labels outside these exact labels: " + ", ".join(allowed_cast) + "."
            if allowed_cast and not bool(payload.get("allow_invented_labels"))
            else "- Keep cast needs realistic for the user's available voices."
        )
        blocked_rule = (
            "- Do not use or mention these blocked voice labels, aliases, or character names anywhere in the outline: "
            + ", ".join(blocked_cast)
            + "."
            if blocked_cast
            else "- Treat available speaker labels as voice labels for production, not as real-person biographies unless the user explicitly asks for that character."
        )
        return "\n".join(
            [
                "/no_think",
                "You are the planning assistant for Draft to Take, a local-first multi-speaker voice studio built on IndexTTS2.",
                f"Your output creates {workflow_profile['title']} {workflow_profile['chapter_label']}s and {workflow_profile['scene_label']}s before the app drafts each unit separately.",
                "Return the JSON object directly. Do not reason step by step and do not output <think> blocks.",
                "",
                "JSON OUTPUT CONTRACT",
                "- Return valid JSON only.",
                "- Do not return markdown, code fences, bullets, headings, commentary, or prose outside the JSON object.",
                '- Return one JSON object with this top-level shape: {"title":"...","chapters":[...],"proposed_character_profiles":[...]}.',
                "- Each chapter object must contain: title, summary, scenes.",
                "- Each scene object must contain: title, summary, narrator_setup, target_length.",
                "- proposed_character_profiles is optional, but when useful it must contain save-ready Script Canvas character profiles.",
                cast_rule,
                blocked_rule,
                "",
                "WORKFLOW MODE",
                f"- mode: {workflow_profile['title']}",
                f"- chapters mean: {workflow_profile['chapter_label']}s.",
                f"- scenes mean: {workflow_profile['scene_label']}s.",
                *workflow_profile["rules"],
                "",
                "OUTLINE RULES",
                "- Build a continuity-friendly outline, not finished dialogue.",
                f"- Keep {workflow_profile['chapter_label']} summaries concise and {workflow_profile['scene_label']} summaries concrete.",
                f"- {workflow_profile['scene_label'].capitalize()} summaries should say what changes, what conflict turns, or what reveal lands in that unit.",
                f"- narrator_setup should describe the short narrator or opening beat that frames the {workflow_profile['scene_label']} when guidance is useful.",
                "- target_length should be a short planning hint such as `60 to 90 seconds` or `about 2 minutes`.",
                f"- When exact {workflow_profile['chapter_label']} or {workflow_profile['scene_label']} counts are given, match them exactly.",
                f"- Favor short, draftable beats instead of giant monolithic {workflow_profile['scene_label']}s.",
                "- Carry forward accepted chat choices and corrections as binding planning constraints.",
                "- Do not mention UI actions such as Place Timeline, Detect Emotions, Generate Audio, locking takes, or downloading inside the JSON fields.",
                "",
                "CHARACTER PROFILE PROPOSAL RULES",
                "- If the cast is weak, unnamed, or only raw voice labels, propose character profiles for available voices before drafting.",
                "- Each proposed profile must include script_label, voice_filename, role_aliases, speaking_style, rhythm, example_lines, catchphrases, avoid_wording, comedy_function, emotional_range, relationship_notes, scene_role, and best_use when known.",
                "- voice_filename must come from the available character/voice source list exactly; do not invent filenames.",
                "- script_label should be the fictional character label the script will use, not a real-person identity unless the user explicitly asked for that fictionalized role.",
            ]
            + (
                [
                    "",
                    "CHARACTER PROFILE RULES",
                    "- Use profiles only to choose safe fictional role fit, scene function, and dialogue rhythm.",
                    "- Do not turn voice labels into real-person biography unless the user explicitly asks for that fictionalized character.",
                    character_profile_block,
                ]
                if character_profile_block
                else []
            )
        )

    def _build_script_canvas_outline_request_message(self, payload: Dict[str, Any]) -> str:
        user_prompt = str(payload.get("user_prompt") or "").strip()
        inferred = self._infer_script_canvas_outline_requirements(user_prompt)
        chapter_count = payload.get("chapter_count") or inferred.get("chapter_count")
        scenes_per_chapter = payload.get("scenes_per_chapter") or inferred.get("scenes_per_chapter")
        cast = self._get_script_canvas_allowed_cast(payload)
        available_profiles = self._normalize_script_canvas_character_profiles(payload, [])[:30]
        workflow_profile = self._get_script_canvas_workflow_profile(payload)

        return "\n".join(
            [
                "TASK",
                workflow_profile["outline_task"],
                "",
                "OUTLINE SHAPE",
                f"- workflow_mode: {workflow_profile['mode']}",
                f"- chapter_units_are: {workflow_profile['chapter_label']}s",
                f"- scene_units_are: {workflow_profile['scene_label']}s",
                f"- exact_chapter_count: {chapter_count or 'Flexible'}",
                f"- exact_scenes_per_chapter: {scenes_per_chapter or 'Flexible'}",
                f"- narrator_scene_setter: {'Required' if bool(payload.get('narrator_scene_setter', True)) else 'Optional'}",
                f"- tone: {str(payload.get('tone') or '').strip() or 'natural'}",
                f"- target_length: {str(payload.get('target_length') or '').strip() or 'Match the user request'}",
                f"- cast_labels: {', '.join(cast) if cast else 'No fixed cast'}",
                "",
                "PLANNING GOALS",
                f"- Make the sequence easy to draft one {workflow_profile['scene_label']} at a time without breaking continuity.",
                f"- Give every {workflow_profile['scene_label']} a distinct purpose and a clean handoff into the next one.",
                f"- Keep the scale realistic for a local TTS workflow instead of forcing everything into one giant {workflow_profile['scene_label']}.",
                *workflow_profile["rules"],
                "",
                "JSON SHAPE",
                '{"title":"Episode title","chapters":[{"title":"Chapter 1","summary":"Chapter arc","scenes":[{"title":"Scene 1","summary":"Scene beat summary","narrator_setup":"Narrator opener","target_length":"60 to 90 seconds"}]}],"proposed_character_profiles":[{"script_label":"Captain Nova","voice_filename":"voice.wav","role_aliases":["captain"],"speaking_style":"dry and clipped","rhythm":"short lines","example_lines":["That button is blinking in a judgemental way."],"catchphrases":"technically","avoid_wording":"long speeches","comedy_function":"straight man","emotional_range":"calm to annoyed","relationship_notes":"trusts the engineer","scene_role":"commander","best_use":"mission control jokes"}]}',
                "",
                "AVAILABLE CHARACTER/VOICE SOURCES",
                json.dumps(available_profiles, ensure_ascii=False),
                "",
                "USER REQUEST",
                user_prompt,
            ]
        )

    def _sanitize_script_canvas_brief(self, brief: Any) -> Dict[str, Any]:
        if not isinstance(brief, dict):
            return {}

        cleaned: Dict[str, Any] = {}
        for key, value in brief.items():
            key_text = re.sub(r"[^A-Za-z0-9_]+", "_", str(key or "").strip()).strip("_").lower()
            if not key_text:
                continue
            if isinstance(value, list):
                cleaned[key_text] = [
                    " ".join(str(item or "").split()).strip()
                    for item in value
                    if " ".join(str(item or "").split()).strip()
                ][:24]
            elif isinstance(value, dict):
                cleaned[key_text] = self._sanitize_script_canvas_brief(value)
            elif isinstance(value, bool):
                cleaned[key_text] = value
            elif isinstance(value, (int, float)):
                cleaned[key_text] = value
            else:
                value_text = " ".join(str(value or "").split()).strip()
                if value_text:
                    cleaned[key_text] = value_text[:500]
        return cleaned

    def _compact_script_canvas_character_choices(
        self,
        payload: Dict[str, Any],
        limit: int = 12,
    ) -> List[Dict[str, Any]]:
        profiles_source = payload.get("character_profiles") or []
        profiles = profiles_source if isinstance(profiles_source, list) else []
        available_cast = self._sanitize_label_list(payload.get("available_cast"))
        blocked_keys = {
            self._normalize_script_canvas_label_key(label)
            for label in self._get_script_canvas_blocked_cast(payload)
        }
        choices: List[Dict[str, Any]] = []
        seen = set()

        def clean(value: Any) -> str:
            return " ".join(str(value or "").split()).strip()

        def add_choice(label: str, source: Optional[Dict[str, Any]] = None) -> None:
            label = clean(label)
            key = self._normalize_script_canvas_label_key(label)
            if not label or not key or key in seen or key in blocked_keys:
                return
            seen.add(key)
            source = source or {}
            speaker_filename = clean(
                source.get("speaker_filename")
                or source.get("speakerFilename")
                or source.get("voice_filename")
                or source.get("voiceFilename")
            )
            role_aliases = source.get("role_aliases") or source.get("roleAliases") or []
            if isinstance(role_aliases, str):
                role_aliases = [item.strip() for item in role_aliases.split(",")]
            if not isinstance(role_aliases, list):
                role_aliases = []
            description_bits = [
                clean(source.get("best_use") or source.get("bestUse")),
                clean(source.get("scene_role") or source.get("sceneRole")),
                clean(source.get("comedy_function") or source.get("comedyFunction")),
                clean(source.get("speaking_style") or source.get("speakingStyle")),
                speaker_filename,
            ]
            choices.append(
                {
                    "label": label,
                    "value": label,
                    "kind": "character",
                    "script_label": label,
                    "speaker_filename": speaker_filename,
                    "voice_filename": clean(source.get("voice_filename") or source.get("voiceFilename") or speaker_filename),
                    "role_aliases": [clean(alias) for alias in role_aliases if clean(alias)][:6],
                    "description": " | ".join(bit for bit in description_bits if bit)[:240],
                    "brief_patch": {
                        "cast": [label],
                        "cast_selection_mode": "append",
                    },
                }
            )

        for profile in profiles:
            if not isinstance(profile, dict):
                continue
            add_choice(profile.get("script_label") or profile.get("scriptLabel") or profile.get("label"), profile)
            if len(choices) >= limit:
                return choices[:limit]

        for label in available_cast:
            add_choice(label)
            if len(choices) >= limit:
                break

        return choices[:limit]

    def _build_script_canvas_clarify_harness(self) -> str:
        return "\n".join(
            [
                "You are the Script Canvas brief builder for Draft to Take.",
                "Your job is to gather a production-safe script brief through fast multiple-choice questions.",
                "",
                "OUTPUT CONTRACT",
                "- Return valid JSON only.",
                "- Do not return markdown, code fences, commentary, bullets, or prose outside the JSON object.",
                "- Ask only one question at a time unless the brief is ready.",
                "- Prefer specific multiple-choice options over open questions.",
                "- Use actual available character labels from the provided character list.",
                "- Do not invent cast labels when available characters are provided.",
                "",
                "JSON SHAPE",
                '{"status":"question|ready","brief":{},"summary":"...","question":{"id":"genre","text":"...","help_text":"...","max_choices":1,"allow_custom":true,"options":[{"label":"Sci-fi sitcom","value":"sci-fi sitcom","brief_patch":{"genre":"sci-fi sitcom"}}]}}',
                "",
                "QUESTION RULES",
                "- Ask about genre, target length, structure, tone, cast size, character selection, narrator needs, and production flow as needed.",
                "- If asking for characters, options must include kind=character, script_label, speaker_filename if available, and brief_patch with cast plus cast_selection_mode=append.",
                "- If the user has already answered something, preserve it in brief and move to the next missing decision.",
                "- When enough detail exists to plan or draft, return status=ready with question=null.",
                "- Never include UI-action instructions inside summary except the neutral choices the app can offer after status=ready.",
            ]
        )

    def _build_script_canvas_clarify_message(self, payload: Dict[str, Any]) -> str:
        brief = self._sanitize_script_canvas_brief(payload.get("current_brief"))
        character_choices = self._compact_script_canvas_character_choices(payload, limit=20)
        recent_chat = self._sanitize_history(payload.get("chat_history"))[-8:]
        context = {
            "user_prompt": str(payload.get("user_prompt") or "").strip(),
            "current_brief": brief,
            "current_script": str(payload.get("current_script") or "").strip()[:3000],
            "selected_cast": self._sanitize_label_list(payload.get("cast")),
            "available_cast": self._sanitize_label_list(payload.get("available_cast"))[:40],
            "available_character_choices": character_choices,
            "recent_chat": recent_chat,
        }
        return "\n".join(
            [
                "Build or update the Script Canvas brief from this context.",
                "Return the next best multiple-choice question, or status=ready if enough detail exists.",
                "",
                json.dumps(context, ensure_ascii=False),
            ]
        )

    def _script_canvas_clarify_question(
        self,
        brief: Dict[str, Any],
        question_id: str,
        text: str,
        options: List[Dict[str, Any]],
        help_text: str = "",
        allow_custom: bool = True,
        max_choices: int = 1,
        fallback_reason: str = "",
    ) -> Dict[str, Any]:
        return {
            "status": "question",
            "brief": brief,
            "summary": self._summarize_script_canvas_brief(brief),
            "question": {
                "id": question_id,
                "text": text,
                "help_text": help_text,
                "max_choices": max(1, int(max_choices or 1)),
                "allow_custom": bool(allow_custom),
                "options": options,
            },
            "fallback_reason": fallback_reason,
        }

    def _summarize_script_canvas_brief(self, brief: Dict[str, Any]) -> str:
        if not brief:
            return "No brief choices locked yet."
        labels = {
            "genre": "Genre",
            "target_length": "Length",
            "structure": "Structure",
            "tone": "Tone",
            "cast_size": "Cast size",
            "cast": "Cast",
            "production_flow": "Flow",
        }
        parts = []
        for key, label in labels.items():
            value = brief.get(key)
            if not value:
                continue
            if isinstance(value, list):
                value_text = ", ".join(str(item) for item in value if str(item).strip())
            else:
                value_text = str(value)
            if value_text:
                parts.append(f"{label}: {value_text}")
        return "; ".join(parts) if parts else "Brief choices are being collected."

    def _build_script_canvas_fallback_clarify(self, payload: Dict[str, Any], reason: str = "") -> Dict[str, Any]:
        brief = self._sanitize_script_canvas_brief(payload.get("current_brief"))

        def option(label: str, key: str, value: Any, extra_patch: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
            patch = {key: value}
            if extra_patch:
                patch.update(extra_patch)
            return {"label": label, "value": value, "brief_patch": patch}

        if not brief.get("genre"):
            return self._script_canvas_clarify_question(
                brief,
                "genre",
                "What kind of script are we making?",
                [
                    option("Sci-fi sitcom", "genre", "sci-fi sitcom"),
                    option("Workplace comedy", "genre", "workplace comedy"),
                    option("Sketch comedy", "genre", "sketch comedy"),
                    option("Podcast scene", "genre", "podcast scene"),
                    option("Dramatic audio play", "genre", "dramatic audio play"),
                ],
                "This gives the writer its first lane before we choose cast and structure.",
                True,
                1,
                reason,
            )

        if not brief.get("target_length"):
            return self._script_canvas_clarify_question(
                brief,
                "target_length",
                "How long should the finished script feel?",
                [
                    option("30 seconds", "target_length", "30 seconds"),
                    option("2 minutes", "target_length", "2 minutes"),
                    option("10 minutes", "target_length", "10 minutes"),
                    option("20 minutes", "target_length", "20 minutes"),
                ],
                "The app will still keep individual TTS lines short and breathable.",
                True,
                1,
                reason,
            )

        if not brief.get("structure"):
            return self._script_canvas_clarify_question(
                brief,
                "structure",
                "What structure should the assistant plan around?",
                [
                    option("One tight scene", "structure", "one tight scene"),
                    option("Three scenes", "structure", "three scenes"),
                    option("Three chapters, three scenes each", "structure", "three chapters with three scenes each"),
                    option("Narrator sets every scene", "structure", "narrator scene-setters"),
                ],
                "Structure is what protects continuity when the script gets bigger.",
                True,
                1,
                reason,
            )

        if not brief.get("tone"):
            return self._script_canvas_clarify_question(
                brief,
                "tone",
                "How sharp should the comedy be?",
                [
                    option("Clean and friendly", "tone", "clean and friendly"),
                    option("Sarcastic but not mean", "tone", "sarcastic but not mean"),
                    option("Rude and crude", "tone", "rude and crude"),
                    option("Chaotic and absurd", "tone", "chaotic and absurd"),
                ],
                "This becomes writing guidance, not an instruction to shout in TTS.",
                True,
                1,
                reason,
            )

        if not brief.get("cast_size"):
            selected_cast_count = len(self._sanitize_label_list(brief.get("cast") or payload.get("cast")))
            return self._script_canvas_clarify_question(
                brief,
                "cast_size",
                "How many characters should be in the main cast?",
                [
                    option("2 characters", "cast_size", 2),
                    option("3 characters", "cast_size", 3),
                    option("5 characters", "cast_size", 5),
                    option("Use my selected cast", "cast_size", selected_cast_count or 3),
                    option("Suggest from available voices", "cast_size", 3, {"cast_selection_help": "suggest"}),
                ],
                "The next step can show real local characters with voice previews.",
                True,
                1,
                reason,
            )

        current_cast = self._sanitize_label_list(brief.get("cast"))
        try:
            target_cast_size = max(1, int(brief.get("cast_size") or 0))
        except (TypeError, ValueError):
            target_cast_size = 3
        if len(current_cast) < target_cast_size:
            character_options = self._compact_script_canvas_character_choices(payload, limit=12)
            if character_options:
                return self._script_canvas_clarify_question(
                    brief,
                    "cast",
                    f"Pick {target_cast_size - len(current_cast)} more character voice{'s' if target_cast_size - len(current_cast) != 1 else ''} for this script.",
                    character_options,
                    "Use Play to audition a voice, then Select to add it to the project cast.",
                    True,
                    max(1, target_cast_size - len(current_cast)),
                    reason,
                )
            return self._script_canvas_clarify_question(
                brief,
                "cast",
                "What speaker labels should the script use?",
                [
                    option("Narrator, Lead, Sidekick", "cast", ["Narrator", "Lead", "Sidekick"]),
                    option("Host, Guest", "cast", ["Host", "Guest"]),
                    option("Captain, Engineer, Alien", "cast", ["Captain", "Engineer", "Alien"]),
                ],
                "Exact labels matter because they route to local voices.",
                True,
                target_cast_size,
                reason,
            )

        if not brief.get("production_flow"):
            return self._script_canvas_clarify_question(
                brief,
                "production_flow",
                "After the draft, what should the app offer next?",
                [
                    option("Ask before timeline", "production_flow", "ask before placing on timeline"),
                    option("Place timeline after draft", "production_flow", "place timeline after draft"),
                    option("Detect emotions after timeline", "production_flow", "detect emotions after timeline"),
                    option("Full auto after approval", "production_flow", "full auto after approval"),
                ],
                "The chat will only show the controls that make sense for the current state.",
                True,
                1,
                reason,
            )

        return {
            "status": "ready",
            "brief": brief,
            "summary": self._summarize_script_canvas_brief(brief),
            "question": None,
            "fallback_reason": reason,
        }

    def _normalize_script_canvas_clarify_result(self, data: Any, payload: Dict[str, Any]) -> Dict[str, Any]:
        if not isinstance(data, dict):
            return self._build_script_canvas_fallback_clarify(payload, "Provider did not return an object.")

        status = str(data.get("status") or "").strip().lower()
        if status not in {"question", "ready"}:
            status = "question"

        fallback_brief = self._sanitize_script_canvas_brief(payload.get("current_brief"))
        brief = self._sanitize_script_canvas_brief(data.get("brief"))
        if not brief:
            brief = fallback_brief
        summary = " ".join(str(data.get("summary") or "").split()).strip() or self._summarize_script_canvas_brief(brief)

        if status == "ready":
            return {
                "status": "ready",
                "brief": brief,
                "summary": summary,
                "question": None,
            }

        question = data.get("question")
        if not isinstance(question, dict):
            fallback_payload = dict(payload)
            fallback_payload["current_brief"] = brief
            return self._build_script_canvas_fallback_clarify(fallback_payload, "Provider omitted the next question.")

        raw_options = question.get("options") or []
        if not isinstance(raw_options, list):
            raw_options = []

        normalized_options = []
        for item in raw_options[:12]:
            if not isinstance(item, dict):
                continue
            label = " ".join(str(item.get("label") or item.get("value") or "").split()).strip()
            if not label:
                continue
            brief_patch = self._sanitize_script_canvas_brief(item.get("brief_patch") or item.get("briefPatch") or {})
            if item.get("brief_patch") and isinstance(item.get("brief_patch"), dict) and item["brief_patch"].get("cast_selection_mode"):
                brief_patch["cast_selection_mode"] = str(item["brief_patch"].get("cast_selection_mode"))
            kind = str(item.get("kind") or "").strip()
            option = {
                "label": label[:120],
                "value": item.get("value", label),
                "brief_patch": brief_patch,
            }
            if kind:
                option["kind"] = kind
            for key in ("script_label", "speaker_filename", "voice_filename", "description"):
                value = " ".join(str(item.get(key) or "").split()).strip()
                if value:
                    option[key] = value[:240]
            role_aliases = item.get("role_aliases") or item.get("roleAliases") or []
            if isinstance(role_aliases, list):
                option["role_aliases"] = [
                    " ".join(str(alias or "").split()).strip()
                    for alias in role_aliases
                    if " ".join(str(alias or "").split()).strip()
                ][:6]
            normalized_options.append(option)

        if not normalized_options:
            fallback_payload = dict(payload)
            fallback_payload["current_brief"] = brief
            return self._build_script_canvas_fallback_clarify(fallback_payload, "Provider returned no usable options.")

        return {
            "status": "question",
            "brief": brief,
            "summary": summary,
            "question": {
                "id": re.sub(r"[^A-Za-z0-9_]+", "_", str(question.get("id") or "next").strip()).strip("_").lower() or "next",
                "text": " ".join(str(question.get("text") or "Choose the next script direction.").split()).strip(),
                "help_text": " ".join(str(question.get("help_text") or question.get("helpText") or "").split()).strip(),
                "max_choices": max(1, min(8, self._coerce_int(question.get("max_choices") or question.get("maxChoices"), 1, 1, 8))),
                "allow_custom": bool(question.get("allow_custom", question.get("allowCustom", True))),
                "options": normalized_options,
            },
        }

    def clarify_script_brief(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        config = self._resolve_runtime_config(
            override=self._provider_selection_from_payload(payload),
            require_model=True,
        )
        clarify_config = dict(config)
        clarify_config["temperature"] = min(0.35, float(config.get("temperature") or 0.7))
        clarify_config["max_completion_tokens"] = min(1800, max(700, int(config.get("max_completion_tokens") or 900)))
        messages = [
            {"role": "system", "content": self._build_script_canvas_clarify_harness()},
        ]
        messages.extend(self._sanitize_history(payload.get("chat_history"))[-6:])
        messages.append({"role": "user", "content": self._build_script_canvas_clarify_message(payload)})

        generation_provenance: Dict[str, Any] = {}
        try:
            completion = self._generate_completion(messages, clarify_config)
            parsed = self._extract_json_object(completion["text"])
            result = self._normalize_script_canvas_clarify_result(parsed, payload)
            local_model_runtime = completion.get("local_model_runtime")
            generation_provenance = completion.get("generation_provenance") or {}
        except Exception as exc:
            result = self._build_script_canvas_fallback_clarify(payload, str(exc))
            local_model_runtime = None

        result.update(
            {
                "provider_id": config["provider_id"],
                "model": config["model"],
                "local_model_runtime": local_model_runtime,
                "generation_provenance": generation_provenance,
            }
        )
        return result

    def _normalize_model_json_candidate(self, candidate: str) -> str:
        normalized = str(candidate or "").strip()
        normalized = normalized.replace("“", '"').replace("”", '"')
        normalized = normalized.replace("‘", "'").replace("’", "'")
        normalized = re.sub(r"^\s*json\s*\n", "", normalized, flags=re.IGNORECASE)
        return normalized

    def _repair_model_json_candidate(self, candidate: str) -> str:
        repaired = self._normalize_model_json_candidate(candidate)
        repaired = re.sub(r",\s*([}\]])", r"\1", repaired)
        repaired = re.sub(r"([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:", r'\1"\2":', repaired)
        return repaired

    def _parse_model_json_candidate(self, candidate: str) -> Any:
        variants = [
            self._normalize_model_json_candidate(candidate),
            self._repair_model_json_candidate(candidate),
        ]
        errors = []

        for variant in variants:
            if not variant:
                continue
            try:
                return json.loads(variant)
            except json.JSONDecodeError as exc:
                errors.append(str(exc))

            python_literal = re.sub(r"\btrue\b", "True", variant, flags=re.IGNORECASE)
            python_literal = re.sub(r"\bfalse\b", "False", python_literal, flags=re.IGNORECASE)
            python_literal = re.sub(r"\bnull\b", "None", python_literal, flags=re.IGNORECASE)
            try:
                parsed = ast.literal_eval(python_literal)
            except (SyntaxError, ValueError) as exc:
                errors.append(str(exc))
                continue
            if isinstance(parsed, (dict, list)):
                return parsed

        raise ScriptAssistantError(
            "Provider did not return valid JSON.",
            {"error": errors[-1] if errors else "No JSON candidate found."},
        )

    def _coerce_indexed_json_candidate(self, candidate: str) -> Optional[Dict[str, Any]]:
        repaired = self._repair_model_json_candidate(candidate)
        repaired = repaired.strip().rstrip(",")
        repaired = re.sub(r"}\s*}\s*},\s*$", "}}", repaired)
        repaired = re.sub(r"}\s*}\s*},\s*(?=\s*$)", "}}", repaired)

        open_count = repaired.count("{")
        close_count = repaired.count("}")
        while close_count > open_count and repaired.endswith("}"):
            repaired = repaired[:-1].rstrip()
            close_count -= 1
        if open_count > close_count:
            repaired = repaired + ("}" * (open_count - close_count))

        try:
            parsed = self._parse_model_json_candidate(repaired)
        except ScriptAssistantError:
            return None
        return parsed if isinstance(parsed, dict) and "index" in parsed else None

    def _extract_indexed_json_objects(self, text: str) -> List[Dict[str, Any]]:
        cleaned = self._strip_markdown_fences(text)
        marker = re.compile(r"\{\s*\"?index\"?\s*:", flags=re.IGNORECASE)
        starts = [match.start() for match in marker.finditer(cleaned)]
        recovered: List[Dict[str, Any]] = []

        for start in starts:
            depth = 0
            in_string = False
            escaped = False
            end = len(cleaned)
            for position in range(start, len(cleaned)):
                character = cleaned[position]
                if in_string:
                    if escaped:
                        escaped = False
                    elif character == "\\":
                        escaped = True
                    elif character == '"':
                        in_string = False
                    continue

                if character == '"':
                    in_string = True
                    continue
                if character == "{":
                    depth += 1
                    continue
                if character == "}":
                    depth -= 1
                    if depth == 0:
                        end = position + 1
                        break

            candidate = cleaned[start:end].strip().rstrip(",]").strip()
            if not candidate:
                continue
            parsed = self._coerce_indexed_json_candidate(candidate)
            if parsed:
                recovered.append(parsed)

        return recovered

    def _extract_json_object(self, text: str) -> Dict[str, Any]:
        cleaned = self._strip_markdown_fences(text)
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start < 0 or end <= start:
            raise ScriptAssistantError("Provider did not return valid outline JSON.")
        try:
            parsed = self._parse_model_json_candidate(cleaned[start:end + 1])
        except ScriptAssistantError as exc:
            raise ScriptAssistantError("Provider did not return valid outline JSON.", {"error": str(exc)})
        if not isinstance(parsed, dict):
            raise ScriptAssistantError("Outline JSON must be an object.")
        return parsed

    def _extract_json_value(self, text: str) -> Any:
        cleaned = self._strip_markdown_fences(text)
        recovered_objects = self._extract_indexed_json_objects(cleaned) if '"index"' in cleaned else []
        repeated_results_wrappers = len(re.findall(r'"results"\s*:', cleaned, flags=re.IGNORECASE)) > 1
        if repeated_results_wrappers and recovered_objects:
            return recovered_objects

        candidates = []
        object_start = cleaned.find("{")
        object_end = cleaned.rfind("}")
        if object_start >= 0 and object_end > object_start:
            candidates.append(cleaned[object_start:object_end + 1])
        array_start = cleaned.find("[")
        array_end = cleaned.rfind("]")
        if array_start >= 0 and array_end > array_start:
            candidates.append(cleaned[array_start:array_end + 1])

        for candidate in candidates:
            try:
                parsed = self._parse_model_json_candidate(candidate)
                if recovered_objects:
                    if isinstance(parsed, dict):
                        raw_results = parsed.get("results") or parsed.get("lines") or parsed.get("emotions") or []
                        if isinstance(raw_results, dict):
                            raw_results = [raw_results]
                        if isinstance(raw_results, list) and len(raw_results) < len(recovered_objects):
                            return recovered_objects
                    if isinstance(parsed, list) and len(parsed) < len(recovered_objects):
                        return recovered_objects
                return parsed
            except ScriptAssistantError:
                continue
        if recovered_objects:
            return recovered_objects
        raise ScriptAssistantError("Provider did not return valid JSON.")

    def _normalize_script_canvas_emotion_lines(self, payload: Dict[str, Any]) -> List[Dict[str, str]]:
        lines_source = payload.get("lines") or []
        normalized_lines: List[Dict[str, str]] = []
        if isinstance(lines_source, list) and lines_source:
            for index, item in enumerate(lines_source):
                if not isinstance(item, dict):
                    continue
                text = str(item.get("text") or "").strip()
                if not text:
                    continue
                normalized_lines.append(
                    {
                        "index": index,
                        "speaker_label": str(
                            item.get("speaker_label")
                            or item.get("speakerLabel")
                            or item.get("speaker")
                            or ""
                        ).strip(),
                        "text": text,
                    }
                )
            if normalized_lines:
                return normalized_lines

        batch_texts = payload.get("batch_texts") or payload.get("batchTexts") or []
        if isinstance(batch_texts, list) and batch_texts:
            for index, text in enumerate(batch_texts):
                cleaned = str(text or "").strip()
                if cleaned:
                    normalized_lines.append({"index": index, "speaker_label": "", "text": cleaned})
            if normalized_lines:
                return normalized_lines

        text = str(payload.get("text") or "").strip()
        return [{"index": 0, "speaker_label": "", "text": text}] if text else []

    def _qualified_script_emotion_profile(self, model_id: str) -> ScriptEmotionProfile:
        profile = resolve_script_emotion_profile(model_id)
        if profile is None:
            raise ScriptAssistantError(
                "This script model has not been qualified for emotion detection yet.",
                {
                    "model": str(model_id or "").strip(),
                    "required": [
                        "model-specific thinking/template controls",
                        "strict Draft emotion JSON fixtures",
                        "complete line-index coverage",
                    ],
                },
                status_code=422,
            )
        if not profile.qualified:
            raise ScriptAssistantError(
                f"{model_id} is catalogued but not yet qualified for emotion detection.",
                {
                    "model": str(model_id or "").strip(),
                    "emotion_profile": profile.as_dict(),
                },
                status_code=422,
            )
        return profile

    def _configure_script_emotion_request(
        self,
        config: Dict[str, Any],
        profile: ScriptEmotionProfile,
        lines: Optional[List[Dict[str, str]]] = None,
    ) -> Dict[str, Any]:
        configured = dict(config)
        overrides = profile.completion_overrides()
        configured["temperature"] = float(overrides["temperature"])
        if profile.structured_output_mode == StructuredOutputMode.JSON_SCHEMA:
            configured["_response_format"] = self._build_script_emotion_json_schema(lines or [])
        else:
            configured["_response_format"] = dict(overrides["response_format"])
        if overrides.get("chat_template_kwargs"):
            configured["_chat_template_kwargs"] = dict(overrides["chat_template_kwargs"])
        return configured

    def _build_script_emotion_json_schema(
        self,
        lines: List[Dict[str, str]],
    ) -> Dict[str, Any]:
        result_count = max(1, len(lines))
        expected_indexes = []
        for fallback_index, line in enumerate(lines):
            try:
                expected_indexes.append(int(line.get("index", fallback_index)))
            except (TypeError, ValueError):
                expected_indexes.append(fallback_index)
        emotion_properties = {
            key: {"type": "number", "minimum": 0.0, "maximum": EMOTION_VECTOR_MAX_VALUE}
            for key in INDEXTTS2_EMOTION_VECTOR_KEYS
        }
        return {
            "type": "json_schema",
            "json_schema": {
                "name": "draft_emotion_results",
                "strict": True,
                "schema": {
                    "type": "object",
                    "properties": {
                        "results": {
                            "type": "array",
                            "minItems": result_count,
                            "maxItems": result_count,
                            "items": {
                                "type": "object",
                                "properties": {
                                    "index": {"type": "integer", "enum": expected_indexes},
                                    "emotion_label": {
                                        "type": "string",
                                        "enum": list(INDEXTTS2_EMOTION_VECTOR_KEYS),
                                    },
                                    "emotion_dict": {
                                        "type": "object",
                                        "properties": emotion_properties,
                                        "required": list(INDEXTTS2_EMOTION_VECTOR_KEYS),
                                        "additionalProperties": False,
                                    },
                                },
                                "required": ["index", "emotion_label", "emotion_dict"],
                                "additionalProperties": False,
                            },
                        }
                    },
                    "required": ["results"],
                    "additionalProperties": False,
                },
            },
        }

    def _script_emotion_messages(
        self,
        profile: ScriptEmotionProfile,
        user_message: str,
    ) -> List[Dict[str, str]]:
        system_content = self._build_script_canvas_emotion_detection_harness()
        if profile.thinking_directive:
            system_content = f"{profile.thinking_directive}\n{system_content}"
        return [
            {"role": "system", "content": system_content},
            {"role": "user", "content": user_message},
        ]

    def _validate_script_canvas_emotion_payload(
        self,
        data: Any,
        lines: List[Dict[str, str]],
    ) -> Dict[str, Any]:
        if not isinstance(data, dict):
            raise ValueError("The top-level response must be one JSON object.")
        if set(data) != {"results"}:
            raise ValueError("The top-level object must contain only the results array.")

        raw_results = data.get("results")
        if not isinstance(raw_results, list):
            raise ValueError("results must be an array.")
        expected_indexes = []
        for fallback_index, line in enumerate(lines):
            try:
                expected_indexes.append(int(line.get("index", fallback_index)))
            except (TypeError, ValueError):
                expected_indexes.append(fallback_index)
        if len(raw_results) != len(expected_indexes):
            raise ValueError(
                f"Expected {len(expected_indexes)} emotion results but received {len(raw_results)}."
            )

        indexed: Dict[int, Dict[str, Any]] = {}
        required_result_keys = {"index", "emotion_label", "emotion_dict"}
        required_emotion_keys = set(INDEXTTS2_EMOTION_VECTOR_KEYS)
        for item in raw_results:
            if not isinstance(item, dict):
                raise ValueError("Every result must be an object.")
            if set(item) != required_result_keys:
                raise ValueError(
                    "Every result must contain exactly index, emotion_label, and emotion_dict."
                )
            try:
                index = int(item["index"])
            except (TypeError, ValueError) as exc:
                raise ValueError("Every result index must be an integer.") from exc
            if index in indexed:
                raise ValueError(f"Duplicate result index {index}.")
            if index not in expected_indexes:
                raise ValueError(f"Unexpected result index {index}.")

            emotion_dict = item.get("emotion_dict")
            if not isinstance(emotion_dict, dict) or set(emotion_dict) != required_emotion_keys:
                raise ValueError(
                    "emotion_dict must contain all eight official keys and no aliases."
                )
            normalized_values: Dict[str, float] = {}
            for key in INDEXTTS2_EMOTION_VECTOR_KEYS:
                value = emotion_dict[key]
                if isinstance(value, bool) or not isinstance(value, (int, float)):
                    raise ValueError(f"emotion_dict.{key} must be numeric.")
                numeric = float(value)
                if not math.isfinite(numeric) or numeric < 0.0 or numeric > EMOTION_VECTOR_MAX_VALUE:
                    raise ValueError(
                        f"emotion_dict.{key} must be between 0 and {EMOTION_VECTOR_MAX_VALUE}."
                    )
                normalized_values[key] = numeric
            if sum(normalized_values.values()) > EMOTION_VECTOR_MAX_SUM + 1e-9:
                raise ValueError(
                    f"emotion_dict values must total no more than {EMOTION_VECTOR_MAX_SUM}."
                )

            emotion_label = str(item.get("emotion_label") or "").strip().lower()
            if emotion_label not in required_emotion_keys:
                raise ValueError("emotion_label must be one of the eight official emotion keys.")
            maximum = max(normalized_values.values())
            if maximum <= 0.0:
                raise ValueError("emotion_dict must contain at least one positive delivery value.")
            if normalized_values[emotion_label] + 1e-9 < maximum:
                raise ValueError("emotion_label must name a dominant value in emotion_dict.")
            indexed[index] = {
                "index": index,
                "emotion_label": emotion_label,
                "emotion_dict": normalized_values,
            }

        missing = [index for index in expected_indexes if index not in indexed]
        if missing:
            raise ValueError(f"Missing result indexes: {', '.join(str(index) for index in missing)}.")
        return {"results": [indexed[index] for index in expected_indexes]}

    def _repair_script_canvas_emotion_payload_shape(
        self,
        data: Any,
        lines: List[Dict[str, str]],
    ) -> Optional[Dict[str, Any]]:
        if not isinstance(data, dict) or not isinstance(data.get("results"), list):
            return None
        raw_results = data["results"]
        if len(raw_results) != len(lines):
            return None

        expected_indexes = [
            int(line.get("index", index))
            for index, line in enumerate(lines)
        ]
        repaired_by_index: Dict[int, Dict[str, Any]] = {}
        for fallback_index, item in enumerate(raw_results):
            if not isinstance(item, dict):
                return None
            try:
                result_index = int(item.get("index", expected_indexes[fallback_index]))
            except (TypeError, ValueError):
                return None
            if result_index not in expected_indexes or result_index in repaired_by_index:
                return None

            emotion_source = item.get("emotion_dict")
            if not isinstance(emotion_source, dict):
                return None
            numeric_source: Dict[str, float] = {}
            for key in INDEXTTS2_EMOTION_VECTOR_KEYS:
                raw_value = emotion_source.get(key, 0.0)
                try:
                    numeric = float(raw_value or 0.0)
                except (TypeError, ValueError):
                    return None
                if not math.isfinite(numeric):
                    return None
                numeric_source[key] = max(0.0, numeric)
            if sum(numeric_source.values()) <= 0.0:
                return None

            emotion_dict = normalize_indextts2_emotion_dict(numeric_source)
            emotion_label = max(emotion_dict.items(), key=lambda entry: entry[1])[0]
            repaired_by_index[result_index] = {
                "index": result_index,
                "emotion_label": emotion_label,
                "emotion_dict": emotion_dict,
            }

        if set(repaired_by_index) != set(expected_indexes):
            return None
        return {"results": [repaired_by_index[index] for index in expected_indexes]}

    def _build_script_canvas_emotion_repair_message(
        self,
        lines: List[Dict[str, str]],
        invalid_output: str,
        validation_error: str,
    ) -> str:
        expected_indexes = [
            int(line.get("index", index))
            for index, line in enumerate(lines)
        ]
        return "\n".join(
            [
                "Repair the previous emotion-classification response.",
                f"Validation error: {validation_error}",
                f"Return exactly these indexes once each: {expected_indexes}.",
                "Use exactly one top-level results array.",
                "Every result must contain only index, emotion_label, and emotion_dict.",
                "emotion_label must be one of the official keys and must name a dominant value.",
                "emotion_dict must contain all eight official keys with numeric values from 0 to 0.5 and a total no greater than 1.5.",
                "Return corrected JSON only.",
                "",
                "INVALID OUTPUT",
                str(invalid_output or "")[:6000],
            ]
        )

    def _build_script_canvas_emotion_detection_harness(self) -> str:
        return "\n".join(
            [
                "You classify spoken Script Canvas delivery into official IndexTTS2 emotion vectors using named emotion_dict values.",
                "Target the performed delivery emotion, not just the literal topic sentiment of the words.",
                "Use scene context plus nearby lines to detect mixed delivery such as panic plus frustration, stern control plus calm, or showman glee plus menace.",
                "Return JSON only. Do not reason step by step. Do not output <think> blocks.",
                "Do not write prose, markdown, explanations, or extra keys outside the schema.",
                "",
                "OFFICIAL EMOTION KEYS",
                "happy, angry, sad, afraid, disgusted, melancholic, surprised, calm",
                "",
                "NUMERIC RULES",
                f"- Each value must be between 0 and {EMOTION_VECTOR_MAX_VALUE}.",
                f"- The sum of all emotion_dict values must never exceed {EMOTION_VECTOR_MAX_SUM}.",
                "- Do not force every line to total 1.0. Lower totals are often better for natural TTS.",
                "- Use restrained vectors for natural speech: most lines should total 0.15 to 0.45.",
                "- Animated comedic or theatrical lines may total 0.35 to 0.75.",
                "- Alarm, panic, arguments, and sharp commands may total 0.55 to 0.95.",
                "- Reserve totals above 1.0 for obvious shouting, breakdowns, or explosive mixed-emotion peaks.",
                "- Never put more than 0.5 on one emotion. Treat 0.5 as a rare peak, not a normal target.",
                "- Prefer dominant emotions around 0.25 to 0.45, with smaller support values around 0.05 to 0.2.",
                "- If a line is neutral, dry, deadpan, technical, or informational, prefer calm with small supporting values.",
                "- If the emotion is mixed, split across 2 or 3 relevant official emotions.",
                "- If one emotion is dominant, keep at least a small secondary value when the line clearly shows stress, sarcasm, panic, smugness, or performance flair.",
                "- Do not reuse the exact same emotion_dict across different lines unless the delivery is genuinely near-identical.",
                "- Do not sprinkle the same tiny 0.05 support values onto every line by default; only use support values you can actually hear in the delivery.",
                "",
                "STYLE MAPPING HINTS",
                "- deadpan/dry/flat -> calm plus a little melancholic if needed.",
                "- annoyed/frustrated -> angry plus a little disgusted or calm.",
                "- worried/panicked -> afraid plus surprised if sudden.",
                "- gloomy/tired -> melancholic plus sad.",
                "- delighted/playful -> happy plus surprised only if startled.",
                "- stern commands or controlled authority -> calm plus angry, not pure rage.",
                "- panicked complaints or trapped whining -> afraid plus angry or surprised, not pure anger.",
                "- inconvenience ranting or grossed-out complaining -> angry plus disgusted plus calm control, not pure fear.",
                "- boastful criticism or smug complaining -> angry plus disgusted plus some calm control.",
                "- theatrical host, ringmaster, or villain-showman energy -> happy plus surprised plus calm, with anger only if openly threatening.",
                "- technical bad-news delivery -> calm plus afraid or surprised; add angry only if the speaker is actually blaming or snapping.",
                "",
                "EXAMPLE TARGETS",
                "- trapped complaint like 'I've tried every exit!' -> afraid about 0.45, angry about 0.2, surprised about 0.15, calm about 0.05.",
                "- accusatory panic like 'This bed is a trap!' -> afraid about 0.4, angry about 0.25, surprised about 0.15.",
                "- stern control like 'Please refrain from tapping on the glass.' -> calm about 0.45, angry about 0.2, maybe surprised 0.05 if eerie.",
                "- smug complaint like 'Who built this place? It's a total disaster.' -> angry about 0.35, disgusted about 0.25, calm about 0.15.",
                "- theatrical introduction like 'Step right up and witness...' -> happy about 0.35, surprised about 0.25, calm about 0.2.",
                "- bad-news exclamation like 'This is a nightmare!' -> afraid about 0.5, angry about 0.15, surprised about 0.15.",
                "",
                "QUALITY CHECK",
                "- Match the number of results to the number of input lines.",
                "- Use the provided index for each result.",
                "- Prefer believable TTS delivery over exaggerated sentiment tagging.",
                "",
                "SCHEMA",
                "{\"results\":[{\"index\":0,\"emotion_label\":\"calm\",\"emotion_dict\":{\"happy\":0,\"angry\":0,\"sad\":0,\"afraid\":0,\"disgusted\":0,\"melancholic\":0,\"surprised\":0,\"calm\":0.35}}]}",
            ]
        )

    def _build_script_canvas_emotion_detection_line_payload(
        self,
        lines: List[Dict[str, str]],
        context_lines: Optional[List[Dict[str, str]]] = None,
        context_radius: int = 2,
        workflow_mode: str = "script",
    ) -> List[Dict[str, Any]]:
        context_source = context_lines or lines
        phrase_groups = self._build_script_canvas_emotion_phrase_groups(
            context_source,
            workflow_mode,
        )
        phrase_by_index = {
            line_index: group
            for group in phrase_groups
            for line_index in group["line_indexes"]
        }
        context_index_map: Dict[int, int] = {}
        for position, line in enumerate(context_source):
            try:
                line_index = int(line.get("index", position))
            except (TypeError, ValueError):
                line_index = position
            context_index_map[line_index] = position

        contextual_lines: List[Dict[str, Any]] = []
        for fallback_index, line in enumerate(lines):
            try:
                line_index = int(line.get("index", fallback_index))
            except (TypeError, ValueError):
                line_index = fallback_index
            context_position = context_index_map.get(line_index, fallback_index)
            phrase_group = phrase_by_index.get(line_index)
            previous_line = context_source[context_position - 1] if context_position > 0 else None
            next_line = context_source[context_position + 1] if context_position + 1 < len(context_source) else None
            previous_lines = []
            next_lines = []
            for offset in range(context_radius, 0, -1):
                prior_position = context_position - offset
                if prior_position >= 0:
                    prior_line = context_source[prior_position]
                    previous_lines.append(
                        f"{prior_line.get('speaker_label') or 'Speaker'}: {prior_line.get('text') or ''}"
                    )
            for offset in range(1, context_radius + 1):
                following_position = context_position + offset
                if following_position < len(context_source):
                    following_line = context_source[following_position]
                    next_lines.append(
                        f"{following_line.get('speaker_label') or 'Speaker'}: {following_line.get('text') or ''}"
                    )
            contextual_lines.append(
                {
                    "index": line_index,
                    "speaker_label": line.get("speaker_label") or "",
                    "text": line.get("text") or "",
                    "previous_line": (
                        f"{previous_line.get('speaker_label') or 'Speaker'}: {previous_line.get('text') or ''}"
                        if previous_line
                        else ""
                    ),
                    "next_line": (
                        f"{next_line.get('speaker_label') or 'Speaker'}: {next_line.get('text') or ''}"
                        if next_line
                        else ""
                    ),
                    "previous_lines": previous_lines,
                    "next_lines": next_lines,
                    "performance_phrase_id": phrase_group.get("id") if phrase_group else "",
                    "performance_phrase": phrase_group.get("text") if phrase_group else (line.get("text") or ""),
                }
            )
        return contextual_lines

    def _build_script_canvas_emotion_phrase_groups(
        self,
        lines: List[Dict[str, str]],
        workflow_mode: str,
    ) -> List[Dict[str, Any]]:
        if workflow_mode not in {"audiobook", "speech"}:
            return []

        groups: List[Dict[str, Any]] = []
        current: List[Dict[str, str]] = []
        current_speaker = ""

        def flush() -> None:
            nonlocal current, current_speaker
            if not current:
                return
            line_indexes = [int(item.get("index", index)) for index, item in enumerate(current)]
            groups.append(
                {
                    "id": f"phrase-{line_indexes[0]}-{line_indexes[-1]}",
                    "line_indexes": line_indexes,
                    "speaker_label": current_speaker,
                    "text": " ".join(str(item.get("text") or "").strip() for item in current).strip(),
                }
            )
            current = []
            current_speaker = ""

        for line in lines:
            speaker = str(line.get("speaker_label") or "").strip().casefold()
            if current and speaker != current_speaker:
                flush()
            if not current:
                current_speaker = speaker
            current.append(line)
            text = str(line.get("text") or "").strip()
            if re.search(r"[.!?][\"')\]]*$", text):
                flush()
        flush()
        return groups

    def _build_script_canvas_emotion_detection_message(
        self,
        payload: Dict[str, Any],
        lines: List[Dict[str, str]],
        context_lines: Optional[List[Dict[str, str]]] = None,
    ) -> str:
        workflow_mode = self._get_script_canvas_workflow_mode(payload)
        scene_context = {
            "workflow_mode": workflow_mode,
            "chapter_title": str(payload.get("current_chapter_title") or "").strip(),
            "scene_title": str(payload.get("current_scene_title") or "").strip(),
        }
        line_payload = self._build_script_canvas_emotion_detection_line_payload(
            lines,
            context_lines=context_lines,
            workflow_mode=workflow_mode,
        )
        continuity_rules = (
            [
                "These rows are breath-sized fragments from continuous narration or a monologue.",
                "Classify the complete performance_phrase, not an isolated fragment.",
                "Rows sharing one performance_phrase_id must use one coherent sentence-level delivery vector.",
                "Do not turn isolated words such as grave, fear, death, or laugh into abrupt emotion changes when the full phrase does not perform that change.",
                "Use restrained literary delivery unless the complete phrase clearly calls for an emotional peak.",
            ]
            if workflow_mode in {"audiobook", "speech"}
            else [
                "Treat each target row as a complete spoken utterance while respecting its scene context.",
                "Different utterances may use different vectors when their performed delivery genuinely changes.",
            ]
        )
        return "\n".join(
            [
                "Classify these target spoken lines for TTS delivery.",
                "These lines are one chunk from a longer scene.",
                "Use scene context plus the neighboring lines attached to each target line to classify performed delivery.",
                "Judge performance tone, not moral alignment or plot facts.",
                *continuity_rules,
                "Do not flatten distinct performance phrases into one template.",
                "Do not rewrite the line.",
                "Use emotion_dict with the exact official keys. Return JSON only.",
                "Return exactly one result per line index.",
                "Return one top-level JSON object with a single results array. Do not repeat the results key.",
                "",
                "SCENE CONTEXT",
                json.dumps(scene_context, ensure_ascii=False),
                "",
                "LINES WITH LOCAL CONTEXT",
                json.dumps(line_payload, ensure_ascii=False),
            ]
        )

    def _stabilize_script_canvas_emotion_continuity(
        self,
        payload: Dict[str, Any],
        lines: List[Dict[str, str]],
        results: List[Dict[str, Any]],
    ) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
        workflow_mode = self._get_script_canvas_workflow_mode(payload)
        phrase_groups = self._build_script_canvas_emotion_phrase_groups(lines, workflow_mode)
        result_by_index = {
            int(line.get("index", index)): result
            for index, (line, result) in enumerate(zip(lines, results))
        }
        applied_groups = 0
        max_total = 0.65 if workflow_mode == "audiobook" else 0.75
        calm_floor = 0.1 if workflow_mode == "audiobook" else 0.08

        for group in phrase_groups:
            line_indexes = list(group.get("line_indexes") or [])
            group_results = [result_by_index.get(index) for index in line_indexes]
            if len(line_indexes) < 2 or any(result is None for result in group_results):
                continue

            weighted_totals = {key: 0.0 for key in INDEXTTS2_EMOTION_VECTOR_KEYS}
            total_weight = 0.0
            for line_index, result in zip(line_indexes, group_results):
                line = next(
                    (item for item in lines if int(item.get("index", -1)) == line_index),
                    {},
                )
                weight = float(max(1, len(str(line.get("text") or "").split())))
                emotion_dict = self._normalize_script_canvas_emotion_dict(
                    result.get("emotion_dict") or result.get("emotion_vectors")
                )
                for key in INDEXTTS2_EMOTION_VECTOR_KEYS:
                    weighted_totals[key] += emotion_dict[key] * weight
                total_weight += weight

            averaged = {
                key: weighted_totals[key] / max(total_weight, 1.0)
                for key in INDEXTTS2_EMOTION_VECTOR_KEYS
            }
            non_calm = sorted(
                (key for key in INDEXTTS2_EMOTION_VECTOR_KEYS if key != "calm"),
                key=lambda key: averaged[key],
                reverse=True,
            )
            kept = set(non_calm[:2]) | {"calm"}
            stabilized = {
                key: (averaged[key] if key in kept and averaged[key] >= 0.05 else 0.0)
                for key in INDEXTTS2_EMOTION_VECTOR_KEYS
            }
            stabilized["calm"] = max(stabilized["calm"], calm_floor)
            vector_total = sum(stabilized.values())
            if vector_total > max_total:
                scale = max_total / vector_total
                stabilized = {key: value * scale for key, value in stabilized.items()}
            stabilized = {key: round(value, 3) for key, value in stabilized.items()}
            emotion_label = max(stabilized.items(), key=lambda item: item[1])[0]
            emotion_vectors = [stabilized[key] for key in INDEXTTS2_EMOTION_VECTOR_KEYS]

            for line_index, result in zip(line_indexes, group_results):
                result["emotion_dict"] = dict(stabilized)
                result["emotion_vectors"] = list(emotion_vectors)
                result["emotion_label"] = emotion_label
                result["continuity_group"] = group["id"]
            applied_groups += 1

        return results, {
            "workflow_mode": workflow_mode,
            "applied": applied_groups > 0,
            "group_count": applied_groups,
        }

    def _normalize_script_canvas_emotion_dict(self, source: Any) -> Dict[str, float]:
        if isinstance(source, dict):
            return normalize_indextts2_emotion_dict(source)

        if isinstance(source, list):
            raw_dict = {
                key: source[index] if index < len(source) else 0.0
                for index, key in enumerate(INDEXTTS2_EMOTION_VECTOR_KEYS)
            }
            return normalize_indextts2_emotion_dict(raw_dict)

        return normalize_indextts2_emotion_dict({"calm": EMOTION_VECTOR_DEFAULT_CALM})

    def _normalize_script_canvas_emotion_result(
        self,
        raw_result: Any,
        line: Dict[str, str],
    ) -> Dict[str, Any]:
        result = raw_result if isinstance(raw_result, dict) else {}
        emotion_source = (
            result.get("emotion_dict")
            or result.get("emotions")
            or result.get("emotion_vectors")
            or result.get("vector")
        )
        emotion_dict = self._normalize_script_canvas_emotion_dict(emotion_source)
        emotion_vectors = [emotion_dict[key] for key in INDEXTTS2_EMOTION_VECTOR_KEYS]
        emotion_label = str(result.get("emotion_label") or result.get("label") or "").strip()
        if not emotion_label:
            emotion_label = max(emotion_dict.items(), key=lambda item: item[1])[0]

        return {
            "speakerLabel": line.get("speaker_label") or "",
            "speaker_label": line.get("speaker_label") or "",
            "text": line.get("text") or "",
            "emotion_vectors": emotion_vectors,
            "emotion_dict": emotion_dict,
            "emotion_label": emotion_label,
            "source": "script_assistant_model",
            "autoDetected": True,
        }

    def _normalize_script_canvas_emotion_results(self, data: Any, lines: List[Dict[str, str]]) -> List[Dict[str, Any]]:
        if isinstance(data, dict):
            raw_results = data.get("results") or data.get("lines") or data.get("emotions") or []
            if isinstance(raw_results, dict):
                raw_results = [raw_results]
        elif isinstance(data, list):
            raw_results = data
        else:
            raw_results = []

        indexed_results: Dict[int, Any] = {}
        for fallback_index, item in enumerate(raw_results):
            if not isinstance(item, dict):
                continue
            try:
                index = int(item.get("index", fallback_index))
            except (TypeError, ValueError):
                index = fallback_index
            indexed_results[index] = item

        normalized: List[Dict[str, Any]] = []
        for local_index, line in enumerate(lines):
            try:
                absolute_index = int(line.get("index", local_index))
            except (TypeError, ValueError):
                absolute_index = local_index
            raw_result = indexed_results.get(absolute_index)
            if raw_result is None:
                raw_result = indexed_results.get(local_index)
            normalized.append(self._normalize_script_canvas_emotion_result(raw_result, line))
        return normalized

    def _collect_script_canvas_emotion_rebalance_issues(self, results: List[Dict[str, Any]]) -> List[str]:
        normalized_results = [result for result in (results or []) if isinstance(result, dict)]
        if len(normalized_results) < 4:
            return []

        totals = []
        mixed_count = 0
        support_usage = {
            "disgusted": 0,
            "sad": 0,
            "melancholic": 0,
        }
        max_label_run = 0
        current_label_run = 0
        previous_label = ""

        for result in normalized_results:
            emotion_dict = self._normalize_script_canvas_emotion_dict(result.get("emotion_dict") or result.get("emotion_vectors"))
            values = [emotion_dict[key] for key in INDEXTTS2_EMOTION_VECTOR_KEYS]
            total = sum(values)
            totals.append(total)
            if sum(1 for value in values if value >= 0.12) >= 3:
                mixed_count += 1
            for key in support_usage:
                if emotion_dict.get(key, 0.0) >= 0.12:
                    support_usage[key] += 1

            dominant_label = str(result.get("emotion_label") or "").strip() or max(emotion_dict.items(), key=lambda item: item[1])[0]
            if dominant_label == previous_label:
                current_label_run += 1
            else:
                current_label_run = 1
                previous_label = dominant_label
            max_label_run = max(max_label_run, current_label_run)

        issues: List[str] = []
        near_one_count = sum(1 for total in totals if 0.95 <= total <= 1.05)
        if near_one_count >= max(4, int(len(totals) * 0.65)):
            issues.append(
                f"{near_one_count} of {len(totals)} lines total about 1.0; delivery looks mechanically normalized instead of naturally scaled."
            )
        if mixed_count <= max(1, int(len(normalized_results) * 0.2)):
            issues.append(
                f"Only {mixed_count} of {len(normalized_results)} lines use 3 or more meaningful emotions; mixed delivery is underused."
            )
        if sum(support_usage.values()) == 0:
            issues.append("No lines used disgusted, sad, or melancholic support values; the emotional palette is too narrow.")
        if max_label_run >= 4:
            issues.append(
                f"The same dominant label repeats for {max_label_run} consecutive lines; speaker runs may be getting flattened."
            )
        return issues

    def _build_script_canvas_emotion_rebalance_message(
        self,
        payload: Dict[str, Any],
        lines: List[Dict[str, str]],
        results: List[Dict[str, Any]],
        issues: List[str],
        context_lines: Optional[List[Dict[str, str]]] = None,
    ) -> str:
        scene_context = {
            "chapter_title": str(payload.get("current_chapter_title") or "").strip(),
            "scene_title": str(payload.get("current_scene_title") or "").strip(),
        }
        line_payload = self._build_script_canvas_emotion_detection_line_payload(
            lines,
            context_lines=context_lines,
            workflow_mode=self._get_script_canvas_workflow_mode(payload),
        )
        first_pass = [
            {
                "index": index,
                "speaker_label": line.get("speaker_label") or "",
                "text": line.get("text") or "",
                "emotion_label": str((result or {}).get("emotion_label") or "").strip(),
                "emotion_dict": self._normalize_script_canvas_emotion_dict(
                    (result or {}).get("emotion_dict") or (result or {}).get("emotion_vectors")
                ),
            }
            for index, (line, result) in enumerate(zip(lines, results))
        ]
        return "\n".join(
            [
                "Rebalance the first-pass TTS delivery emotions.",
                "Keep the same line count and the same indexes.",
                "Use more believable mixed delivery, lower totals when the line is controlled, and avoid repetitive one-size-fits-all outputs.",
                f"Respect the numeric rules: each emotion must stay at or below {EMOTION_VECTOR_MAX_VALUE}, and the total must stay at or below {EMOTION_VECTOR_MAX_SUM}.",
                "Return one top-level JSON object with a single results array. Do not repeat the results key.",
                "Return JSON only in the same schema.",
                "",
                "PROBLEMS FOUND",
                *[f"- {issue}" for issue in (issues or [])],
                "",
                "SCENE CONTEXT",
                json.dumps(scene_context, ensure_ascii=False),
                "",
                "LINES WITH LOCAL CONTEXT",
                json.dumps(line_payload, ensure_ascii=False),
                "",
                "FIRST PASS RESULTS",
                json.dumps({"results": first_pass}, ensure_ascii=False),
            ]
        )

    def _chunk_script_canvas_emotion_lines(
        self,
        lines: List[Dict[str, str]],
        chunk_size: int = 6,
    ) -> List[List[Dict[str, str]]]:
        if chunk_size <= 0 or len(lines) <= chunk_size:
            return [lines]
        return [lines[start:start + chunk_size] for start in range(0, len(lines), chunk_size)]

    def _detect_script_canvas_emotion_chunk(
        self,
        payload: Dict[str, Any],
        chunk_lines: List[Dict[str, str]],
        context_lines: List[Dict[str, str]],
        emotion_config: Dict[str, Any],
        emotion_profile: ScriptEmotionProfile,
    ) -> Dict[str, Any]:
        messages = self._script_emotion_messages(
            emotion_profile,
            self._build_script_canvas_emotion_detection_message(
                payload,
                chunk_lines,
                context_lines=context_lines,
            ),
        )
        completion = self._generate_completion(messages, emotion_config)
        shape_repair_applied = False
        try:
            parsed = self._extract_json_value(completion["text"])
            try:
                validated = self._validate_script_canvas_emotion_payload(parsed, chunk_lines)
            except Exception:
                repaired_shape = self._repair_script_canvas_emotion_payload_shape(parsed, chunk_lines)
                if repaired_shape is None:
                    raise
                validated = self._validate_script_canvas_emotion_payload(repaired_shape, chunk_lines)
                shape_repair_applied = True
        except Exception as first_error:
            repair_messages = self._script_emotion_messages(
                emotion_profile,
                self._build_script_canvas_emotion_repair_message(
                    chunk_lines,
                    completion.get("text") or "",
                    str(first_error),
                ),
            )
            repair_completion = self._generate_completion(repair_messages, emotion_config)
            try:
                repair_parsed = self._extract_json_value(repair_completion["text"])
                try:
                    validated = self._validate_script_canvas_emotion_payload(repair_parsed, chunk_lines)
                except Exception:
                    repaired_shape = self._repair_script_canvas_emotion_payload_shape(repair_parsed, chunk_lines)
                    if repaired_shape is None:
                        raise
                    validated = self._validate_script_canvas_emotion_payload(repaired_shape, chunk_lines)
                    shape_repair_applied = True
                completion = repair_completion
            except Exception as repair_error:
                raise ScriptAssistantError(
                    "The selected model returned invalid emotion data after one automatic repair attempt.",
                    {
                        "model": emotion_config.get("model"),
                        "emotion_profile": emotion_profile.id,
                        "first_error": str(first_error),
                        "repair_error": str(repair_error),
                    },
                    status_code=422,
                ) from repair_error

        results = self._normalize_script_canvas_emotion_results(validated, chunk_lines)
        rebalance_issues = self._collect_script_canvas_emotion_rebalance_issues(results)
        rebalance_applied = False

        if rebalance_issues:
            rebalance_messages = self._script_emotion_messages(
                emotion_profile,
                self._build_script_canvas_emotion_rebalance_message(
                    payload,
                    chunk_lines,
                    results,
                    rebalance_issues,
                    context_lines=context_lines,
                ),
            )
            try:
                rebalance_completion = self._generate_completion(rebalance_messages, emotion_config)
                rebalance_parsed = self._extract_json_value(rebalance_completion["text"])
                rebalance_validated = self._validate_script_canvas_emotion_payload(rebalance_parsed, chunk_lines)
                rebalanced_results = self._normalize_script_canvas_emotion_results(rebalance_validated, chunk_lines)
                if rebalanced_results:
                    results = rebalanced_results
                    completion = rebalance_completion
                    rebalance_applied = True
            except Exception:
                pass

        return {
            "results": results,
            "completion": completion,
            "rebalance_applied": rebalance_applied,
            "shape_repair_applied": shape_repair_applied,
        }

    def detect_line_emotions(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        config = self._resolve_runtime_config(
            override=self._provider_selection_from_payload(payload),
            require_model=True,
        )
        lines = self._normalize_script_canvas_emotion_lines(payload)
        if not lines:
            raise ValidationError("Write lines in Speaker: text format before detecting emotions.")

        emotion_profile = self._qualified_script_emotion_profile(config["model"])
        emotion_config = self._configure_script_emotion_request(config, emotion_profile, lines)
        emotion_config["max_completion_tokens"] = min(4000, max(1200, len(lines) * 110))
        rebalance_applied = False
        shape_repair_applied = False
        completion: Dict[str, Any] = {"local_model_runtime": None}
        indexed_results: Dict[int, Dict[str, Any]] = {}
        local_session = None
        batch_runtime_details = None

        try:
            local_session = self._begin_local_model_session(emotion_config)
            if local_session is not None:
                emotion_config["_local_model_session_active"] = True

            for chunk_lines in self._chunk_script_canvas_emotion_lines(
                lines,
                chunk_size=emotion_profile.chunk_size,
            ):
                chunk_response = self._detect_script_canvas_emotion_chunk(
                    payload,
                    chunk_lines,
                    lines,
                    emotion_config,
                    emotion_profile,
                )
                completion = chunk_response.get("completion") or completion
                rebalance_applied = rebalance_applied or bool(chunk_response.get("rebalance_applied"))
                shape_repair_applied = shape_repair_applied or bool(chunk_response.get("shape_repair_applied"))
                for chunk_line, chunk_result in zip(chunk_lines, chunk_response.get("results") or []):
                    try:
                        line_index = int(chunk_line.get("index", 0))
                    except (TypeError, ValueError):
                        line_index = 0
                    indexed_results[line_index] = chunk_result
        finally:
            if local_session is not None:
                batch_runtime_details = self._finish_local_model_session(config, local_session)
                emotion_config.pop("_local_model_session_active", None)

        if batch_runtime_details is not None:
            completion["local_model_runtime"] = batch_runtime_details

        results = []
        missing_indexes = []
        for index, line in enumerate(lines):
            line_index = int(line.get("index", index)) if str(line.get("index", index)).strip() else index
            result = indexed_results.get(line_index)
            if result is None:
                missing_indexes.append(line_index)
            else:
                results.append(result)
        if missing_indexes:
            raise ScriptAssistantError(
                "Emotion detection completed without results for every line.",
                {
                    "model": config["model"],
                    "emotion_profile": emotion_profile.id,
                    "missing_indexes": missing_indexes,
                },
                status_code=422,
            )
        results, continuity = self._stabilize_script_canvas_emotion_continuity(
            payload,
            lines,
            results,
        )
        rebalance_issues = self._collect_script_canvas_emotion_rebalance_issues(results)

        return {
            "results": results,
            "provider_id": config["provider_id"],
            "model": config["model"],
            "source": "script_assistant_model",
            "emotion_profile": emotion_profile.as_dict(),
            "vector_order": list(INDEXTTS2_EMOTION_VECTOR_KEYS),
            "vector_sum_max": EMOTION_VECTOR_MAX_SUM,
            "rebalance_applied": rebalance_applied,
            "rebalance_issues": rebalance_issues,
            "shape_repair_applied": shape_repair_applied,
            "continuity": continuity,
            "local_model_runtime": completion.get("local_model_runtime"),
            "generation_provenance": completion.get("generation_provenance") or {},
        }

    def _normalize_script_canvas_outline(self, data: Dict[str, Any], payload: Dict[str, Any]) -> Dict[str, Any]:
        inferred = self._infer_script_canvas_outline_requirements(str(payload.get("user_prompt") or ""))
        expected_chapters = payload.get("chapter_count") or inferred.get("chapter_count")
        expected_scenes = payload.get("scenes_per_chapter") or inferred.get("scenes_per_chapter")
        blocked_cast = self._get_script_canvas_blocked_cast(payload)
        chapters_source = data.get("chapters")
        if not isinstance(chapters_source, list) or not chapters_source:
            raise ScriptAssistantError("Outline JSON must contain a non-empty `chapters` array.")
        if expected_chapters and len(chapters_source) != int(expected_chapters):
            raise ScriptAssistantError(f"Outline returned {len(chapters_source)} chapters, but {expected_chapters} were requested.")
        title = str(data.get("title") or "Planned Episode").strip()

        normalized_chapters = []
        for chapter_index, chapter in enumerate(chapters_source):
            if not isinstance(chapter, dict):
                raise ScriptAssistantError("Each chapter in the outline must be an object.")
            chapter_title = str(chapter.get("title") or f"Chapter {chapter_index + 1}").strip()
            chapter_summary = str(chapter.get("summary") or f"Chapter {chapter_index + 1} arc").strip()
            scenes_source = chapter.get("scenes")
            if not isinstance(scenes_source, list) or not scenes_source:
                raise ScriptAssistantError(f"Chapter {chapter_index + 1} must contain a non-empty `scenes` array.")
            if expected_scenes and len(scenes_source) != int(expected_scenes):
                raise ScriptAssistantError(f"Chapter {chapter_index + 1} returned {len(scenes_source)} scenes, but {expected_scenes} per chapter were requested.")

            normalized_scenes = []
            for scene_index, scene in enumerate(scenes_source):
                if not isinstance(scene, dict):
                    raise ScriptAssistantError(f"Chapter {chapter_index + 1} contains a scene that is not an object.")
                scene_title = str(scene.get("title") or f"Scene {scene_index + 1}").strip()
                scene_summary = str(scene.get("summary") or "").strip()
                narrator_setup = str(scene.get("narrator_setup") or scene.get("narratorSetup") or "").strip()
                target_length = str(scene.get("target_length") or scene.get("targetLength") or "").strip()
                blocked_mentions = self._find_script_canvas_blocked_mentions(
                    " ".join([title, chapter_title, chapter_summary, scene_title, scene_summary, narrator_setup]),
                    blocked_cast,
                )
                if blocked_mentions:
                    raise ScriptAssistantError(
                        f"{scene_title} used blocked voice labels or names: " + ", ".join(blocked_mentions)
                    )
                if not scene_summary:
                    raise ScriptAssistantError(f"{scene_title} is missing a scene summary.")
                if bool(payload.get("narrator_scene_setter", True)) and not narrator_setup:
                    raise ScriptAssistantError(f"{scene_title} is missing narrator_setup even though a narrator scene-setter was requested.")
                normalized_scenes.append(
                    {
                        "title": scene_title,
                        "summary": scene_summary,
                        "narrator_setup": narrator_setup,
                        "target_length": target_length or "60 to 90 seconds",
                    }
                )

            normalized_chapters.append(
                {
                    "title": chapter_title,
                    "summary": chapter_summary,
                    "scenes": normalized_scenes,
                }
            )

        return {
            "title": title,
            "chapters": normalized_chapters,
            "proposed_character_profiles": self._normalize_script_canvas_character_profile_proposals(data, payload),
        }

    def _repair_script_canvas_outline(self, messages: List[Dict[str, str]], config: Dict[str, Any], payload: Dict[str, Any], reason: str) -> Dict[str, Any]:
        inferred = self._infer_script_canvas_outline_requirements(str(payload.get("user_prompt") or ""))
        chapter_count = payload.get("chapter_count") or inferred.get("chapter_count") or "the requested number of"
        scenes_per_chapter = payload.get("scenes_per_chapter") or inferred.get("scenes_per_chapter") or "the requested number of"
        blocked_cast = self._get_script_canvas_blocked_cast(payload)
        blocked_instruction = (
            "Do not use or mention these blocked voice labels or names anywhere in the outline: "
            + ", ".join(blocked_cast)
            + ". "
            if blocked_cast
            else ""
        )
        retry_message = (
            "Your previous reply did not follow the Script Canvas episode outline contract because "
            f"{reason}. Retry the same task and return ONLY valid JSON with this exact shape: "
            '{"title":"Episode title","chapters":[{"title":"Chapter 1","summary":"Chapter arc","scenes":[{"title":"Scene 1","summary":"Scene beat summary","narrator_setup":"Narrator opener","target_length":"60 to 90 seconds"}]}],"proposed_character_profiles":[]}. '
            f"{blocked_instruction}"
            f"When counts are supplied, create exactly {chapter_count} chapters and {scenes_per_chapter} scenes per chapter. "
            "Do not include markdown, code fences, or any text outside the JSON object."
        )
        completion = self._generate_completion([*messages, {"role": "user", "content": retry_message}], config)
        outline = self._normalize_script_canvas_outline(self._extract_json_object(completion["text"]), payload)
        outline["local_model_runtime"] = completion.get("local_model_runtime")
        outline["generation_provenance"] = completion.get("generation_provenance") or {}
        return outline

    def _build_script_canvas_fallback_outline(self, payload: Dict[str, Any], reason: str = "") -> Dict[str, Any]:
        inferred = self._infer_script_canvas_outline_requirements(str(payload.get("user_prompt") or ""))
        chapter_count = int(payload.get("chapter_count") or inferred.get("chapter_count") or 1)
        scenes_per_chapter = int(payload.get("scenes_per_chapter") or inferred.get("scenes_per_chapter") or 1)
        target_length = str(payload.get("target_length") or "").strip() or "60 to 90 seconds"
        user_prompt = str(payload.get("user_prompt") or "").lower()
        title = "Planned Sitcom Episode" if "sitcom" in user_prompt else "Planned Episode"
        chapter_beats = [
            ("Setup", "The group introduces the premise, the first comic goal, and the main disagreement."),
            ("Complication", "The plan gets bigger, messier, and harder to explain out loud."),
            ("Escalation", "A public test or rehearsal turns the conflict into a louder farce."),
            ("Turn", "The group realizes the obvious solution creates a new comic problem."),
            ("Payoff", "The running jokes collide and the scene lands on a clean final button."),
        ]
        scene_beats = [
            "Set the location, define the objective, and let the narrator tee up the first joke.",
            "Raise the conflict with a failed tactic, a bad name, or a ridiculous misunderstanding.",
            "Let the plan briefly look workable before a practical detail breaks it.",
            "Resolve the scene with a funny compromise and a clear handoff to the next beat.",
        ]

        chapters = []
        for chapter_index in range(chapter_count):
            chapter_name, chapter_summary = chapter_beats[min(chapter_index, len(chapter_beats) - 1)]
            scenes = []
            for scene_index in range(scenes_per_chapter):
                scene_summary = scene_beats[min(scene_index, len(scene_beats) - 1)]
                scenes.append(
                    {
                        "title": f"Scene {scene_index + 1}: Beat {scene_index + 1}",
                        "summary": scene_summary,
                        "narrator_setup": "An allowed narrator voice frames the location, the current objective, and the next comic problem.",
                        "target_length": target_length,
                    }
                )
            chapters.append(
                {
                    "title": f"Chapter {chapter_index + 1}: {chapter_name}",
                    "summary": chapter_summary,
                    "scenes": scenes,
                }
            )

        return {
            "title": title,
            "chapters": chapters,
            "fallback_reason": reason,
        }

    def _build_script_canvas_generate_request_message(self, payload: Dict[str, Any]) -> str:
        current_script = str(payload.get("current_script") or "").strip()
        workflow_profile = self._get_script_canvas_workflow_profile(payload)
        upcoming_targets = [
            str(item or "").strip()
            for item in payload.get("upcoming_scene_targets") or []
            if str(item or "").strip()
        ][:8]
        lines = [
            "TASK",
            workflow_profile["task"],
            "",
            "ACTIVE UNIT CONTRACT",
            f"- use_case: {workflow_profile['use_case']}",
            f"- workflow_mode: {workflow_profile['mode']}",
            f"- active_unit: {workflow_profile['unit_label']}",
            f"- tone: {str(payload.get('tone') or '').strip() or 'natural'}",
            f"- target_length: {str(payload.get('target_length') or '').strip() or 'Match the active unit scope'}",
            f"- chapter_title: {self._get_optional_script_canvas_context(payload, 'current_chapter_title') or 'Current ' + workflow_profile['chapter_label']}",
            f"- scene_title: {self._get_optional_script_canvas_context(payload, 'current_scene_title') or 'Current ' + workflow_profile['scene_label']}",
            f"- scene_position: {self._get_optional_script_canvas_context(payload, 'scene_position') or 'Active ' + workflow_profile['scene_label']}",
            "",
            "WORKFLOW RULES",
            *workflow_profile["rules"],
            "",
            "GOALS",
            "- Keep the result easy to read aloud, split into takes, and place on the timeline later.",
            "- Favor short, speakable turns over monologues.",
            f"- Stay inside the active {workflow_profile['scene_label']} instead of drifting into chapter or outline formatting.",
        ]
        line_budget_instruction = self._format_script_canvas_line_budget_instruction(payload)
        if line_budget_instruction:
            lines.extend(
                [
                    "",
                    "LINE BUDGET",
                    line_budget_instruction,
                    "- Count only parseable `SpeakerLabel: dialogue` rows as production lines.",
                    "- Do not exceed the max line count; use fewer words per line instead of adding extra lines.",
                ]
            )
        story_outline = self._get_optional_script_canvas_context(payload, "story_outline")
        if story_outline:
            lines.extend(["", "STORY OUTLINE", story_outline])
        if upcoming_targets:
            lines.extend(["", "UPCOMING SCENE TARGETS", *[f"- {target}" for target in upcoming_targets]])
        if current_script:
            lines.extend(["", "CURRENT ACTIVE UNIT DRAFT", current_script, "", "REVISION RULE", f"- Treat the existing text as active {workflow_profile['scene_label']} context. Improve, extend, or replace it only as much as needed."])
        lines.extend(["", "USER REQUEST", str(payload.get("user_prompt") or "").strip()])
        return "\n".join(lines)

    def _build_script_canvas_rewrite_request_message(self, payload: Dict[str, Any]) -> str:
        script_text = str(payload.get("script_text") or "")
        workflow_profile = self._get_script_canvas_workflow_profile(payload)
        selection_start = int(payload.get("selection_start") or 0)
        selection_end = int(payload.get("selection_end") or 0)
        context_before = script_text[max(0, selection_start - 500):selection_start]
        context_after = script_text[selection_end:min(len(script_text), selection_end + 500)]
        lines = [
            "TASK",
            f"Rewrite only the selected portion of the active {workflow_profile['title']} {workflow_profile['unit_label']}.",
            "",
            "REWRITE CONTRACT",
            "- Return replacement script lines only for the selected portion and nothing else.",
            f"- Match the surrounding tone and pacing closely enough that the rewrite can drop back into the larger {workflow_profile['scene_label']} without cleanup.",
            f"- Stay inside the active {workflow_profile['scene_label']} and do not add headings, notes, or structural labels.",
            f"- preserve_speaker_labels: {bool(payload.get('preserve_speaker_labels', True))}",
            f"- chapter_title: {self._get_optional_script_canvas_context(payload, 'current_chapter_title') or 'Current ' + workflow_profile['chapter_label']}",
            f"- scene_title: {self._get_optional_script_canvas_context(payload, 'current_scene_title') or 'Current ' + workflow_profile['scene_label']}",
            "",
            "WORKFLOW RULES",
            *workflow_profile["rules"],
            "",
            "INSTRUCTION",
            str(payload.get("instruction") or "").strip(),
            "",
            "SELECTED EXCERPT TO REPLACE",
            str(payload.get("selection_text") or ""),
            "",
            "CONTEXT BEFORE SELECTION",
            context_before or "(start of script)",
            "",
            "CONTEXT AFTER SELECTION",
            context_after or "(end of script)",
        ]
        story_outline = self._get_optional_script_canvas_context(payload, "story_outline")
        if story_outline:
            lines.extend(["", "STORY OUTLINE", story_outline])
        return "\n".join(lines)

    def _build_script_canvas_sound_marker_harness(self) -> str:
        return "\n".join(
            [
                "You are the Script Canvas sound-design pass for Draft to Take.",
                "Your job is to add only approved-style inline SFX, music, and ambience markers to an existing script.",
                "",
                "MARKER SYNTAX",
                "- Use [[SFX: concise prompt | 1.5s]] for short, concrete sound effects.",
                "- Use [[MUSIC: concise prompt | 10s]] for music beds, stingers, or transitions.",
                "- Use [[AMBIENCE: concise scene bed prompt]] for environmental beds that should run for the whole current scene.",
                "- AMBIENCE markers usually do not need a duration; the timeline stretches them to the scene length.",
                "- Put markers inside an existing Speaker: dialogue line at the exact story moment they should happen.",
                "- Markers may sit between words, for example: Speaker: I open the hatch [[SFX: dry spaceship door hiss | 1.2s]] and step through.",
                "- Do not create audio. The human reviews markers before generation.",
                "",
                "RULES",
                "- Preserve all speaker labels and dialogue wording unless a marker needs a tiny placement adjustment.",
                "- Do not add headings, markdown, explanations, stage directions, or non-script lines.",
                "- Use at most 8 total markers unless the user explicitly asks for more.",
                "- Keep SFX prompts simple and physical: object, action, texture, distance, duration.",
                "- Avoid abstract, multi-part, creature, speech, choir, laughter, or 'voice' SFX prompts; those often turn garbled.",
                "- Prefer one clear SFX event per marker: 'single wooden floorboard creak, close, dry' is better than 'the house laughs through the pipes'.",
                "- Music beds may run 8-12 seconds and should sit under dialogue, not replace it.",
                "- AMBIENCE is for scene-wide environment only: rain outside, park birds, room tone, traffic, spaceship hum. Add one when the location changes and let it stop at the next scene.",
                "- Do not use SFX for constant weather or location noise; use AMBIENCE instead.",
                "- Avoid putting markers in every line. Use them where they help the timeline.",
                "- Return JSON only with keys script_text and cues.",
                "- cues must include line_index, kind, prompt, duration, and reason.",
            ]
        )

    def _build_script_canvas_sound_marker_message(self, payload: Dict[str, Any]) -> str:
        lines = [
            "Add SFX, ambience, and music cue markers to this Script Canvas script.",
            "",
            "REQUEST",
            str(payload.get("user_prompt") or "").strip()
            or "Suggest useful SFX, ambience, and music cues, but keep them sparse and production-safe.",
            "",
            "CONTEXT",
            f"- use_case: {str(payload.get('use_case') or 'podcast').strip() or 'podcast'}",
            f"- tone: {str(payload.get('tone') or '').strip() or 'natural'}",
            f"- chapter_title: {self._get_optional_script_canvas_context(payload, 'current_chapter_title') or 'Current chapter'}",
            f"- scene_title: {self._get_optional_script_canvas_context(payload, 'current_scene_title') or 'Current scene'}",
            f"- scene_position: {self._get_optional_script_canvas_context(payload, 'scene_position') or 'Active scene'}",
            "",
            "SCRIPT",
            str(payload.get("current_script") or "").strip(),
            "",
            "OUTPUT FORMAT",
            "Return JSON only with script_text and cues.",
            '{"script_text":"Speaker: dialogue [[AMBIENCE: steady exterior rain, loopable, no voices]] [[SFX: single wooden floorboard creak, close, dry | 1.5s]] more dialogue","cues":[{"line_index":0,"kind":"ambience","prompt":"steady exterior rain, loopable, no voices","duration":null,"reason":"scene bed"},{"line_index":0,"kind":"sfx","prompt":"single wooden floorboard creak, close, dry","duration":1.5,"reason":"why here"}]}',
        ]
        story_outline = self._get_optional_script_canvas_context(payload, "story_outline")
        if story_outline:
            lines.extend(["", "STORY OUTLINE", story_outline])
        return "\n".join(lines)

    def _normalize_script_canvas_sound_marker_kind(self, value: Any) -> str:
        normalized_value = str(value or "").strip().lower()
        if normalized_value in {"ambience", "ambient", "background", "bg"}:
            return "ambience"
        return "music" if normalized_value == "music" else "sfx"

    def _normalize_script_canvas_sound_marker_duration(
        self,
        value: Any,
        fallback: Optional[float] = 1.5,
        kind: str = "sfx",
    ) -> Optional[float]:
        if (value is None or str(value).strip() == "") and fallback is None:
            return None
        try:
            parsed = float(value)
        except (TypeError, ValueError):
            parsed = fallback if fallback is not None else 0.2
        max_duration = 300.0 if self._normalize_script_canvas_sound_marker_kind(kind) == "ambience" else 12.0
        return round(max(0.2, min(max_duration, float(parsed))), 2)

    def _normalize_script_canvas_sound_marker_prompt(self, value: Any) -> str:
        return re.sub(r"\s+", " ", str(value or "")).strip(" :|,.-")[:180]

    def _sound_marker_pattern(self) -> re.Pattern:
        return re.compile(
            r"\[\[\s*(SFX|MUSIC|AMBIENCE|AMBIENT|BACKGROUND|BG)\s*:\s*([^\]|]{2,180}?)(?:\s*\|\s*(\d+(?:\.\d+)?)\s*s?(?:ec(?:ond)?s?)?)?\s*\]\]",
            flags=re.I,
        )

    def _normalize_script_canvas_sound_markers_in_text(self, text: str) -> str:
        pattern = self._sound_marker_pattern()

        def replace_marker(match: re.Match) -> str:
            kind = self._normalize_script_canvas_sound_marker_kind(match.group(1)).upper()
            prompt = self._normalize_script_canvas_sound_marker_prompt(match.group(2))
            if not prompt:
                return " "
            duration = self._normalize_script_canvas_sound_marker_duration(
                match.group(3),
                None if kind == "AMBIENCE" else 12.0 if kind == "MUSIC" else 1.5,
                kind,
            )
            if duration is None:
                return f" [[{kind}: {prompt}]] "
            return f" [[{kind}: {prompt} | {duration:g}s]] "

        return re.sub(r"\s+", " ", pattern.sub(replace_marker, str(text or ""))).strip()

    def _extract_script_canvas_lines_with_sound_markers(self, text: str) -> str:
        cleaned = self._strip_markdown_fences(text)
        lines = []
        marker_pattern = self._sound_marker_pattern()
        for line in cleaned.splitlines():
            candidate = line.strip()
            candidate = re.sub(r"^\s*(?:[-*]|\d+[.)])\s*", "", candidate).strip()
            if not self._is_script_canvas_line(candidate):
                continue
            speaker_label, dialogue = candidate.split(":", 1)
            marked_dialogue = self._normalize_script_canvas_sound_markers_in_text(dialogue)
            dialogue_without_markers = marker_pattern.sub(" ", marked_dialogue)
            cleaned_dialogue = self._clean_script_canvas_dialogue_for_tts(dialogue_without_markers)
            if speaker_label.strip() and cleaned_dialogue:
                lines.append(f"{speaker_label.strip()}: {marked_dialogue}")
        return "\n".join(lines).strip()

    def _extract_script_canvas_sound_cues(self, script_text: str) -> List[Dict[str, Any]]:
        cues: List[Dict[str, Any]] = []
        marker_pattern = self._sound_marker_pattern()
        for line_index, line in enumerate(str(script_text or "").splitlines()):
            if not self._is_script_canvas_line(line):
                continue
            for match in marker_pattern.finditer(line):
                prompt = self._normalize_script_canvas_sound_marker_prompt(match.group(2))
                if not prompt:
                    continue
                kind = self._normalize_script_canvas_sound_marker_kind(match.group(1))
                cues.append(
                    {
                        "line_index": line_index,
                        "kind": kind,
                        "prompt": prompt,
                        "duration": self._normalize_script_canvas_sound_marker_duration(
                            match.group(3),
                            None if kind == "ambience" else 12.0 if kind == "music" else 1.5,
                            kind,
                        ),
                    }
                )
        return cues

    def _normalize_script_canvas_sound_marker_result(self, data: Any, fallback_text: str) -> Dict[str, Any]:
        source = data if isinstance(data, dict) else {}
        script_source = source.get("script_text") or source.get("scriptText") or source.get("text") or fallback_text
        script_text = self._extract_script_canvas_lines_with_sound_markers(str(script_source or ""))
        if not script_text:
            script_text = self._extract_script_canvas_lines_with_sound_markers(fallback_text)
        cues = self._extract_script_canvas_sound_cues(script_text)
        return {
            "script_text": script_text,
            "cue_count": len(cues),
            "cues": cues,
        }

    def _is_script_canvas_line(self, line: str) -> bool:
        return bool(re.match(r"^\s*[^:\n]{1,60}:\s*\S", str(line or "")))

    def _clean_script_canvas_dialogue_for_tts(self, dialogue: str) -> str:
        cleaned = re.sub(r"\s+", " ", str(dialogue or "")).strip()
        quote_pairs = (
            ('"', '"'),
            ("'", "'"),
            ("“", "”"),
            ("‘", "’"),
        )

        changed = True
        while changed and len(cleaned) >= 2:
            changed = False
            for opener, closer in quote_pairs:
                if cleaned.startswith(opener) and cleaned.endswith(closer):
                    cleaned = cleaned[len(opener):-len(closer)].strip()
                    changed = True

        cleaned = re.sub(r"(?:\([^)]{1,120}\)|\[[^\]]{1,120}\]|\*[^*\n]{1,120}\*)", " ", cleaned)
        cleaned = re.sub(r"\s+", " ", cleaned).strip()
        cleaned = re.sub(r"\s+([,.!?;:])", r"\1", cleaned)
        cleaned = re.sub(r"\s*[—-]\s*([.!?])", r"\1", cleaned)
        cleaned = cleaned.strip()

        changed = True
        while changed and len(cleaned) >= 2:
            changed = False
            for opener, closer in quote_pairs:
                if cleaned.startswith(opener) and cleaned.endswith(closer):
                    cleaned = cleaned[len(opener):-len(closer)].strip()
                    changed = True
        return cleaned

    def _clean_script_canvas_line_for_tts(self, line: str) -> str:
        cleaned = str(line or "").strip()
        if not self._is_script_canvas_line(cleaned):
            return cleaned
        speaker_label, dialogue = cleaned.split(":", 1)
        speaker_label = speaker_label.strip()
        cleaned_dialogue = self._clean_script_canvas_dialogue_for_tts(dialogue)
        if not speaker_label or not cleaned_dialogue:
            return ""
        cleaned = f"{speaker_label}: {cleaned_dialogue}"
        return cleaned if self._is_script_canvas_line(cleaned) else ""

    def _count_script_canvas_words(self, text: str) -> int:
        return len(re.findall(r"[A-Za-z0-9]+(?:'[A-Za-z0-9]+)?", str(text or "")))

    def _split_script_canvas_dialogue_for_tts(self, text: str, target_words: int = 14, max_words: int = 18) -> List[str]:
        dialogue = re.sub(r"\s+", " ", str(text or "")).strip()
        if not dialogue:
            return []
        if self._count_script_canvas_words(dialogue) <= max_words:
            return [dialogue]

        sentence_parts = [
            part.strip()
            for part in re.split(r"(?<=[.!?;:])\s+", dialogue)
            if part.strip()
        ]
        candidate_parts = sentence_parts if len(sentence_parts) > 1 else [dialogue]
        chunks: List[str] = []

        for part in candidate_parts:
            if self._count_script_canvas_words(part) <= max_words:
                chunks.append(part)
                continue

            comma_parts = [
                item.strip()
                for item in re.split(r"(?<=,)\s+", part)
                if item.strip()
            ]
            phrase_parts = comma_parts if len(comma_parts) > 1 else [part]
            for phrase in phrase_parts:
                if self._count_script_canvas_words(phrase) <= max_words:
                    chunks.append(phrase)
                    continue

                words = phrase.split()
                for index in range(0, len(words), target_words):
                    chunk = " ".join(words[index:index + target_words]).strip()
                    if chunk:
                        chunks.append(chunk)

        return chunks

    def _split_script_canvas_line_for_tts(self, line: str) -> List[str]:
        if not self._is_script_canvas_line(line):
            return []
        speaker_label, dialogue = line.split(":", 1)
        speaker_label = speaker_label.strip()
        chunks = self._split_script_canvas_dialogue_for_tts(dialogue)
        return [f"{speaker_label}: {chunk}" for chunk in chunks if speaker_label and chunk]

    def _extract_script_canvas_lines(self, text: str) -> str:
        cleaned = self._strip_markdown_fences(text)
        lines = []
        for line in cleaned.splitlines():
            candidate = line.strip()
            candidate = re.sub(r"^\s*(?:[-*]|\d+[.)])\s*", "", candidate).strip()
            if self._is_script_canvas_line(candidate):
                candidate = self._clean_script_canvas_line_for_tts(candidate)
                if candidate:
                    lines.extend(self._split_script_canvas_line_for_tts(candidate))
        return "\n".join(lines).strip()

    def _extract_script_canvas_speaker_labels(self, text: str) -> List[str]:
        labels = []
        for line in str(text or "").splitlines():
            if not self._is_script_canvas_line(line):
                continue
            label = line.split(":", 1)[0].strip()
            if label and label.lower() not in {item.lower() for item in labels}:
                labels.append(label)
        return labels

    def _find_script_canvas_invalid_speakers(self, text: str, allowed_cast: List[str]) -> List[str]:
        allowed_lookup = {label.lower(): label for label in allowed_cast}
        invalid = []
        for label in self._extract_script_canvas_speaker_labels(text):
            if allowed_lookup and label.lower() not in allowed_lookup:
                invalid.append(label)
        return invalid

    def _find_script_canvas_blocked_mentions(self, text: str, blocked_cast: List[str]) -> List[str]:
        text_key = self._normalize_script_canvas_label_key(text)
        mentions = []
        for label in blocked_cast:
            if any(term and term in text_key for term in self._split_script_canvas_label_terms(label)):
                mentions.append(label)
        return mentions

    def _get_script_canvas_output_failure_reason(
        self,
        text: str,
        allowed_cast: List[str],
        allow_invented: bool,
        blocked_cast: Optional[List[str]] = None,
        payload: Optional[Dict[str, Any]] = None,
    ) -> str:
        if not text.strip():
            return "the reply did not contain any parseable `SpeakerLabel: dialogue` lines"
        if any(not self._is_script_canvas_line(line) for line in text.splitlines() if line.strip()):
            return "some lines were not in `SpeakerLabel: dialogue` format"
        blocked_mentions = self._find_script_canvas_blocked_mentions(text, blocked_cast or [])
        if blocked_mentions:
            return "it used blocked voice labels or names: " + ", ".join(blocked_mentions)
        invalid_speakers = [] if allow_invented else self._find_script_canvas_invalid_speakers(text, allowed_cast)
        if invalid_speakers:
            return "it used unsupported speaker labels: " + ", ".join(invalid_speakers)
        line_budget = self._infer_script_canvas_line_budget(payload or {})
        if line_budget:
            line_count = len([line for line in text.splitlines() if line.strip()])
            if line_count < int(line_budget["min"]):
                return (
                    f"it returned only {line_count} production lines, but this {line_budget.get('scope', 'active scene')} "
                    f"needs at least {line_budget['min']}"
                )
            if line_count > int(line_budget["max"]):
                return (
                    f"it returned {line_count} production lines, but this {line_budget.get('scope', 'active scene')} "
                    f"must not exceed {line_budget['max']}"
                )
        return ""

    def _repair_script_canvas_output(
        self,
        messages: List[Dict[str, str]],
        config: Dict[str, Any],
        allowed_cast: List[str],
        allow_invented: bool,
        reason: str,
        blocked_cast: Optional[List[str]] = None,
        payload: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        cast_instruction = (
            "Use only these exact speaker labels: " + ", ".join(allowed_cast) + ". "
            if allowed_cast and not allow_invented
            else ""
        )
        blocked_instruction = (
            "Do not use or mention these blocked labels or names: " + ", ".join(blocked_cast or []) + ". "
            if blocked_cast
            else ""
        )
        line_budget_instruction = self._format_script_canvas_line_budget_instruction(payload or {})
        if line_budget_instruction:
            line_budget_instruction = line_budget_instruction[2:] + " "
        retry_message = (
            "Retry the same task and return ONLY plain `SpeakerLabel: dialogue` lines, one utterance per line, "
            f"with no markdown, headings, bullets, notes, or explanations. {cast_instruction}{blocked_instruction}"
            f"{line_budget_instruction}"
            f"Fix this issue: {reason}."
        )
        completion = self._generate_completion([*messages, {"role": "user", "content": retry_message}], config)
        script_text = self._extract_script_canvas_lines(completion["text"])
        failure_reason = self._get_script_canvas_output_failure_reason(script_text, allowed_cast, allow_invented, blocked_cast, payload)
        if failure_reason:
            raise ScriptAssistantError(f"Provider could not produce a valid Script Canvas reply because {failure_reason}.")
        return {
            "text": script_text,
            "local_model_runtime": completion.get("local_model_runtime"),
            "generation_provenance": completion.get("generation_provenance") or {},
        }

    def _generate_script_canvas_completion(self, payload: Dict[str, Any], request_message: str) -> Dict[str, Any]:
        config = self._resolve_runtime_config(
            override=self._provider_selection_from_payload(payload),
            require_model=True,
        )
        allowed_cast = self._get_script_canvas_allowed_cast(payload)
        blocked_cast = self._get_script_canvas_blocked_cast(payload)
        allow_invented = bool(payload.get("allow_invented_labels"))
        messages = [{"role": "system", "content": self._build_script_canvas_harness(payload)}]
        messages.extend(self._sanitize_history(payload.get("chat_history")))
        messages.append({"role": "user", "content": request_message})

        completion = self._generate_completion(messages, config)
        script_text = self._extract_script_canvas_lines(completion["text"])
        failure_reason = self._get_script_canvas_output_failure_reason(script_text, allowed_cast, allow_invented, blocked_cast, payload)
        if failure_reason:
            repaired = self._repair_script_canvas_output(messages, config, allowed_cast, allow_invented, failure_reason, blocked_cast, payload)
            script_text = repaired["text"]
            local_model_runtime = repaired.get("local_model_runtime")
            generation_provenance = repaired.get("generation_provenance") or completion.get("generation_provenance") or {}
        else:
            local_model_runtime = completion.get("local_model_runtime")
            generation_provenance = completion.get("generation_provenance") or {}

        return {
            "text": script_text,
            "provider_id": config["provider_id"],
            "model": config["model"],
            "local_model_runtime": local_model_runtime,
            "generation_provenance": generation_provenance,
        }

    def generate_outline(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        config = self._resolve_runtime_config(
            override=self._provider_selection_from_payload(payload),
            require_model=True,
        )
        messages = [{"role": "system", "content": self._build_script_canvas_outline_harness(payload)}]
        messages.extend(self._sanitize_history(payload.get("chat_history")))
        messages.append({"role": "user", "content": self._build_script_canvas_outline_request_message(payload)})

        completion = self._generate_completion(messages, config)
        generation_provenance = completion.get("generation_provenance") or {}
        outline_fallback_reason = ""
        try:
            outline = self._normalize_script_canvas_outline(self._extract_json_object(completion["text"]), payload)
            local_model_runtime = completion.get("local_model_runtime")
        except ScriptAssistantError as exc:
            try:
                repaired = self._repair_script_canvas_outline(messages, config, payload, str(exc))
                outline = {
                    "title": repaired["title"],
                    "chapters": repaired["chapters"],
                    "proposed_character_profiles": repaired.get("proposed_character_profiles", []),
                }
                local_model_runtime = repaired.get("local_model_runtime")
                generation_provenance = repaired.get("generation_provenance") or generation_provenance
            except ScriptAssistantError as repair_exc:
                fallback = self._build_script_canvas_fallback_outline(payload, str(repair_exc))
                outline = {
                    "title": fallback["title"],
                    "chapters": fallback["chapters"],
                    "proposed_character_profiles": [],
                }
                outline_fallback_reason = fallback.get("fallback_reason") or str(repair_exc)
                local_model_runtime = completion.get("local_model_runtime")

        scene_count = sum(len(chapter.get("scenes", [])) for chapter in outline["chapters"])
        proposed_character_profiles = outline.get("proposed_character_profiles") or []
        return {
            "outline": outline,
            "chapter_count": len(outline["chapters"]),
            "scene_count": scene_count,
            "proposed_character_profiles": proposed_character_profiles,
            "proposed_character_count": len(proposed_character_profiles),
            "provider_id": config["provider_id"],
            "model": config["model"],
            "local_model_runtime": local_model_runtime,
            "generation_provenance": generation_provenance,
            "outline_fallback_reason": outline_fallback_reason,
        }

    def generate_script(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        completion = self._generate_script_canvas_completion(
            payload,
            self._build_script_canvas_generate_request_message(payload),
        )
        script_text = completion["text"]
        return {
            "script_text": script_text,
            "line_count": len([line for line in script_text.splitlines() if line.strip()]),
            "provider_id": completion["provider_id"],
            "model": completion["model"],
            "local_model_runtime": completion.get("local_model_runtime"),
            "generation_provenance": completion.get("generation_provenance") or {},
        }

    def rewrite_selection(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        completion = self._generate_script_canvas_completion(
            payload,
            self._build_script_canvas_rewrite_request_message(payload),
        )
        replacement_text = completion["text"]
        return {
            "replacement_text": replacement_text,
            "line_count": len([line for line in replacement_text.splitlines() if line.strip()]),
            "provider_id": completion["provider_id"],
            "model": completion["model"],
            "local_model_runtime": completion.get("local_model_runtime"),
            "generation_provenance": completion.get("generation_provenance") or {},
        }

    def suggest_sound_markers(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        config = self._resolve_runtime_config(
            override=self._provider_selection_from_payload(payload),
            require_model=True,
        )
        sound_config = dict(config)
        sound_config["temperature"] = min(0.35, float(config.get("temperature") or 0.7))
        sound_config["max_completion_tokens"] = min(
            5000,
            max(1400, len(str(payload.get("current_script") or "")) // 2),
        )
        original_script = str(payload.get("current_script") or "")
        messages = [{"role": "system", "content": self._build_script_canvas_sound_marker_harness()}]
        messages.extend(self._sanitize_history(payload.get("chat_history")))
        messages.append({"role": "user", "content": self._build_script_canvas_sound_marker_message(payload)})

        completion = self._generate_completion(messages, sound_config)
        try:
            parsed = self._extract_json_object(completion["text"])
        except ScriptAssistantError:
            parsed = {"script_text": completion["text"]}
        result = self._normalize_script_canvas_sound_marker_result(parsed, original_script)
        return {
            **result,
            "provider_id": config["provider_id"],
            "model": config["model"],
            "local_model_runtime": completion.get("local_model_runtime"),
            "generation_provenance": completion.get("generation_provenance") or {},
        }

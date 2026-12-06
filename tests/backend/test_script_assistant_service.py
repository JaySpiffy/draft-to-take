import json
import re
import tempfile
import unittest
from pathlib import Path

from backend.api.models import (
    ScriptAssistantGenerateRequest,
    ScriptAssistantOutlineRequest,
    ScriptAssistantRewriteSelectionRequest,
)
from backend.api.exceptions import ScriptAssistantError
from backend.api.config import settings
from backend.api.providers.emotion_profiles import resolve_script_emotion_profile
from backend.api.services.script_assistant_service import ScriptAssistantService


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


def emotion_result(index, emotion_label, **values):
    emotion_dict = {key: 0.0 for key in EMOTION_KEYS}
    emotion_dict.update(values)
    return {
        "index": index,
        "emotion_label": emotion_label,
        "emotion_dict": emotion_dict,
    }


class FakeScriptAssistantService(ScriptAssistantService):
    def __init__(self, settings_path: Path, response_payload=None, response_map=None, in_docker: bool = True):
        self.in_docker = in_docker
        super().__init__(settings_path=settings_path, secret_key_path=settings_path.with_suffix(".key"))
        self.response_payload = response_payload or {}
        self.response_map = response_map or {}
        self.last_request = None
        self.request_log = []

    def _is_running_in_docker(self) -> bool:
        return self.in_docker

    def _send_json_request(self, method, url, config, payload=None, timeout_seconds=None):
        request_details = {
            "method": method,
            "url": url,
            "payload": payload,
            "timeout_seconds": timeout_seconds,
        }
        if isinstance(payload, dict) and isinstance(payload.get("messages"), list):
            self.last_request = request_details
        self.request_log.append(request_details)
        for match in sorted(self.response_map, key=len, reverse=True):
            response = self.response_map[match]
            if match in url:
                if isinstance(response, Exception):
                    raise response
                if isinstance(response, list):
                    if not response:
                        return {}
                    next_response = response.pop(0)
                    if isinstance(next_response, Exception):
                        raise next_response
                    return next_response
                return response
        return self.response_payload


class ScriptAssistantServiceTests(unittest.TestCase):
    def test_save_settings_keeps_existing_api_key_when_new_value_is_blank(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            secret_key_path = Path(temp_dir) / "app_settings.key"
            service = ScriptAssistantService(settings_path=settings_path, secret_key_path=secret_key_path)

            service.save_settings(
                {
                    "provider_id": "openai-cloud",
                    "base_url": "https://api.openai.com/v1",
                    "model": "writer-v1",
                    "api_key": "sk-test-1234",
                }
            )

            service.save_settings(
                {
                    "provider_id": "openai-cloud",
                    "base_url": "https://api.openai.com/v1",
                    "model": "writer-v2",
                    "api_key": "",
                }
            )

            stored = json.loads(settings_path.read_text(encoding="utf-8"))
            self.assertNotIn("api_key", stored["script_assistant"])
            self.assertTrue(stored["script_assistant"]["api_key_encrypted"])
            self.assertNotIn("sk-test-1234", settings_path.read_text(encoding="utf-8"))
            self.assertEqual(stored["script_assistant"]["model"], "writer-v2")
            self.assertTrue(secret_key_path.exists())

    def test_save_settings_persists_script_canvas_experimental_thread_toggle(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            secret_key_path = Path(temp_dir) / "app_settings.key"
            service = ScriptAssistantService(settings_path=settings_path, secret_key_path=secret_key_path)

            saved = service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                    "script_canvas_auto_detect_emotions": False,
                    "script_canvas_ai_thread_enabled": False,
                }
            )

            self.assertFalse(saved["script_canvas_auto_detect_emotions"])
            self.assertFalse(saved["script_canvas_ai_thread_enabled"])
            self.assertFalse(service.get_settings()["script_canvas_ai_thread_enabled"])

    def test_default_provider_is_managed_draft_local_qwen(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = ScriptAssistantService(settings_path=settings_path, secret_key_path=settings_path.with_suffix(".key"))

            settings_view = service.get_settings()
            presets = service.get_provider_presets()

            self.assertEqual(settings_view["provider_id"], "draft-local-qwen")
            self.assertEqual(settings_view["base_url"], "http://script-llm:8030/v1")
            self.assertFalse(settings_view["script_canvas_ai_thread_enabled"])
            self.assertTrue(any(preset["id"] == "draft-local-qwen" for preset in presets))
            draft_preset = next(preset for preset in presets if preset["id"] == "draft-local-qwen")
            self.assertTrue(draft_preset["managed_local"])

    def test_draft_local_qwen_provider_uses_managed_model_endpoints(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models/load": {
                        "instance_id": "Qwen3-8B-Q4_K_M.gguf",
                        "status": "loaded",
                        "load_config": {"context_length": 10000},
                    },
                    "/api/v1/models/unload": {
                        "instance_id": "Qwen3-8B-Q4_K_M.gguf",
                        "status": "unloaded",
                    },
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "Qwen3-8B-Q4_K_M.gguf",
                                "display_name": "Qwen3 8B Q4_K_M",
                                "size_bytes": 4_900_000_000,
                                "format": "gguf",
                                "loaded_instances": [],
                            }
                        ]
                    },
                },
            )
            service.save_settings(
                {
                    "provider_id": "draft-local-qwen",
                    "base_url": "http://script-llm:8030/v1",
                    "model": "Qwen3-8B-Q4_K_M.gguf",
                }
            )

            models = service.list_models()
            loaded = service.load_local_model()
            unloaded = service.unload_local_model({"instance_id": "Qwen3-8B-Q4_K_M.gguf"})

            self.assertEqual(models["models"][0]["id"], "Qwen3-8B-Q4_K_M.gguf")
            self.assertTrue(models["models"][0]["model_policy"]["registered"])
            self.assertEqual(models["models"][0]["model_policy"]["registry_model_id"], "qwen3-8b-gguf")
            self.assertEqual(models["models"][0]["model_policy"]["license"], "Apache-2.0")
            self.assertEqual(loaded["instance_id"], "Qwen3-8B-Q4_K_M.gguf")
            self.assertEqual(unloaded["status"], "unloaded")
            requested_urls = [entry["url"] for entry in service.request_log]
            self.assertIn("http://script-llm:8030/api/v1/models", requested_urls)
            self.assertIn("http://script-llm:8030/api/v1/models/load", requested_urls)
            self.assertIn("http://script-llm:8030/api/v1/models/unload", requested_urls)

    def test_unload_local_model_preserves_tracking_when_sidecar_is_busy(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models/unload": {
                        "instance_id": "qwen3-8b",
                        "status": "busy",
                        "active_requests": 1,
                    },
                },
            )
            service.save_settings(
                {
                    "provider_id": "draft-local-qwen",
                    "base_url": "http://script-llm:8030/v1",
                    "model": "qwen3-8b",
                }
            )
            service._local_model_usage["qwen3-8b"] = {"count": 0, "auto_loaded": True}

            result = service.unload_local_model({"instance_id": "qwen3-8b"})

            self.assertEqual(result["status"], "busy")
            self.assertEqual(result["active_requests"], 1)
            self.assertIn("qwen3-8b", service._local_model_usage)

    def test_draft_local_qwen_blank_model_resolves_before_chat_completion(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models/load": {
                        "instance_id": "qwen3-default.gguf",
                        "status": "loaded",
                        "load_config": {"context_length": 10000},
                    },
                    "/api/v1/models": {"models": []},
                    "/health": {
                        "status": "ok",
                        "download": {"filename": "qwen3-default.gguf"},
                    },
                    "/chat/completions": {
                        "choices": [
                            {
                                "message": {
                                    "content": "Narrator: The backend picked the model first."
                                }
                            }
                        ]
                    },
                },
            )
            service._prepare_vram_for_local_model_load = lambda _config, _entry: None
            service.save_settings(
                {
                    "provider_id": "draft-local-qwen",
                    "base_url": "http://script-llm:8030/v1",
                    "model": "",
                }
            )

            config = service._resolve_runtime_config(require_model=True)
            completion = service._generate_completion([{"role": "user", "content": "Write one line."}], config)

            self.assertEqual(config["model"], "qwen3-default.gguf")
            self.assertEqual(completion["text"], "Narrator: The backend picked the model first.")
            requested_urls = [entry["url"] for entry in service.request_log]
            self.assertIn("http://script-llm:8030/api/v1/models/load", requested_urls)
            chat_request = next(entry for entry in service.request_log if "/chat/completions" in entry["url"])
            self.assertEqual(chat_request["payload"]["model"], "qwen3-default.gguf")

    def test_managed_script_model_provenance_uses_selected_registry_model(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = FakeScriptAssistantService(
                settings_path=Path(temp_dir) / "app_settings.json",
                response_payload={
                    "choices": [{"message": {"content": "{\"results\": []}"}}]
                },
            )
            config = service._normalize_settings(
                {
                    "provider_id": "draft-local-qwen",
                    "base_url": "http://script-llm:8030/v1",
                    "model": "SmolLM3-Q4_K_M.gguf",
                }
            )

            completion = service._generate_completion(
                [{"role": "user", "content": "Return an empty result list."}],
                config,
            )

            provenance = completion["generation_provenance"]
            self.assertEqual(provenance["model_id"], "smollm3-3b")
            self.assertEqual(
                provenance["model_revision"],
                "4965cb60b150737b68a0408c36aeefb65078f894",
            )
            self.assertEqual(provenance["model_license"], "Apache-2.0")
            self.assertEqual(
                provenance["extra"]["requested_model"],
                "SmolLM3-Q4_K_M.gguf",
            )

    def test_generate_script_strips_markdown_fences_from_provider_output(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_payload={
                    "choices": [
                        {
                            "message": {
                                "content": "```text\nHost: Welcome back.\nGuest: Glad to be here.\n```"
                            }
                        }
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "local-writer",
                }
            )

            result = service.generate_script(
                {
                    "user_prompt": "Write a short opener",
                    "cast": ["Host", "Guest"],
                    "use_case": "podcast",
                    "tone": "grounded",
                    "target_length": "20 seconds",
                }
            )

            self.assertEqual(result["script_text"], "Host: Welcome back.\nGuest: Glad to be here.")
            self.assertEqual(result["line_count"], 2)

    def test_generate_script_honors_credential_free_project_provider_selection(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_payload={
                    "choices": [
                        {"message": {"content": "Narrator: This project used its selected model."}}
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "draft-local-qwen",
                    "base_url": "http://script-llm:8030/v1",
                    "model": "global-default.gguf",
                }
            )

            request = ScriptAssistantGenerateRequest(
                user_prompt="Write one line",
                cast=["Narrator"],
                provider_selection={
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "project-writer",
                },
            )
            result = service.generate_script(request.model_dump())

            self.assertEqual(result["provider_id"], "lm-studio-local")
            self.assertEqual(result["model"], "project-writer")
            chat_request = next(entry for entry in service.request_log if "/chat/completions" in entry["url"])
            self.assertEqual(chat_request["payload"]["model"], "project-writer")
            self.assertIn("host.docker.internal:1234/v1/chat/completions", chat_request["url"])

    def test_generate_script_strips_think_blocks_from_provider_output(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_payload={
                    "choices": [
                        {
                            "message": {
                                "content": "<think>\nI should plan this response first.\n</think>\nHost: We kept this fully local.\nGuest: And the script stayed clean."
                            }
                        }
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.generate_script(
                {
                    "user_prompt": "Write a short opener",
                    "cast": ["Host", "Guest"],
                }
            )

            self.assertEqual(
                result["script_text"],
                "Host: We kept this fully local.\nGuest: And the script stayed clean.",
            )
            self.assertNotIn("<think>", result["script_text"])

    def test_detect_line_emotions_uses_qwen_json_vectors(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_payload={
                    "choices": [
                        {
                            "message": {
                                "content": json.dumps(
                                    {
                                        "results": [
                                            emotion_result(0, "angry", angry=0.5, sad=0.2, disgusted=0.5),
                                            emotion_result(1, "calm", calm=0.5, melancholic=0.1),
                                        ]
                                    }
                                )
                            }
                        }
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.detect_line_emotions(
                {
                    "lines": [
                        {"speaker_label": "Ava", "text": "That button is absolutely not safe."},
                        {"speaker_label": "Ben", "text": "I trust it with every legally distinct bone."},
                    ],
                    "current_scene_title": "Button Room",
                }
            )

            self.assertEqual(result["source"], "script_assistant_model")
            self.assertEqual(result["model"], "qwen3-8b")
            self.assertEqual(len(result["results"]), 2)
            self.assertLessEqual(sum(result["results"][0]["emotion_vectors"]), 1.5)
            self.assertAlmostEqual(result["results"][0]["emotion_vectors"][1], 0.5, places=3)
            self.assertEqual(result["results"][0]["speakerLabel"], "Ava")
            self.assertEqual(result["results"][1]["emotion_vectors"], [0.0, 0.0, 0.0, 0.0, 0.0, 0.1, 0.0, 0.5])
            request_messages = service.last_request["payload"]["messages"]
            self.assertIn("official IndexTTS2 emotion vectors", request_messages[0]["content"])
            self.assertIn("performed delivery emotion", request_messages[0]["content"])
            self.assertIn("Never put more than 0.5 on one emotion", request_messages[0]["content"])
            self.assertIn("/no_think", request_messages[0]["content"])
            self.assertIn("emotion_dict", request_messages[0]["content"])
            self.assertIn("Button Room", request_messages[1]["content"])
            self.assertIn("Return JSON only", request_messages[1]["content"])
            self.assertIn("neighboring lines", request_messages[1]["content"])
            self.assertIn("previous_line", request_messages[1]["content"])
            self.assertIn("next_line", request_messages[1]["content"])
            self.assertIn("Do not flatten distinct performance phrases", request_messages[1]["content"])
            self.assertEqual(service.last_request["payload"]["response_format"], {"type": "json_object"})

    def test_detect_line_emotions_stabilizes_split_audiobook_sentence(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            first_pass = {
                "results": [
                    emotion_result(0, "melancholic", melancholic=0.3, sad=0.15, calm=0.12),
                    emotion_result(1, "sad", sad=0.3, melancholic=0.15, calm=0.12),
                    emotion_result(2, "afraid", afraid=0.3, surprised=0.15, calm=0.12),
                    emotion_result(3, "surprised", surprised=0.3, afraid=0.15, calm=0.12),
                    emotion_result(4, "angry", angry=0.3, disgusted=0.15, calm=0.12),
                    emotion_result(5, "sad", sad=0.3, melancholic=0.15, calm=0.12),
                ]
            }
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_payload={
                    "choices": [{"message": {"content": json.dumps(first_pass)}}]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.detect_line_emotions(
                {
                    "workflow_mode": "audiobook",
                    "lines": [
                        {"speaker_label": "Narrator", "text": "Whenever I find myself growing grim about the mouth;"},
                        {"speaker_label": "Narrator", "text": "whenever it is a damp, drizzly November in my soul;"},
                        {"speaker_label": "Narrator", "text": "whenever I find myself involuntarily"},
                        {"speaker_label": "Narrator", "text": "pausing before coffin warehouses;"},
                        {"speaker_label": "Narrator", "text": "and especially whenever my hypos get such an upper hand"},
                        {"speaker_label": "Narrator", "text": "of me."},
                    ],
                }
            )

            vectors = [item["emotion_vectors"] for item in result["results"]]
            self.assertTrue(all(vector == vectors[0] for vector in vectors[1:]))
            self.assertTrue(all(item["emotion_label"] == result["results"][0]["emotion_label"] for item in result["results"]))
            self.assertLessEqual(sum(vectors[0]), 0.65)
            self.assertLessEqual(sum(1 for value in vectors[0][:-1] if value > 0), 2)
            self.assertTrue(result["continuity"]["applied"])
            self.assertEqual(result["continuity"]["group_count"], 1)
            request_message = service.last_request["payload"]["messages"][1]["content"]
            self.assertIn('"workflow_mode": "audiobook"', request_message)
            self.assertIn('"performance_phrase_id": "phrase-0-5"', request_message)
            self.assertIn("Classify the complete performance_phrase", request_message)

    def test_detect_line_emotions_keeps_sentence_and_speaker_boundaries_distinct(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_payload={
                    "choices": [
                        {
                            "message": {
                                "content": json.dumps(
                                    {
                                        "results": [
                                            emotion_result(0, "calm", calm=0.35),
                                            emotion_result(1, "afraid", afraid=0.35, calm=0.1),
                                            emotion_result(2, "happy", happy=0.35, calm=0.1),
                                        ]
                                    }
                                )
                            }
                        }
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.detect_line_emotions(
                {
                    "workflow_mode": "audiobook",
                    "lines": [
                        {"speaker_label": "Narrator", "text": "The room was still."},
                        {"speaker_label": "Mara", "text": "Did you hear that?"},
                        {"speaker_label": "Narrator", "text": "Morning arrived gently."},
                    ],
                }
            )

            self.assertEqual([item["emotion_label"] for item in result["results"]], ["calm", "afraid", "happy"])
            self.assertFalse(result["continuity"]["applied"])
            self.assertEqual(result["continuity"]["group_count"], 0)

    def test_detect_line_emotions_blocks_model_without_an_emotion_profile(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(settings_path=settings_path)
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "unqualified-user-model.gguf",
                }
            )

            with self.assertRaisesRegex(ScriptAssistantError, "has not been qualified") as raised:
                service.detect_line_emotions({"batch_texts": ["The room is quiet now."]})

            self.assertEqual(raised.exception.status_code, 422)
            self.assertEqual(raised.exception.details["model"], "unqualified-user-model.gguf")
            self.assertEqual(service.request_log, [])

    def test_smollm_emotion_profile_builds_exact_json_schema_for_chunk(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = ScriptAssistantService(
                settings_path=settings_path,
                secret_key_path=settings_path.with_suffix(".key"),
            )
            profile = resolve_script_emotion_profile("SmolLM3-Q4_K_M.gguf")
            lines = [
                {"index": 4, "speaker_label": "A", "text": "Wait."},
                {"index": 9, "speaker_label": "B", "text": "Run!"},
            ]

            configured = service._configure_script_emotion_request(
                {"temperature": 0.7},
                profile,
                lines,
            )

            response_format = configured["_response_format"]
            result_array = response_format["json_schema"]["schema"]["properties"]["results"]
            result_item = result_array["items"]
            self.assertEqual(response_format["type"], "json_schema")
            self.assertTrue(response_format["json_schema"]["strict"])
            self.assertEqual(result_array["minItems"], 2)
            self.assertEqual(result_array["maxItems"], 2)
            self.assertEqual(result_item["properties"]["index"]["enum"], [4, 9])
            self.assertEqual(configured["_chat_template_kwargs"], {"enable_thinking": False})
            self.assertEqual(configured["temperature"], 0.0)

    def test_emotion_validation_rejects_an_all_zero_vector(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = ScriptAssistantService(
                settings_path=settings_path,
                secret_key_path=settings_path.with_suffix(".key"),
            )
            payload = {
                "results": [emotion_result(0, "calm")],
            }

            with self.assertRaisesRegex(ValueError, "at least one positive"):
                service._validate_script_canvas_emotion_payload(
                    payload,
                    [{"index": 0, "speaker_label": "A", "text": "Still here."}],
                )

    def test_suggest_sound_markers_normalizes_inline_sound_markers(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_payload={
                    "choices": [
                        {
                            "message": {
                                "content": json.dumps(
                                    {
                                        "script_text": "\n".join(
                                            [
                                                "Ava: Outside rain keeps talking [[AMBIENCE: steady exterior rain, loopable, no voices]] while we wait.",
                                                "Ava: Open the hatch [[SFX: dry spaceship door hiss | 1.25s]] before it seals.",
                                                "Ben: Then cue the panic [[MUSIC: tiny synth sting | 30s]] very politely.",
                                            ]
                                        )
                                    }
                                )
                            }
                        }
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.suggest_sound_markers(
                {
                    "current_script": "Ava: Open the hatch before it seals.\nBen: Then cue the panic very politely.",
                    "user_prompt": "Add useful cue markers but do not generate audio.",
                    "use_case": "sitcom",
                    "tone": "funny sci-fi",
                }
            )

            self.assertEqual(result["cue_count"], 3)
            self.assertIn("[[AMBIENCE: steady exterior rain, loopable, no voices]]", result["script_text"])
            self.assertIn("[[SFX: dry spaceship door hiss | 1.25s]]", result["script_text"])
            self.assertIn("[[MUSIC: tiny synth sting | 12s]]", result["script_text"])
            self.assertEqual(result["cues"][0]["kind"], "ambience")
            self.assertIsNone(result["cues"][0]["duration"])
            self.assertEqual(result["cues"][1]["kind"], "sfx")
            self.assertEqual(result["cues"][2]["kind"], "music")
            self.assertEqual(result["cues"][2]["duration"], 12.0)
            request_messages = service.last_request["payload"]["messages"]
            self.assertIn("MARKER SYNTAX", request_messages[0]["content"])
            self.assertIn("[[SFX: concise prompt | 1.5s]]", request_messages[0]["content"])
            self.assertIn("[[AMBIENCE: concise scene bed prompt]]", request_messages[0]["content"])
            self.assertIn("scene-wide environment", request_messages[0]["content"])
            self.assertIn("Avoid abstract, multi-part, creature, speech, choir, laughter, or 'voice' SFX prompts", request_messages[0]["content"])
            self.assertIn("human reviews markers before generation", request_messages[0]["content"])
            self.assertIn("Return JSON only", request_messages[1]["content"])

    def test_detect_line_emotions_repairs_missing_result_without_fabricating_calm(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/chat/completions": [
                        {"choices": [{"message": {"content": json.dumps({"results": []})}}]},
                        {
                            "choices": [
                                {
                                    "message": {
                                        "content": json.dumps(
                                            {"results": [emotion_result(0, "calm", calm=0.35)]}
                                        )
                                    }
                                }
                            ]
                        },
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.detect_line_emotions({"batch_texts": ["Plain status update."]})

            self.assertEqual(result["results"][0]["emotion_vectors"], [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.35])
            self.assertEqual(result["results"][0]["emotion_label"], "calm")
            completion_requests = [entry for entry in service.request_log if entry["url"].endswith("/chat/completions")]
            self.assertEqual(len(completion_requests), 2)
            self.assertIn("Repair the previous", completion_requests[1]["payload"]["messages"][1]["content"])

    def test_detect_line_emotions_normalizes_sparse_out_of_range_vector_without_fallback(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_payload={
                    "choices": [
                        {
                            "message": {
                                "content": json.dumps(
                                    {
                                        "results": [
                                            {
                                                "index": 0,
                                                "emotion_label": "melancholic",
                                                "emotion_dict": {"melancholic": 0.7, "calm": 0.1},
                                            }
                                        ]
                                    }
                                )
                            }
                        }
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.detect_line_emotions(
                {
                    "workflow_mode": "audiobook",
                    "lines": [
                        {"speaker_label": "Narrator", "text": "The November rain kept falling."},
                    ],
                }
            )

            self.assertTrue(result["shape_repair_applied"])
            self.assertEqual(result["results"][0]["emotion_label"], "melancholic")
            self.assertEqual(result["results"][0]["emotion_dict"]["melancholic"], 0.5)
            self.assertEqual(set(result["results"][0]["emotion_dict"]), set(EMOTION_KEYS))
            completion_requests = [entry for entry in service.request_log if entry["url"].endswith("/chat/completions")]
            self.assertEqual(len(completion_requests), 1)

    def test_detect_line_emotions_repairs_single_quotes_and_trailing_commas(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_payload={
                    "choices": [
                        {
                            "message": {
                                "content": """
Here is the JSON:
```json
{
  'results': [
    {'index': 0, 'emotion_label': 'surprised', 'emotion_dict': {'happy': 0, 'angry': 0.2, 'sad': 0, 'afraid': 0.1, 'disgusted': 0, 'melancholic': 0, 'surprised': 0.5, 'calm': 0,},},
    {'index': 1, 'emotion_label': 'calm', 'emotion_dict': {'happy': 0, 'angry': 0, 'sad': 0, 'afraid': 0, 'disgusted': 0, 'melancholic': 0, 'surprised': 0, 'calm': 0.5,},},
  ],
}
```
"""
                            }
                        }
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.detect_line_emotions(
                {
                    "lines": [
                        {"speaker_label": "Pilot", "text": "The moon just blinked at us."},
                        {"speaker_label": "Medic", "text": "That is probably fine."},
                    ]
                }
            )

            self.assertEqual(len(result["results"]), 2)
            self.assertEqual(result["results"][0]["emotion_label"], "surprised")
            self.assertLessEqual(sum(result["results"][0]["emotion_vectors"]), 1.5)
            self.assertAlmostEqual(result["results"][0]["emotion_vectors"][6], 0.5)
            self.assertEqual(result["results"][1]["emotion_vectors"], [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.5])

    def test_detect_line_emotions_repairs_unquoted_object_keys(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_payload={
                    "choices": [
                        {
                            "message": {
                                "content": '{results:[{index:0, emotion_label:"angry", emotion_dict:{happy:0,angry:0.5,sad:0,afraid:0,disgusted:0.2,melancholic:0,surprised:0,calm:0.1,}}],}'
                            }
                        }
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.detect_line_emotions(
                {
                    "batch_texts": ["Do not touch the reactor button again."],
                }
            )

            self.assertEqual(result["results"][0]["emotion_label"], "angry")
            self.assertEqual(result["results"][0]["emotion_vectors"], [0.0, 0.5, 0.0, 0.0, 0.2, 0.0, 0.0, 0.1])

    def test_detect_line_emotions_rebalances_uniform_first_pass(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            first_pass = {
                "results": [
                    emotion_result(0, "afraid", afraid=0.5, surprised=0.1, calm=0.1),
                    emotion_result(1, "afraid", afraid=0.5, surprised=0.1, calm=0.1),
                    emotion_result(2, "afraid", afraid=0.5, surprised=0.2, calm=0.1),
                    emotion_result(3, "angry", angry=0.5, surprised=0.2, calm=0.1),
                    emotion_result(4, "angry", angry=0.5, surprised=0.2, calm=0.1),
                    emotion_result(5, "angry", angry=0.5, surprised=0.1, calm=0.1),
                ]
            }
            second_pass = {
                "results": [
                    emotion_result(0, "afraid", afraid=0.45, angry=0.2, surprised=0.15, calm=0.05),
                    emotion_result(1, "afraid", afraid=0.4, angry=0.2, surprised=0.15, calm=0.1),
                    emotion_result(2, "afraid", afraid=0.35, angry=0.1, surprised=0.15, calm=0.15),
                    emotion_result(3, "angry", angry=0.35, disgusted=0.25, calm=0.15),
                    emotion_result(4, "angry", angry=0.3, disgusted=0.2, calm=0.2),
                    emotion_result(5, "calm", angry=0.2, calm=0.45, surprised=0.05),
                ]
            }
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/chat/completions": [
                        {"choices": [{"message": {"content": json.dumps(first_pass)}}]},
                        {"choices": [{"message": {"content": json.dumps(second_pass)}}]},
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.detect_line_emotions(
                {
                    "lines": [
                        {"speaker_label": "A", "text": "I have tried every exit!"},
                        {"speaker_label": "A", "text": "This room is a trap!"},
                        {"speaker_label": "A", "text": "Why is this still happening?"},
                        {"speaker_label": "B", "text": "Who built this mess?"},
                        {"speaker_label": "B", "text": "This whole setup is embarrassing."},
                        {"speaker_label": "C", "text": "Please refrain from touching that button."},
                    ]
                }
            )

            self.assertTrue(result["rebalance_applied"])
            self.assertAlmostEqual(result["results"][0]["emotion_dict"]["angry"], 0.2)
            self.assertAlmostEqual(result["results"][3]["emotion_dict"]["disgusted"], 0.25)
            self.assertAlmostEqual(result["results"][5]["emotion_dict"]["calm"], 0.45)
            completion_requests = [entry for entry in service.request_log if entry["url"].endswith("/chat/completions")]
            self.assertEqual(len(completion_requests), 2)
            self.assertIn("PROBLEMS FOUND", completion_requests[1]["payload"]["messages"][1]["content"])
            self.assertIn("FIRST PASS RESULTS", completion_requests[1]["payload"]["messages"][1]["content"])

    def test_detect_line_emotions_repairs_fragmented_indexed_array_output(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            malformed_content = (
                '[{"index":0,"emotion_label":"happy","emotion_dict":{"happy":0.6,"surprised":0.15,"calm":0.1}}},'
                '{"index":1,"emotion_label":"afraid","emotion_dict":{"afraid":0.45,"ang'
                '{"index":2,"emotion_label":"calm","emotion_dict":{"angry":0.2,"surprised":0.15,"calm":0.45}}}]'
            )
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/chat/completions": [
                        {"choices": [{"message": {"content": malformed_content}}]},
                        {
                            "choices": [
                                {
                                    "message": {
                                        "content": json.dumps(
                                            {
                                                "results": [
                                                    emotion_result(0, "happy", happy=0.5, surprised=0.15, calm=0.1),
                                                    emotion_result(1, "afraid", afraid=0.45, angry=0.2, surprised=0.15),
                                                    emotion_result(2, "calm", angry=0.2, surprised=0.15, calm=0.45),
                                                ]
                                            }
                                        )
                                    }
                                }
                            ]
                        },
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.detect_line_emotions(
                {
                    "lines": [
                        {"speaker_label": "Host", "text": "Welcome to the museum."},
                        {"speaker_label": "Guest", "text": "I have tried every exit!"},
                        {"speaker_label": "Host", "text": "Please refrain from tapping on the glass."},
                    ]
                }
            )

            self.assertEqual(len(result["results"]), 3)
            self.assertAlmostEqual(result["results"][0]["emotion_dict"]["happy"], 0.5)
            self.assertEqual(result["results"][1]["emotion_label"], "afraid")
            self.assertAlmostEqual(result["results"][1]["emotion_dict"]["afraid"], 0.45)
            self.assertAlmostEqual(result["results"][2]["emotion_dict"]["calm"], 0.45)
            completion_requests = [entry for entry in service.request_log if entry["url"].endswith("/chat/completions")]
            self.assertEqual(len(completion_requests), 2)

    def test_detect_line_emotions_repairs_duplicate_results_wrappers(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            malformed_content = (
                '{"results":[{"index":0,"emotion_label":"happy","emotion_dict":{"happy":0.5,"surprised":0.2,"calm":0.15}}],'
                '"results":[{"index":1,"emotion_label":"afraid","emotion_dict":{"afraid":0.45,"angry":0.2,"surprised":0.15,"calm":0.05}}],'
                '"results":[{"index":2,"emotion_label":"angry","emotion_dict":{"angry":0.35,"disgusted":0.25,"calm":0.15}}]}'
            )
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/chat/completions": [
                        {"choices": [{"message": {"content": malformed_content}}]},
                        {
                            "choices": [
                                {
                                    "message": {
                                        "content": json.dumps(
                                            {
                                                "results": [
                                                    emotion_result(0, "happy", happy=0.5, surprised=0.2, calm=0.15),
                                                    emotion_result(1, "afraid", afraid=0.45, angry=0.2, surprised=0.15, calm=0.05),
                                                    emotion_result(2, "angry", angry=0.35, disgusted=0.25, calm=0.15),
                                                ]
                                            }
                                        )
                                    }
                                }
                            ]
                        },
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.detect_line_emotions(
                {
                    "lines": [
                        {"speaker_label": "Host", "text": "Welcome to the museum."},
                        {"speaker_label": "Guest", "text": "I have tried every exit!"},
                        {"speaker_label": "Critic", "text": "Who built this place?"},
                    ]
                }
            )

            self.assertEqual(len(result["results"]), 3)
            self.assertAlmostEqual(result["results"][0]["emotion_dict"]["happy"], 0.5)
            self.assertAlmostEqual(result["results"][1]["emotion_dict"]["afraid"], 0.45)
            self.assertAlmostEqual(result["results"][2]["emotion_dict"]["disgusted"], 0.25)
            completion_requests = [entry for entry in service.request_log if entry["url"].endswith("/chat/completions")]
            self.assertEqual(len(completion_requests), 2)

    def test_detect_line_emotions_chunks_large_scene_and_preserves_indexes(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            first_chunk = {
                "results": [
                    emotion_result(0, "happy", happy=0.35, surprised=0.25, calm=0.2),
                    emotion_result(1, "happy", happy=0.4, surprised=0.2, calm=0.2),
                    emotion_result(2, "afraid", afraid=0.35, angry=0.2, surprised=0.15, calm=0.1),
                    emotion_result(3, "angry", angry=0.3, disgusted=0.25, calm=0.2),
                    emotion_result(4, "calm", calm=0.45, surprised=0.15, afraid=0.1),
                    emotion_result(5, "melancholic", melancholic=0.3, sad=0.2, calm=0.2),
                ]
            }
            second_chunk = {
                "results": [
                    emotion_result(6, "calm", calm=0.5, happy=0.1),
                    emotion_result(7, "angry", angry=0.25, disgusted=0.15, calm=0.2),
                ]
            }
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/chat/completions": [
                        {"choices": [{"message": {"content": json.dumps(first_chunk)}}]},
                        {"choices": [{"message": {"content": json.dumps(second_chunk)}}]},
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.detect_line_emotions(
                {
                    "lines": [
                        {"speaker_label": "Host", "text": "Line 0"},
                        {"speaker_label": "Host", "text": "Line 1"},
                        {"speaker_label": "Guest", "text": "Line 2"},
                        {"speaker_label": "Guest", "text": "Line 3"},
                        {"speaker_label": "Guide", "text": "Line 4"},
                        {"speaker_label": "Guide", "text": "Line 5"},
                        {"speaker_label": "Guide", "text": "Line 6"},
                        {"speaker_label": "Guide", "text": "Line 7"},
                    ]
                }
            )

            self.assertEqual(len(result["results"]), 8)
            self.assertAlmostEqual(result["results"][6]["emotion_dict"]["calm"], 0.5)
            self.assertAlmostEqual(result["results"][7]["emotion_dict"]["disgusted"], 0.15)
            completion_requests = [entry for entry in service.request_log if entry["url"].endswith("/chat/completions")]
            self.assertEqual(len(completion_requests), 2)
            self.assertIn('"index": 6', completion_requests[1]["payload"]["messages"][1]["content"])
            self.assertIn('"previous_lines"', completion_requests[1]["payload"]["messages"][1]["content"])

    def test_detect_line_emotions_keeps_draft_local_qwen_loaded_across_chunks(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            first_chunk = {
                "results": [
                    emotion_result(0, "happy", happy=0.35, surprised=0.2, calm=0.15),
                    emotion_result(1, "afraid", afraid=0.35, angry=0.2, surprised=0.15),
                    emotion_result(2, "angry", angry=0.3, disgusted=0.2, calm=0.15),
                    emotion_result(3, "melancholic", melancholic=0.25, sad=0.2, calm=0.15),
                    emotion_result(4, "calm", calm=0.4, surprised=0.15, afraid=0.12),
                    emotion_result(5, "happy", happy=0.25, surprised=0.2, disgusted=0.12),
                ]
            }
            second_chunk = {
                "results": [
                    emotion_result(6, "calm", calm=0.45, happy=0.1),
                    emotion_result(7, "angry", angry=0.25, disgusted=0.15, calm=0.2),
                ]
            }
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models/load": {
                        "instance_id": "qwen3-8b-q4_k_m.gguf",
                        "status": "loaded",
                    },
                    "/api/v1/models/unload": {
                        "instance_id": "qwen3-8b-q4_k_m.gguf",
                        "status": "unloaded",
                    },
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "qwen3-8b-q4_k_m.gguf",
                                "display_name": "Qwen3 8B Q4_K_M",
                                "loaded_instances": [],
                            }
                        ]
                    },
                    "/chat/completions": [
                        {"choices": [{"message": {"content": json.dumps(first_chunk)}}]},
                        {"choices": [{"message": {"content": json.dumps(second_chunk)}}]},
                    ],
                },
            )
            service._prepare_vram_for_local_model_load = lambda _config, _entry: None
            service.save_settings(
                {
                    "provider_id": "draft-local-qwen",
                    "base_url": "http://script-llm:8030/v1",
                    "model": "qwen3-8b-q4_k_m.gguf",
                }
            )

            result = service.detect_line_emotions(
                {
                    "lines": [
                        {"speaker_label": "Guide", "text": f"Line {index}"}
                        for index in range(8)
                    ]
                }
            )

            requested_urls = [entry["url"] for entry in service.request_log]
            self.assertEqual(len(result["results"]), 8)
            self.assertEqual(requested_urls.count("http://script-llm:8030/api/v1/models/load"), 1)
            self.assertEqual(requested_urls.count("http://script-llm:8030/api/v1/models/unload"), 1)
            self.assertEqual(
                len([url for url in requested_urls if url == "http://script-llm:8030/v1/chat/completions"]),
                2,
            )
            self.assertEqual(result["local_model_runtime"]["status"], "auto-unloaded")

    def test_detect_line_emotions_accepts_local_chunk_indexes(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = ScriptAssistantService(
                settings_path=settings_path,
                secret_key_path=settings_path.with_suffix(".key"),
            )

            results = service._normalize_script_canvas_emotion_results(
                {
                    "results": [
                        {"index": 0, "emotion_label": "angry", "emotion_dict": {"angry": 0.45, "disgusted": 0.25}},
                        {"index": 1, "emotion_label": "surprised", "emotion_dict": {"surprised": 0.35, "calm": 0.2}},
                    ]
                },
                [
                    {"index": 18, "speaker_label": "Critic", "text": "Who built this place?"},
                    {"index": 19, "speaker_label": "Curator", "text": "Silence, Exhibit A!"},
                ],
            )

            self.assertAlmostEqual(results[0]["emotion_dict"]["angry"], 0.45)
            self.assertAlmostEqual(results[0]["emotion_dict"]["disgusted"], 0.25)
            self.assertAlmostEqual(results[1]["emotion_dict"]["surprised"], 0.35)

    def test_generate_script_strips_leading_stage_directions_for_tts(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_payload={
                    "choices": [
                        {
                            "message": {
                                "content": "Host: (whispering) This should be spoken cleanly.\nGuest: [laughing] Same here.\nHost: *deadpan* Still clean."
                            }
                        }
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.generate_script(
                {
                    "user_prompt": "Write two lines",
                    "cast": ["Host", "Guest"],
                }
            )

            self.assertEqual(
                result["script_text"],
                "Host: This should be spoken cleanly.\nGuest: Same here.\nHost: Still clean.",
            )

    def test_generate_script_strips_inline_stage_directions_and_wrapping_quotes_for_tts(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_payload={
                    "choices": [
                        {
                            "message": {
                                "content": 'Host: "(whispering) Brace—*explosion*!"\nGuest: That was [laughing] not a button.\nHost: *laugh*'
                            }
                        }
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.generate_script(
                {
                    "user_prompt": "Write two clean lines",
                    "cast": ["Host", "Guest"],
                }
            )

            self.assertEqual(
                result["script_text"],
                "Host: Brace!\nGuest: That was not a button.",
            )

    def test_generate_script_splits_long_lines_for_tts_pacing(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_payload={
                    "choices": [
                        {
                            "message": {
                                "content": (
                                    "Host: This opening explanation keeps running past the natural breath point "
                                    "because the character tries to cram a whole scene summary into one take "
                                    "before anyone else can react properly."
                                )
                            }
                        }
                    ]
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.generate_script(
                {
                    "user_prompt": "Write one long line",
                    "cast": ["Host"],
                }
            )

            lines = result["script_text"].splitlines()
            self.assertGreater(len(lines), 1)
            self.assertTrue(all(line.startswith("Host: ") for line in lines))
            for line in lines:
                dialogue = line.split(":", 1)[1]
                self.assertLessEqual(len(re.findall(r"[A-Za-z0-9]+(?:'[A-Za-z0-9]+)?", dialogue)), 18)

    def test_script_canvas_harness_mentions_indextts2_prompting_rules(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = ScriptAssistantService(
                settings_path=settings_path,
                secret_key_path=settings_path.with_suffix(".key"),
            )

            harness = service._build_script_canvas_harness({"cast": ["Host"]})

            self.assertIn("Raw script text becomes spoken audio", harness)
            self.assertIn("IndexTTS2 separates speaker timbre from emotion", harness)
            self.assertIn("timeline placement controls gaps", harness)
            self.assertIn("Never exceed 18 spoken words", harness)
            self.assertIn("Treat the chat history as the user's working brief", harness)
            self.assertIn("Do not mention UI actions", harness)

    def test_script_assistant_request_models_keep_character_profiles(self):
        character_profiles = [
            {
                "script_label": "Captain Nova",
                "voice_filename": "captain_nova.wav",
                "speaking_style": "dry command energy",
            }
        ]

        generate_payload = ScriptAssistantGenerateRequest(
            user_prompt="Write one scene",
            character_profiles=character_profiles,
        ).model_dump()
        outline_payload = ScriptAssistantOutlineRequest(
            user_prompt="Plan one scene",
            character_profiles=character_profiles,
        ).model_dump()
        rewrite_payload = ScriptAssistantRewriteSelectionRequest(
            instruction="Make it funnier",
            script_text="Captain Nova: Status report.",
            selection_text="Captain Nova: Status report.",
            selection_start=0,
            selection_end=28,
            character_profiles=character_profiles,
        ).model_dump()

        self.assertEqual(generate_payload["character_profiles"][0]["voice_filename"], "captain_nova.wav")
        self.assertEqual(outline_payload["character_profiles"][0]["script_label"], "Captain Nova")
        self.assertEqual(rewrite_payload["character_profiles"][0]["speaking_style"], "dry command energy")

    def test_clarify_script_brief_returns_question_with_character_options(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            reply = {
                "status": "question",
                "brief": {"genre": "sci-fi sitcom"},
                "summary": "Genre: sci-fi sitcom",
                "question": {
                    "id": "cast",
                    "text": "Pick the cast.",
                    "max_choices": 2,
                    "allow_custom": True,
                    "options": [
                        {
                            "label": "Captain Nova",
                            "value": "Captain Nova",
                            "kind": "character",
                            "script_label": "Captain Nova",
                            "speaker_filename": "captain_nova.wav",
                            "brief_patch": {
                                "cast": ["Captain Nova"],
                                "cast_selection_mode": "append",
                            },
                        }
                    ],
                },
            }
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_payload={"choices": [{"message": {"content": json.dumps(reply)}}]},
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.clarify_script_brief(
                {
                    "user_prompt": "Make a funny sci-fi sitcom.",
                    "available_cast": ["Captain Nova"],
                    "character_profiles": [
                        {
                            "script_label": "Captain Nova",
                            "speaker_filename": "captain_nova.wav",
                            "speaking_style": "dry mission commander",
                        }
                    ],
                }
            )

            self.assertEqual(result["status"], "question")
            self.assertEqual(result["question"]["options"][0]["kind"], "character")
            self.assertEqual(result["question"]["options"][0]["speaker_filename"], "captain_nova.wav")
            request_messages = service.last_request["payload"]["messages"]
            self.assertIn("available_character_choices", request_messages[-1]["content"])
            self.assertIn("Captain Nova", request_messages[-1]["content"])

    def test_clarify_script_brief_falls_back_when_provider_returns_bad_json(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_payload={"choices": [{"message": {"content": "not json"}}]},
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.clarify_script_brief({"user_prompt": "Make a sitcom."})

            self.assertEqual(result["status"], "question")
            self.assertEqual(result["question"]["id"], "genre")
            self.assertTrue(result["fallback_reason"])

    def test_generate_script_uses_effective_base_url_for_local_provider(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "qwen3-8b",
                                "display_name": "Qwen3 8B",
                                "loaded_instances": [{"instance_id": "qwen3-8b", "status": "loaded"}],
                            }
                        ]
                    },
                    "/chat/completions": {
                        "choices": [
                            {
                                "message": {
                                    "content": "Host: Fully local now."
                                }
                            }
                        ]
                    },
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                    "local_unload_after_request": False,
                }
            )

            service._get_request_base_url = lambda config: "http://host.docker.internal:1234/v1"
            result = service.generate_script(
                {
                    "user_prompt": "Write one line",
                    "cast": ["Host"],
                }
            )

            self.assertEqual(result["script_text"], "Host: Fully local now.")
            self.assertIn(
                "http://host.docker.internal:1234/v1/chat/completions",
                [entry["url"] for entry in service.request_log],
            )

    def test_lm_studio_chat_falls_back_when_native_management_api_is_unavailable(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models": ScriptAssistantError("Native model management unavailable."),
                    "/chat/completions": {
                        "choices": [
                            {
                                "message": {
                                    "content": "Host: The plain chat endpoint still works."
                                }
                            }
                        ]
                    },
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                    "local_auto_load_model": True,
                    "local_unload_after_request": True,
                }
            )

            result = service.generate_script(
                {
                    "user_prompt": "Write one line",
                    "cast": ["Host"],
                }
            )

            self.assertEqual(result["script_text"], "Host: The plain chat endpoint still works.")
            self.assertIsNone(result["local_model_runtime"])
            requested_urls = [entry["url"] for entry in service.request_log]
            self.assertIn("http://host.docker.internal:1234/api/v1/models", requested_urls)
            self.assertIn("http://host.docker.internal:1234/v1/chat/completions", requested_urls)
            self.assertNotIn("http://host.docker.internal:1234/api/v1/models/load", requested_urls)

    def test_lm_studio_model_listing_falls_back_to_openai_compatible_models(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models": ScriptAssistantError("Native model management unavailable."),
                    "/v1/models": {
                        "data": [
                            {"id": "qwen3-8b", "owned_by": "lm-studio"},
                            {"id": "mistral-small", "owned_by": "lm-studio"},
                        ]
                    },
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.list_models()

            self.assertEqual([model["id"] for model in result["models"]], ["qwen3-8b", "mistral-small"])
            self.assertEqual(result["effective_base_url"], "http://host.docker.internal:1234/v1")
            self.assertFalse(result["models"][0]["model_policy"]["registered"])
            self.assertEqual(result["models"][0]["model_policy"]["runtime_selection_status"], "allowed_with_notice")

    def test_list_local_models_filters_to_llms_and_reports_loaded_instances(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "qwen3-8b",
                                "display_name": "Qwen3 8B",
                                "quantization": {"name": "Q4_K_M", "bits_per_weight": 4},
                                "params_string": "8B",
                                "loaded_instances": [{"instance_id": "qwen3-8b", "status": "loaded"}],
                            },
                            {
                                "type": "embedding",
                                "key": "nomic-embed",
                                "display_name": "Nomic Embed",
                                "loaded_instances": [],
                            },
                        ]
                    }
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            result = service.list_models()

            self.assertEqual(len(result["models"]), 1)
            self.assertEqual(result["models"][0]["id"], "qwen3-8b")
            self.assertTrue(result["models"][0]["is_loaded"])
            self.assertEqual(result["loaded_model_count"], 1)
            self.assertEqual(result["loaded_models"][0]["loaded_instances"][0]["instance_id"], "qwen3-8b")

    def test_load_and_unload_local_model_uses_native_lm_studio_endpoints(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models/load": {
                        "instance_id": "qwen3-8b",
                        "status": "loaded",
                        "load_config": {"context_length": 4096},
                    },
                    "/api/v1/models/unload": {
                        "instance_id": "qwen3-8b",
                    },
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )

            load_result = service.load_local_model()
            unload_result = service.unload_local_model({"instance_id": "qwen3-8b"})

            self.assertEqual(load_result["instance_id"], "qwen3-8b")
            self.assertEqual(load_result["status"], "loaded")
            self.assertEqual(load_result["load_config"]["context_length"], 4096)
            self.assertEqual(unload_result["instance_id"], "qwen3-8b")
            self.assertEqual(unload_result["status"], "unloaded")

    def test_load_local_model_sends_configured_context_window(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models/load": {
                        "instance_id": "qwen3-8b",
                        "status": "loaded",
                        "load_config": {"context_length": 12000},
                    },
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                    "local_context_window": 12000,
                }
            )

            result = service.load_local_model()
            load_request = next(entry for entry in service.request_log if "/api/v1/models/load" in entry["url"])

            self.assertEqual(result["load_config"]["context_length"], 12000)
            self.assertEqual(load_request["payload"]["load_config"]["context_length"], 12000)

    def test_load_local_model_uses_script_llm_timeout_not_short_request_timeout(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models/load": {
                        "instance_id": "qwen3-8b",
                        "status": "loaded",
                    },
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                    "request_timeout_seconds": 3,
                }
            )

            service.load_local_model()
            load_request = next(entry for entry in service.request_log if "/api/v1/models/load" in entry["url"])

            self.assertEqual(
                load_request["timeout_seconds"],
                max(settings.script_llm_service_timeout, settings.script_llm_load_timeout_seconds),
            )
            self.assertGreaterEqual(load_request["timeout_seconds"], 300)

    def test_save_settings_preserves_script_canvas_auto_emotion_toggle(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = ScriptAssistantService(
                settings_path=settings_path,
                secret_key_path=settings_path.with_suffix(".key"),
            )

            saved = service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                    "script_canvas_auto_detect_emotions": False,
                }
            )

            stored = json.loads(settings_path.read_text(encoding="utf-8"))
            self.assertFalse(saved["script_canvas_auto_detect_emotions"])
            self.assertFalse(stored["script_assistant"]["script_canvas_auto_detect_emotions"])
            self.assertFalse(service.get_settings()["script_canvas_auto_detect_emotions"])

    def test_unload_idle_local_models_only_evicts_app_managed_idle_instances(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models/unload": {"instance_id": "idle-qwen"},
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "idle-qwen",
                                "display_name": "Idle Qwen",
                                "loaded_instances": [{"instance_id": "idle-qwen", "status": "loaded"}],
                            },
                            {
                                "type": "llm",
                                "key": "busy-qwen",
                                "display_name": "Busy Qwen",
                                "loaded_instances": [{"instance_id": "busy-qwen", "status": "loaded"}],
                            },
                            {
                                "type": "llm",
                                "key": "manual-qwen",
                                "display_name": "Manual Qwen",
                                "loaded_instances": [{"instance_id": "manual-qwen", "status": "loaded"}],
                            },
                        ]
                    },
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "busy-qwen",
                }
            )
            service._local_model_usage = {
                "idle-qwen": {"count": 0, "auto_loaded": True},
                "busy-qwen": {"count": 1, "auto_loaded": True},
                "manual-qwen": {"count": 0, "auto_loaded": False},
            }

            result = service.unload_idle_local_models(reason="test-vram-pressure")

            self.assertEqual([item["instance_id"] for item in result["unloaded"]], ["idle-qwen"])
            self.assertEqual([item["instance_id"] for item in result["blocked"]], ["busy-qwen"])
            self.assertEqual([item["instance_id"] for item in result["skipped"]], ["manual-qwen"])
            self.assertNotIn("idle-qwen", service._local_model_usage)
            unload_requests = [entry for entry in service.request_log if entry["url"].endswith("/api/v1/models/unload")]
            self.assertEqual(len(unload_requests), 1)
            self.assertEqual(unload_requests[0]["payload"], {"instance_id": "idle-qwen"})

    def test_unload_idle_local_models_keeps_sidecar_busy_instances_tracked(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models/unload": {
                        "instance_id": "idle-qwen",
                        "status": "busy",
                        "active_requests": 1,
                    },
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "idle-qwen",
                                "display_name": "Idle Qwen",
                                "loaded_instances": [{"instance_id": "idle-qwen", "status": "loaded"}],
                            },
                        ]
                    },
                },
            )
            service.save_settings(
                {
                    "provider_id": "draft-local-qwen",
                    "base_url": "http://script-llm:8030/v1",
                    "model": "idle-qwen",
                }
            )
            service._local_model_usage = {
                "idle-qwen": {"count": 0, "auto_loaded": True},
            }

            result = service.unload_idle_local_models(reason="test-vram-pressure")

            self.assertEqual(result["unloaded"], [])
            self.assertEqual(result["blocked"][0]["instance_id"], "idle-qwen")
            self.assertEqual(result["blocked"][0]["status"], "busy")
            self.assertEqual(result["blocked"][0]["active_requests"], 1)
            self.assertIn("idle-qwen", service._local_model_usage)

    def test_generate_outline_normalizes_chapters_and_scenes(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            outline_payload = {
                "title": "Printer Panic",
                "proposed_character_profiles": [
                    {
                        "script_label": "Captain Jam",
                        "voice_filename": "Dave.wav",
                        "role_aliases": ["office captain", "printer negotiator"],
                        "speaking_style": "cheerful authority with tiny panic leaks",
                        "rhythm": "short setup, quick pivot, dry button",
                        "example_lines": ["Nobody salute the printer until it salutes back."],
                        "catchphrases": "technically a victory",
                        "avoid_wording": "avoid long speeches",
                        "comedy_function": "overconfident leader whose plans shrink on contact",
                        "emotional_range": "bright confidence to worried whisper",
                        "relationship_notes": "trusts Karen with emergencies, not toner",
                        "scene_role": "team lead",
                        "best_use": "opening plans and final buttons",
                    }
                ],
                "chapters": [
                    {
                        "title": "Chapter 1",
                        "summary": "The team discovers the printer is haunted.",
                        "scenes": [
                            {
                                "title": "Scene 1",
                                "summary": "The narrator frames the office problem.",
                                "narrator_setup": "Narrator sets the scene.",
                                "target_length": "60 seconds",
                            },
                            {
                                "title": "Scene 2",
                                "summary": "The cast argues over the first failed fix.",
                                "narrator_setup": "Narrator pivots to the argument.",
                                "target_length": "60 seconds",
                            },
                        ],
                    },
                    {
                        "title": "Chapter 2",
                        "summary": "The investigation gets stranger.",
                        "scenes": [
                            {
                                "title": "Scene 1",
                                "summary": "A clue points to bad toner.",
                                "narrator_setup": "Narrator introduces the clue.",
                                "target_length": "60 seconds",
                            },
                            {
                                "title": "Scene 2",
                                "summary": "The clue causes a new misunderstanding.",
                                "narrator_setup": "Narrator raises the stakes.",
                                "target_length": "60 seconds",
                            },
                        ],
                    },
                    {
                        "title": "Chapter 3",
                        "summary": "The team fixes the wrong thing and somehow wins.",
                        "scenes": [
                            {
                                "title": "Scene 1",
                                "summary": "The final fix almost works.",
                                "narrator_setup": "Narrator opens the final push.",
                                "target_length": "60 seconds",
                            },
                            {
                                "title": "Scene 2",
                                "summary": "The cast lands the ending joke.",
                                "narrator_setup": "Narrator frames the tag.",
                                "target_length": "60 seconds",
                            },
                        ],
                    },
                ],
            }
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "qwen3-8b",
                                "display_name": "Qwen3 8B",
                                "loaded_instances": [{"instance_id": "qwen3-8b", "status": "loaded"}],
                            }
                        ]
                    },
                    "/chat/completions": {
                        "choices": [{"message": {"content": json.dumps(outline_payload)}}]
                    },
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                    "local_unload_after_request": False,
                }
            )

            result = service.generate_outline(
                {
                    "user_prompt": "Plan a sitcom with 3 chapters and 2 scenes each.",
                    "available_cast": ["Narrator", "Dave", "Karen"],
                    "narrator_scene_setter": True,
                    "character_profiles": [
                        {
                            "script_label": "Dave",
                            "voice_filename": "Dave.wav",
                            "speaking_style": "plainspoken and baffled",
                        }
                    ],
                }
            )

            self.assertEqual(result["chapter_count"], 3)
            self.assertEqual(result["scene_count"], 6)
            self.assertEqual(result["outline"]["chapters"][0]["scenes"][0]["narrator_setup"], "Narrator sets the scene.")
            self.assertEqual(result["proposed_character_count"], 1)
            self.assertEqual(result["proposed_character_profiles"][0]["script_label"], "Captain Jam")
            self.assertEqual(result["proposed_character_profiles"][0]["voice_filename"], "Dave.wav")
            self.assertEqual(result["proposed_character_profiles"][0]["example_lines"], ["Nobody salute the printer until it salutes back."])
            self.assertEqual(result["outline"]["proposed_character_profiles"][0]["comedy_function"], "overconfident leader whose plans shrink on contact")
            outline_request = next(entry for entry in service.request_log if "/chat/completions" in entry["url"])
            self.assertIn("proposed_character_profiles", outline_request["payload"]["messages"][-1]["content"])
            self.assertIn("AVAILABLE CHARACTER/VOICE SOURCES", outline_request["payload"]["messages"][-1]["content"])

    def test_generate_script_repairs_unsupported_speaker_labels(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "qwen3-8b",
                                "display_name": "Qwen3 8B",
                                "loaded_instances": [{"instance_id": "qwen3-8b", "status": "loaded"}],
                            }
                        ]
                    },
                    "/chat/completions": [
                        {"choices": [{"message": {"content": "Invented: This should be repaired."}}]},
                        {"choices": [{"message": {"content": "Alice: This uses the available voice."}}]},
                    ],
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                    "local_unload_after_request": False,
                }
            )

            result = service.generate_script(
                {
                    "user_prompt": "Write one office joke.",
                    "available_cast": ["Alice", "Bob"],
                    "allow_invented_labels": False,
                }
            )

            self.assertEqual(result["script_text"], "Alice: This uses the available voice.")

    def test_script_canvas_allowed_cast_infers_named_voice_subset_from_prompt(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = ScriptAssistantService(
                settings_path=settings_path,
                secret_key_path=settings_path.with_suffix(".key"),
            )

            payload = {
                "user_prompt": "Use Asmongold, ElonMusk, JoeRogan, JohnnyDepp, Pr.D.Trump, and kajsa. Do not use Picard or LaForge.",
                "available_cast": [
                    "Asmongold",
                    "ElonMusk",
                    "JoeRogan",
                    "JohnnyDepp",
                    "Pr.D.Trump",
                    "kajsa",
                    "JeanLucPicard",
                    "gordeylaforge",
                    "Narrator",
                ],
                "allow_invented_labels": False,
                "always_include_narrator": True,
            }

            self.assertEqual(
                service._get_script_canvas_allowed_cast(payload),
                ["Asmongold", "ElonMusk", "JoeRogan", "JohnnyDepp", "Pr.D.Trump", "kajsa"],
            )

    def test_script_canvas_harness_includes_character_profiles_for_allowed_cast_only(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = ScriptAssistantService(
                settings_path=settings_path,
                secret_key_path=settings_path.with_suffix(".key"),
            )

            harness = service._build_script_canvas_harness(
                {
                    "cast": ["Nova"],
                    "available_cast": ["Nova", "Byron"],
                    "character_profiles": [
                        {
                            "script_label": "Nova",
                            "role_aliases": ["ship commander"],
                            "speaking_style": "calm under pressure, clipped, dry wit",
                            "rhythm": "short bursts with clean pauses",
                            "example_lines": ["Technically, panic is just strategy breathing too fast."],
                            "catchphrases": "says technically before bad news",
                            "avoid_wording": "avoid slangy internet jokes",
                            "comedy_function": "dry straight man",
                            "emotional_range": "calm, then sharply annoyed",
                            "relationship_notes": "protective of the engineer",
                            "scene_role": "mission commander",
                            "best_use": "mission control or narrator",
                        },
                        {
                            "script_label": "Byron",
                            "speaking_style": "should be filtered out",
                        },
                    ],
                }
            )

            self.assertIn("CHARACTER PROFILE RULES", harness)
            self.assertIn("- Nova", harness)
            self.assertIn("role aliases: ship commander", harness)
            self.assertIn("example lines:", harness)
            self.assertIn("Technically, panic is just strategy breathing too fast.", harness)
            self.assertIn("wording habits: says technically before bad news", harness)
            self.assertIn("avoid wording: avoid slangy internet jokes", harness)
            self.assertIn("comedy function: dry straight man", harness)
            self.assertIn("emotional range: calm, then sharply annoyed", harness)
            self.assertIn("relationship notes: protective of the engineer", harness)
            self.assertIn("scene role: mission commander", harness)
            self.assertIn("role notes: mission control or narrator", harness)
            self.assertNotIn("TTS limits", harness)
            self.assertNotIn("blocked use", harness)
            self.assertNotIn("Byron", harness)

    def test_generate_script_repairs_line_count_overshoot_against_episode_budget(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            first_reply = "\n".join(f"Host: Too many line {index}." for index in range(1, 15))
            repaired_reply = "\n".join(f"Host: Clean line {index}." for index in range(1, 11))
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "qwen3-8b",
                                "display_name": "Qwen3 8B",
                                "loaded_instances": [{"instance_id": "qwen3-8b", "status": "loaded"}],
                            }
                        ]
                    },
                    "/chat/completions": [
                        {"choices": [{"message": {"content": first_reply}}]},
                        {"choices": [{"message": {"content": repaired_reply}}]},
                    ],
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                    "local_unload_after_request": False,
                }
            )

            result = service.generate_script(
                {
                    "user_prompt": "Write 18-24 lines total for this funny episode.",
                    "available_cast": ["Host"],
                    "allow_invented_labels": False,
                    "story_outline": (
                        "Chapter 1: Setup\n"
                        "  - 1. Scene One | summary: the launch fails | not drafted\n"
                        "  - 2. Scene Two | summary: the fix fails louder | not drafted"
                    ),
                }
            )
            chat_requests = [entry for entry in service.request_log if "/chat/completions" in entry["url"]]

            self.assertEqual(result["line_count"], 10)
            self.assertEqual(len(chat_requests), 2)
            self.assertIn("Write 9 to 12 production lines", chat_requests[0]["payload"]["messages"][-1]["content"])

    def test_script_canvas_line_budget_can_be_derived_from_duration(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = ScriptAssistantService(
                settings_path=settings_path,
                secret_key_path=settings_path.with_suffix(".key"),
            )

            budget = service._infer_script_canvas_line_budget(
                {
                    "user_prompt": "Make a 40 second episode.",
                    "story_outline": (
                        "Chapter 1: Setup\n"
                        "  - 1. Scene One | summary: open | not drafted\n"
                        "  - 2. Scene Two | summary: payoff | not drafted"
                    ),
                }
            )

            self.assertEqual(budget["source_scope"], "episode")
            self.assertEqual(budget["scene_count"], 2)
            self.assertEqual(budget["max"], 9)
            self.assertTrue(budget["derived_from_duration"])

    def test_generate_script_repairs_prompt_blocked_speaker_labels(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "qwen3-8b",
                                "display_name": "Qwen3 8B",
                                "loaded_instances": [{"instance_id": "qwen3-8b", "status": "loaded"}],
                            }
                        ]
                    },
                    "/chat/completions": [
                        {"choices": [{"message": {"content": "JeanLucPicard: This should not survive."}}]},
                        {"choices": [{"message": {"content": "Asmongold: Fine, I will run the merch desk."}}]},
                    ],
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                    "local_unload_after_request": False,
                }
            )

            result = service.generate_script(
                {
                    "user_prompt": "Write one sitcom beat. Do not use Picard or LaForge.",
                    "available_cast": ["Asmongold", "JeanLucPicard", "gordeylaforge"],
                    "allow_invented_labels": False,
                }
            )

            self.assertEqual(result["script_text"], "Asmongold: Fine, I will run the merch desk.")

    def test_generate_outline_repairs_prompt_blocked_name_mentions(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            bad_outline = {
                "title": "Brand Panic",
                "chapters": [
                    {
                        "title": "Chapter 1",
                        "summary": "Picard tries to fix the launch plan.",
                        "scenes": [
                            {
                                "title": "Scene 1",
                                "summary": "Picard introduces the merch disaster.",
                                "narrator_setup": "Picard points at a broken neon sign.",
                                "target_length": "60 seconds",
                            }
                        ],
                    }
                ],
            }
            good_outline = {
                "title": "Brand Panic",
                "chapters": [
                    {
                        "title": "Chapter 1",
                        "summary": "The team tries to fix the launch plan.",
                        "scenes": [
                            {
                                "title": "Scene 1",
                                "summary": "The narrator introduces the merch disaster.",
                                "narrator_setup": "A narrator points at a broken neon sign.",
                                "target_length": "60 seconds",
                            }
                        ],
                    }
                ],
            }
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "qwen3-8b",
                                "display_name": "Qwen3 8B",
                                "loaded_instances": [{"instance_id": "qwen3-8b", "status": "loaded"}],
                            }
                        ]
                    },
                    "/chat/completions": [
                        {"choices": [{"message": {"content": json.dumps(bad_outline)}}]},
                        {"choices": [{"message": {"content": json.dumps(good_outline)}}]},
                    ],
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                    "local_unload_after_request": False,
                }
            )

            result = service.generate_outline(
                {
                    "user_prompt": "Plan a sitcom with 1 chapter and 1 scene. Don't use Picard.",
                    "available_cast": ["Asmongold", "JeanLucPicard"],
                    "narrator_scene_setter": True,
                }
            )

            self.assertEqual(result["outline"]["chapters"][0]["summary"], "The team tries to fix the launch plan.")
            self.assertNotIn("Picard", json.dumps(result["outline"]))

    def test_generate_outline_falls_back_when_provider_never_returns_json(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "qwen3-8b",
                                "display_name": "Qwen3 8B",
                                "loaded_instances": [{"instance_id": "qwen3-8b", "status": "loaded"}],
                            }
                        ]
                    },
                    "/chat/completions": [
                        {"choices": [{"message": {"content": "I cannot provide that as JSON."}}]},
                        {"choices": [{"message": {"content": "Still not JSON."}}]},
                    ],
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                    "local_unload_after_request": False,
                }
            )

            result = service.generate_outline(
                {
                    "user_prompt": "Plan a sitcom with 2 chapters and 2 scenes each. Do not use Picard.",
                    "available_cast": ["Asmongold", "JeanLucPicard"],
                    "narrator_scene_setter": True,
                }
            )

            self.assertEqual(result["chapter_count"], 2)
            self.assertEqual(result["scene_count"], 4)
            self.assertTrue(result["outline_fallback_reason"])
            self.assertNotIn("Picard", json.dumps(result["outline"]))

    def test_outline_requirement_parser_handles_typoed_episode_structure(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "qwen3-8b",
                                "display_name": "Qwen3 8B",
                                "loaded_instances": [{"instance_id": "qwen3-8b", "status": "loaded"}],
                            }
                        ]
                    },
                    "/chat/completions": [
                        {"choices": [{"message": {"content": "not json"}}]},
                        {"choices": [{"message": {"content": "still not json"}}]},
                    ],
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                    "local_unload_after_request": False,
                }
            )

            prompt = "Make a funny 10 min epsode with 2 chates and a rew sceans each chatpter."
            inferred = service._infer_script_canvas_outline_requirements(prompt)
            result = service.generate_outline(
                {
                    "user_prompt": prompt,
                    "available_cast": ["Narrator", "Captain Nova"],
                    "narrator_scene_setter": True,
                }
            )
            outline_request = next(entry for entry in service.request_log if "/chat/completions" in entry["url"])

            self.assertEqual(inferred, {"chapter_count": 2, "scenes_per_chapter": 3})
            self.assertEqual(result["chapter_count"], 2)
            self.assertEqual(result["scene_count"], 6)
            self.assertIn("/no_think", outline_request["payload"]["messages"][0]["content"])
            self.assertIn("exact_chapter_count: 2", outline_request["payload"]["messages"][-1]["content"])
            self.assertIn("exact_scenes_per_chapter: 3", outline_request["payload"]["messages"][-1]["content"])

    def test_generate_script_auto_loads_and_unloads_local_model_after_request(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "qwen3-8b",
                                "display_name": "Qwen3 8B",
                                "loaded_instances": [],
                            }
                        ]
                    },
                    "/api/v1/models/load": {
                        "instance_id": "qwen3-8b",
                        "status": "loaded",
                    },
                    "/api/v1/models/unload": {
                        "instance_id": "qwen3-8b",
                    },
                    "/chat/completions": {
                        "choices": [
                            {
                                "message": {
                                    "content": "Host: We only loaded the writer when needed."
                                }
                            }
                        ]
                    },
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                    "local_auto_load_model": True,
                    "local_unload_after_request": True,
                }
            )

            result = service.generate_script(
                {
                    "user_prompt": "Write one line",
                    "cast": ["Host"],
                }
            )

            self.assertEqual(result["script_text"], "Host: We only loaded the writer when needed.")
            self.assertEqual(
                [entry["url"] for entry in service.request_log],
                [
                    "http://host.docker.internal:1234/api/v1/models",
                    "http://host.docker.internal:1234/api/v1/models/load",
                    "http://host.docker.internal:1234/v1/chat/completions",
                    "http://host.docker.internal:1234/api/v1/models/unload",
                ],
            )
            self.assertTrue(result["local_model_runtime"]["auto_loaded"])
            self.assertTrue(result["local_model_runtime"]["auto_unloaded"])
            self.assertEqual(result["local_model_runtime"]["status"], "auto-unloaded")

    def test_list_local_models_marks_auto_loaded_instances_for_idle_unload(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "qwen3-8b",
                                "display_name": "Qwen3 8B",
                                "loaded_instances": [{"instance_id": "qwen3-8b", "status": "loaded"}],
                            }
                        ]
                    },
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                }
            )
            service._local_model_usage["qwen3-8b"] = {"count": 0, "auto_loaded": True}

            result = service.list_local_models()

            self.assertTrue(result["models"][0]["loaded_instances"][0]["auto_loaded"])

    def test_generate_script_leaves_preloaded_local_model_in_place(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = FakeScriptAssistantService(
                settings_path=settings_path,
                response_map={
                    "/api/v1/models": {
                        "models": [
                            {
                                "type": "llm",
                                "key": "qwen3-8b",
                                "display_name": "Qwen3 8B",
                                "loaded_instances": [{"instance_id": "qwen3-8b", "status": "loaded"}],
                            }
                        ]
                    },
                    "/chat/completions": {
                        "choices": [
                            {
                                "message": {
                                    "content": "Host: This one was already warm."
                                }
                            }
                        ]
                    },
                },
            )
            service.save_settings(
                {
                    "provider_id": "lm-studio-local",
                    "base_url": "http://127.0.0.1:1234/v1",
                    "model": "qwen3-8b",
                    "local_auto_load_model": True,
                    "local_unload_after_request": True,
                }
            )

            result = service.generate_script(
                {
                    "user_prompt": "Write one line",
                    "cast": ["Host"],
                }
            )

            self.assertEqual(result["script_text"], "Host: This one was already warm.")
            self.assertEqual(
                [entry["url"] for entry in service.request_log],
                [
                    "http://host.docker.internal:1234/api/v1/models",
                    "http://host.docker.internal:1234/v1/chat/completions",
                ],
            )
            self.assertFalse(result["local_model_runtime"]["auto_loaded"])
            self.assertFalse(result["local_model_runtime"]["auto_unloaded"])

    def test_script_canvas_audiobook_mode_uses_page_section_language(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = ScriptAssistantService(settings_path=settings_path, secret_key_path=settings_path.with_suffix(".key"))

            request_message = service._build_script_canvas_generate_request_message(
                {
                    "workflow_mode": "audiobook",
                    "use_case": "audiobook",
                    "current_chapter_title": "Chapter 1",
                    "current_scene_title": "Page 2",
                    "user_prompt": "Draft the next page.",
                }
            )
            outline_message = service._build_script_canvas_outline_request_message(
                {
                    "workflow_mode": "audiobook",
                    "user_prompt": "Plan a 20 minute audiobook chapter in pages.",
                }
            )

            self.assertIn("Audiobook Canvas page or section", request_message)
            self.assertIn("- workflow_mode: audiobook", request_message)
            self.assertIn("page or section", outline_message)
            self.assertIn("page-sized sections", outline_message)

    def test_script_canvas_speech_mode_uses_sections_and_beats(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            service = ScriptAssistantService(settings_path=settings_path, secret_key_path=settings_path.with_suffix(".key"))

            harness = service._build_script_canvas_harness(
                {
                    "workflow_mode": "speech",
                    "use_case": "speech",
                    "cast": ["Speaker"],
                    "user_prompt": "Write a keynote speech.",
                }
            )
            outline_message = service._build_script_canvas_outline_request_message(
                {
                    "workflow_mode": "speech",
                    "user_prompt": "Plan a 7 minute speech with 4 beats.",
                }
            )

            self.assertIn("Speech Canvas", harness)
            self.assertIn("speech sections", outline_message)
            self.assertIn("beats", outline_message)

    def test_draft_local_qwen_saved_docker_url_maps_to_native_sidecar_outside_docker(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            settings_path = Path(temp_dir) / "app_settings.json"
            settings_path.write_text(
                json.dumps(
                    {
                        "script_assistant": {
                            "provider_id": "draft-local-qwen",
                            "base_url": "http://script-llm:8030/v1",
                            "model": "qwen3-8b-q4_k_m.gguf",
                        }
                    }
                ),
                encoding="utf-8",
            )
            previous_url = settings.script_llm_service_url
            try:
                settings.script_llm_service_url = "http://127.0.0.1:8030"
                service = FakeScriptAssistantService(
                    settings_path=settings_path,
                    in_docker=False,
                    response_map={
                        "/api/v1/models": {
                            "models": [
                                {
                                    "type": "llm",
                                    "key": "qwen3-8b-q4_k_m.gguf",
                                    "display_name": "Qwen3 8B",
                                }
                            ]
                        }
                    },
                )
                view = service.get_settings()
                self.assertEqual(view["base_url"], "http://127.0.0.1:8030/v1")
                self.assertEqual(
                    service._get_request_base_url(
                        {"provider_id": "draft-local-qwen", "base_url": "http://script-llm:8030/v1"}
                    ),
                    "http://127.0.0.1:8030/v1",
                )
                models = service.list_models()
                self.assertEqual([item["id"] for item in models["models"]], ["qwen3-8b-q4_k_m.gguf"])
                self.assertEqual(models["native_base_url"], "http://127.0.0.1:8030")
                self.assertEqual(service.request_log[-1]["url"], "http://127.0.0.1:8030/api/v1/models")
            finally:
                settings.script_llm_service_url = previous_url


if __name__ == "__main__":
    unittest.main()

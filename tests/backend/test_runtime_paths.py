import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI

from backend.api.core import runtime
from backend.api.routers.conversation import get_conversation_storage_service
from backend.api.routers.timeline import get_timeline_service


class RuntimePathTests(unittest.TestCase):
    def test_resolve_model_dir_defaults_to_repo_shared_checkpoints(self):
        original_model_path = runtime.settings.model_path
        try:
            runtime.settings.model_path = None
            resolved = Path(runtime.resolve_model_dir())
        finally:
            runtime.settings.model_path = original_model_path

        expected = Path(__file__).resolve().parents[2] / "shared" / "models" / "checkpoints"
        self.assertEqual(resolved, expected)

    def test_resolve_model_dir_keeps_absolute_override(self):
        original_model_path = runtime.settings.model_path
        absolute_override = Path(Path.cwd().anchor) / "tmp" / "custom-indextts-models"
        try:
            runtime.settings.model_path = str(absolute_override)
            resolved = runtime.resolve_model_dir()
        finally:
            runtime.settings.model_path = original_model_path

        self.assertEqual(Path(resolved), absolute_override)

    def test_initialize_runtime_keeps_lightweight_conversation_service_after_reset(self):
        app = FastAPI()

        runtime.initialize_app_runtime_state(app)
        conversation_service = app.state.conversation_service

        self.assertIsNotNone(conversation_service)
        self.assertIsNone(conversation_service.conversation_manager)

        runtime.reset_tts_runtime_state(app)

        self.assertIs(app.state.conversation_service, conversation_service)
        self.assertIsNone(app.state.conversation_service.conversation_manager)
        self.assertFalse(app.state.model_loaded)

    def test_get_conversation_storage_service_reuses_lightweight_service(self):
        app = FastAPI()
        runtime.initialize_app_runtime_state(app)

        request = SimpleNamespace(app=app)
        first_service = get_conversation_storage_service(request)
        second_service = get_conversation_storage_service(request)

        self.assertIs(first_service, second_service)
        self.assertFalse(app.state.model_loaded)

    def test_initialize_runtime_keeps_lightweight_timeline_service_after_reset(self):
        app = FastAPI()

        runtime.initialize_app_runtime_state(app)
        timeline_service = app.state.timeline_service

        self.assertIsNotNone(timeline_service)
        self.assertIsNone(timeline_service.tts_service)
        self.assertIs(timeline_service.conversation_service, app.state.conversation_service)

        runtime.reset_tts_runtime_state(app)

        self.assertIsNotNone(app.state.timeline_service)
        self.assertIsNone(app.state.timeline_service.tts_service)
        self.assertIs(app.state.timeline_service.conversation_service, app.state.conversation_service)
        self.assertFalse(app.state.model_loaded)

    def test_get_timeline_service_reuses_lightweight_service_without_model_load(self):
        app = FastAPI()
        runtime.initialize_app_runtime_state(app)

        request = SimpleNamespace(app=app)
        first_service = get_timeline_service(request)
        second_service = get_timeline_service(request)

        self.assertIs(first_service, second_service)
        self.assertIsNone(first_service.tts_service)
        self.assertFalse(app.state.model_loaded)

    def test_script_model_vram_callbacks_release_idle_tts_runtime(self):
        app = FastAPI()
        runtime.initialize_app_runtime_state(app)
        app.state.model_loaded = True
        app.state.tts = object()

        callbacks = app.state.script_assistant_service._vram_pressure_callbacks
        with patch.object(runtime, "release_tts_runtime", return_value=True) as release:
            results = [callback({"free_mb": 128.0}, "before-llm-load") for callback in callbacks]

        release.assert_called_once_with(app, reason="before-llm-load")
        self.assertTrue(any(result.get("status") == "tts-eviction" for result in results))

    def test_vram_pressure_never_releases_tts_during_active_generation(self):
        app = SimpleNamespace(
            state=SimpleNamespace(
                model_loaded=True,
                tts=object(),
                conversation_service=SimpleNamespace(
                    active_generation_counts=lambda: {
                        "running_conversations": 1,
                        "running_regenerations": 0,
                    }
                ),
            )
        )

        with patch.object(runtime, "release_tts_runtime") as release:
            result = runtime._unload_tts_for_vram_pressure(
                app,
                "before-llm-load",
                {"free_mb": 128.0},
            )

        release.assert_not_called()
        self.assertEqual(result["status"], "tts-eviction-blocked")
        self.assertEqual(result["active_generation_count"], 1)


if __name__ == "__main__":
    unittest.main()

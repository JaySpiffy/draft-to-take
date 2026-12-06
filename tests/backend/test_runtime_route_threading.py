import asyncio
import threading
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from backend.api.core import runtime
from backend.api.core.runtime import release_tts_runtime
from backend.api.exceptions import ValidationError
from backend.api.models import ScriptAssistantGenerateRequest
from backend.api.routers.script_assistant import generate_script_canvas_draft


class FakeScriptAssistantService:
    def __init__(self):
        self.thread_id = None

    def generate_script(self, payload):
        self.thread_id = threading.get_ident()
        return {"script": "Narrator: Threadpool check.", "payload": payload}


class FakeConversationService:
    def active_generation_counts(self):
        return {
            "running_conversations": 1,
            "running_regenerations": 0,
        }


class RuntimeRouteThreadingTests(unittest.TestCase):
    def test_script_assistant_generation_runs_service_work_off_event_loop(self):
        service = FakeScriptAssistantService()
        request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(script_assistant_service=service)))
        main_thread_id = threading.get_ident()

        response = asyncio.run(
            generate_script_canvas_draft(
                ScriptAssistantGenerateRequest(user_prompt="Write one line."),
                request,
            )
        )

        self.assertEqual(response.details["script"], "Narrator: Threadpool check.")
        self.assertIsNotNone(service.thread_id)
        self.assertNotEqual(service.thread_id, main_thread_id)

    def test_manual_tts_unload_refuses_active_generation(self):
        app = SimpleNamespace(
            state=SimpleNamespace(
                tts_runtime_lock=threading.Lock(),
                tts=object(),
                model_loaded=True,
                conversation_service=FakeConversationService(),
            )
        )

        with self.assertRaises(ValidationError) as raised:
            release_tts_runtime(app, reason="manual")

        self.assertIn("Cannot unload", raised.exception.message)
        self.assertTrue(app.state.model_loaded)
        self.assertIsNotNone(app.state.tts)

    def test_manual_tts_load_request_runs_in_background_and_reports_state(self):
        loaded = threading.Event()
        app = SimpleNamespace(
            state=SimpleNamespace(
                model_loaded=False,
                tts=None,
                tts_runtime_load_thread=None,
                tts_runtime_load_state={"status": "idle"},
            )
        )

        def fake_load(target_app):
            target_app.state.tts = object()
            target_app.state.model_loaded = True
            target_app.state.tts_loaded_at = "now"
            loaded.set()
            return target_app.state.tts

        with patch.object(runtime, "ensure_tts_runtime", fake_load):
            state = runtime.request_tts_runtime_load(app)
            self.assertIn(state["status"], {"loading", "loaded"})
            self.assertTrue(loaded.wait(timeout=2.0))
            app.state.tts_runtime_load_thread.join(timeout=2.0)

        snapshot = runtime.get_tts_runtime_snapshot(app)
        self.assertTrue(snapshot["model_loaded"])
        self.assertEqual(snapshot["load"]["status"], "loaded")


if __name__ == "__main__":
    unittest.main()

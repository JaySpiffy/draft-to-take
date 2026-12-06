import asyncio
import importlib.util
import os
import signal
import tempfile
import threading
import unittest
from pathlib import Path


def load_sidecar_module(temp_dir: str):
    previous_model_root = os.environ.get("SCRIPT_LLM_MODEL_ROOT")
    module_path = Path(__file__).resolve().parents[2] / "docker" / "script_llm_service.py"
    spec = importlib.util.spec_from_file_location("script_llm_service_under_test", module_path)
    module = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    try:
        os.environ["SCRIPT_LLM_MODEL_ROOT"] = temp_dir
        spec.loader.exec_module(module)
    finally:
        if previous_model_root is None:
            os.environ.pop("SCRIPT_LLM_MODEL_ROOT", None)
        else:
            os.environ["SCRIPT_LLM_MODEL_ROOT"] = previous_model_root
    return module


class FakeProcess:
    def __init__(self) -> None:
        self.pid = 4321
        self.killed = False
        self.waited = False
        self.exited = False

    def poll(self):
        return 0 if self.exited else None

    def wait(self, timeout=None):
        self.waited = True
        self.exited = True
        return 0

    def kill(self):
        self.killed = True
        self.exited = True


class ScriptLlmSidecarRuntimeTests(unittest.TestCase):
    def test_no_think_is_added_only_for_supported_model_families(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            module = load_sidecar_module(temp_dir)
            runtime = module.ManagedLlmRuntime()
            qwen_payload = runtime.apply_default_no_think(
                "/v1/chat/completions",
                {
                    "model": "Qwen3-8B-Q4_K_M.gguf",
                    "messages": [{"role": "system", "content": "Return JSON."}],
                },
            )
            smol_payload = runtime.apply_default_no_think(
                "/v1/chat/completions",
                {
                    "model": "SmolLM3-3B-Q4_K_M.gguf",
                    "messages": [{"role": "user", "content": "Return JSON."}],
                },
            )
            ministral_payload = runtime.apply_default_no_think(
                "/v1/chat/completions",
                {
                    "model": "Ministral-3-14B-Instruct-2512-Q4_K_M.gguf",
                    "messages": [{"role": "system", "content": "Return JSON."}],
                },
            )

            self.assertIn("/no_think", qwen_payload["messages"][0]["content"])
            self.assertEqual(smol_payload["messages"][0]["content"], "/no_think")
            self.assertEqual(ministral_payload["messages"][0]["content"], "Return JSON.")

    def test_model_specific_launch_args_enable_smol_jinja_only(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            module = load_sidecar_module(temp_dir)
            runtime = module.ManagedLlmRuntime()

            self.assertEqual(runtime._model_launch_args("SmolLM3-Q4_K_M.gguf"), ["--jinja"])
            self.assertEqual(runtime._model_launch_args("Qwen3-8B-Q4_K_M.gguf"), [])
            self.assertEqual(
                runtime._model_launch_args("Ministral-3-14B-Instruct-2512-Q4_K_M.gguf"),
                [],
            )

    def test_failed_load_terminates_process_and_clears_loaded_state(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            module = load_sidecar_module(temp_dir)
            model_path = Path(temp_dir) / "qwen.gguf"
            model_path.write_bytes(b"fake model")
            runtime = module.ManagedLlmRuntime()
            fake_process = FakeProcess()
            signals = []

            original_popen = module.subprocess.Popen
            original_killpg = module.os.killpg
            try:
                module.subprocess.Popen = lambda *args, **kwargs: fake_process

                def fake_killpg(pid, sig):
                    signals.append((pid, sig))

                module.os.killpg = fake_killpg
                runtime._find_llama_server = lambda: "llama-server"
                runtime._wait_until_ready = lambda: (_ for _ in ()).throw(
                    module.HTTPException(status_code=504, detail="load timeout")
                )

                with self.assertRaises(module.HTTPException):
                    runtime.load("qwen.gguf")

                self.assertIn((fake_process.pid, signal.SIGTERM), signals)
                self.assertTrue(fake_process.waited)
                self.assertIsNone(runtime.process)
                self.assertEqual(runtime.active_model_id, "")
                self.assertIsNone(runtime.active_model_path)
                self.assertEqual(runtime.instance_id, "")
                self.assertEqual(runtime.load_config, {})
            finally:
                module.subprocess.Popen = original_popen
                module.os.killpg = original_killpg

    def test_unload_returns_busy_instead_of_killing_active_request(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            module = load_sidecar_module(temp_dir)
            runtime = module.ManagedLlmRuntime()
            fake_process = FakeProcess()
            signals = []

            original_killpg = module.os.killpg
            try:
                module.os.killpg = lambda pid, sig: signals.append((pid, sig))
                runtime.process = fake_process
                runtime.active_model_id = "qwen.gguf"
                runtime.instance_id = "qwen.gguf"
                runtime.active_request_count = 1

                result = runtime.unload()

                self.assertEqual(result["status"], "busy")
                self.assertEqual(result["active_requests"], 1)
                self.assertEqual(signals, [])
                self.assertIs(runtime.process, fake_process)
                self.assertEqual(runtime.active_model_id, "qwen.gguf")
            finally:
                module.os.killpg = original_killpg

    def test_load_refuses_to_switch_models_while_request_is_active(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            module = load_sidecar_module(temp_dir)
            model_path = Path(temp_dir) / "other.gguf"
            model_path.write_bytes(b"fake model")
            runtime = module.ManagedLlmRuntime()
            runtime.process = FakeProcess()
            runtime.active_model_id = "current.gguf"
            runtime.instance_id = "current.gguf"
            runtime.active_request_count = 1

            with self.assertRaises(module.HTTPException) as raised:
                runtime.load("other.gguf")

            self.assertEqual(raised.exception.status_code, 409)
            self.assertEqual(runtime.active_model_id, "current.gguf")

    def test_chat_completion_proxy_runs_off_event_loop(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            module = load_sidecar_module(temp_dir)
            main_thread_id = threading.get_ident()
            proxy_thread_ids = []
            original_proxy = module.runtime.proxy_json

            class FakeRequest:
                async def json(self):
                    return {"model": "qwen.gguf", "messages": [{"role": "user", "content": "hi"}]}

            def fake_proxy(suffix, payload):
                proxy_thread_ids.append(threading.get_ident())
                return module.Response(content=b"{}", status_code=200, media_type="application/json")

            try:
                module.runtime.proxy_json = fake_proxy
                response = asyncio.run(module.chat_completions(FakeRequest()))
            finally:
                module.runtime.proxy_json = original_proxy

            self.assertEqual(response.status_code, 200)
            self.assertEqual(len(proxy_thread_ids), 1)
            self.assertNotEqual(proxy_thread_ids[0], main_thread_id)


if __name__ == "__main__":
    unittest.main()

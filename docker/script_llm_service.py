"""Draft to Take managed local LLM sidecar.

This wrapper keeps llama.cpp behind an OpenAI-compatible endpoint while adding
small load/unload endpoints that the main app can call when coordinating VRAM.
"""

from __future__ import annotations

import asyncio
import json
import os
import shlex
import shutil
import signal
import subprocess
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib import error as urllib_error
from urllib import request as urllib_request

from fastapi import FastAPI, HTTPException, Request, Response
from pydantic import BaseModel
import uvicorn


HOST = os.getenv("SCRIPT_LLM_HOST", "0.0.0.0")
PORT = int(os.getenv("SCRIPT_LLM_PORT", "8030"))
INNER_HOST = "127.0.0.1"
INNER_PORT = int(os.getenv("SCRIPT_LLM_INNER_PORT", "8031"))
MODEL_ROOT = Path(os.getenv("SCRIPT_LLM_MODEL_ROOT", "/app/shared/models/llm")).resolve()
DEFAULT_MODEL = os.getenv("SCRIPT_LLM_DEFAULT_MODEL", "").strip()
AUTO_LOAD = os.getenv("SCRIPT_LLM_AUTO_LOAD", "true").strip().lower() not in {"0", "false", "no", "off"}
AUTO_DOWNLOAD = os.getenv("SCRIPT_LLM_AUTO_DOWNLOAD", "true").strip().lower() not in {"0", "false", "no", "off"}
DEFAULT_MODEL_REPO_ID = os.getenv("SCRIPT_LLM_MODEL_REPO_ID", "Qwen/Qwen3-8B-GGUF").strip()
DEFAULT_MODEL_REVISION = os.getenv(
    "SCRIPT_LLM_MODEL_REVISION", "7c41481f57cb95916b40956ab2f0b139b296d974"
).strip()
DEFAULT_MODEL_FILENAME = os.getenv("SCRIPT_LLM_MODEL_FILENAME", "Qwen3-8B-Q4_K_M.gguf").strip()
LOAD_TIMEOUT_SECONDS = float(os.getenv("SCRIPT_LLM_LOAD_TIMEOUT_SECONDS", "300"))
REQUEST_TIMEOUT_SECONDS = float(os.getenv("SCRIPT_LLM_REQUEST_TIMEOUT_SECONDS", "180"))
CTX_SIZE = int(os.getenv("SCRIPT_LLM_CTX_SIZE", "10000"))
GPU_LAYERS = os.getenv("SCRIPT_LLM_GPU_LAYERS", "-1").strip()
PARALLEL = os.getenv("SCRIPT_LLM_PARALLEL", "1").strip()
EXTRA_ARGS = os.getenv("SCRIPT_LLM_EXTRA_ARGS", "").strip()
DISABLE_THINKING = os.getenv("SCRIPT_LLM_DISABLE_THINKING", "true").strip().lower() not in {"0", "false", "no", "off"}


class LoadModelRequest(BaseModel):
    model: str = ""
    echo_load_config: bool = False
    load_config: Dict[str, Any] = {}


class UnloadModelRequest(BaseModel):
    instance_id: str = ""


class ManagedLlmRuntime:
    def __init__(self) -> None:
        self.lock = threading.RLock()
        self.process: Optional[subprocess.Popen] = None
        self.active_model_id = ""
        self.active_model_path: Optional[Path] = None
        self.instance_id = ""
        self.load_config: Dict[str, Any] = {}
        self.active_request_count = 0
        self.download_lock = threading.Lock()
        self.download_thread: Optional[threading.Thread] = None
        self.download_state: Dict[str, Any] = {
            "status": "idle",
            "auto_download": AUTO_DOWNLOAD,
            "repo_id": DEFAULT_MODEL_REPO_ID,
            "revision": DEFAULT_MODEL_REVISION,
            "filename": DEFAULT_MODEL_FILENAME,
        }
        MODEL_ROOT.mkdir(parents=True, exist_ok=True)

    def _find_llama_server(self) -> str:
        configured = os.getenv("SCRIPT_LLM_SERVER_BIN", "").strip()
        candidates = [
            configured,
            shutil.which("llama-server") or "",
            "/usr/local/bin/llama-server",
            "/app/llama-server",
            "/llama-server",
        ]
        for candidate in candidates:
            if candidate and Path(candidate).exists():
                return candidate
        if configured:
            return configured
        return "llama-server"

    def _scan_model_files(self) -> List[Path]:
        return sorted(
            (path for path in MODEL_ROOT.rglob("*.gguf") if path.is_file()),
            key=lambda item: item.name.lower(),
        )

    def maybe_start_background_download(self) -> None:
        if self._scan_model_files():
            if self.download_state.get("status") == "idle":
                self.download_state = {
                    "status": "complete",
                    "auto_download": AUTO_DOWNLOAD,
                    "repo_id": DEFAULT_MODEL_REPO_ID,
                    "revision": DEFAULT_MODEL_REVISION,
                    "filename": DEFAULT_MODEL_FILENAME,
                    "detail": "A GGUF model is already present.",
                }
            return
        if not AUTO_DOWNLOAD:
            return
        if not DEFAULT_MODEL_REPO_ID or not DEFAULT_MODEL_FILENAME:
            self.download_state = {
                "status": "skipped",
                "auto_download": AUTO_DOWNLOAD,
                "detail": "SCRIPT_LLM_MODEL_REPO_ID or SCRIPT_LLM_MODEL_FILENAME is empty.",
                "repo_id": DEFAULT_MODEL_REPO_ID,
                "revision": DEFAULT_MODEL_REVISION,
                "filename": DEFAULT_MODEL_FILENAME,
            }
            return
        thread = self.download_thread
        if thread and thread.is_alive():
            return
        self.download_thread = threading.Thread(target=self.download_default_model, name="script-llm-download", daemon=True)
        self.download_thread.start()

    def download_default_model(self) -> None:
        with self.download_lock:
            if self._scan_model_files():
                self.download_state = {
                    "status": "complete",
                    "auto_download": AUTO_DOWNLOAD,
                    "repo_id": DEFAULT_MODEL_REPO_ID,
                    "filename": DEFAULT_MODEL_FILENAME,
                    "detail": "A GGUF model is already present.",
                }
                return
            try:
                from huggingface_hub import hf_hub_download
            except Exception as exc:
                self.download_state = {
                    "status": "error",
                    "auto_download": AUTO_DOWNLOAD,
                    "repo_id": DEFAULT_MODEL_REPO_ID,
                    "filename": DEFAULT_MODEL_FILENAME,
                    "detail": f"huggingface_hub is unavailable: {exc}",
                }
                return

            started_at = time.time()
            self.download_state = {
                "status": "downloading",
                "auto_download": AUTO_DOWNLOAD,
                "repo_id": DEFAULT_MODEL_REPO_ID,
                "filename": DEFAULT_MODEL_FILENAME,
                "started_at": started_at,
            }
            token = os.getenv("HF_TOKEN") or os.getenv("HUGGING_FACE_HUB_TOKEN")
            try:
                MODEL_ROOT.mkdir(parents=True, exist_ok=True)
                local_path = hf_hub_download(
                    repo_id=DEFAULT_MODEL_REPO_ID,
                    revision=DEFAULT_MODEL_REVISION or None,
                    filename=DEFAULT_MODEL_FILENAME,
                    local_dir=str(MODEL_ROOT),
                    token=token,
                )
                self.download_state = {
                    "status": "complete",
                    "auto_download": AUTO_DOWNLOAD,
                    "repo_id": DEFAULT_MODEL_REPO_ID,
                    "filename": DEFAULT_MODEL_FILENAME,
                    "path": local_path,
                    "started_at": started_at,
                    "completed_at": time.time(),
                }
            except Exception as exc:
                self.download_state = {
                    "status": "error",
                    "auto_download": AUTO_DOWNLOAD,
                    "repo_id": DEFAULT_MODEL_REPO_ID,
                    "filename": DEFAULT_MODEL_FILENAME,
                    "started_at": started_at,
                    "completed_at": time.time(),
                    "detail": str(exc),
                }

    def ensure_default_model_available(self) -> None:
        if self._scan_model_files():
            return
        if not AUTO_DOWNLOAD:
            return
        self.maybe_start_background_download()
        thread = self.download_thread
        if thread and thread.is_alive():
            thread.join()

    def _model_id_for_path(self, path: Path) -> str:
        return path.resolve().relative_to(MODEL_ROOT).as_posix()

    def list_model_entries(self) -> List[Dict[str, Any]]:
        entries: List[Dict[str, Any]] = []
        active_model = self.active_model_id if self.is_loaded() else ""
        for path in self._scan_model_files():
            model_id = self._model_id_for_path(path)
            loaded_instances = []
            if model_id == active_model:
                loaded_instances.append(
                    {
                        "instance_id": self.instance_id or model_id,
                        "status": "loaded",
                        "load_config": dict(self.load_config),
                    }
                )
            entries.append(
                {
                    "type": "llm",
                    "key": model_id,
                    "display_name": path.stem,
                    "publisher": "local",
                    "architecture": "gguf",
                    "quantization": {"name": self._infer_quantization(path.name)},
                    "params_string": self._infer_params_string(path.name),
                    "size_bytes": path.stat().st_size,
                    "max_context_length": None,
                    "format": "gguf",
                    "capabilities": {"chat": True, "emotion_detection": True},
                    "loaded_instances": loaded_instances,
                }
            )
        return entries

    def _infer_quantization(self, filename: str) -> Optional[str]:
        lowered = filename.lower()
        for token in ("q2_k", "q3_k_s", "q3_k_m", "q3_k_l", "q4_0", "q4_k_s", "q4_k_m", "q5_0", "q5_k_m", "q6_k", "q8_0"):
            if token in lowered:
                return token.upper()
        return None

    def _infer_params_string(self, filename: str) -> Optional[str]:
        lowered = filename.lower()
        for token in ("0.6b", "1.7b", "4b", "7b", "8b", "14b", "32b"):
            if token in lowered:
                return token.upper()
        return None

    def _model_launch_args(self, model_id: str) -> List[str]:
        """Return only launch flags required by the selected model family."""
        normalized = str(model_id or "").replace("\\", "/").lower()
        if "smollm3" in normalized:
            # SmolLM3's official GGUF card requires the Jinja chat template for
            # its thinking/non-thinking controls. Other model families keep
            # their native llama.cpp template path.
            return ["--jinja"]
        return []

    def resolve_model_path(self, model_id: str = "") -> Path:
        requested = str(model_id or DEFAULT_MODEL or "").strip()
        self.ensure_default_model_available()
        model_files = self._scan_model_files()
        if not model_files:
            download_status = self.download_state.get("status")
            if AUTO_DOWNLOAD and download_status == "error":
                raise HTTPException(
                    status_code=503,
                    detail=f"Failed to auto-download the default Qwen GGUF from {DEFAULT_MODEL_REPO_ID}: {self.download_state.get('detail')}",
                )
            raise HTTPException(
                status_code=404,
                detail=f"No GGUF script models found in {MODEL_ROOT}. Put Qwen GGUF files there first or enable SCRIPT_LLM_AUTO_DOWNLOAD.",
            )
        if not requested:
            return model_files[0]

        normalized = requested.replace("\\", "/").strip("/")
        for path in model_files:
            relative = self._model_id_for_path(path)
            candidates = {relative, path.name, path.stem}
            if normalized in candidates or normalized.lower() in {candidate.lower() for candidate in candidates}:
                return path
        raise HTTPException(status_code=404, detail=f"Script model not found in {MODEL_ROOT}: {requested}")

    def is_loaded(self) -> bool:
        process = self.process
        return bool(process and process.poll() is None)

    def _inner_url(self, suffix: str) -> str:
        return f"http://{INNER_HOST}:{INNER_PORT}{suffix}"

    def _request_inner(self, method: str, suffix: str, payload: Optional[Dict[str, Any]] = None, timeout: float = REQUEST_TIMEOUT_SECONDS) -> tuple[int, bytes, str]:
        body = None if payload is None else json.dumps(payload).encode("utf-8")
        request = urllib_request.Request(
            self._inner_url(suffix),
            data=body,
            method=method,
            headers={"Content-Type": "application/json", "Accept": "application/json"},
        )
        try:
            with urllib_request.urlopen(request, timeout=timeout) as response:
                return response.status, response.read(), response.headers.get("content-type", "application/json")
        except urllib_error.HTTPError as exc:
            return exc.code, exc.read(), exc.headers.get("content-type", "application/json")
        except urllib_error.URLError as exc:
            raise HTTPException(status_code=503, detail=f"llama-server is not ready: {exc.reason}") from exc

    def _content_text(self, content: Any) -> str:
        if isinstance(content, str):
            return content
        if isinstance(content, list):
            chunks: List[str] = []
            for part in content:
                if isinstance(part, dict):
                    text = part.get("text")
                    if isinstance(text, str):
                        chunks.append(text)
            return "\n".join(chunks)
        return ""

    def _has_thinking_directive(self, text: str) -> bool:
        lowered = text.lower()
        return "/no_think" in lowered or "/think" in lowered

    def _append_text_to_message(self, message: Dict[str, Any], text: str) -> Dict[str, Any]:
        updated = dict(message)
        content = updated.get("content")
        if isinstance(content, str):
            updated["content"] = f"{content.rstrip()}\n{text}"
        elif isinstance(content, list):
            updated["content"] = [*content, {"type": "text", "text": text}]
        else:
            updated["content"] = text
        return updated

    def apply_default_no_think(self, suffix: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Disable reasoning only for model families that implement this directive."""
        if not DISABLE_THINKING:
            return payload

        model_id = str(payload.get("model") or self.active_model_id or "").replace("\\", "/").lower()
        if not any(family in model_id for family in ("qwen3", "smollm3")):
            return payload

        updated = dict(payload)
        if suffix == "/v1/chat/completions":
            messages = updated.get("messages")
            if not isinstance(messages, list):
                return updated
            copied_messages = [dict(message) if isinstance(message, dict) else message for message in messages]
            if any(
                isinstance(message, dict) and self._has_thinking_directive(self._content_text(message.get("content")))
                for message in copied_messages
            ):
                return updated
            for index, message in enumerate(copied_messages):
                if isinstance(message, dict) and str(message.get("role") or "").lower() == "system":
                    copied_messages[index] = self._append_text_to_message(message, "/no_think")
                    updated["messages"] = copied_messages
                    return updated
            updated["messages"] = [{"role": "system", "content": "/no_think"}, *copied_messages]
            return updated

        if suffix == "/v1/completions":
            prompt = updated.get("prompt")
            if isinstance(prompt, str) and not self._has_thinking_directive(prompt):
                updated["prompt"] = f"/no_think\n{prompt}"
            elif isinstance(prompt, list):
                updated["prompt"] = [
                    f"/no_think\n{item}" if isinstance(item, str) and not self._has_thinking_directive(item) else item
                    for item in prompt
                ]
        return updated

    def _wait_until_ready(self) -> None:
        started = time.monotonic()
        last_error = ""
        while time.monotonic() - started < LOAD_TIMEOUT_SECONDS:
            if not self.is_loaded():
                raise HTTPException(status_code=500, detail="llama-server exited while loading the model.")
            try:
                status, _, _ = self._request_inner("GET", "/health", timeout=3)
                if status < 500:
                    return
            except Exception as exc:
                last_error = str(exc)
            time.sleep(1.0)
        raise HTTPException(status_code=504, detail=f"Timed out waiting for llama-server to load. {last_error}".strip())

    def _terminate_process(self, process: Optional[subprocess.Popen]) -> None:
        if not process or process.poll() is not None:
            return
        try:
            os.killpg(process.pid, signal.SIGTERM)
            process.wait(timeout=20)
        except Exception:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except Exception:
                process.kill()
            process.wait(timeout=10)

    def _clear_loaded_state(self) -> None:
        self.process = None
        self.active_model_id = ""
        self.active_model_path = None
        self.instance_id = ""
        self.load_config = {}

    def load(self, model_id: str = "", load_config: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        with self.lock:
            model_path = self.resolve_model_path(model_id)
            resolved_model_id = self._model_id_for_path(model_path)
            if self.is_loaded() and self.active_model_id == resolved_model_id:
                return self._loaded_response(status="already-loaded")
            if self.is_loaded():
                unload_result = self.unload()
                if unload_result.get("status") == "busy":
                    raise HTTPException(
                        status_code=409,
                        detail="Cannot switch script model while a request is still running.",
                    )

            requested_context = int((load_config or {}).get("context_length") or CTX_SIZE)
            cmd = [
                self._find_llama_server(),
                "-m",
                str(model_path),
                "--host",
                INNER_HOST,
                "--port",
                str(INNER_PORT),
                "-c",
                str(max(1024, requested_context)),
            ]
            if GPU_LAYERS:
                cmd.extend(["-ngl", GPU_LAYERS])
            if PARALLEL:
                cmd.extend(["-np", PARALLEL])
            cmd.extend(self._model_launch_args(resolved_model_id))
            if EXTRA_ARGS:
                cmd.extend(shlex.split(EXTRA_ARGS))

            self.active_model_id = resolved_model_id
            self.active_model_path = model_path
            self.instance_id = resolved_model_id
            self.load_config = {"context_length": requested_context, "gpu_layers": GPU_LAYERS, "parallel": PARALLEL}
            process: Optional[subprocess.Popen] = None
            try:
                process = subprocess.Popen(cmd, start_new_session=True)
                self.process = process
                self._wait_until_ready()
            except Exception:
                self._terminate_process(process)
                self._clear_loaded_state()
                raise
            return self._loaded_response(status="loaded")

    def unload(self) -> Dict[str, Any]:
        with self.lock:
            process = self.process
            instance_id = self.instance_id or self.active_model_id
            if self.active_request_count > 0:
                return {
                    "instance_id": instance_id,
                    "status": "busy",
                    "active_requests": self.active_request_count,
                }
            self._terminate_process(process)
            self._clear_loaded_state()
            return {"instance_id": instance_id, "status": "unloaded"}

    def _loaded_response(self, status: str) -> Dict[str, Any]:
        return {
            "model": self.active_model_id,
            "instance_id": self.instance_id or self.active_model_id,
            "status": status,
            "load_config": dict(self.load_config),
            "active_requests": self.active_request_count,
        }

    def ensure_loaded_for_payload(self, payload: Dict[str, Any]) -> None:
        model_id = str(payload.get("model") or self.active_model_id or DEFAULT_MODEL or "").strip()
        if self.is_loaded() and (not model_id or model_id == self.active_model_id):
            return
        if not AUTO_LOAD:
            raise HTTPException(status_code=409, detail="No script model is loaded and SCRIPT_LLM_AUTO_LOAD is disabled.")
        self.load(model_id=model_id, load_config={"context_length": CTX_SIZE})

    def proxy_json(self, suffix: str, payload: Dict[str, Any]) -> Response:
        with self.lock:
            self.ensure_loaded_for_payload(payload)
            payload = self.apply_default_no_think(suffix, payload)
            payload["model"] = self.active_model_id
            self.active_request_count += 1
        try:
            status, body, content_type = self._request_inner("POST", suffix, payload=payload)
        finally:
            with self.lock:
                self.active_request_count = max(0, self.active_request_count - 1)
        return Response(content=body, status_code=status, media_type=content_type)


runtime = ManagedLlmRuntime()
app = FastAPI(title="Draft to Take Script LLM Sidecar")


@app.get("/health")
def health() -> Dict[str, Any]:
    runtime.maybe_start_background_download()
    return {
        "status": "ok",
        "model_loaded": runtime.is_loaded(),
        "active_model": runtime.active_model_id,
        "active_requests": runtime.active_request_count,
        "model_root": str(MODEL_ROOT),
        "model_count": len(runtime.list_model_entries()),
        "auto_load": AUTO_LOAD,
        "download": dict(runtime.download_state),
    }


@app.get("/api/v1/models")
def managed_models() -> Dict[str, Any]:
    runtime.maybe_start_background_download()
    return {"models": runtime.list_model_entries()}


@app.post("/api/v1/models/load")
def load_model(request: LoadModelRequest) -> Dict[str, Any]:
    return runtime.load(model_id=request.model, load_config=request.load_config)


@app.post("/api/v1/models/unload")
def unload_model(request: UnloadModelRequest) -> Dict[str, Any]:
    return runtime.unload()


@app.get("/v1/models")
def openai_models() -> Dict[str, Any]:
    entries = runtime.list_model_entries()
    return {
        "object": "list",
        "data": [
            {
                "id": entry["key"],
                "object": "model",
                "created": 0,
                "owned_by": "draft-to-take",
            }
            for entry in entries
        ],
    }


@app.post("/v1/chat/completions")
async def chat_completions(request: Request) -> Response:
    payload = await request.json()
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Expected JSON object payload.")
    return await asyncio.to_thread(runtime.proxy_json, "/v1/chat/completions", payload)


@app.post("/v1/completions")
async def completions(request: Request) -> Response:
    payload = await request.json()
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Expected JSON object payload.")
    return await asyncio.to_thread(runtime.proxy_json, "/v1/completions", payload)


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT)

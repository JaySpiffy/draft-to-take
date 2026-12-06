"""
Draft to Take FastAPI backend.

Runs the local API layer for the Docker-first Draft to Take application.
"""

import os
import sys
import argparse
from pathlib import Path
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse
import uvicorn
import logging

# Configure request logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Add the project root to Python path for imports
project_root = Path(__file__).parent.parent
sys.path.insert(0, str(project_root))

# Import API routers
from backend.api.routers import (
    speakers,
    speakers_tools,
    conversation,
    conversation_results,
    audio_process,
    audio_tools,
    files,
    frontend,
    timeline,
    emotion_timeline,
    emotion_detection,
    runtime,
    script_assistant,
    characters,
    sfx,
    asset_library,
    pronunciations,
    providers,
    transcription,
    visuals,
)

# Import configuration and utilities
from backend.api.config import settings
from backend.api.core.runtime import ensure_tts_runtime, get_tts_runtime_snapshot, initialize_app_runtime_state, release_tts_runtime
from backend.api.exceptions import IndexTTSException
from backend.api.models import HealthResponse


def resolve_model_dir() -> str:
    """Resolve the model directory relative to the project root."""
    model_dir = Path(settings.model_path) if settings.model_path else project_root / "shared" / "models" / "checkpoints"

    if not model_dir.is_absolute():
        model_dir = (project_root / model_dir).resolve()

    return str(model_dir)


def build_runtime_args(verbose: bool = False):
    """Build the runtime arguments used to initialize the TTS model."""

    class RuntimeArgs:
        def __init__(self):
            self.verbose = verbose
            self.model_dir = resolve_model_dir()
            self.device = settings.resolve_device()
            self.fp16 = settings.resolve_fp16(self.device)
            self.deepspeed = settings.use_deepspeed
            self.cuda_kernel = settings.use_cuda_kernel

    return RuntimeArgs()


def get_requested_device_label() -> str:
    """Return the configured device label shown in health/status responses."""
    return settings.resolve_device() or "auto"


def get_runtime_device(app: FastAPI) -> str | None:
    """Return the actual loaded runtime device when available."""
    tts = getattr(app.state, "tts", None)
    device = getattr(tts, "device", None)
    if device is None:
        return None
    return str(device)


def is_deepspeed_enabled(app: FastAPI) -> bool:
    """Return whether the active runtime is using DeepSpeed acceleration."""
    tts = getattr(app.state, "tts", None)
    return bool(getattr(tts, "use_deepspeed", False))


def is_gpu_device(device: str | None) -> bool:
    """Return whether the resolved runtime device is an accelerator."""
    if not device:
        return False

    normalized = device.strip().lower()
    return normalized.startswith("cuda") or normalized == "xpu" or normalized == "mps"


@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Application lifespan manager.
    Handles startup and shutdown events.
    """
    # Startup
    print("ðŸš€ Starting Draft to Take FastAPI backend...")

    initialize_app_runtime_state(app)
    print("âœ… Base services initialized successfully")
    if settings.tts_load_on_startup:
        ensure_tts_runtime(app)
        print("âœ… TTS runtime loaded on startup")
    else:
        print("ðŸ’¤ TTS runtime is idle and will load on first use")
    
    yield
    
    # Shutdown
    print("ðŸ›‘ Shutting down Draft to Take FastAPI backend...")
    release_tts_runtime(app, reason="shutdown")


# Create FastAPI application
app = FastAPI(
    title="Draft to Take API",
    description="Local API for Draft to Take, built on top of the official IndexTTS2 models.",
    version="2.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan
)

# Configure CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Request logging middleware
@app.middleware("http")
async def log_requests(request: Request, call_next):
    """Log all incoming requests for debugging."""
    method = request.method
    url = str(request.url)
    
    # Log the request
    logger.info(f"ðŸ” Incoming request: {method} {url}")
    
    # Process the request
    response = await call_next(request)
    
    # Log the response status
    logger.info(f"ðŸ“¤ Response status: {response.status_code} for {method} {url}")
    
    return response


# Exception handlers
@app.exception_handler(IndexTTSException)
async def indextts_exception_handler(request, exc: IndexTTSException):
    """Handle custom IndexTTS exceptions."""
    logger.error(f"âŒ IndexTTS Exception: {exc.error_code} - {exc.message}")
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": exc.error_code,
            "message": exc.message,
            "details": exc.details
        }
    )


@app.exception_handler(Exception)
async def general_exception_handler(request, exc: Exception):
    """Handle general exceptions without leaking request-body secrets."""
    logger.error(f"General Exception on {request.method} {request.url.path}: {type(exc).__name__} - {str(exc)}")

    error_details = {
        "error_type": type(exc).__name__,
        "request_path": request.url.path,
        "request_method": request.method,
    }

    if settings.debug:
        import traceback
        error_details["error_message"] = str(exc)
        error_details["traceback"] = traceback.format_exc()

    return JSONResponse(
        status_code=500,
        content={
            "success": False,
            "error": "INTERNAL_ERROR",
            "message": f"An unexpected error occurred: {type(exc).__name__}",
            "details": error_details
        }
    )


# Health check endpoint
@app.get("/health", response_model=HealthResponse)
@app.get("/api/health", response_model=HealthResponse)
async def health_check():
    """Health check endpoint."""
    runtime_snapshot = get_tts_runtime_snapshot(app)
    return HealthResponse(
        status="healthy",
        version="2.0.0",
        model_loaded=runtime_snapshot["model_loaded"],
        lazy_loading_enabled=runtime_snapshot["lazy_loading_enabled"],
        requested_device=runtime_snapshot["requested_device"],
        runtime_device=runtime_snapshot["runtime_device"],
        using_gpu=runtime_snapshot["using_gpu"],
        gpu_available=runtime_snapshot["gpu_available"],
        using_deepspeed=runtime_snapshot["using_deepspeed"],
    )


# Include API routers
app.include_router(frontend.router, tags=["frontend"])
app.include_router(speakers.router, prefix="/api/speakers", tags=["speakers"])
app.include_router(speakers_tools.router, prefix="/api/speakers-tools", tags=["speakers-tools"])
app.include_router(conversation.router, prefix="/api/conversation", tags=["conversation"])
app.include_router(conversation_results.router, prefix="/api/conversation/results", tags=["conversation-results"])
app.include_router(audio_process.router, prefix="/api/audio-process", tags=["audio-processing"])
app.include_router(audio_tools.router, prefix="/api/audio-tools", tags=["audio-tools"])
app.include_router(files.router, prefix="/api/files", tags=["files"])
app.include_router(timeline.router, prefix="/api/timeline", tags=["timeline"])
app.include_router(emotion_timeline.router, prefix="/api/emotion-timeline", tags=["emotion-timeline"])
app.include_router(emotion_detection.router, prefix="/api/emotion-detection", tags=["emotion-detection"])
app.include_router(runtime.router, prefix="/api/runtime", tags=["runtime"])
app.include_router(script_assistant.router, prefix="/api/script-assistant", tags=["script-assistant"])
app.include_router(characters.router, prefix="/api/characters", tags=["characters"])
app.include_router(sfx.router, prefix="/api/sfx", tags=["sfx"])
app.include_router(asset_library.router, prefix="/api/asset-library", tags=["asset-library"])
app.include_router(pronunciations.router, prefix="/api/pronunciations", tags=["pronunciations"])
app.include_router(providers.router, prefix="/api/providers", tags=["providers"])
app.include_router(transcription.router, prefix="/api/transcription", tags=["transcription"])
app.include_router(visuals.router, prefix="/api/visuals", tags=["visuals"])


def main():
    """Main entry point for running the server."""
    # Parse command line arguments
    parser = argparse.ArgumentParser(
        description="IndexTTS FastAPI Backend",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    parser.add_argument("--verbose", action="store_true", default=False, help="Enable verbose mode")
    parser.add_argument("--port", type=int, default=8000, help="Port to run the web UI on")
    parser.add_argument("--host", type=str, default="0.0.0.0", help="Host to run the web UI on")
    parser.add_argument("--model_dir", type=str, default=resolve_model_dir(), help="Model checkpoints directory")
    parser.add_argument("--device", type=str, default=settings.device, help="Inference device: auto, cpu, cuda, cuda:0, xpu, or mps")
    parser.add_argument("--fp16_mode", type=str, default=settings.fp16_mode, help="FP16 mode: auto, true, or false")
    parser.add_argument("--fp16", action="store_true", default=False, help="Use FP16 for inference if available")
    parser.add_argument("--deepspeed", action="store_true", default=settings.use_deepspeed, help="Use DeepSpeed to accelerate if available")
    parser.add_argument("--cuda_kernel", action="store_true", default=False, help="Use CUDA kernel for inference if available")
    
    # Parse arguments
    args = parser.parse_args()
    
    # Update settings with command line arguments
    settings.host = args.host
    settings.port = args.port
    settings.model_path = args.model_dir
    settings.device = args.device
    settings.fp16_mode = "true" if args.fp16 else args.fp16_mode
    settings.use_deepspeed = args.deepspeed
    settings.use_cuda_kernel = args.cuda_kernel
    
    # Run the server
    uvicorn.run(
        "backend.main:app",
        host=settings.host,
        port=settings.port,
        reload=settings.reload,
        log_level=settings.log_level
    )


if __name__ == "__main__":
    main()


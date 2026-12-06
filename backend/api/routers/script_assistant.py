"""
Script assistant endpoints for canvas drafting and targeted rewrites.
"""

from typing import Optional

from fastapi import APIRouter, Request
from starlette.concurrency import run_in_threadpool

from ..exceptions import IndexTTSException, ScriptAssistantError
from ..models import (
    BaseResponse,
    ScriptAssistantClarifyRequest,
    ScriptAssistantGenerateRequest,
    ScriptAssistantEmotionDetectionRequest,
    ScriptAssistantLocalModelActionRequest,
    ScriptAssistantOutlineRequest,
    ScriptAssistantRewriteSelectionRequest,
    ScriptAssistantSettingsRequest,
    ScriptAssistantSoundDesignRequest,
)
from ..services import ScriptAssistantService

router = APIRouter()


def get_script_assistant_service(request: Request) -> ScriptAssistantService:
    app = request.app
    if not hasattr(app.state, "script_assistant_service"):
        app.state.script_assistant_service = ScriptAssistantService()
    return app.state.script_assistant_service


@router.get("/provider-presets", response_model=BaseResponse)
async def get_provider_presets(http_request: Request):
    try:
        service = get_script_assistant_service(http_request)
        return BaseResponse(
            message="Loaded script assistant provider presets",
            details={"provider_presets": service.get_provider_presets()},
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ScriptAssistantError(str(exc))


@router.get("/settings", response_model=BaseResponse)
async def get_script_assistant_settings(http_request: Request):
    try:
        service = get_script_assistant_service(http_request)
        return BaseResponse(
            message="Loaded script assistant settings",
            details={"settings": service.get_settings()},
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ScriptAssistantError(str(exc))


@router.put("/settings", response_model=BaseResponse)
async def save_script_assistant_settings(
    request: ScriptAssistantSettingsRequest,
    http_request: Request,
):
    try:
        service = get_script_assistant_service(http_request)
        saved_settings = service.save_settings(request.model_dump())
        return BaseResponse(
            message="Saved script assistant settings",
            details={"settings": saved_settings},
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ScriptAssistantError(str(exc))


@router.post("/test-provider", response_model=BaseResponse)
async def test_script_assistant_provider(
    http_request: Request,
    request: Optional[ScriptAssistantSettingsRequest] = None,
):
    try:
        service = get_script_assistant_service(http_request)
        test_result = await run_in_threadpool(
            service.test_provider,
            request.model_dump() if request else None,
        )
        return BaseResponse(
            message="Script assistant provider responded successfully",
            details=test_result,
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ScriptAssistantError(str(exc))


@router.post("/models", response_model=BaseResponse)
async def list_script_assistant_models(
    http_request: Request,
    request: Optional[ScriptAssistantSettingsRequest] = None,
):
    try:
        service = get_script_assistant_service(http_request)
        model_info = await run_in_threadpool(
            service.list_models,
            request.model_dump() if request else None,
        )
        return BaseResponse(
            message=f"Loaded {len(model_info.get('models', []))} script assistant models",
            details=model_info,
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ScriptAssistantError(str(exc))


@router.post("/load-model", response_model=BaseResponse)
async def load_script_assistant_local_model(
    http_request: Request,
    request: Optional[ScriptAssistantLocalModelActionRequest] = None,
):
    try:
        service = get_script_assistant_service(http_request)
        result = await run_in_threadpool(
            service.load_local_model,
            request.model_dump() if request else None,
        )
        return BaseResponse(
            message="Loaded local script model",
            details=result,
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ScriptAssistantError(str(exc))


@router.post("/unload-model", response_model=BaseResponse)
async def unload_script_assistant_local_model(
    http_request: Request,
    request: Optional[ScriptAssistantLocalModelActionRequest] = None,
):
    try:
        service = get_script_assistant_service(http_request)
        result = await run_in_threadpool(
            service.unload_local_model,
            request.model_dump() if request else None,
        )
        return BaseResponse(
            message="Unloaded local script model",
            details=result,
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ScriptAssistantError(str(exc))


@router.post("/generate", response_model=BaseResponse)
async def generate_script_canvas_draft(
    request: ScriptAssistantGenerateRequest,
    http_request: Request,
):
    try:
        service = get_script_assistant_service(http_request)
        result = await run_in_threadpool(
            service.generate_script,
            request.model_dump(),
        )
        return BaseResponse(
            message="Generated script canvas draft",
            details=result,
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ScriptAssistantError(str(exc))


@router.post("/outline", response_model=BaseResponse)
async def outline_script_canvas_episode(
    request: ScriptAssistantOutlineRequest,
    http_request: Request,
):
    try:
        service = get_script_assistant_service(http_request)
        result = await run_in_threadpool(
            service.generate_outline,
            request.model_dump(),
        )
        return BaseResponse(
            message="Generated script canvas episode outline",
            details=result,
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ScriptAssistantError(str(exc))


@router.post("/clarify", response_model=BaseResponse)
async def clarify_script_canvas_brief(
    request: ScriptAssistantClarifyRequest,
    http_request: Request,
):
    try:
        service = get_script_assistant_service(http_request)
        result = await run_in_threadpool(
            service.clarify_script_brief,
            request.model_dump(),
        )
        return BaseResponse(
            message="Generated Script Canvas brief question",
            details=result,
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ScriptAssistantError(str(exc))


@router.post("/rewrite-selection", response_model=BaseResponse)
async def rewrite_script_canvas_selection(
    request: ScriptAssistantRewriteSelectionRequest,
    http_request: Request,
):
    try:
        service = get_script_assistant_service(http_request)
        result = await run_in_threadpool(
            service.rewrite_selection,
            request.model_dump(),
        )
        return BaseResponse(
            message="Generated rewrite for selected script text",
            details=result,
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ScriptAssistantError(str(exc))


@router.post("/suggest-sfx", response_model=BaseResponse)
async def suggest_script_canvas_sound_markers(
    request: ScriptAssistantSoundDesignRequest,
    http_request: Request,
):
    try:
        service = get_script_assistant_service(http_request)
        result = await run_in_threadpool(
            service.suggest_sound_markers,
            request.model_dump(),
        )
        return BaseResponse(
            message="Suggested Script Canvas SFX, ambience, and music markers",
            details=result,
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ScriptAssistantError(str(exc))


@router.post("/detect-emotions", response_model=BaseResponse)
async def detect_script_canvas_emotions(
    request: ScriptAssistantEmotionDetectionRequest,
    http_request: Request,
):
    try:
        service = get_script_assistant_service(http_request)
        result = await run_in_threadpool(
            service.detect_line_emotions,
            request.model_dump(),
        )
        return BaseResponse(
            message="Detected Script Canvas emotions with the script assistant model",
            details=result,
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ScriptAssistantError(str(exc))

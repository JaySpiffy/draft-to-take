"""
Emotion detection endpoints for Draft to Take API.
Handles text-based emotion detection using the QwenEmotion model.
"""

import asyncio
from typing import Dict, Any, List, Optional
from fastapi import APIRouter, HTTPException, Depends, Request
from pydantic import BaseModel, Field, root_validator
import logging

from ..models import (
    BaseResponse,
    EMOTION_VECTOR_DEFAULT_CALM,
    EMOTION_VECTOR_MAX_SUM,
    EMOTION_VECTOR_MAX_VALUE,
    INDEXTTS2_EMOTION_VECTOR_KEYS,
    normalize_indextts2_emotion_dict,
)
from ..exceptions import (
    IndexTTSException, ModelNotLoadedError, ValidationError
)
from ..config import settings
from ..core.runtime import ensure_tts_runtime

router = APIRouter()
logger = logging.getLogger(__name__)

DEFAULT_CALM_EMOTION_DICT = {
    "happy": 0.0,
    "angry": 0.0,
    "sad": 0.0,
    "afraid": 0.0,
    "disgusted": 0.0,
    "melancholic": 0.0,
    "surprised": 0.0,
    "calm": EMOTION_VECTOR_DEFAULT_CALM,
}
DEFAULT_CALM_EMOTION_VECTOR = [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, EMOTION_VECTOR_DEFAULT_CALM]
EMOTION_BATCH_CHUNK_SIZE = 24


class EmotionDetectionRequest(BaseModel):
    """Request model for emotion detection from text."""
    text: Optional[str] = Field(None, description="Single text to analyze for emotions")
    batch_texts: Optional[List[str]] = Field(None, description="Optional batch of texts to analyze")
    
    # Allow camelCase alias for compatibility
    class Config:
        extra = "allow"  # Allow extra fields to prevent validation errors
        
    @root_validator(pre=True)
    def validate_request_payload(cls, values):
        values = dict(values or {})

        if values.get('batch_texts') is None and values.get('batchTexts') is not None:
            values['batch_texts'] = values.get('batchTexts')

        if values.get('text') is None and not values.get('batch_texts'):
            raise ValueError("Either 'text' or 'batch_texts' must be provided")

        return values


class EmotionDetectionResponse(BaseModel):
    """Response model for emotion detection results."""
    emotion_vectors: List[float] = Field(..., description="8-dimensional emotion vector")
    emotion_dict: Dict[str, float] = Field(..., description="Emotion dictionary with labels")
    text: str = Field(..., description="Original text that was analyzed")


class BatchEmotionDetectionResponse(BaseModel):
    """Response model for batch emotion detection results."""
    results: List[EmotionDetectionResponse] = Field(..., description="List of emotion detection results")


def build_default_emotion_response(text: Optional[str] = "") -> EmotionDetectionResponse:
    return EmotionDetectionResponse(
        emotion_vectors=DEFAULT_CALM_EMOTION_VECTOR.copy(),
        emotion_dict=DEFAULT_CALM_EMOTION_DICT.copy(),
        text=text or "",
    )


def get_tts_core(request: Request):
    """Get TTS core from app state."""
    app = request.app
    ensure_tts_runtime(app)
    return app.state.tts_core


def get_qwen_emo_model(tts_core):
    """Resolve the lazily-loaded Qwen emotion model from the runtime."""
    get_qwen_emo = getattr(tts_core, '_get_qwen_emo', None)
    if callable(get_qwen_emo):
        return get_qwen_emo()

    qwen_emo = getattr(tts_core, 'qwen_emo', None)
    if qwen_emo is None:
        raise ValidationError("Emotion detection model not available")

    return qwen_emo


def detect_single_emotion_sync(qwen_emo, text: Optional[str]) -> EmotionDetectionResponse:
    normalized_text = (text or "").strip()
    if not normalized_text:
        return build_default_emotion_response(text)

    try:
        emotion_dict = normalize_indextts2_emotion_dict(qwen_emo.inference(normalized_text))
        emotion_vector = [emotion_dict[key] for key in INDEXTTS2_EMOTION_VECTOR_KEYS]
        return EmotionDetectionResponse(
            emotion_vectors=emotion_vector,
            emotion_dict=emotion_dict,
            text=text or "",
        )
    except Exception as exc:
        logger.warning("Emotion inference failed for text %r, using calm fallback: %s", text, exc)
        return build_default_emotion_response(text)


def detect_batch_emotions_sync(qwen_emo, texts: List[str]) -> List[EmotionDetectionResponse]:
    return [detect_single_emotion_sync(qwen_emo, text) for text in texts]


@router.post("/detect", response_model=BaseResponse)
async def detect_emotion_from_text(
    request: EmotionDetectionRequest,
    http_request: Request
):
    """
    Detect emotions from text using the QwenEmotion model.
    
    Args:
        request: Emotion detection request
        http_request: HTTP request object
        
    Returns:
        BaseResponse: Emotion detection results
    """
    try:
        # Add detailed logging for debugging
        logger.info(f"ðŸ” Emotion detection request received:")
        logger.info(f"  - text: '{request.text}'")
        logger.info(f"  - batch_texts: {request.batch_texts}")
        logger.info(f"  - Request type: {'batch' if request.batch_texts else 'single'}")
        
        # Move runtime/model loading off the event loop so health checks stay responsive.
        tts_core = await asyncio.to_thread(get_tts_core, http_request)
        qwen_emo = await asyncio.to_thread(get_qwen_emo_model, tts_core)
        logger.info("âœ… Emotion detection model is available")
        
        # Process single text or batch
        if request.batch_texts:
            logger.info(f"ðŸ”„ Processing batch of {len(request.batch_texts)} texts")
            results = []
            texts_to_process = request.batch_texts
            total_chunks = max(1, (len(texts_to_process) + EMOTION_BATCH_CHUNK_SIZE - 1) // EMOTION_BATCH_CHUNK_SIZE)

            for chunk_index, start in enumerate(range(0, len(texts_to_process), EMOTION_BATCH_CHUNK_SIZE), start=1):
                chunk = texts_to_process[start:start + EMOTION_BATCH_CHUNK_SIZE]
                logger.info(
                    "ðŸ§  Emotion batch chunk %s/%s (%s texts)",
                    chunk_index,
                    total_chunks,
                    len(chunk),
                )
                chunk_results = await asyncio.to_thread(detect_batch_emotions_sync, qwen_emo, chunk)
                results.extend(chunk_results)
                await asyncio.sleep(0)
            
            return BaseResponse(
                message=f"Emotion detection completed for {len(results)} texts",
                details={"results": [result.model_dump() for result in results]}
            )
        else:
            logger.info(f"ðŸ”„ Processing single text: '{request.text}'")
            result = await asyncio.to_thread(detect_single_emotion_sync, qwen_emo, request.text)
            
            logger.info(f"âœ… Single text processing completed")
            return BaseResponse(
                message="Emotion detection completed",
                details=result.model_dump()
            )
        
    except Exception as e:
        logger.error(f"âŒ Emotion detection failed: {type(e).__name__} - {str(e)}")
        logger.error(f"âŒ Request details: text='{request.text}', batch_texts={request.batch_texts}")
        
        if isinstance(e, IndexTTSException):
            logger.error(f"âŒ IndexTTS Exception: {e.error_code} - {e.message}")
            raise
        logger.error(f"âŒ Raising ValidationError with detailed error info")
        raise ValidationError(f"Failed to detect emotions: {str(e)}")


@router.get("/emotions", response_model=BaseResponse)
async def get_supported_emotions():
    """
    Get the list of supported emotions and their order.
    
    Returns:
        BaseResponse: Supported emotions information
    """
    try:
        # Return the standard emotion order used by IndexTTS2
        emotions = [
            {"name": "happy", "label": "Joy", "index": 0, "description": "Happy, joyful emotion"},
            {"name": "angry", "label": "Anger", "index": 1, "description": "Angry, frustrated emotion"},
            {"name": "sad", "label": "Sadness", "index": 2, "description": "Sad, sorrowful emotion"},
            {"name": "afraid", "label": "Fear", "index": 3, "description": "Fearful, scared emotion"},
            {"name": "disgusted", "label": "Disgust", "index": 4, "description": "Disgusted, repulsed emotion"},
            {"name": "melancholic", "label": "Low Mood", "index": 5, "description": "Melancholic, pensive emotion"},
            {"name": "surprised", "label": "Surprise", "index": 6, "description": "Surprised, amazed emotion"},
            {"name": "calm", "label": "Calm", "index": 7, "description": "Calm, neutral emotion"}
        ]
        
        return BaseResponse(
            message="Supported emotions retrieved",
            details={
                "emotions": emotions,
                "vector_dimensions": 8,
                "vector_order": list(INDEXTTS2_EMOTION_VECTOR_KEYS),
                "vector_range": {"min": 0.0, "max": EMOTION_VECTOR_MAX_VALUE},
                "vector_sum_max": EMOTION_VECTOR_MAX_SUM,
            }
        )
        
    except Exception as e:
        raise ValidationError(f"Failed to get supported emotions: {str(e)}")


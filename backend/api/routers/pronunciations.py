"""Pronunciation dictionary API."""

from fastapi import APIRouter

from ..models import (
    BaseResponse,
    PronunciationDictionaryUpdateRequest,
    PronunciationPreviewRequest,
)
from ..services.pronunciation_dictionary_service import pronunciation_dictionary_service


router = APIRouter()


@router.get("/global", response_model=BaseResponse)
async def get_global_pronunciations():
    entries = pronunciation_dictionary_service.list_global_entries()
    return BaseResponse(
        message=f"Found {len(entries)} global pronunciation rules",
        details={"entries": entries},
    )


@router.put("/global", response_model=BaseResponse)
async def update_global_pronunciations(request: PronunciationDictionaryUpdateRequest):
    entries = pronunciation_dictionary_service.save_global_entries(request.entries)
    return BaseResponse(
        message=f"Saved {len(entries)} global pronunciation rules",
        details={"entries": entries},
    )


@router.post("/preview", response_model=BaseResponse)
async def preview_pronunciations(request: PronunciationPreviewRequest):
    result = pronunciation_dictionary_service.apply(request.text, request.project_entries)
    return BaseResponse(
        message=f"Applied {len(result['matches'])} pronunciation rules",
        details=result,
    )

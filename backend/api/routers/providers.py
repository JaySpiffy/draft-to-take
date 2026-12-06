"""Read-only provider, engine, model compatibility, and licence metadata API."""

from fastapi import APIRouter, Query

from ..exceptions import ValidationError
from ..models import BaseResponse
from ..providers import provider_registry


router = APIRouter()


@router.get("/", response_model=BaseResponse)
async def list_provider_engines():
    return BaseResponse(
        message="Loaded Draft to Take provider engine registry",
        details=provider_registry.snapshot(),
    )


@router.get("/models", response_model=BaseResponse)
async def list_provider_models(
    domain: str = Query(""),
    status: str = Query(""),
    commercial_status: str = Query(""),
    language: str = Query(""),
    query: str = Query(""),
):
    return BaseResponse(
        message="Loaded Draft to Take model catalogue",
        details=provider_registry.catalogue(
            domain=domain,
            status=status,
            commercial_status=commercial_status,
            language=language,
            query=query,
        ),
    )


@router.get("/models/{model_id}", response_model=BaseResponse)
async def get_provider_model(model_id: str):
    record = provider_registry.catalogue_model(model_id)
    if record is None:
        raise ValidationError(f"Unknown model: {model_id}")
    return BaseResponse(message=f"Loaded model {model_id}", details={"model": record})


@router.get("/{engine_id}", response_model=BaseResponse)
async def get_provider_engine(engine_id: str):
    try:
        record = provider_registry.engine_record(engine_id)
    except KeyError as exc:
        raise ValidationError(str(exc)) from exc
    return BaseResponse(message=f"Loaded provider engine {engine_id}", details={"engine": record})


@router.get("/{engine_id}/model-compatibility", response_model=BaseResponse)
async def get_provider_model_compatibility(
    engine_id: str,
    model_id: str = Query(..., min_length=1),
):
    try:
        decision = provider_registry.model_use_decision(engine_id, model_id)
    except KeyError as exc:
        raise ValidationError(str(exc)) from exc
    return BaseResponse(
        message="Checked model compatibility against the trusted provider adapter",
        details={"decision": decision},
    )

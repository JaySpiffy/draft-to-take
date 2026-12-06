"""Shared asset library endpoints."""

from fastapi import APIRouter, Query, Request

from ..exceptions import IndexTTSException, ValidationError
from ..models import (
    AssetLibraryBulkActionRequest,
    AssetLibraryBulkActionResponse,
    AssetLibraryQueryResponse,
    AssetLibrarySmartViewRequest,
    AssetLibrarySmartViewResponse,
    AssetLibrarySmartViewsResponse,
)
from ..services import AssetLibraryService


router = APIRouter()


def get_asset_library_service(request: Request) -> AssetLibraryService:
    """Get the shared asset library service from app state."""
    if not hasattr(request.app.state, "asset_library_service"):
        request.app.state.asset_library_service = AssetLibraryService()
    return request.app.state.asset_library_service


@router.get("/views/{asset_type}", response_model=AssetLibrarySmartViewsResponse)
async def list_asset_library_smart_views(asset_type: str, request: Request):
    """List system and saved smart views for a library namespace."""
    try:
        service = get_asset_library_service(request)
        views = service.list_smart_views(asset_type)
        return AssetLibrarySmartViewsResponse(
            views=views,
            message=f"Found {len(views)} smart view{'s' if len(views) != 1 else ''}",
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ValidationError(f"Failed to list asset library smart views: {str(exc)}") from exc


@router.post("/views", response_model=AssetLibrarySmartViewResponse)
async def save_asset_library_smart_view(
    payload: AssetLibrarySmartViewRequest,
    request: Request,
):
    """Create or update a saved smart view."""
    try:
        service = get_asset_library_service(request)
        view = service.save_smart_view(
            view_id=payload.id,
            label=payload.label,
            asset_type=payload.asset_type,
            query=payload.query,
            filter_key=payload.filter,
            sort=payload.sort,
        )
        return AssetLibrarySmartViewResponse(
            view=view,
            message=f"Saved smart view {view['label']}",
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ValidationError(f"Failed to save asset library smart view: {str(exc)}") from exc


@router.delete("/views/{view_id}", response_model=AssetLibrarySmartViewResponse)
async def delete_asset_library_smart_view(view_id: str, request: Request):
    """Delete a user-saved smart view."""
    try:
        service = get_asset_library_service(request)
        removed = service.delete_smart_view(view_id)
        if not removed:
            raise ValidationError("Smart view cannot be deleted or was not found")
        return AssetLibrarySmartViewResponse(
            view=removed,
            message=f"Deleted smart view {removed.get('label') or view_id}",
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ValidationError(f"Failed to delete asset library smart view: {str(exc)}") from exc


@router.get("/{asset_type}", response_model=AssetLibraryQueryResponse)
async def query_asset_library(
    asset_type: str,
    request: Request,
    query: str = Query(default="", max_length=200),
    filter_key: str = Query(default="all", alias="filter", max_length=80),
    sort: str = Query(default="newest", max_length=80),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=80, ge=1, le=200),
):
    """Search, filter, sort, and page a library namespace."""
    try:
        service = get_asset_library_service(request)
        result = service.query_assets(
            asset_type=asset_type,
            query=query,
            filter_key=filter_key,
            sort=sort,
            offset=offset,
            limit=limit,
        )
        return AssetLibraryQueryResponse(
            **result,
            message=f"Found {result['total_count']} {asset_type} asset{'s' if result['total_count'] != 1 else ''}",
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ValidationError(f"Failed to query asset library: {str(exc)}") from exc


@router.post("/bulk", response_model=AssetLibraryBulkActionResponse)
async def bulk_update_asset_library(
    payload: AssetLibraryBulkActionRequest,
    request: Request,
):
    """Apply non-destructive bulk metadata to library assets."""
    try:
        service = get_asset_library_service(request)
        result = service.bulk_update(
            item_ids=payload.item_ids,
            action=payload.action,
            tags=payload.tags,
            review_status=payload.review_status,
        )
        return AssetLibraryBulkActionResponse(
            **result,
            message=f"Updated {result['updated_count']} library asset{'s' if result['updated_count'] != 1 else ''}",
        )
    except Exception as exc:
        if isinstance(exc, IndexTTSException):
            raise
        raise ValidationError(f"Failed to update asset library metadata: {str(exc)}") from exc

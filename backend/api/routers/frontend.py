"""
Frontend serving endpoints for the Draft to Take web app.
"""

from pathlib import Path
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, HTMLResponse

from ..core.path_security import path_is_relative_to

router = APIRouter()

PROJECT_ROOT = Path(__file__).parent.parent.parent.parent.resolve()
FRONTEND_ROOT = PROJECT_ROOT / "frontend"
ASSETS_ROOT = FRONTEND_ROOT / "assets"
SRC_ROOT = FRONTEND_ROOT / "src"


def _resolve_frontend_file(root: Path, file_path: str) -> Path:
    """Resolve a requested frontend file without allowing path traversal."""
    candidate = (root / file_path).resolve()
    if not path_is_relative_to(candidate, root) or not candidate.is_file():
        raise HTTPException(status_code=404, detail="Asset not found")
    return candidate


@router.get("/", response_class=HTMLResponse)
async def serve_frontend():
    """
    Serve the frontend HTML file.
    
    Returns:
        HTMLResponse: Frontend HTML content
    """
    frontend_path = FRONTEND_ROOT / "index.html"
    
    if not frontend_path.exists():
        return HTMLResponse(
            content="""
            <html>
                <head><title>Draft to Take - Frontend Not Found</title></head>
                <body>
                    <h1>Frontend Not Found</h1>
                    <p>The frontend files could not be found. Please ensure the frontend directory exists.</p>
                </body>
            </html>
            """,
            status_code=404
        )
    
    return FileResponse(
        path=frontend_path,
        media_type="text/html"
    )

@router.get("/assets/{file_path:path}")
async def serve_static_assets(file_path: str):
    """
    Serve static assets (CSS, JS, images).
    
    Args:
        file_path: Path to the static file
        
    Returns:
        FileResponse: Static file content
    """
    asset_path = _resolve_frontend_file(ASSETS_ROOT, file_path)
    
    # Determine media type based on file extension
    if file_path.endswith('.css'):
        media_type = "text/css"
    elif file_path.endswith('.js'):
        media_type = "application/javascript"
    elif file_path.endswith('.ico'):
        media_type = "image/x-icon"
    elif file_path.endswith('.png'):
        media_type = "image/png"
    elif file_path.endswith('.jpg') or file_path.endswith('.jpeg'):
        media_type = "image/jpeg"
    elif file_path.endswith('.svg'):
        media_type = "image/svg+xml"
    else:
        media_type = "application/octet-stream"
    
    return FileResponse(
        path=asset_path,
        media_type=media_type
    )

@router.get("/src/{file_path:path}")
async def serve_src_files(file_path: str):
    """
    Serve JavaScript files from src directory.
    
    Args:
        file_path: Path to the JavaScript file
        
    Returns:
        FileResponse: JavaScript file content
    """
    src_path = _resolve_frontend_file(SRC_ROOT, file_path)
    
    return FileResponse(
        path=src_path,
        media_type="application/javascript"
    )

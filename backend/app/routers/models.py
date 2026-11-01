from fastapi import APIRouter, Query

from app import catalogue
from app.core.errors import ApiError

router = APIRouter()


@router.get("/models")
def list_models(page: str | None = Query(default=None, max_length=64)):
    if page is not None and page not in catalogue.pages():
        raise ApiError(400, "unknown_page", f"formcraft has no page called {page[:40]}.")
    return catalogue.window_models(page)

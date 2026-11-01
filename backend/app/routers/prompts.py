from fastapi import APIRouter, Query

from app.services import library

router = APIRouter()


@router.get("/prompts")
def list_prompts(q: str | None = None, page: str | None = None, limit: int = Query(50, ge=1, le=library.HISTORY_MAX), offset: int = Query(0, ge=0)):
    return library.prompt_history(q, page or None, limit, offset)

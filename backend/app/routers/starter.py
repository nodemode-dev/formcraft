from fastapi import APIRouter, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, Response

from app.services import starter, thumbs

router = APIRouter()

IMMUTABLE = "private, max-age=31536000, immutable"
BRIEF = "private, max-age=300"
FILE_HEADERS = {"X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox", "Cache-Control": "private, max-age=3600"}


@router.get("/starter")
def read_catalogue(
    kind: list[str] = Query(default=[]),
    category: str | None = None,
    pack: str | None = None,
    q: str | None = Query(default=None, max_length=200),
    offset: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=starter.MAX_LIMIT),
):
    kinds = [part for raw in kind for part in raw.split(",") if part]
    return starter.catalogue(kinds, category or None, pack or None, q, offset, limit)


@router.get("/starter/credits")
def read_credits():
    return starter.credits()


@router.get("/starter/packs/{pack_id}/licence")
def read_licence(pack_id: str):
    return FileResponse(starter.licence_text(pack_id), media_type="text/plain; charset=utf-8", headers=FILE_HEADERS)


@router.get("/starter/items/{pack_id}/{item_id}")
def read_item(pack_id: str, item_id: str):
    item = starter.find(pack_id, item_id)
    return {**starter.item_view(item), "credit": starter.credit_for(item)}


@router.get("/starter/items/{pack_id}/{item_id}/file")
def read_file(pack_id: str, item_id: str):
    item = starter.find(pack_id, item_id)
    return FileResponse(item["path"], media_type=item["mime"], filename=item["path"].name, content_disposition_type="inline", headers=FILE_HEADERS)


@router.get("/starter/items/{pack_id}/{item_id}/thumb")
def read_thumb(pack_id: str, item_id: str, w: int = Query(thumbs.DEFAULT_WIDTH)):
    result, cache = starter.thumbnail(pack_id, item_id, w)
    headers = {"Cache-Control": IMMUTABLE if cache == "forever" else BRIEF, "X-Content-Type-Options": "nosniff"}
    if isinstance(result, bytes):
        return Response(result, media_type="image/webp", headers=headers)
    return FileResponse(result, media_type="image/webp", headers=headers)


@router.put("/starter/items/{pack_id}/{item_id}/thumb")
async def put_thumb(pack_id: str, item_id: str, request: Request):
    data = await request.body()
    return await run_in_threadpool(starter.store_render, pack_id, item_id, data)


@router.post("/starter/items/{pack_id}/{item_id}/add")
async def add_item(pack_id: str, item_id: str):
    return await run_in_threadpool(starter.add_to_library, pack_id, item_id)

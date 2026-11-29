from fastapi import APIRouter
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

from app.services import demos

router = APIRouter()

COVER_HEADERS = {"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600"}


@router.get("/demos")
def list_demos():
    return demos.catalogue()


@router.get("/demos/{demo_id}/cover")
def read_cover(demo_id: str):
    path, mime = demos.cover(demo_id)
    return FileResponse(path, media_type=mime, headers=COVER_HEADERS)


@router.post("/demos/{demo_id}/open")
async def open_demo(demo_id: str):
    return await run_in_threadpool(demos.open_copy, demo_id)

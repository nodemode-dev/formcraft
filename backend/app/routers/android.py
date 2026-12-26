from fastapi import APIRouter, Depends, Query, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from app.core import config, window_key
from app.core.errors import ApiError
from app.routers.media import MAX_BATCH
from app.services import outbox


def _only_android() -> None:
    if not config.is_android():
        raise ApiError(404, "not_found", "Nothing is served at that address.")


router = APIRouter(prefix="/android", dependencies=[Depends(_only_android), Depends(window_key.require)])


class PackMedia(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=MAX_BATCH)
    folder: str = Field(default="FormCraft", max_length=400)
    project: str | None = Field(default=None, max_length=200)
    name: str | None = Field(default=None, max_length=200)


class PackProject(BaseModel):
    id: str = Field(min_length=1, max_length=200)
    name: str = Field(default="project", max_length=1000)


class Drop(BaseModel):
    path: str = Field(min_length=1, max_length=4000)


@router.post("/outbox")
async def put_file(request: Request, name: str = Query(min_length=1, max_length=400)):
    too_large = ApiError(413, "file_too_large", f"A file can be up to {outbox.MAX_BYTES >> 30} GB.")
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > outbox.MAX_BYTES:
        raise too_large
    path = await run_in_threadpool(outbox.place, name)
    size = 0
    done = False
    try:
        with open(path, "wb") as out:
            async for chunk in request.stream():
                size += len(chunk)
                if size > outbox.MAX_BYTES:
                    raise too_large
                await run_in_threadpool(out.write, chunk)
        if not size:
            raise ApiError(400, "empty_file", "The file is empty.")
        done = True
    except OSError as exc:
        raise outbox.failed(exc) from None
    finally:
        if not done:
            outbox.drop(str(path))
    return {"path": str(path)}


@router.post("/outbox/media")
def put_media(body: PackMedia):
    return outbox.pack_media(list(dict.fromkeys(body.ids)), body.folder, body.project, body.name)


@router.post("/outbox/project")
def put_project(body: PackProject):
    return outbox.pack_project(body.id, body.name)


@router.post("/outbox/drop")
def drop(body: Drop):
    outbox.drop(body.path)
    return {"ok": True}

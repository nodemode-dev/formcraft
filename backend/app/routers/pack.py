from fastapi import APIRouter
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.services import pack

router = APIRouter()


class InstallBody(BaseModel):
    ids: list[str] | None = Field(default=None, max_length=pack.MAX_IDS)


@router.get("/pack")
def read_pack():
    return pack.status()


@router.delete("/pack")
def delete_pack():
    return pack.remove()


@router.post("/pack/install")
def install_pack(body: InstallBody = InstallBody()):
    return pack.start_install(body.ids)


@router.get("/pack/file/{key:path}")
async def read_pack_file(key: str):
    path, entry = await run_in_threadpool(pack.serve, key)
    return FileResponse(path, media_type=pack.mime_of(entry), headers={**pack.FILE_HEADERS, "ETag": f'"{entry["sha256"]}"'})

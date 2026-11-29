import urllib.error

from fastapi import APIRouter
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field, StrictBool

from app.core.errors import ApiError
from app.services import binaries, formencoder, jobs, media, render

router = APIRouter()
render.register()


class RenderStart(BaseModel):
    type: str
    preset: str | None = None
    format: str | None = None
    quality: str | None = None
    fps: float | dict | None = None
    width: int | None = None
    height: int | None = None
    framesDir: str | None = Field(default=None, max_length=4000)
    mediaIds: list[str] | None = None
    paths: list[str] | None = None
    audioMediaId: str | None = None
    audioPath: str | None = Field(default=None, max_length=4000)
    name: str | None = Field(default=None, max_length=200)
    timeoutSec: int | None = Field(default=None, ge=10, le=render.MAX_TIMEOUT)


class BinariesCheck(BaseModel):
    fetch: StrictBool = False


class EncoderSend(BaseModel):
    mediaId: str = Field(min_length=1, max_length=200)
    preset: str | None = Field(default=None, max_length=120)
    start: StrictBool = False


@router.get("/render/binaries")
def read_binaries():
    return binaries.status()


@router.post("/render/binaries/check")
async def check_binaries(body: BinariesCheck):
    binaries.recheck()
    started = body.fetch and binaries.start_fetch()
    found = await run_in_threadpool(binaries.status)
    caps = await run_in_threadpool(render.capability) if found["available"] else None
    return {**found, "fetching": bool(started), "encoders": caps}


@router.get("/render/presets")
def read_presets():
    return {"presets": render.presets(), "formats": list(render.FORMATS), "qualities": list(render.QUALITIES)}


@router.post("/render")
def start_render(body: RenderStart):
    spec = body.model_dump(exclude_none=True)
    if binaries.locate() is None:
        raise ApiError(409, "no_ffmpeg", "formcraft has no ffmpeg to render with yet. Open Preferences, Rendering, and press Check binaries.")
    return render.submit(spec, title=f"Render {spec.get('name') or spec['type']}")


@router.post("/render/{job_id}/cancel")
async def cancel_render(job_id: str):
    job = jobs.get(job_id)
    if job is None or job["kind"] != render.KIND:
        raise ApiError(404, "job_not_found", "No render job with that id.")
    return await jobs.manager.cancel(job_id)


@router.get("/render/formencoder")
async def read_formencoder():
    return await run_in_threadpool(formencoder.state)


@router.post("/render/formencoder/send")
async def send_formencoder(body: EncoderSend):
    row = media.live_row(body.mediaId)
    if row is None:
        raise ApiError(404, "media_not_found", "No library item with that id.")
    path = media.file_path(row)
    if not path.is_file():
        raise ApiError(404, "file_missing", "The file for this item is missing from the library.")
    try:
        return await run_in_threadpool(formencoder.send, path, body.preset, body.start)
    except ValueError as err:
        raise ApiError(422, "formencoder_refused", f"FormEncoder did not take the file: {err}") from None
    except (urllib.error.URLError, OSError) as err:
        raise ApiError(502, "formencoder_unreachable", f"FormEncoder could not be reached: {err}") from None

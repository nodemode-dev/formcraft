from fastapi import APIRouter, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, StrictBool, StrictInt
from starlette.requests import ClientDisconnect

from app.core.errors import ApiError
from app.services import edit_encode, encoders, ffmpeg_fetch, ffmpeg_run, media, sounds

router = APIRouter()

SOUND_HEADERS = {"X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox", "Cache-Control": "private, max-age=86400"}
PROBED = ("video", "audio", "image")


class EditEncodeStart(BaseModel):
    width: StrictInt
    height: StrictInt
    fpsNum: StrictInt
    fpsDen: StrictInt
    frames: StrictInt
    format: str
    quality: str = "high"
    hasAudio: StrictBool = False
    name: str | None = Field(default=None, max_length=1000)


@router.get("/edit/capability")
def edit_capability():
    return {
        "engine": ffmpeg_fetch.locate() is not None,
        "formats": encoders.edit_formats(),
        "limits": edit_encode.limits(),
    }


@router.post("/edit/encode")
def start_edit_encode(body: EditEncodeStart):
    return {"id": edit_encode.open_session(body.width, body.height, body.fpsNum, body.fpsDen, body.frames, body.format, body.quality, body.hasAudio, body.name)}


@router.put("/edit/encode/{session_id}/frames")
async def put_edit_frames(session_id: str, request: Request):
    try:
        return await edit_encode.feed(session_id, request.headers.get("content-length"), request.stream())
    except ClientDisconnect:
        return Response(status_code=499)


@router.put("/edit/encode/{session_id}/audio")
async def put_edit_audio(session_id: str, request: Request, format: str = Query("f32le")):
    try:
        return await edit_encode.feed_audio(session_id, request.headers.get("content-length"), format, request.stream())
    except ClientDisconnect:
        return Response(status_code=499)


@router.post("/edit/encode/{session_id}/finish")
async def finish_edit_encode(session_id: str):
    return await run_in_threadpool(edit_encode.finish, session_id)


@router.post("/edit/encode/{session_id}/cancel")
@router.delete("/edit/encode/{session_id}")
def cancel_edit_encode(session_id: str):
    edit_encode.cancel(session_id)
    return {"cancelled": True}


@router.get("/media/{media_id}/probe")
def probe_media(media_id: str):
    row = media.live_row(media_id)
    if row is None:
        raise ApiError(404, "media_not_found", "No library item with that id.")
    if row["kind"] not in PROBED:
        raise ApiError(400, "not_probeable", "Only video, audio and image items can be probed.")
    path = media.file_path(row)
    if not path.is_file():
        raise ApiError(404, "file_missing", "The file for this item is missing from the library.")
    found = ffmpeg_fetch.locate()
    if found is None or found.ffprobe is None:
        raise ApiError(409, "probe_unavailable", "formcraft has no ffprobe to read this file with yet.")
    info = ffmpeg_run.probe(path)
    if info is None:
        raise ApiError(422, "probe_failed", "ffprobe could not read this file.")
    if row["kind"] == "image":
        info = {**info, "fps": None, "durationSec": None}
    return info


@router.get("/sounds")
def list_sounds(query: str | None = None, category: str | None = None, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=sounds.MAX_LIMIT)):
    return sounds.search(query, category or None, offset, limit)


@router.get("/sounds/{sound_id}/file")
async def read_sound(sound_id: str):
    path = await run_in_threadpool(sounds.file_for, sound_id)
    return FileResponse(path, media_type="audio/wav", headers=SOUND_HEADERS)


@router.post("/sounds/{sound_id}/import")
def import_sound(sound_id: str):
    return sounds.import_sound(sound_id)

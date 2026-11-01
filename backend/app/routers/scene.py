from fastapi import APIRouter, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field, StrictInt
from starlette.requests import ClientDisconnect

from app.services import encode_sessions

router = APIRouter()


class EncodeStart(BaseModel):
    width: StrictInt
    height: StrictInt
    fps: StrictInt
    frames: StrictInt
    name: str | None = Field(default=None, max_length=1000)


@router.post("/scene/encode")
def start_encode(body: EncodeStart):
    return {"id": encode_sessions.open_session(body.width, body.height, body.fps, body.frames, body.name)}


@router.put("/scene/encode/{session_id}/frames")
async def put_frames(session_id: str, request: Request):
    try:
        return await encode_sessions.feed(session_id, request.headers.get("content-length"), request.stream())
    except ClientDisconnect:
        return Response(status_code=499)


@router.post("/scene/encode/{session_id}/finish")
async def finish_encode(session_id: str):
    return await run_in_threadpool(encode_sessions.finish, session_id)


@router.delete("/scene/encode/{session_id}")
def cancel_encode(session_id: str):
    encode_sessions.cancel(session_id)
    return {"cancelled": True}

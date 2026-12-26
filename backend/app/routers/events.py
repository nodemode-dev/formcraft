from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse

from app.services import events

router = APIRouter()

STREAM_HEADERS = {"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"}


@router.get("/events")
async def event_stream(stream: str = Query("", max_length=64)):
    return StreamingResponse(events.bus.stream(stream), media_type="text/event-stream", headers=STREAM_HEADERS)


@router.post("/events/ping")
async def ping(stream: str = Query(max_length=64), n: int = Query(ge=0)):
    return {"live": events.bus.pong(stream, n)}

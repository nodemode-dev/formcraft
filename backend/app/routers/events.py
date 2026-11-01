from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from app.services import events

router = APIRouter()

STREAM_HEADERS = {"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"}


@router.get("/events")
async def event_stream():
    return StreamingResponse(events.bus.stream(), media_type="text/event-stream", headers=STREAM_HEADERS)

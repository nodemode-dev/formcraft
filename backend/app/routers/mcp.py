import asyncio
import json

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse

from app.services import agents, mcp_protocol

router = APIRouter()

MAX_BODY = 8 * 1024 * 1024
HEARTBEAT_SEC = 15
inflight: dict[tuple[str, object], asyncio.Event] = {}


def _unauthorized() -> JSONResponse:
    return JSONResponse({"error": {"code": "unauthorized", "message": "A bearer token from the formcraft data folder is required."}}, status_code=401, headers={"WWW-Authenticate": "Bearer"})


def _frame(message: dict) -> str:
    return f"event: message\ndata: {json.dumps(message, ensure_ascii=False, separators=(',', ':'))}\n\n"


def _roots(raw: str | None) -> dict:
    try:
        data = json.loads(raw) if raw else {}
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


@router.post("/mcp")
async def post_mcp(request: Request):
    if not agents.check_bearer(request.headers.get("authorization")):
        return _unauthorized()
    raw = await request.body()
    if len(raw) > MAX_BODY:
        return JSONResponse(mcp_protocol.fail(None, mcp_protocol.INVALID_REQUEST, "The message is too large."), status_code=413)
    try:
        message = json.loads(raw)
    except ValueError:
        return JSONResponse(mcp_protocol.fail(None, mcp_protocol.PARSE, "Parse error."), status_code=400)
    if isinstance(message, list):
        return JSONResponse(mcp_protocol.fail(None, mcp_protocol.INVALID_REQUEST, "Batches are not supported."), status_code=400)
    session = request.headers.get("x-formcraft-session", "")[:64]
    if isinstance(message, dict) and "id" not in message:
        if message.get("method") == "notifications/cancelled":
            params = message.get("params") if isinstance(message.get("params"), dict) else {}
            event = inflight.get((session, params.get("requestId")))
            if event is not None:
                event.set()
        return Response(status_code=202)
    ctx = mcp_protocol.Ctx(client=request.headers.get("x-formcraft-client", "")[:100] or mcp_protocol.UNKNOWN_CLIENT, roots=_roots(request.headers.get("x-formcraft-roots")), session=session)
    key = (session, message.get("id") if isinstance(message, dict) else None)
    ctx.cancel = asyncio.Event()
    if isinstance(message, dict) and message.get("id") is not None:
        inflight[key] = ctx.cancel
    params = message.get("params") if isinstance(message, dict) and isinstance(message.get("params"), dict) else {}
    meta = params.get("_meta") if isinstance(params.get("_meta"), dict) else {}
    wants_stream = "text/event-stream" in request.headers.get("accept", "") and meta.get("progressToken") is not None and message.get("method") == "tools/call"
    if not wants_stream:
        async def watch() -> None:
            while not await request.is_disconnected():
                await asyncio.sleep(0.25)
            ctx.cancel.set()

        watcher = asyncio.create_task(watch())
        try:
            reply = await mcp_protocol.handle(message, ctx)
        finally:
            watcher.cancel()
            inflight.pop(key, None)
        return JSONResponse(reply) if reply is not None else Response(status_code=202)
    queue: asyncio.Queue = asyncio.Queue()

    async def emit(note: dict) -> None:
        await queue.put(note)

    ctx.emit = emit

    async def work() -> None:
        try:
            reply = await mcp_protocol.handle(message, ctx)
        except Exception:
            reply = mcp_protocol.fail(message.get("id"), mcp_protocol.INTERNAL, "The engine hit an unexpected error.")
        await queue.put((reply,))

    task = asyncio.create_task(work())

    async def stream():
        try:
            while True:
                item = await queue.get()
                if isinstance(item, tuple):
                    if item[0] is not None:
                        yield _frame(item[0])
                    return
                yield _frame(item)
        finally:
            inflight.pop(key, None)
            if not task.done():
                task.cancel()

    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"})


@router.get("/mcp")
async def get_mcp(request: Request):
    if not agents.check_bearer(request.headers.get("authorization")):
        return _unauthorized()
    queue: asyncio.Queue = asyncio.Queue(maxsize=64)
    agents.catalogue.listeners.add(queue)

    async def stream():
        try:
            yield ": open\n\n"
            while True:
                try:
                    note = await asyncio.wait_for(queue.get(), HEARTBEAT_SEC)
                except asyncio.TimeoutError:
                    yield ": heartbeat\n\n"
                    continue
                yield _frame(note)
        finally:
            agents.catalogue.listeners.discard(queue)

    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"})

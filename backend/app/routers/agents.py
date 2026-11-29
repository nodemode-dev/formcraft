from typing import Literal

from fastapi import APIRouter, Body, Depends, Query, Request, Response
from pydantic import BaseModel, StrictBool

from app.core import window_key
from app.core.errors import ApiError
from app.services import agents, mcp_tools

router = APIRouter()
WINDOW = [Depends(window_key.require)]


class Decision(BaseModel):
    allow: StrictBool
    remember: StrictBool = False
    scope: Literal["once", "session", "project", "allow"] = "once"
    project: str | None = None


@router.post("/agents/catalogue", dependencies=WINDOW)
def post_catalogue(body: dict = Body(...)):
    return agents.catalogue.set(body, mcp_tools.names())


@router.get("/agents/bridge/next", dependencies=WINDOW)
async def bridge_next(request: Request, wait: float = Query(25, ge=0, le=30), project: str | None = Query(None, max_length=200)):
    if project is not None:
        agents.set_window_project(project)
    item = await agents.bridge.next_item(wait, request.is_disconnected)
    if item is None:
        return Response(status_code=204)
    if await request.is_disconnected():
        agents.bridge.requeue(item)
        return Response(status_code=204)
    return item


@router.post("/agents/bridge/bye")
def bridge_bye():
    agents.bridge.bye()
    return Response(status_code=204)


@router.post("/agents/bridge/{item_id}/result", dependencies=WINDOW)
def bridge_result(item_id: str, body: dict = Body(...)):
    if not agents.bridge.result(item_id, body):
        raise ApiError(404, "call_not_found", "No pending call with that id.")
    return {"ok": True}


@router.post("/agents/approvals/{item_id}", dependencies=WINDOW)
def approval(item_id: str, body: Decision):
    if body.project is not None:
        agents.set_window_project(body.project)
    if not agents.bridge.decide(item_id, body.allow, body.remember, body.scope):
        raise ApiError(404, "approval_not_found", "No pending approval with that id.")
    return {"ok": True}


@router.get("/agents/state", dependencies=WINDOW)
def read_state():
    return agents.public_state()


@router.put("/agents/state", dependencies=WINDOW)
def write_state(body: dict = Body(...)):
    return agents.put_state(body)


@router.post("/agents/token/rotate", dependencies=WINDOW)
def rotate_token():
    return {"tokenPath": str(agents.rotate_token())}


@router.get("/agents/activity", dependencies=WINDOW)
def read_activity():
    return {"calls": agents.activity.list(), "max": agents.ACTIVITY_MAX}


@router.post("/agents/stop", dependencies=WINDOW)
def stop():
    return {"stopped": agents.bridge.stop()}

import asyncio
import json

from fastapi import APIRouter, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from app.core import window_key
from app.core.errors import ApiError
from app.services import agent_lookup, agent_programs, claude_code, settings, terminal

router = APIRouter(tags=["terminal"])
DOCK_CONTRACT = "2.3.1"
AGENTS_OFF = "Agents are off. Turn them on in Preferences, Agents, then try again."


class OpenBody(BaseModel):
    cols: int = 100
    rows: int = 30
    title: str | None = Field(None, max_length=60)
    cwd: str | None = Field(None, max_length=4096)


class SizeBody(BaseModel):
    cols: int
    rows: int


class ClaudeBody(BaseModel):
    prompt: str | None = Field(None, max_length=100_000)
    cols: int = 100
    rows: int = 30
    fresh: bool = False
    resume: str | None = Field(None, max_length=200)


class AgentBody(BaseModel):
    cols: int = 100
    rows: int = 30


class InstallBody(AgentBody):
    kind: str = Field(..., max_length=40)


def _session(sid: str) -> terminal.Session:
    try:
        return terminal.get(sid)
    except KeyError:
        raise ApiError(404, "terminal_not_found", "There is no such terminal.") from None


def _no_pty() -> None:
    if not terminal.available():
        raise ApiError(501, "no_pty", terminal.unavailable())


def _agents_on() -> None:
    if not settings.agents_allowed():
        raise ApiError(403, "agents_off", AGENTS_OFF)


@router.post("/window/key")
def claim_window_key() -> dict:
    key = window_key.claim()
    if key is None:
        raise ApiError(409, "window_key_claimed", "Another window already holds this engine's window key; use that window, or restart formcraft.")
    return {"key": key}


@router.post("/window/ticket")
def window_ticket(request: Request) -> dict:
    window_key.require(request)
    return {"ticket": window_key.ticket()}


@router.get("/terminal")
def list_terminals(request: Request) -> dict:
    window_key.require(request)
    return {"terminals": terminal.listing(), "pty": terminal.available(), "dock": DOCK_CONTRACT}


@router.post("/terminal")
async def open_terminal(body: OpenBody, request: Request) -> dict:
    window_key.require(request)
    _no_pty()
    terminal.bind(asyncio.get_running_loop())
    try:
        return (await run_in_threadpool(terminal.open_session, body.cwd, body.cols, body.rows, body.title)).describe()
    except FileNotFoundError as exc:
        raise ApiError(404, "folder_not_found", str(exc)) from None
    except OSError as exc:
        raise ApiError(500, "terminal_failed", f"The shell could not start: {exc}") from None


@router.post("/terminal/{sid}/resize")
def resize_terminal(sid: str, body: SizeBody, request: Request) -> dict:
    window_key.require(request)
    _session(sid)
    terminal.resize(sid, body.cols, body.rows)
    return {"ok": True}


@router.post("/terminal/{sid}/restart")
async def restart_terminal(sid: str, request: Request) -> dict:
    window_key.require(request)
    if _session(sid).kind != "shell":
        _agents_on()
    terminal.bind(asyncio.get_running_loop())
    try:
        return (await run_in_threadpool(terminal.restart, sid)).describe()
    except KeyError:
        raise ApiError(404, "terminal_not_found", "There is no such terminal.") from None
    except OSError as exc:
        raise ApiError(500, "terminal_failed", f"The program could not start again: {exc}") from None


@router.delete("/terminal/{sid}")
def close_terminal(sid: str, request: Request) -> dict:
    window_key.require(request)
    terminal.close(sid)
    return {"ok": True}


@router.get("/agent/status")
def agent_status(request: Request, fresh: bool = False) -> dict:
    window_key.require(request)
    return {**agent_programs.status(fresh), "agentsAllowed": settings.agents_allowed()}


@router.get("/agent/claude/status")
def claude_status(request: Request) -> dict:
    window_key.require(request)
    return claude_code.status()


@router.post("/agent/claude/open")
async def claude_open(body: ClaudeBody, request: Request) -> dict:
    window_key.require(request)
    _agents_on()
    _no_pty()
    terminal.bind(asyncio.get_running_loop())
    try:
        return await run_in_threadpool(claude_code.open_tab, body.prompt, body.cols, body.rows, body.fresh, body.resume)
    except LookupError as exc:
        raise ApiError(409, "not_installed", str(exc)) from None
    except agent_lookup.CommandLineRefused as exc:
        raise ApiError(409, "command_refused", str(exc)) from None
    except OSError as exc:
        raise ApiError(500, "terminal_failed", f"Claude Code could not start: {exc}") from None


@router.post("/agent/{kind}/open")
async def agent_open(kind: str, body: AgentBody, request: Request) -> dict:
    window_key.require(request)
    if kind not in agent_programs.PROGRAMS:
        raise ApiError(404, "no_such_agent", "There is no such agent program.")
    _agents_on()
    _no_pty()
    terminal.bind(asyncio.get_running_loop())
    try:
        return await run_in_threadpool(agent_programs.open_tab, kind, body.cols, body.rows)
    except LookupError as exc:
        raise ApiError(409, "not_installed", str(exc)) from None
    except agent_lookup.CommandLineRefused as exc:
        raise ApiError(409, "command_refused", str(exc)) from None
    except OSError as exc:
        raise ApiError(500, "terminal_failed", f"{agent_programs.PROGRAMS[kind]['title']} could not start: {exc}") from None


@router.post("/agents/install")
async def agents_install(body: InstallBody, request: Request) -> dict:
    window_key.require(request)
    if body.kind not in agent_programs.TITLES:
        raise ApiError(404, "no_such_agent", "There is no such agent program.")
    _no_pty()
    terminal.bind(asyncio.get_running_loop())
    try:
        return await run_in_threadpool(agent_programs.install_tab, body.kind, body.cols, body.rows)
    except LookupError as exc:
        raise ApiError(404, "no_install_command", str(exc)) from None
    except OSError as exc:
        raise ApiError(500, "terminal_failed", f"The installer for {agent_programs.TITLES[body.kind]} could not start: {exc}") from None


@router.websocket("/terminal/{sid}/stream")
async def attach(ws: WebSocket, sid: str) -> None:
    if not window_key.spend(ws.query_params.get("ticket", "")):
        await ws.close(code=4403)
        return
    await ws.accept()
    try:
        session = terminal.get(sid)
    except KeyError:
        await ws.close(code=4404)
        return
    terminal.bind(asyncio.get_running_loop())
    queue: asyncio.Queue = asyncio.Queue()
    session.subscribers.add(queue)

    async def outbound() -> None:
        await ws.send_text(session.scrollback())
        if not session.alive:
            await ws.send_bytes(json.dumps({"type": "exit"}).encode())
        while True:
            text = await queue.get()
            if text is None:
                await ws.send_bytes(json.dumps({"type": "exit"}).encode())
                continue
            await ws.send_text(text)

    sender = asyncio.create_task(outbound())
    try:
        while True:
            try:
                msg = json.loads(await ws.receive_text())
            except (KeyError, ValueError):
                continue
            if not isinstance(msg, dict):
                continue
            if msg.get("type") == "input" and session.alive:
                try:
                    terminal.write(sid, str(msg.get("data", "")))
                except (KeyError, OSError):
                    continue
            elif msg.get("type") == "resize":
                try:
                    terminal.resize(sid, int(msg.get("cols", 80)), int(msg.get("rows", 24)))
                except (KeyError, OSError, TypeError, ValueError):
                    continue
    except WebSocketDisconnect:
        pass
    finally:
        sender.cancel()
        session.subscribers.discard(queue)

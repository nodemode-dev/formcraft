import asyncio
import threading
import time
import uuid

from fastapi import APIRouter, Body, Depends

from app.core import window_key
from app.core.errors import ApiError
from app.services import providers, settings

STEPS = 12
KEEP = 8
IDLE = 1800.0
COMMANDS_MAX = 300
TOOL = "run_command"
SYSTEM = ("You are the assistant inside formcraft, a studio for AI images, video, audio, 3D models and worlds with canvases, "
          "3D scenes, a moodboard and a video editor. You act only through the tool "
          f"{TOOL}, which runs one of the window's own commands, the same ones its menus and keyboard shortcuts run. "
          "Nothing you run spends money: generation is started by the person. A command that is not possible now answers "
          "why; say so instead of trying again. Answer in short, plain sentences and say which commands you ran.")

router = APIRouter(dependencies=[Depends(window_key.require)])
_talks: dict[str, dict] = {}
_lock = threading.Lock()


def stored() -> tuple[dict, dict]:
    data = providers.normalised(settings.section("providers"))
    raw = settings.section("assistant")
    return data, {"enabled": bool(raw.get("enabled")) if isinstance(raw, dict) else False}


def _view(data: dict, assistant: dict) -> dict:
    return {"providers": data, "assistant": assistant, "keys": providers.key_views(data),
            "presets": [{"id": p.id, "name": p.name, "base_url": p.base_url, "local": p.local} for p in providers.PRESETS]}


@router.get("/providers")
def read() -> dict:
    data, assistant = stored()
    return _view(data, assistant)


@router.put("/providers")
def write(body: dict = Body(...)) -> dict:
    data, assistant = stored()
    if "providers" in body:
        data = providers.normalised(body["providers"])
        try:
            providers.check(data)
        except providers.ProviderError as exc:
            raise ApiError(400, "invalid_provider", str(exc)) from None
        settings.set_section("providers", data)
    if isinstance(body.get("assistant"), dict):
        assistant = {"enabled": body["assistant"].get("enabled") is True}
        settings.set_section("assistant", assistant)
    return _view(data, assistant)


@router.post("/providers/key")
def set_key(body: dict = Body(...)) -> dict:
    data, assistant = stored()
    pid = str(body.get("id") or "")
    if not providers.find(data, pid):
        raise ApiError(404, "unknown_provider", "There is no such provider.")
    try:
        if body.get("key"):
            providers.key_set(pid, str(body["key"]))
        else:
            providers.key_clear(pid)
    except providers.ProviderError as exc:
        raise ApiError(400, "invalid_key", str(exc)) from None
    return _view(data, assistant)


@router.post("/providers/models")
async def list_models(body: dict = Body(...)) -> dict:
    data, _ = stored()
    p = providers.find(data, str(body.get("id") or ""))
    if p is None:
        raise ApiError(404, "unknown_provider", "There is no such provider.")
    try:
        return {"models": await asyncio.to_thread(providers.models, p)}
    except providers.ProviderError as exc:
        raise ApiError(502, "provider_unreachable", str(exc)) from None


@router.get("/providers/ollama")
async def ollama() -> dict:
    data, _ = stored()
    p = providers.find(data, "ollama") or {}
    answers = await asyncio.to_thread(providers.answers, p) if p.get("base_url") else False
    return {"address": p.get("base_url") or "", "answers": answers, "model": p.get("model") or "", "active": data["active"] == "ollama"}


def _tool(commands: list[dict]) -> dict:
    ids = [c["id"] for c in commands]
    lines = "\n".join(f"- {c['id']}: {c['label']}{' (' + c['group'] + ')' if c['group'] else ''}{' [not possible now]' if not c['enabled'] else ''}" for c in commands)
    return {"name": TOOL, "description": f"Run one of formcraft's commands by its id. The commands:\n{lines}"[:16000],
            "schema": {"type": "object", "properties": {"id": {"type": "string", "enum": ids, "description": "The command's id."}}, "required": ["id"]}}


def _commands(raw: object) -> list[dict]:
    out = []
    for c in raw if isinstance(raw, list) else []:
        if isinstance(c, dict) and isinstance(c.get("id"), str) and c["id"]:
            out.append({"id": c["id"][:80], "label": str(c.get("label") or "")[:200], "group": str(c.get("group") or "")[:60], "enabled": c.get("enabled") is not False})
    return out[:COMMANDS_MAX]


def _tidy() -> None:
    now = time.monotonic()
    for key in [k for k, v in _talks.items() if now - v["at"] > IDLE]:
        _talks.pop(key, None)
    while len(_talks) > KEEP:
        _talks.pop(min(_talks, key=lambda k: _talks[k]["at"]), None)


async def _turn(key: str, held: dict) -> dict:
    p = held["provider"]
    if held["steps"] >= STEPS:
        with _lock:
            _talks.pop(key, None)
        return {"conversation": None, "text": "Stopped after the most steps one question may take; ask again to go on.", "calls": [], "provider": p["name"], "model": p["model"]}
    held["steps"] += 1
    try:
        text, calls = await asyncio.to_thread(held["talk"].step)
    except providers.ProviderError as exc:
        with _lock:
            _talks.pop(key, None)
        raise ApiError(502, "provider_failed", str(exc)) from None
    held["calls"] = {c["id"]: c for c in calls}
    held["at"] = time.monotonic()
    if not calls:
        with _lock:
            _talks.pop(key, None)
    return {"conversation": key if calls else None, "text": text, "calls": [{"id": c["id"], "command": str(c["args"].get("id") or "")} for c in calls],
            "provider": p["name"], "model": p["model"]}


@router.post("/assistant/ask")
async def ask(body: dict = Body(...)) -> dict:
    question = str(body.get("question") or "").strip()[:8000]
    if not question:
        raise ApiError(400, "empty_question", "Ask a question.")
    data, assistant = stored()
    if not assistant["enabled"]:
        raise ApiError(409, "assistant_off", "The assistant is off. Turn it on in Preferences, Providers.")
    commands = _commands(body.get("commands"))
    if not commands:
        raise ApiError(400, "no_commands", "The window sent no commands.")
    p = providers.find(data)
    try:
        talk = providers.Conversation(p, SYSTEM, question, [_tool(commands)])
    except providers.ProviderError as exc:
        raise ApiError(400, "no_model", str(exc)) from None
    key = uuid.uuid4().hex
    held = {"talk": talk, "provider": p, "steps": 0, "calls": {}, "at": time.monotonic()}
    with _lock:
        _tidy()
        _talks[key] = held
    return await _turn(key, held)


@router.post("/assistant/answer")
async def answer(body: dict = Body(...)) -> dict:
    key = str(body.get("conversation") or "")
    with _lock:
        held = _talks.get(key)
    if held is None:
        raise ApiError(404, "conversation_ended", "That conversation has ended; ask again.")
    given = {str(r.get("id")): str(r.get("text") or "")[:4000] for r in body.get("results") or [] if isinstance(r, dict)}
    held["talk"].answer([(call, given.get(cid, "The window did not run this command.")) for cid, call in held["calls"].items()])
    return await _turn(key, held)

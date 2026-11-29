from __future__ import annotations

import asyncio
import hmac
import logging
import os
import re
import secrets
import threading
import time
import uuid
from collections import deque
from pathlib import Path

from app.core import config, durable
from app.services.mcp_protocol import ToolError

log = logging.getLogger("formcraft.agents")

TOKEN_NAME = "agent.token"
STATE_NAME = "agents.json"
GONE_SEC = 40
GRACE_SEC = 2.0
APPROVAL_SEC = 120
CALL_SEC = 90
POLICIES = ("allow", "ask", "deny")
DEFAULT_POLICY = "ask"
PRICED_KEY = "generate<="
REPLACE_DOC_KEY = "projects_update:doc"
NEVER_REMEMBERED = ("generate", REPLACE_DOC_KEY)
ACTIVITY_MAX = 200
NAME_RE = re.compile(r"^[A-Za-z0-9_.-]{1,128}$")
BLOCKED_PREFIXES = ("keys_", "key_", "settings_", "encode_", "cover_", "agents_", "agent_")
LONG_CALLS = {"edit_export": 900, "scene_capture": 180}
_lock = threading.RLock()


def token_path() -> Path:
    return config.data_dir() / TOKEN_NAME


def _write_token(value: str) -> None:
    path = token_path()
    temporary = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
        fd = os.open(temporary, flags, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(value)
        try:
            os.chmod(temporary, 0o600)
        except OSError:
            pass
        os.replace(temporary, path)
    finally:
        try:
            temporary.unlink()
        except OSError:
            pass


def ensure_token() -> str:
    with _lock:
        current = read_token()
        if current:
            return current
        value = secrets.token_urlsafe(32)
        _write_token(value)
        return value


def read_token() -> str:
    try:
        return token_path().read_text(encoding="utf-8").strip()
    except OSError:
        return ""


def rotate_token() -> Path:
    with _lock:
        _write_token(secrets.token_urlsafe(32))
    return token_path()


def check_bearer(header: str | None) -> bool:
    if not header or not header.lower().startswith("bearer "):
        return False
    given = header[7:].strip()
    expected = read_token()
    return bool(expected) and hmac.compare_digest(given.encode(), expected.encode())


def _state_file() -> Path:
    return config.subdir("settings") / STATE_NAME


def _load() -> dict:
    data = durable.read_json(_state_file(), {})
    if not isinstance(data, dict):
        data = {}
    policies = {k: v for k, v in (data.get("policies") or {}).items() if isinstance(k, str) and v in POLICIES} if isinstance(data.get("policies"), dict) else {}
    remembered = {k: [t for t in v if isinstance(t, str)] for k, v in (data.get("remembered") or {}).items() if isinstance(v, list)} if isinstance(data.get("remembered"), dict) else {}
    return {"policies": policies, "remembered": remembered}


def _save(state: dict) -> None:
    durable.write_json(_state_file(), {"version": 1, **state})


_seen: dict[str, float] = {}


def touch_client(name: str) -> None:
    _seen[name] = time.time()


def policy_for(client: str) -> str:
    with _lock:
        return _load()["policies"].get(client, DEFAULT_POLICY)


def _bound(item: str) -> float | None:
    if not item.startswith(PRICED_KEY):
        return None
    try:
        return float(item[len(PRICED_KEY):])
    except ValueError:
        return None


def priced_key(key: str, cost) -> str:
    if key != "generate" or isinstance(cost, bool) or not isinstance(cost, (int, float)):
        return key
    return f"{PRICED_KEY}{float(cost)!r}"


def remembered(client: str, tool: str) -> bool:
    with _lock:
        items = _load()["remembered"].get(client, [])
    bound = _bound(tool)
    if bound is not None:
        return any(b is not None and bound <= b + 1e-9 for b in map(_bound, items))
    return rememberable(tool) and tool in items


def rememberable(key: str) -> bool:
    return key not in NEVER_REMEMBERED


def approval_key(tool: str, args: dict) -> str:
    from app.services import mcp_tools

    if tool == "command_run":
        return f"{tool}:{args.get('id')}"
    if tool == "projects_update":
        return REPLACE_DOC_KEY if "doc" in args else tool
    if callable(mcp_tools.TOOLS.get(tool, {}).get("risky")):
        return f"{tool}:{args.get('path') or args.get('dir') or ''}"
    return tool


def remember(client: str, tool: str) -> None:
    if not rememberable(tool):
        return
    with _lock:
        state = _load()
        items = state["remembered"].setdefault(client, [])
        if tool not in items:
            items.append(tool)
            _save(state)


def public_state() -> dict:
    from app.services import settings

    with _lock:
        state = _load()
    names = sorted(set(state["policies"]) | set(_seen))
    clients = [{"name": n, "policy": state["policies"].get(n, DEFAULT_POLICY), "lastSeen": _seen.get(n), "remembered": state["remembered"].get(n, [])} for n in names]
    return {
        "allowed": settings.agents_allowed(),
        "policies": state["policies"],
        "clients": clients,
        "windowConnected": bridge.connected(),
        "tokenPath": str(token_path()),
        "defaultPolicy": DEFAULT_POLICY,
    }


def put_state(body: dict) -> dict:
    from app.core.errors import ApiError
    from app.services import settings

    if not isinstance(body, dict):
        raise ApiError(400, "invalid_request", "The body must be an object.")
    if "allowed" in body:
        if not isinstance(body["allowed"], bool):
            raise ApiError(400, "invalid_setting", "allowed must be true or false.")
        settings.update({"agentsAllowed": body["allowed"]})
    if "policies" in body:
        policies = body["policies"]
        if not isinstance(policies, dict) or not all(isinstance(k, str) and 0 < len(k) <= 100 and v in POLICIES for k, v in policies.items()):
            raise ApiError(400, "invalid_setting", "policies must map a client name to allow, ask or deny.")
        with _lock:
            state = _load()
            state["policies"] = dict(policies)
            if body.get("forget") is True:
                state["remembered"] = {}
            _save(state)
    elif body.get("forget") is True:
        with _lock:
            state = _load()
            state["remembered"] = {}
            _save(state)
    return public_state()


class Activity:
    def __init__(self) -> None:
        self.items: deque = deque(maxlen=ACTIVITY_MAX)

    def add(self, client: str, tool: str, status: str, ms: int) -> None:
        self.items.append({"at": time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime()) + "Z", "client": client, "tool": tool, "status": status, "ms": ms})

    def list(self) -> list[dict]:
        return list(self.items)[::-1]


activity = Activity()


class Bridge:
    def __init__(self) -> None:
        self.queue: deque = deque()
        self.wake = asyncio.Event()
        self.calls: dict[str, asyncio.Future] = {}
        self.approvals: dict[str, tuple] = {}
        self.until = 0.0
        self.last_start = 0.0
        self.closed = 0.0
        self.polling = 0
        self.epoch = 0

    def connected(self) -> bool:
        if self.polling > 0 and self.last_start >= self.closed:
            return True
        return time.monotonic() < self.until

    def bye(self) -> None:
        now = time.monotonic()
        self.closed = now
        self.until = now + GRACE_SEC

    def requeue(self, item: dict) -> None:
        kind = item.get("kind")
        if (kind == "call" and item.get("id") not in self.calls) or (kind == "approval" and item.get("id") not in self.approvals):
            return
        self.queue.appendleft(item)
        self.wake.set()

    async def next_item(self, wait: float, gone=None):
        start = time.monotonic()
        self.last_start = start
        self.polling += 1
        left = False
        try:
            end = start + wait
            while True:
                if gone is not None and await gone():
                    left = True
                    return None
                if self.queue:
                    return self.queue.popleft()
                remaining = end - time.monotonic()
                if remaining <= 0:
                    return None
                self.wake.clear()
                try:
                    await asyncio.wait_for(self.wake.wait(), min(remaining, 0.25))
                except asyncio.TimeoutError:
                    pass
        except asyncio.CancelledError:
            left = True
            raise
        finally:
            self.polling -= 1
            now = time.monotonic()
            if left:
                if self.polling == 0:
                    self.until = min(self.until, now + GRACE_SEC) if self.closed > start else now + GRACE_SEC
            elif start >= self.closed:
                self.until = now + GONE_SEC

    def _put(self, item: dict) -> None:
        self.queue.append(item)
        self.wake.set()

    def _drop(self, item_id: str) -> None:
        for item in list(self.queue):
            if item.get("id") == item_id:
                self.queue.remove(item)

    async def call(self, tool: str, args: dict, client: str, ctx=None) -> dict:
        if not self.connected():
            raise ToolError("window_required", "This tool runs in the FormCraft window and the window is not open. Open FormCraft, then call again.")
        item_id = uuid.uuid4().hex
        future = asyncio.get_running_loop().create_future()
        self.calls[item_id] = future
        self._put({"kind": "call", "id": item_id, "tool": tool, "args": args, "client": client})
        limit = LONG_CALLS.get(tool, CALL_SEC)
        end = time.monotonic() + limit
        try:
            while True:
                done, _ = await asyncio.wait({future}, timeout=0.25)
                if done:
                    return future.result()
                if ctx is not None and ctx.cancelled:
                    raise ToolError("cancelled", "The call was cancelled.")
                if not self.connected():
                    raise ToolError("window_required", "The FormCraft window went away before the call finished.")
                if time.monotonic() > end:
                    raise ToolError("window_timeout", f"The window did not answer within {limit} seconds.")
        finally:
            self.calls.pop(item_id, None)
            self._drop(item_id)
            if not future.done():
                future.cancel()

    def result(self, item_id: str, body: dict) -> bool:
        future = self.calls.get(item_id)
        if future is None or future.done():
            return False
        if body.get("ok") is True and isinstance(body.get("result"), dict):
            result = body["result"]
            out = {"text": str(result.get("text") or ""), "structured": result.get("structured"), "images": [i for i in (result.get("images") or []) if isinstance(i, dict) and isinstance(i.get("mime"), str) and isinstance(i.get("base64"), str)]}
            if not out["text"] and out["structured"] is None:
                out["text"] = "Done."
            future.set_result(out)
        else:
            error = body.get("error") if isinstance(body.get("error"), dict) else {}
            future.set_exception(ToolError(str(error.get("code") or "window_error")[:64], str(error.get("message") or "The window could not run that.")[:500]))
        return True

    def _withdraw(self, item_id: str) -> None:
        entry = self.approvals.get(item_id)
        if entry is not None and not entry[0].done():
            entry[0].set_result(False)
        if any(i.get("id") == item_id for i in self.queue):
            self._drop(item_id)
        else:
            self._put({"kind": "withdraw", "id": item_id})

    async def ask(self, client: str, tool: str, args: dict, cost, ctx=None) -> None:
        if not self.connected():
            raise ToolError("window_required", f"{tool} needs your approval in the FormCraft window and the window is not open. Open FormCraft, then call again.")
        item_id = uuid.uuid4().hex
        future = asyncio.get_running_loop().create_future()
        key = priced_key(approval_key(tool, args), cost)
        self.approvals[item_id] = (future, client, key)
        item = {"kind": "approval", "id": item_id, "tool": tool, "args": args, "client": client, "rememberable": rememberable(key)}
        if cost is not None:
            item["costUsd"] = cost
        self._put(item)
        end = time.monotonic() + APPROVAL_SEC
        try:
            while True:
                done, _ = await asyncio.wait({future}, timeout=0.25)
                if done:
                    allowed = future.result()
                    break
                if ctx is not None and ctx.cancelled:
                    self._withdraw(item_id)
                    raise ToolError("cancelled", f"The request for {tool} was cancelled.")
                if time.monotonic() > end:
                    self._withdraw(item_id)
                    raise ToolError("approval_timeout", f"No answer within {APPROVAL_SEC} seconds, so {tool} did not run.")
        except asyncio.CancelledError:
            self._withdraw(item_id)
            raise
        finally:
            self.approvals.pop(item_id, None)
        if not allowed:
            raise ToolError("approval_denied", f"The owner declined {tool}.")

    def decide(self, item_id: str, allow: bool, remember_it: bool) -> bool:
        entry = self.approvals.get(item_id)
        if entry is None or entry[0].done():
            return False
        if allow and remember_it:
            remember(entry[1], entry[2])
        entry[0].set_result(bool(allow))
        return True

    def stop(self) -> int:
        count = 0
        self.epoch += 1
        self.queue.clear()
        for future in list(self.calls.values()):
            if not future.done():
                future.set_exception(ToolError("stopped", "The owner stopped agent work."))
                count += 1
        for future, _, _ in list(self.approvals.values()):
            if not future.done():
                future.set_result(False)
                count += 1
        return count


bridge = Bridge()


async def ask(client: str, tool: str, args: dict, cost, ctx=None) -> None:
    await bridge.ask(client, tool, args, cost, ctx)


class Catalogue:
    def __init__(self) -> None:
        self.tools: dict[str, dict] = {}
        self.commands: list[dict] = []
        self.version = 0
        self.listeners: set[asyncio.Queue] = set()

    def set(self, body: dict, reserved: set[str]) -> dict:
        from app.core.errors import ApiError

        if not isinstance(body, dict):
            raise ApiError(400, "invalid_request", "The body must be an object.")
        tools: dict[str, dict] = {}
        for raw in body.get("tools") or []:
            if not isinstance(raw, dict):
                continue
            name = raw.get("name")
            if not isinstance(name, str) or not NAME_RE.match(name) or name in reserved or name.startswith(BLOCKED_PREFIXES):
                continue
            schema = raw.get("inputSchema") if isinstance(raw.get("inputSchema"), dict) else {"type": "object", "additionalProperties": False}
            entry = {
                "name": name,
                "title": str(raw.get("title") or name)[:120],
                "description": str(raw.get("description") or "")[:4000],
                "inputSchema": schema,
                "annotations": _hints(raw.get("annotations")),
                "studio": str(raw.get("studio") or "")[:40],
            }
            if isinstance(raw.get("outputSchema"), dict):
                entry["outputSchema"] = raw["outputSchema"]
            tools[name] = entry
        commands = []
        for raw in body.get("commands") or []:
            if isinstance(raw, dict) and isinstance(raw.get("id"), str):
                commands.append({k: raw[k] for k in ("id", "label", "group", "studio", "description", "params", "mutates", "risky") if k in raw})
        changed = tools != self.tools or commands != self.commands
        self.tools, self.commands = tools, commands[:2000]
        if changed:
            self.version += 1
            for queue in list(self.listeners):
                try:
                    queue.put_nowait({"jsonrpc": "2.0", "method": "notifications/tools/list_changed"})
                except asyncio.QueueFull:
                    pass
        return {"tools": len(tools), "commands": len(self.commands), "version": self.version}


def _hints(raw) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    out = {"readOnlyHint": bool(raw.get("readOnlyHint", False)), "destructiveHint": bool(raw.get("destructiveHint", True)), "idempotentHint": bool(raw.get("idempotentHint", False)), "openWorldHint": bool(raw.get("openWorldHint", False))}
    if out["readOnlyHint"]:
        out["destructiveHint"] = False
    if isinstance(raw.get("title"), str):
        out["title"] = raw["title"][:120]
    return out


catalogue = Catalogue()


def window_tools() -> list[dict]:
    return [catalogue.tools[name] for name in sorted(catalogue.tools)]


WINDOW_TOOL_NAMES = frozenset((
    "board_state", "board_add_items", "canvas_state", "canvas_add_image", "commands_list", "command_describe", "command_run",
    "studio_state", "studio_open", "edit_state", "edit_add_media", "edit_add_text", "edit_move", "edit_trim", "edit_split",
    "edit_remove", "edit_set_param", "edit_toggle_key", "edit_set_speed", "edit_add_effect", "edit_set_mask", "edit_bookmark",
    "edit_settings", "edit_undo", "edit_redo", "edit_export", "scene_state", "scene_add", "scene_update", "scene_capture",
))


def window_tool(name: str) -> dict | None:
    return catalogue.tools.get(name)


def window_risky(name: str, args: dict) -> bool:
    if name != "command_run":
        return False
    for command in catalogue.commands:
        if command.get("id") == args.get("id"):
            return bool(command.get("risky"))
    return False

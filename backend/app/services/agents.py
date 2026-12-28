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
POLICIES = ("allow", "session", "ask", "deny")
LEVELS = ("ask", "session", "project", "allow", "deny")
DEFAULT_POLICY = "ask"
PRICED_KEY = "generate<="
RISK_KEY = "risk:"
WINDOW_KEY = "window"
SCOPES = ("once", "session", "project", "allow")
SPEND_MAX = 1000.0
ACTIVITY_MAX = 200
NAME_RE = re.compile(r"^[A-Za-z0-9_.-]{1,128}$")
BLOCKED_PREFIXES = ("keys_", "key_", "settings_", "encode_", "cover_", "agents_", "agent_")
LONG_CALLS = {"edit_export": 900, "scene_capture": 180, "scene_export": 900, "scene_character_create": 300, "scene_character_shape": 300, "scene_character_export": 900, "scene_save": 180, "scene_open": 180, "scene_record_start": 120}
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
    projects: dict[str, dict] = {}
    for pid, raw in (data.get("projects") or {}).items() if isinstance(data.get("projects"), dict) else ():
        if isinstance(pid, str) and isinstance(raw, dict) and isinstance(raw.get("clients"), list):
            clients = [c for c in raw["clients"] if isinstance(c, str)]
            if clients:
                projects[pid] = {"name": str(raw.get("name") or "")[:200], "clients": clients}
    raw_spend = data.get("spend") if isinstance(data.get("spend"), dict) else {}
    limit = raw_spend.get("limitUsd")
    limit = float(limit) if isinstance(limit, (int, float)) and not isinstance(limit, bool) and 0 <= limit <= SPEND_MAX else 0.0
    spend = {"on": raw_spend.get("on") is True and limit > 0, "limitUsd": limit}
    return {"policies": policies, "remembered": remembered, "projects": projects, "spend": spend}


def _save(state: dict) -> None:
    durable.write_json(_state_file(), {"version": 1, **state})


_seen: dict[str, float] = {}
_session_all: set[str] = set()
_session_keys: dict[str, set[str]] = {}


def touch_client(name: str) -> None:
    _seen[name] = time.time()


_window_project: dict = {}


def set_window_project(project_id: str | None) -> None:
    _window_project["id"] = (project_id or "").strip() or None


def current_project() -> dict | None:
    from app.services import projects

    try:
        if "id" in _window_project:
            pid = _window_project["id"]
            return {"id": pid, "name": projects.get_summary(pid)["name"]} if pid else None
        items = projects.list_projects(None)
    except Exception:
        log.debug("current project lookup failed", exc_info=True)
        return None
    return {"id": items[0]["id"], "name": items[0]["name"]} if items else None


def level_for(client: str, state: dict | None = None, project: dict | None = None) -> str:
    state = state if state is not None else _load()
    policy = state["policies"].get(client, DEFAULT_POLICY)
    if policy in ("deny", "allow"):
        return policy
    if project is not None and client in state["projects"].get(project["id"], {}).get("clients", ()):
        return "project"
    return policy


def policy_for(client: str) -> str:
    with _lock:
        return "deny" if _load()["policies"].get(client) == "deny" else "ask"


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


def risk_of(key: str) -> str:
    if key == "generate" or _bound(key) is not None:
        return "spend"
    return "risky" if key.startswith(RISK_KEY) else "normal"


def _keepable(key: str) -> bool:
    risk = risk_of(key)
    return (risk == "spend" and key != "generate") or risk == "normal" or key.startswith(f"{RISK_KEY}command_run:")


def remembered(client: str, tool: str) -> bool:
    project = current_project()
    with _lock:
        state = _load()
        items = [*state["remembered"].get(client, []), *_session_keys.get(client, ())]
        level = level_for(client, state, project)
        spend = state["spend"]
        everyone = client in _session_all
    risk = risk_of(tool)
    if risk == "spend":
        bound = _bound(tool)
        if bound is None:
            return False
        if spend["on"] and bound <= spend["limitUsd"] + 1e-9:
            return True
        return any(b is not None and bound <= b + 1e-9 for b in map(_bound, items))
    if risk == "risky":
        return _keepable(tool) and tool in items
    return tool in items or everyone or level in ("allow", "project")


def approval_key(tool: str, args: dict) -> str:
    from app.services import mcp_tools

    if mcp_tools.get(tool) is None:
        if tool == "command_run" and window_risky(tool, args):
            return f"{RISK_KEY}command_run:{args.get('id')}"
        return WINDOW_KEY
    if tool == "generate":
        return tool
    if mcp_tools.is_risky(tool, args):
        if callable(mcp_tools.TOOLS.get(tool, {}).get("risky")):
            return f"{RISK_KEY}{tool}:{args.get('path') or args.get('dir') or ''}"
        return f"{RISK_KEY}{tool}"
    return tool


def remember(client: str, tool: str) -> None:
    if not _keepable(tool):
        return
    with _lock:
        state = _load()
        items = state["remembered"].setdefault(client, [])
        if tool not in items:
            items.append(tool)
            _save(state)


def grant(client: str, key: str, scope: str) -> None:
    risk = risk_of(key)
    with _lock:
        if scope == "session":
            if risk == "normal":
                _session_all.add(client)
            elif _keepable(key):
                _session_keys.setdefault(client, set()).add(key)
            return
        if scope == "once":
            state = _load()
            if risk == "normal" and level_for(client, state) == "session":
                _session_keys.setdefault(client, set()).add(key)
            return
    if risk != "normal":
        return
    if scope == "project":
        project = current_project()
        if project is None:
            return
        with _lock:
            state = _load()
            entry = state["projects"].setdefault(project["id"], {"name": project["name"], "clients": []})
            entry["name"] = project["name"]
            if client not in entry["clients"]:
                entry["clients"].append(client)
            _save(state)
    elif scope == "allow":
        with _lock:
            state = _load()
            state["policies"][client] = "allow"
            _save(state)


def key_label(key: str) -> str:
    if key == WINDOW_KEY:
        return "Window actions"
    bound = _bound(key)
    if bound is not None:
        return f"Generations up to ${bound:.2f}"
    if key.startswith(f"{RISK_KEY}command_run:"):
        command = key[len(f"{RISK_KEY}command_run:"):]
        return next((str(c.get("label") or command) for c in catalogue.commands if c.get("id") == command), command)
    from app.services import mcp_tools

    found = mcp_tools.get(key)
    return str(found.get("title") or key) if found else key


def _project_name(pid: str, stored: str) -> str:
    from app.services import projects

    try:
        return projects.get_summary(pid)["name"]
    except Exception:
        return stored


def _grants(state: dict) -> list[dict]:
    out: list[dict] = []
    for client, policy in sorted(state["policies"].items()):
        if policy == "allow":
            out.append({"client": client, "scope": "allow", "key": "*", "label": "Always allow everywhere"})
    for pid, entry in sorted(state["projects"].items()):
        for client in entry["clients"]:
            out.append({"client": client, "scope": "project", "key": pid, "label": "Always allow in this project", "project": _project_name(pid, entry["name"])})
    for client, items in sorted(state["remembered"].items()):
        for key in items:
            if _keepable(key):
                out.append({"client": client, "scope": "remembered", "key": key, "label": key_label(key)})
    for client in sorted(_session_all):
        out.append({"client": client, "scope": "session", "key": "*", "label": "Not asking for this session"})
    for client, keys in sorted(_session_keys.items()):
        for key in sorted(keys):
            out.append({"client": client, "scope": "session", "key": key, "label": key_label(key)})
    return out


def revoke(body: dict) -> None:
    client, scope, key = body.get("client"), body.get("scope"), body.get("key")
    if not isinstance(client, str) or not isinstance(key, str):
        return
    with _lock:
        if scope == "session":
            if key == "*":
                _session_all.discard(client)
            else:
                _session_keys.get(client, set()).discard(key)
            return
        state = _load()
        if scope == "allow" and state["policies"].get(client) == "allow":
            state["policies"][client] = DEFAULT_POLICY
        elif scope == "project" and key in state["projects"]:
            entry = state["projects"][key]
            entry["clients"] = [c for c in entry["clients"] if c != client]
            if not entry["clients"]:
                del state["projects"][key]
        elif scope == "remembered":
            state["remembered"][client] = [k for k in state["remembered"].get(client, []) if k != key]
            if not state["remembered"][client]:
                del state["remembered"][client]
        else:
            return
        _save(state)


def set_level(client: str, level: str) -> None:
    project = current_project()
    with _lock:
        state = _load()
        if level == "project":
            if project is None:
                return
            if state["policies"].get(client) == "allow":
                state["policies"][client] = DEFAULT_POLICY
            entry = state["projects"].setdefault(project["id"], {"name": project["name"], "clients": []})
            if client not in entry["clients"]:
                entry["clients"].append(client)
        else:
            state["policies"][client] = level
            if project is not None and project["id"] in state["projects"]:
                entry = state["projects"][project["id"]]
                entry["clients"] = [c for c in entry["clients"] if c != client]
                if not entry["clients"]:
                    del state["projects"][project["id"]]
            if level in ("ask", "deny"):
                _session_all.discard(client)
                _session_keys.pop(client, None)
        _save(state)


def public_state() -> dict:
    from app.services import settings

    project = current_project()
    with _lock:
        state = _load()
        names = sorted(set(state["policies"]) | set(_seen) | {c for e in state["projects"].values() for c in e["clients"]})
        clients = [{"name": n, "policy": state["policies"].get(n, DEFAULT_POLICY), "level": level_for(n, state, project), "lastSeen": _seen.get(n), "remembered": state["remembered"].get(n, [])} for n in names]
        grants = _grants(state)
    return {
        "allowed": settings.agents_allowed(),
        "policies": state["policies"],
        "clients": clients,
        "grants": grants,
        "spend": state["spend"],
        "project": project,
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
            raise ApiError(400, "invalid_setting", "policies must map a client name to allow, session, ask or deny.")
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
    if "level" in body:
        level = body["level"]
        if not isinstance(level, dict) or not isinstance(level.get("client"), str) or not 0 < len(level["client"]) <= 100 or level.get("level") not in LEVELS:
            raise ApiError(400, "invalid_setting", "level must name a client and one of ask, session, project, allow or deny.")
        if level["level"] == "project" and current_project() is None:
            raise ApiError(409, "no_project", "Open or save a project first, then allow it for this project.")
        set_level(level["client"], level["level"])
    if "spend" in body:
        spend = body["spend"]
        limit = spend.get("limitUsd") if isinstance(spend, dict) else None
        if not isinstance(spend, dict) or not isinstance(spend.get("on"), bool) or isinstance(limit, bool) or not isinstance(limit, (int, float)) or not 0 <= limit <= SPEND_MAX:
            raise ApiError(400, "invalid_setting", f"spend needs on (true or false) and limitUsd from 0 to {SPEND_MAX:g}.")
        with _lock:
            state = _load()
            state["spend"] = {"on": spend["on"] and limit > 0, "limitUsd": float(limit)}
            _save(state)
    if "revoke" in body:
        if not isinstance(body["revoke"], dict):
            raise ApiError(400, "invalid_setting", "revoke must be an object.")
        revoke(body["revoke"])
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
        self.asked: dict[str, dict] = {}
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
        queued = {i.get("id") for i in self.queue}
        for item_id, item in self.asked.items():
            entry = self.approvals.get(item_id)
            if item_id not in queued and entry is not None and not entry[0].done():
                self.queue.append(item)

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
                if self.queue and start >= self.closed:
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
        project = current_project()
        with _lock:
            level = level_for(client, _load(), project)
        item = {"kind": "approval", "id": item_id, "tool": tool, "args": args, "client": client, "title": action_title(tool, args), "risk": risk_of(key), "keepable": _keepable(key), "level": level, "project": project}
        if cost is not None:
            item["costUsd"] = cost
        self.asked[item_id] = item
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
            self.asked.pop(item_id, None)
        if not allowed:
            raise ToolError("approval_denied", f"The owner declined {tool}.")

    def decide(self, item_id: str, allow: bool, remember_it: bool, scope: str = "once") -> bool:
        entry = self.approvals.get(item_id)
        if entry is None or entry[0].done():
            return False
        if allow and remember_it:
            remember(entry[1], entry[2])
        if allow:
            grant(entry[1], entry[2], scope if scope in SCOPES else "once")
        entry[0].set_result(bool(allow))
        if allow:
            self._sweep(entry[1])
        return True

    def _sweep(self, client: str) -> None:
        for other_id, (future, who, key) in list(self.approvals.items()):
            if who != client or future.done() or not remembered(who, key):
                continue
            future.set_result(True)
            if any(i.get("id") == other_id for i in self.queue):
                self._drop(other_id)
            else:
                self._put({"kind": "withdraw", "id": other_id})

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
    "scene_list_objects", "scene_add_many", "scene_delete", "scene_select", "scene_group", "scene_ungroup", "scene_camera",
    "scene_kit_list", "scene_character_get", "scene_character_set", "scene_character_pose", "scene_character_clip", "scene_character_attach",
    "scene_character_create", "scene_character_shape", "scene_base_mesh_add", "scene_character_export", "scene_send_formshot",
    "scene_mode", "scene_timeline_get", "scene_keys_set", "scene_keys_delete", "scene_timeline_set",
    "scene_schema", "scene_record_start", "scene_record_status", "scene_record_stop", "scene_save", "scene_export", "scene_open",
))


def window_tool(name: str) -> dict | None:
    return catalogue.tools.get(name)


def action_title(name: str, args: dict) -> str:
    from app.services import mcp_tools

    if name == "command_run":
        for command in catalogue.commands:
            if command.get("id") == args.get("id"):
                return str(command.get("label") or args.get("id"))[:120]
        return str(args.get("id") or name)[:120]
    found = mcp_tools.get(name) or catalogue.tools.get(name) or {}
    return str(found.get("title") or name)[:120]


def window_risky(name: str, args: dict) -> bool:
    if name != "command_run":
        return False
    for command in catalogue.commands:
        if command.get("id") == args.get("id"):
            return bool(command.get("risky"))
    return False

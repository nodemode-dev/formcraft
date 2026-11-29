from __future__ import annotations

import json
import logging
import time

log = logging.getLogger("formcraft.mcp")

MODERN = "2026-07-28"
LEGACY = "2025-11-25"
VERSIONS = (MODERN, LEGACY)
PV = "io.modelcontextprotocol/protocolVersion"
CC = "io.modelcontextprotocol/clientCapabilities"
CI = "io.modelcontextprotocol/clientInfo"
SI = "io.modelcontextprotocol/serverInfo"
NAME = "formcraft"
UNKNOWN_CLIENT = "unknown"

PARSE = -32700
INVALID_REQUEST = -32600
NO_METHOD = -32601
INVALID_PARAMS = -32602
INTERNAL = -32603
UNSUPPORTED_VERSION = -32022
AGENTS_OFF_RPC = -32001

INSTRUCTIONS = (
    "formcraft engine tools. Agents are off until the owner turns them on in FormCraft, Preferences, Agents; until then every tool call answers an error that says so.\n"
    "Call plan_generation before generate. generate spends money and needs acceptCostUsd at or above the plan estimate.\n"
    "Studio tools (commands, edit, scene, canvas, board) run in the open FormCraft window and answer window_required when it is closed.\n"
    "Prefer a studio tool over command_run: menu commands depend on what is selected and open in the window, the tools do not. Library ids come from library_search.\n"
    "3D scenes: scene_schema gives the scene, object and keyframe formats; build with scene_add_many, animate with scene_keys_set (no mode or selection needed), "
    "render with scene_capture or scene_record_start and scene_record_status, keep it with scene_save. Never edit exported .fcrft files to change a scene.\n"
    "Jobs finish on their own time: use job_wait or job_get, never assume a result."
)


class ToolError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def version() -> str:
    try:
        from app.core import config

        return config.VERSION
    except Exception:
        return "0.0.0"


def server_info() -> dict:
    return {"name": NAME, "title": "FormCraft", "version": version()}


def discover_result() -> dict:
    return {
        "resultType": "complete",
        "supportedVersions": list(VERSIONS),
        "capabilities": {"tools": {"listChanged": True}, "resources": {}, "prompts": {}},
        "_meta": {SI: server_info()},
        "instructions": INSTRUCTIONS,
        "ttlMs": 3600000,
        "cacheScope": "public",
    }


def initialize_result(requested=None) -> dict:
    return {
        "protocolVersion": LEGACY,
        "capabilities": {"tools": {"listChanged": True}, "resources": {}, "prompts": {}},
        "serverInfo": server_info(),
        "instructions": INSTRUCTIONS,
    }


def ok(rid, result: dict) -> dict:
    return {"jsonrpc": "2.0", "id": rid, "result": result}


def fail(rid, code: int, message: str, data=None) -> dict:
    error = {"code": code, "message": message}
    if data is not None:
        error["data"] = data
    return {"jsonrpc": "2.0", "id": rid, "error": error}


class Ctx:
    def __init__(self, client: str = UNKNOWN_CLIENT, roots: dict | None = None, emit=None, cancel=None, session: str = "") -> None:
        self.client = client or UNKNOWN_CLIENT
        self.roots = roots or {}
        self.emit = emit
        self.cancel = cancel
        self.session = session
        self.token = None

    @property
    def cancelled(self) -> bool:
        return bool(self.cancel is not None and self.cancel.is_set())

    async def progress(self, value: float, total: float | None, message: str) -> None:
        if self.emit is None or self.token is None:
            return
        params = {"progressToken": self.token, "progress": value, "message": message}
        if total is not None:
            params["total"] = total
        await self.emit({"jsonrpc": "2.0", "method": "notifications/progress", "params": params})


def _wrap(modern: bool, result: dict) -> dict:
    if modern:
        result = {"resultType": "complete", **result}
    return result


def text_result(modern: bool, text: str, structured=None, images=None, error: bool = False) -> dict:
    content = [{"type": "text", "text": text}]
    for image in images or []:
        content.append({"type": "image", "data": image["base64"], "mimeType": image["mime"]})
    result: dict = {"content": content, "isError": error}
    if structured is not None:
        result["structuredContent"] = structured
    return _wrap(modern, result)


def error_result(modern: bool, code: str, message: str) -> dict:
    return text_result(modern, f"{code}: {message}", {"error": {"code": code, "message": message}}, error=True)


def _dump(value) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), default=str)


def _cap(text: str, limit: int = 60000) -> str:
    return text if len(text) <= limit else text[:limit] + "...[truncated]"


def _listing(ctx_tools: list[dict]) -> list[dict]:
    return [{k: v for k, v in tool.items() if k != "studio"} for tool in ctx_tools]


def all_tools() -> list[dict]:
    from app.services import agents, mcp_tools

    return _listing([*mcp_tools.definitions(), *agents.window_tools()])


def _client_of(meta: dict | None, ctx: Ctx) -> None:
    info = meta.get(CI) if isinstance(meta, dict) else None
    if isinstance(info, dict) and isinstance(info.get("name"), str) and info["name"].strip():
        ctx.client = info["name"].strip()[:100]


async def _gate(ctx: Ctx, name: str, args: dict, tool: dict, studio: bool):
    from app.services import agents, mcp_tools, settings

    if not settings.agents_allowed():
        raise ToolError("agents_off", "Agents are off. Turn them on in FormCraft, Preferences, Agents (the engine setting agentsAllowed), then call again.")
    agents.touch_client(ctx.client)
    policy = agents.policy_for(ctx.client)
    if policy == "deny":
        raise ToolError("client_denied", f"The client {ctx.client} is denied in FormCraft, Preferences, Agents.")
    readonly = bool((tool.get("annotations") or {}).get("readOnlyHint"))
    risky = agents.window_risky(name, args) if studio else mcp_tools.is_risky(name, args)
    need = risky or (policy == "ask" and not readonly)
    if need:
        cost = None if studio else mcp_tools.approval_cost(name, args)
        if not agents.remembered(ctx.client, agents.priced_key(agents.approval_key(name, args), cost)):
            await agents.ask(ctx.client, name, args, cost, ctx)


async def _call(rid, params: dict, ctx: Ctx, modern: bool) -> dict:
    from app.services import agents, mcp_tools, settings

    name = params.get("name")
    args = params.get("arguments")
    if not isinstance(name, str):
        return fail(rid, INVALID_PARAMS, "name must be the tool name.")
    if args is None:
        args = {}
    if not isinstance(args, dict):
        return fail(rid, INVALID_PARAMS, "arguments must be an object.")
    meta = params.get("_meta")
    if isinstance(meta, dict):
        ctx.token = meta.get("progressToken")
    tool = mcp_tools.get(name)
    studio = False
    if tool is None:
        tool = agents.window_tool(name)
        studio = tool is not None
    if tool is None and name not in agents.WINDOW_TOOL_NAMES:
        return fail(rid, INVALID_PARAMS, f"Unknown tool: {name[:80]}.")
    started = time.monotonic()
    status = "ok"
    try:
        if not settings.agents_allowed():
            status = "refused"
            raise ToolError("agents_off", "Agents are off. Turn them on in FormCraft, Preferences, Agents (the engine setting agentsAllowed), then call again.")
        if tool is None:
            raise ToolError("window_required", f"{name} runs in the FormCraft window and the window is not open. Open the FormCraft window, then call again.")
        problem = mcp_tools.validate(tool.get("inputSchema") or {}, args)
        if problem:
            status = "error"
            raise ToolError("invalid_arguments", problem)
        await mcp_tools.precheck(name, args, ctx)
        try:
            await _gate(ctx, name, args, tool, studio)
        except ToolError:
            status = "denied"
            raise
        if studio:
            out = await agents.bridge.call(name, args, ctx.client, ctx=ctx)
        else:
            out = await mcp_tools.run(name, args, ctx)
        text = out.get("text") or _dump(out.get("structured"))
        return ok(rid, text_result(modern, _cap(text), out.get("structured"), out.get("images")))
    except ToolError as err:
        if status == "ok":
            status = "error"
        return ok(rid, error_result(modern, err.code, err.message))
    except Exception as err:
        code, message = getattr(err, "code", None), getattr(err, "message", None)
        status = "error"
        if isinstance(code, str) and isinstance(message, str):
            return ok(rid, error_result(modern, code, message))
        log.exception("tool %s failed", name)
        return ok(rid, error_result(modern, "internal_error", "The engine hit an unexpected error."))
    finally:
        agents.activity.add(ctx.client, name, status, int((time.monotonic() - started) * 1000))


async def handle(msg, ctx: Ctx) -> dict | None:
    if not isinstance(msg, dict):
        return fail(None, INVALID_REQUEST, "A JSON-RPC message is an object.")
    rid = msg.get("id")
    method = msg.get("method")
    if msg.get("jsonrpc") != "2.0" or not isinstance(method, str):
        return None if ("result" in msg or "error" in msg) else fail(rid, INVALID_REQUEST, "Not a JSON-RPC 2.0 request.")
    if "id" not in msg:
        return None
    if isinstance(rid, bool) or not isinstance(rid, (str, int)):
        return fail(None, INVALID_REQUEST, "id must be a string or a number.")
    params = msg.get("params")
    if params is None:
        params = {}
    if not isinstance(params, dict):
        return fail(rid, INVALID_PARAMS, "params must be an object.")
    meta = params.get("_meta") if isinstance(params.get("_meta"), dict) else None
    modern = False
    if method != "initialize" and meta is not None and PV in meta:
        requested = meta[PV]
        if requested not in VERSIONS:
            return fail(rid, UNSUPPORTED_VERSION, "Unsupported protocol version.", {"supported": list(VERSIONS), "requested": requested})
        modern = requested == MODERN
        if modern and CC not in meta:
            return fail(rid, INVALID_PARAMS, f"_meta needs {CC}.")
    _client_of(meta, ctx)
    if method == "initialize":
        info = params.get("clientInfo")
        if isinstance(info, dict) and isinstance(info.get("name"), str) and info["name"].strip():
            ctx.client = info["name"].strip()[:100]
        return ok(rid, initialize_result(params.get("protocolVersion")))
    if method == "server/discover":
        return ok(rid, discover_result())
    if method == "ping":
        return ok(rid, {})
    try:
        if method == "tools/list":
            result = {"tools": all_tools()}
            if modern:
                result.update({"ttlMs": 5000, "cacheScope": "private"})
            return ok(rid, _wrap(modern, result))
        if method == "tools/call":
            return await _call(rid, params, ctx, modern)
        if method in ("resources/list", "resources/templates/list", "resources/read", "prompts/list", "prompts/get"):
            return await _extras(rid, method, params, modern)
    except ToolError as err:
        code = AGENTS_OFF_RPC if err.code == "agents_off" else INVALID_PARAMS
        return fail(rid, code, err.message)
    except Exception as err:
        code, message = getattr(err, "code", None), getattr(err, "message", None)
        if isinstance(code, str) and isinstance(message, str):
            return fail(rid, INVALID_PARAMS, message)
        log.exception("mcp method %s failed", method)
        return fail(rid, INTERNAL, "The engine hit an unexpected error.")
    return fail(rid, NO_METHOD, f"Method not found: {method[:80]}.")


async def _extras(rid, method: str, params: dict, modern: bool) -> dict:
    from app.services import mcp_tools, settings

    cache = {"ttlMs": 5000, "cacheScope": "private"} if modern else {}
    if method == "resources/list":
        return ok(rid, _wrap(modern, {"resources": await mcp_tools.list_resources(), **cache}))
    if method == "resources/templates/list":
        return ok(rid, _wrap(modern, {"resourceTemplates": mcp_tools.RESOURCE_TEMPLATES, **cache}))
    if method == "prompts/list":
        return ok(rid, _wrap(modern, {"prompts": mcp_tools.prompt_list(), **cache}))
    if method == "prompts/get":
        got = mcp_tools.prompt_get(params.get("name"), params.get("arguments"))
        if got is None:
            return fail(rid, INVALID_PARAMS, "Unknown prompt.")
        return ok(rid, _wrap(modern, got))
    if not settings.agents_allowed():
        raise ToolError("agents_off", "Agents are off. Turn them on in FormCraft, Preferences, Agents.")
    uri = params.get("uri")
    if not isinstance(uri, str):
        return fail(rid, INVALID_PARAMS, "uri must be text.")
    return ok(rid, _wrap(modern, {"contents": [await mcp_tools.read_resource(uri)]}))

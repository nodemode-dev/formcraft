import hmac
import json
import os
import re
import secrets
import time
from pathlib import Path

from app.core import config
from app.services import agent_lookup, agents, terminal

KEEP_ENV = agent_lookup.KEEP_ENV
OVERRIDES = {"claude": ("FORMCRAFT_CLAUDE_BIN",), "codex": ("FORMCRAFT_CODEX_BIN",), "cursor": ("FORMCRAFT_CURSOR_BIN",), "antigravity": ("FORMCRAFT_ANTIGRAVITY_BIN",)}
SHELL_WAIT = 10.0
CHECK_WAIT = 15.0
TOKENS: dict[str, Path | None] = {}
TOKEN_NAMES: dict[str, str] = {}
TOKEN_DIR = "agent-tokens"
INAPP_HEADER = "x-formcraft-tab"
INAPP_NAME = "Claude Code in formcraft"
TAB_ENTRY = "formcraft_tab"
CMD_NEVER = re.compile(r'[\x00-\x1f\x7f%"&|<>^!]')
CMD_UNQUOTED = re.compile(r"[()]")
CMD_REFUSED = "This program is a Windows command script and its command line holds characters the command interpreter reads itself, so it was not started."
NOTE = ("You are Claude Code running inside formcraft, the scene and generation studio open on this computer. "
        "Work through the formcraft_tab MCP server's tools: start with app_status, use plan_generation or estimate_cost before generate, "
        "which spends the owner's money and asks them first, and follow jobs with job_wait. "
        "The person sees every change happen in the window. Use the formcraft-driving skill when it is available.")
_cache: dict = {"at": 0.0, "value": None}


def setting(kind: str) -> str | None:
    return None


def otherwise(kind: str) -> str:
    return ""


def child_env(path: str | None = None, extra: dict | None = None) -> dict:
    env = agent_lookup.child_env(path, base=terminal.base_env(), extra=extra, shell_timeout=SHELL_WAIT)
    env.setdefault("ENABLE_TOOL_SEARCH", "false")
    return env


def located(kind: str, fresh: bool = False) -> agent_lookup.Found:
    found = agent_lookup.find(kind, setting=setting(kind), override_vars=OVERRIDES.get(kind, ()), shell_timeout=SHELL_WAIT, fresh=fresh)
    return agent_lookup.check(found, child_env(found.path), CHECK_WAIT, fresh)


def usable(kind: str) -> agent_lookup.Found:
    found = located(kind)
    return found if found.state == "runs" else located(kind, fresh=True)


def said(found: agent_lookup.Found) -> str:
    return agent_lookup.sentence(found, agent_lookup.install(found.program), otherwise(found.program))


def info(fresh: bool = False) -> dict:
    if not fresh and _cache["value"] is not None and time.time() - _cache["at"] < 60:
        return _cache["value"]
    found = located("claude", fresh)
    _cache["value"], _cache["at"] = agent_lookup.answer(found, agent_lookup.install("claude"), otherwise("claude")), time.time()
    return _cache["value"]


def issue() -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    folder = config.data_dir() / TOKEN_DIR
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = folder / f"mcp-{secrets.token_hex(8)}.json"
    body = json.dumps({"mcpServers": {TAB_ENTRY: {"type": "http", "url": terminal.engine_url() + "/mcp", "headers": {INAPP_HEADER: token}}}})
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(body)
    TOKENS[token] = path
    return token, str(path)


def issue_plain(name: str) -> str:
    token = secrets.token_urlsafe(32)
    TOKENS[token] = None
    TOKEN_NAMES[token] = name
    return token


def revoke(token: str) -> None:
    TOKEN_NAMES.pop(token, None)
    path = TOKENS.pop(token, None)
    if path is not None:
        try:
            path.unlink()
        except OSError:
            pass


def revoke_all() -> None:
    for token in list(TOKENS):
        revoke(token)


def sweep() -> None:
    folder = config.data_dir() / TOKEN_DIR
    for stale in folder.glob("mcp-*.json") if folder.is_dir() else []:
        try:
            stale.unlink()
        except OSError:
            pass


def is_inapp(value) -> bool:
    if not isinstance(value, str) or not value:
        return False
    return any(hmac.compare_digest(value.encode("utf-8"), t.encode("utf-8")) for t in list(TOKENS))


def inapp_name(value) -> str:
    if isinstance(value, str) and value:
        for token, name in list(TOKEN_NAMES.items()):
            if hmac.compare_digest(value.encode("utf-8"), token.encode("utf-8")):
                return name
    return INAPP_NAME


def workdir() -> Path:
    raw = (os.environ.get("FORMCRAFT_AGENT_DIR") or "").strip()
    folder = Path(raw).expanduser() if raw else config.data_dir() / "agent"
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def through_interpreter(path: str, platform: str | None = None) -> bool:
    return agent_lookup.windows(platform) and str(path).lower().endswith((".cmd", ".bat"))


def interpreter_safe(words: list) -> bool:
    for word in words:
        if not isinstance(word, (str, Path)):
            return False
        text = str(word)
        if CMD_NEVER.search(text):
            return False
        if CMD_UNQUOTED.search(text) and not (" " in text or "\t" in text):
            return False
    return True


def interpreter_argv(cmd: list, platform: str | None = None) -> list[str]:
    if cmd and through_interpreter(cmd[0], platform) and not interpreter_safe(cmd):
        raise LookupError(CMD_REFUSED)
    return agent_lookup.start_argv(cmd, platform=platform)


def tab_argv(path: str, mcp_file: str, prompt: str | None, resume: str | None = None, platform: str | None = None) -> list[str]:
    cmd = [path, "--mcp-config", mcp_file, "--allowedTools", f"mcp__{TAB_ENTRY}", "--append-system-prompt", NOTE]
    if resume:
        cmd += ["--resume", resume]
    if prompt and not through_interpreter(path, platform):
        cmd.append(prompt)
    return interpreter_argv(cmd, platform)


def status() -> dict:
    tab = next((s.describe() for s in terminal.SESSIONS.values() if s.kind == "claude" and s.alive), None)
    note = ""
    try:
        folder = str(workdir())
    except OSError as exc:
        folder, note = "", f"The agent folder cannot be created: {exc.strerror or exc}"
    return info(fresh=True) | {"folder": folder, "terminal": tab, "binNote": note}


def open_tab(prompt: str | None = None, cols: int = 100, rows: int = 30, fresh: bool = False, resume: str | None = None) -> dict:
    running = next((s for s in terminal.SESSIONS.values() if s.kind == "claude" and s.alive), None)
    if running is not None and not fresh and not resume:
        if prompt:
            terminal.write(running.id, prompt + "\r")
        return running.describe()
    found = usable("claude")
    if found.state != "runs":
        raise LookupError(said(found))
    title = "Claude Code (resumed)" if resume else "Claude Code"
    token, mcp_file = issue()
    try:
        session = terminal.open_session(str(workdir()), cols, rows, title, tab_argv(found.path, mcp_file, prompt or None, resume), child_env(found.path), "claude")
    except BaseException:
        revoke(token)
        raise
    session.on_close.append(lambda: revoke(token))
    if prompt and through_interpreter(found.path):
        terminal.write(session.id, prompt + "\r")
    return session.describe()


class TabBearer:
    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http" or scope.get("path") != "/mcp":
            await self.app(scope, receive, send)
            return
        raw = scope.get("headers", [])
        given = next((v.decode("latin-1") for k, v in raw if k.decode("latin-1").lower() == INAPP_HEADER), None)
        if given is None:
            await self.app(scope, receive, send)
            return
        kept = [(k, v) for k, v in raw if k.decode("latin-1").lower() != INAPP_HEADER]
        if is_inapp(given):
            real = agents.read_token()
            kept = [(k, v) for k, v in kept if k.decode("latin-1").lower() != "authorization"]
            if real:
                kept.append((b"authorization", f"Bearer {real}".encode("latin-1")))
            if not any(k.decode("latin-1").lower() == "x-formcraft-client" for k, _ in kept):
                kept.append((b"x-formcraft-client", inapp_name(given).encode("latin-1")))
        await self.app({**scope, "headers": kept}, receive, send)

import json
import os
import subprocess
import threading
import time
import uuid
from pathlib import Path

from app.core import config
from app.services import agent_lookup, claude_code, providers, settings, terminal

agent_lookup.register("opencode", "OpenCode", ("opencode",), setting="opencodeBin", install="curl -fsSL https://opencode.ai/install | bash",
                      install_windows="npm install -g opencode-ai", home=(".opencode/bin",), windows=("home:.opencode/bin",))
agent_lookup.register("ollama", "Ollama", ("ollama",), setting="ollamaBin", install="curl -fsSL https://ollama.com/install.sh | sh",
                      install_windows="irm https://ollama.com/install.ps1 | iex", windows=("local:Programs/Ollama",), mac_files=("Ollama.app/Contents/Resources/ollama",))
agent_lookup.PROGRAMS["grok"]["title"] = "Grok Build"
TOKEN_VAR = "FORMCRAFT_TAB_TOKEN"
OPENCODE_VAR = "OPENCODE_CONFIG"
OLLAMA_WAIT = 15.0
CLAUDE_INSTALL = agent_lookup.install("claude")
PROGRAMS = {
    "codex": {"bin": "codex", "title": "Codex", "name": "Codex in formcraft", "install": agent_lookup.install("codex"), "config": (".codex", "config.toml")},
    "opencode": {"bin": "opencode", "title": "OpenCode", "name": "OpenCode in formcraft", "install": agent_lookup.install("opencode"), "config": ("", "opencode.json")},
    "grok": {"bin": "grok", "title": "Grok Build", "name": "Grok Build in formcraft", "install": agent_lookup.install("grok"), "config": ("", ".mcp.json")},
    "cursor": {"bin": "cursor-agent", "title": "Cursor", "name": "Cursor in formcraft", "install": agent_lookup.install("cursor"), "config": (".cursor", "mcp.json")},
    "antigravity": {"bin": "agy", "title": "Antigravity", "name": "Antigravity in formcraft", "install": agent_lookup.install("antigravity"), "config": (".agents", "mcp_config.json")},
    "ollama": {"bin": "ollama", "title": "Ollama", "name": "Ollama in formcraft", "install": agent_lookup.install("ollama"), "config": ("", "")},
}
OWN_FOLDER = ("antigravity", "grok")
TITLES = {"claude": "Claude Code", **{kind: program["title"] for kind, program in PROGRAMS.items()}}
TAB_ENTRY = claude_code.TAB_ENTRY
_cache: dict = {"at": 0.0, "value": None}


def find(kind: str) -> str | None:
    return claude_code.located(kind).path


def claude_signed_in(path: str) -> bool | None:
    if os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("CLAUDE_CODE_OAUTH_TOKEN"):
        return True
    try:
        out = claude_code.run([path, "auth", "status"], claude_code.child_env(path), claude_code.CHECK_WAIT)
        data = json.loads(out.stdout)
    except (OSError, subprocess.SubprocessError, ValueError, LookupError):
        return None
    return bool(data.get("loggedIn")) if isinstance(data, dict) and "loggedIn" in data else None


def status(fresh: bool = False) -> dict:
    if not fresh and _cache["value"] is not None and time.time() - _cache["at"] < 60:
        return _cache["value"]
    found = claude_code.located("claude", fresh)
    out = {"claude": agent_lookup.answer(found, CLAUDE_INSTALL, claude_code.otherwise("claude"))
           | {"signedIn": claude_signed_in(found.path) if found.state == "runs" else None, "install": CLAUDE_INSTALL, "title": "Claude Code"}}
    for kind, program in PROGRAMS.items():
        found = claude_code.located(kind, fresh)
        out[kind] = agent_lookup.answer(found, program["install"], claude_code.otherwise(kind)) | {"signedIn": None, "install": program["install"], "title": program["title"]}
    if not out["ollama"].get("installed"):
        address = ollama_address()
        if providers.answers({"id": "ollama", "name": "Ollama", "base_url": address}):
            out["ollama"]["said"] = f"An Ollama server answers at {address}. Choose Ollama in Preferences, Providers to use its models in the Assistant tab."
    _cache["value"], _cache["at"] = out, time.time()
    return out


def ollama_address() -> str:
    found = providers.find(providers.normalised(settings.section("providers")), "ollama")
    return (found or {}).get("base_url") or providers.preset("ollama").base_url


def ollama_model(path: str, env: dict) -> str | None:
    chosen = (providers.find(providers.normalised(settings.section("providers")), "ollama") or {}).get("model")
    if chosen:
        return chosen
    try:
        out = subprocess.run([path, "list"], env=env, capture_output=True, text=True, timeout=OLLAMA_WAIT, stdin=subprocess.DEVNULL, check=False)
    except (OSError, subprocess.SubprocessError):
        return None
    rows = [line.split()[0] for line in (out.stdout or "").splitlines()[1:] if line.strip()]
    return rows[0] if rows else None


def opencode_file(token: str) -> str:
    folder = config.data_dir() / claude_code.TOKEN_DIR
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    entry = {"type": "remote", "url": terminal.engine_url() + "/mcp", "headers": {claude_code.INAPP_HEADER: token}, "enabled": True}
    path = claude_code._private_file(folder / f"opencode-{uuid.uuid4().hex[:16]}.json", json.dumps({"$schema": "https://opencode.ai/config.json", "mcp": {TAB_ENTRY: entry}}, indent=2))
    claude_code.EXTRA.setdefault(token, []).append(path)
    return str(path)


def open_ollama(found: agent_lookup.Found, cols: int, rows: int) -> dict:
    env = claude_code.child_env(found.path)
    model = ollama_model(found.path, env)
    argv = [found.path, "run", model] if model else [found.path, "list"]
    session = terminal.open_session(str(claude_code.workdir()), cols, rows, PROGRAMS["ollama"]["title"], claude_code.interpreter_argv(argv, env=env), env, "ollama")
    return session.describe() | {"mcpConfig": False}


def tab_folder(kind: str) -> Path:
    folder = config.data_dir() / "agent-tabs" / kind
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    return folder


def _mcp_file(folder: Path, kind: str = "antigravity") -> Path:
    sub, name = PROGRAMS[kind]["config"]
    return folder / sub / name


def _servers(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8") or "{}") if path.exists() else {}
    if not isinstance(data, dict) or not isinstance(data.get("mcpServers", {}), dict):
        raise OSError(f"{path} is not an MCP servers file formcraft can read, so it was left alone")
    return data


def _replace(path: Path, data: dict) -> None:
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    part = path.with_name(path.name + f".part-{os.getpid()}")
    with os.fdopen(os.open(part, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        f.write(json.dumps(data, indent=2) + "\n")
    os.replace(part, path)


def write_tab_entry(folder: Path, token: str, kind: str = "antigravity") -> None:
    path = _mcp_file(folder, kind)
    data = _servers(path)
    url = terminal.engine_url() + "/mcp"
    entry = {"type": "http", "url": url} if kind == "grok" else {"serverUrl": url}
    data.setdefault("mcpServers", {})[TAB_ENTRY] = entry | {"headers": {claude_code.INAPP_HEADER: token}}
    _replace(path, data)


def remove_tab_entry(folder: Path, token: str, kind: str = "antigravity") -> None:
    path = _mcp_file(folder, kind)
    try:
        data = _servers(path)
        entry = data.get("mcpServers", {}).get(TAB_ENTRY)
        if not isinstance(entry, dict) or (entry.get("headers") or {}).get(claude_code.INAPP_HEADER) != token:
            return
        del data["mcpServers"][TAB_ENTRY]
        _replace(path, data)
    except (OSError, ValueError):
        return


def config_text(kind: str) -> str:
    url = terminal.engine_url() + "/mcp"
    if kind == "codex":
        return f'[mcp_servers.{TAB_ENTRY}]\nurl = "{url}"\nenv_http_headers = {{ "{claude_code.INAPP_HEADER}" = "{TOKEN_VAR}" }}\n'
    return json.dumps({"mcpServers": {TAB_ENTRY: {"url": url, "headers": {claude_code.INAPP_HEADER: "${env:" + TOKEN_VAR + "}"}}}}, indent=2) + "\n"


def ours(kind: str, text: str) -> bool:
    if kind == "codex":
        lines = [line for line in text.splitlines() if line.strip()]
        return len(lines) == 3 and lines[0] == f"[mcp_servers.{TAB_ENTRY}]" and lines[1].startswith("url = ") and lines[2].startswith("env_http_headers = ")
    try:
        data = json.loads(text)
    except ValueError:
        return False
    return isinstance(data, dict) and list(data) == ["mcpServers"] and isinstance(data["mcpServers"], dict) and list(data["mcpServers"]) == [TAB_ENTRY]


def write_config(kind: str, folder: Path) -> bool:
    sub, name = PROGRAMS[kind]["config"]
    path = folder / sub / name
    text = config_text(kind)
    try:
        if path.exists():
            had = path.read_text(encoding="utf-8", errors="replace")
            if had == text:
                return True
            if not ours(kind, had):
                return False
            path.unlink()
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
    except OSError:
        return False
    return True


def open_tab(kind: str, cols: int = 100, rows: int = 30) -> dict:
    program = PROGRAMS[kind]
    found = claude_code.usable(kind)
    if found.state != "runs":
        raise LookupError(claude_code.said(found))
    if kind == "ollama":
        return open_ollama(found, cols, rows)
    own = tab_folder(kind) if kind in OWN_FOLDER else None
    folder = own or claude_code.workdir()
    token = claude_code.issue_plain(program["name"])
    try:
        if own:
            write_tab_entry(own, token, kind)
        extra = {TOKEN_VAR: token, OPENCODE_VAR: opencode_file(token)} if kind == "opencode" else {TOKEN_VAR: token}
        wrote = True if own or kind == "opencode" else write_config(kind, folder)
        env = claude_code.child_env(found.path, extra)
        session = terminal.open_session(str(folder), cols, rows, program["title"], claude_code.interpreter_argv([found.path], env=env), env, kind)
    except BaseException:
        claude_code.revoke(token)
        if own:
            remove_tab_entry(own, token, kind)
        raise
    session.on_close.append(lambda: claude_code.revoke(token))
    if own:
        session.on_close.append(lambda: remove_tab_entry(own, token, kind))
    return session.describe() | {"mcpConfig": wrote}


def reset() -> None:
    agent_lookup.forget()
    _cache["value"] = None
    claude_code._cache["value"] = None


def _forget_when_done(session: terminal.Session) -> None:
    def wait() -> None:
        while session.alive and session.id in terminal.SESSIONS:
            time.sleep(1.0)
        reset()
    threading.Thread(target=wait, name=f"install-{session.id}", daemon=True).start()


def install_tab(kind: str, cols: int = 100, rows: int = 30) -> dict:
    title = f"Install {TITLES[kind]}"
    line = agent_lookup.install(kind)
    running = next((s for s in terminal.SESSIONS.values() if s.kind == "shell" and s.alive and s.title == title), None)
    if running is not None:
        return running.describe() | {"install": line}
    words = agent_lookup.install_argv(kind)
    if not words or not line:
        raise LookupError(f"formcraft has no install command for {TITLES[kind]} on this computer.")
    session = terminal.open_session(str(Path.home()), cols, rows, title, words, terminal.base_env(), "shell")
    terminal.show(session.id, f"$ {line}\r\n")
    _forget_when_done(session)
    return session.describe() | {"install": line}

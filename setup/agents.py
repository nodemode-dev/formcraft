#!/usr/bin/env python3
"""./formcraft agents: set up coding agents for formcraft, and keep the agent files in step with the code.

install writes the MCP entries for Claude Code, Codex, Cursor, Antigravity, OpenCode and Grok Build (which reads Claude Code's .mcp.json) and copies the skill pack where they read it.
sync mirrors .claude/skills to .agents/skills and writes agents/manifest.json from the MCP tool table; --check changes
nothing and exits 1 when anything is stale. The agent entries launch ./formcraft run mcp, which attaches to the running
engine or starts a headless one, so no engine address or token goes into any file."""
import ast
import hashlib
import json
import os
import re
import shutil
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NAME = "formcraft"
SKILLS = ["formcraft-driving", "formcraft-harness"]
MANIFEST = ROOT / "agents" / "manifest.json"
TOOL_TABLE = ROOT / "backend" / "app" / "services" / "mcp_tools.py"
SERVER = ROOT / "backend" / "app" / "routers" / "mcp.py"
WINDOW_TOOLS = ROOT / "frontend" / "src" / "automation"
GATED_WINDOW = ("command_run",)
DOCK = {"present": True, "positions": ["right", "bottom"], "tabs": ["chat", "terminal", "claude", "codex", "opencode", "grok", "cursor", "antigravity", "ollama", "assistant"]}
DOCK_MODULE = ROOT / "frontend" / "src" / "dock"
LOOKUP = ROOT / "backend" / "app" / "services" / "agent_lookup.py"
ENGINE_AGENTS = ROOT / "backend" / "app" / "services" / "agents.py"
LOOKUP_HASHES = {"1.0.0": "252ea9bb9419d4990f174f91914f09800497bc69e98f849f5643bbf4217cc3f3", "1.0.1": "62667f9b68b7d101e1896ce617240424e33b7e498c560bc79d45f0ab26c77d51", "1.1.0": "313fcd40541199c920314516026a0b225aeb4915e9a5dc26bf51d1ba05f1da8e", "1.2.0": "83cce4f6826747d70ade7f0340e69602187ca27b8e386e0f913ac06b5bfd911b"}
PORT = int(os.environ.get("FORMCRAFT_PORT") or 8400)
LAUNCHER = ROOT / ("formcraft.bat" if os.name == "nt" else "formcraft")
USAGE = """usage: ./formcraft agents install [--dry-run]   set up Claude Code, Codex, Cursor, Antigravity, OpenCode and Grok Build here and in the folder you ran it from
       ./formcraft agents sync [--check]       mirror .claude/skills to .agents/skills and write agents/manifest.json"""


def home() -> Path:
    return Path(os.environ.get("HOME") or os.environ.get("USERPROFILE") or Path.home())


def caller() -> Path:
    raw = os.environ.get("FORMCRAFT_CALLER_DIR")
    return Path(raw).resolve() if raw else ROOT


def entries(portable: bool) -> dict:
    claude = "${CLAUDE_PROJECT_DIR:-.}/formcraft" if portable else str(LAUNCHER)
    cursor = "${workspaceFolder}/formcraft" if portable else str(LAUNCHER)
    codex = (
        f"[mcp_servers.{NAME}]\ncommand = {json.dumps('./formcraft' if portable else claude)}\nargs = [\"run\", \"mcp\"]\nstartup_timeout_sec = 60\ntool_timeout_sec = 120\n"
    )
    return {
        "claude": {NAME: {"type": "stdio", "command": claude, "args": ["run", "mcp"]}},
        "codex": codex,
        "cursor": {NAME: {"type": "stdio", "command": cursor, "args": ["run", "mcp"]}},
        "antigravity": {NAME: {"command": str(LAUNCHER), "args": ["run", "mcp"]}},
    }


def antigravity(dry: bool, said: list) -> None:
    folder = home() / ".gemini"
    said.append("Antigravity:")
    if (folder / "antigravity-cli" / "mcp_config.json").exists() and not (folder / "config" / "mcp_config.json").exists():
        said.append(f"  {folder / 'antigravity-cli' / 'mcp_config.json'} is an older Antigravity file; it was seen and left alone")
    merge_json(folder / "config" / "mcp_config.json", entries(False)["antigravity"], dry, said)


def _backup(path: Path, dry: bool) -> None:
    if path.exists() and not dry:
        shutil.copy2(path, path.with_name(path.name + time.strftime(".bak-%Y%m%d-%H%M%S")))


def _write(path: Path, text: str, dry: bool, said: list) -> None:
    old = path.read_text(encoding="utf-8") if path.exists() else None
    if old == text:
        said.append(f"  {path} already set")
        return
    said.append(f"  {'update' if old is not None else 'write'} {path}")
    if dry:
        return
    _backup(path, dry)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def merge_json(path: Path, servers: dict, dry: bool, said: list) -> None:
    data: dict = {}
    if path.exists() and path.read_text(encoding="utf-8").strip():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except ValueError:
            said.append(f"  {path} is not valid JSON; left as it is. Add under mcpServers: {json.dumps(servers)}")
            return
    if not isinstance(data, dict):
        said.append(f"  {path} is not a JSON object; left as it is")
        return
    have = data.get("mcpServers") if isinstance(data.get("mcpServers"), dict) else {}
    if path.exists() and all(have.get(k) == v for k, v in servers.items()):
        said.append(f"  {path} already set")
        return
    data["mcpServers"] = {**have, **servers}
    _write(path, json.dumps(data, indent=2) + "\n", dry, said)


def merge_toml(path: Path, block: str, dry: bool, said: list) -> None:
    text = path.read_text(encoding="utf-8") if path.exists() else ""
    found = re.search(rf"(?ms)^\[mcp_servers\.{NAME}\]\s*\n.*?(?=^\[|\Z)", text)
    if found:
        new = text[:found.start()] + block + ("\n" if text[found.end():].strip() else "") + text[found.end():]
    else:
        new = (text.rstrip("\n") + "\n\n" if text.strip() else "") + block
    _write(path, new, dry, said)


def merge_opencode(path: Path, portable: bool, dry: bool, said: list) -> None:
    entry = {"type": "local", "command": ["./formcraft" if portable else str(LAUNCHER), "run", "mcp"], "enabled": True}
    data: dict = {}
    if path.exists() and path.read_text(encoding="utf-8").strip():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except ValueError:
            said.append(f"  {path} is not valid JSON; left as it is. Add under mcp: {json.dumps({NAME: entry})}")
            return
    if not isinstance(data, dict) or not isinstance(data.get("mcp", {}), dict):
        said.append(f"  {path} is not an OpenCode config formcraft can read; left as it is")
        return
    if data.get("mcp", {}).get(NAME) == entry:
        said.append(f"  {path} already set")
        return
    data.setdefault("$schema", "https://opencode.ai/config.json")
    data["mcp"] = {**data.get("mcp", {}), NAME: entry}
    _write(path, json.dumps(data, indent=2) + "\n", dry, said)


def configure(folder: Path, portable: bool, dry: bool, said: list) -> None:
    e = entries(portable)
    said.append(f"{folder}:")
    merge_json(folder / ".mcp.json", e["claude"], dry, said)
    merge_toml(folder / ".codex" / "config.toml", e["codex"], dry, said)
    merge_json(folder / ".cursor" / "mcp.json", e["cursor"], dry, said)
    merge_opencode(folder / "opencode.json", portable, dry, said)


def _files(folder: Path) -> dict:
    return {p.relative_to(folder).as_posix(): p.read_bytes() for p in sorted(folder.rglob("*")) if p.is_file()} if folder.is_dir() else {}


def copy_skill(src: Path, to: Path, dry: bool, said: list) -> bool:
    if to.resolve() == src.resolve():
        return False
    if _files(to) == _files(src):
        said.append(f"  {to} already current")
        return False
    said.append(f"  {'not current:' if dry else 'skill ->'} {to}")
    if not dry:
        shutil.rmtree(to, ignore_errors=True)
        to.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(src, to, ignore=shutil.ignore_patterns("__pycache__", ".DS_Store"))
    return True


def skills(targets: list, dry: bool, said: list) -> int:
    said.append("Skills:")
    changed = 0
    for name in SKILLS:
        src = ROOT / ".claude" / "skills" / name
        if not (src / "SKILL.md").is_file():
            said.append(f"  {name} is not in {src.parent} yet; skipped")
            continue
        for t in targets:
            changed += copy_skill(src, t / name, dry, said)
    return changed


def _names(folder: Path) -> list:
    return sorted(p.name for p in folder.iterdir() if p.is_dir() and p.name != "__pycache__") if folder.is_dir() else []


def _tool_calls(tree: ast.Module) -> list:
    found = []
    for fn in tree.body:
        if not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        for d in fn.decorator_list:
            if isinstance(d, ast.Call) and isinstance(d.func, ast.Name) and d.func.id == "tool" and d.args and isinstance(d.args[0], ast.Constant):
                found.append(d)
    return found


def _keyword(call: ast.Call, name: str):
    for k in call.keywords:
        if k.arg == name:
            return k.value
    return None


def window_tool_names() -> list:
    names: list = []
    for p in sorted(WINDOW_TOOLS.glob("tools-*.ts")):
        names += re.findall(r"^      name: '([a-z][a-z0-9_]*)',$", p.read_text(encoding="utf-8"), re.M)
    return names


def launch_line() -> dict | None:
    sys.path.insert(0, str(ROOT / "backend"))
    import engine_start

    try:
        bins = json.loads((ROOT / "src-tauri" / "tauri.conf.json").read_text(encoding="utf-8"))["bundle"]["externalBin"]
        entry = (ROOT / "backend" / "formcraft_engine.py").read_text(encoding="utf-8")
    except (OSError, ValueError, KeyError):
        return None
    engine = next((Path(b).name for b in bins if Path(b).name.endswith("-engine")), None)
    answers = re.search(r"if engine_start\.prepare\(\):\n\s+return run_mcp\(", entry)
    return {"binary": engine, "args": list(engine_start.MCP_WORDS[0])} if engine and answers else None


def manifest_data() -> dict:
    tools, read_only, gated = [], [], []
    for call in _tool_calls(ast.parse(TOOL_TABLE.read_text(encoding="utf-8"))):
        name = call.args[0].value
        hint = _keyword(call, "hint")
        risky = _keyword(call, "risky")
        tools.append(name)
        if hint is None or (isinstance(hint, ast.Constant) and str(hint.value).startswith("R")):
            read_only.append(name)
        if risky is not None and not (isinstance(risky, ast.Constant) and risky.value in (None, False)):
            gated.append(name)
    window = window_tool_names()
    server = ast.parse(SERVER.read_text(encoding="utf-8"))
    http = any(isinstance(d, ast.Call) and isinstance(d.func, ast.Attribute) and d.func.attr == "post" and d.args and isinstance(d.args[0], ast.Constant) and d.args[0].value == "/mcp"
               for fn in server.body if isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)) for d in fn.decorator_list)
    transports = (["stdio"] if (ROOT / "setup" / "mcp_stdio.py").is_file() else []) + (["http"] if http else [])
    folder = ROOT / ".claude" / "skills"
    return {
        "format": "form-agent-manifest",
        "version": 1,
        "app": NAME,
        "mcp": {
            "tools": tools,
            "read_only": read_only,
            "approval_gated": gated + [n for n in GATED_WINDOW if n in window],
            "window_tools": window,
            "transports": transports,
            **({"launch": launch} if (launch := launch_line()) else {}),
        },
        "skills": [{"name": n, "sub_skills": _names(folder / n / "sub-skills")} for n in _names(folder) if (folder / n / "SKILL.md").is_file()],
        "dock": DOCK,
    }


def manifest(check: bool, said: list) -> int:
    text = json.dumps(manifest_data(), indent=2) + "\n"
    rel = MANIFEST.relative_to(ROOT).as_posix()
    if MANIFEST.exists() and MANIFEST.read_text(encoding="utf-8") == text:
        said.append(f"  {rel} already current")
        return 0
    said.append(f"  {rel} {'is not what sync would write' if check else 'written'}")
    if not check:
        MANIFEST.parent.mkdir(parents=True, exist_ok=True)
        MANIFEST.write_text(text, encoding="utf-8")
    return 1


def dock_module(said: list, folder: Path = DOCK_MODULE) -> int:
    rel = "frontend/src/dock"
    if not (folder / "MANIFEST.json").is_file():
        said.append(f"  {rel} is not in this copy yet; nothing to check")
        return 0
    listed = json.loads((folder / "MANIFEST.json").read_text(encoding="utf-8"))["files"]
    have = {p.name for p in folder.iterdir() if p.name != "MANIFEST.json"}
    bad = [f"{name} is not the family's file" for name in sorted(have & set(listed)) if hashlib.sha256((folder / name).read_bytes()).hexdigest() != listed[name]]
    bad += [f"{name} is missing" for name in sorted(set(listed) - have)]
    bad += [f"{name} is not in MANIFEST.json" for name in sorted(have - set(listed))]
    for name in sorted(n for n in have if n.endswith(".ts")):
        for spec in re.findall(r"""(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]""", (folder / name).read_text(encoding="utf-8")):
            if not (re.fullmatch(r"\./[\w.-]+", spec) or spec.startswith("@xterm/")):
                bad.append(f"{name} imports {spec} from outside the folder")
    said.extend(f"  {rel}/{line}" for line in bad)
    if not bad:
        said.append(f"  {rel} matches its MANIFEST.json ({len(listed)} files) and imports nothing of formcraft's")
    return len(bad)


def lookup_problems() -> list:
    rel = LOOKUP.relative_to(ROOT).as_posix()
    try:
        raw = LOOKUP.read_bytes()
    except OSError:
        return []
    said = re.search(rb'^VERSION = "([^"\r\n]+)"\r?$', raw, re.M)
    version = said.group(1).decode("ascii", "replace") if said else "unknown"
    if LOOKUP_HASHES.get(version) != hashlib.sha256(raw).hexdigest():
        return [f"{rel}: does not match the hash recorded for version {version} (the shared finder changes only as a whole new version)"]
    return []


def engine_window_problems() -> list:
    rel = ENGINE_AGENTS.relative_to(ROOT).as_posix()
    found = None
    for node in ast.parse(ENGINE_AGENTS.read_text(encoding="utf-8")).body:
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "WINDOW_TOOL_NAMES" for t in node.targets):
            found = {e.value for e in ast.walk(node.value) if isinstance(e, ast.Constant) and isinstance(e.value, str)}
    if found is None:
        return [f"{rel}: WINDOW_TOOL_NAMES was not found"]
    window = set(manifest_data()["mcp"]["window_tools"])
    bad = []
    if window - found:
        bad.append(f"{rel}: WINDOW_TOOL_NAMES is missing {', '.join(sorted(window - found))} (in the manifest's window_tools)")
    if found - window:
        bad.append(f"{rel}: WINDOW_TOOL_NAMES has extra {', '.join(sorted(found - window))} (not in the manifest's window_tools)")
    return bad


def install(dry: bool) -> int:
    said: list = []
    configure(ROOT, True, dry, said)
    if caller() != ROOT:
        configure(caller(), False, dry, said)
    antigravity(dry, said)
    targets = [home() / ".claude" / "skills", home() / ".agents" / "skills", ROOT / ".agents" / "skills"]
    if caller() != ROOT:
        targets += [caller() / ".claude" / "skills", caller() / ".agents" / "skills"]
    skills(targets, dry, said)
    print(("Would do (dry run):\n" if dry else "") + "\n".join(said))
    if not dry:
        print(f"""
Next:
  1. Start formcraft: ./formcraft (the window at http://localhost:5400; the engine at http://127.0.0.1:{PORT}).
     Without it, ./formcraft mcp starts a headless engine for the agent and stops it when the agent disconnects.
  2. In formcraft turn on Preferences, Agents, "Let outside agents use formcraft". It is off until you do.
  3. Open Claude Code, Codex, Cursor, Antigravity, OpenCode or Grok Build in {caller()} and approve the formcraft MCP server.
  4. Ask: "Plan a 5 second video of waves, tell me the cost, then generate it". Anything that spends money asks you in the formcraft window.""")
    return 0


def sync(check: bool) -> int:
    said: list = []
    n = skills([ROOT / ".agents" / "skills"], check, said)
    said.append("Manifest:")
    m = manifest(check, said)
    said.append("Dock module:")
    d = dock_module(said)
    said.append("Agent finder:")
    finder = lookup_problems()
    said.extend(f"  {line}" for line in finder or [f"{LOOKUP.relative_to(ROOT).as_posix()} " + ("matches the hash recorded for its version" if LOOKUP.is_file() else "is not in this copy yet; nothing to check")])
    d += len(finder)
    said.append("Engine window tools:")
    engine = engine_window_problems()
    said.extend(f"  {line}" for line in engine or [f"{ENGINE_AGENTS.relative_to(ROOT).as_posix()} WINDOW_TOOL_NAMES matches the manifest's window_tools"])
    d += len(engine)
    print("\n".join(said))
    if check:
        print("agents: in step" if n == 0 and m == 0 and d == 0 else "agents: skills, agents/manifest.json or frontend/src/dock drifted (run ./formcraft agents sync; the dock folder is copied from the family, never edited here)")
        return 1 if n or m or d else 0
    print(f"agents: {n} skill cop{'ies' if n != 1 else 'y'} updated, manifest {'written' if m else 'already current'}")
    return 1 if d else 0


def main(argv: list) -> int:
    cmd = argv[0] if argv else "install"
    rest = argv[1:]
    if cmd == "install":
        return install("--dry-run" in rest)
    if cmd == "sync":
        return sync("--check" in rest)
    print(USAGE)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

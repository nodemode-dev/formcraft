from types import SimpleNamespace

import pytest

from app.services import agent_lookup, agent_programs, claude_code, command_script, terminal

JS_SHIM = (
    "@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\n"
    'IF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n)\r\n\r\n'
    'endLocal & "%_prog%"  "%dp0%\\node_modules\\tool\\cli.js" %*\r\n'
)
EXE_SHIM = '@ECHO off\r\nSETLOCAL\r\nSET dp0=%~dp0\r\nendLocal & "%dp0%\\node_modules\\tool\\bin\\tool.exe"   %*\r\n'
OLD_SHIM = '@IF EXIST "%~dp0\\node.exe" (\r\n  "%~dp0\\node.exe"  "%~dp0\\node_modules\\tool\\cli.js" %*\r\n) ELSE (\r\n  node  "%~dp0\\node_modules\\tool\\cli.js" %*\r\n)\r\n'
PROMPT = 'make a "red & blue" poster at 100% | then (stop) !'


def make(folder, text, name="claude.cmd", target=("node_modules", "tool", "cli.js"), node=True):
    folder.mkdir(parents=True, exist_ok=True)
    shim = folder / name
    shim.write_text(text, encoding="utf-8")
    if target:
        file = folder.joinpath(*target)
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text("", encoding="utf-8")
    if node:
        (folder / "node.exe").write_text("", encoding="utf-8")
    return shim


def test_a_script_shim_resolves_to_node_and_its_script(tmp_path):
    shim = make(tmp_path / "npm", JS_SHIM)
    words = command_script.resolve(shim, {"PATH": ""})
    assert words == [str((tmp_path / "npm" / "node.exe")), str((tmp_path / "npm" / "node_modules" / "tool" / "cli.js").resolve())]


def test_an_older_script_shim_resolves_the_same_way(tmp_path):
    shim = make(tmp_path / "npm", OLD_SHIM)
    assert command_script.resolve(shim, {"PATH": ""})[1].endswith("cli.js")


def test_node_is_taken_from_the_path_when_the_shim_folder_has_none(tmp_path):
    shim = make(tmp_path / "npm", JS_SHIM, node=False)
    (tmp_path / "nodejs").mkdir()
    (tmp_path / "nodejs" / "node.exe").write_text("", encoding="utf-8")
    words = command_script.resolve(shim, {"PATH": str(tmp_path / "nodejs")})
    assert words[0] == str(tmp_path / "nodejs" / "node.exe")


def test_a_shim_without_any_node_is_not_resolved(tmp_path):
    shim = make(tmp_path / "npm", JS_SHIM, node=False)
    assert command_script.resolve(shim, {"PATH": ""}) is None


def test_a_program_shim_resolves_to_the_program(tmp_path):
    shim = make(tmp_path / "npm", EXE_SHIM, target=("node_modules", "tool", "bin", "tool.exe"), node=False)
    assert command_script.resolve(shim, {"PATH": ""}) == [str((tmp_path / "npm" / "node_modules" / "tool" / "bin" / "tool.exe").resolve())]


@pytest.mark.parametrize("text", [
    "@echo off\r\necho hello\r\n",
    '@echo off\r\n"%dp0%\\node_modules\\tool\\cli.js"\r\n',
    '@echo off\r\n"%dp0%\\..\\elsewhere\\cli.js" %*\r\n',
    '@echo off\r\n"%dp0%\\%OTHER%\\cli.js" %*\r\n',
    '@echo off\r\n"%dp0%\\node_modules\\tool\\run.bat" %*\r\n',
])
def test_other_command_scripts_are_not_resolved(tmp_path, text):
    (tmp_path / "elsewhere").mkdir()
    (tmp_path / "elsewhere" / "cli.js").write_text("", encoding="utf-8")
    shim = make(tmp_path / "npm", text, target=("node_modules", "tool", "run.bat"))
    assert command_script.resolve(shim, {"PATH": ""}) is None


def test_a_missing_target_is_not_resolved(tmp_path):
    shim = make(tmp_path / "npm", JS_SHIM, target=None)
    assert command_script.resolve(shim, {"PATH": ""}) is None


def test_a_resolved_shim_starts_without_the_interpreter_and_keeps_every_word(tmp_path):
    shim = make(tmp_path / "npm", JS_SHIM)
    argv = claude_code.tab_argv(str(shim), "mcp.json", PROMPT, platform="win32", env={"PATH": ""})
    assert argv[0] == str(tmp_path / "npm" / "node.exe")
    assert "/c" not in argv
    assert argv[-1] == PROMPT


def test_an_unresolved_shim_still_refuses_words_the_interpreter_would_read(tmp_path):
    shim = make(tmp_path / "npm", "@echo off\r\necho hello\r\n", target=None)
    with pytest.raises(LookupError):
        claude_code.interpreter_argv([str(shim), "a&b"], platform="win32", env={"PATH": ""})


def test_a_resolved_tab_gets_its_prompt_on_the_command_line_not_typed(monkeypatch, tmp_path):
    shim = make(tmp_path / "npm", JS_SHIM)
    session = SimpleNamespace(id="s1", on_close=[], describe=lambda: {"id": "s1"})
    started, written = [], []
    monkeypatch.setattr(terminal, "SESSIONS", {})
    monkeypatch.setattr(agent_lookup, "windows", lambda platform=None: True)
    monkeypatch.setattr(claude_code, "usable", lambda kind: SimpleNamespace(state="runs", path=str(shim)))
    monkeypatch.setattr(claude_code, "issue", lambda: ("token", "mcp.json"))
    monkeypatch.setattr(claude_code, "child_env", lambda p=None, extra=None: {"PATH": ""})
    monkeypatch.setattr(claude_code, "workdir", lambda: "here")
    monkeypatch.setattr(terminal, "open_session", lambda cwd, cols, rows, title, argv, env, kind: started.append(argv) or session)
    monkeypatch.setattr(terminal, "write", lambda sid, data: written.append((sid, data)))
    claude_code.open_tab(PROMPT)
    assert written == []
    assert started[0][-1] == PROMPT


def test_the_version_check_of_an_unresolved_unsafe_script_runs_nothing(monkeypatch):
    ran = []
    monkeypatch.setattr(agent_lookup, "windows", lambda platform=None: True)
    monkeypatch.setattr(agent_lookup, "run", lambda *a, **k: ran.append(a))
    found = claude_code.checked_script(agent_lookup.Found("claude", "Claude Code", path=r"C:\a&b\claude.cmd"), {"PATH": ""})
    assert found.state == "broken"
    assert "standard input or a file" in found.error
    assert ran == []


def test_the_version_check_and_sign_in_check_run_the_resolved_program(monkeypatch, tmp_path):
    shim = make(tmp_path / "a&b" / "npm", JS_SHIM)
    ran = []
    monkeypatch.setattr(agent_lookup, "windows", lambda platform=None: True)
    monkeypatch.setattr(claude_code, "child_env", lambda p=None, extra=None: {"PATH": ""})
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("CLAUDE_CODE_OAUTH_TOKEN", raising=False)

    def fake_run(cmd, env, timeout=15.0, platform=None):
        ran.append(cmd)
        return SimpleNamespace(returncode=0, stdout='{"loggedIn": true}' if "auth" in cmd else "2.0.1 (tool)", stderr="")

    monkeypatch.setattr(agent_lookup, "run", fake_run)
    found = claude_code.checked_script(agent_lookup.Found("claude", "Claude Code", path=str(shim)), {"PATH": ""})
    assert (found.state, found.version) == ("runs", "2.0.1")
    assert agent_programs.claude_signed_in(str(shim)) is True
    assert [cmd[0] for cmd in ran] == [str(tmp_path / "a&b" / "npm" / "node.exe")] * 2
    assert ran[0][2:] == ["--version"] and ran[1][2:] == ["auth", "status"]

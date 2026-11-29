from types import SimpleNamespace

import pytest

from app.services import agent_lookup, agent_programs, claude_code, terminal

JS_SHIM = (
    "@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\n"
    'IF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n)\r\n\r\n'
    'endLocal & "%_prog%"  "%dp0%\\node_modules\\tool\\cli.js" %*\r\n'
)
PROMPT = 'make a "red & blue" poster at 100% | then (stop) !'
CMD = {"PATH": "", "COMSPEC": "C:\\Windows\\cmd.exe"}


def make(folder, text=JS_SHIM, name="claude.cmd", target=("node_modules", "tool", "cli.js"), node=True):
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


@pytest.fixture
def no_which(monkeypatch):
    monkeypatch.setattr(agent_lookup.shutil, "which", lambda name, path=None: None)


def test_a_followed_shim_is_not_started_through_the_interpreter(tmp_path):
    shim = make(tmp_path / "npm")
    assert not claude_code.through_interpreter(str(shim), "win32", CMD)


def test_a_shim_that_cannot_be_followed_is_started_through_the_interpreter(tmp_path, no_which):
    shim = make(tmp_path / "npm", node=False)
    assert claude_code.through_interpreter(str(shim), "win32", CMD)


def test_only_windows_batch_files_count_as_interpreter_starts():
    assert not claude_code.through_interpreter(r"C:\bin\claude.exe", "win32", CMD)
    assert not claude_code.through_interpreter("/usr/local/bin/claude.cmd", "darwin", CMD)
    assert claude_code.through_interpreter(r"C:\npm\CLAUDE.CMD.", "win32", CMD)


def test_a_followed_shim_tab_starts_node_and_keeps_the_prompt_as_its_last_word(tmp_path):
    shim = make(tmp_path / "npm")
    argv = claude_code.tab_argv(str(shim), "mcp.json", PROMPT, platform="win32", env=CMD)
    assert argv[:2] == [str(tmp_path / "npm" / "node.exe"), str(tmp_path / "npm" / "node_modules" / "tool" / "cli.js")]
    assert "/c" not in argv
    assert argv[-1] == PROMPT


def test_a_shim_that_cannot_be_followed_refuses_words_the_interpreter_would_read(tmp_path, no_which):
    shim = make(tmp_path / "npm", "@echo off\r\necho hello\r\n", target=None, node=False)
    with pytest.raises(agent_lookup.CommandLineRefused, match="standard input or a file"):
        claude_code.interpreter_argv([str(shim), "a&b"], platform="win32", env=CMD)


def test_a_followed_shim_tab_gets_its_prompt_on_the_command_line_not_typed(monkeypatch, tmp_path):
    shim = make(tmp_path / "npm")
    session = SimpleNamespace(id="s1", on_close=[], describe=lambda: {"id": "s1"})
    started, written = [], []
    monkeypatch.setattr(terminal, "SESSIONS", {})
    monkeypatch.setattr(agent_lookup, "windows", lambda platform=None: True)
    monkeypatch.setattr(claude_code, "usable", lambda kind: SimpleNamespace(state="runs", path=str(shim)))
    monkeypatch.setattr(claude_code, "issue", lambda: ("token", "mcp.json"))
    monkeypatch.setattr(claude_code, "child_env", lambda p=None, extra=None: dict(CMD))
    monkeypatch.setattr(claude_code, "workdir", lambda: "here")
    monkeypatch.setattr(terminal, "open_session", lambda cwd, cols, rows, title, argv, env, kind: started.append(argv) or session)
    monkeypatch.setattr(terminal, "write", lambda sid, data: written.append((sid, data)))
    claude_code.open_tab(PROMPT)
    assert written == []
    assert started[0][-1] == PROMPT


def test_a_refused_tab_revokes_its_token_and_opens_nothing(monkeypatch):
    revoked, started = [], []
    monkeypatch.setattr(terminal, "SESSIONS", {})
    monkeypatch.setattr(agent_lookup, "windows", lambda platform=None: True)
    monkeypatch.setattr(claude_code, "usable", lambda kind: SimpleNamespace(state="runs", path=r"C:\a&b\claude.cmd"))
    monkeypatch.setattr(claude_code, "issue", lambda: ("token", "mcp.json"))
    monkeypatch.setattr(claude_code, "revoke", revoked.append)
    monkeypatch.setattr(claude_code, "child_env", lambda p=None, extra=None: dict(CMD))
    monkeypatch.setattr(claude_code, "workdir", lambda: "here")
    monkeypatch.setattr(terminal, "open_session", lambda *a: started.append(a))
    with pytest.raises(agent_lookup.CommandLineRefused):
        claude_code.open_tab(None)
    assert revoked == ["token"] and started == []


def test_the_version_check_of_an_unsafe_script_runs_nothing(monkeypatch):
    ran = []
    monkeypatch.setattr(agent_lookup, "windows", lambda platform=None: True)
    monkeypatch.setattr(agent_lookup.subprocess, "run", lambda *a, **k: ran.append(a))
    agent_lookup.forget()
    found = agent_lookup.check(agent_lookup.Found("claude", "Claude Code", path=r"C:\a&b\claude.cmd", state="found"), dict(CMD), 1.0, True)
    assert found.state == "broken"
    assert "standard input or a file" in found.error
    assert ran == []


def test_the_version_check_and_sign_in_check_run_the_followed_program(monkeypatch, tmp_path):
    shim = make(tmp_path / "a&b" / "npm")
    ran = []
    monkeypatch.setattr(agent_lookup, "windows", lambda platform=None: True)
    monkeypatch.setattr(claude_code, "child_env", lambda p=None, extra=None: dict(CMD))
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("CLAUDE_CODE_OAUTH_TOKEN", raising=False)

    def fake_run(argv, **kwargs):
        ran.append(argv)
        return SimpleNamespace(returncode=0, stdout='{"loggedIn": true}' if "auth" in argv else "2.0.1 (tool)", stderr="")

    monkeypatch.setattr(agent_lookup.subprocess, "run", fake_run)
    agent_lookup.forget()
    found = agent_lookup.check(agent_lookup.Found("claude", "Claude Code", path=str(shim), state="found"), dict(CMD), 1.0, True)
    assert (found.state, found.version) == ("runs", "2.0.1")
    assert agent_programs.claude_signed_in(str(shim)) is True
    assert [argv[0] for argv in ran] == [str(tmp_path / "a&b" / "npm" / "node.exe")] * 2
    assert ran[0][2:] == ["--version"] and ran[1][2:] == ["auth", "status"]


def test_the_sign_in_check_of_a_refused_script_answers_unknown_and_runs_nothing(monkeypatch):
    ran = []
    monkeypatch.setattr(agent_lookup, "windows", lambda platform=None: True)
    monkeypatch.setattr(claude_code, "child_env", lambda p=None, extra=None: dict(CMD))
    monkeypatch.setattr(agent_lookup.subprocess, "run", lambda *a, **k: ran.append(a))
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("CLAUDE_CODE_OAUTH_TOKEN", raising=False)
    assert agent_programs.claude_signed_in(r"C:\npm\a&b\claude.cmd") is None
    assert ran == []

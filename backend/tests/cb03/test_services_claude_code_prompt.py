from types import SimpleNamespace

import pytest

from app.services import agent_lookup, claude_code, terminal

PROMPT = 'make a "red & blue" poster at 100% | then stop'


def test_a_windows_command_script_never_carries_the_prompt_on_its_command_line():
    argv = claude_code.tab_argv(r"C:\npm\claude.cmd", "mcp.json", PROMPT, platform="win32")
    assert argv[1] == "/c"
    assert PROMPT not in argv
    assert not any("red & blue" in word for word in argv)


def test_a_windows_batch_file_never_carries_the_prompt_either():
    argv = claude_code.tab_argv(r"C:\tools\CLAUDE.BAT", "mcp.json", PROMPT, platform="win32")
    assert PROMPT not in argv


def test_a_windows_program_still_takes_the_prompt_as_its_last_word():
    argv = claude_code.tab_argv(r"C:\bin\claude.exe", "mcp.json", PROMPT, platform="win32")
    assert argv[0] == r"C:\bin\claude.exe"
    assert argv[-1] == PROMPT


def test_macos_and_linux_still_pass_the_prompt_to_the_program(monkeypatch):
    monkeypatch.setattr(agent_lookup, "login_shell", lambda env=None, platform=None: "/bin/sh")
    argv = claude_code.tab_argv("/usr/local/bin/claude", "mcp.json", PROMPT, platform="darwin")
    assert "'make a \"red & blue\" poster at 100% | then stop'" in argv[-1]


@pytest.mark.parametrize(("path", "typed"), [(r"C:\npm\claude.cmd", True), (r"C:\bin\claude.exe", False)])
def test_a_prompt_left_off_the_command_line_is_typed_into_the_new_tab(monkeypatch, path, typed):
    session = SimpleNamespace(id="s1", on_close=[], describe=lambda: {"id": "s1"})
    started = []
    written = []
    monkeypatch.setattr(terminal, "SESSIONS", {})
    monkeypatch.setattr(agent_lookup, "windows", lambda platform=None: True)
    monkeypatch.setattr(agent_lookup, "login_shell", lambda env=None, platform=None: "/bin/sh")
    monkeypatch.setattr(claude_code, "usable", lambda kind: SimpleNamespace(state="runs", path=path))
    monkeypatch.setattr(claude_code, "issue", lambda: ("token", "mcp.json"))
    monkeypatch.setattr(claude_code, "child_env", lambda p=None, extra=None: {})
    monkeypatch.setattr(claude_code, "workdir", lambda: "here")
    monkeypatch.setattr(terminal, "open_session", lambda cwd, cols, rows, title, argv, env, kind: started.append(argv) or session)
    monkeypatch.setattr(terminal, "write", lambda sid, data: written.append((sid, data)))
    claude_code.open_tab(PROMPT)
    assert written == ([("s1", PROMPT + "\r")] if typed else [])
    assert (PROMPT in started[0]) is not typed

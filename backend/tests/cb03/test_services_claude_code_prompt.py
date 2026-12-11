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
def test_a_prompt_left_off_the_command_line_is_typed_into_the_new_tab_when_it_is_ready(monkeypatch, path, typed):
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
    monkeypatch.setattr(claude_code, "type_when_ready", lambda s, text: written.append((s.id, text)))
    claude_code.open_tab(PROMPT)
    assert written == ([("s1", PROMPT)] if typed else [])
    assert (PROMPT in started[0]) is not typed


@pytest.mark.parametrize("word", ["a\nb", "a\rb", "a\x00b", "a\x1bb", "a\x7fb", "%PATH%", "a b %c", 'say "hi"', "a&b", "a b & c", "a|b", "a<b", "a>b", "a^b", "a!b", "(a)"])
def test_a_command_script_refuses_words_the_interpreter_would_read(word):
    with pytest.raises(agent_lookup.CommandLineRefused):
        claude_code.tab_argv(r"C:\npm\claude.cmd", "mcp.json", None, word, platform="win32")


def test_a_refusal_is_an_os_error_the_router_answers_with_409():
    assert issubclass(agent_lookup.CommandLineRefused, OSError)


@pytest.mark.parametrize("word", ["a (b)", "(a b)", "a b)", "say \"a b\"", "a b !c", "a\tb^c"])
def test_a_command_script_refuses_those_words_even_when_they_hold_a_space(word):
    with pytest.raises(agent_lookup.CommandLineRefused, match="standard input or a file"):
        claude_code.tab_argv(r"C:\npm\claude.cmd", "mcp.json", None, word, platform="win32")


def test_a_command_script_whose_own_path_holds_parentheses_is_refused():
    with pytest.raises(agent_lookup.CommandLineRefused):
        claude_code.tab_argv(r"C:\Program Files (x86)\npm\claude.cmd", "mcp.json", None, platform="win32")


def test_a_command_script_still_starts_with_ordinary_words():
    path = r"C:\Users\me\AppData\Roaming\npm\claude.cmd"
    argv = claude_code.tab_argv(path, r"C:\Users\me\data\mcp-1.json", None, "abc-123", platform="win32")
    assert argv[1] == "/c"
    assert argv[2] == path


def test_a_command_script_whose_path_has_a_space_is_refused_when_another_word_has_one():
    with pytest.raises(agent_lookup.CommandLineRefused, match="drop its quotes"):
        claude_code.tab_argv(r"C:\Program Files\npm\claude.cmd", "mcp.json", None, platform="win32")


def test_a_windows_program_keeps_any_characters_in_its_words():
    argv = claude_code.tab_argv(r"C:\bin\claude.exe", "mcp.json", None, "a&b%c", platform="win32")
    assert "a&b%c" in argv


def test_another_agent_started_as_a_command_script_is_refused_too(monkeypatch):
    from app.services import agent_programs

    monkeypatch.setattr(agent_lookup, "windows", lambda platform=None: True)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("CLAUDE_CODE_OAUTH_TOKEN", raising=False)
    ran = []
    monkeypatch.setattr(agent_lookup.subprocess, "run", lambda *a, **k: ran.append(a))
    with pytest.raises(agent_lookup.CommandLineRefused):
        claude_code.interpreter_argv([r"C:\npm\a&b\codex.cmd"])
    assert agent_programs.claude_signed_in(r"C:\npm\a&b\claude.cmd") is None
    assert ran == []

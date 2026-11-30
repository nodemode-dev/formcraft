import pytest

from app.services import agent_programs, claude_code, settings, terminal
from cb03_helpers import adapter_headers, claim, engine_origin, fresh_claim, page


class FakeSession:
    def __init__(self, kind: str) -> None:
        self.kind = kind

    def describe(self) -> dict:
        return {"id": "s1", "title": "Again", "kind": self.kind, "alive": True}


@pytest.fixture
def dock(monkeypatch, data_dir):
    fresh_claim(monkeypatch)
    monkeypatch.setattr(terminal, "SESSIONS", {})
    monkeypatch.setattr(terminal, "available", lambda: True)
    monkeypatch.setattr(agent_programs, "status", lambda fresh=False: {"codex": {"installed": True}})
    monkeypatch.setattr(claude_code, "open_tab", lambda *a: {"id": "c1", "title": "Claude Code", "kind": "claude", "alive": True})
    monkeypatch.setattr(agent_programs, "open_tab", lambda kind, cols, rows: {"id": "x1", "title": kind, "kind": kind, "alive": True})
    monkeypatch.setattr(terminal, "restart", lambda sid: terminal.SESSIONS[sid])
    client = page(engine_origin())
    return client, adapter_headers(claim(client))


def test_agents_are_off_by_default_and_the_dock_is_told(dock):
    client, headers = dock
    body = client.get("/api/agent/status", headers=headers).json()
    assert body["agentsAllowed"] is False
    assert body["codex"] == {"installed": True}


@pytest.mark.parametrize("path", ["/api/agent/claude/open", "/api/agent/codex/open"])
def test_an_agent_tab_is_refused_while_agents_are_off(dock, path):
    client, headers = dock
    response = client.post(path, json={"cols": 80, "rows": 24}, headers=headers)
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "agents_off"
    assert "Preferences" in response.json()["error"]["message"]


@pytest.mark.parametrize(("path", "kind"), [("/api/agent/claude/open", "claude"), ("/api/agent/codex/open", "codex")])
def test_turning_agents_on_lets_the_next_request_open_a_tab(dock, path, kind):
    client, headers = dock
    assert client.post(path, json={}, headers=headers).status_code == 403
    settings.update({"agentsAllowed": True})
    response = client.post(path, json={}, headers=headers)
    assert response.status_code == 200
    assert response.json()["kind"] == kind
    assert client.get("/api/agent/status", headers=headers).json()["agentsAllowed"] is True


def test_turning_agents_off_again_refuses_at_once(dock):
    client, headers = dock
    settings.update({"agentsAllowed": True})
    assert client.post("/api/agent/codex/open", json={}, headers=headers).status_code == 200
    settings.update({"agentsAllowed": False})
    assert client.post("/api/agent/codex/open", json={}, headers=headers).status_code == 403


def test_an_unknown_agent_is_not_found_before_the_switch_is_checked(dock):
    client, headers = dock
    response = client.post("/api/agent/nothing/open", json={}, headers=headers)
    assert response.status_code == 404


def test_restarting_an_agent_tab_needs_agents_on_but_a_shell_does_not(dock):
    client, headers = dock
    terminal.SESSIONS["a"] = FakeSession("claude")
    terminal.SESSIONS["s"] = FakeSession("shell")
    refused = client.post("/api/terminal/a/restart", headers=headers)
    assert refused.status_code == 403
    assert refused.json()["error"]["code"] == "agents_off"
    assert client.post("/api/terminal/s/restart", headers=headers).json()["kind"] == "shell"
    settings.update({"agentsAllowed": True})
    assert client.post("/api/terminal/a/restart", headers=headers).json()["kind"] == "claude"


def test_the_switch_does_not_bypass_the_window_key(dock):
    client, _ = dock
    settings.update({"agentsAllowed": True})
    response = client.post("/api/agent/codex/open", json={})
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "window_key_required"


@pytest.mark.parametrize(("path", "owner"), [("/api/agent/claude/open", claude_code), ("/api/agent/codex/open", agent_programs)])
def test_a_start_the_command_interpreter_would_change_is_a_409_that_says_why(dock, monkeypatch, path, owner):
    from app.services import agent_lookup

    def refuse(*a):
        raise agent_lookup.CommandLineRefused("A word for this program has one of & | < > ^ ( ) ! % \" or a control character. " + agent_lookup.REFUSAL)

    client, headers = dock
    settings.update({"agentsAllowed": True})
    monkeypatch.setattr(owner, "open_tab", refuse)
    response = client.post(path, json={}, headers=headers)
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "command_refused"
    assert "standard input or a file" in response.json()["error"]["message"]

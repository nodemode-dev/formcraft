import pytest

from app.services import agents

WINDOW_ONLY = [
    ("post", "/api/agents/catalogue", {"tools": [], "commands": []}),
    ("get", "/api/agents/bridge/next?wait=0", None),
    ("post", "/api/agents/bridge/none/result", {"ok": True, "result": {"text": "x"}}),
    ("post", "/api/agents/approvals/none", {"allow": True, "remember": True}),
    ("get", "/api/agents/state", None),
    ("put", "/api/agents/state", {"allowed": True, "policies": {"someone": "allow"}}),
    ("post", "/api/agents/token/rotate", None),
    ("get", "/api/agents/activity", None),
    ("post", "/api/agents/stop", None),
    ("put", "/api/settings", {"agentsAllowed": True}),
]


def _send(client, method: str, path: str, body):
    return getattr(client, method)(path, json=body) if body is not None else getattr(client, method)(path)


@pytest.mark.parametrize(("method", "path", "body"), WINDOW_ONLY)
def test_agent_controls_refuse_a_caller_without_the_window_key(anon_client, method, path, body):
    response = _send(anon_client, method, path, body)
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "window_key_required"


@pytest.mark.parametrize(("method", "path", "body"), WINDOW_ONLY)
def test_agent_controls_answer_the_window(client, method, path, body):
    response = _send(client, method, path, body)
    assert response.status_code != 403


def test_a_caller_without_the_window_key_cannot_turn_agents_on(anon_client, client):
    client.put("/api/agents/state", json={"allowed": False})
    anon_client.put("/api/agents/state", json={"allowed": True, "policies": {"someone": "allow"}})
    anon_client.put("/api/settings", json={"agentsAllowed": True})
    state = client.get("/api/agents/state").json()
    assert state["allowed"] is False
    assert "someone" not in state["policies"]


def test_a_caller_without_the_window_key_cannot_take_queued_approvals(anon_client, monkeypatch):
    monkeypatch.setattr(agents.bridge, "queue", agents.deque([{"kind": "approval", "id": "kept"}]))
    assert anon_client.get("/api/agents/bridge/next?wait=0").status_code == 403
    assert [item["id"] for item in agents.bridge.queue] == ["kept"]


def test_the_window_can_still_say_goodbye_without_headers(anon_client):
    assert anon_client.post("/api/agents/bridge/bye").status_code == 204

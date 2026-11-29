import pytest
from starlette.websockets import WebSocketDisconnect

from app.core import window_key
from app.services import agent_programs, terminal
from cb03_helpers import ADAPTER_HEADER, adapter_headers, claim, engine_origin, fresh_claim, page, stream, vite_origin


@pytest.fixture
def fresh(monkeypatch, data_dir):
    fresh_claim(monkeypatch)
    monkeypatch.setattr(terminal, "SESSIONS", {})
    monkeypatch.setattr(agent_programs, "status", lambda fresh=False: {"claude": {"installed": False}})


def test_the_adapter_header_is_the_one_the_engine_reads():
    assert ADAPTER_HEADER.lower() == window_key.HEADER


@pytest.mark.parametrize("origin", [engine_origin(), vite_origin()])
def test_a_dock_list_built_like_the_adapter_is_accepted(fresh, monkeypatch, origin):
    monkeypatch.setenv("FORMCRAFT_DEV", "1")
    client = page(origin)
    key = claim(client)
    response = client.get("/api/terminal", headers=adapter_headers(key))
    assert response.status_code == 200
    assert response.json()["terminals"] == []


@pytest.mark.parametrize("origin", [engine_origin(), vite_origin()])
def test_a_dock_list_without_the_key_is_refused(fresh, monkeypatch, origin):
    monkeypatch.setenv("FORMCRAFT_DEV", "1")
    client = page(origin)
    claim(client)
    response = client.get("/api/terminal", headers={"Accept": "application/json"})
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "window_key_required"


def test_a_wrong_key_is_refused(fresh):
    client = page(engine_origin())
    key = claim(client)
    response = client.get("/api/terminal", headers=adapter_headers(key + "x"))
    assert response.status_code == 403


def test_agent_status_needs_the_key(fresh):
    client = page(engine_origin())
    key = claim(client)
    assert client.get("/api/agent/status", headers=adapter_headers(key)).status_code == 200
    assert client.get("/api/agent/status").status_code == 403


def test_closing_a_terminal_needs_the_key(fresh):
    client = page(engine_origin())
    key = claim(client)
    assert client.delete("/api/terminal/none").status_code == 403
    assert client.delete("/api/terminal/none", headers=adapter_headers(key)).json() == {"ok": True}


def test_the_window_key_is_handed_out_once(fresh):
    client = page(engine_origin())
    assert claim(client) == window_key.KEY
    second = client.post("/api/window/key")
    assert second.status_code == 409
    assert second.json()["error"]["code"] == "window_key_claimed"
    assert "key" not in second.json()


def test_a_foreign_page_cannot_claim_the_key(fresh):
    response = page("https://foreign.example").post("/api/window/key")
    assert response.status_code == 403
    assert window_key.STATE["claimed"] is False


def test_a_ticket_needs_the_key(fresh):
    client = page(engine_origin())
    key = claim(client)
    assert client.post("/api/window/ticket").status_code == 403
    ticket = client.post("/api/window/ticket", headers=adapter_headers(key)).json()["ticket"]
    assert isinstance(ticket, str) and ticket


def test_the_stream_with_a_ticket_is_let_in(fresh):
    client = page(engine_origin())
    key = claim(client)
    ticket = client.post("/api/window/ticket", headers=adapter_headers(key)).json()["ticket"]
    with pytest.raises(WebSocketDisconnect) as closed:
        with client.websocket_connect(stream("missing", f"?ticket={ticket}")) as ws:
            ws.receive_text()
    assert closed.value.code == 4404


@pytest.mark.parametrize("query", ["", "?ticket=", "?ticket=made-up"])
def test_the_stream_without_a_good_ticket_is_refused(fresh, query):
    client = page(engine_origin())
    claim(client)
    with pytest.raises(WebSocketDisconnect) as closed:
        with client.websocket_connect(stream("missing", query)) as ws:
            ws.receive_text()
    assert closed.value.code == 4403


def test_a_ticket_opens_the_stream_once(fresh):
    client = page(engine_origin())
    key = claim(client)
    ticket = client.post("/api/window/ticket", headers=adapter_headers(key)).json()["ticket"]
    codes = []
    for _ in range(2):
        with pytest.raises(WebSocketDisconnect) as closed:
            with client.websocket_connect(stream("missing", f"?ticket={ticket}")) as ws:
                ws.receive_text()
        codes.append(closed.value.code)
    assert codes == [4404, 4403]

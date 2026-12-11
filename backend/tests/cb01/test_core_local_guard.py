import asyncio
import json

import pytest

from app.core import config
from app.core.local_guard import LocalGuard, _host_of, _origin_key

PORT = config.BACKEND_PORT
HOST = f"127.0.0.1:{PORT}"


def guard():
    return LocalGuard(None, config.window_origins())


def scope(client=("127.0.0.1", 5000)):
    return {"type": "http", "client": client}


def test_origin_key_fills_in_the_default_port_for_each_scheme():
    assert _origin_key("http://Example.Test") == ("http", "example.test", 80)
    assert _origin_key("HTTPS://example.test") == ("https", "example.test", 443)
    assert _origin_key("tauri://localhost") == ("tauri", "localhost", None)


def test_origin_key_rejects_values_without_a_scheme_or_host_or_with_a_bad_port():
    assert _origin_key("null") is None
    assert _origin_key("localhost") is None
    assert _origin_key("http://localhost:99999") is None
    assert _origin_key("http://") is None


def test_host_of_strips_ports_and_brackets():
    assert _host_of("LOCALHOST:8400") == "localhost"
    assert _host_of("[::1]:8400") == "::1"
    assert _host_of("::1") == "::1"
    assert _host_of("127.0.0.1") == "127.0.0.1"


@pytest.mark.parametrize("origin", config.window_origins())
def test_every_window_origin_is_admitted(origin):
    assert guard()._permitted(scope(), {"host": HOST, "origin": origin})


def test_an_origin_differing_only_in_case_is_admitted():
    origin = config.window_origins()[0].upper()
    assert guard()._permitted(scope(), {"host": HOST, "origin": origin})


def test_an_origin_on_another_port_of_localhost_is_refused():
    assert not guard()._permitted(scope(), {"host": HOST, "origin": "http://localhost:1"})


def test_the_engine_own_http_origin_is_admitted_but_not_over_https():
    g = guard()
    assert g._permitted(scope(), {"host": HOST, "origin": f"http://{HOST}"})
    assert not g._permitted(scope(), {"host": HOST, "origin": f"https://{HOST}"})


def test_a_null_or_malformed_origin_is_refused():
    g = guard()
    assert not g._permitted(scope(), {"host": HOST, "origin": "null"})
    assert not g._permitted(scope(), {"host": HOST, "origin": "http://localhost:notaport"})


def test_a_request_without_origin_is_admitted_unless_marked_cross_site():
    g = guard()
    assert g._permitted(scope(), {"host": HOST})
    assert g._permitted(scope(), {"host": HOST, "sec-fetch-site": "same-origin"})
    assert not g._permitted(scope(), {"host": HOST, "sec-fetch-site": " Cross-Site "})


@pytest.mark.parametrize("host", ["evil.example", "evil.example:8400", "192.168.1.5:8400", "", "localhost.evil.example"])
def test_a_host_header_that_is_not_loopback_is_refused(host):
    assert not guard()._permitted(scope(), {"host": host})


@pytest.mark.parametrize("host", ["localhost", f"localhost:{PORT}", f"[::1]:{PORT}", "127.0.0.1"])
def test_loopback_host_headers_are_admitted(host):
    assert guard()._permitted(scope(), {"host": host})


@pytest.mark.parametrize("peer", [("::1", 1), ("::ffff:127.0.0.1", 1), ("127.8.9.10", 1), None])
def test_loopback_peers_are_admitted(peer):
    assert guard()._permitted(scope(peer), {"host": HOST})


@pytest.mark.parametrize("peer", [("203.0.113.9", 1), ("::ffff:203.0.113.9", 1), ("fe80::1%eth0", 1), ("not-an-address", 1), ("testclient", 1)])
def test_peers_off_this_computer_or_unreadable_are_refused(peer):
    assert not guard()._permitted(scope(peer), {"host": HOST})


def _run(scope_value, headers):
    sent = []
    reached = []

    async def app(s, r, send):
        reached.append(s["type"])

    async def receive():
        return {}

    async def send(message):
        sent.append(message)

    raw = [(k.encode(), v.encode()) for k, v in headers.items()]
    asyncio.run(LocalGuard(app, config.window_origins())({**scope_value, "headers": raw}, receive, send))
    return reached, sent


def test_a_refused_websocket_is_closed_with_code_4403():
    reached, sent = _run({"type": "websocket", "client": ("127.0.0.1", 1)}, {"host": HOST, "origin": "https://foreign.example"})
    assert reached == []
    assert sent == [{"type": "websocket.close", "code": 4403}]


def test_lifespan_messages_pass_through_the_guard_untouched():
    reached, sent = _run({"type": "lifespan"}, {})
    assert reached == ["lifespan"]
    assert sent == []


def test_a_refused_http_request_gets_a_json_body_with_a_matching_length():
    reached, sent = _run({"type": "http", "client": ("203.0.113.1", 1)}, {"host": HOST})
    assert reached == []
    start, body = sent
    assert start["status"] == 403
    headers = dict(start["headers"])
    assert int(headers[b"content-length"]) == len(body["body"])
    assert json.loads(body["body"])["error"]["code"] == "forbidden_origin"


@pytest.mark.parametrize("method,path", [("get", "/api/health"), ("get", "/api/models"), ("post", "/api/plan"), ("get", "/api/no-such-route"), ("delete", "/api/health")])
def test_a_foreign_origin_is_refused_on_every_route_and_method(foreign_client, method, path):
    response = getattr(foreign_client, method)(path)
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "forbidden_origin"


def test_a_rebound_host_header_is_refused_even_for_the_window(client):
    response = client.get("/api/health", headers={"host": "attacker.example"})
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "forbidden_origin"


def test_a_cross_site_fetch_without_origin_is_refused(anon_client):
    assert anon_client.get("/api/health", headers={"sec-fetch-site": "cross-site"}).status_code == 403
    assert anon_client.get("/api/health", headers={"sec-fetch-site": "same-origin"}).status_code == 200


DEV_SERVER_ORIGINS = [f"http://{host}:{port}" for host in ("localhost", "127.0.0.1") for port in (config.FRONTEND_PORT, config.FRONTEND_PORT + 1)]


@pytest.mark.parametrize("origin", DEV_SERVER_ORIGINS)
def test_a_release_engine_refuses_the_dev_server_origins(monkeypatch, origin):
    monkeypatch.delenv("FORMCRAFT_DEV", raising=False)
    assert origin not in config.window_origins()
    assert not LocalGuard(None, config.window_origins)._permitted(scope(), {"host": HOST, "origin": origin})


@pytest.mark.parametrize("origin", DEV_SERVER_ORIGINS)
def test_a_dev_engine_admits_the_dev_server_origins(monkeypatch, origin):
    monkeypatch.setenv("FORMCRAFT_DEV", "1")
    assert origin in config.window_origins()
    assert LocalGuard(None, config.window_origins)._permitted(scope(), {"host": HOST, "origin": origin})


def test_the_desktop_window_origins_are_admitted_in_both_modes(monkeypatch):
    for dev in ("1", "0"):
        monkeypatch.setenv("FORMCRAFT_DEV", dev)
        for origin in ("tauri://localhost", "http://tauri.localhost"):
            assert LocalGuard(None, config.window_origins)._permitted(scope(), {"host": HOST, "origin": origin})

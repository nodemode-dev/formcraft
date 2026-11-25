from fastapi.testclient import TestClient

from app.core import config, window_key

LOOPBACK_PEER = ("127.0.0.1", 50000)
ADAPTER_HEADER = "X-Formcraft-Window-Key"


def engine_origin() -> str:
    return f"http://127.0.0.1:{config.BACKEND_PORT}"


def stream(sid: str, query: str = "") -> str:
    return f"ws://127.0.0.1:{config.BACKEND_PORT}/api/terminal/{sid}/stream{query}"


def vite_origin() -> str:
    return f"http://localhost:{config.FRONTEND_PORT}"


def page(origin: str) -> TestClient:
    from app.main import app

    return TestClient(app, base_url=engine_origin(), headers={"Origin": origin}, client=LOOPBACK_PEER)


def fresh_claim(monkeypatch) -> None:
    monkeypatch.setattr(window_key, "STATE", {"claimed": False, "secondClaim": False})
    monkeypatch.setattr(window_key, "TICKETS", {})


def claim(client: TestClient) -> str:
    response = client.post("/api/window/key")
    assert response.status_code == 200
    return response.json()["key"]


def adapter_headers(key: str) -> dict:
    return {ADAPTER_HEADER: key, "Accept": "application/json"}

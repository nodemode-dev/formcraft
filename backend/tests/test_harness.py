from app.core import config


def test_the_window_reads_health_with_the_engine_version(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"ok": True, "version": config.VERSION}


def test_a_local_caller_without_the_window_key_reads_health(anon_client):
    assert anon_client.get("/api/health").status_code == 200


def test_a_local_caller_without_the_window_key_is_refused_a_ticket(anon_client):
    response = anon_client.post("/api/window/ticket")
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "window_key_required"


def test_the_window_gets_a_ticket_with_its_key(client):
    response = client.post("/api/window/ticket")
    assert response.status_code == 200
    assert response.json()["ticket"]


def test_a_foreign_origin_is_refused(foreign_client):
    response = foreign_client.get("/api/health")
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "forbidden_origin"


def test_a_peer_off_this_computer_is_refused(data_dir, window_headers):
    from fastapi.testclient import TestClient

    from app.main import app

    remote = TestClient(app, base_url=f"http://127.0.0.1:{config.BACKEND_PORT}", headers=window_headers, client=("203.0.113.9", 50000))
    assert remote.get("/api/health").status_code == 403


def test_capabilities_report_the_isolated_data_folder(client, data_dir):
    body = client.get("/api/capabilities").json()
    assert body["dataDir"] == str(data_dir)
    assert body["dataDirSource"] == "override"


def test_a_full_engine_start_lays_out_the_isolated_data_folder(client, data_dir):
    with client:
        assert client.get("/api/health").status_code == 200
    for name in config.SUBFOLDERS:
        assert (data_dir / name).is_dir()

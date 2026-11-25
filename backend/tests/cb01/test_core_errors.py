import pytest
from fastapi import FastAPI, Query
from fastapi.testclient import TestClient

from app.core import errors


@pytest.fixture
def api():
    app = FastAPI()
    errors.install(app)

    @app.get("/refuse")
    def refuse():
        raise errors.ApiError(409, "busy", "Busy now.")

    @app.get("/count")
    def count(n: int = Query(...)):
        return {"n": n}

    @app.post("/body")
    def body(payload: dict):
        return payload

    @app.get("/crash")
    def crash():
        raise RuntimeError("secret detail")

    return TestClient(app, raise_server_exceptions=False)


def test_an_api_error_becomes_its_status_code_and_message(api):
    response = api.get("/refuse")
    assert response.status_code == 409
    assert response.json() == {"error": {"code": "busy", "message": "Busy now."}}


def test_a_validation_error_is_a_400_naming_the_field_without_its_location(api):
    response = api.get("/count", params={"n": "many"})
    assert response.status_code == 400
    body = response.json()["error"]
    assert body["code"] == "invalid_request"
    assert "n:" in body["message"]
    assert "query" not in body["message"]


def test_a_missing_body_is_named_as_the_request(api):
    response = api.post("/body")
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_request"


def test_an_unknown_address_is_a_404_with_the_not_found_code(api):
    response = api.get("/nowhere")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"


def test_a_wrong_method_is_a_405_with_its_code(api):
    response = api.delete("/refuse")
    assert response.status_code == 405
    assert response.json()["error"]["code"] == "method_not_allowed"


def test_an_unexpected_error_is_a_500_that_hides_the_detail(api):
    response = api.get("/crash")
    assert response.status_code == 500
    assert response.json()["error"]["code"] == "internal_error"
    assert "secret detail" not in response.text


def test_the_field_path_drops_location_words_and_joins_the_rest():
    assert errors._field(("body", "options", 0, "key")) == "options.0.key"
    assert errors._field(("query",)) == "request"
    assert errors._field(()) == "request"


def test_the_engine_reports_unknown_routes_in_its_own_shape(client):
    response = client.get("/api/does-not-exist")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"

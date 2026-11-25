import pytest

from app.core import window_key


@pytest.fixture
def fresh(monkeypatch):
    monkeypatch.setattr(window_key, "STATE", {"claimed": False, "secondClaim": False})
    monkeypatch.setattr(window_key, "TICKETS", {})
    clock = {"now": 1000.0}
    monkeypatch.setattr(window_key.time, "monotonic", lambda: clock["now"])
    return clock


def test_only_the_exact_key_is_valid():
    assert window_key.valid(window_key.KEY)
    assert not window_key.valid(window_key.KEY + "x")
    assert not window_key.valid(window_key.KEY[:-1])
    assert not window_key.valid("")
    assert not window_key.valid(None)
    assert not window_key.valid(window_key.KEY.encode())


def test_a_non_ascii_value_is_refused_without_an_error():
    assert not window_key.valid(chr(233) * 10)


def test_the_key_is_claimed_once_and_a_second_claim_is_recorded(fresh):
    assert window_key.claim() == window_key.KEY
    assert window_key.STATE["secondClaim"] is False
    assert window_key.claim() is None
    assert window_key.STATE["secondClaim"] is True
    assert window_key.claim() is None


def test_a_ticket_is_spent_once(fresh):
    value = window_key.ticket()
    assert window_key.spend(value)
    assert not window_key.spend(value)


def test_tickets_are_unique(fresh):
    assert len({window_key.ticket() for _ in range(50)}) == 50


def test_a_ticket_expires_after_its_life(fresh):
    value = window_key.ticket()
    fresh["now"] += window_key.TICKET_LIFE + 0.01
    assert not window_key.spend(value)


def test_a_ticket_spent_at_the_edge_of_its_life_still_works(fresh):
    value = window_key.ticket()
    fresh["now"] += window_key.TICKET_LIFE
    assert window_key.spend(value)


def test_issuing_a_ticket_drops_expired_ones(fresh):
    old = window_key.ticket()
    fresh["now"] += window_key.TICKET_LIFE + 1
    new = window_key.ticket()
    assert old not in window_key.TICKETS
    assert new in window_key.TICKETS


@pytest.mark.parametrize("value", ["", None, 5, "never-issued"])
def test_spending_an_unknown_or_malformed_ticket_fails(fresh, value):
    assert not window_key.spend(value)


def test_the_ticket_route_needs_the_window_key(client, anon_client):
    assert anon_client.post("/api/window/ticket").json()["error"]["code"] == "window_key_required"
    other = anon_client.post("/api/window/ticket", headers={window_key.HEADER: "wrong"})
    assert other.status_code == 403
    first = client.post("/api/window/ticket").json()["ticket"]
    second = client.post("/api/window/ticket").json()["ticket"]
    assert first != second
    assert window_key.spend(first)

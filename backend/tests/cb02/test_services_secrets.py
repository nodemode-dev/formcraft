import json
import os
import sys

import pytest

from app.services import secrets


class FakeRing:
    priority = 5

    def __init__(self, broken_set=False, lossy=False):
        self.data = {}
        self.broken_set = broken_set
        self.lossy = lossy

    def get_password(self, service, name):
        return self.data.get((service, name))

    def set_password(self, service, name, value):
        if self.broken_set:
            raise RuntimeError("locked")
        if not self.lossy:
            self.data[(service, name)] = value

    def delete_password(self, service, name):
        if (service, name) not in self.data:
            raise KeyError(name)
        del self.data[(service, name)]


@pytest.fixture(autouse=True)
def fresh_status(monkeypatch):
    monkeypatch.setattr(secrets, "_status", None)


def _keys_file(data_dir):
    return data_dir / "settings" / "keys.json"


def _sealed_file(data_dir):
    return data_dir / "settings" / secrets.SEALED_FILE


def _use(monkeypatch, ring):
    monkeypatch.setattr(secrets, "_store", lambda: ring)
    return ring


def test_without_a_system_store_keys_go_to_the_private_file(data_dir):
    assert secrets.where()["store"] == "file"
    assert secrets.put("fal", "abcdefgh1234") == "file"
    assert secrets.get("fal") == "abcdefgh1234"
    assert secrets._file_all() == {"fal": "abcdefgh1234"}
    assert b"abcdefgh1234" not in _sealed_file(data_dir).read_bytes()
    assert not _keys_file(data_dir).exists()
    assert not (data_dir / "settings" / "keys.json.bak").exists()


@pytest.mark.skipif(sys.platform.startswith("win"), reason="posix permissions")
def test_the_key_file_is_readable_only_by_the_owner(data_dir):
    secrets.put("fal", "abcdefgh1234")
    assert os.stat(_sealed_file(data_dir)).st_mode & 0o077 == 0


def test_delete_removes_only_the_named_key(data_dir):
    secrets.put("fal", "abcdefgh1234")
    secrets.put("worldlabs", "zyxwvuts9876")
    secrets.delete("fal")
    assert secrets.get("fal") is None
    assert secrets.get("worldlabs") == "zyxwvuts9876"
    secrets.delete("fal")
    assert secrets.get("worldlabs") == "zyxwvuts9876"


def test_status_shows_last_four_only_for_keys_of_real_length(data_dir):
    secrets.put("fal", "abcdefgh1234")
    secrets.put("worldlabs", "short")
    got = secrets.status()
    assert got["fal"] == {"set": True, "last4": "1234"}
    assert got["worldlabs"] == {"set": True, "last4": None}
    assert got["store"] == "file"
    assert "abcdefgh1234" not in json.dumps(got)


def test_status_of_an_empty_store_reports_nothing_set(data_dir):
    got = secrets.status()
    assert got["fal"] == {"set": False, "last4": None}
    assert secrets.configured("worldlabs") is False


def test_put_and_delete_refresh_the_cached_status(data_dir):
    assert secrets.configured("fal") is False
    secrets.put("fal", "abcdefgh1234")
    assert secrets.configured("fal") is True
    secrets.delete("fal")
    assert secrets.configured("fal") is False


def test_status_copies_cannot_change_the_cache(data_dir):
    secrets.put("fal", "abcdefgh1234")
    first = secrets.status()
    first["fal"]["set"] = False
    assert secrets.status()["fal"]["set"] is True


def test_garbage_entries_in_the_key_file_are_ignored(data_dir):
    path = _keys_file(data_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"fal": 42, "worldlabs": "", "other": "kept-value"}))
    assert secrets.get("fal") is None
    assert secrets.get("worldlabs") is None
    assert secrets.get("other") == "kept-value"


def test_a_non_object_key_file_reads_as_empty(data_dir):
    path = _keys_file(data_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("[\"fal\"]")
    assert secrets.get("fal") is None
    assert secrets.store_name() == "file"


def test_a_working_system_store_takes_the_key_and_leaves_no_file_copy(data_dir, monkeypatch):
    ring = _use(monkeypatch, FakeRing())
    assert secrets.put("fal", "abcdefgh1234") == "system"
    assert ring.data[(secrets.SERVICE, "fal")] == "abcdefgh1234"
    assert secrets.get("fal") == "abcdefgh1234"
    assert secrets.store_name() == "system"
    assert secrets.where() == {"store": "system", "backend": "FakeRing"}
    assert not _keys_file(data_dir).exists()


def test_a_system_store_that_fails_to_save_falls_back_to_the_file(data_dir, monkeypatch):
    _use(monkeypatch, FakeRing(broken_set=True))
    assert secrets.put("fal", "abcdefgh1234") == "file"
    assert secrets.get("fal") == "abcdefgh1234"
    assert secrets.store_name() == "file"


def test_a_system_store_that_does_not_keep_the_value_falls_back_to_the_file(data_dir, monkeypatch):
    _use(monkeypatch, FakeRing(lossy=True))
    assert secrets.put("fal", "abcdefgh1234") == "file"
    assert secrets._file_all()["fal"] == "abcdefgh1234"


def test_a_file_key_moves_into_the_system_store_on_read(data_dir, monkeypatch):
    secrets.put("fal", "abcdefgh1234")
    ring = _use(monkeypatch, FakeRing())
    assert secrets.get("fal") == "abcdefgh1234"
    assert ring.data[(secrets.SERVICE, "fal")] == "abcdefgh1234"
    assert "fal" not in secrets._file_all()


def test_a_file_key_stays_in_the_file_when_migration_fails(data_dir, monkeypatch):
    secrets.put("fal", "abcdefgh1234")
    _use(monkeypatch, FakeRing(broken_set=True))
    assert secrets.get("fal") == "abcdefgh1234"
    assert secrets._file_all()["fal"] == "abcdefgh1234"


def test_delete_clears_both_stores_and_tolerates_a_missing_system_entry(data_dir, monkeypatch):
    secrets.put("fal", "abcdefgh1234")
    ring = _use(monkeypatch, FakeRing(broken_set=True))
    secrets.delete("fal")
    assert secrets.get("fal") is None
    ring.broken_set = False
    secrets.put("fal", "abcdefgh1234")
    secrets.delete("fal")
    assert ring.data == {}


def test_null_and_failing_keyrings_do_not_count_as_a_system_store():
    from keyring.backends import fail, null

    import keyring

    original = keyring.get_keyring()
    try:
        for ring in (null.Keyring(), fail.Keyring()):
            keyring.set_keyring(ring)
            assert secrets._store() is None
    finally:
        keyring.set_keyring(original)

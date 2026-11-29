"""API keys. The system keyring is read only when a key is needed for a run or a test; the key list and status come
from key-index.json, which names the providers kept there and their last four characters, never a key. The index
approach is adapted from FormVis (backend/app/services/secrets.py, Apache-2.0)."""

from __future__ import annotations

import json
import os
import sys
import threading
import uuid
from pathlib import Path

from app.core import config, durable

SERVICE = "formcraft"
PROVIDERS = ("fal", "worldlabs")
MIN_LENGTH = 8
MAX_LENGTH = 4096
_lock = threading.RLock()
_status: dict | None = None
_last: tuple[Path, str] | None = None
_held: dict[str, str] = {}
_asked: set[str] = set()


def _store():
    try:
        import keyring
        from keyring.backends import fail, null

        kr = keyring.get_keyring()
    except Exception:
        return None
    if isinstance(kr, (fail.Keyring, null.Keyring)) or getattr(kr, "priority", 1) <= 0:
        return None
    return kr


def _file() -> Path:
    return config.subdir("settings") / "keys.json"


def _file_all() -> dict:
    data = durable.read_json(_file(), {}, private=True)
    return {k: v for k, v in data.items() if isinstance(v, str) and v} if isinstance(data, dict) else {}


def _file_save(data: dict) -> None:
    path = _file()
    if os.name != "nt":
        os.chmod(path.parent, 0o700)
    temporary = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        with os.fdopen(os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as fh:
            json.dump(data, fh, indent=2)
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)
    path.with_name("keys.json.bak").unlink(missing_ok=True)


def _file_write(name: str, value: str) -> None:
    data = _file_all()
    data[name] = value
    _file_save(data)


def _file_clear(name: str) -> None:
    data = _file_all()
    if name in data:
        del data[name]
        _file_save(data)


def _index_file() -> Path:
    return config.subdir("settings") / "key-index.json"


def _index() -> dict:
    data = durable.read_json(_index_file(), {}, private=True)
    return {k: v for k, v in data.items() if isinstance(v, dict)} if isinstance(data, dict) else {}


def _index_set(name: str, value: str) -> None:
    global _status
    entry = {"last4": value[-4:] if len(value) >= MIN_LENGTH else None}
    data = _index()
    if data.get(name) != entry:
        _status = None
        durable.write_json(_index_file(), {**data, name: entry}, private=True, keep_backup=False)


def _index_drop(name: str) -> None:
    global _status
    data = _index()
    if name in data:
        _status = None
        durable.write_json(_index_file(), {k: v for k, v in data.items() if k != name}, private=True, keep_backup=False)


def where() -> dict:
    kr = _store()
    if kr:
        return {"store": "system", "backend": type(kr).__name__}
    if os.name == "nt":
        return {"store": "file", "backend": "file protected only by the Windows account permissions on its folder"}
    return {"store": "file", "backend": "file readable only by you"}


def store_name() -> str:
    with _lock:
        if _last and _last[0] == _file():
            return _last[1]
        if _store() is None or _file_all():
            return "file"
        return "system"


def system_name() -> str | None:
    kr = _store()
    if not kr:
        return None
    if "kwallet" in type(kr).__module__.lower():
        return "kwallet"
    if sys.platform == "darwin":
        return "keychain"
    if os.name == "nt":
        return "credential-manager"
    return "secret-service"


def _lookup(name: str) -> tuple[str | None, str | None]:
    with _lock:
        kr = _store()
        if not kr:
            value = _file_all().get(name)
            return value, "file" if value else None
        if name in _held:
            return _held[name], "system"
        legacy = _file_all().get(name)
        indexed = name in _index()
        if not indexed and not legacy and name in _asked:
            return None, None
        answered = True
        try:
            value = kr.get_password(SERVICE, name)
        except Exception:
            value, answered = None, False
        if value:
            _held[name] = value
            _index_set(name, value)
            return value, "system"
        if indexed and answered:
            _index_drop(name)
        if not legacy:
            if answered:
                _asked.add(name)
            return None, None
        try:
            kr.set_password(SERVICE, name, legacy)
            if kr.get_password(SERVICE, name) == legacy:
                _held[name] = legacy
                _index_set(name, legacy)
                _file_clear(name)
                return legacy, "system"
        except Exception:
            pass
        return legacy, "file"


def get(name: str) -> str | None:
    return _lookup(name)[0]


def put(name: str, value: str) -> str:
    global _status, _last
    with _lock:
        _status = None
        _last = None
        kr = _store()
        if kr:
            try:
                kr.set_password(SERVICE, name, value)
                if kr.get_password(SERVICE, name) == value:
                    _held[name] = value
                    _asked.discard(name)
                    _index_set(name, value)
                    _file_clear(name)
                    _last = (_file(), "system")
                    return "system"
            except Exception:
                pass
        _held.pop(name, None)
        _index_drop(name)
        _file_write(name, value)
        _last = (_file(), "file")
        return "file"


def delete(name: str) -> None:
    global _status, _last
    with _lock:
        _status = None
        _last = None
        kr = _store()
        if kr:
            try:
                kr.delete_password(SERVICE, name)
            except Exception:
                pass
        _held.pop(name, None)
        _asked.discard(name)
        _index_drop(name)
        _file_clear(name)


def configured(name: str) -> bool:
    if status()[name]["set"]:
        return True
    return bool(_lookup(name)[0]) and bool(status()[name]["set"])


def status() -> dict:
    global _status
    with _lock:
        if _status is None:
            fresh: dict = {}
            stores: dict = {}
            index = _index() if _store() else {}
            for name in PROVIDERS:
                if name in index:
                    stores[name] = "system"
                    fresh[name] = {"set": True, "last4": index[name].get("last4") or None}
                    continue
                value = _file_all().get(name)
                stores[name] = "file" if value else None
                fresh[name] = {"set": bool(value), "last4": value[-4:] if value and len(value) >= MIN_LENGTH else None}
            _status = {**fresh, "stores": stores}
        return {**{k: dict(v) for k, v in _status.items()}, "store": store_name(), "system": system_name()}


def warm() -> None:
    try:
        status()
    except Exception:
        pass

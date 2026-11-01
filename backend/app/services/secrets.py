from __future__ import annotations

import threading
from pathlib import Path

from app.core import config, durable

SERVICE = "formcraft"
PROVIDERS = ("fal", "worldlabs")
MIN_LENGTH = 8
MAX_LENGTH = 4096
_lock = threading.RLock()
_status: dict | None = None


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
    durable.write_json(_file(), data, private=True, keep_backup=False)
    _file().with_name("keys.json.bak").unlink(missing_ok=True)


def _file_write(name: str, value: str) -> None:
    data = _file_all()
    data[name] = value
    _file_save(data)


def _file_clear(name: str) -> None:
    data = _file_all()
    if name in data:
        del data[name]
        _file_save(data)


def where() -> dict:
    kr = _store()
    return {"store": "system" if kr else "file", "backend": type(kr).__name__ if kr else "file readable only by you"}


def store_name() -> str:
    with _lock:
        if _store() is None or _file_all():
            return "file"
        return "system"


def get(name: str) -> str | None:
    with _lock:
        kr = _store()
        if not kr:
            return _file_all().get(name)
        try:
            value = kr.get_password(SERVICE, name)
        except Exception:
            value = None
        if value:
            return value
        legacy = _file_all().get(name)
        if legacy:
            try:
                kr.set_password(SERVICE, name, legacy)
                if kr.get_password(SERVICE, name) == legacy:
                    _file_clear(name)
            except Exception:
                pass
        return legacy


def put(name: str, value: str) -> str:
    global _status
    with _lock:
        _status = None
        kr = _store()
        if kr:
            try:
                kr.set_password(SERVICE, name, value)
                if kr.get_password(SERVICE, name) == value:
                    _file_clear(name)
                    return "system"
            except Exception:
                pass
        _file_write(name, value)
        return "file"


def delete(name: str) -> None:
    global _status
    with _lock:
        _status = None
        kr = _store()
        if kr:
            try:
                kr.delete_password(SERVICE, name)
            except Exception:
                pass
        _file_clear(name)


def configured(name: str) -> bool:
    return bool(status()[name]["set"])


def status() -> dict:
    global _status
    with _lock:
        if _status is None:
            fresh: dict = {}
            for name in PROVIDERS:
                value = get(name)
                fresh[name] = {"set": bool(value), "last4": value[-4:] if value and len(value) >= MIN_LENGTH else None}
            _status = fresh
        return {**{k: dict(v) for k, v in _status.items()}, "store": store_name()}


def warm() -> None:
    try:
        status()
    except Exception:
        pass

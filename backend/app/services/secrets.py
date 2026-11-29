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
        try:
            value = kr.get_password(SERVICE, name)
        except Exception:
            value = None
        if value:
            return value, "system"
        legacy = _file_all().get(name)
        if not legacy:
            return None, None
        try:
            kr.set_password(SERVICE, name, legacy)
            if kr.get_password(SERVICE, name) == legacy:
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
                    _file_clear(name)
                    _last = (_file(), "system")
                    return "system"
            except Exception:
                pass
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
        _file_clear(name)


def configured(name: str) -> bool:
    return bool(status()[name]["set"])


def status() -> dict:
    global _status
    with _lock:
        if _status is None:
            fresh: dict = {}
            stores: dict = {}
            for name in PROVIDERS:
                value, stores[name] = _lookup(name)
                fresh[name] = {"set": bool(value), "last4": value[-4:] if value and len(value) >= MIN_LENGTH else None}
            _status = {**fresh, "stores": stores}
        return {**{k: dict(v) for k, v in _status.items()}, "store": store_name(), "system": system_name()}


def warm() -> None:
    try:
        status()
    except Exception:
        pass

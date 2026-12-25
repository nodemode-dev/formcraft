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
from app.core.errors import ApiError

SERVICE = "formcraft"
PROVIDERS = ("fal", "worldlabs")
MIN_LENGTH = 8
MAX_LENGTH = 4096
SEALED_FILE = "keys.sealed"
SEAL_KEY_FILE = "keys.key"
SEAL_TAG = b"fck1"
_sealing: dict[str, bytes] = {}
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


def _sealed_file() -> Path:
    return config.subdir("settings") / SEALED_FILE


def use_sealing_key(key: bytes) -> None:
    if len(key) != 32:
        raise ValueError("the sealing key must be 32 bytes")
    _sealing["key"] = key


def _private_write(path: Path, data: bytes) -> None:
    if os.name != "nt":
        os.chmod(path.parent, 0o700)
    temporary = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        with os.fdopen(os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as fh:
            fh.write(data)
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def key_dir() -> Path:
    given = os.environ.get("FORMCRAFT_SEAL_DIR", "").strip()
    if given:
        return Path(given).expanduser()
    home = Path.home()
    if sys.platform == "darwin":
        return home / "Library" / "Preferences" / "ai.nodemode.formcraft"
    if os.name == "nt":
        return Path(os.environ.get("LOCALAPPDATA") or home / "AppData" / "Local") / "formcraft-keys"
    base = Path(os.environ.get("XDG_CONFIG_HOME") or ".")
    return (base if base.is_absolute() else home / ".config") / "formcraft"


def _unreadable(why: str) -> ApiError:
    return ApiError(500, "keys_unreadable", f"formcraft could not open its encrypted keys file ({why}). The file is left as it is and no key in it was changed; restore {key_dir() / SEAL_KEY_FILE} or remove {_sealed_file()} and save the keys again.")


def _aead():
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    if "key" not in _sealing:
        folder = key_dir()
        if folder.resolve() == _sealed_file().parent.resolve():
            folder = folder / "seal"
        held = folder / SEAL_KEY_FILE
        if not held.is_file():
            if _sealed_file().exists():
                raise _unreadable(f"its key {held} is missing")
            folder.mkdir(mode=0o700, parents=True, exist_ok=True)
            _private_write(held, os.urandom(32))
        key = held.read_bytes()
        if len(key) != 32:
            raise _unreadable(f"its key {held} is not 32 bytes")
        _sealing["key"] = key
    return AESGCM(_sealing["key"])


def _unsealed() -> dict:
    try:
        blob = _sealed_file().read_bytes()
    except FileNotFoundError:
        return {}
    except OSError as err:
        raise _unreadable(str(err)) from None
    if not blob.startswith(SEAL_TAG) or len(blob) < len(SEAL_TAG) + 28:
        raise _unreadable("it is not a formcraft keys file")
    try:
        data = json.loads(_aead().decrypt(blob[len(SEAL_TAG):len(SEAL_TAG) + 12], blob[len(SEAL_TAG) + 12:], SEAL_TAG))
    except ApiError:
        raise
    except Exception:
        raise _unreadable("it does not decrypt with its key") from None
    if not isinstance(data, dict):
        raise _unreadable("its content is not a list of keys")
    return data


def _file_all() -> dict:
    sealed = _unsealed()
    data = durable.read_json(_file(), {}, private=True) if _file().exists() else None
    plain = data if isinstance(data, dict) else {}
    found = {k: v for k, v in {**plain, **sealed}.items() if isinstance(v, str) and v}
    if data is not None:
        _file_save(found)
    return found


def _file_save(data: dict) -> None:
    path = _file()
    aead = _aead()
    nonce = os.urandom(12)
    _private_write(_sealed_file(), SEAL_TAG + nonce + aead.encrypt(nonce, json.dumps(data).encode("utf-8"), SEAL_TAG))
    path.unlink(missing_ok=True)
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
    return {"store": "file", "backend": "encrypted file readable only by you"}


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
            return _held[name], "system" if name in _index() else "file"
        newer = _file_all().get(name)
        if newer:
            _held[name] = newer
            try:
                kr.set_password(SERVICE, name, newer)
                if kr.get_password(SERVICE, name) == newer:
                    _index_set(name, newer)
                    _file_clear(name)
                    return newer, "system"
            except Exception:
                pass
            _index_drop(name)
            return newer, "file"
        indexed = name in _index()
        if not indexed and name in _asked:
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
        if answered:
            _asked.add(name)
        return None, None


def get(name: str) -> str | None:
    return _lookup(name)[0]


def peek(name: str) -> dict:
    with _lock:
        if _store():
            held = _index().get(name)
            if held:
                return {"set": True, "last4": held.get("last4") or None, "kept": "system"}
        value = _file_all().get(name)
        return {"set": bool(value), "last4": value[-4:] if value and len(value) >= MIN_LENGTH else None, "kept": "file" if value else None}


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

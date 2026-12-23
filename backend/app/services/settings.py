from __future__ import annotations

import os
import re
import sys
import threading
from pathlib import Path

from app.core import config, durable
from app.core.errors import ApiError
from app.services import naming

FILE_VERSION = 1
KEYS = ("downloadDir", "namingScheme", "autoDownload", "askLocation", "strategy", "agentsAllowed")
SECTIONS = ("providers", "assistant", "window", "characters", "dock")
STRATEGIES = ("upgrade", "downgrade", "strict")
DEFAULT_STRATEGY = "upgrade"
_lock = threading.RLock()


def _file() -> Path:
    return config.subdir("settings") / "settings.json"


def _xdg_downloads(home: Path) -> Path | None:
    base = Path(os.environ.get("XDG_CONFIG_HOME") or home / ".config")
    try:
        text = (base / "user-dirs.dirs").read_text(encoding="utf-8")
    except OSError:
        return None
    found = re.search(r'^XDG_DOWNLOAD_DIR\s*=\s*"?([^"\n]+)"?\s*$', text, re.M)
    if not found:
        return None
    value = found.group(1).replace("$HOME", str(home))
    return Path(value) if os.path.isabs(value) else None


def default_download_dir() -> Path:
    home = Path.home()
    if sys.platform.startswith("win"):
        candidate = Path(os.environ.get("USERPROFILE") or home) / "Downloads"
    elif sys.platform == "darwin":
        candidate = home / "Downloads"
    else:
        candidate = _xdg_downloads(home) or home / "Downloads"
    if candidate.is_dir() or candidate.parent.is_dir():
        return candidate
    return config.subdir("downloads")


def _stored() -> dict:
    data = durable.read_json(_file(), {})
    stored = {"downloadDir": "", "namingScheme": naming.DEFAULT_SCHEME, "autoDownload": False, "askLocation": False, "strategy": DEFAULT_STRATEGY, "agentsAllowed": False}
    if not isinstance(data, dict):
        return stored
    if isinstance(data.get("downloadDir"), str):
        stored["downloadDir"] = data["downloadDir"]
    if isinstance(data.get("namingScheme"), str):
        try:
            stored["namingScheme"] = naming.validate_scheme(data["namingScheme"])
        except naming.SchemeError:
            pass
    if isinstance(data.get("autoDownload"), bool):
        stored["autoDownload"] = data["autoDownload"]
    if isinstance(data.get("askLocation"), bool):
        stored["askLocation"] = data["askLocation"]
    if data.get("strategy") in STRATEGIES:
        stored["strategy"] = data["strategy"]
    if isinstance(data.get("agentsAllowed"), bool):
        stored["agentsAllowed"] = data["agentsAllowed"]
    return stored


def get() -> dict:
    with _lock:
        stored = _stored()
    return {"downloadDir": stored["downloadDir"] or str(default_download_dir()), "namingScheme": stored["namingScheme"], "autoDownload": stored["autoDownload"], "askLocation": stored["askLocation"], "strategy": stored["strategy"], "agentsAllowed": stored["agentsAllowed"]}


def _check_dir(raw: str) -> str:
    text = raw.strip()
    if not text:
        return ""
    path = Path(text).expanduser()
    if not path.is_absolute():
        raise ApiError(400, "invalid_setting", "The download folder must be a full path.")
    try:
        path.mkdir(parents=True, exist_ok=True)
    except OSError:
        raise ApiError(400, "invalid_setting", "That download folder cannot be created.") from None
    if not os.access(path, os.W_OK):
        raise ApiError(400, "invalid_setting", "That download folder is not writable.")
    return str(path)


def update(partial: dict) -> dict:
    unknown = [key for key in partial if key not in KEYS]
    if unknown:
        raise ApiError(400, "unknown_setting", f"There is no setting called {unknown[0]}.")
    with _lock:
        stored = _stored()
        if "downloadDir" in partial:
            if not isinstance(partial["downloadDir"], str):
                raise ApiError(400, "invalid_setting", "downloadDir must be text.")
            stored["downloadDir"] = _check_dir(partial["downloadDir"])
        if "namingScheme" in partial:
            if not isinstance(partial["namingScheme"], str):
                raise ApiError(400, "invalid_setting", "namingScheme must be text.")
            try:
                stored["namingScheme"] = naming.validate_scheme(partial["namingScheme"])
            except naming.SchemeError as err:
                raise ApiError(400, "invalid_naming_scheme", str(err)) from None
        if "autoDownload" in partial:
            if not isinstance(partial["autoDownload"], bool):
                raise ApiError(400, "invalid_setting", "autoDownload must be true or false.")
            stored["autoDownload"] = partial["autoDownload"]
        if "askLocation" in partial:
            if not isinstance(partial["askLocation"], bool):
                raise ApiError(400, "invalid_setting", "askLocation must be true or false.")
            stored["askLocation"] = partial["askLocation"]
        if "strategy" in partial:
            if partial["strategy"] not in STRATEGIES:
                raise ApiError(400, "invalid_setting", "strategy must be upgrade, downgrade or strict.")
            stored["strategy"] = partial["strategy"]
        if "agentsAllowed" in partial:
            if not isinstance(partial["agentsAllowed"], bool):
                raise ApiError(400, "invalid_setting", "agentsAllowed must be true or false.")
            stored["agentsAllowed"] = partial["agentsAllowed"]
        durable.write_json(_file(), {"version": FILE_VERSION, **_sections(), **stored})
    return get()


def _sections() -> dict:
    data = durable.read_json(_file(), {})
    return {name: data[name] for name in SECTIONS if isinstance(data, dict) and name in data}


def section(name: str) -> object:
    with _lock:
        return _sections().get(name)


def set_section(name: str, value: object) -> None:
    if name not in SECTIONS:
        raise ApiError(400, "unknown_setting", f"There is no setting called {name}.")
    with _lock:
        durable.write_json(_file(), {"version": FILE_VERSION, **_sections(), name: value, **_stored()})


def download_dir() -> Path:
    with _lock:
        stored = _stored()["downloadDir"]
    return Path(stored) if stored else default_download_dir()


def naming_scheme() -> str:
    with _lock:
        return _stored()["namingScheme"]


def auto_download() -> bool:
    with _lock:
        return _stored()["autoDownload"]


def strategy() -> str:
    with _lock:
        return _stored()["strategy"]


def agents_allowed() -> bool:
    with _lock:
        return _stored()["agentsAllowed"]

from __future__ import annotations

import contextlib
import json
import os
import shutil
import sys
import time
import uuid
from pathlib import Path


def _backup(path: Path) -> Path:
    return path.with_name(path.name + ".bak")


def _say(text: str) -> None:
    with contextlib.suppress(OSError, ValueError, AttributeError):
        print(f"formcraft: {text}", file=sys.__stderr__)


def _parse(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def set_aside(path: Path, reason: Exception | str) -> Path:
    aside = path.with_name(f"{path.name}.damaged-{time.strftime('%Y%m%d-%H%M%S')}")
    with contextlib.suppress(OSError):
        os.replace(path, aside)
    _say(f"{path.name} could not be read ({reason}); set aside as {aside.name}")
    return aside


def read_json(path: Path, default, *, private: bool = False):
    try:
        return _parse(path)
    except FileNotFoundError:
        pass
    except (OSError, ValueError) as exc:
        set_aside(path, exc)
    try:
        data = _parse(_backup(path))
    except (OSError, ValueError):
        return json.loads(json.dumps(default))
    _say(f"{path.name} restored from {path.name}.bak")
    with contextlib.suppress(OSError):
        write_json(path, data, keep_backup=False, private=private)
    return data


def write_json(path: Path, data, *, private: bool = False, indent: int | None = 2, keep_backup: bool = True) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        temporary.write_text(json.dumps(data, indent=indent), encoding="utf-8")
        if private:
            with contextlib.suppress(OSError):
                os.chmod(temporary, 0o600)
        if keep_backup and path.is_file():
            with contextlib.suppress(OSError):
                shutil.copyfile(path, _backup(path))
                if private:
                    os.chmod(_backup(path), 0o600)
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)

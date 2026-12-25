import json
import logging
import os
import signal
import socket
import sys
import time
from logging.handlers import RotatingFileHandler
from pathlib import Path

from app.core import config

LOG_NAME = "formcraft-engine.log"
LOCK_NAME = "engine.lock"
PORT_NAME = "engine.port"
KEPT_PORT_NAME = "window-port.txt"
LOG_BYTES = 1_048_576
LOG_KEEP = 3
STARTED = time.time()
_FORMAT = "%(asctime)s %(levelname)s %(name)s %(message)s"
_LOGGERS = ("formcraft", "uvicorn", "uvicorn.error", "uvicorn.access")


class AlreadyRunning(RuntimeError):
    pass


def apply_switches(argv: list[str]) -> list[str]:
    rest: list[str] = []
    items = list(argv)
    valued = {"--user-data-dir": "FORMCRAFT_DATA_DIR", "--port": "FORMCRAFT_PORT", "--log-level": "FORMCRAFT_LOG_LEVEL"}
    i = 0
    while i < len(items):
        arg = items[i]
        name, eq, value = arg.partition("=")
        if name in valued:
            if not eq:
                i += 1
                value = items[i] if i < len(items) else ""
            if value:
                os.environ[valued[name]] = value
        else:
            rest.append(arg)
        i += 1
    return rest


def log_path(data: Path) -> Path:
    folder = data / "logs"
    folder.mkdir(parents=True, exist_ok=True)
    return folder / LOG_NAME


def start_logging(data: Path) -> Path:
    stop_logging()
    path = log_path(data)
    try:
        size = int(os.environ.get("FORMCRAFT_LOG_BYTES", "") or LOG_BYTES)
    except ValueError:
        size = LOG_BYTES
    level = getattr(logging, os.environ.get("FORMCRAFT_LOG_LEVEL", "INFO").upper(), logging.INFO)
    handler = RotatingFileHandler(path, maxBytes=max(size, 1024), backupCount=LOG_KEEP, encoding="utf-8")
    handler.setFormatter(logging.Formatter(_FORMAT))
    handler.set_name("formcraft-file")
    for name in _LOGGERS:
        log = logging.getLogger(name)
        log.addHandler(handler)
        if name == "formcraft" or log.level == logging.NOTSET or log.level > level:
            log.setLevel(level)
    logging.getLogger("formcraft").info("engine started, pid %s, data folder %s", os.getpid(), data)
    return path


def stop_logging() -> None:
    for name in _LOGGERS:
        log = logging.getLogger(name)
        for handler in list(log.handlers):
            if handler.get_name() == "formcraft-file":
                log.removeHandler(handler)
                handler.close()


def alive(pid: int) -> bool:
    if pid <= 0:
        return False
    if sys.platform == "win32":
        import ctypes
        handle = ctypes.windll.kernel32.OpenProcess(0x1000, False, pid)
        if handle:
            ctypes.windll.kernel32.CloseHandle(handle)
        return bool(handle)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    try:
        with open(f"/proc/{pid}/stat") as f:
            return f.read().rpartition(")")[2].split()[0] != "Z"
    except (OSError, IndexError):
        return True


def identity(pid: int) -> str:
    if not sys.platform.startswith("linux"):
        return ""
    try:
        with open(f"/proc/{pid}/stat") as f:
            return f.read().rpartition(")")[2].split()[19]
    except (OSError, IndexError):
        return ""


def parent_pid() -> int:
    try:
        value = int(os.environ.get("FORMCRAFT_PARENT_PID", "") or 0)
    except ValueError:
        return 0
    return value if value > 1 else 0


def _is_engine(pid: int, info: dict) -> bool:
    token = info.get("token") or ""
    if token:
        return identity(pid) == token
    if not sys.platform.startswith("linux"):
        return True
    try:
        with open(f"/proc/{pid}/cmdline", "rb") as f:
            return b"formcraft" in f.read().lower()
    except OSError:
        return True


def _orphaned(info: dict) -> bool:
    try:
        parent = int(info.get("parent") or 0)
    except (TypeError, ValueError):
        return False
    if parent <= 1:
        return False
    if not alive(parent):
        return True
    was = info.get("parent_token") or ""
    now = identity(parent)
    return bool(was and now and was != now)


def _retire(pid: int) -> bool:
    for sig, wait in ((signal.SIGTERM, 4.0), (getattr(signal, "SIGKILL", signal.SIGTERM), 2.0)):
        try:
            os.kill(pid, sig)
        except ProcessLookupError:
            return True
        except OSError:
            return False
        end = time.monotonic() + wait
        while time.monotonic() < end:
            if not alive(pid):
                return True
            time.sleep(0.1)
    return not alive(pid)


def claim(data: Path) -> Path:
    lock = data / LOCK_NAME
    try:
        info = json.loads(lock.read_text())
        held = int(info.get("pid", 0))
    except (OSError, ValueError, AttributeError, TypeError):
        info, held = {}, 0
    if held and held != os.getpid() and not config.is_android() and alive(held) and _is_engine(held, info):
        if not (info.get("token") and _orphaned(info) and _retire(held)):
            raise AlreadyRunning(f"formcraft is already running on {data} (engine process {held}).")
    parent = parent_pid()
    if held != os.getpid():
        (data / PORT_NAME).unlink(missing_ok=True)
    lock.write_text(json.dumps({"pid": os.getpid(), "started": int(STARTED), "token": identity(os.getpid()), "parent": parent, "parent_token": identity(parent) if parent else ""}))
    return lock


def release(data: Path) -> None:
    lock = data / LOCK_NAME
    try:
        if int(json.loads(lock.read_text()).get("pid", 0)) == os.getpid():
            (data / PORT_NAME).unlink(missing_ok=True)
            lock.unlink()
    except (OSError, ValueError, AttributeError):
        pass


def free_port(port: int = 0) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        if port and sys.platform != "win32":
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        probe.bind(("127.0.0.1", port))
        return probe.getsockname()[1]


def steady_port(data: Path) -> int:
    kept = data / KEPT_PORT_NAME
    try:
        port = int(kept.read_text(encoding="utf-8"))
        if 1024 <= port <= 65535:
            return free_port(port)
    except (OSError, ValueError):
        pass
    port = free_port()
    try:
        kept.write_text(str(port), encoding="utf-8")
    except OSError:
        pass
    return port


def listening_port(server) -> int:
    try:
        return int(server.servers[0].sockets[0].getsockname()[1])
    except (AttributeError, IndexError, OSError, TypeError):
        return 0


def announce_port(data: Path, server) -> None:
    import threading

    def run() -> None:
        while not server.started:
            if server.should_exit:
                return
            time.sleep(0.05)
        port = listening_port(server)
        if port <= 0:
            return
        final = data / PORT_NAME
        part = data / f".{PORT_NAME}.{os.getpid()}.tmp"
        try:
            part.write_text(json.dumps({"port": port, "pid": os.getpid()}))
            os.replace(part, final)
        except OSError:
            part.unlink(missing_ok=True)

    threading.Thread(target=run, name="formcraft-port-file", daemon=True).start()

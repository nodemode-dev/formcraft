import os
import sys
from pathlib import Path

APP_NAME = "formcraft"
VERSION = "0.13.1"
FRONTEND_PORT = 5400
BACKEND_PORT = 8400
SUBFOLDERS = ("library", "thumbs", "downloads", "db", "settings", "logs")
BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_DIR = BACKEND_DIR.parent


def is_dev() -> bool:
    return os.environ.get("FORMCRAFT_DEV") == "1"


def is_android() -> bool:
    return os.environ.get("FORMCRAFT_PLATFORM") == "android" or sys.platform == "android"


def platform_name() -> str:
    if is_android():
        return "android"
    if sys.platform == "darwin":
        return "macos"
    if sys.platform.startswith("win"):
        return "windows"
    return "linux"


def platform_data_dir() -> Path:
    home = Path.home()
    if sys.platform == "darwin":
        return home / "Library" / "Application Support" / APP_NAME
    if sys.platform.startswith("win"):
        return Path(os.environ.get("APPDATA") or home / "AppData" / "Roaming") / APP_NAME
    base = Path(os.environ.get("XDG_DATA_HOME") or ".")
    return (base if base.is_absolute() else home / ".local" / "share") / APP_NAME


def data_dir() -> Path:
    raw = os.environ.get("FORMCRAFT_DATA_DIR")
    path = Path(os.path.abspath(Path(raw).expanduser())) if raw else platform_data_dir()
    path.mkdir(parents=True, exist_ok=True)
    return path


def data_dir_source() -> str:
    return "override" if os.environ.get("FORMCRAFT_DATA_DIR") else "default"


def subdir(name: str) -> Path:
    path = data_dir() / name
    path.mkdir(parents=True, exist_ok=True)
    return path


def ensure_layout() -> Path:
    root = data_dir()
    for name in SUBFOLDERS:
        (root / name).mkdir(parents=True, exist_ok=True)
    return root


def dist_dir() -> Path | None:
    raw = os.environ.get("FORMCRAFT_DIST")
    folder = Path(raw).expanduser() if raw else REPO_DIR / "frontend" / "dist"
    return folder if (folder / "index.html").is_file() else None


NOTICES_NAME = "THIRD-PARTY-NOTICES.txt"


def notices_path() -> Path:
    given = os.environ.get("FORMCRAFT_NOTICES", "").strip()
    if given:
        return Path(given)
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", "")) / NOTICES_NAME
    return REPO_DIR / NOTICES_NAME


def engine_port() -> int:
    raw = os.environ.get("FORMCRAFT_PORT", "").strip()
    if raw:
        return int(raw)
    return BACKEND_PORT if is_dev() else 0


def cors_origins() -> list[str]:
    return [f"http://localhost:{FRONTEND_PORT}", f"http://127.0.0.1:{FRONTEND_PORT}"]


def window_origins() -> list[str]:
    preview = FRONTEND_PORT + 1
    desktop = ["tauri://localhost", "http://tauri.localhost"]
    if not is_dev():
        return desktop
    return [*cors_origins(), f"http://localhost:{preview}", f"http://127.0.0.1:{preview}", *desktop]

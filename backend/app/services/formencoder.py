from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

from app.services import formportal_paths

PAGE ="https://formencoder.formai.studio/"
DEFAULT_PORT = 8270
LOCAL_HEADER = "x-formencoder-local"
SOURCE_HEADER = "x-formencoder-source"
SOURCE = "formcraft"
HEALTH_SECONDS = 1.0
SEND_SECONDS = 60.0
PRESETS = (
    ("system/match-source-high", "Match source, high quality (MP4)"),
    ("system/webm-vp9-1080p", "WebM VP9 1080p"),
    ("system/youtube-1080p", "YouTube 1080p"),
    ("system/instagram-reels", "Instagram Reels"),
    ("system/tiktok", "TikTok"),
    ("system/prores-422", "ProRes 422"),
    ("system/gif-720", "GIF 720"),
)


def data_dir() -> Path:
    raw = os.environ.get("FORMENCODER_DATA_DIR", "").strip()
    return Path(raw).expanduser() if raw else Path.home() / "Formencoder"


def _health(url: str) -> dict | None:
    try:
        with urllib.request.urlopen(urllib.request.Request(f"{url}/api/health", headers={LOCAL_HEADER: "1"}), timeout=HEALTH_SECONDS) as r:
            body = json.loads(r.read().decode() or "null")
    except (urllib.error.URLError, OSError, ValueError):
        return None
    return body if isinstance(body, dict) and body.get("name") == "formencoder" and body.get("status") == "ok" else None


def running() -> tuple[str, dict] | None:
    seen: list[str] = []
    env = os.environ.get("FORMENCODER_URL", "").strip().rstrip("/")
    if env:
        seen.append(env)
    try:
        url = json.loads((data_dir() / "engine.json").read_text(encoding="utf-8")).get("url")
        if isinstance(url, str) and url.startswith("http://127.0.0.1:"):
            seen.append(url.rstrip("/"))
    except (OSError, ValueError, AttributeError):
        pass
    seen.append(f"http://127.0.0.1:{os.environ.get('FORMENCODER_PORT', '') or DEFAULT_PORT}")
    for url in dict.fromkeys(seen):
        health = _health(url)
        if health:
            return url, health
    return None


def installed() -> str | None:
    exe = shutil.which("formencoder")
    if exe:
        return exe
    portal = formportal_paths.program("formencoder", ("formencoder", "FormEncoder"))
    if portal is not None:
        return str(portal)
    places: list[Path] = []
    if sys.platform == "darwin":
        for root in (Path("/Applications"), Path.home() / "Applications"):
            places += [root / "FormEncoder.app", root / "formencoder.app"]
    elif os.name == "nt":
        for base in (os.environ.get("LOCALAPPDATA"), os.environ.get("ProgramFiles")):
            if base:
                places += [Path(base) / "FormEncoder" / "formencoder.exe", Path(base) / "Programs" / "FormEncoder" / "formencoder.exe", Path(base) / "formencoder" / "formencoder.exe"]
    else:
        places += [Path("/usr/bin/formencoder"), Path("/opt/FormEncoder/formencoder"), Path.home() / "Applications" / "FormEncoder.AppImage"]
    return next((str(p) for p in places if p.exists()), None)


def state() -> dict:
    live = running()
    app = installed()
    base = {"page": PAGE, "presets": [{"id": i, "label": label} for i, label in PRESETS]}
    if live:
        return {**base, "installed": True, "running": True, "url": live[0], "version": live[1].get("version"), "app": app}
    return {**base, "installed": app is not None, "running": False, "url": None, "version": None, "app": app}


def _rpc(url: str, command: str, params: dict) -> dict:
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "command.execute", "params": {"command": command, "params": params}}).encode()
    req = urllib.request.Request(f"{url}/api/rpc", data=body, method="POST", headers={LOCAL_HEADER: "1", SOURCE_HEADER: SOURCE, "content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=SEND_SECONDS) as r:
        reply = json.loads(r.read().decode() or "null")
    if isinstance(reply, dict) and reply.get("error"):
        err = reply["error"]
        raise ValueError(err.get("message") if isinstance(err, dict) else str(err))
    return reply.get("result") if isinstance(reply, dict) else {}


def _launch(app: str, path: Path) -> None:
    if sys.platform == "darwin" and app.endswith(".app"):
        args = ["open", "-a", app, "--args", str(path)]
    else:
        args = [app, str(path)]
    flags = 0x00000008 | 0x00000200 if os.name == "nt" else 0
    subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=flags, start_new_session=os.name != "nt")


def send(path: Path, preset: str | None, start: bool) -> dict:
    if preset is not None and not (isinstance(preset, str) and preset.startswith(("system/", "user/")) and len(preset) <= 120):
        raise ValueError("That is not a FormEncoder preset id.")
    live = running()
    if live:
        params: dict = {"paths": [str(path)], "start": bool(start)}
        if preset:
            params["preset"] = preset
        result = _rpc(live[0], "queue.addSource", params)
        return {"sent": True, "how": "queue", "url": live[0], "preset": preset, "result": result}
    app = installed()
    if not app:
        return {"sent": False, "how": "missing", "page": PAGE}
    _launch(app, path)
    return {"sent": True, "how": "opened", "app": app, "preset": None}

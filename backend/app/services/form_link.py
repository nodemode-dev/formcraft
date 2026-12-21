from __future__ import annotations

import itertools
import json
import os
import urllib.error
import urllib.request
from pathlib import Path

from app.core import config

QUICK = 8.0
PATIENT = 190.0
PROTOCOL = "2025-11-25"
APPS = {
    "formfabric": {"name": "FormFabric", "port": 8380, "port_env": "FORMFABRIC_PORT", "path": "/api/mcp", "data_env": "FORMFABRIC_DATA_DIR", "home": "Formfabric", "health": ("app", "formfabric"), "header": ""},
    "formshot": {"name": "FormShot", "port": 8300, "port_env": "FORMSHOT_PORT", "path": "/mcp", "data_env": "FORMSHOT_DATA", "home": "FormShot", "health": ("name", "formshot"), "header": "x-formshot-agent"},
}


class LinkError(Exception):
    pass


class FormApp:
    def __init__(self, app_id: str) -> None:
        about = APPS[app_id]
        self.name = about["name"]
        raw = os.environ.get(about["port_env"], "").strip()
        self.url = f"http://127.0.0.1:{raw if raw.isdigit() else about['port']}"
        self._about = about
        self._ids = itertools.count(1)
        self._open = urllib.request.build_opener(urllib.request.ProxyHandler({})).open

    def _send(self, path: str, body: dict | None, headers: dict, seconds: float) -> dict:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        request = urllib.request.Request(self.url + path, data=data, headers={"Content-Type": "application/json", "Accept": "application/json", **headers})
        with self._open(request, timeout=seconds) as reply:
            found = json.loads(reply.read().decode("utf-8") or "null")
        if not isinstance(found, dict):
            raise ValueError("reply")
        return found

    def health(self) -> dict | None:
        try:
            found = self._send("/api/health", None, {}, 1.5)
        except (OSError, ValueError):
            return None
        key, want = self._about["health"]
        return found if str(found.get(key, "")).lower() == want else None

    def folder(self, health: dict | None = None) -> Path:
        told = (health or {}).get("data")
        raw = told or os.environ.get(self._about["data_env"], "").strip()
        return Path(raw).expanduser() if raw else Path.home() / self._about["home"]

    def _key(self, health: dict) -> str:
        try:
            return (self.folder(health) / "mcp-agent.key").read_text(encoding="utf-8").strip()
        except OSError:
            raise LinkError(f"{self.name} has no agent key yet. Open {self.name} once, then try again.") from None

    def ready(self) -> dict:
        health = self.health()
        if health is None:
            raise LinkError(f"{self.name} is not open on this computer. Open it, then try again.")
        return health

    def call(self, health: dict, tool: str, args: dict | None = None, seconds: float = PATIENT) -> dict:
        headers = {"Authorization": f"Bearer {self._key(health)}", "MCP-Protocol-Version": PROTOCOL}
        if self._about["header"]:
            headers[self._about["header"]] = f"{config.APP_NAME} {config.VERSION}"
        body = {"jsonrpc": "2.0", "id": next(self._ids), "method": "tools/call", "params": {"name": tool, "arguments": args or {}}}
        try:
            found = self._send(self._about["path"], body, headers, seconds)
        except urllib.error.HTTPError as err:
            raise LinkError(f"{self.name} did not accept the request ({err.code}). Check that agents are allowed in its Preferences.") from None
        except TimeoutError:
            raise LinkError(f"{self.name} did not answer in time. Look for a question waiting in its window.") from None
        except (OSError, ValueError):
            raise LinkError(f"{self.name} closed before it answered.") from None
        if found.get("error"):
            raise LinkError(f"{self.name}: {str(found['error'].get('message') or 'the request was refused')[:300]}")
        result = found.get("result") or {}
        texts = [part.get("text", "") for part in result.get("content") or [] if isinstance(part, dict) and part.get("type") == "text"]
        shaped = result.get("structuredContent")
        if result.get("isError"):
            said = shaped.get("message") if isinstance(shaped, dict) else None
            raise LinkError(f"{self.name}: {str(said or ' '.join(texts) or 'the request was refused')[:300]}")
        if isinstance(shaped, dict):
            return shaped
        try:
            parsed = json.loads(texts[0]) if texts else {}
        except ValueError:
            parsed = {}
        return parsed if isinstance(parsed, dict) else {}

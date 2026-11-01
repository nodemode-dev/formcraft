import base64
import hashlib
import os
import re
import threading

from starlette.responses import FileResponse
from starlette.staticfiles import StaticFiles

SCRIPT = re.compile(r"<script\b([^>]*)>(.*?)</script\s*>", re.I | re.S)
STYLE = re.compile(r"<style\b[^>]*>(.*?)</style\s*>", re.I | re.S)
SRC_ATTRIBUTE = re.compile(r"(?:^|[\s\"'/])src\s*=", re.I)

_cache: dict[str, tuple[int, int, str]] = {}
_lock = threading.Lock()


def _hash(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    return "'sha256-" + base64.b64encode(hashlib.sha256(text.encode("utf-8")).digest()).decode("ascii") + "'"


def policy(html: str) -> str:
    scripts = []
    for attributes, body in SCRIPT.findall(html):
        if body.strip() and not SRC_ATTRIBUTE.search(attributes):
            scripts.append(_hash(body))
    styles = [_hash(body) for body in STYLE.findall(html) if body.strip()]
    parts = [
        "default-src 'self'",
        " ".join(["script-src 'self' 'wasm-unsafe-eval'", *dict.fromkeys(scripts)]),
        " ".join(["style-src 'self'", *dict.fromkeys(styles)]),
        "style-src-attr 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        "font-src 'self' data:",
        "connect-src 'self' blob: data: ipc: http://ipc.localhost",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
        "form-action 'none'",
    ]
    return "; ".join(parts)


def policy_for(path: str) -> str:
    info = os.stat(path)
    stamp = (info.st_mtime_ns, info.st_size)
    with _lock:
        found = _cache.get(path)
        if found is not None and found[:2] == stamp:
            return found[2]
    with open(path, "r", encoding="utf-8", errors="replace") as handle:
        value = policy(handle.read())
    with _lock:
        _cache[path] = (*stamp, value)
    return value


class WindowFiles(StaticFiles):
    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if isinstance(response, FileResponse) and str(response.path).lower().endswith((".html", ".htm")):
            try:
                response.headers["Content-Security-Policy"] = policy_for(str(response.path))
            except OSError:
                pass
        return response

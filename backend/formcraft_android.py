import importlib
import json
import logging
import os
import threading
import time
from pathlib import Path

START_LIMIT = 90.0
COOKIE = "formcraft-window"
_HELD: dict = {}


class OwnWindowOnly:
    """Every app on the device can reach 127.0.0.1, so what is under /api/ answers only the app's own window here:
    the window key comes in its header, or for a read in the cookie the shell sets before the page loads."""

    def __init__(self, app, window_key) -> None:
        from starlette.requests import cookie_parser

        self.app, self.window_key, self.cookies = app, window_key, cookie_parser

    def admits(self, scope) -> bool:
        path = "/" + str(scope.get("path", "")).lstrip("/")
        if not path.startswith("/api/"):
            return True
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        if self.window_key.valid(headers.get(self.window_key.HEADER)):
            return True
        return scope.get("method") in ("GET", "HEAD") and self.window_key.valid(self.cookies(headers.get("cookie", "")).get(COOKIE))

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http" or self.admits(scope):
            await self.app(scope, receive, send)
            return
        body = json.dumps({"error": {"code": "window_key_required", "message": self.window_key.REFUSED}}).encode("utf-8")
        await send({"type": "http.response.start", "status": 403, "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
        await send({"type": "http.response.body", "body": body})


def _environment(home: str, native: str) -> Path:
    data = Path(home) / "FormCraft"
    data.mkdir(parents=True, exist_ok=True)
    resources = Path(importlib.import_module("formcraft_res").__file__).resolve().parent
    os.environ["HOME"] = home
    os.environ["FORMCRAFT_DATA_DIR"] = str(data)
    os.environ["FORMCRAFT_PLATFORM"] = "android"
    os.environ["FORMCRAFT_FFMPEG_AUTO"] = "0"
    os.environ["FORMPORTAL_ROOT"] = str(data / "portal")
    os.environ.setdefault("TMPDIR", str(Path(home) / "tmp"))
    Path(os.environ["TMPDIR"]).mkdir(parents=True, exist_ok=True)
    if (resources / "frontend_dist" / "index.html").is_file():
        os.environ["FORMCRAFT_DIST"] = str(resources / "frontend_dist")
    if (resources / "THIRD-PARTY-NOTICES.txt").is_file():
        os.environ["FORMCRAFT_NOTICES"] = str(resources / "THIRD-PARTY-NOTICES.txt")
    if native and (Path(native) / "libffmpeg.so").is_file():
        os.environ["FORMCRAFT_FFMPEG_DIR"] = native
    return data


def _noting(app, failure: list[BaseException]):
    async def noted(scope, receive, send):
        try:
            await app(scope, receive, send)
        except BaseException as err:
            if scope["type"] == "lifespan":
                failure.append(err)
            raise

    return noted


def _reason(failure: list[BaseException], port: int) -> str:
    if not failure:
        return "no reason given"
    err = failure[0]
    if isinstance(err, SystemExit):
        return f"exit code {err.code}, most likely because port {port} could not be opened"
    return f"{type(err).__name__}: {err}"


def start(home: str, native: str = "", secrets_key: str = "") -> str:
    if alive():
        return _HELD["address"]
    _HELD.clear()
    data = _environment(home, native)
    from app.core import runtime

    port = runtime.steady_port(data)
    os.environ["FORMCRAFT_PORT"] = str(port)
    if secrets_key:
        from app.services import secrets

        secrets.use_sealing_key(bytes.fromhex(secrets_key))

    import uvicorn

    log = logging.getLogger("formcraft")
    from app.core import window_key
    from app.main import app

    failure: list[BaseException] = []
    server = uvicorn.Server(uvicorn.Config(OwnWindowOnly(_noting(app, failure), window_key), host="127.0.0.1", port=port, loop="asyncio", http="h11", ws="wsproto",
                                           lifespan="on", log_level="info", access_log=False))

    def serve() -> None:
        try:
            server.run()
        except BaseException as err:
            failure.append(err)
            log.exception("the engine stopped on an error")

    thread = threading.Thread(target=serve, name="formcraft-engine", daemon=True)
    thread.start()
    deadline = time.monotonic() + START_LIMIT
    while not server.started:
        if failure or not thread.is_alive():
            thread.join(timeout=5)
            raise RuntimeError(f"the engine stopped before it served: {_reason(failure, port)}")
        if time.monotonic() > deadline:
            server.should_exit = True
            raise RuntimeError(f"the engine did not start within {int(START_LIMIT)} seconds")
        time.sleep(0.05)
    log.info("android engine serving on 127.0.0.1:%s with data in %s", port, data)
    _HELD.update(server=server, thread=thread, data=data, address=f"http://127.0.0.1:{port}\n{window_key.KEY}")
    return _HELD["address"]


def window_script() -> str:
    if not _HELD.get("address"):
        return ""
    from app.services import window_store

    return window_store.script(_HELD["data"], _HELD["address"].split("\n", 1)[0])


def alive() -> bool:
    thread = _HELD.get("thread")
    server = _HELD.get("server")
    return bool(thread and thread.is_alive() and server and not server.should_exit)


def stop() -> None:
    server = _HELD.get("server")
    if server is not None:
        server.should_exit = True
    thread = _HELD.get("thread")
    _HELD.clear()
    if thread is not None:
        thread.join(timeout=10)

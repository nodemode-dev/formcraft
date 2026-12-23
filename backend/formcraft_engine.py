import json
import os
import sys

import engine_start


def resource_dir() -> str:
    return getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))


def selfcheck() -> int:
    info = {"python": sys.version.split()[0]}
    for name in ("PIL", "fastapi", "starlette", "uvicorn", "pydantic", "keyring", "python_multipart", "certifi", "httpx"):
        try:
            module = __import__(name)
            info[name.lower()] = getattr(module, "__version__", "ok")
        except Exception as exc:
            info[name.lower()] = f"missing: {exc}"
    try:
        import keyring.backend

        info["keyring_backends"] = sorted(type(k).__module__.rsplit(".", 1)[-1] for k in keyring.backend.get_all_keyring())
    except Exception as exc:
        info["keyring_backends"] = f"missing: {exc}"
    try:
        import io
        import sqlite3

        from PIL import Image, features

        info["sqlite"] = sqlite3.sqlite_version
        info["webp"] = bool(features.check("webp"))
        probe = io.BytesIO()
        Image.new("RGB", (8, 8), (12, 34, 56)).save(probe, "WEBP")
        memory = sqlite3.connect(":memory:")
        memory.execute("CREATE TABLE probe (id INTEGER)")
        memory.close()
        import app.main
        from app.core import config
        from app.services import builtin_runners, jobs

        builtin_runners.register_all()
        from app import catalogue
        from app.services import generation

        generation.register_all()
        from app.services import characters

        characters.register_all()
        loaded = catalogue.load()
        info["catalogue"] = {"models": loaded["models"], "rejected": len(loaded["rejected"])}
        info["formcraft"] = config.VERSION
        info["runners"] = jobs.kinds()
        info["routes"] = len(app.main.app.openapi()["paths"])
        import certifi

        from app.services import encoders, ffmpeg_fetch, ffmpeg_record

        info["tls_bundle"] = os.path.isfile(certifi.where())
        info["ffmpeg"] = {**ffmpeg_fetch.status(), "release": ffmpeg_record.RELEASE, "pinned": ffmpeg_fetch.host_triple() in ffmpeg_record.FILES}
        info["video_encode"] = encoders.capability()
        info["dist_bundled"] = os.path.isdir(os.path.join(resource_dir(), "frontend_dist"))
        info["app"] = "ok"
    except Exception as exc:
        info["app"] = f"failed: {exc!r}"
        print(json.dumps(info))
        return 1
    print(json.dumps(info))
    return 0 if info["webp"] and info["runners"] and info["tls_bundle"] else 1


def watch_parent() -> None:
    if os.name != "posix":
        return
    import shutil
    import threading
    import time

    from app.core import runtime

    parent = os.getppid()
    shell = runtime.parent_pid()
    if parent <= 1 and not shell:
        return
    seal = runtime.identity(shell) if shell else ""

    def gone() -> bool:
        if parent > 1 and os.getppid() != parent:
            return True
        if not shell:
            return False
        if not runtime.alive(shell):
            return True
        now = runtime.identity(shell)
        return bool(seal and now and now != seal)

    def run() -> None:
        while not gone():
            time.sleep(1)
        try:
            from app.core import config

            runtime.release(config.data_dir())
        except Exception:
            pass
        unpacked = getattr(sys, "_MEIPASS", "")
        if os.path.basename(unpacked).startswith("_MEI"):
            shutil.rmtree(unpacked, ignore_errors=True)
        os._exit(0)

    threading.Thread(target=run, name="formcraft-parent-watch", daemon=True).start()


def run_mcp(argv: list[str]) -> int:
    import importlib.util

    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [os.path.join(resource_dir(), "mcp_stdio.py"), os.path.join(resource_dir(), "setup", "mcp_stdio.py"), os.path.join(here, "..", "setup", "mcp_stdio.py")]
    path = next((p for p in candidates if os.path.isfile(p)), None)
    if path is None:
        if getattr(sys, "frozen", False):
            try:
                import mcp_stdio as module
            except ImportError:
                module = None
            if module is not None:
                return int(module.main(argv) or 0)
        print("formcraft: the MCP launcher (mcp_stdio.py) is not bundled with this engine.", file=sys.stderr)
        return 2
    spec = importlib.util.spec_from_file_location("formcraft_mcp_stdio", path)
    module = importlib.util.module_from_spec(spec)
    sys.modules["formcraft_mcp_stdio"] = module
    spec.loader.exec_module(module)
    return int(module.main(argv) or 0)


def main() -> int:
    if engine_start.prepare():
        return run_mcp(sys.argv[2:])
    if "--selfcheck" in sys.argv:
        return selfcheck()
    from app.core import runtime

    runtime.apply_switches(sys.argv[1:])
    if getattr(sys, "frozen", False) or os.environ.get("FORMCRAFT_WATCH_PARENT") == "1" or runtime.parent_pid():
        watch_parent()
    bundled = os.path.join(resource_dir(), "frontend_dist")
    if os.path.isdir(bundled):
        os.environ.setdefault("FORMCRAFT_DIST", bundled)
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w")
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w")
    from app.core import config

    try:
        port = config.engine_port()
    except ValueError:
        print("formcraft: FORMCRAFT_PORT must be a number.", file=sys.stderr)
        return 2
    data = config.ensure_layout()
    try:
        runtime.claim(data)
    except runtime.AlreadyRunning as err:
        print(err, file=sys.stderr)
        return 2
    starting = engine_start.watch_start("formcraft")
    import uvicorn

    from app.main import app as fastapi_app

    server = uvicorn.Server(uvicorn.Config(fastapi_app, host="127.0.0.1", port=port, log_level="info", timeout_graceful_shutdown=3))
    runtime.announce_port(data, server)
    starting.set()
    try:
        server.run()
    finally:
        runtime.release(data)
    return 0 if server.started else 3


if __name__ == "__main__":
    import multiprocessing

    multiprocessing.freeze_support()
    sys.exit(main())

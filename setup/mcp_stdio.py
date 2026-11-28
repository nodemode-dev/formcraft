#!/usr/bin/env python3
import ctypes
import json
import os
import secrets
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BACKEND = ROOT / "backend"
START_LIMIT = 90.0
READY_WAIT = 100.0
EARLY_HOLD = 1.5
CALL_TIMEOUT = 1500.0
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
PV = "io.modelcontextprotocol/protocolVersion"

out_lock = threading.Lock()
real_out = None
state = {"url": "", "token": "", "ready": threading.Event(), "failed": "", "child": None, "owned": False, "client": "unknown", "legacy": False, "stopping": False, "announced": False}
cancelled: set = set()
workers: list = []
session = secrets.token_hex(8)
roots: dict = {"root": [], "read": []}
protocol = None
tools_module = None


def log(text: str) -> None:
    try:
        sys.stderr.write(f"[formcraft mcp] {text}\n")
        sys.stderr.flush()
    except Exception:
        pass


def emit(message: dict) -> None:
    line = json.dumps(message, ensure_ascii=True, separators=(",", ":")).encode("ascii") + b"\n"
    with out_lock:
        real_out.write(line)
        real_out.flush()


def rpc_error(rid, code: int, text: str, data=None) -> dict:
    error = {"code": code, "message": text}
    if data is not None:
        error["data"] = data
    return {"jsonrpc": "2.0", "id": rid, "error": error}


def rpc_ok(rid, result: dict) -> dict:
    return {"jsonrpc": "2.0", "id": rid, "result": result}


def load_protocol() -> None:
    global protocol, tools_module
    if str(BACKEND) not in sys.path and (BACKEND / "app").is_dir():
        sys.path.insert(0, str(BACKEND))
    try:
        from app.services import mcp_protocol, mcp_tools

        protocol, tools_module = mcp_protocol, mcp_tools
    except Exception as err:
        log(f"the engine tool list is not available locally: {err}")


def platform_data_dir() -> Path:
    home = Path.home()
    if sys.platform == "darwin":
        return home / "Library" / "Application Support" / "formcraft"
    if sys.platform.startswith("win"):
        return Path(os.environ.get("APPDATA") or home / "AppData" / "Roaming") / "formcraft"
    base = Path(os.environ.get("XDG_DATA_HOME") or ".")
    return (base if base.is_absolute() else home / ".local" / "share") / "formcraft"


def data_dir() -> Path:
    raw = os.environ.get("FORMCRAFT_DATA_DIR")
    return Path(os.path.abspath(Path(raw).expanduser())) if raw else platform_data_dir()


def pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    if sys.platform == "win32":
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
        with open(f"/proc/{pid}/stat") as handle:
            return handle.read().rpartition(")")[2].split()[0] != "Z"
    except (OSError, IndexError):
        return True


def read_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def announced(data: Path):
    try:
        text = (data / "engine.port").read_text(encoding="utf-8").strip()
    except OSError:
        return None, None
    try:
        if text.startswith("{"):
            body = json.loads(text)
            return int(body["port"]), body.get("pid")
        return int(text), None
    except (ValueError, KeyError, TypeError):
        return None, None


def healthy(base: str) -> bool:
    try:
        with OPENER.open(base + "/api/health", timeout=2) as response:
            return response.status == 200 and json.loads(response.read()).get("ok") is True
    except Exception:
        return False


def read_token(data: Path, wait: float = 5.0) -> str:
    end = time.monotonic() + wait
    while True:
        try:
            value = (data / "agent.token").read_text(encoding="utf-8").strip()
            if value:
                return value
        except OSError:
            pass
        if time.monotonic() >= end:
            return ""
        time.sleep(0.1)


def find_running(data: Path) -> str:
    port, named = announced(data)
    if not port:
        return ""
    lock = read_json(data / "engine.lock") or {}
    pid = named or lock.get("pid") or 0
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        return ""
    base = f"http://127.0.0.1:{port}"
    return base if pid_alive(pid) and healthy(base) else ""


def engine_command() -> list:
    if getattr(sys, "frozen", False):
        return [sys.executable]
    for candidate in (BACKEND / "venv" / "bin" / "python", BACKEND / "venv" / "Scripts" / "python.exe"):
        if candidate.is_file():
            return [str(candidate), str(BACKEND / "formcraft_engine.py")]
    return [sys.executable, str(BACKEND / "formcraft_engine.py")]


def start_headless(data: Path) -> str:
    env = dict(os.environ)
    env["FORMCRAFT_PARENT_PID"] = str(os.getpid())
    env["FORMCRAFT_DATA_DIR"] = str(data)
    env.pop("FORMCRAFT_DEV", None)
    command = engine_command() + ["--port", "0"]
    flags = 0x08000000 if sys.platform == "win32" else 0
    log("starting a headless engine")
    child = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=sys.stderr, env=env, creationflags=flags)
    state["child"], state["owned"] = child, True
    end = time.monotonic() + START_LIMIT
    while time.monotonic() < end:
        if child.poll() is not None:
            if not getattr(sys, "frozen", False) and command[0] == sys.executable:
                state["install"] = True
                raise RuntimeError("the formcraft engine is not installed here. Run ./formcraft install in the formcraft repository, then try again.")
            raise RuntimeError(f"the engine exited with code {child.returncode} while starting (another formcraft may be starting on the same data folder)")
        port, named = announced(data)
        if port and (named in (None, child.pid)):
            base = f"http://127.0.0.1:{port}"
            if healthy(base):
                return base
        time.sleep(0.1)
    raise RuntimeError("the engine did not start in time")


def acquire(attach_only: bool) -> None:
    try:
        data = data_dir()
        given = os.environ.get("FORMCRAFT_MCP_URL", "").strip().rstrip("/")
        if given:
            if not healthy(given):
                raise RuntimeError(f"FORMCRAFT_MCP_URL {given} did not answer")
            base = given
        else:
            base = find_running(data)
            if not base:
                if attach_only:
                    raise RuntimeError("no running formcraft engine was found and --attach was given")
                base = start_headless(data)
        token = os.environ.get("FORMCRAFT_MCP_TOKEN", "").strip() or read_token(data)
        if not token:
            raise RuntimeError(f"no agent token in {data}")
        state["url"], state["token"] = base, token
        log(f"engine at {base}{' (started here)' if state['owned'] else ''}")
    except Exception as err:
        state["failed"] = str(err)
        log(f"engine unavailable: {err}")
    finally:
        state["ready"].set()


def headers(extra: dict | None = None) -> dict:
    found = {
        "Authorization": f"Bearer {state['token']}",
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
        "X-Formcraft-Client": state["client"],
        "X-Formcraft-Session": session,
        "X-Formcraft-Roots": json.dumps(roots),
    }
    found.update(extra or {})
    return found


def post(message: dict):
    data = json.dumps(message).encode("utf-8")
    for attempt in (0, 1):
        request = urllib.request.Request(state["url"] + "/mcp", data=data, headers=headers(), method="POST")
        try:
            return OPENER.open(request, timeout=CALL_TIMEOUT)
        except urllib.error.HTTPError as err:
            if err.code == 401 and attempt == 0:
                fresh = read_token(data_dir(), 0.2)
                if fresh and fresh != state["token"]:
                    state["token"] = fresh
                    continue
            return err
    return None


def forward(message: dict) -> None:
    rid = message.get("id")
    if not state["ready"].wait(READY_WAIT):
        emit(rpc_error(rid, -32603, "The formcraft engine did not become ready in time."))
        return
    if state["failed"]:
        if state.get("install") and message.get("method") == "tools/call":
            emit(rpc_ok(rid, {"content": [{"type": "text", "text": state["failed"]}], "isError": True}))
            return
        emit(rpc_error(rid, -32603, f"The formcraft engine is not available: {state['failed']}"))
        return
    try:
        response = post(message)
        status = response.status if hasattr(response, "status") else response.code
        if status == 202:
            return
        kind = (response.headers.get("Content-Type") or "").lower()
        if kind.startswith("text/event-stream"):
            for raw in response:
                line = raw.decode("utf-8", "replace").strip()
                if line.startswith("data:"):
                    try:
                        sent = json.loads(line[5:].strip())
                    except ValueError:
                        continue
                    if rid in cancelled and sent.get("id") == rid:
                        return
                    emit(sent)
            return
        body = response.read()
        try:
            parsed = json.loads(body)
        except ValueError:
            parsed = None
        if isinstance(parsed, dict) and parsed.get("jsonrpc") == "2.0":
            if parsed.get("id") is None and rid is not None:
                parsed["id"] = rid
            if rid in cancelled:
                return
            emit(parsed)
        elif status == 401:
            emit(rpc_error(rid, -32603, "The formcraft engine refused the agent token. Rotate it again or restart the client."))
        else:
            emit(rpc_error(rid, -32603, f"The formcraft engine answered HTTP {status}."))
    except Exception as err:
        log(f"call failed: {err}")
        emit(rpc_error(rid, -32603, f"The formcraft engine could not be reached: {err}"))


def static_tools(modern: bool) -> dict:
    tools = tools_module.definitions() if tools_module else []
    result = {"tools": tools}
    if modern:
        result = {"resultType": "complete", **result, "ttlMs": 5000, "cacheScope": "private"}
    return result


def handle_line(message) -> None:
    if not isinstance(message, dict):
        emit(rpc_error(None, -32600, "A JSON-RPC message is an object."))
        return
    method = message.get("method")
    rid = message.get("id")
    params = message.get("params") if isinstance(message.get("params"), dict) else {}
    if "id" not in message:
        if method == "notifications/cancelled":
            cancelled.add(params.get("requestId"))
            if state["ready"].is_set() and not state["failed"]:
                forward(message)
        return
    meta = params.get("_meta") if isinstance(params.get("_meta"), dict) else {}
    info = meta.get("io.modelcontextprotocol/clientInfo")
    if isinstance(info, dict) and isinstance(info.get("name"), str):
        state["client"] = info["name"][:100]
    if protocol is not None:
        if method == "server/discover":
            emit(rpc_ok(rid, protocol.discover_result()))
            return
        if method == "initialize":
            client = params.get("clientInfo")
            if isinstance(client, dict) and isinstance(client.get("name"), str):
                state["client"] = client["name"][:100]
            state["legacy"] = True
            emit(rpc_ok(rid, protocol.initialize_result(params.get("protocolVersion"))))
            threading.Thread(target=watch_changes, daemon=True).start()
            return
    if method == "ping":
        emit(rpc_ok(rid, {}))
        return
    if method == "tools/list":
        ready = state["ready"].wait(EARLY_HOLD)
        if not (ready and not state["failed"]):
            emit(rpc_ok(rid, static_tools(meta.get(PV) == "2026-07-28")))
            if state["legacy"] and not state["announced"]:
                state["announced"] = True
                threading.Thread(target=announce_ready, daemon=True).start()
            return
    forward(message)


def announce_ready() -> None:
    if state["ready"].wait(READY_WAIT) and not state["failed"] and not state["stopping"]:
        emit({"jsonrpc": "2.0", "method": "notifications/tools/list_changed"})


def watch_changes() -> None:
    if not state["ready"].wait(READY_WAIT) or state["failed"]:
        return
    while not state["stopping"]:
        try:
            request = urllib.request.Request(state["url"] + "/mcp", headers={"Authorization": f"Bearer {state['token']}", "Accept": "text/event-stream"})
            with OPENER.open(request, timeout=3600) as response:
                for raw in response:
                    line = raw.decode("utf-8", "replace").strip()
                    if line.startswith("data:") and state["legacy"]:
                        try:
                            emit(json.loads(line[5:].strip()))
                        except ValueError:
                            pass
        except Exception:
            pass
        time.sleep(2)


def stop_engine() -> None:
    state["stopping"] = True
    child = state["child"]
    if child is None or child.poll() is not None:
        return
    try:
        child.terminate()
        child.wait(timeout=6)
    except Exception:
        try:
            child.kill()
            child.wait(timeout=3)
        except Exception:
            pass


def shutdown(*_):
    stop_engine()
    os._exit(0)


def parse(argv: list) -> dict:
    options = {"attach": False, "where": False}
    items = list(argv)
    i = 0
    while i < len(items):
        arg = items[i]
        name, eq, value = arg.partition("=")
        if name in ("--root", "--read-root", "--user-data-dir"):
            if not eq:
                i += 1
                value = items[i] if i < len(items) else ""
            if value:
                if name == "--user-data-dir":
                    os.environ["FORMCRAFT_DATA_DIR"] = value
                else:
                    base = os.environ.get("FORMCRAFT_CALLER_DIR") or os.getcwd()
                    roots["root" if name == "--root" else "read"].append(os.path.abspath(os.path.join(base, os.path.expanduser(value))))
        elif name == "--attach":
            options["attach"] = True
        elif name == "--where":
            options["where"] = True
        elif name in ("-h", "--help"):
            options["help"] = True
        i += 1
    return options


def main(argv=None) -> int:
    global real_out
    options = parse(sys.argv[1:] if argv is None else argv)
    if options.get("help"):
        sys.stderr.write("usage: formcraft mcp [--attach] [--root DIR] [--read-root DIR] [--user-data-dir DIR] [--where]\n")
        return 0
    if options["where"]:
        data = data_dir()
        base = os.environ.get("FORMCRAFT_MCP_URL", "").strip() or find_running(data)
        sys.stdout.write(json.dumps({"dataDir": str(data), "engine": base or None, "tokenFile": str(data / "agent.token"), "tokenPresent": (data / "agent.token").is_file()}) + "\n")
        return 0
    real_out = sys.stdout.buffer if hasattr(sys.stdout, "buffer") else sys.stdout
    sys.stdout = sys.stderr
    stdin = sys.stdin.buffer if hasattr(sys.stdin, "buffer") else sys.stdin
    load_protocol()
    for name in ("SIGINT", "SIGTERM", "SIGBREAK"):
        number = getattr(signal, name, None)
        if number is not None:
            try:
                signal.signal(number, shutdown)
            except (ValueError, OSError):
                pass
    threading.Thread(target=acquire, args=(options["attach"],), daemon=True).start()
    try:
        for raw in stdin:
            line = raw.strip()
            if not line:
                continue
            try:
                message = json.loads(line.decode("utf-8"))
            except ValueError:
                emit(rpc_error(None, -32700, "Parse error."))
                continue
            if isinstance(message, list):
                emit(rpc_error(None, -32600, "Batches are not supported."))
                continue
            worker = threading.Thread(target=handle_line, args=(message,), daemon=True)
            workers.append(worker)
            worker.start()
    finally:
        end = time.monotonic() + 3.0
        for worker in workers:
            worker.join(max(0.0, end - time.monotonic()))
        stop_engine()
    return 0


if __name__ == "__main__":
    sys.exit(main())

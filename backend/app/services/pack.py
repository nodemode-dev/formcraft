from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import logging
import os
import re
import shutil
import threading
import time
from pathlib import Path, PurePosixPath
from urllib.parse import urljoin, urlsplit

import httpx

from app.core import config, db, durable
from app.core.errors import ApiError
from app.providers import http
from app.providers.base import ProviderError
from app.services import jobs, mediatypes

log = logging.getLogger("formcraft.pack")

KIND = "pack-install"
SCHEMA = 1
KINDS = ("character", "set", "sky")
LICENCES = ("CC0-1.0", "CC-BY-4.0")
ITEM_KEYS = ("id", "kind", "name", "description", "file", "licence", "author", "source", "credit", "rig", "facing", "ground", "scale", "height", "walk", "hideNodes")
BUNDLED_ROOT = Path(__file__).resolve().parents[1] / "pack"
BUNDLED = BUNDLED_ROOT / "manifest.json"
_checked: dict[str, tuple] = {}
WHO = "the starter pack host"
ID_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
SHA_RE = re.compile(r"^[0-9a-f]{64}$")
VERSION_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$")
PART_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._ -]{0,119}$")
MAX_FILES = 2000
MAX_FILE_BYTES = 2 << 30
MAX_IDS = 2000
CHUNK = 64 * 1024
FLUSH = 1 << 20
HASH_BLOCK = 1 << 20
TRIES = 4
RETRY_DELAYS = (1.0, 3.0, 8.0)
MAX_WAIT = 30.0
EMIT_GAP_SEC = 0.4
JOB_TIMEOUT_SEC = 6 * 3600
SPACE_MARGIN = 64 << 20
TRANSIENT = frozenset({"network", "unavailable", "rate_limited", "timeout"})
STATE_FILE = ".state.json"
FILE_HEADERS = {"X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox", "Cache-Control": "public, max-age=31536000, immutable"}
RANGE_RE = re.compile(r"^bytes (\d+)-(\d+)/(\d+|\*)$")

_lock = threading.Lock()


class PackError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def dev_manifest() -> Path | None:
    raw = os.environ.get("FORMCRAFT_PACK_MANIFEST", "").strip() if http.dev() else ""
    return Path(raw).expanduser() if raw else None


def host_ok(url: str) -> bool:
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        return False
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or parts.username or parts.password or port not in (None, 443):
        return False
    return host == "raw.githubusercontent.com" or (host == "github.com" and "/releases/download/" in parts.path)


def redirect_ok(url: str) -> bool:
    host = (urlsplit(url).hostname or "").lower()
    return urlsplit(url).scheme == "https" and (host == "github.com" or host.endswith(".githubusercontent.com") or host == "githubusercontent.com")


def _bad_file(raw, loose: bool) -> tuple[dict | None, str]:
    if not isinstance(raw, dict):
        return None, "a file entry is not an object"
    path = raw.get("path")
    if not isinstance(path, str) or not path or "\\" in path or path.startswith("/") or len(path) > 240 or path.endswith(".part"):
        return None, f"{str(path)[:60]}: the path is not a safe relative path"
    parts = PurePosixPath(path).parts
    if not parts or any(part in (".", "..") or not PART_RE.match(part) for part in parts):
        return None, f"{path}: the path is not a safe relative path"
    url = raw.get("url")
    bundled = raw.get("bundled") is True
    if bundled:
        url = None
    elif not isinstance(url, str) or len(url) > 2048 or any(ord(ch) <= 32 for ch in url) or not (url.startswith(("https://", "http://")) if loose else host_ok(url)):
        return None, f"{path}: the download address must be a pinned GitHub raw or release address"
    digest = raw.get("sha256")
    if not isinstance(digest, str) or not SHA_RE.match(digest):
        return None, f"{path}: sha256 must be 64 lowercase hex characters"
    size = raw.get("bytes")
    if isinstance(size, bool) or not isinstance(size, int) or not 0 < size <= MAX_FILE_BYTES:
        return None, f"{path}: bytes must be a whole number up to 2 GB"
    return {"id": path, "path": path, "url": url, "sha256": digest, "bytes": size, "bundled": bundled}, ""


def _bad_item(raw, seen: set, loose: bool) -> tuple[dict | None, list[dict], str]:
    if not isinstance(raw, dict):
        return None, [], "an item is not an object"
    name = raw.get("id")
    if not isinstance(name, str) or not ID_RE.match(name):
        return None, [], f"an item has an invalid id ({str(name)[:40]})"
    if name in seen:
        return None, [], f"{name}: the id appears twice"
    if raw.get("kind") not in KINDS:
        return None, [], f"{name}: kind must be one of {', '.join(KINDS)}"
    if raw.get("licence") not in LICENCES:
        return None, [], f"{name}: licence must be one of {', '.join(LICENCES)}"
    rows = raw.get("files")
    if not isinstance(rows, list) or not rows or len(rows) > 64:
        return None, [], f"{name}: files must be a list of 1 to 64 entries"
    files = []
    for row in rows:
        found, why = _bad_file(row, loose)
        if found is None:
            return None, [], f"{name}: {why}"
        files.append(found)
    main = raw.get("file")
    if main not in [found["path"] for found in files]:
        return None, [], f"{name}: file must be one of its files"
    item = {key: raw[key] for key in ITEM_KEYS if key in raw and isinstance(raw[key], (str, int, float, list))}
    item["paths"] = [found["path"] for found in files]
    item["bundled"] = all(found["bundled"] for found in files)
    return item, files, ""


def load() -> dict:
    path = dev_manifest() or BUNDLED
    loose = dev_manifest() is not None
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"ok": False, "error": "The starter pack list that ships with formcraft could not be read.", "files": [], "problems": []}
    if not isinstance(raw, dict) or raw.get("schema") != SCHEMA:
        return {"ok": False, "error": "The starter pack list is in a format this formcraft does not know.", "files": [], "problems": []}
    version = raw.get("version")
    if not isinstance(version, str) or not VERSION_RE.match(version):
        return {"ok": False, "error": "The starter pack list has no usable version.", "files": [], "problems": []}
    rows = raw.get("items")
    if not isinstance(rows, list) or len(rows) > MAX_FILES:
        return {"ok": False, "error": "The starter pack list has no items section.", "files": [], "items": [], "problems": []}
    items: list[dict] = []
    flat: dict[str, dict] = {}
    problems: list[str] = []
    seen: set = set()
    for row in rows:
        item, files, why = _bad_item(row, seen, loose)
        if item is None:
            problems.append(why)
            continue
        lower = {key.lower(): old for key, old in flat.items()}
        clash = next(
            (
                found["path"] for found in files
                if (old := lower.get(found["path"].lower())) is not None and (old["path"], old["sha256"], old["bytes"]) != (found["path"], found["sha256"], found["bytes"])
            ),
            None,
        )
        if clash is not None:
            problems.append(f"{item['id']}: {clash} is already used by another item with different content")
            continue
        seen.add(item["id"])
        for found in files:
            entry = flat.setdefault(found["path"], {**found, "items": [], "title": item.get("name") or item["id"]})
            entry["items"].append(item["id"])
        item["bytes"] = sum(found["bytes"] for found in files)
        items.append(item)
    name = raw.get("name") if isinstance(raw.get("name"), str) and raw.get("name").strip() else "Starter pack"
    return {
        "ok": True, "schema": SCHEMA, "name": name[:120], "version": version, "items": items, "files": list(flat.values()), "problems": problems,
        "note": raw.get("note") if isinstance(raw.get("note"), str) else None, "dev": loose,
    }


def root_for(version: str) -> Path:
    return config.subdir("pack") / f"v-{version}"


def _read_state(root: Path) -> dict:
    data = durable.read_json(root / STATE_FILE, {})
    files = data.get("files") if isinstance(data, dict) else None
    failed = data.get("failed") if isinstance(data, dict) else None
    return {"files": files if isinstance(files, dict) else {}, "failed": failed if isinstance(failed, dict) else {}}


def _write_state(root: Path, state: dict) -> None:
    with _lock:
        durable.write_json(root / STATE_FILE, state, indent=None, keep_backup=False)


def final_path(root: Path, entry: dict) -> Path:
    return (BUNDLED_ROOT if entry.get("bundled") else root).joinpath(*PurePosixPath(entry["path"]).parts)


def _bundled_ok(entry: dict, final: Path) -> bool:
    try:
        info = final.stat()
    except OSError:
        return False
    if info.st_size != entry["bytes"]:
        return False
    key = (info.st_mtime_ns, info.st_size, entry["sha256"])
    if _checked.get(entry["path"]) == key:
        return True
    try:
        good = _digest(final) == entry["sha256"]
    except OSError:
        return False
    if good:
        _checked[entry["path"]] = key
    return good


def part_path(final: Path) -> Path:
    return final.with_name(final.name + ".part")


def _vouched(entry: dict, final: Path, state: dict) -> bool:
    if entry.get("bundled"):
        return _bundled_ok(entry, final)
    record = state["files"].get(entry["id"])
    try:
        info = final.stat()
    except OSError:
        return False
    return (
        isinstance(record, dict) and record.get("sha256") == entry["sha256"] and record.get("bytes") == entry["bytes"] == info.st_size
        and record.get("mtimeNs") == info.st_mtime_ns
    )


def file_state(entry: dict, root: Path, state: dict) -> dict:
    final = final_path(root, entry)
    out = {"id": entry["id"], "state": "missing", "bytes": 0, "total": entry["bytes"], "error": None}
    if final.is_file():
        out["bytes"] = final.stat().st_size
        out["state"] = "installed" if _vouched(entry, final, state) else "unverified"
        return out
    part = part_path(final)
    if part.is_file():
        out["bytes"] = min(part.stat().st_size, entry["bytes"])
        out["state"] = "partial"
    failure = state["failed"].get(entry["id"])
    if isinstance(failure, dict):
        out["state"] = "failed"
        out["error"] = {"code": str(failure.get("code") or "failed"), "message": str(failure.get("message") or "")}
    return out


def _digest(path: Path, cancel: threading.Event | None = None) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(HASH_BLOCK), b""):
            if cancel is not None and cancel.is_set():
                raise asyncio.CancelledError()
            digest.update(block)
    return digest.hexdigest()


def _vouch(root: Path, entry: dict, final: Path) -> None:
    info = final.stat()
    state = _read_state(root)
    state["files"][entry["id"]] = {"sha256": entry["sha256"], "bytes": info.st_size, "mtimeNs": info.st_mtime_ns}
    state["failed"].pop(entry["id"], None)
    _write_state(root, state)


def _fail_record(root: Path, entry_id: str, code: str, message: str) -> None:
    state = _read_state(root)
    state["failed"][entry_id] = {"code": code, "message": message}
    state["files"].pop(entry_id, None)
    _write_state(root, state)


def verify(entry: dict, root: Path, cancel: threading.Event | None = None) -> bool:
    final = final_path(root, entry)
    if entry.get("bundled"):
        return _bundled_ok(entry, final)
    try:
        if not final.is_file() or final.stat().st_size != entry["bytes"] or _digest(final, cancel) != entry["sha256"]:
            raise OSError("mismatch")
    except OSError:
        with contextlib.suppress(OSError):
            final.unlink(missing_ok=True)
        state = _read_state(root)
        state["files"].pop(entry["id"], None)
        _write_state(root, state)
        return False
    _vouch(root, entry, final)
    return True


def active_job() -> dict | None:
    row = db.one("SELECT id, status, progress FROM jobs WHERE kind = ? AND status IN ('queued', 'running') ORDER BY seq DESC LIMIT 1", (KIND,))
    return {"id": row["id"], "status": row["status"], "progress": row["progress"]} if row else None


def status() -> dict:
    manifest = load()
    active = active_job()
    running = jobs.get(active["id"]) if active else None
    base = {"ok": manifest["ok"], "error": manifest.get("error"), "problems": manifest["problems"], "installing": running is not None, "job": running}
    if not manifest["ok"]:
        return {**base, "name": None, "version": None, "state": "missing", "bytes": 0, "installedBytes": 0, "items": []}
    root = root_for(manifest["version"])
    state = _read_state(root) if root.is_dir() else {"files": {}, "failed": {}}
    rows = {entry["id"]: file_state(entry, root, state) for entry in manifest["files"]}
    items = []
    for item in manifest["items"]:
        mine = [rows[path] for path in item["paths"]]
        listed = {key: value for key, value in item.items() if key != "paths"}
        items.append({
            **listed,
            "installed": all(row["state"] == "installed" for row in mine),
            "files": [{"path": path, "state": row["state"], "bytes": row["bytes"], "total": row["total"], "error": row["error"]} for path, row in zip(item["paths"], mine)],
        })
    loose = {entry["id"] for entry in manifest["files"] if entry["bundled"]}
    every = [row for key, row in rows.items() if key not in loose]
    whole = bool(every) and all(row["state"] == "installed" for row in every)
    untouched = all(row["bytes"] == 0 for row in every)
    return {
        **base,
        "name": manifest["name"],
        "version": manifest["version"],
        "state": "installed" if whole else "missing" if untouched else "partial",
        "bytes": sum(entry["bytes"] for entry in manifest["files"] if not entry["bundled"]),
        "installedBytes": sum(row["bytes"] for row in every if row["state"] == "installed"),
        "items": items,
    }


def serve(key: str) -> tuple[Path, dict]:
    manifest = load()
    entry = None
    if manifest["ok"]:
        entry = next((row for row in manifest["files"] if row["path"] == key), None)
        if entry is None:
            item = next((row for row in manifest["items"] if row["id"] == key), None)
            entry = next((row for row in manifest["files"] if item is not None and row["path"] == item.get("file")), None)
    if entry is None:
        raise ApiError(404, "pack_file_not_found", "The starter pack has no file with that path.")
    root = root_for(manifest["version"])
    final = final_path(root, entry)
    if not final.is_file():
        raise ApiError(409, "pack_file_missing", "That starter pack file is not installed yet.")
    if not _vouched(entry, final, _read_state(root)) and not verify(entry, root):
        raise ApiError(409, "pack_file_invalid", "That starter pack file did not match its checksum, so it was removed. Install the pack again.")
    return final, entry


def remove() -> dict:
    if active_job() is not None:
        raise ApiError(409, "pack_busy", "The starter pack is being installed. Cancel the install first.")
    manifest = load()
    if manifest["ok"]:
        shutil.rmtree(root_for(manifest["version"]), ignore_errors=True)
    return status()


def mime_of(entry: dict) -> str:
    ext = PurePosixPath(entry["path"]).suffix.lstrip(".").lower()
    return mediatypes.MIMES.get(ext, "application/octet-stream")


def start_install(ids: list[str] | None) -> dict:
    manifest = load()
    if not manifest["ok"]:
        raise ApiError(409, "pack_unavailable", manifest["error"])
    if not manifest["files"]:
        raise ApiError(409, "pack_empty", "This build of formcraft lists no starter pack files, so there is nothing to install.")
    known = {item["id"] for item in manifest["items"]}
    if ids is not None:
        if not ids or len(ids) > MAX_IDS or not all(isinstance(item, str) for item in ids):
            raise ApiError(400, "invalid_request", "ids must be a list of starter pack item ids.")
        unknown = [item for item in ids if item not in known]
        if unknown:
            raise ApiError(400, "pack_item_not_found", f"The starter pack has no item called {unknown[0][:60]}.")
    active = active_job()
    if active is not None:
        return {"job": jobs.get(active["id"]), "jobId": active["id"], "existing": True}
    root = root_for(manifest["version"])
    state = _read_state(root) if root.is_dir() else {"files": {}, "failed": {}}
    wanted = [entry for entry in manifest["files"] if not entry["bundled"] and (ids is None or set(entry["items"]) & set(ids))]
    if not wanted:
        raise ApiError(409, "pack_bundled", "Those starter pack items ship with formcraft and are already available, so there is nothing to install.")
    need = 0
    for entry in wanted:
        row = file_state(entry, root, state)
        if row["state"] != "installed":
            need += entry["bytes"] - (row["bytes"] if row["state"] in ("partial", "unverified") else 0)
    free = shutil.disk_usage(config.data_dir()).free
    if need + SPACE_MARGIN > free:
        raise ApiError(409, "disk_full", f"The starter pack needs about {(need + SPACE_MARGIN) >> 20} MB of free space and this drive has {free >> 20} MB.")
    job = jobs.create(
        kind=KIND, title=f"Install {manifest['name']}", provider=None, model=None, subscriber_id=None,
        payload={"ids": list(dict.fromkeys(ids)) if ids is not None else None, "version": manifest["version"], "bytesTotal": sum(e["bytes"] for e in wanted)},
        timeout_sec=JOB_TIMEOUT_SEC,
    )
    return {"job": job, "jobId": job["id"], "existing": False}


class Meter:
    def __init__(self, ctx: jobs.JobContext, total: int, count: int) -> None:
        self.ctx = ctx
        self.total = max(total, 1)
        self.count = count
        self.done = 0
        self.mine = 0
        self.index = 0
        self.entry_id = ""
        self.stage = "downloading"
        self.last = 0.0

    def begin(self, entry: dict, index: int, have: int) -> None:
        self.entry_id = entry["id"]
        self.index = index
        self.mine = have
        self.stage = "downloading"
        self.emit(True)

    def settle(self, size: int) -> None:
        self.done += size - self.mine
        self.mine = size

    def add(self, amount: int) -> None:
        self.done += amount
        self.mine += amount
        self.emit(False)

    def drop(self) -> None:
        self.done -= self.mine
        self.mine = 0

    def finish(self, entry: dict) -> None:
        self.settle(entry["bytes"])
        self.emit(True)

    def emit(self, force: bool) -> None:
        now = time.monotonic()
        if not force and now - self.last < EMIT_GAP_SEC:
            return
        self.last = now
        self.ctx.record("pack", {
            "bytesDone": min(self.done, self.total), "bytesTotal": self.total, "file": self.entry_id,
            "fileIndex": self.index, "fileCount": self.count, "stage": self.stage,
        })
        self.ctx.progress(min(self.done / self.total, 0.999 if self.stage != "done" else 1.0))


def _wait_for(err: PackError, attempt: int, retry_after: float | None = None) -> float:
    return min(max(retry_after or 0.0, RETRY_DELAYS[min(attempt - 1, len(RETRY_DELAYS) - 1)]), MAX_WAIT)


class Transient(PackError):
    def __init__(self, code: str, message: str, retry_after: float | None = None) -> None:
        super().__init__(code, message)
        self.retry_after = retry_after


class Restart(Exception):
    pass


def _flush(handle, data: bytes) -> None:
    handle.write(data)


async def _transfer(entry: dict, part: Path, meter: Meter, flag: threading.Event, dev_origins: list[str]) -> None:
    offset = part.stat().st_size if part.is_file() else 0
    if offset > entry["bytes"]:
        part.unlink(missing_ok=True)
        offset = 0
    meter.settle(offset)
    if offset == entry["bytes"]:
        return
    client = http.client()
    headers = {"Accept": "*/*", "Accept-Encoding": "identity"}
    if offset:
        headers["Range"] = f"bytes={offset}-"
    current = entry["url"]
    response = None
    try:
        for _ in range(http.MAX_HOPS + 1):
            if flag.is_set():
                raise asyncio.CancelledError()
            try:
                http.public_target(current, WHO, dev_origins)
            except ProviderError as err:
                raise PackError("refused", err.message) from None
            try:
                request = client.build_request("GET", current, headers=headers, timeout=http.TIMEOUT)
                response = await client.send(request, stream=True, follow_redirects=False)
            except (httpx.HTTPError, httpx.InvalidURL) as exc:
                error = http.transport(exc, WHO)
                raise Transient(error.category, error.message) from None
            if response.status_code in (301, 302, 303, 307, 308):
                location = response.headers.get("location", "")
                await response.aclose()
                response = None
                if not location:
                    raise PackError("provider", "The starter pack host redirected a download without saying where.")
                current = urljoin(current, location)
                if not dev_origins and not redirect_ok(current):
                    raise PackError("refused", "The starter pack host redirected a download to an address formcraft does not use.")
                continue
            break
        else:
            raise PackError("provider", "The starter pack host redirected a download too many times.")
        code = response.status_code
        if code == 416:
            part.unlink(missing_ok=True)
            meter.drop()
            raise Restart()
        if code in (404, 410):
            raise PackError("not_found", "This starter pack file is no longer at its download address.")
        if code == 429 or code >= 500:
            raise Transient("unavailable", f"The starter pack host could not serve the file right now (status {code}).", http.retry_after(response.headers))
        if code not in (200, 206):
            raise PackError("provider", f"The starter pack host answered {code} for a file.")
        length = response.headers.get("content-length", "")
        if code == 206:
            match = RANGE_RE.match(response.headers.get("content-range", ""))
            if not match or int(match.group(1)) != offset or (match.group(3) != "*" and int(match.group(3)) != entry["bytes"]):
                part.unlink(missing_ok=True)
                meter.drop()
                raise Restart()
            mode = "ab"
        else:
            if length.isdigit() and int(length) != entry["bytes"]:
                raise PackError("bad_size", f"The file the host sent is {length} bytes but the pack list says {entry['bytes']}, so it was not saved.")
            if offset:
                meter.drop()
            mode = "wb"
        expected = entry["bytes"] - (offset if mode == "ab" else 0)
        written = 0
        handle = await asyncio.to_thread(part.open, mode)
        buffer = bytearray()
        try:
            try:
                async for chunk in response.aiter_bytes(CHUNK):
                    if flag.is_set():
                        raise asyncio.CancelledError()
                    written += len(chunk)
                    if written > expected:
                        raise PackError("bad_size", "The host sent more bytes than the pack list says, so the file was not saved.")
                    buffer += chunk
                    meter.add(len(chunk))
                    if len(buffer) >= FLUSH:
                        await asyncio.to_thread(_flush, handle, bytes(buffer))
                        buffer.clear()
            except httpx.HTTPError as exc:
                error = http.transport(exc, WHO)
                raise Transient(error.category, error.message) from None
            finally:
                if buffer:
                    await asyncio.to_thread(_flush, handle, bytes(buffer))
                    buffer.clear()
        finally:
            await asyncio.to_thread(handle.close)
        if written < expected:
            raise Transient("network", "The download was cut short.")
    finally:
        if response is not None:
            await response.aclose()


async def download_file(entry: dict, root: Path, meter: Meter, flag: threading.Event, dev_origins: list[str]) -> None:
    final = final_path(root, entry)
    final.parent.mkdir(parents=True, exist_ok=True)
    part = part_path(final)
    attempt = 0
    restarts = 0
    while True:
        attempt += 1
        try:
            await _transfer(entry, part, meter, flag, dev_origins)
            break
        except Restart:
            restarts += 1
            if restarts > 2:
                raise PackError("provider", "The starter pack host would not resume or restart a download.") from None
            attempt -= 1
        except Transient as err:
            if attempt >= TRIES:
                raise PackError(err.code, err.message) from None
            await asyncio.sleep(_wait_for(err, attempt, err.retry_after))
        except PackError:
            part.unlink(missing_ok=True)
            meter.drop()
            raise
        except OSError as err:
            raise PackError("disk", f"The file could not be written: {err.strerror or 'disk error'}.") from None
    meter.stage = "verifying"
    meter.emit(True)
    try:
        size = part.stat().st_size
        found = await asyncio.to_thread(_digest, part, flag)
    except OSError as err:
        raise PackError("disk", f"The file could not be checked: {err.strerror or 'disk error'}.") from None
    if size != entry["bytes"] or found != entry["sha256"]:
        part.unlink(missing_ok=True)
        meter.drop()
        raise PackError("bad_hash", f"{entry.get('title') or entry['id']} ({entry['path']}) did not match its checksum, so it was thrown away and not installed.")
    try:
        os.replace(part, final)
        await asyncio.to_thread(_vouch, root, entry, final)
    except OSError as err:
        raise PackError("disk", f"The file could not be saved: {err.strerror or 'disk error'}.") from None
    meter.finish(entry)


def _dev_origins(manifest: dict) -> list[str]:
    if not manifest.get("dev"):
        return []
    found = []
    for entry in manifest["files"]:
        if entry["bundled"]:
            continue
        parts = urlsplit(entry["url"])
        origin = f"{parts.scheme}://{parts.netloc}"
        if origin not in found:
            found.append(origin)
    return found


class InstallRunner(jobs.Runner):
    kind = KIND
    lane = "remote"
    resumable = True
    max_attempts = 1
    auto_download = False

    def validate(self, payload: dict) -> None:
        ids = payload.get("ids")
        if ids is not None and (not isinstance(ids, list) or not ids or len(ids) > MAX_IDS or not all(isinstance(item, str) for item in ids)):
            raise jobs.JobError("invalid_input", "payload.ids must be a list of starter pack file ids or null.")

    async def run(self, ctx: jobs.JobContext) -> None:
        manifest = await asyncio.to_thread(load)
        if not manifest["ok"]:
            raise jobs.JobError("invalid_input", manifest["error"])
        wanted = ctx.payload.get("ids")
        files = [entry for entry in manifest["files"] if not entry["bundled"] and (wanted is None or set(entry["items"]) & set(wanted))]
        if not files:
            raise jobs.JobError("invalid_input", "There are no starter pack files to install.")
        root = root_for(manifest["version"])
        root.mkdir(parents=True, exist_ok=True)
        state = _read_state(root)
        meter = Meter(ctx, sum(entry["bytes"] for entry in files), len(files))
        for entry in files:
            row = file_state(entry, root, state)
            meter.done += entry["bytes"] if row["state"] in ("installed", "unverified") else row["bytes"]
        meter.emit(True)
        origins = _dev_origins(manifest)
        failures: list[tuple[str, str]] = []
        for index, entry in enumerate(files, 1):
            if ctx.cancel_flag.is_set():
                raise asyncio.CancelledError()
            state = _read_state(root)
            row = file_state(entry, root, state)
            meter.begin(entry, index, entry["bytes"] if row["state"] in ("installed", "unverified") else row["bytes"])
            if row["state"] == "installed":
                continue
            if row["state"] == "unverified":
                meter.stage = "verifying"
                meter.emit(True)
                if await asyncio.to_thread(verify, entry, root, ctx.cancel_flag):
                    meter.stage = "downloading"
                    meter.emit(True)
                    continue
                meter.drop()
            await asyncio.to_thread(_clear_failure, root, entry["id"])
            try:
                await download_file(entry, root, meter, ctx.cancel_flag, origins)
            except PackError as err:
                failures.append((entry["id"], err.message))
                await asyncio.to_thread(_fail_record, root, entry["id"], err.code, err.message)
                log.warning("starter pack file %s was not installed (%s)", entry["id"], err.code)
        meter.emit(True)
        if failures:
            more = f" ({len(failures) - 1} more files also failed)" if len(failures) > 1 else ""
            raise jobs.JobError("pack_failed", f"{len(failures)} of {len(files)} starter pack files were not installed. {failures[0][1]}{more}")
        meter.stage = "done"
        meter.emit(True)
        await asyncio.to_thread(_prune_old, manifest["version"])


def _clear_failure(root: Path, entry_id: str) -> None:
    state = _read_state(root)
    if state["failed"].pop(entry_id, None) is not None:
        _write_state(root, state)


def _prune_old(version: str) -> None:
    keep = f"v-{version}"
    for folder in config.subdir("pack").iterdir():
        if folder.is_dir() and folder.name.startswith("v-") and folder.name != keep:
            shutil.rmtree(folder, ignore_errors=True)


def register() -> None:
    jobs.register(InstallRunner())

from __future__ import annotations

import hashlib
import io
import logging
import os
import sqlite3
import stat
import threading
import uuid
from datetime import datetime
from pathlib import Path
from typing import BinaryIO

from app.core import config, db
from app.core.errors import ApiError
from app.services import events, ffmpeg_run, mediatypes, naming, settings, thumbs

log = logging.getLogger("formcraft.media")

CHUNK = 1 << 20
MAX_BYTES = 4 << 30
TRASH_DAYS = 30
MAX_LIST = 500
MAX_NAME = 255
MAX_SUFFIX = 9999


class ImportCancelled(Exception):
    pass


def library_dir() -> Path:
    return config.subdir("library")


def thumbs_dir() -> Path:
    return config.subdir("thumbs")


def clean_name(raw: str | None) -> str:
    name = (raw or "").replace("\\", "/").rsplit("/", 1)[-1]
    name = "".join(ch for ch in name if ch >= " " and ch != "\x7f").strip()
    return name[:MAX_NAME] or "untitled"


def to_media(row) -> dict:
    return {
        "id": row["id"],
        "kind": row["kind"],
        "name": row["name"],
        "mime": row["mime"],
        "bytes": row["bytes"],
        "width": row["width"],
        "height": row["height"],
        "durationSec": row["duration_sec"],
        "createdAt": row["created_at"],
        "source": row["source"],
        "jobId": row["job_id"],
        "prompt": row["prompt"],
    }


def live_row(media_id: str):
    return db.one("SELECT * FROM media WHERE id = ? AND deleted_at IS NULL", (media_id,))


def get(media_id: str) -> dict | None:
    row = live_row(media_id)
    return to_media(row) if row else None


def file_path(row) -> Path:
    return library_dir() / row["rel_path"]


def list_items(kind: str | None, q: str | None, offset: int, limit: int, *, source: str | None = None, job_id: str | None = None) -> tuple[list[dict], int]:
    where, params = ["deleted_at IS NULL"], []
    if kind:
        where.append("kind = ?")
        params.append(kind)
    if source:
        where.append("source = ?")
        params.append(source)
    if job_id:
        where.append("job_id = ?")
        params.append(job_id)
    if q and q.strip():
        like = "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        where.append("(name LIKE ? ESCAPE '\\' OR COALESCE(prompt, '') LIKE ? ESCAPE '\\')")
        params.extend([like, like])
    clause = " AND ".join(where)
    total = db.one(f"SELECT COUNT(*) AS n FROM media WHERE {clause}", tuple(params))["n"]
    rows = db.many(f"SELECT * FROM media WHERE {clause} ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?", (*params, limit, offset))
    return [to_media(row) for row in rows], total


def _tmp_path() -> Path:
    folder = library_dir() / ".tmp"
    folder.mkdir(parents=True, exist_ok=True)
    return folder / f"{uuid.uuid4().hex}.part"


def _fill(path: Path, kind: str, width: int | None, height: int | None, duration: float | None) -> tuple[int | None, int | None, float | None]:
    if kind not in ("video", "audio") or (duration is not None and (kind == "audio" or (width and height))):
        return width, height, duration
    info = ffmpeg_run.probe(path)
    if info is None:
        return width, height, duration
    if duration is None:
        duration = info["durationSec"]
    if kind == "video" and not (width and height) and info["width"] and info["height"]:
        width, height = info["width"], info["height"]
    return width, height, duration


def backfill_probe(limit: int = 300) -> int:
    rows = db.many(
        "SELECT id, kind, width, height, duration_sec, rel_path FROM media WHERE deleted_at IS NULL AND kind IN ('video', 'audio') "
        "AND (duration_sec IS NULL OR (kind = 'video' AND (width IS NULL OR height IS NULL))) ORDER BY created_at DESC LIMIT ?",
        (limit,),
    )
    changed = 0
    for row in rows:
        path = library_dir() / row["rel_path"]
        if not path.is_file():
            continue
        found = _fill(path, row["kind"], row["width"], row["height"], row["duration_sec"])
        if found == (row["width"], row["height"], row["duration_sec"]):
            continue
        db.run("UPDATE media SET width = ?, height = ?, duration_sec = ? WHERE id = ?", (*found, row["id"]))
        events.publish("library", {"op": "changed", "id": row["id"]})
        changed += 1
    if changed:
        log.info("filled in the length or size of %d library items", changed)
    return changed


def _place(tmp: Path, media_id: str, name: str, size: int, source: str, job_id: str | None, prompt: str | None) -> tuple[dict, bool]:
    existing = db.one("SELECT * FROM media WHERE id = ?", (media_id,))
    if existing is not None:
        target = file_path(existing)
        if not target.is_file():
            target.parent.mkdir(parents=True, exist_ok=True)
            os.replace(tmp, target)
        if existing["deleted_at"]:
            db.run("UPDATE media SET deleted_at = NULL, created_at = ? WHERE id = ?", (db.now_iso(), media_id))
            events.publish("library", {"op": "added", "id": media_id})
            return to_media(db.one("SELECT * FROM media WHERE id = ?", (media_id,))), True
        return to_media(existing), False
    with open(tmp, "rb") as f:
        head = f.read(mediatypes.HEAD_BYTES)
    detected = mediatypes.detect(head, name, size)
    width, height, duration = mediatypes.media_info(tmp, detected)
    width, height, duration = _fill(tmp, detected.kind, width, height, duration)
    rel =f"{media_id[:2]}/{media_id}.{mediatypes.library_extension(detected)}"
    target = library_dir() / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.is_file():
        os.replace(tmp, target)
    try:
        db.run(
            "INSERT INTO media (id, kind, name, mime, bytes, width, height, duration_sec, created_at, source, job_id, prompt, ext, rel_path) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (media_id, detected.kind, name, detected.mime, size, width, height, duration, db.now_iso(), source, job_id, prompt, detected.ext, rel),
        )
    except sqlite3.IntegrityError:
        return to_media(db.one("SELECT * FROM media WHERE id = ?", (media_id,))), False
    events.publish("library", {"op": "added", "id": media_id})
    return to_media(db.one("SELECT * FROM media WHERE id = ?", (media_id,))), True


def ingest(stream: BinaryIO, name: str | None, *, source: str = "import", job_id: str | None = None, prompt: str | None = None, cancel: threading.Event | None = None) -> tuple[dict, bool]:
    tmp = _tmp_path()
    digest = hashlib.sha256()
    size = 0
    try:
        with open(tmp, "wb") as out:
            while True:
                if cancel is not None and cancel.is_set():
                    raise ImportCancelled()
                chunk = stream.read(CHUNK)
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_BYTES:
                    raise ApiError(413, "file_too_large", "formcraft imports files up to 4 GB.")
                digest.update(chunk)
                out.write(chunk)
        if size == 0:
            raise ApiError(400, "empty_file", "That file is empty.")
        return _place(tmp, digest.hexdigest()[:32], clean_name(name), size, source, job_id, prompt)
    except OSError as exc:
        raise ApiError(500, "storage_failed", f"Could not copy the file into the library: {exc.strerror or 'disk error'}.") from None
    finally:
        tmp.unlink(missing_ok=True)


def import_path(path: str | Path, cancel: threading.Event | None = None) -> tuple[dict, bool]:
    target = Path(path).expanduser()
    if not target.is_absolute():
        raise ApiError(400, "path_not_absolute", f"{clean_name(str(path))} needs a full path.")
    try:
        mode = target.stat().st_mode
    except FileNotFoundError:
        raise ApiError(404, "file_not_found", f"{target.name} was not found.") from None
    except OSError:
        raise ApiError(400, "file_unreadable", f"formcraft cannot read {target.name}.") from None
    if not stat.S_ISREG(mode):
        raise ApiError(400, "not_a_file", f"{target.name} is not a file.")
    try:
        stream = open(target, "rb")
    except OSError:
        raise ApiError(400, "file_unreadable", f"formcraft cannot read {target.name}.") from None
    with stream:
        return ingest(stream, target.name, cancel=cancel)


def import_upload(stream: BinaryIO, filename: str | None, cancel: threading.Event | None = None) -> tuple[dict, bool]:
    return ingest(stream, filename, cancel=cancel)


def add_generated(source: bytes | Path, name: str, *, job_id: str | None = None, prompt: str | None = None, cancel: threading.Event | None = None) -> tuple[dict, bool]:
    if isinstance(source, (bytes, bytearray)):
        return ingest(io.BytesIO(source), name, source="generated", job_id=job_id, prompt=prompt, cancel=cancel)
    with open(source, "rb") as stream:
        return ingest(stream, name, source="generated", job_id=job_id, prompt=prompt, cancel=cancel)


def warn_failed(name: str, err: Exception) -> None:
    message = err.message if isinstance(err, ApiError) else "unexpected error"
    events.warn(f"Could not import {clean_name(name)}: {message}")


def delete(media_id: str) -> bool:
    changed = db.run("UPDATE media SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL", (db.now_iso(), media_id))
    if not changed:
        return False
    for cached in thumbs_dir().glob(f"{media_id}_*.webp"):
        cached.unlink(missing_ok=True)
    events.publish("library", {"op": "removed", "id": media_id})
    return True


def purge_trash() -> int:
    cutoff = db.iso_after(-TRASH_DAYS * 86400)
    count = 0
    for row in db.many("SELECT id, rel_path FROM media WHERE deleted_at IS NOT NULL AND deleted_at < ?", (cutoff,)):
        try:
            (library_dir() / row["rel_path"]).unlink(missing_ok=True)
        except OSError:
            log.warning("could not remove %s from the library", row["rel_path"])
            continue
        db.run("DELETE FROM media WHERE id = ?", (row["id"],))
        count += 1
    return count


def sweep_partials() -> None:
    folder = library_dir() / ".tmp"
    if folder.is_dir():
        for leftover in folder.glob("*.part"):
            leftover.unlink(missing_ok=True)


def thumbnail(media_id: str, width: int) -> tuple[Path | bytes, bool]:
    row = live_row(media_id)
    if row is None:
        raise ApiError(404, "media_not_found", "No library item with that id.")
    bucket = thumbs.bucket_for(width)
    kind = row["kind"]
    if kind not in ("image", "video"):
        return thumbs.placeholder(kind, bucket), False
    cached = thumbs_dir() / f"{media_id}_{bucket}.webp"
    if cached.is_file() and cached.stat().st_size > 0:
        return cached, True
    try:
        data = thumbs.make(file_path(row), bucket) if kind == "image" else thumbs.poster(file_path(row), row["duration_sec"], bucket)
    except Exception as exc:
        log.warning("thumbnail for %s could not be made (%s); a placeholder is shown", media_id, exc)
        return thumbs.placeholder(kind, bucket), False
    if data is None:
        return thumbs.placeholder(kind, bucket), False
    temporary = cached.with_name(f".{cached.name}.{uuid.uuid4().hex}.tmp")
    try:
        temporary.write_bytes(data)
        os.replace(temporary, cached)
    except OSError:
        return data, False
    finally:
        temporary.unlink(missing_ok=True)
    return cached, True


def _target_dir(directory: str | None) -> Path:
    if directory is None or not directory.strip():
        target = settings.download_dir()
    else:
        target = Path(directory.strip()).expanduser()
        if not target.is_absolute():
            raise ApiError(400, "invalid_download_dir", "The download folder must be a full path.")
    try:
        target.mkdir(parents=True, exist_ok=True)
    except OSError:
        raise ApiError(400, "invalid_download_dir", "That download folder cannot be created.") from None
    if not os.access(target, os.W_OK):
        raise ApiError(400, "invalid_download_dir", "That download folder is not writable.")
    return target


def resolve_dir(directory: str | None) -> str:
    return str(_target_dir(directory))


def _copy_to(source: Path, partial: Path, cancel: threading.Event | None) -> None:
    with open(source, "rb") as src, open(partial, "wb") as dst:
        while True:
            if cancel is not None and cancel.is_set():
                raise ImportCancelled()
            chunk = src.read(CHUNK)
            if not chunk:
                break
            dst.write(chunk)


def _save_unique(source: Path, folder: Path, stem: str, ext: str, cancel: threading.Event | None = None) -> Path:
    partial = folder / f".{uuid.uuid4().hex}.part"
    try:
        _copy_to(source, partial, cancel)
        for number in range(0, MAX_SUFFIX + 1):
            name = f"{stem}.{ext}" if number == 0 else f"{stem} ({number}).{ext}"
            final = folder / name
            try:
                os.link(partial, final)
                return final
            except FileExistsError:
                continue
            except OSError:
                if final.exists():
                    continue
                os.replace(partial, final)
                return final
        raise ApiError(500, "download_failed", "Too many files with that name already exist in the folder.")
    except OSError as exc:
        raise ApiError(500, "download_failed", f"Could not save the file: {exc.strerror or 'disk error'}.") from None
    finally:
        partial.unlink(missing_ok=True)


def _exact_target(raw: str) -> Path:
    if not raw.strip() or any(ch < " " or ch == "\x7f" for ch in raw):
        raise ApiError(400, "invalid_download_path", "That save location is not a valid file path.")
    candidate = Path(raw)
    if not candidate.is_absolute():
        raise ApiError(400, "invalid_download_path", "The save location must be a full path.")
    final = Path(os.path.normpath(candidate))
    if not final.name or final.name in (".", ".."):
        raise ApiError(400, "invalid_download_path", "The save location needs a file name.")
    suffix = Path(final.name.rstrip(" .")).suffix.lstrip(".").lower()
    if suffix in mediatypes.UNSAFE_EXTENSIONS:
        raise ApiError(400, "unsafe_file_type", f"formcraft will not save .{suffix} files.")
    return final


def _guard_exact(final: Path) -> None:
    if not final.parent.is_dir():
        raise ApiError(400, "invalid_download_path", "The folder for that save location does not exist.")
    if not os.access(final.parent, os.W_OK):
        raise ApiError(400, "invalid_download_path", "The folder for that save location is not writable.")
    if final.is_dir():
        raise ApiError(400, "invalid_download_path", "That save location is a folder, not a file.")
    root = config.data_dir().resolve()
    inside = final.parent.resolve() / final.name
    if root in inside.parents and (root / "downloads").resolve() not in inside.parents:
        raise ApiError(400, "invalid_download_path", "formcraft keeps its own files in that folder. Choose another place to save.")


def _save_exact(source: Path, final: Path, overwrite: bool, cancel: threading.Event | None = None) -> Path:
    _guard_exact(final)
    if not overwrite and (final.exists() or final.is_symlink()):
        raise ApiError(409, "file_exists", f"A file named {final.name} already exists there.")
    partial = final.parent / f".{uuid.uuid4().hex}.part"
    try:
        _copy_to(source, partial, cancel)
        if overwrite:
            os.replace(partial, final)
        else:
            try:
                os.link(partial, final)
            except FileExistsError:
                raise ApiError(409, "file_exists", f"A file named {final.name} already exists there.") from None
            except OSError:
                if final.exists() or final.is_symlink():
                    raise ApiError(409, "file_exists", f"A file named {final.name} already exists there.") from None
                os.replace(partial, final)
        return final
    except OSError as exc:
        raise ApiError(500, "download_failed", f"Could not save the file: {exc.strerror or 'disk error'}.") from None
    finally:
        partial.unlink(missing_ok=True)


def download(media_id: str, directory: str | None, index: int = 1, count: int = 1, *, path: str | None = None, overwrite: bool = False, cancel: threading.Event | None = None) -> Path:
    row = live_row(media_id)
    if row is None:
        raise ApiError(404, "media_not_found", "No library item with that id.")
    source = file_path(row)
    if not source.is_file():
        raise ApiError(404, "file_missing", "The file for this item is missing from the library.")
    ext = row["ext"]
    if ext in mediatypes.UNSAFE_EXTENSIONS:
        raise ApiError(400, "unsafe_file_type", f"formcraft will not save .{ext} files.")
    if path is not None:
        return _save_exact(source, _exact_target(path), overwrite, cancel)
    folder = _target_dir(directory)
    model = None
    if row["job_id"]:
        job = db.one("SELECT model FROM jobs WHERE id = ?", (row["job_id"],))
        model = job["model"] if job else None
    stem = naming.render(settings.naming_scheme(), model=model, name=Path(row["name"]).stem, moment=datetime.now(), index=index, count=count)
    return _save_unique(source, folder, stem, ext, cancel)

from __future__ import annotations

import hashlib
import io
import json
import logging
import os
import sqlite3
import stat
import threading
import uuid
from datetime import datetime
from pathlib import Path
from typing import BinaryIO

from PIL import Image, ImageOps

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
SORTS = {
    "new": "created_at DESC, rowid DESC",
    "old": "created_at ASC, rowid ASC",
    "name": "name COLLATE NOCASE ASC, rowid DESC",
    "size": "bytes DESC, rowid DESC",
}
COVER_KINDS = ("model", "splat")
MAX_COVER_BYTES = 20 << 20
COVER_MAX_PIXELS = 36_000_000
COVER_MAX_EDGE = 2048
ROLES = ("object", "character", "creature", "set", "animation")
MAX_META_BYTES = 64 << 10
UNSET = object()
ANNOUNCE_CAP = 64
FOREVER, CHECK, BRIEF = "forever", "check", "brief"
IN_CHUNK = 500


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


def _meta_of(raw) -> dict:
    if not raw:
        return {}
    try:
        found = json.loads(raw)
    except (TypeError, ValueError, RecursionError):
        return {}
    return found if isinstance(found, dict) else {}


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
        "favorite": bool(row["favorite"]),
        "hidden": bool(row["hidden"]),
        "coverId": row["cover_media_id"],
        "role": row["role"],
        "meta": _meta_of(row["meta"]),
        "folders": [],
        "tags": [],
    }


def decorate(items: list[dict]) -> list[dict]:
    by_id = {item["id"]: item for item in items}
    ids = list(by_id)
    for start in range(0, len(ids), IN_CHUNK):
        chunk = ids[start : start + IN_CHUNK]
        marks = ", ".join("?" for _ in chunk)
        for row in db.many(f"SELECT media_id, folder_id FROM media_folders WHERE media_id IN ({marks}) ORDER BY added_at, folder_id", tuple(chunk)):
            by_id[row["media_id"]]["folders"].append(row["folder_id"])
        for row in db.many(
            f"SELECT mt.media_id, t.name FROM media_tags mt JOIN tags t ON t.id = mt.tag_id WHERE mt.media_id IN ({marks}) ORDER BY t.name COLLATE NOCASE",
            tuple(chunk),
        ):
            by_id[row["media_id"]]["tags"].append(row["name"])
    return items


def item(row) -> dict:
    return decorate([to_media(row)])[0]


def live_row(media_id: str):
    return db.one("SELECT * FROM media WHERE id = ? AND deleted_at IS NULL", (media_id,))


def get(media_id: str) -> dict | None:
    row = live_row(media_id)
    return item(row) if row else None


def fresh(media_id: str) -> dict:
    found = get(media_id)
    if found is None:
        raise ApiError(404, "media_not_found", "No library item with that id.")
    return found


def file_path(row) -> Path:
    return library_dir() / row["rel_path"]


def list_items(
    kind: str | None,
    q: str | None,
    offset: int,
    limit: int,
    *,
    source: str | None = None,
    job_id: str | None = None,
    folder: str | None = None,
    tag_id: str | None = None,
    tagged: bool | None = None,
    favorite: bool = False,
    hidden: bool = False,
    sort: str = "new",
    role: str | None = None,
) -> tuple[list[dict], int]:
    where, params = ["deleted_at IS NULL", "hidden = 1" if hidden else "hidden = 0"], []
    if favorite:
        where.append("favorite = 1")
    if kind:
        where.append("kind = ?")
        params.append(kind)
    if role:
        where.append("role = ?")
        params.append(role)
    if source:
        where.append("source = ?")
        params.append(source)
    if job_id:
        where.append("job_id = ?")
        params.append(job_id)
    if folder == "none":
        where.append("NOT EXISTS (SELECT 1 FROM media_folders mf WHERE mf.media_id = media.id)")
    elif folder:
        where.append("id IN (SELECT media_id FROM media_folders WHERE folder_id = ?)")
        params.append(folder)
    if tag_id:
        where.append("id IN (SELECT media_id FROM media_tags WHERE tag_id = ?)")
        params.append(tag_id)
    if tagged is not None:
        where.append(f"{'' if tagged else 'NOT '}EXISTS (SELECT 1 FROM media_tags mt WHERE mt.media_id = media.id)")
    if q and q.strip():
        like = "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        named = [row["id"] for row in db.many("SELECT id FROM tags WHERE name LIKE ? ESCAPE '\\' LIMIT ?", (like, IN_CHUNK))]
        by_tag = f" OR id IN (SELECT media_id FROM media_tags WHERE tag_id IN ({', '.join('?' for _ in named)}))" if named else ""
        where.append(f"(name LIKE ? ESCAPE '\\' OR COALESCE(prompt, '') LIKE ? ESCAPE '\\'{by_tag})")
        params.extend([like, like, *named])
    clause = " AND ".join(where)
    total = db.one(f"SELECT COUNT(*) AS n FROM media WHERE {clause}", tuple(params))["n"]
    rows = db.many(f"SELECT * FROM media WHERE {clause} ORDER BY {SORTS.get(sort, SORTS['new'])} LIMIT ? OFFSET ?", (*params, limit, offset))
    return decorate([to_media(row) for row in rows]), total


def announce_changed(ids: list[str]) -> None:
    if len(ids) > ANNOUNCE_CAP:
        return
    for media_id in ids:
        events.publish("library", {"op": "changed", "id": media_id})


def drop_thumbs(media_id: str) -> None:
    for cached in thumbs_dir().glob(f"{media_id}_*.webp"):
        cached.unlink(missing_ok=True)


def clean_role(value) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str) or value not in ROLES:
        raise ApiError(400, "invalid_role", f"role must be one of {', '.join(ROLES)}, or null.")
    return value


def clean_meta(value) -> str | None:
    if not isinstance(value, dict):
        raise ApiError(400, "invalid_meta", "meta must be a JSON object.")
    try:
        text = json.dumps(value, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
        size = len(text.encode("utf-8"))
    except (ValueError, TypeError, RecursionError):
        raise ApiError(400, "invalid_meta", "meta must be plain JSON: no NaN, no Infinity and nothing nested too deeply.") from None
    if size > MAX_META_BYTES:
        raise ApiError(413, "meta_too_large", f"meta can be up to {MAX_META_BYTES >> 10} KB.")
    return text if value else None


def restore_info(media_id: str, role, meta) -> None:
    sets: dict[str, object] = {}
    for column, value, clean in (("role", role, clean_role), ("meta", meta, clean_meta)):
        if value is None:
            continue
        try:
            sets[column] = clean(value)
        except ApiError:
            continue
    sets = {column: value for column, value in sets.items() if value is not None}
    if sets:
        db.run(f"UPDATE media SET {', '.join(f'{column} = ?' for column in sets)} WHERE id = ?", (*sets.values(), media_id))


def update(media_id: str, *, name: str | None = None, favorite: bool | None = None, hidden: bool | None = None, role=UNSET, meta=UNSET) -> dict:
    row = live_row(media_id)
    if row is None:
        raise ApiError(404, "media_not_found", "No library item with that id.")
    sets: dict[str, object] = {}
    if name is not None:
        if not name.strip():
            raise ApiError(400, "invalid_name", "A name cannot be empty.")
        sets["name"] = clean_name(name)
    if favorite is not None:
        sets["favorite"] = int(favorite)
    if hidden is not None:
        sets["hidden"] = int(hidden)
    if role is not UNSET:
        sets["role"] = clean_role(role)
    if meta is not UNSET:
        sets["meta"] = clean_meta(meta)
    sets = {column: value for column, value in sets.items() if row[column] != value}
    if sets:
        db.run(f"UPDATE media SET {', '.join(f'{column} = ?' for column in sets)} WHERE id = ?", (*sets.values(), media_id))
        announce_changed([media_id])
        if "hidden" in sets:
            for found in db.many("SELECT folder_id FROM media_folders WHERE media_id = ?", (media_id,)):
                events.collection("folder", "changed", found["folder_id"])
            for found in db.many("SELECT t.name FROM media_tags mt JOIN tags t ON t.id = mt.tag_id WHERE mt.media_id = ?", (media_id,)):
                events.collection("tag", "changed", found["name"])
    return fresh(media_id)


def coverable(media_id: str):
    row = live_row(media_id)
    if row is None:
        raise ApiError(404, "media_not_found", "No library item with that id.")
    if row["kind"] not in COVER_KINDS:
        raise ApiError(400, "cover_not_supported", "Only 3D objects and worlds take a cover.")
    return row


def set_cover(media_id: str, cover_id: str | None) -> dict:
    coverable(media_id)
    if cover_id is not None:
        cover = live_row(cover_id)
        if cover is None:
            raise ApiError(404, "media_not_found", "The cover image is not in the library.")
        if cover["kind"] != "image":
            raise ApiError(400, "invalid_cover", "A cover must be an image.")
    db.run("UPDATE media SET cover_media_id = ? WHERE id = ?", (cover_id, media_id))
    drop_thumbs(media_id)
    announce_changed([media_id])
    return fresh(media_id)


def set_cover_upload(media_id: str, stream: BinaryIO) -> dict:
    owner = coverable(media_id)
    data = stream.read(MAX_COVER_BYTES + 1)
    if len(data) > MAX_COVER_BYTES:
        raise ApiError(413, "file_too_large", "A cover can be up to 20 MB.")
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        ext = "png"
    elif data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        ext = "webp"
    else:
        raise ApiError(415, "unsupported_media_type", "A cover must be a PNG or WebP image.")
    try:
        with Image.open(io.BytesIO(data)) as probe:
            probe.verify()
    except Exception:
        raise ApiError(400, "invalid_cover", "That cover image could not be read.") from None
    cover, _ = ingest(io.BytesIO(data), f"{Path(owner['name']).stem} cover.{ext}", hidden=True)
    return set_cover(media_id, cover["id"])


def clean_cover(stream: BinaryIO, limit: int) -> tuple[bytes, str]:
    data = stream.read(limit + 1)
    if len(data) > limit:
        raise ApiError(413, "file_too_large", f"A cover can be up to {limit >> 20} MB.")
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        ext, label = "png", "PNG"
    elif data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        ext, label = "webp", "WEBP"
    else:
        raise ApiError(415, "unsupported_media_type", "A cover must be a PNG or WebP image.")
    try:
        with Image.open(io.BytesIO(data)) as image:
            if image.format != label:
                raise ValueError("format")
            if image.width < 1 or image.height < 1 or image.width * image.height > COVER_MAX_PIXELS:
                raise ApiError(400, "invalid_cover", f"A cover can have up to {COVER_MAX_PIXELS // 1_000_000} million pixels.")
            image.load()
            orientation = image.getexif().get(0x0112)
            upright = ImageOps.exif_transpose(image) if orientation and orientation != 1 else image
            flat = thumbs._flatten(upright)
            flat.thumbnail((COVER_MAX_EDGE, COVER_MAX_EDGE), Image.Resampling.LANCZOS)
            out = io.BytesIO()
            if ext == "png":
                flat.save(out, "PNG", optimize=True)
            else:
                flat.save(out, "WEBP", lossless=True, quality=80, method=4)
    except ApiError:
        raise
    except Exception:
        raise ApiError(400, "invalid_cover", "That cover image could not be read.") from None
    return out.getvalue(), ext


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


def linked_original(media_id: str | None) -> dict | None:
    if not media_id:
        return None
    try:
        row = db.one(
            "SELECT * FROM media WHERE deleted_at IS NULL AND kind = 'model' AND id != ? AND json_extract(meta, '$.glbId') = ? ORDER BY created_at DESC LIMIT 1",
            (media_id, media_id),
        )
    except sqlite3.Error:
        return None
    return item(row) if row is not None else None


def reclassify_models(limit: int = 500) -> int:
    rows = db.many(
        "SELECT id, name, bytes, rel_path FROM media WHERE deleted_at IS NULL AND kind = 'other' AND ext = 'fbx' ORDER BY created_at DESC LIMIT ?",
        (limit,),
    )
    changed = 0
    for row in rows:
        try:
            with open(library_dir() / row["rel_path"], "rb") as f:
                head = f.read(mediatypes.HEAD_BYTES)
        except OSError:
            continue
        found = mediatypes.detect(head, row["name"], row["bytes"] or 0)
        if found.kind != "model" or found.ext != "fbx":
            continue
        db.run("UPDATE media SET kind = 'model' WHERE id = ? AND kind = 'other'", (row["id"],))
        events.publish("library", {"op": "changed", "id": row["id"]})
        changed += 1
    if changed:
        log.info("moved %d FBX files in the library to 3D models", changed)
    return changed


def _reveal(row, name: str) -> dict:
    media_id = row["id"]
    db.run("UPDATE media SET hidden = 0, name = ?, created_at = ? WHERE id = ? AND hidden = 1", (name, db.now_iso(), media_id))
    events.publish("library", {"op": "added", "id": media_id})
    for found in db.many("SELECT folder_id FROM media_folders WHERE media_id = ?", (media_id,)):
        events.collection("folder", "changed", found["folder_id"])
    for found in db.many("SELECT t.name FROM media_tags mt JOIN tags t ON t.id = mt.tag_id WHERE mt.media_id = ?", (media_id,)):
        events.collection("tag", "changed", found["name"])
    return fresh(media_id)


def _place(tmp: Path, media_id: str, name: str, size: int, source: str, job_id: str | None, prompt: str | None, hidden: bool = False) -> tuple[dict, bool]:
    existing = db.one("SELECT * FROM media WHERE id = ?", (media_id,))
    if existing is not None:
        target = file_path(existing)
        if not target.is_file():
            target.parent.mkdir(parents=True, exist_ok=True)
            os.replace(tmp, target)
        if existing["deleted_at"]:
            db.run("UPDATE media SET deleted_at = NULL, hidden = ?, favorite = 0, created_at = ? WHERE id = ?", (int(hidden), db.now_iso(), media_id))
            if not hidden:
                events.publish("library", {"op": "added", "id": media_id})
            return to_media(db.one("SELECT * FROM media WHERE id = ?", (media_id,))), True
        if existing["hidden"] and not hidden:
            return _reveal(existing, name), False
        return item(existing), False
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
            "INSERT INTO media (id, kind, name, mime, bytes, width, height, duration_sec, created_at, source, job_id, prompt, ext, rel_path, hidden) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (media_id, detected.kind, name, detected.mime, size, width, height, duration, db.now_iso(), source, job_id, prompt, detected.ext, rel, int(hidden)),
        )
    except sqlite3.IntegrityError:
        return item(db.one("SELECT * FROM media WHERE id = ?", (media_id,))), False
    if not hidden:
        events.publish("library", {"op": "added", "id": media_id})
    return to_media(db.one("SELECT * FROM media WHERE id = ?", (media_id,))), True


def ingest(stream: BinaryIO, name: str | None, *, source: str = "import", job_id: str | None = None, prompt: str | None = None, cancel: threading.Event | None = None, hidden: bool = False, salt: str | None = None) -> tuple[dict, bool]:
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
        if salt:
            digest.update(b"\0" + salt.encode("utf-8"))
        return _place(tmp, digest.hexdigest()[:32], clean_name(name), size, source, job_id, prompt, hidden)
    except OSError as exc:
        raise ApiError(500, "storage_failed", f"Could not copy the file into the library: {exc.strerror or 'disk error'}.") from None
    finally:
        tmp.unlink(missing_ok=True)


def import_path(path: str | Path, cancel: threading.Event | None = None, *, hidden: bool = False) -> tuple[dict, bool]:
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
        return ingest(stream, target.name, cancel=cancel, hidden=hidden)


def import_upload(stream: BinaryIO, filename: str | None, cancel: threading.Event | None = None, *, hidden: bool = False) -> tuple[dict, bool]:
    return ingest(stream, filename, cancel=cancel, hidden=hidden)


def add_generated(source: bytes | Path, name: str, *, job_id: str | None = None, prompt: str | None = None, cancel: threading.Event | None = None, hidden: bool = False) -> tuple[dict, bool]:
    salt = job_id or uuid.uuid4().hex
    if isinstance(source, (bytes, bytearray)):
        return ingest(io.BytesIO(source), name, source="generated", job_id=job_id, prompt=prompt, cancel=cancel, hidden=hidden, salt=salt)
    with open(source, "rb") as stream:
        return ingest(stream, name, source="generated", job_id=job_id, prompt=prompt, cancel=cancel, hidden=hidden, salt=salt)


def warn_failed(name: str, err: Exception) -> None:
    message = err.message if isinstance(err, ApiError) else "unexpected error"
    events.warn(f"Could not import {clean_name(name)}: {message}")


def delete(media_id: str) -> bool:
    before = db.one("SELECT cover_media_id FROM media WHERE id = ? AND deleted_at IS NULL", (media_id,))
    changed = db.run("UPDATE media SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL", (db.now_iso(), media_id))
    if not changed:
        return False
    drop_thumbs(media_id)
    detach(media_id)
    events.publish("library", {"op": "removed", "id": media_id})
    if before is not None and before["cover_media_id"]:
        _drop_orphan_cover(before["cover_media_id"])
    _drop_world_parts(media_id)
    return True


def _drop_world_parts(media_id: str) -> None:
    try:
        parts = db.many(
            "SELECT id FROM media WHERE deleted_at IS NULL AND hidden = 1 AND json_extract(meta, '$.worldOf') = ?",
            (media_id,),
        )
    except sqlite3.Error:
        return
    for part in parts:
        if db.run("UPDATE media SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL AND hidden = 1", (db.now_iso(), part["id"])):
            drop_thumbs(part["id"])


def _drop_orphan_cover(cover_id: str) -> None:
    row = db.one("SELECT hidden FROM media WHERE id = ? AND deleted_at IS NULL", (cover_id,))
    if row is None or not row["hidden"]:
        return
    used = db.one(
        "SELECT (SELECT COUNT(*) FROM media WHERE cover_media_id = ? AND deleted_at IS NULL)"
        " + (SELECT COUNT(*) FROM folders WHERE cover_media_id = ?)"
        " + (SELECT COUNT(*) FROM projects WHERE cover_media_id = ?) AS n",
        (cover_id, cover_id, cover_id),
    )
    if used and used["n"]:
        return
    if db.run("UPDATE media SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL AND hidden = 1", (db.now_iso(), cover_id)):
        drop_thumbs(cover_id)


def detach(media_id: str) -> None:
    now = db.now_iso()
    with db.tx() as c:
        folders = [r["folder_id"] for r in c.execute("SELECT folder_id FROM media_folders WHERE media_id = ?", (media_id,))]
        tags = [r["name"] for r in c.execute("SELECT t.name FROM media_tags mt JOIN tags t ON t.id = mt.tag_id WHERE mt.media_id = ?", (media_id,))]
        covered = [r["id"] for r in c.execute("SELECT id FROM media WHERE cover_media_id = ?", (media_id,))]
        covering = [r["id"] for r in c.execute("SELECT id FROM folders WHERE cover_media_id = ?", (media_id,))]
        c.execute("DELETE FROM media_folders WHERE media_id = ?", (media_id,))
        c.execute("DELETE FROM media_tags WHERE media_id = ?", (media_id,))
        c.execute("DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM media_tags)")
        c.execute("UPDATE media SET cover_media_id = NULL WHERE cover_media_id = ?", (media_id,))
        c.execute("UPDATE folders SET cover_media_id = NULL, updated_at = ? WHERE cover_media_id = ?", (now, media_id))
    for owner in covered:
        drop_thumbs(owner)
    announce_changed(covered)
    for folder_id in dict.fromkeys([*folders, *covering]):
        events.collection("folder", "changed", folder_id)
    for name in tags:
        events.collection("tag", "changed", name)


def copy_hidden(row, media_id: str) -> dict:
    source = file_path(row)
    if not source.is_file():
        raise ApiError(404, "file_missing", "The file for this item is missing from the library.")
    rel = f"{media_id[:2]}/{media_id}.{row['ext']}"
    target = library_dir() / rel
    partial = _tmp_path()
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        try:
            os.link(source, target)
        except FileExistsError:
            pass
        except OSError:
            _copy_to(source, partial, None)
            os.replace(partial, target)
        db.run(
            "INSERT INTO media (id, kind, name, mime, bytes, width, height, duration_sec, created_at, source, job_id, prompt, ext, rel_path, hidden) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'import', NULL, NULL, ?, ?, 1)",
            (media_id, row["kind"], row["name"], row["mime"], row["bytes"], row["width"], row["height"], row["duration_sec"], db.now_iso(), row["ext"], rel),
        )
    except OSError as exc:
        raise ApiError(500, "storage_failed", f"Could not copy the file in the library: {exc.strerror or 'disk error'}.") from None
    finally:
        partial.unlink(missing_ok=True)
    return to_media(db.one("SELECT * FROM media WHERE id = ?", (media_id,)))


def discard(media_id: str) -> None:
    row = db.one("SELECT rel_path FROM media WHERE id = ?", (media_id,))
    if row is None:
        return
    drop_thumbs(media_id)
    try:
        (library_dir() / row["rel_path"]).unlink(missing_ok=True)
    except OSError:
        db.run("UPDATE media SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL", (db.now_iso(), media_id))
        return
    db.run("DELETE FROM media WHERE id = ?", (media_id,))


def purge_trash() -> int:
    cutoff = db.iso_after(-TRASH_DAYS * 86400)
    count = 0
    for row in db.many("SELECT id, rel_path FROM media WHERE deleted_at IS NOT NULL AND deleted_at < ?", (cutoff,)):
        if db.one("SELECT 1 FROM projects WHERE instr(doc, ?) LIMIT 1", (row["id"],)) is not None:
            continue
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


def thumbnail(media_id: str, width: int) -> tuple[Path | bytes, str]:
    row = live_row(media_id)
    if row is None:
        raise ApiError(404, "media_not_found", "No library item with that id.")
    bucket = thumbs.bucket_for(width)
    kind = row["kind"]
    source, stable = row, FOREVER
    if kind in COVER_KINDS:
        cover = live_row(row["cover_media_id"]) if row["cover_media_id"] else None
        if cover is None or cover["kind"] != "image":
            return thumbs.placeholder(kind, bucket), CHECK
        source, stable = cover, CHECK
    shown = source["kind"]
    if shown not in ("image", "video"):
        return thumbs.placeholder(kind, bucket), BRIEF
    cached = thumbs_dir() / f"{media_id}_{bucket}.webp"
    if cached.is_file() and cached.stat().st_size > 0:
        return cached, stable
    try:
        data = thumbs.make(file_path(source), bucket) if shown == "image" else thumbs.poster(file_path(source), source["duration_sec"], bucket)
    except Exception as exc:
        log.warning("thumbnail for %s could not be made (%s); a placeholder is shown", media_id, exc)
        return thumbs.placeholder(kind, bucket), BRIEF
    if data is None:
        return thumbs.placeholder(kind, bucket), BRIEF
    temporary = cached.with_name(f".{cached.name}.{uuid.uuid4().hex}.tmp")
    try:
        temporary.write_bytes(data)
        os.replace(temporary, cached)
    except OSError:
        return data, BRIEF
    finally:
        temporary.unlink(missing_ok=True)
    return cached, stable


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
            name = f"{stem}.{ext}" if number == 0 else f"{stem}_{number}.{ext}"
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
    open_to = ("downloads", "Outbox") if config.is_android() else ("downloads",)
    if root in inside.parents and not any((root / name).resolve() in inside.parents for name in open_to):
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


def _name_context(row) -> dict:
    model = seed = None
    if row["job_id"]:
        job = db.one("SELECT model, payload FROM jobs WHERE id = ?", (row["job_id"],))
        if job:
            model = job["model"]
            try:
                payload = json.loads(job["payload"] or "{}")
            except ValueError:
                payload = {}
            request = payload.get("request") or {}
            params = request.get("params") if isinstance(request.get("params"), dict) else {}
            options = request.get("options") if isinstance(request.get("options"), dict) else {}
            seed = options.get("seed", request.get("seed", params.get("seed")))
            index = (payload.get("remote") or {}).get("index")
            if "seed" in options and isinstance(seed, int) and isinstance(index, int):
                seed += index
    return {"model": model, "name": Path(row["name"]).stem, "prompt": row["prompt"], "kind": row["kind"], "seed": seed}


def preview_name(scheme: str, ext: str, project: str | None = None, media_id: str | None = None) -> dict:
    try:
        checked = naming.validate_scheme(scheme or settings.naming_scheme())
    except naming.SchemeError as err:
        return {"ok": False, "message": str(err), "name": ""}
    row = live_row(media_id) if media_id else None
    if row is not None:
        stem = naming.render(checked, moment=datetime.now(), project=project, **_name_context(row))
        ext = row["ext"]
    else:
        stem = naming.render(
            checked, model="flux-pro", name="sunset", moment=datetime.now(), index=1, count=1,
            prompt="A red fox at dawn, soft light", kind="image", project=project or "My project", seed=42,
        )
    safe = ext.strip(".").lower()
    if not safe.isalnum() or safe in mediatypes.UNSAFE_EXTENSIONS:
        safe = "png"
    return {"ok": True, "message": "", "name": f"{stem}.{safe}"}


def download(media_id: str, directory: str | None, index: int = 1, count: int = 1, *, path: str | None = None, overwrite: bool = False, cancel: threading.Event | None = None, project: str | None = None, stem: str | None = None) -> Path:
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
    if stem and stem.strip():
        name = naming.clean(stem.strip().rsplit(".", 1)[0] if stem.strip().lower().endswith("." + ext) else stem.strip())
        name = naming.defang(name) or "formcraft"
    else:
        name = naming.render(settings.naming_scheme(), moment=datetime.now(), index=index, count=count, project=project, **_name_context(row))
    return _save_unique(source, folder, name, ext, cancel)

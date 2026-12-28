from __future__ import annotations

import collections
import io
import json
import logging
import os
import re
import shutil
import stat
import struct
import time
import uuid
import zipfile
import zlib
from pathlib import Path
from typing import BinaryIO

from app.core import config, db
from app.core.errors import ApiError
from PIL import Image, ImageOps

from app.services import events, media, thumbs

log = logging.getLogger("formcraft.projects")

KINDS = ("storyboard", "scene", "canvas", "board", "edit")
FORMAT = "fcrft"
FORMAT_VERSION = 1
EXTENSION = ".fcrft"
MAX_NAME = 200
MAX_PROMPT = 4000
MAX_DOC_BYTES = 32 << 20
MAX_COVER_BYTES = 8 << 20
MANIFEST_META_BUDGET = 4 << 20
MAX_MANIFEST_BYTES = 8 << 20
MAX_DIRECTORY_BYTES = 4 << 20
MAX_ENTRIES = 5002
MAX_TOTAL_BYTES = 16 << 30
MAX_RATIO = 1000
RATIO_FLOOR = 16 << 20
MAX_SUFFIX = 9999
PREVIEW_SUFFIX = ".preview.webp"
PREVIEW_MAX_BYTES = 256 << 10
PREVIEW_EDGE = 1024
PREVIEW_MIN_EDGE = 32
ID_PATTERN = re.compile(r"[0-9a-f]{32}")
QUOTED_ID = re.compile(r'"([0-9a-f]{32})"')
MEMBER_PATTERN = re.compile(r"media/([0-9a-f]{32})\.([a-z0-9]{1,8})")
DRIVE_PATTERN = re.compile(r"[A-Za-z]:")
SOURCES = ("import", "generated")
UNREADABLE = (zipfile.BadZipFile, zlib.error, EOFError)
RESERVED = frozenset({"con", "prn", "aux", "nul", *(f"com{n}" for n in range(1, 10)), *(f"lpt{n}" for n in range(1, 10))})


def announce(op: str, project_id: str) -> None:
    events.collection("project", op, project_id)


def new_id() -> str:
    return "prj_" + uuid.uuid4().hex[:16]


def check_kind(kind) -> str:
    if kind not in KINDS:
        raise ApiError(400, "invalid_kind", f"kind must be one of {', '.join(KINDS)}.")
    return kind


def _tidy(raw) -> str:
    if not isinstance(raw, str):
        return ""
    return "".join(ch for ch in raw if ch >= " " and ch != "\x7f").strip()[:MAX_NAME].strip()


def clean_title(raw) -> str:
    title = _tidy(raw)
    if not title:
        raise ApiError(400, "invalid_name", "Give the project a name.")
    return title


def foreign_ref(doc) -> bool:
    queue = collections.deque([doc])
    while queue:
        node = queue.popleft()
        if isinstance(node, dict):
            if "$media" in node and not (isinstance(node["$media"], str) and ID_PATTERN.fullmatch(node["$media"])):
                return True
            queue.extend(node.values())
        elif isinstance(node, list):
            queue.extend(node)
    return False


def encode_doc(doc, *, checked: bool = False) -> str:
    if not isinstance(doc, dict):
        raise ApiError(400, "invalid_document", "A project document must be one JSON object.")
    if not checked and foreign_ref(doc):
        raise ApiError(400, "invalid_document", "A project document can refer to library files only by their ids.")
    try:
        text = json.dumps(doc, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
        size = len(text.encode("utf-8"))
    except (ValueError, TypeError, RecursionError):
        raise ApiError(400, "invalid_document", "A project document must be plain JSON: no NaN, no Infinity and nothing nested too deeply.") from None
    if size > MAX_DOC_BYTES:
        raise ApiError(413, "document_too_large", f"A project document can be up to {MAX_DOC_BYTES >> 20} MB. Reference large files from the library instead of embedding them.")
    return text


def _parse_doc(row) -> dict:
    try:
        doc = json.loads(row["doc"])
    except (TypeError, ValueError, RecursionError):
        doc = None
    if not isinstance(doc, dict):
        log.error("the document of project %s cannot be read", row["id"])
        raise ApiError(500, "project_damaged", f"The saved document of {row['name']} cannot be read.")
    return doc


def _query(where: str, params: tuple, *, doc: bool):
    columns = "p.id, p.kind, p.name, " + ("p.doc, " if doc else "") + "cv.id AS cover, p.file_path, p.created_at, p.updated_at, p.opened_at"
    return db.many(
        f"SELECT {columns} FROM projects p LEFT JOIN media cv ON cv.id = p.cover_media_id AND cv.deleted_at IS NULL "
        f"WHERE {where} ORDER BY COALESCE(p.opened_at, p.updated_at) DESC, p.updated_at DESC, p.created_at DESC, p.id DESC",
        params,
    )


def _row(project_id: str, *, doc: bool):
    rows = _query("p.id = ?", (project_id,), doc=doc)
    if not rows:
        raise ApiError(404, "project_not_found", "No project with that id.")
    return rows[0]


def to_project(row, *, with_doc: bool) -> dict:
    item = {"id": row["id"], "kind": row["kind"], "name": row["name"]}
    if with_doc:
        item["doc"] = _parse_doc(row)
    item.update({"coverId": row["cover"], "filePath": row["file_path"], "createdAt": row["created_at"], "updatedAt": row["updated_at"], "openedAt": row["opened_at"]})
    return item


def get(project_id: str) -> dict:
    return to_project(_row(project_id, doc=True), with_doc=True)


def get_summary(project_id: str) -> dict:
    return to_project(_row(project_id, doc=False), with_doc=False)


def list_projects(kind: str | None) -> list[dict]:
    rows = _query("1 = 1", (), doc=False) if kind is None else _query("p.kind = ?", (check_kind(kind),), doc=False)
    return [to_project(row, with_doc=False) for row in rows]


def using(ids: list[str]) -> list[str]:
    wanted = set(filter(_is_id, ids))
    names: dict[str, None] = {}
    for row in db.many("SELECT id, name FROM projects ORDER BY name") if wanted else []:
        held = db.one("SELECT doc FROM projects WHERE id = ?", (row["id"],))
        if held is not None and not wanted.isdisjoint(QUOTED_ID.findall(held["doc"])):
            names[row["name"]] = None
    return list(names)


def create(kind: str, name: str, doc: dict) -> dict:
    check_kind(kind)
    title = clean_title(name)
    text = encode_doc(doc)
    project_id = new_id()
    now = db.now_iso()
    db.run(
        "INSERT INTO projects (id, kind, name, doc, cover_media_id, file_path, created_at, updated_at, opened_at) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, ?)",
        (project_id, kind, title, text, now, now, now),
    )
    announce("added", project_id)
    return get(project_id)


def replace(project_id: str, name: str, doc: dict) -> dict:
    title = clean_title(name)
    text = encode_doc(doc)
    if not db.run("UPDATE projects SET name = ?, doc = ?, updated_at = ? WHERE id = ?", (title, text, db.now_iso(), project_id)):
        raise ApiError(404, "project_not_found", "No project with that id.")
    announce("changed", project_id)
    return get(project_id)


def update(project_id: str, changes: dict) -> dict:
    sets: list[str] = []
    params: list = []
    if "name" in changes:
        sets.append("name = ?")
        params.append(clean_title(changes["name"]))
    if "coverId" in changes:
        cover = changes["coverId"]
        if cover is not None and (not isinstance(cover, str) or media.live_row(cover) is None):
            raise ApiError(400, "media_not_found", "No library item with that id.")
        sets.append("cover_media_id = ?")
        params.append(cover)
    stamp = db.now_iso()
    if sets:
        sets.append("updated_at = ?")
        params.append(stamp)
    if changes.get("opened"):
        sets.append("opened_at = ?")
        params.append(stamp)
    if not sets:
        raise ApiError(400, "nothing_to_change", "Send a name, a coverId or opened.")
    before = db.one("SELECT cover_media_id FROM projects WHERE id = ?", (project_id,)) if "coverId" in changes else None
    params.append(project_id)
    if not db.run(f"UPDATE projects SET {', '.join(sets)} WHERE id = ?", tuple(params)):
        raise ApiError(404, "project_not_found", "No project with that id.")
    announce("changed", project_id)
    if before is not None and before["cover_media_id"] and before["cover_media_id"] != changes["coverId"]:
        media._drop_orphan_cover(before["cover_media_id"])
    return get(project_id)


def set_cover_upload(project_id: str, stream: BinaryIO) -> dict:
    row = _row(project_id, doc=False)
    data, ext = media.clean_cover(stream, MAX_COVER_BYTES)
    cover, _ = media.ingest(io.BytesIO(data), f"{_stem(row['name'])} cover.{ext}", hidden=True)
    before = db.one("SELECT cover_media_id FROM projects WHERE id = ?", (project_id,))
    if not db.run("UPDATE projects SET cover_media_id = ? WHERE id = ?", (cover["id"], project_id)):
        raise ApiError(404, "project_not_found", "No project with that id.")
    announce("changed", project_id)
    if before is not None and before["cover_media_id"] and before["cover_media_id"] != cover["id"]:
        media._drop_orphan_cover(before["cover_media_id"])
    return get(project_id)


def remove(project_id: str) -> None:
    before = db.one("SELECT cover_media_id FROM projects WHERE id = ?", (project_id,))
    if not db.run("DELETE FROM projects WHERE id = ?", (project_id,)):
        raise ApiError(404, "project_not_found", "No project with that id.")
    announce("removed", project_id)
    if before is not None and before["cover_media_id"]:
        media._drop_orphan_cover(before["cover_media_id"])


def _ref_nodes(doc) -> list[dict]:
    found: list[dict] = []
    queue = collections.deque([doc])
    while queue:
        node = queue.popleft()
        if isinstance(node, dict):
            ref = node.get("$media")
            if isinstance(ref, str) and ID_PATTERN.fullmatch(ref):
                found.append(node)
            queue.extend(node.values())
        elif isinstance(node, list):
            queue.extend(node)
    return found


def media_refs(doc) -> list[str]:
    return list(dict.fromkeys(node["$media"] for node in _ref_nodes(doc)))


PLAIN_KEYS = ("referenceImageId", "referenceId")
LINK_KEYS = ("referenceImageId", "referenceId", "sourceId")


def _is_id(value) -> bool:
    return isinstance(value, str) and ID_PATTERN.fullmatch(value) is not None


def _plain_slots(doc) -> list[tuple[object, object]]:
    slots: list[tuple[object, object]] = []
    if not isinstance(doc, dict):
        return slots
    objects = doc.get("objects")
    for obj in objects if isinstance(objects, list) else []:
        data = obj.get("data") if isinstance(obj, dict) else None
        if isinstance(data, dict):
            slots.extend((data, key) for key in PLAIN_KEYS if _is_id(data.get(key)))
    shots = doc.get("shots")
    if isinstance(shots, list):
        slots.extend((shots, at) for at, value in enumerate(shots) if _is_id(value))
    results = doc.get("results")
    for bundle in results if isinstance(results, list) else []:
        made = bundle.get("media") if isinstance(bundle, dict) else None
        if isinstance(made, list):
            slots.extend((made, at) for at, value in enumerate(made) if _is_id(value))
    return slots


def plain_refs(doc) -> list[str]:
    return list(dict.fromkeys(holder[key] for holder, key in _plain_slots(doc)))


def _links_of(info) -> list[str]:
    if not isinstance(info, dict):
        return []
    return [info[key] for key in LINK_KEYS if _is_id(info.get(key))]


def _relink(info, remap: dict[str, str]):
    if not isinstance(info, dict) or not remap:
        return info
    return {key: (remap.get(value, value) if key in LINK_KEYS and _is_id(value) else value) for key, value in info.items()}


def _plural(count: int, noun: str) -> str:
    return f"{count} {noun}" if count == 1 else f"{count} {noun}s"


def _stem(title: str) -> str:
    text = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f]', "_", title).strip(". ")[:100].strip(". ")
    if not text:
        return "project"
    return text + "_" if text.split(".")[0].lower() in RESERVED else text


def _write_archive(partial: Path, manifest: dict, doc_text: str, rows: list) -> None:
    moment = time.localtime()[:6]

    def entry(name: str, size: int, method: int) -> zipfile.ZipInfo:
        info = zipfile.ZipInfo(name, moment)
        info.compress_type = method
        info.external_attr = 0o100644 << 16
        info.file_size = size
        return info

    with zipfile.ZipFile(partial, "w", allowZip64=True) as archive:
        for name, text in (("manifest.json", json.dumps(manifest, indent=2, ensure_ascii=False)), ("project.json", doc_text)):
            data = text.encode("utf-8")
            archive.writestr(entry(name, len(data), zipfile.ZIP_DEFLATED), data)
        for row in rows:
            source = media.file_path(row)
            with open(source, "rb") as src, archive.open(entry(f"media/{row['id']}.{row['ext']}", source.stat().st_size, zipfile.ZIP_STORED), "w") as dst:
                shutil.copyfileobj(src, dst, media.CHUNK)


def _exists(final: Path) -> ApiError:
    return ApiError(409, "file_exists", f"A file named {final.name} already exists there.")


def _publish_unique(partial: Path, folder: Path, stem: str) -> Path:
    for number in range(MAX_SUFFIX + 1):
        final = folder / (f"{stem}{EXTENSION}" if number == 0 else f"{stem} ({number}){EXTENSION}")
        try:
            os.link(partial, final)
            return final
        except FileExistsError:
            continue
        except OSError:
            try:
                os.close(os.open(final, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o666))
            except FileExistsError:
                continue
            os.replace(partial, final)
            return final
    raise ApiError(500, "export_failed", "Too many files with that name already exist in the folder.")


def _publish_exact(partial: Path, final: Path, overwrite: bool) -> Path:
    if overwrite:
        os.replace(partial, final)
        return final
    try:
        os.link(partial, final)
    except FileExistsError:
        raise _exists(final) from None
    except OSError:
        try:
            os.close(os.open(final, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o666))
        except FileExistsError:
            raise _exists(final) from None
        os.replace(partial, final)
    return final


def _export_target(raw: str, overwrite: bool) -> Path:
    text = raw.strip()
    if not text or text.endswith(("/", "\\")):
        raise ApiError(400, "invalid_export_path", "The save location needs a file name.")
    if not text.lower().endswith(EXTENSION):
        text += EXTENSION
    final = media._exact_target(text)
    media._guard_exact(final)
    if not overwrite and (final.exists() or final.is_symlink()):
        raise _exists(final)
    return final


def _index_entry(row, budget: list[int]) -> dict:
    entry = {"id": row["id"], "name": row["name"], "source": row["source"]}
    if row["prompt"]:
        entry["prompt"] = row["prompt"][:MAX_PROMPT]
    if row["hidden"]:
        entry["hidden"] = True
    if row["role"]:
        entry["role"] = row["role"]
    info = media._meta_of(row["meta"])
    size = len(row["meta"].encode("utf-8")) if info else 0
    if info and size <= budget[0]:
        budget[0] -= size
        entry["meta"] = info
    return entry


def _preview_bytes(cover_id) -> bytes | None:
    found = media.live_row(cover_id) if cover_id else None
    if found is None or found["kind"] not in ("image", "video"):
        return None
    source = media.file_path(found)
    if found["kind"] == "video":
        raw = thumbs.poster(source, found["duration_sec"], PREVIEW_EDGE)
        if raw is None:
            return None
        source = io.BytesIO(raw)
    Image.MAX_IMAGE_PIXELS = 400_000_000
    with Image.open(source) as opened:
        opened.load()
        orientation = opened.getexif().get(0x0112)
        upright = ImageOps.exif_transpose(opened) if orientation and orientation != 1 else opened
        flat = thumbs._flatten(upright)
        edge = PREVIEW_EDGE
        while edge >= PREVIEW_MIN_EDGE:
            sized = flat.copy()
            sized.thumbnail((edge, edge), Image.Resampling.LANCZOS)
            out = io.BytesIO()
            sized.save(out, "WEBP", quality=80, method=4)
            if out.tell() <= PREVIEW_MAX_BYTES:
                return out.getvalue()
            edge = int(edge * 0.8)
    return None


def _write_preview(final: Path, cover_id) -> None:
    preview = final.with_name(final.name + PREVIEW_SUFFIX)
    partial = final.parent / f".{uuid.uuid4().hex}.part"
    try:
        data = _preview_bytes(cover_id)
        if data is None:
            preview.unlink(missing_ok=True)
            return
        partial.write_bytes(data)
        os.replace(partial, preview)
    except Exception as exc:
        log.warning("no preview was written for %s (%s)", final.name, exc)
    finally:
        partial.unlink(missing_ok=True)


def _default_export_dir(saved: str | None) -> Path:
    if saved:
        parent = Path(saved).parent
        if parent.is_dir() and os.access(parent, os.W_OK):
            return parent
    return config.subdir("projects")


AUTOSAVE_KINDS = ("scene", "canvas", "board", "edit")


def _autosave_file(kind: str) -> Path:
    if kind not in AUTOSAVE_KINDS:
        raise ApiError(400, "invalid_kind", f"Autosave keeps {', '.join(AUTOSAVE_KINDS)} projects only.")
    return config.subdir("autosave") / f"{kind}.json"


def autosave_put(kind: str, name: str, project_id: str | None, doc) -> dict:
    final = _autosave_file(kind)
    entry = {"kind": kind, "name": (name or "").strip()[:MAX_NAME], "projectId": project_id, "savedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    text = '{"entry":' + json.dumps(entry, ensure_ascii=False) + ',"doc":' + encode_doc(doc) + "}"
    partial = final.with_name(f".{uuid.uuid4().hex}.part")
    try:
        partial.write_text(text, encoding="utf-8")
        os.replace(partial, final)
    except OSError as exc:
        raise ApiError(500, "autosave_failed", f"Could not write the autosave: {exc.strerror or 'disk error'}.") from None
    finally:
        partial.unlink(missing_ok=True)
    return entry


HELD_PATTERN = re.compile(rf"({'|'.join(AUTOSAVE_KINDS)})-held-([1-9][0-9]{{0,8}})")


def _held_files(kind: str) -> list[tuple[int, Path]]:
    found = []
    for path in config.subdir("autosave").glob(f"{kind}-held-*.json"):
        name = HELD_PATTERN.fullmatch(path.stem)
        if name is not None:
            found.append((int(name.group(2)), path))
    return sorted(found, reverse=True)


def autosave_list() -> dict:
    found = []
    for kind in AUTOSAVE_KINDS:
        for path in (_autosave_file(kind), *(path for _, path in _held_files(kind))):
            try:
                held = json.loads(path.read_text(encoding="utf-8"))
            except FileNotFoundError:
                continue
            except (OSError, ValueError):
                path.unlink(missing_ok=True)
                continue
            if isinstance(held, dict) and isinstance(held.get("entry"), dict) and isinstance(held.get("doc"), dict):
                found.append({**held["entry"], "id": path.stem, "kind": kind, "doc": held["doc"]})
    return {"autosaves": found}


def autosave_hold() -> dict:
    for kind in AUTOSAVE_KINDS:
        live = _autosave_file(kind)
        if not live.is_file():
            continue
        last = next((number for number, _ in _held_files(kind)), 0)
        try:
            os.replace(live, live.with_name(f"{kind}-held-{last + 1}.json"))
        except OSError as exc:
            log.warning("the %s autosave could not be set aside (%s)", kind, exc)
    return autosave_list()


def autosave_drop(name: str) -> dict:
    path = config.subdir("autosave") / f"{name}.json" if HELD_PATTERN.fullmatch(name) else _autosave_file(name)
    path.unlink(missing_ok=True)
    return {"deleted": True}


def export(project_id: str, path: str | None, overwrite: bool = False, remember: bool = True) -> dict:
    row = _row(project_id, doc=True)
    parsed = _parse_doc(row)
    refs = media_refs(parsed)
    wanted = list(refs)
    if row["cover"] and row["cover"] not in refs:
        wanted.append(row["cover"])
    extra = plain_refs(parsed)
    for media_id in refs:
        held = media.live_row(media_id)
        if held is not None:
            extra.extend(_links_of(media._meta_of(held["meta"])))
    wanted.extend(media_id for media_id in dict.fromkeys(extra) if media_id not in wanted)
    rows, missing = [], []
    for media_id in wanted:
        found = media.live_row(media_id)
        if found is not None and media.file_path(found).is_file():
            rows.append(found)
        elif media_id in refs:
            missing.append(media_id)
    budget = [MANIFEST_META_BUDGET]
    manifest = {
        "format": FORMAT,
        "version": FORMAT_VERSION,
        "app": config.APP_NAME,
        "appVersion": config.VERSION,
        "kind": row["kind"],
        "name": row["name"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "coverId": row["cover"] if any(item["id"] == row["cover"] for item in rows) else None,
        "media": [_index_entry(item, budget) for item in rows],
    }
    own = bool(path and overwrite and row["file_path"] and path.strip() == row["file_path"])
    target = None if path is None else Path(row["file_path"]) if own else _export_target(path, overwrite)
    folder = _default_export_dir(row["file_path"]) if target is None else target.parent
    partial = folder / f".{uuid.uuid4().hex}.part"
    try:
        _write_archive(partial, manifest, row["doc"], rows)
        final = _publish_unique(partial, folder, _stem(row["name"])) if target is None else _publish_exact(partial, target, overwrite)
    except OSError as exc:
        raise ApiError(500, "export_failed", f"Could not write the project file: {exc.strerror or 'disk error'}.") from None
    finally:
        partial.unlink(missing_ok=True)
    _write_preview(final, manifest["coverId"])
    if remember:
        db.run("UPDATE projects SET file_path = ? WHERE id = ?", (str(final), project_id))
        announce("changed", project_id)
    if missing:
        events.warn(f"{row['name']} was exported without {_plural(len(missing), 'file')} that {'is' if len(missing) == 1 else 'are'} missing from the library.")
    return {"path": str(final), "media": len(rows), "missing": missing}


def _shown(raw: str) -> str:
    text = "".join(ch if ch >= " " and ch != "\x7f" else "?" for ch in raw).replace('"', "'")
    return f'"{text}"' if len(text) <= 60 else f'"{text[:57]}..."'


def _unsafe(why: str) -> ApiError:
    return ApiError(400, "unsafe_project_file", f"formcraft refused this project file because {why}. Only files saved by formcraft can be opened.")


def _invalid(why: str) -> ApiError:
    return ApiError(400, "invalid_project_file", f"This project file cannot be opened: {why}.")


def _too_large(why: str) -> ApiError:
    return ApiError(413, "project_too_large", f"This project file was refused because {why}.")


def _damaged(what: str) -> ApiError:
    return ApiError(400, "project_file_damaged", f"This project file is damaged: {what} could not be read.")


def _check_entry(info: zipfile.ZipInfo) -> None:
    raw = info.orig_filename
    if not raw or any(ch < " " or ch == "\x7f" for ch in raw):
        raise _unsafe("an entry has an empty or unprintable name")
    shown = _shown(raw)
    unified = raw.replace("\\", "/")
    if unified.startswith("/") or DRIVE_PATTERN.match(unified):
        raise _unsafe(f"{shown} is an absolute path")
    if any(part in (".", "..") for part in unified.split("/")):
        raise _unsafe(f"{shown} points outside the project")
    kind = stat.S_IFMT((info.external_attr >> 16) & 0xFFFF)
    if kind == stat.S_IFLNK:
        raise _unsafe(f"{shown} is a link")
    if kind not in (0, stat.S_IFREG, stat.S_IFDIR):
        raise _unsafe(f"{shown} is not a plain file")
    if info.flag_bits & 0x1:
        raise _unsafe(f"{shown} is encrypted")
    if info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
        raise _unsafe(f"{shown} uses a compression method formcraft does not read")


def _entries(zf: zipfile.ZipFile) -> list[zipfile.ZipInfo]:
    infos = zf.infolist()
    if len(infos) > MAX_ENTRIES:
        raise _too_large(f"it holds {len(infos)} entries and formcraft opens at most {MAX_ENTRIES}")
    seen: set[str] = set()
    total = 0
    for info in infos:
        _check_entry(info)
        if info.orig_filename in seen:
            raise _unsafe(f"{_shown(info.orig_filename)} appears more than once")
        seen.add(info.orig_filename)
        total += info.file_size
    if total > MAX_TOTAL_BYTES:
        raise _too_large(f"it would expand to more than {MAX_TOTAL_BYTES >> 30} GB")
    return infos


def _members(infos: list[zipfile.ZipInfo]) -> dict[str, zipfile.ZipInfo]:
    members: dict[str, zipfile.ZipInfo] = {}
    for info in infos:
        name = info.orig_filename
        if name in ("manifest.json", "project.json", "media/"):
            continue
        found = MEMBER_PATTERN.fullmatch(name)
        if found is None:
            raise _invalid(f"it contains an unexpected entry, {_shown(name)}")
        if info.file_size > media.MAX_BYTES:
            raise _too_large(f"{_shown(name)} is larger than the {media.MAX_BYTES >> 30} GB limit for one file")
        if info.file_size > RATIO_FLOOR and info.file_size > info.compress_size * MAX_RATIO:
            raise _too_large(f"{_shown(name)} is compressed far beyond anything formcraft writes")
        members[found.group(1)] = info
    return members


def _no_constant(name: str):
    raise ValueError(f"{name} is not allowed in JSON")


def _json_member(zf: zipfile.ZipFile, info: zipfile.ZipInfo, limit: int, label: str):
    if info.file_size > limit:
        raise _too_large(f"{label} is larger than {limit >> 20} MB")
    try:
        data = zf.read(info)
    except UNREADABLE:
        raise _damaged(label) from None
    try:
        return json.loads(data.decode("utf-8"), parse_constant=_no_constant)
    except (ValueError, RecursionError):
        raise _invalid(f"{label} is not valid JSON") from None


def _check_manifest(data) -> dict:
    if not isinstance(data, dict) or data.get("format") != FORMAT:
        raise ApiError(400, "not_a_project_file", "This is not a formcraft project file: its manifest does not say format fcrft.")
    version = data.get("version")
    if type(version) is not int or version < 1:
        raise ApiError(400, "not_a_project_file", "This is not a formcraft project file: its manifest has no valid version.")
    if version > FORMAT_VERSION:
        raise ApiError(400, "project_version_newer", f"This project file was saved by a newer formcraft (file version {version}). Update formcraft to open it.")
    kind = data.get("kind")
    if not isinstance(kind, str):
        raise ApiError(400, "not_a_project_file", "This is not a formcraft project file: its manifest has no project kind.")
    if kind not in KINDS:
        raise ApiError(400, "unsupported_project_kind", "This file holds an unknown project kind, which this version of formcraft cannot open.")
    return data


def _index(manifest: dict) -> dict[str, dict]:
    found: dict[str, dict] = {}
    entries = manifest.get("media")
    if not isinstance(entries, list):
        return found
    for entry in entries[:MAX_ENTRIES]:
        if not isinstance(entry, dict) or not isinstance(entry.get("id"), str) or not ID_PATTERN.fullmatch(entry["id"]):
            continue
        prompt = entry.get("prompt")
        found[entry["id"]] = {
            "name": entry.get("name") if isinstance(entry.get("name"), str) else None,
            "source": entry["source"] if entry.get("source") in SOURCES else "import",
            "prompt": prompt[:MAX_PROMPT] if isinstance(prompt, str) and prompt else None,
            "hidden": entry.get("hidden") is True,
            "role": entry.get("role") if entry.get("role") in media.ROLES else None,
            "info": entry.get("meta") if isinstance(entry.get("meta"), dict) else None,
        }
    return found


def _member_name(raw, media_id: str, ext: str) -> str:
    base = media.clean_name(raw) if isinstance(raw, str) and raw.strip() else media_id
    if base.lower().endswith("." + ext):
        return base
    stem, dot, _ = base.rpartition(".")
    return f"{(stem if dot and stem else base)[: media.MAX_NAME - len(ext) - 1]}.{ext}"


def _stamp(raw, fallback: str) -> str:
    try:
        db.parse_iso(raw)
    except (TypeError, ValueError):
        return fallback
    return raw


def _bring_in(zf: zipfile.ZipFile, info: zipfile.ZipInfo, meta: dict, media_id: str, later: list | None = None) -> str:
    ext = MEMBER_PATTERN.fullmatch(info.orig_filename).group(2)
    name = _member_name(meta.get("name"), media_id, ext)
    try:
        with zf.open(info) as stream:
            item, created = media.ingest(stream, name, source=meta.get("source", "import"), prompt=meta.get("prompt"), hidden=meta.get("hidden", False))
    except UNREADABLE:
        raise _damaged(_shown(name)) from None
    except ApiError as err:
        raise ApiError(err.status, err.code, f"{_shown(name)} in the project file: {err.message}") from None
    if created and later is not None:
        later.append((item["id"], meta.get("role"), meta.get("info")))
    elif created:
        media.restore_info(item["id"], meta.get("role"), meta.get("info"))
    return item["id"]


def _import_archive(zf: zipfile.ZipFile, origin: str | None, fallback: str) -> dict:
    infos = _entries(zf)
    by_name = {info.orig_filename: info for info in infos}
    manifest_info = by_name.get("manifest.json")
    if manifest_info is None:
        raise ApiError(400, "not_a_project_file", "This is not a formcraft project file: it has no manifest.json.")
    manifest = _check_manifest(_json_member(zf, manifest_info, MAX_MANIFEST_BYTES, "the manifest"))
    doc_info = by_name.get("project.json")
    if doc_info is None:
        raise _invalid("it has no project.json")
    members = _members(infos)
    doc = _json_member(zf, doc_info, MAX_DOC_BYTES, "the project document")
    if not isinstance(doc, dict):
        raise _invalid("the project document must be one JSON object")
    if foreign_ref(doc):
        raise _invalid("the project document refers to a library file by something that is not a file id")
    index = _index(manifest)
    cover = manifest.get("coverId")
    cover = cover if isinstance(cover, str) and ID_PATTERN.fullmatch(cover) else None
    refs = media_refs(doc)
    wanted = list(refs)
    if cover and cover not in refs:
        wanted.append(cover)
    remap: dict[str, str] = {}
    missing = 0
    later: list = []
    extra = plain_refs(doc)
    for media_id in refs:
        extra.extend(_links_of(index.get(media_id, {}).get("info")))
    wanted.extend(media_id for media_id in dict.fromkeys(extra) if media_id not in wanted)
    for media_id in wanted:
        present = media.live_row(media_id)
        if present is not None and media.file_path(present).is_file():
            continue
        info = members.get(media_id)
        if info is None:
            missing += media_id in refs
            continue
        actual = _bring_in(zf, info, index.get(media_id, {}), media_id, later)
        if actual != media_id:
            remap[media_id] = actual
    for actual, role, info in later:
        media.restore_info(actual, role, _relink(info, remap))
    if remap:
        for node in _ref_nodes(doc):
            node["$media"] = remap.get(node["$media"], node["$media"])
        for holder, key in _plain_slots(doc):
            holder[key] = remap.get(holder[key], holder[key])
    cover = remap.get(cover, cover) if cover else None
    if cover and media.live_row(cover) is None:
        cover = None
    original = _tidy(manifest.get("name")) or _tidy(fallback) or "Imported project"
    title = _free_title(original)
    text = encode_doc(doc, checked=True)
    project_id = new_id()
    now = db.now_iso()
    db.run(
        "INSERT INTO projects (id, kind, name, doc, cover_media_id, file_path, created_at, updated_at, opened_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (project_id, manifest["kind"], title, text, cover, origin, _stamp(manifest.get("createdAt"), now), _stamp(manifest.get("updatedAt"), now), now),
    )
    announce("added", project_id)
    if missing:
        events.warn(f"{title} refers to {_plural(missing, 'file')} that {'is' if missing == 1 else 'are'} neither in the project file nor in the library.")
    return {**get(project_id), "copyOf": original if title != original else None}


def _free_title(title: str) -> str:
    taken = {row["name"].casefold() for row in db.many("SELECT name FROM projects")}
    if title.casefold() not in taken:
        return title
    base = re.sub(r" \(\d+\)$", "", title)
    for number in range(2, MAX_SUFFIX + 1):
        tail = f" ({number})"
        candidate = base[: MAX_NAME - len(tail)].rstrip() + tail
        if candidate.casefold() not in taken:
            return candidate
    return title


def _peek_directory(stream: BinaryIO, size: int) -> None:
    window = min(size, 65557)
    stream.seek(size - window)
    tail = stream.read(window)
    stream.seek(0)
    at = tail.rfind(b"PK\x05\x06")
    if at < 0 or len(tail) - at < 22:
        return
    count = struct.unpack_from("<H", tail, at + 10)[0]
    length = struct.unpack_from("<I", tail, at + 12)[0]
    if count > MAX_ENTRIES or length > MAX_DIRECTORY_BYTES:
        raise _too_large(f"it lists more than the {MAX_ENTRIES} entries formcraft opens")


def import_stream(stream: BinaryIO, *, origin: str | None, fallback: str) -> dict:
    stream.seek(0, os.SEEK_END)
    size = stream.tell()
    stream.seek(0)
    if size > MAX_TOTAL_BYTES + (64 << 20):
        raise _too_large(f"it is larger than {MAX_TOTAL_BYTES >> 30} GB")
    _peek_directory(stream, size)
    try:
        archive = zipfile.ZipFile(stream)
    except (zipfile.BadZipFile, EOFError, struct.error, ValueError, OverflowError):
        raise ApiError(400, "not_a_project_file", "This is not a formcraft project file: it is not a zip archive.") from None
    with archive:
        return _import_archive(archive, origin, fallback)


def import_path(path: str) -> dict:
    target = Path(path).expanduser()
    if not target.is_absolute():
        raise ApiError(400, "path_not_absolute", f"{media.clean_name(str(path))} needs a full path.")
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
        return import_stream(stream, origin=str(target), fallback=target.stem)


def import_upload(stream: BinaryIO, filename: str | None) -> dict:
    return import_stream(stream, origin=None, fallback=Path(media.clean_name(filename)).stem)

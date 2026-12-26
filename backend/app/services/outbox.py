from __future__ import annotations

import shutil
import uuid
from pathlib import Path

from app.core import config
from app.core.errors import ApiError
from app.services import media, mediatypes, naming, projects

NAME = "Outbox"
MAX_BYTES = media.MAX_BYTES
STEM_BYTES = 180


def root() -> Path:
    return config.data_dir() / NAME


def sweep() -> None:
    shutil.rmtree(root(), ignore_errors=True)


def safe_stem(text: str, fallback: str) -> str:
    stem = naming.clean(text.encode("utf-8", "ignore").decode("utf-8")).encode("utf-8")[:STEM_BYTES].decode("utf-8", "ignore").strip(" .")
    return naming.defang(stem) or fallback


def safe_name(text: str) -> str:
    stem, dot, ext = text.strip().rpartition(".")
    if not dot or not ext.isascii() or not ext.isalnum() or len(ext) > 12:
        stem, ext = text, "bin"
    if ext.lower() in mediatypes.UNSAFE_EXTENSIONS:
        raise ApiError(400, "unsafe_file_type", f"formcraft will not save .{ext.lower()} files.")
    return f"{safe_stem(stem, 'formcraft')}.{ext}"


def _fresh() -> Path:
    folder = root() / uuid.uuid4().hex
    try:
        folder.mkdir(parents=True)
    except OSError as exc:
        raise failed(exc) from None
    return folder


def failed(exc: OSError) -> ApiError:
    return ApiError(500, "outbox_failed", f"Could not save the file: {exc.strerror or 'disk error'}.")


def place(name: str) -> Path:
    given = safe_name(name)
    return _fresh() / given


def drop(raw: str) -> None:
    base = root().resolve()
    given = Path(raw).resolve()
    if base in given.parents:
        shutil.rmtree(base / given.relative_to(base).parts[0], ignore_errors=True)


def pack_media(ids: list[str], folder: str, project: str | None, name: str | None) -> dict:
    held = _fresh()
    many = len(ids) > 1
    target = held / safe_stem(folder, "FormCraft") if many else held
    saved: list[Path] = []
    lost: list[dict] = []
    for index, media_id in enumerate(ids, 1):
        try:
            saved.append(media.download(media_id, str(target), index, len(ids), project=project, stem=None if many else name))
        except ApiError as err:
            if not many:
                drop(str(target / "_"))
                raise
            lost.append({"id": media_id, "message": err.message})
    if not saved:
        drop(str(target))
        return {"path": "", "name": "", "mime": "", "failed": lost}
    if many:
        return {"path": str(target), "name": target.name, "mime": "", "failed": lost}
    row = media.live_row(ids[0])
    return {"path": str(saved[0]), "name": saved[0].name, "mime": row["mime"] if row else "application/octet-stream", "failed": lost}


def pack_project(project_id: str, name: str) -> dict:
    path = place(f"{name}{projects.EXTENSION}")
    try:
        projects.export(project_id, str(path), remember=False)
    except ApiError:
        drop(str(path))
        raise
    return {"path": str(path), "name": path.name, "mime": "application/octet-stream"}

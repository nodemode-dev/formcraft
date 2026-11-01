from __future__ import annotations

import asyncio
import hashlib
import io
import logging
import os
import uuid
from pathlib import Path

from PIL import Image, ImageOps

from app.core import config, db
from app.core.errors import ApiError
from app.services import events, jobs, media, thumbs

log = logging.getLogger("formcraft.characters")

AVATAR_SIZE = 512
AVATAR_QUALITY = 85
HEAD_BIAS = 0.2
MAX_NAME = 80
MAX_DESCRIPTION = 1000
JOB_TIMEOUT_SEC = 300
FAILED_JOBS = frozenset({"failed", "cancelled", "timed_out"})


def avatars_dir() -> Path:
    return config.subdir("avatars")


def avatar_path(character_id: str) -> Path:
    return avatars_dir() / f"{character_id}.webp"


def image_id(character_id: str) -> str:
    return hashlib.sha256(f"character-image:{character_id}".encode()).hexdigest()[:32]


def character_row(character_id: str):
    row = db.one("SELECT * FROM characters WHERE id = ?", (character_id,))
    if row is None:
        raise ApiError(404, "character_not_found", "No character with that id.")
    return row


def _settled(row):
    if row["status"] != "processing":
        return row
    job = jobs.get(row["job_id"]) if row["job_id"] else None
    if job is not None and job["status"] not in FAILED_JOBS:
        return row
    db.run("UPDATE characters SET status = 'failed', updated_at = ? WHERE id = ? AND status = 'processing'", (db.now_iso(), row["id"]))
    return db.one("SELECT * FROM characters WHERE id = ?", (row["id"],)) or row


def to_character(row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "description": row["description"],
        "imageId": row["image_media_id"],
        "status": row["status"],
        "jobId": row["job_id"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def list_characters() -> list[dict]:
    return [to_character(_settled(row)) for row in db.many("SELECT * FROM characters ORDER BY created_at DESC, rowid DESC")]


def get(character_id: str) -> dict:
    return to_character(_settled(character_row(character_id)))


def _name(raw: str) -> str:
    name = " ".join(raw.split())
    if not name:
        raise ApiError(400, "invalid_name", "A character needs a name.")
    if len(name) > MAX_NAME:
        raise ApiError(400, "invalid_name", f"Character names can be up to {MAX_NAME} characters.")
    return name


def _description(raw: str | None) -> str:
    text = (raw or "").strip()
    if len(text) > MAX_DESCRIPTION:
        raise ApiError(400, "invalid_description", f"A description can be up to {MAX_DESCRIPTION} characters.")
    return text


def create(name: str, description: str | None, media_id: str) -> dict:
    clean, text = _name(name), _description(description)
    source = media.live_row(media_id)
    if source is None:
        raise ApiError(404, "media_not_found", "No library item with that id.")
    if source["kind"] != "image":
        raise ApiError(400, "media_not_image", "A character needs an image.")
    character_id, now = "chr_" + uuid.uuid4().hex[:16], db.now_iso()
    held = media.copy_hidden(source, image_id(character_id))
    try:
        job = jobs.create(
            kind="character", title=f"Prepare character {clean}", provider=None, model=None, subscriber_id=None,
            payload={"characterId": character_id}, timeout_sec=JOB_TIMEOUT_SEC,
        )
        db.run(
            "INSERT INTO characters (id, name, description, image_media_id, status, job_id, created_at, updated_at) VALUES (?, ?, ?, ?, 'processing', ?, ?, ?)",
            (character_id, clean, text, held["id"], job["id"], now, now),
        )
    except Exception:
        media.discard(held["id"])
        raise
    events.collection("character", "added", character_id)
    return to_character(character_row(character_id))


def update(character_id: str, fields: dict) -> dict:
    row = character_row(character_id)
    sets: dict[str, object] = {}
    if "name" in fields:
        sets["name"] = _name(fields["name"])
    if "description" in fields:
        sets["description"] = _description(fields["description"])
    sets = {column: value for column, value in sets.items() if row[column] != value}
    if sets:
        sets["updated_at"] = db.now_iso()
        db.run(f"UPDATE characters SET {', '.join(f'{column} = ?' for column in sets)} WHERE id = ?", (*sets.values(), character_id))
        events.collection("character", "changed", character_id)
    return get(character_id)


def delete(character_id: str) -> None:
    row = character_row(character_id)
    db.run("DELETE FROM characters WHERE id = ?", (character_id,))
    avatar_path(character_id).unlink(missing_ok=True)
    if row["image_media_id"] == image_id(character_id):
        media.discard(row["image_media_id"])
    events.collection("character", "removed", character_id)


def full_image(character_id: str) -> tuple[Path, str]:
    row = character_row(character_id)
    found = db.one("SELECT * FROM media WHERE id = ?", (row["image_media_id"],))
    path = media.file_path(found) if found is not None else None
    if found is None or path is None or not path.is_file():
        raise ApiError(404, "file_missing", "The image for this character is no longer in the library.")
    return path, found["mime"]


def _flat(image: Image.Image) -> Image.Image:
    if image.mode in ("I;16", "I;16L", "I;16B", "I"):
        return image.point(lambda value: value * (1 / 256)).convert("L").convert("RGB")
    return image.convert("RGBA" if image.mode in ("RGBA", "LA", "PA") or "transparency" in image.info else "RGB")


def crop_avatar(path: Path) -> bytes:
    Image.MAX_IMAGE_PIXELS = 400_000_000
    with Image.open(path) as image:
        if image.format == "JPEG":
            image.draft("RGB", (AVATAR_SIZE * 2, AVATAR_SIZE * 2))
        upright = ImageOps.exif_transpose(image)
        width, height = upright.size
        side = min(width, height)
        left = (width - side) // 2
        top = int((height - side) * HEAD_BIAS) if height > width else 0
        square = _flat(upright.crop((left, top, left + side, top + side))).resize((AVATAR_SIZE, AVATAR_SIZE), Image.Resampling.LANCZOS)
        out = io.BytesIO()
        square.save(out, "WEBP", quality=AVATAR_QUALITY, method=4)
        return out.getvalue()


def _write_avatar(character_id: str, data: bytes) -> None:
    target = avatar_path(character_id)
    partial = target.with_name(f".{target.name}.{uuid.uuid4().hex}.tmp")
    try:
        partial.write_bytes(data)
        os.replace(partial, target)
    finally:
        partial.unlink(missing_ok=True)


def build_avatar(character_id: str) -> bool:
    row = db.one("SELECT * FROM characters WHERE id = ?", (character_id,))
    if row is None:
        return False
    source = media.live_row(row["image_media_id"])
    if source is None or source["kind"] != "image":
        raise jobs.JobError("invalid_input", "The character's image is no longer in the library.")
    try:
        data = crop_avatar(media.file_path(source))
    except Exception:
        raise jobs.JobError("invalid_input", "formcraft could not read the character's image.") from None
    try:
        _write_avatar(character_id, data)
    except OSError as err:
        raise jobs.JobError("internal", f"The avatar could not be saved: {err.strerror or 'disk error'}.") from None
    changed = db.run("UPDATE characters SET status = 'ready', updated_at = ? WHERE id = ?", (db.now_iso(), character_id))
    if not changed:
        avatar_path(character_id).unlink(missing_ok=True)
        return False
    events.collection("character", "changed", character_id)
    return True


def _fail(character_id: str) -> None:
    changed = db.run("UPDATE characters SET status = 'failed', updated_at = ? WHERE id = ? AND status = 'processing'", (db.now_iso(), character_id))
    if changed:
        events.collection("character", "changed", character_id)


def avatar(character_id: str) -> tuple[Path | bytes, bool]:
    row = _settled(character_row(character_id))
    path = avatar_path(character_id)
    if row["status"] == "ready":
        if not path.is_file():
            try:
                build_avatar(character_id)
            except Exception as exc:
                log.warning("avatar for %s could not be rebuilt (%s); a placeholder is shown", character_id, exc)
        if path.is_file():
            return path, True
    return thumbs.placeholder("image", 256), False


class CharacterRunner(jobs.Runner):
    kind = "character"
    resumable = True
    auto_download = False

    def validate(self, payload: dict) -> None:
        if not isinstance(payload.get("characterId"), str) or not payload["characterId"].strip():
            raise jobs.JobError("invalid_input", "payload.characterId is required.")

    async def run(self, ctx: jobs.JobContext) -> None:
        character_id = ctx.payload["characterId"]
        ctx.progress(0.1)
        try:
            await asyncio.to_thread(build_avatar, character_id)
        except BaseException as exc:
            if not (isinstance(exc, asyncio.CancelledError) and jobs.manager._stopping):
                _fail(character_id)
            raise
        ctx.progress(1.0)


def register_all() -> None:
    jobs.register(CharacterRunner())

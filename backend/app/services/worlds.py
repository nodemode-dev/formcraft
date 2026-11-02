from __future__ import annotations

import asyncio
import json
import logging
import math
import re
import sqlite3
import threading
import uuid
from pathlib import Path
from urllib.parse import urlsplit

from app import providers
from app.core import db
from app.core.errors import ApiError
from app.providers.base import ProviderError
from app.services import events, jobs, media

log = logging.getLogger("formcraft.worlds")

IDENT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.\-]{0,127}$")
SPLAT_SIZES = (("full_res", "full"), ("500k", "500k"), ("100k", "100k"))
ASSETS = {
    "full": ("spz", "splat", ""),
    "500k": ("spz", "splat", "500k"),
    "100k": ("spz", "splat", "100k"),
    "collider": ("glb", "model", "collider"),
    "pano": ("png", "image", "panorama"),
    "thumb": ("png", "image", "thumbnail"),
}
ORDER = ("500k", "100k", "collider", "pano", "thumb", "full")
URL_EXT = {"spz": ("spz",), "glb": ("glb",), "png": ("png", "jpg", "jpeg", "webp")}
TRANSIENT = frozenset({"network", "unavailable", "rate_limited", "timeout"})
DOWNLOAD_TIMEOUT = 900
DOWNLOAD_TRIES = 3
RETRY_DELAYS = (1.0, 3.0, 8.0)
FETCH_TIMEOUT = 60
CAPTION_CHARS = 4000
COMPLETE_TIMEOUT_SEC = 3600
KIND = "world.complete"


def _dict(value) -> dict:
    return value if isinstance(value, dict) else {}


def _url(value) -> str | None:
    return value if isinstance(value, str) and value.startswith(("https://", "http://")) and len(value) <= 4096 else None


def _number(value, positive: bool = False) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        return None
    return float(value) if (value > 0 or not positive) else None


def describe(world) -> dict:
    world = _dict(world)
    assets = _dict(world.get("assets"))
    splats = _dict(assets.get("splats"))
    spz = _dict(splats.get("spz_urls"))
    semantics = _dict(splats.get("semantics_metadata"))
    urls: dict[str, str] = {}
    for source, key in SPLAT_SIZES:
        found = _url(spz.get(source))
        if found:
            urls[key] = found
    borrowed = world.get("_primaryFrom")
    if borrowed in urls:
        urls.pop("full", None)
        chosen = borrowed
    else:
        chosen = "full" if "full" in urls else next(iter(urls), None)
    for key, found in (
        ("collider", _url(_dict(assets.get("mesh")).get("collider_mesh_url"))),
        ("pano", _url(_dict(assets.get("imagery")).get("pano_url"))),
        ("thumb", _url(assets.get("thumbnail_url"))),
    ):
        if found:
            urls[key] = found
    caption = assets.get("caption")
    wid = world.get("world_id")
    cost = _dict(_dict(world.get("_operation")).get("cost"))
    credits = _number(cost.get("total_credits"))
    return {
        "worldId": wid if isinstance(wid, str) and IDENT_RE.match(wid) else None,
        "scale": _number(semantics.get("metric_scale_factor"), positive=True),
        "groundOffset": _number(semantics.get("ground_plane_offset")),
        "caption": " ".join(caption.split())[:CAPTION_CHARS] if isinstance(caption, str) and caption.strip() else None,
        "chosen": chosen,
        "urls": urls,
        "credits": credits,
    }


def _alive(media_id) -> bool:
    return isinstance(media_id, str) and media.live_row(media_id) is not None


def _extension(url: str, key: str) -> str:
    default = ASSETS[key][0]
    suffix = Path(urlsplit(url).path).suffix.lstrip(".").lower()
    return suffix if suffix in URL_EXT[default] else default


def _problem(exc: BaseException) -> tuple[str, str]:
    if isinstance(exc, ProviderError):
        return exc.category, exc.message
    if isinstance(exc, ApiError):
        return "provider", exc.message
    if isinstance(exc, OSError):
        return "provider", exc.strerror or "disk error"
    return "provider", "the file could not be saved"


async def _download(provider, url: str, dest: Path, cancel: threading.Event) -> None:
    attempt = 0
    while True:
        attempt += 1
        dest.unlink(missing_ok=True)
        try:
            await asyncio.wait_for(provider.download(url, dest, cancel), DOWNLOAD_TIMEOUT)
            return
        except TimeoutError:
            err = ProviderError("timeout", f"{provider.name} took too long to send a file.")
        except ProviderError as caught:
            err = caught
        if attempt >= DOWNLOAD_TRIES or err.category not in TRANSIENT:
            raise err
        await asyncio.sleep(min(max(err.retry_after or 0.0, RETRY_DELAYS[min(attempt - 1, len(RETRY_DELAYS) - 1)]), 30.0))


async def _fetch(provider, url: str, key: str, base: str, main_id: str, cancel: threading.Event, job_id: str | None, prompt: str | None) -> dict:
    ext, kind, label = ASSETS[key]
    folder = media.library_dir() / ".incoming"
    folder.mkdir(parents=True, exist_ok=True)
    dest = folder / f"{job_id or 'world'}-{key}-{uuid.uuid4().hex[:8]}.part"
    name = " ".join(f"{base} {label}".split()) + "." + _extension(url, key)
    try:
        await _download(provider, url, dest, cancel)
        try:
            item, _ = await asyncio.to_thread(media.add_generated, dest, name, job_id=job_id, prompt=prompt, cancel=cancel, hidden=True)
        except media.ImportCancelled:
            raise asyncio.CancelledError() from None
    finally:
        dest.unlink(missing_ok=True)
    if item["kind"] != kind:
        if item["hidden"]:
            await asyncio.to_thread(media.delete, item["id"])
        raise ProviderError("provider", f"The {label or 'splat'} file from {provider.name} was not in a format formcraft can use.")
    if item["hidden"] and item["id"] != main_id and not _dict(item["meta"]).get("worldOf"):
        await asyncio.to_thread(media.update, item["id"], meta={"worldOf": main_id, "worldPart": key})
    return item


async def keep(provider, info: dict, main_id: str, *, cancel: threading.Event, job_id: str | None, prompt: str | None, linked: dict, checkpoint=None, step=None) -> tuple[int, list[tuple[str, str, str]]]:
    chosen = info.get("chosen")
    if chosen:
        linked[chosen] = main_id
    urls = info["urls"]
    todo = [key for key in ORDER if key in urls and key != chosen and not _alive(linked.get(key))]
    row = media.live_row(main_id)
    base = Path(row["name"]).stem if row is not None else "world"
    saved = 0
    failed: list[tuple[str, str, str]] = []
    for number, key in enumerate(todo, 1):
        if cancel.is_set():
            raise asyncio.CancelledError()
        try:
            item = await _fetch(provider, urls[key], key, base, main_id, cancel, job_id, prompt)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            category, message = _problem(exc)
            if not isinstance(exc, (ProviderError, ApiError, OSError)):
                log.exception("a world part (%s) could not be saved", key)
            failed.append((key, category, message))
        else:
            linked[key] = item["id"]
            saved += 1
            if checkpoint is not None:
                checkpoint()
        if step is not None:
            step(number, len(todo))
    return saved, failed


def seal(main_id: str, info: dict, linked: dict) -> dict:
    row = media.live_row(main_id)
    if row is None:
        raise ApiError(404, "media_not_found", "No library item with that id.")
    meta = media._meta_of(row["meta"])
    old = _dict(meta.get("world"))
    older = _dict(old.get("splats"))
    splats = {key: linked[key] for key in ("full", "500k", "100k") if _alive(linked.get(key))}
    for key in ("full", "500k", "100k"):
        if key not in splats and _alive(older.get(key)):
            splats[key] = older[key]

    def link(key: str):
        if _alive(linked.get(key)):
            return linked[key]
        return old.get(key) if _alive(old.get(key)) else None

    def fill(key: str):
        return old[key] if old.get(key) is not None else info.get(key)

    world = {
        "worldId": old.get("worldId") or info.get("worldId"),
        "scale": fill("scale"),
        "groundOffset": fill("groundOffset"),
        "caption": fill("caption"),
        "collider": link("collider"),
        "pano": link("pano"),
        "splats": splats,
    }
    if world != old:
        media.update(main_id, meta={**meta, "world": world})
    thumb = linked.get("thumb")
    if row["cover_media_id"] is None and _alive(thumb):
        try:
            media.set_cover(main_id, thumb)
        except ApiError:
            log.warning("the thumbnail of a world could not be set as its cover")
    return media.fresh(main_id)


def world_id_of(row) -> str | None:
    meta = media._meta_of(row["meta"])
    found = _dict(meta.get("world")).get("worldId")
    if isinstance(found, str) and IDENT_RE.match(found):
        return found
    if not row["job_id"]:
        return None
    job = db.one("SELECT payload FROM jobs WHERE id = ?", (row["job_id"],))
    try:
        payload = json.loads(job["payload"]) if job and job["payload"] else {}
    except ValueError:
        return None
    handles = _dict(_dict(payload.get("remote")).get("handles"))
    found = handles.get("world_id")
    return found if isinstance(found, str) and IDENT_RE.match(found) else None


def parts_of(main_id: str) -> dict:
    try:
        rows = db.many(
            "SELECT id, json_extract(meta, '$.worldPart') AS part FROM media WHERE deleted_at IS NULL AND hidden = 1 AND json_extract(meta, '$.worldOf') = ?",
            (main_id,),
        )
    except sqlite3.Error:
        return {}
    return {row["part"]: row["id"] for row in rows if row["part"] in ASSETS}


def is_whole(row) -> bool:
    world = _dict(media._meta_of(row["meta"]).get("world"))
    splats = _dict(world.get("splats"))
    return (
        bool(world.get("worldId"))
        and all(world.get(key) is not None for key in ("scale", "groundOffset", "caption", "collider", "pano"))
        and all(key in splats for key in ("full", "500k", "100k"))
    )


def start_complete(media_id: str, world_id: str | None) -> dict:
    row = media.live_row(media_id)
    if row is None:
        raise ApiError(404, "media_not_found", "No library item with that id.")
    if row["kind"] != "splat":
        raise ApiError(400, "not_a_world", "Only a world (a splat) can be completed.")
    if world_id is not None and not IDENT_RE.match(world_id):
        raise ApiError(400, "invalid_world_id", "That is not a World Labs world id.")
    known = world_id or world_id_of(row)
    if known is None:
        raise ApiError(
            400, "world_unknown",
            "formcraft does not know which World Labs world this is. It was not made through formcraft, or its record is gone. Send the worldId to link it.",
        )
    if world_id is None and is_whole(row):
        return {**media.item(row), "jobId": None}
    if not providers.configured("worldlabs"):
        raise ApiError(409, "provider_not_configured", "Add your World Labs key in Preferences, Connections to fetch the rest of this world.")
    active = db.one(
        "SELECT id FROM jobs WHERE kind = ? AND status IN ('queued', 'running') AND json_extract(payload, '$.mediaId') = ? LIMIT 1",
        (KIND, media_id),
    )
    if active is not None:
        return {**media.item(row), "jobId": active["id"]}
    job = jobs.create(
        kind=KIND, title=f"Complete {media.clean_name(row['name'])}"[:200], provider="worldlabs", model=None, subscriber_id=None,
        payload={"mediaId": media_id, "worldId": known}, timeout_sec=COMPLETE_TIMEOUT_SEC,
    )
    return {**media.item(row), "jobId": job["id"]}


class CompleteRunner(jobs.Runner):
    kind = KIND
    lane = "remote"
    resumable = True
    max_attempts = 1
    auto_download = False

    def validate(self, payload: dict) -> None:
        media_id = payload.get("mediaId")
        if not isinstance(media_id, str) or not media_id.strip() or len(media_id) > 100:
            raise jobs.JobError("invalid_input", "payload.mediaId must be the id of a library world.")
        world_id = payload.get("worldId")
        if world_id is not None and (not isinstance(world_id, str) or not IDENT_RE.match(world_id)):
            raise jobs.JobError("invalid_input", "payload.worldId must be a World Labs world id.")

    async def run(self, ctx: jobs.JobContext) -> None:
        main_id = ctx.payload["mediaId"]
        row = media.live_row(main_id)
        if row is None:
            raise jobs.JobError("not_found", "That world is no longer in the library.")
        if row["kind"] != "splat":
            raise jobs.JobError("invalid_input", "Only a world (a splat) can be completed.")
        world_id = ctx.payload.get("worldId") or world_id_of(row)
        if not world_id:
            raise jobs.JobError("invalid_input", "formcraft does not know which World Labs world this is, so it cannot fetch the rest.")
        provider = providers.get("worldlabs")
        if not provider.configured():
            raise jobs.JobError("auth", "No World Labs key is saved. Add it in Preferences, Connections.")
        ctx.progress(0.02)
        try:
            world = await asyncio.wait_for(provider.fetch_world(world_id), FETCH_TIMEOUT)
        except TimeoutError:
            raise jobs.JobError("timeout", "World Labs did not answer in time. Try again.") from None
        except ProviderError as err:
            raise jobs.JobError(err.category, err.message) from None
        info = describe(world)
        if not info["urls"]:
            raise jobs.JobError(
                "not_found",
                "World Labs still lists this world but no longer offers its files, so there is nothing more to fetch. The world already in your library is unchanged.",
            )
        info["worldId"] = world_id
        old = _dict(media._meta_of(row["meta"]).get("world"))
        older = _dict(old.get("splats"))
        chosen = next((key for key in ("full", "500k", "100k") if older.get(key) == main_id), None)
        info["chosen"] = chosen or ("full" if "full" in info["urls"] else info.get("chosen"))
        linked = await asyncio.to_thread(parts_of, main_id)
        linked.update({key: older[key] for key in ("full", "500k", "100k") if _alive(older.get(key))})
        for key in ("collider", "pano"):
            if _alive(old.get(key)):
                linked[key] = old[key]
        cover = row["cover_media_id"]
        if _alive(cover):
            linked["thumb"] = cover
        prompt = row["prompt"]

        def step(number: int, total: int) -> None:
            ctx.progress(0.05 + 0.9 * number / max(total, 1))

        saved, failed = await keep(provider, info, main_id, cancel=ctx.cancel_flag, job_id=None, prompt=prompt, linked=linked, step=step)
        updated = await asyncio.to_thread(seal, main_id, info, linked)
        ctx.add_result(main_id)
        if failed and not saved:
            raise jobs.JobError(failed[0][1], f"None of the missing parts could be fetched. {failed[0][2]}")
        if failed:
            events.warn(f"{len(failed)} of the missing world parts could not be fetched: {failed[0][2]}")
        ctx.progress(1.0)
        log.info("world %s completed: %d parts saved, %d failed, collider=%s pano=%s", world_id, saved, len(failed), bool(_dict(updated["meta"].get("world")).get("collider")), bool(_dict(updated["meta"].get("world")).get("pano")))


def register() -> None:
    jobs.register(CompleteRunner())

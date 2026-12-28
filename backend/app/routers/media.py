from typing import Callable

from fastapi import APIRouter, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field, StrictBool

from app.core.errors import ApiError
from app.services import jobs, library, maskvideo, mediatypes, media, projects, thumbs, worlds

router = APIRouter()

MAX_PATHS = 1000
MAX_BATCH = 500
INLINE_BATCH = 3
SOURCES = ("import", "generated")
IMMUTABLE = "private, max-age=31536000, immutable"
PLACEHOLDER_CACHE = "private, max-age=300"
REVALIDATE = "private, no-cache"
FRAME_CACHE = "private, max-age=120"
THUMB_CACHE = {media.FOREVER: IMMUTABLE, media.BRIEF: PLACEHOLDER_CACHE, media.CHECK: REVALIDATE}
FILE_HEADERS = {"X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox", "Cache-Control": IMMUTABLE}


class DownloadBody(BaseModel):
    dir: str | None = None
    path: str | None = None
    overwrite: StrictBool = False
    project: str | None = Field(default=None, max_length=200)
    name: str | None = Field(default=None, max_length=200)


class NamePreviewBody(BaseModel):
    scheme: str = Field(default="", max_length=400)
    mediaId: str | None = Field(default=None, max_length=100)
    ext: str = Field(default="png", max_length=12)
    project: str | None = Field(default=None, max_length=200)


class UsedBody(BaseModel):
    ids: list[str] = Field(max_length=10000)


class MediaPatch(BaseModel):
    name: str | None = Field(default=None, max_length=1000)
    favorite: StrictBool | None = None
    hidden: StrictBool | None = None
    role: str | None = None
    meta: dict | None = None


class WorldCompleteBody(BaseModel):
    worldId: str | None = Field(default=None, max_length=128)


class MaskVideoBody(BaseModel):
    videoId: str = Field(max_length=100)
    maskId: str = Field(max_length=100)
    invert: StrictBool = False


class TagsBody(BaseModel):
    tags: list[str] = Field(max_length=200)


class BatchBody(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=MAX_BATCH)
    dir: str | None = None
    project: str | None = Field(default=None, max_length=200)


def _found(media_id: str):
    row = media.live_row(media_id)
    if row is None:
        raise ApiError(404, "media_not_found", "No library item with that id.")
    return row


def _import_all(entries: list[tuple[str, Callable[[], tuple[dict, bool]]]], created: list[str] | None = None) -> list[dict]:
    items: list[dict] = []
    errors: list[tuple[str, ApiError]] = []
    for name, load in entries:
        try:
            item, new = load()
        except ApiError as err:
            errors.append((name, err))
        else:
            items.append(item)
            if new and created is not None:
                created.append(item["id"])
    if not items and errors:
        raise errors[0][1]
    for name, err in errors:
        media.warn_failed(name, err)
    return items


def _import_paths(paths: list[str], hidden: bool = False, created: list[str] | None = None) -> list[dict]:
    return _import_all([(path, lambda path=path: media.import_path(path, hidden=hidden)) for path in paths], created)


def _import_uploads(files, hidden: bool = False, created: list[str] | None = None) -> list[dict]:
    return _import_all([(upload.filename or "upload", lambda upload=upload: media.import_upload(upload.file, upload.filename, hidden=hidden)) for upload in files], created)


@router.get("/media")
def list_media(
    kind: str | None = None,
    q: str | None = None,
    offset: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=media.MAX_LIST),
    source: str | None = None,
    jobId: str | None = None,
    folder: str | None = None,
    tag: str | None = None,
    tagged: bool | None = None,
    favorite: bool = False,
    hidden: bool = False,
    sort: str = "new",
    role: str | None = None,
):
    if kind and kind not in mediatypes.KINDS:
        raise ApiError(400, "invalid_kind", f"kind must be one of {', '.join(mediatypes.KINDS)}.")
    if role and role not in media.ROLES:
        raise ApiError(400, "invalid_role", f"role must be one of {', '.join(media.ROLES)}.")
    if source and source not in SOURCES:
        raise ApiError(400, "invalid_source", f"source must be one of {', '.join(SOURCES)}.")
    if sort not in media.SORTS:
        raise ApiError(400, "invalid_sort", f"sort must be one of {', '.join(media.SORTS)}.")
    if folder and folder != "none" and not library.folder_exists(folder):
        raise ApiError(404, "folder_not_found", "No folder with that id.")
    tag_id = None
    if tag and tag.strip():
        tag_id = library.tag_id(tag)
        if tag_id is None:
            return {"items": [], "total": 0}
    items, total = media.list_items(
        kind or None, q, offset, limit, source=source or None, job_id=jobId or None,
        folder=folder or None, tag_id=tag_id, tagged=tagged, favorite=favorite, hidden=hidden, sort=sort, role=role or None,
    )
    return {"items": items, "total": total}


@router.post("/media/import")
async def import_media(request: Request, hidden: bool = False):
    created: list[str] = []
    content_type = request.headers.get("content-type", "").lower()
    if content_type.startswith("application/json"):
        try:
            body = await request.json()
        except ValueError:
            raise ApiError(400, "invalid_request", "The request body is not valid JSON.") from None
        paths = body.get("paths") if isinstance(body, dict) else None
        if not isinstance(paths, list) or not 0 < len(paths) <= MAX_PATHS or not all(isinstance(p, str) and p.strip() for p in paths):
            raise ApiError(400, "invalid_request", f"paths must be a list of 1 to {MAX_PATHS} file paths.")
        flag = body.get("hidden", False)
        if not isinstance(flag, bool):
            raise ApiError(400, "invalid_request", "hidden must be true or false.")
        return {"items": await run_in_threadpool(_import_paths, paths, hidden or flag, created), "created": created}
    if content_type.startswith("multipart/form-data"):
        form = await request.form()
        try:
            files = [part for part in form.getlist("file") if hasattr(part, "file") and hasattr(part, "filename")]
            if not files:
                raise ApiError(400, "no_files", "Send at least one file in the file field.")
            return {"items": await run_in_threadpool(_import_uploads, files, hidden, created), "created": created}
        finally:
            await form.close()
    raise ApiError(415, "unsupported_media_type", "Send multipart form data with a file field, or JSON with a paths list.")


def _download_inline(ids: list[str], folder: str, project: str | None = None) -> dict:
    saved: list[dict] = []
    failed: list[dict] = []
    for index, media_id in enumerate(ids, 1):
        try:
            saved.append({"id": media_id, "path": str(media.download(media_id, folder, index, len(ids), project=project))})
        except ApiError as err:
            failed.append({"id": media_id, "message": err.message})
    return {"saved": saved, "failed": failed}


@router.post("/media/download-batch")
async def download_batch(body: BatchBody):
    if not all(item.strip() for item in body.ids):
        raise ApiError(400, "invalid_request", "ids must be library item ids.")
    ids = list(dict.fromkeys(body.ids))
    folder = await run_in_threadpool(media.resolve_dir, body.dir)
    if len(body.ids) > INLINE_BATCH:
        job = jobs.create(kind="download", title=f"Save {len(ids)} files", provider=None, model=None, subscriber_id=None, payload={"ids": ids, "dir": folder, "project": body.project}, timeout_sec=None)
        return {"jobId": job["id"], "dir": folder}
    return {**await run_in_threadpool(_download_inline, ids, folder, body.project), "dir": folder}


@router.post("/media/name-preview")
def name_preview(body: NamePreviewBody):
    return media.preview_name(body.scheme, body.ext, body.project, body.mediaId)


@router.get("/media/{media_id}")
def read_media(media_id: str):
    return media.item(_found(media_id))


@router.patch("/media/{media_id}")
def patch_media(media_id: str, body: MediaPatch):
    if not body.model_fields_set & {"name", "favorite", "hidden", "role", "meta"} or any(getattr(body, field) is None for field in body.model_fields_set - {"role"}):
        raise ApiError(400, "invalid_request", "Send at least one of name, favorite, hidden, role and meta, each with a value (role may be null).")
    changes = {"role": body.role} if "role" in body.model_fields_set else {}
    if "meta" in body.model_fields_set:
        changes["meta"] = body.meta
    return media.update(media_id, name=body.name, favorite=body.favorite, hidden=body.hidden, **changes)


@router.put("/media/{media_id}/tags")
def put_tags(media_id: str, body: TagsBody):
    return library.set_tags(media_id, body.tags)


@router.put("/media/{media_id}/cover")
async def put_cover(media_id: str, request: Request):
    await run_in_threadpool(media.coverable, media_id)
    content_type = request.headers.get("content-type", "").lower()
    if content_type.startswith("application/json"):
        try:
            body = await request.json()
        except ValueError:
            raise ApiError(400, "invalid_request", "The request body is not valid JSON.") from None
        cover_id = body.get("mediaId") if isinstance(body, dict) else None
        if not isinstance(cover_id, str) or not cover_id.strip():
            raise ApiError(400, "invalid_request", "mediaId must be the id of a library image.")
        return await run_in_threadpool(media.set_cover, media_id, cover_id.strip())
    if content_type.startswith("multipart/form-data"):
        form = await request.form()
        try:
            upload = form.get("file")
            if upload is None or not hasattr(upload, "file"):
                raise ApiError(400, "no_files", "Send the cover image in the file field.")
            return await run_in_threadpool(media.set_cover_upload, media_id, upload.file)
        finally:
            await form.close()
    raise ApiError(415, "unsupported_media_type", "Send multipart form data with a file field, or JSON with a mediaId.")


@router.delete("/media/{media_id}/cover")
def delete_cover(media_id: str):
    return media.set_cover(media_id, None)


@router.get("/media/{media_id}/file")
def read_file(media_id: str):
    row = _found(media_id)
    path = media.file_path(row)
    if not path.is_file():
        raise ApiError(404, "file_missing", "The file for this item is missing from the library.")
    disposition = "inline" if row["kind"] in mediatypes.INLINE_KINDS else "attachment"
    return FileResponse(path, media_type=row["mime"], filename=row["name"], content_disposition_type=disposition, headers=FILE_HEADERS)


@router.post("/media/{media_id}/world/complete")
def complete_world(media_id: str, body: WorldCompleteBody = WorldCompleteBody()):
    return worlds.start_complete(media_id, body.worldId)


@router.post("/media/mask-video")
async def mask_video(body: MaskVideoBody):
    return await run_in_threadpool(maskvideo.render, body.videoId, body.maskId, body.invert)


@router.get("/media/{media_id}/frame")
async def read_frame(media_id: str, t: float = 0.0):
    data = await run_in_threadpool(maskvideo.frame, media_id, t)
    return Response(data, media_type="image/png", headers={"Cache-Control": FRAME_CACHE, "X-Content-Type-Options": "nosniff"})


@router.get("/media/{media_id}/thumb")
def read_thumb(media_id: str, w: int = Query(thumbs.DEFAULT_WIDTH)):
    result, cache = media.thumbnail(media_id, w)
    headers = {"Cache-Control": THUMB_CACHE[cache], "X-Content-Type-Options": "nosniff"}
    if isinstance(result, bytes):
        return Response(result, media_type="image/webp", headers=headers)
    return FileResponse(result, media_type="image/webp", headers=headers)


@router.post("/media/used")
def used_media(body: UsedBody):
    return {"projects": projects.using(body.ids)}


@router.delete("/media/{media_id}")
def delete_media(media_id: str):
    if not media.delete(media_id):
        raise ApiError(404, "media_not_found", "No library item with that id.")
    return {"deleted": True}


@router.post("/media/{media_id}/download")
def download_media(media_id: str, body: DownloadBody = DownloadBody()):
    return {"path": str(media.download(media_id, body.dir, path=body.path, overwrite=body.overwrite, project=body.project, stem=body.name))}

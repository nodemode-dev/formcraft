from typing import Callable

from fastapi import APIRouter, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field, StrictBool

from app.core.errors import ApiError
from app.services import jobs, mediatypes, media, thumbs

router = APIRouter()

MAX_PATHS = 1000
MAX_BATCH = 500
INLINE_BATCH = 3
SOURCES = ("import", "generated")
IMMUTABLE = "private, max-age=31536000, immutable"
PLACEHOLDER_CACHE = "private, max-age=300"
FILE_HEADERS = {"X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox", "Cache-Control": IMMUTABLE}


class DownloadBody(BaseModel):
    dir: str | None = None
    path: str | None = None
    overwrite: StrictBool = False


class BatchBody(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=MAX_BATCH)
    dir: str | None = None


def _found(media_id: str):
    row = media.live_row(media_id)
    if row is None:
        raise ApiError(404, "media_not_found", "No library item with that id.")
    return row


def _import_all(entries: list[tuple[str, Callable[[], tuple[dict, bool]]]]) -> list[dict]:
    items: list[dict] = []
    errors: list[tuple[str, ApiError]] = []
    for name, load in entries:
        try:
            item, _ = load()
        except ApiError as err:
            errors.append((name, err))
        else:
            items.append(item)
    if not items and errors:
        raise errors[0][1]
    for name, err in errors:
        media.warn_failed(name, err)
    return items


def _import_paths(paths: list[str]) -> list[dict]:
    return _import_all([(path, lambda path=path: media.import_path(path)) for path in paths])


def _import_uploads(files) -> list[dict]:
    return _import_all([(upload.filename or "upload", lambda upload=upload: media.import_upload(upload.file, upload.filename)) for upload in files])


@router.get("/media")
def list_media(kind: str | None = None, q: str | None = None, offset: int = Query(0, ge=0), limit: int = Query(100, ge=1, le=media.MAX_LIST), source: str | None = None, jobId: str | None = None):
    if kind and kind not in mediatypes.KINDS:
        raise ApiError(400, "invalid_kind", f"kind must be one of {', '.join(mediatypes.KINDS)}.")
    if source and source not in SOURCES:
        raise ApiError(400, "invalid_source", f"source must be one of {', '.join(SOURCES)}.")
    items, total = media.list_items(kind or None, q, offset, limit, source=source or None, job_id=jobId or None)
    return {"items": items, "total": total}


@router.post("/media/import")
async def import_media(request: Request):
    content_type = request.headers.get("content-type", "").lower()
    if content_type.startswith("application/json"):
        try:
            body = await request.json()
        except ValueError:
            raise ApiError(400, "invalid_request", "The request body is not valid JSON.") from None
        paths = body.get("paths") if isinstance(body, dict) else None
        if not isinstance(paths, list) or not 0 < len(paths) <= MAX_PATHS or not all(isinstance(p, str) and p.strip() for p in paths):
            raise ApiError(400, "invalid_request", f"paths must be a list of 1 to {MAX_PATHS} file paths.")
        return {"items": await run_in_threadpool(_import_paths, paths)}
    if content_type.startswith("multipart/form-data"):
        form = await request.form()
        try:
            files = [part for part in form.getlist("file") if hasattr(part, "file") and hasattr(part, "filename")]
            if not files:
                raise ApiError(400, "no_files", "Send at least one file in the file field.")
            return {"items": await run_in_threadpool(_import_uploads, files)}
        finally:
            await form.close()
    raise ApiError(415, "unsupported_media_type", "Send multipart form data with a file field, or JSON with a paths list.")


def _download_inline(ids: list[str], folder: str) -> dict:
    saved: list[dict] = []
    failed: list[dict] = []
    for index, media_id in enumerate(ids, 1):
        try:
            saved.append({"id": media_id, "path": str(media.download(media_id, folder, index, len(ids)))})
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
        job = jobs.create(kind="download", title=f"Save {len(ids)} files", provider=None, model=None, subscriber_id=None, payload={"ids": ids, "dir": folder}, timeout_sec=None)
        return {"jobId": job["id"]}
    return await run_in_threadpool(_download_inline, ids, folder)


@router.get("/media/{media_id}")
def read_media(media_id: str):
    return media.to_media(_found(media_id))


@router.get("/media/{media_id}/file")
def read_file(media_id: str):
    row = _found(media_id)
    path = media.file_path(row)
    if not path.is_file():
        raise ApiError(404, "file_missing", "The file for this item is missing from the library.")
    disposition = "inline" if row["kind"] in mediatypes.INLINE_KINDS else "attachment"
    return FileResponse(path, media_type=row["mime"], filename=row["name"], content_disposition_type=disposition, headers=FILE_HEADERS)


@router.get("/media/{media_id}/thumb")
def read_thumb(media_id: str, w: int = Query(thumbs.DEFAULT_WIDTH)):
    result, stable = media.thumbnail(media_id, w)
    headers = {"Cache-Control": IMMUTABLE if stable else PLACEHOLDER_CACHE, "X-Content-Type-Options": "nosniff"}
    if isinstance(result, bytes):
        return Response(result, media_type="image/webp", headers=headers)
    return FileResponse(result, media_type="image/webp", headers=headers)


@router.delete("/media/{media_id}")
def delete_media(media_id: str):
    if not media.delete(media_id):
        raise ApiError(404, "media_not_found", "No library item with that id.")
    return {"deleted": True}


@router.post("/media/{media_id}/download")
def download_media(media_id: str, body: DownloadBody = DownloadBody()):
    return {"path": str(media.download(media_id, body.dir, path=body.path, overwrite=body.overwrite))}

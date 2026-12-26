from __future__ import annotations

import asyncio
from pathlib import Path

from app.core import config
from app.core.errors import ApiError
from app.services import body_packs, events, garments, jobs, media, pack, settings, worlds

MAX_WAIT_SEC = 3600
MIN_WAIT_SEC = 0.1
MAX_IMPORT_PATHS = 1000
MAX_DOWNLOAD_IDS = 500
TICK_SEC = 0.5


class WaitRunner(jobs.Runner):
    kind = "wait"

    def validate(self, payload: dict) -> None:
        seconds = payload.get("seconds")
        if isinstance(seconds, bool) or not isinstance(seconds, (int, float)) or not MIN_WAIT_SEC <= seconds <= MAX_WAIT_SEC:
            raise jobs.JobError("invalid_input", "payload.seconds must be a number between 0.1 and 3600.")

    async def run(self, ctx: jobs.JobContext) -> None:
        seconds = float(ctx.payload["seconds"])
        loop = asyncio.get_running_loop()
        started = loop.time()
        ctx.progress(0.0)
        while True:
            elapsed = loop.time() - started
            if elapsed >= seconds:
                break
            await asyncio.sleep(min(TICK_SEC, seconds - elapsed))
            ctx.progress(min(1.0, (loop.time() - started) / seconds))
        ctx.progress(1.0)


class ImportRunner(jobs.Runner):
    kind = "import"
    resumable = True
    auto_download = False

    def validate(self, payload: dict) -> None:
        paths = payload.get("paths")
        if not isinstance(paths, list) or not paths or len(paths) > MAX_IMPORT_PATHS:
            raise jobs.JobError("invalid_input", f"payload.paths must be a list of 1 to {MAX_IMPORT_PATHS} file paths.")
        if not all(isinstance(item, str) and item.strip() for item in paths):
            raise jobs.JobError("invalid_input", "Every entry in payload.paths must be a non-empty path.")

    async def run(self, ctx: jobs.JobContext) -> None:
        paths = ctx.payload["paths"]
        failures: list[str] = []
        for index, raw in enumerate(paths):
            try:
                item, _ = await asyncio.to_thread(media.import_path, raw, ctx.cancel_flag)
            except media.ImportCancelled:
                raise asyncio.CancelledError() from None
            except ApiError as err:
                failures.append(err.message)
                media.warn_failed(Path(raw).name, err)
            else:
                ctx.add_result(item["id"])
            ctx.progress((index + 1) / len(paths))
        if failures and not ctx.results:
            first = failures[0]
            suffix = f" (and {len(failures) - 1} more)" if len(failures) > 1 else ""
            raise jobs.JobError("import_failed", f"{first}{suffix}")


class DownloadRunner(jobs.Runner):
    kind = "download"
    resumable = True
    auto_download = False

    def validate(self, payload: dict) -> None:
        ids = payload.get("ids")
        if not isinstance(ids, list) or not ids or len(ids) > MAX_DOWNLOAD_IDS:
            raise jobs.JobError("invalid_input", f"payload.ids must be a list of 1 to {MAX_DOWNLOAD_IDS} library item ids.")
        if not all(isinstance(item, str) and item.strip() for item in ids):
            raise jobs.JobError("invalid_input", "Every entry in payload.ids must be a library item id.")
        folder = payload.get("dir")
        if folder is not None and not isinstance(folder, str):
            raise jobs.JobError("invalid_input", "payload.dir must be a folder path or null.")

    async def run(self, ctx: jobs.JobContext) -> None:
        ids = list(dict.fromkeys(ctx.payload["ids"]))
        folder = ctx.payload.get("dir")
        saved = list(ctx.payload.get("saved") or [])
        failed = list(ctx.payload.get("failed") or [])
        handled = {item["id"] for item in saved + failed if isinstance(item, dict) and "id" in item}
        ctx.progress(len(handled & set(ids)) / len(ids))
        for index, media_id in enumerate(ids, 1):
            if media_id in handled:
                continue
            try:
                path = await asyncio.to_thread(media.download, media_id, folder, index, len(ids), cancel=ctx.cancel_flag, project=ctx.payload.get("project"))
            except media.ImportCancelled:
                raise asyncio.CancelledError() from None
            except ApiError as err:
                failed.append({"id": media_id, "message": err.message})
                ctx.record("failed", failed)
            else:
                saved.append({"id": media_id, "path": str(path)})
                ctx.record("saved", saved)
            ctx.progress(index / len(ids))
        if failed and not saved:
            suffix = f" (and {len(failed) - 1} more)" if len(failed) > 1 else ""
            raise jobs.JobError("download_failed", f"{failed[0]['message']}{suffix}")
        if failed:
            events.warn(f"{len(failed)} of {len(ids)} files could not be saved: {failed[0]['message']}")


async def auto_download(ctx: jobs.JobContext, runner: jobs.Runner) -> None:
    if config.is_android() or not runner.auto_download or not ctx.results or not settings.auto_download():
        return
    try:
        await asyncio.to_thread(_save_generated, ctx)
    except media.ImportCancelled:
        raise asyncio.CancelledError() from None


def _save_generated(ctx: jobs.JobContext) -> None:
    generated = [media_id for media_id in ctx.results if (item := media.get(media_id)) is not None and item["source"] == "generated"]
    saved = list(ctx.payload.get("saved") or [])
    handled = {item["id"] for item in saved if isinstance(item, dict) and "id" in item}
    for index, media_id in enumerate(generated, 1):
        if media_id in handled:
            continue
        try:
            path = media.download(media_id, None, index, len(generated), cancel=ctx.cancel_flag)
        except ApiError as err:
            raise jobs.JobError("download_failed", err.message) from None
        except OSError as err:
            raise jobs.JobError("download_failed", f"Could not save the file: {err.strerror or 'disk error'}.") from None
        saved.append({"id": media_id, "path": str(path)})
        ctx.record("saved", saved)


def register_all() -> None:
    jobs.register(WaitRunner())
    jobs.register(ImportRunner())
    jobs.register(DownloadRunner())
    worlds.register()
    pack.register()
    body_packs.register()
    garments.register()
    jobs.add_finalizer(auto_download)

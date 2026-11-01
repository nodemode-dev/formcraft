from __future__ import annotations

import asyncio
from pathlib import Path

from app.core.errors import ApiError
from app.services import jobs, media

MAX_WAIT_SEC = 3600
MIN_WAIT_SEC = 0.1
MAX_IMPORT_PATHS = 1000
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


def register_all() -> None:
    jobs.register(WaitRunner())
    jobs.register(ImportRunner())

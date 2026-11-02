from __future__ import annotations

import asyncio
import json
import logging
import re
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from app import providers
from app.core import db
from app.core.errors import ApiError
from app.providers.base import ProviderError, Submission
from app.services import events, jobs, media, worlds

log = logging.getLogger("formcraft.generation")

KINDS = ("image", "video", "audio", "mesh", "splat")
TIMEOUT_SEC = {"image": 1800, "audio": 1800, "video": 3600, "mesh": 3600, "splat": 3600}
PROVIDER_NAMES = {"fal": "fal", "worldlabs": "World Labs"}

SUBMIT_TIMEOUT = 90
SUBMIT_TRIES = 4
STATUS_TIMEOUT = 30
STATUS_DELAYS = (2.0, 3.0, 5.0, 8.0, 13.0, 20.0, 30.0)
STATUS_MIN_FAILURES = 3
STATUS_OUTAGE_SEC = 600.0
RESULT_TIMEOUT = 60
RESULT_TRIES = 4
UPLOAD_TIMEOUT = 900
UPLOAD_TRIES = 4
DOWNLOAD_TIMEOUT = 900
DOWNLOAD_TRIES = 3
CANCEL_TIMEOUT = 2.5
SUBMIT_GRACE = 1.5
RETRY_DELAYS = (1.0, 3.0, 8.0)
MAX_WAIT = 60.0
FAST_POLL_SEC = 2.0
SLOW_POLL_SEC = 10.0
FAST_POLL_WINDOW = 120.0
SALVAGE_SEC = {"image": 600, "audio": 600, "video": 1200, "mesh": 1800, "splat": 1800}
UPLOAD_TTL_SEC = 12 * 3600
REPLAY_SEC = 600
INCOMING_STALE_SEC = 3600
NAME_PROMPT_CHARS = 48

TRANSIENT = frozenset({"network", "unavailable", "rate_limited", "timeout"})
CATEGORIES = frozenset({"auth", "billing", "invalid_input", "content_policy", "rate_limited", "unavailable", "network", "not_found", "timeout", "provider"})
DEFAULT_EXT = {"image": "png", "video": "mp4", "audio": "mp3", "mesh": "glb", "splat": "spz"}
KNOWN_EXT = frozenset({
    "png", "jpg", "jpeg", "webp", "gif", "avif", "bmp", "tif", "tiff",
    "mp4", "mov", "webm", "mkv", "m4a", "mp3", "wav", "flac", "ogg", "aac", "opus",
    "glb", "gltf", "obj", "fbx", "stl", "ply", "usdz", "spz", "splat", "ksplat",
})

_background: set[asyncio.Task] = set()
_swept = False


@dataclass
class Problem:
    category: str
    message: str
    status: int | None = None
    retry_after: float | None = None


def provider_name(provider_id: str) -> str:
    return PROVIDER_NAMES.get(provider_id, provider_id)


def _problem(exc: BaseException, provider_id: str) -> Problem:
    if isinstance(exc, ProviderError):
        retry = getattr(exc, "retry_after", None)
        category = str(getattr(exc, "category", "") or "provider")
        return Problem(
            category if category in CATEGORIES else "provider",
            str(getattr(exc, "message", "") or ""),
            getattr(exc, "status", None),
            float(retry) if isinstance(retry, (int, float)) and not isinstance(retry, bool) else None,
        )
    if isinstance(exc, TimeoutError):
        return Problem("timeout", "")
    if isinstance(exc, OSError):
        return Problem("network", "")
    log.warning("the %s client raised %s", provider_id, type(exc).__name__)
    return Problem("provider", "")


def _text(problem: Problem, provider_id: str) -> str:
    name = provider_name(provider_id)
    if problem.category == "auth":
        return f"{name} did not accept the key. Check it in Preferences, Connections."
    if problem.category == "billing":
        return f"Your {name} balance is too low for this run. Add credit on {name}, then try again."
    if problem.message.strip():
        return problem.message.strip()
    return {
        "invalid_input": f"{name} could not use that request. Check the prompt and options, then try again.",
        "content_policy": f"{name} declined this request because of its content rules. Change the prompt or the images, then try again.",
        "rate_limited": f"{name} is limiting how fast formcraft can send requests. Wait a minute, then try again.",
        "unavailable": f"{name} is not available right now. Try again in a few minutes.",
        "network": f"formcraft could not reach {name}. Check your connection, then try again.",
        "not_found": f"{name} no longer has this request. Results are only kept for a short time after they finish. Try again.",
        "timeout": f"{name} took too long to answer. Try again.",
    }.get(problem.category, f"{name} reported an error. Try again.")


def _transient(problem: Problem) -> bool:
    return problem.category in TRANSIENT or (problem.category == "provider" and problem.status is not None and problem.status >= 500)


def _unsent(problem: Problem) -> bool:
    if problem.category == "rate_limited":
        return True
    return problem.category in ("unavailable", "provider") and problem.status is not None and problem.status >= 500


def _error(problem: Problem, provider_id: str) -> jobs.JobError:
    return jobs.JobError(problem.category, _text(problem, provider_id))


def poll_delay(elapsed: float, late: int) -> tuple[float, int]:
    if elapsed < FAST_POLL_WINDOW:
        return FAST_POLL_SEC, 0
    return min(SLOW_POLL_SEC, FAST_POLL_SEC * 1.5 ** (late + 1)), late + 1


async def _retry(factory, *, provider_id: str, tries: int, timeout: float):
    attempt = 0
    while True:
        attempt += 1
        try:
            return await asyncio.wait_for(factory(), timeout)
        except Exception as exc:
            problem = _problem(exc, provider_id)
            if attempt >= tries or not _transient(problem):
                raise _error(problem, provider_id) from None
            wait = problem.retry_after if problem.retry_after else RETRY_DELAYS[min(attempt - 1, len(RETRY_DELAYS) - 1)]
            await asyncio.sleep(min(max(wait, 0.0), MAX_WAIT))


def _media_ids(node, found: list[str]) -> None:
    if isinstance(node, dict):
        if set(node) == {"$media"} and isinstance(node["$media"], str):
            if node["$media"] not in found:
                found.append(node["$media"])
            return
        for value in node.values():
            _media_ids(value, found)
    elif isinstance(node, list):
        for value in node:
            _media_ids(value, found)


def _upload_name(row) -> str:
    name = row["name"] or "upload"
    ext = row["ext"] or ""
    return name if ext in ("", "bin") or Path(name).suffix else f"{name}.{ext}"


def _fill(node, urls: dict[str, str]):
    if isinstance(node, dict):
        if set(node) == {"$media"} and isinstance(node["$media"], str):
            return urls[node["$media"]]
        return {key: _fill(value, urls) for key, value in node.items()}
    if isinstance(node, list):
        return [_fill(value, urls) for value in node]
    return node


def _walk(node, parts: list[str]):
    if not parts:
        yield node
        return
    head, rest = parts[0], parts[1:]
    listed = head.endswith("[]")
    child = node.get(head[:-2] if listed else head) if isinstance(node, dict) else None
    if child is None:
        return
    if listed:
        if isinstance(child, list):
            for item in child:
                yield from _walk(item, rest)
        return
    yield from _walk(child, rest)


def extract(result, paths) -> list[str]:
    found: list[str] = []
    for path in paths or []:
        if not isinstance(path, str) or not path.strip():
            continue
        for value in _walk(result, path.strip().split(".")):
            url = value.get("url") if isinstance(value, dict) else value
            if isinstance(url, str) and url.startswith(("https://", "http://")) and url not in found:
                found.append(url)
    return found


def _short_prompt(prompt: str) -> str:
    text = re.sub(r'[\\/:*?"<>|.\x00-\x1f\x7f]+', " ", prompt or "")
    text = " ".join(text.split())
    if len(text) > NAME_PROMPT_CHARS:
        text = text[:NAME_PROMPT_CHARS].rsplit(" ", 1)[0] or text[:NAME_PROMPT_CHARS]
    return text


def _file_ext(url: str, kind: str) -> str:
    suffix = Path(urlsplit(url).path).suffix.lstrip(".").lower()
    return suffix if suffix in KNOWN_EXT else DEFAULT_EXT.get(kind, "bin")


def _file_name(label: str, prompt: str, url: str, kind: str) -> str:
    base = " ".join(f"{label} {_short_prompt(prompt)}".split()) or "generated"
    return f"{base}.{_file_ext(url, kind)}"


def cached_url(provider_id: str, media_id: str) -> str | None:
    row = db.one(
        "SELECT url FROM upload_cache WHERE provider = ? AND media_id = ? AND created_at >= ?",
        (provider_id, media_id, db.iso_after(-UPLOAD_TTL_SEC)),
    )
    return row["url"] if row else None


def remember_url(provider_id: str, media_id: str, url: str) -> None:
    with db.tx() as c:
        c.execute("DELETE FROM upload_cache WHERE created_at < ?", (db.iso_after(-2 * UPLOAD_TTL_SEC),))
        c.execute(
            "INSERT INTO upload_cache (provider, media_id, url, created_at) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(provider, media_id) DO UPDATE SET url = excluded.url, created_at = excluded.created_at",
            (provider_id, media_id, url, db.now_iso()),
        )


def forget_urls(provider_id: str, media_ids: list[str]) -> None:
    if not media_ids:
        return
    with db.tx() as c:
        for media_id in media_ids:
            c.execute("DELETE FROM upload_cache WHERE provider = ? AND media_id = ?", (provider_id, media_id))


def incoming_dir() -> Path:
    folder = media.library_dir() / ".incoming"
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def sweep_incoming() -> None:
    global _swept
    if _swept:
        return
    _swept = True
    folder = media.library_dir() / ".incoming"
    if not folder.is_dir():
        return
    cutoff = time.time() - INCOMING_STALE_SEC
    for leftover in folder.glob("*.part"):
        try:
            if leftover.stat().st_mtime < cutoff:
                leftover.unlink(missing_ok=True)
        except OSError:
            continue


def _why(ctx: jobs.JobContext) -> str:
    if jobs.manager._stopping:
        return "shutdown"
    if ctx.job_id in jobs.manager._cancel_requested:
        return "user"
    return "timeout"


def _patch(ctx: jobs.JobContext, **fields) -> None:
    changed = {key: value for key, value in fields.items() if ctx.payload.get(key) != value}
    if not changed:
        return
    ctx.payload.update(changed)
    with db.tx() as c:
        row = c.execute("SELECT payload FROM jobs WHERE id = ?", (ctx.job_id,)).fetchone()
        if row is None:
            return
        data = json.loads(row["payload"] or "{}")
        data.update(changed)
        c.execute("UPDATE jobs SET payload = ?, updated_at = ? WHERE id = ?", (json.dumps(data), db.now_iso(), ctx.job_id))
    job = jobs.get(ctx.job_id)
    if job is not None:
        events.publish("job", job)


class Pass:
    def __init__(self, ctx: jobs.JobContext, detached: bool = False) -> None:
        self.ctx = ctx
        self.detached = detached
        self.remote: dict = ctx.payload["remote"]
        self.call: dict = self.remote["call"]
        self.pid: str = self.call["provider"]
        self.name = provider_name(self.pid)
        self.kind: str = self.call.get("kind") or "image"
        self.provider = providers.get(self.pid)
        self.flag = threading.Event() if detached else ctx.cancel_flag
        self.pending: asyncio.Future | None = None
        self.seen = ""

    def save(self) -> None:
        if not self.detached:
            self.ctx.record("remote", self.remote)

    def show(self, **fields) -> None:
        if not self.detached:
            _patch(self.ctx, **fields)

    def submission(self) -> Submission | None:
        handles = self.remote.get("handles")
        if not isinstance(handles, dict) or not self.remote.get("requestId"):
            return None
        self.seen = json.dumps(handles, sort_keys=True)
        return Submission(request_id=self.remote["requestId"], handles=handles)

    def keep(self, sub: Submission) -> None:
        text = json.dumps(sub.handles, sort_keys=True)
        if text != self.seen:
            self.seen = text
            self.remote["handles"] = sub.handles
            self.save()

    async def go(self) -> None:
        if not self.provider.configured():
            raise _error(Problem("auth", ""), self.pid)
        sweep_incoming()
        sub = self.submission()
        if sub is None:
            if self.remote.get("phase") == "submitting":
                raise jobs.JobError(
                    "interrupted",
                    f"formcraft stopped while sending this to {self.name}, so it cannot tell whether {self.name} received it. "
                    f"It was not sent again, to avoid being charged twice. Check your {self.name} dashboard, then try again.",
                )
            body = await self.upload_all()
            sub = await self.submit(body)
        if not self.remote.get("outputs"):
            await self.wait(sub)
        await self.collect(sub)

    async def upload_all(self) -> dict:
        ids: list[str] = []
        _media_ids(self.call["body"], ids)
        urls: dict[str, str] = {}
        for media_id in ids:
            url = cached_url(self.pid, media_id)
            if url is None:
                self.show(stage="uploading")
                row = media.live_row(media_id)
                path = media.file_path(row) if row is not None else None
                if row is None or path is None or not path.is_file():
                    raise jobs.JobError("invalid_input", "A reference file is no longer in the library. Add it again, then try again.")
                url = await _retry(
                    lambda: self.provider.upload(path, row["mime"], _upload_name(row)),
                    provider_id=self.pid, tries=UPLOAD_TRIES, timeout=UPLOAD_TIMEOUT,
                )
                if not isinstance(url, str) or not url.strip():
                    raise _error(Problem("provider", f"{self.name} did not return an address for an uploaded file."), self.pid)
                remember_url(self.pid, media_id, url)
            urls[media_id] = url
        return _fill(self.call["body"], urls)

    async def send(self, body: dict) -> Submission:
        attempt = 0
        while True:
            attempt += 1
            try:
                return await asyncio.wait_for(self.provider.submit(self.call["route"], body), SUBMIT_TIMEOUT)
            except Exception as exc:
                problem = _problem(exc, self.pid)
                if attempt >= SUBMIT_TRIES or not _unsent(problem):
                    if problem.category in ("network", "timeout") and not problem.message.strip():
                        problem.message = (
                            f"formcraft lost the connection while sending this to {self.name}, so it cannot tell whether {self.name} received it. "
                            f"It was not sent again, to avoid being charged twice. Check your {self.name} dashboard, then try again."
                        )
                    raise _error(problem, self.pid) from None
                wait = problem.retry_after if problem.retry_after else RETRY_DELAYS[min(attempt - 1, len(RETRY_DELAYS) - 1)]
                await asyncio.sleep(min(max(wait, 0.0), MAX_WAIT))
                self.show(stage="sending", sendAttempt=attempt + 1, sendAttempts=SUBMIT_TRIES)

    async def submit(self, body: dict) -> Submission:
        self.remote["phase"] = "submitting"
        self.remote["submitStartedAt"] = time.time()
        self.save()
        self.show(stage="sending", queuePosition=None, sendAttempt=1, sendAttempts=SUBMIT_TRIES)
        self.pending = asyncio.ensure_future(self.send(body))
        self.pending.add_done_callback(lambda future: future.cancelled() or future.exception())
        sub = await asyncio.shield(self.pending)
        self.record_handles(sub)
        self.show(stage="queued", queuePosition=None, sendAttempt=None, sendAttempts=None)
        return sub

    def record_handles(self, sub: Submission) -> None:
        self.remote["handles"] = sub.handles
        self.seen = json.dumps(sub.handles, sort_keys=True)
        self.remote["requestId"] = sub.request_id
        self.remote["phase"] = "submitted"
        self.remote["submittedAt"] = time.time()
        self.save()

    async def wait(self, sub: Submission) -> None:
        started = float(self.remote.get("submittedAt") or time.time())
        failures = 0
        down_since = 0.0
        late = 0
        while True:
            try:
                status = await asyncio.wait_for(self.provider.status(sub), STATUS_TIMEOUT)
            except Exception as exc:
                problem = _problem(exc, self.pid)
                if not _transient(problem):
                    if problem.category == "not_found":
                        problem.message = ""
                    raise _error(problem, self.pid) from None
                failures += 1
                down_since = down_since or time.monotonic()
                if failures >= STATUS_MIN_FAILURES and time.monotonic() - down_since >= STATUS_OUTAGE_SEC:
                    raise jobs.JobError(
                        "network",
                        f"formcraft lost contact with {self.name}. The request may still finish there; check your {self.name} dashboard before trying again.",
                    ) from None
                await asyncio.sleep(min(problem.retry_after or STATUS_DELAYS[min(failures, len(STATUS_DELAYS)) - 1], MAX_WAIT))
                continue
            failures = 0
            down_since = 0.0
            self.keep(sub)
            if status.state == "failed":
                raise _error(_problem(status.error, self.pid) if status.error is not None else Problem("provider", ""), self.pid)
            if status.state == "done":
                return
            if status.state == "queued":
                self.show(stage="queued", queuePosition=status.queue_position)
            else:
                self.show(stage="generating", queuePosition=None)
            if status.progress is not None and not self.detached:
                self.ctx.progress(status.progress)
            delay, late = poll_delay(time.time() - started, late)
            await asyncio.sleep(delay)

    async def collect(self, sub: Submission) -> None:
        self.show(stage="saving", queuePosition=None)
        urls = self.remote.get("outputs")
        if not urls:
            outputs = self.call.get("outputs") or {}
            try:
                raw = await _retry(lambda: self.provider.result(sub), provider_id=self.pid, tries=RESULT_TRIES, timeout=RESULT_TIMEOUT)
            except jobs.JobError as err:
                if err.category == "not_found":
                    raise _error(Problem("not_found", ""), self.pid) from None
                raise
            self.keep(sub)
            urls = extract(raw, outputs.get("paths"))
            if outputs.get("pick") == "first":
                urls = urls[:1]
            if not urls:
                raise _error(Problem("provider", f"{self.name} finished but sent back no file. Try again."), self.pid)
            self.remote["outputs"] = urls
            self.remote["extra"] = extract(raw, outputs.get("extra"))
            if self.pid == "worldlabs" and self.kind == "splat":
                self.remote["world"] = worlds.describe(raw)
            self.save()
            flags = raw.get("has_nsfw_concepts") if isinstance(raw, dict) else None
            if isinstance(flags, list) and any(flag is True for flag in flags):
                events.warn(f"The safety checker on {self.name} replaced an image from {self.call.get('label') or 'this model'} with a blank one.")
        saved = self.remote.setdefault("saved", {})
        for index, url in enumerate(urls):
            if str(index) in saved:
                continue
            item = await self.fetch(url, index)
            saved[str(index)] = item["id"]
            if not self.detached:
                self.ctx.add_result(item["id"])
            self.save()
        await self.keep_world(saved.get("0"))

    async def keep_world(self, main_id: str | None) -> None:
        info = self.remote.get("world")
        if not isinstance(info, dict) or not info.get("urls") or not main_id:
            return
        linked = self.remote.setdefault("worldLinked", {})
        prompt = str(self.ctx.payload.get("request", {}).get("prompt") or "") or None
        saved, failed = await worlds.keep(
            self.provider, info, main_id, cancel=self.flag, job_id=self.ctx.job_id, prompt=prompt, linked=linked, checkpoint=self.save,
        )
        try:
            await asyncio.to_thread(worlds.seal, main_id, info, linked)
        except ApiError:
            return
        if failed:
            events.warn(
                f"The world was saved, but {len(failed)} of its other files could not be downloaded. {failed[0][2]} "
                "Open the world and choose Complete to fetch them again."
            )

    async def fetch(self, url: str, index: int) -> dict:
        dest = incoming_dir() / f"{self.ctx.job_id}-{index}.part"

        async def get() -> None:
            dest.unlink(missing_ok=True)
            await self.provider.download(url, dest, self.flag)

        try:
            try:
                await _retry(get, provider_id=self.pid, tries=DOWNLOAD_TRIES, timeout=DOWNLOAD_TIMEOUT)
            except jobs.JobError as err:
                raise jobs.JobError(err.category, f"{self.name} made the file, but formcraft could not download it. {err.message}") from None
            name = _file_name(str(self.call.get("label") or ""), str(self.ctx.payload.get("request", {}).get("prompt") or ""), url, self.kind)
            prompt = str(self.ctx.payload.get("request", {}).get("prompt") or "") or None
            try:
                item, created = await asyncio.to_thread(media.add_generated, dest, name, job_id=self.ctx.job_id, prompt=prompt, cancel=self.flag)
                if not created and item.get("jobId") != self.ctx.job_id:
                    events.warn(f"{self.call.get('label') or self.name} returned a file that is already in your library, so no second copy was made. It is shown under the earlier run.")
            except media.ImportCancelled:
                raise asyncio.CancelledError() from None
            except ApiError as err:
                raise jobs.JobError("provider", f"The file from {self.name} could not be saved to the library: {err.message}") from None
            except OSError as err:
                raise jobs.JobError("provider", f"The file from {self.name} could not be saved to the library: {err.strerror or 'disk error'}.") from None
            return item
        finally:
            dest.unlink(missing_ok=True)

    async def stop_remote(self, sub: Submission) -> bool:
        try:
            return bool(await asyncio.wait_for(self.provider.cancel(sub), CANCEL_TIMEOUT))
        except Exception as exc:
            log.warning("could not cancel a %s request: %s", self.pid, type(exc).__name__)
            return False

    async def interrupted(self) -> None:
        why = _why(self.ctx)
        sub = self.submission()
        if sub is None and self.pending is not None:
            await asyncio.wait({self.pending}, timeout=SUBMIT_GRACE)
            if self.pending.done() and not self.pending.cancelled() and self.pending.exception() is None:
                sub = self.pending.result()
                self.record_handles(sub)
            elif not self.pending.done() and why != "shutdown":
                self.pending.add_done_callback(self.cancel_late)
        if sub is None or why == "shutdown":
            return
        if await self.stop_remote(sub) or why != "user":
            return
        self.salvage(sub)

    def cancel_late(self, future: asyncio.Future) -> None:
        if future.cancelled() or future.exception() is not None:
            return
        task = asyncio.ensure_future(self.stop_remote(future.result()))
        _background.add(task)
        task.add_done_callback(_background.discard)

    def salvage(self, sub: Submission) -> None:
        clone = Pass(self.ctx, detached=True)
        task = asyncio.ensure_future(clone.finish(sub))
        _background.add(task)
        task.add_done_callback(_background.discard)

    async def finish(self, sub: Submission) -> None:
        label = self.call.get("label") or "A run"
        try:
            async with asyncio.timeout(SALVAGE_SEC.get(self.kind, 600)):
                await self.wait(sub)
                await self.collect(sub)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.info("a cancelled %s request ended without files (%s)", self.pid, type(exc).__name__)
            return
        events.warn(f"{label} finished before {self.name} could stop it. Its files were saved to your library.")


class GenerationRunner(jobs.Runner):
    lane = "remote"
    resumable = True
    max_attempts = 1
    auto_download = True

    def __init__(self, kind: str) -> None:
        self.kind = f"gen.{kind}"

    def validate(self, payload: dict) -> None:
        remote = payload.get("remote")
        call = remote.get("call") if isinstance(remote, dict) else None
        if not isinstance(call, dict):
            raise jobs.JobError("invalid_input", "payload.remote.call is required.")
        if call.get("provider") not in PROVIDER_NAMES:
            raise jobs.JobError("invalid_input", "payload.remote.call.provider must be fal or worldlabs.")
        if not isinstance(call.get("route"), str) or not call["route"].strip():
            raise jobs.JobError("invalid_input", "payload.remote.call.route is required.")
        if not isinstance(call.get("body"), dict):
            raise jobs.JobError("invalid_input", "payload.remote.call.body must be an object.")
        outputs = call.get("outputs")
        if not isinstance(outputs, dict) or not isinstance(outputs.get("paths"), list) or not outputs["paths"]:
            raise jobs.JobError("invalid_input", "payload.remote.call.outputs.paths is required.")

    async def run(self, ctx: jobs.JobContext) -> None:
        try:
            run = Pass(ctx)
        except Exception:
            log.exception("no client for the provider of job %s", ctx.job_id)
            raise jobs.JobError("provider", "This build has no client for that provider.") from None
        try:
            await run.go()
        except asyncio.CancelledError:
            try:
                await run.interrupted()
            except Exception:
                log.exception("job %s could not be stopped cleanly at the provider", ctx.job_id)
            raise
        except jobs.JobError as err:
            if err.category == "invalid_input":
                ids: list[str] = []
                _media_ids(run.call["body"], ids)
                forget_urls(run.pid, ids)
            raise


def register_all() -> None:
    for kind in KINDS:
        jobs.register(GenerationRunner(kind))


def _request_copy(request: dict) -> dict:
    return {key: value for key, value in request.items() if key != "clientRequestId"}


def create_jobs(request: dict, public: dict, calls: list[dict], client_request_id: str | None) -> list[dict]:
    payloads = []
    for index, call in enumerate(calls):
        kind = call.get("kind")
        if kind not in KINDS:
            raise ApiError(500, "internal_error", "The request planner returned a job formcraft cannot run.")
        payloads.append((kind, call, {
            "page": request.get("page"),
            "request": _request_copy(request),
            "label": call.get("label"),
            "expectedSec": call.get("expectedSec"),
            "queuePosition": None,
            "stage": None,
            "remote": {
                "call": dict(call),
                "clientRequestId": client_request_id,
                "cost": public.get("cost"),
                "warnings": public.get("warnings") or [],
                "index": index,
                "of": len(calls),
            },
        }))
    for _, _, payload in payloads:
        if len(json.dumps(payload).encode("utf-8")) > jobs.MAX_PAYLOAD_BYTES - 4096:
            raise ApiError(400, "plan_invalid", "That request is too large to send. Shorten the prompt or use fewer files.")
    created = []
    for kind, call, payload in payloads:
        created.append(jobs.create(
            kind=f"gen.{kind}",
            title=str(call.get("label") or request.get("model") or kind),
            provider=call.get("provider"),
            model=request.get("model"),
            subscriber_id=request.get("subscriberId"),
            payload=payload,
            timeout_sec=TIMEOUT_SEC[kind],
        ))
    return created


def replay(client_request_id: str) -> dict | None:
    rows = db.many(
        "SELECT * FROM jobs WHERE created_at >= ? AND json_extract(payload, '$.remote.clientRequestId') = ? ORDER BY seq ASC",
        (db.iso_after(-REPLAY_SEC), client_request_id),
    )
    if not rows:
        return None
    found = [jobs.to_job(row) for row in rows]
    first = found[0]["payload"].get("remote") or {}
    return {"jobs": found, "cost": first.get("cost"), "warnings": first.get("warnings") or []}

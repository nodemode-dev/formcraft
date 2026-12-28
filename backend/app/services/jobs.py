from __future__ import annotations

import asyncio
import json
import logging
import threading
import time
import uuid
from typing import Iterable

from app.core import db
from app.core.errors import ApiError
from app.services import events

log = logging.getLogger("formcraft.jobs")

STATUSES = ("queued", "running", "succeeded", "failed", "cancelled", "timed_out")
TERMINAL = frozenset({"succeeded", "failed", "cancelled", "timed_out"})
TRANSITIONS = {
    "queued": frozenset({"running", "cancelled", "failed"}),
    "running": frozenset({"queued", "succeeded", "failed", "cancelled", "timed_out"}),
}
RESUMABLE = frozenset({"network", "unavailable", "timeout", "rate_limited", "auth", "provider", "internal"})
DEFAULT_TIMEOUT_SEC = 1800
MAX_TIMEOUT_SEC = 7 * 24 * 3600
MAX_PAYLOAD_BYTES = 256 * 1024
LANE_LIMITS = {"local": 4, "remote": 24}
QUEUE_SCAN = 200
MESSAGE_LIMIT = 255
LIST_LIMIT = 500
CANCEL_WAIT_SEC = 5
STOP_WAIT_SEC = 5
PROGRESS_GAP_SEC = 0.4
IDLE_WAKE_SEC = 30


class JobError(Exception):
    def __init__(self, category: str, message: str) -> None:
        super().__init__(message)
        self.category = category
        self.message = message


class RetryableJobError(JobError):
    def __init__(self, category: str, message: str, delay_sec: float = 5.0) -> None:
        super().__init__(category, message)
        self.delay_sec = delay_sec


class Runner:
    kind = ""
    lane = "local"
    resumable = False
    max_attempts = 1
    auto_download = True

    def validate(self, payload: dict) -> None:
        return None

    async def run(self, ctx: "JobContext") -> None:
        raise NotImplementedError


_runners: dict[str, Runner] = {}
_finalizers: list = []


def add_finalizer(fn) -> None:
    if fn not in _finalizers:
        _finalizers.append(fn)


def register(runner: Runner) -> None:
    _runners[runner.kind] = runner


def runner_for(kind: str) -> Runner | None:
    return _runners.get(kind)


def kinds() -> list[str]:
    return sorted(_runners)


def short(text: str, limit: int = MESSAGE_LIMIT) -> str:
    text = " ".join(str(text).split())
    return text if len(text) <= limit else text[:limit]


def _loads(text: str | None, default):
    try:
        return json.loads(text) if text else default
    except ValueError:
        return default


def to_job(row) -> dict:
    error = {"category": row["error_category"], "message": row["error_message"] or ""} if row["error_category"] else None
    return {
        "id": row["id"],
        "kind": row["kind"],
        "title": row["title"],
        "status": row["status"],
        "provider": row["provider"],
        "model": row["model"],
        "progress": row["progress"],
        "attempts": row["attempts"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "startedAt": row["started_at"],
        "finishedAt": row["finished_at"],
        "timeoutAt": row["timeout_at"],
        "error": error,
        "subscriberId": row["subscriber_id"],
        "payload": _loads(row["payload"], {}),
        "results": _loads(row["results"], []),
        "dismissed": bool(row["dismissed"]),
    }


def get(job_id: str) -> dict | None:
    row = db.one("SELECT * FROM jobs WHERE id = ?", (job_id,))
    return to_job(row) if row else None


def list_jobs(include_dismissed: bool = False, limit: int = LIST_LIMIT) -> list[dict]:
    where = "" if include_dismissed else " WHERE dismissed = 0"
    rows = db.many(f"SELECT * FROM jobs{where} ORDER BY created_at DESC, seq DESC LIMIT ?", (limit,))
    jobs = []
    for row in rows:
        try:
            jobs.append(to_job(row))
        except Exception:
            log.exception("job %s could not be read and was left out of the list", row["id"])
    return jobs


def _emit(job: dict) -> dict:
    events.publish("job", job)
    return job


def insert(kind: str, title: str, provider: str | None, model: str | None, subscriber_id: str | None, payload: dict, timeout_sec: int | None) -> dict:
    job_id = "job_" + uuid.uuid4().hex[:16]
    now = db.now_iso()
    with db.tx() as c:
        c.execute(
            "INSERT INTO jobs (id, kind, title, status, provider, model, attempts, created_at, updated_at, timeout_sec, subscriber_id, payload) "
            "VALUES (?, ?, ?, 'queued', ?, ?, 0, ?, ?, ?, ?, ?)",
            (job_id, kind, title, provider, model, now, now, timeout_sec, subscriber_id, json.dumps(payload)),
        )
        row = c.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
    return to_job(row)


def transition(job_id: str, to: str, sources: Iterable[str] | None = None, **cols) -> dict | None:
    allowed = [state for state, targets in TRANSITIONS.items() if to in targets]
    if sources is not None:
        allowed = [state for state in allowed if state in set(sources)]
    if not allowed:
        return None
    now = db.now_iso()
    sets = {"status": to, "updated_at": now, **cols}
    if to in TERMINAL:
        sets.setdefault("finished_at", now)
    names = ", ".join(f"{name} = ?" for name in sets)
    marks = ", ".join("?" for _ in allowed)
    with db.tx() as c:
        changed = c.execute(f"UPDATE jobs SET {names} WHERE id = ? AND status IN ({marks})", (*sets.values(), job_id, *allowed)).rowcount
        if not changed:
            return None
        row = c.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
    return _emit(to_job(row))


def set_progress(job_id: str, value: float) -> dict | None:
    with db.tx() as c:
        changed = c.execute("UPDATE jobs SET progress = ?, updated_at = ? WHERE id = ? AND status = 'running'", (value, db.now_iso(), job_id)).rowcount
        row = c.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone() if changed else None
    return _emit(to_job(row)) if row else None


def store_results(job_id: str, results: list[str]) -> dict | None:
    with db.tx() as c:
        changed = c.execute("UPDATE jobs SET results = ?, updated_at = ? WHERE id = ? AND status = 'running'", (json.dumps(results), db.now_iso(), job_id)).rowcount
        row = c.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone() if changed else None
    return _emit(to_job(row)) if row else None


def record_payload(job_id: str, key: str, value) -> None:
    with db.tx() as c:
        row = c.execute("SELECT payload FROM jobs WHERE id = ?", (job_id,)).fetchone()
        if row is None:
            return
        payload = _loads(row["payload"], {})
        payload[key] = value
        c.execute("UPDATE jobs SET payload = ?, updated_at = ? WHERE id = ?", (json.dumps(payload), db.now_iso(), job_id))


def dismiss(job_id: str) -> dict | None:
    with db.tx() as c:
        changed = c.execute("UPDATE jobs SET dismissed = 1, updated_at = ? WHERE id = ?", (db.now_iso(), job_id)).rowcount
        row = c.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone() if changed else None
    return _emit(to_job(row)) if row else None


def resume(job_id: str) -> dict | None:
    job = get(job_id)
    if job is None:
        return None
    remote = job["payload"].get("remote") or {}
    # without both of these the runner would send, and bill, a new request
    sent = bool(remote.get("requestId")) and isinstance(remote.get("handles"), dict)
    changed = 0
    if job["kind"].startswith("gen.") and sent and not remote.get("refused") and (job["error"] or {}).get("category") in RESUMABLE:
        with db.tx() as c:
            changed = c.execute(
                "UPDATE jobs SET status = 'queued', dismissed = 0, updated_at = ?, started_at = NULL, finished_at = NULL, timeout_at = NULL, "
                "progress = NULL, retry_at = NULL, error_category = NULL, error_message = NULL WHERE id = ? AND status IN ('failed', 'timed_out')",
                (db.now_iso(), job_id),
            ).rowcount
    if not changed:
        raise ApiError(409, "not_resumable", "The result of this run cannot be fetched again.")
    job = _emit(get(job_id))
    manager.poke()
    return job


def dismiss_finished() -> int:
    marks = ", ".join("?" for _ in TERMINAL)
    with db.tx() as c:
        ids = [r["id"] for r in c.execute(f"SELECT id FROM jobs WHERE dismissed = 0 AND status IN ({marks})", tuple(TERMINAL)).fetchall()]
        now = db.now_iso()
        for job_id in ids:
            c.execute("UPDATE jobs SET dismissed = 1, updated_at = ? WHERE id = ?", (now, job_id))
        rows = [c.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone() for job_id in ids]
    for row in rows:
        _emit(to_job(row))
    return len(ids)


def recover() -> dict:
    resumed = interrupted = 0
    for row in db.many("SELECT id, kind FROM jobs WHERE status = 'running'"):
        runner = _runners.get(row["kind"])
        if runner is not None and runner.resumable:
            if transition(row["id"], "queued", started_at=None, timeout_at=None, progress=None, retry_at=None):
                resumed += 1
        elif transition(row["id"], "failed", error_category="interrupted", error_message="The engine stopped while this job was running."):
            interrupted += 1
    waiting = db.one("SELECT COUNT(*) AS n FROM jobs WHERE status = 'queued'")["n"]
    log.info("job recovery: %s interrupted, %s resumed, %s queued", interrupted, resumed, waiting)
    return {"interrupted": interrupted, "resumed": resumed, "queued": waiting}


def create(*, kind: str, title: str, provider: str | None, model: str | None, subscriber_id: str | None, payload: dict, timeout_sec: int | None) -> dict:
    runner = _runners.get(kind)
    if runner is None:
        raise ApiError(400, "unknown_kind", f"formcraft has no runner for jobs of kind '{short(kind, 60)}'.")
    if len(json.dumps(payload).encode("utf-8")) > MAX_PAYLOAD_BYTES:
        raise ApiError(400, "payload_too_large", "The job payload is larger than 256 KB.")
    if timeout_sec is not None and not 1 <= timeout_sec <= MAX_TIMEOUT_SEC:
        raise ApiError(400, "invalid_timeout", "timeoutSec must be between 1 second and 7 days.")
    try:
        runner.validate(payload)
    except JobError as err:
        raise ApiError(400, "invalid_payload", err.message) from None
    job = insert(kind, short(title or kind, 200), short(provider, 100) if provider else None, short(model, 200) if model else None, short(subscriber_id, 200) if subscriber_id else None, payload, timeout_sec)
    _emit(job)
    manager.poke()
    return job


class JobContext:
    def __init__(self, job: dict) -> None:
        self.job_id: str = job["id"]
        self.kind: str = job["kind"]
        self.payload: dict = job["payload"]
        self.attempt: int = job["attempts"]
        self.provider: str | None = job["provider"]
        self.model: str | None = job["model"]
        self.cancel_flag = threading.Event()
        self.results: list[str] = list(job["results"])
        self._last_value: float | None = None
        self._last_at = 0.0

    @property
    def cancelled(self) -> bool:
        return self.cancel_flag.is_set()

    def progress(self, value: float) -> None:
        value = min(1.0, max(0.0, float(value)))
        moment = time.monotonic()
        if value == self._last_value:
            return
        if value < 1.0 and moment - self._last_at < PROGRESS_GAP_SEC:
            return
        self._last_value = value
        self._last_at = moment
        set_progress(self.job_id, value)

    def add_result(self, media_id: str) -> None:
        if media_id in self.results:
            return
        self.results.append(media_id)
        store_results(self.job_id, self.results)

    def record(self, key: str, value) -> None:
        self.payload[key] = value
        record_payload(self.job_id, key, value)


class JobManager:
    def __init__(self) -> None:
        self._tasks: dict[str, asyncio.Task] = {}
        self._contexts: dict[str, JobContext] = {}
        self._cancel_requested: set[str] = set()
        self._wake: asyncio.Event | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._dispatcher: asyncio.Task | None = None
        self._stopping = False

    async def start(self) -> None:
        self._loop = asyncio.get_running_loop()
        self._wake = asyncio.Event()
        self._stopping = False
        recover()
        self._dispatcher = asyncio.create_task(self._dispatch(), name="formcraft-dispatch")

    async def stop(self) -> None:
        self._stopping = True
        for ctx in list(self._contexts.values()):
            ctx.cancel_flag.set()
        tasks = list(self._tasks.values())
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.wait(tasks, timeout=STOP_WAIT_SEC)
        if self._dispatcher is not None:
            self._dispatcher.cancel()
            await asyncio.wait({self._dispatcher}, timeout=2)

    def poke(self) -> None:
        loop, wake = self._loop, self._wake
        if loop is None or wake is None or loop.is_closed():
            return
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if running is loop:
            wake.set()
        else:
            loop.call_soon_threadsafe(wake.set)

    def running_ids(self) -> list[str]:
        return list(self._tasks)

    async def _dispatch(self) -> None:
        assert self._wake is not None
        while not self._stopping:
            self._wake.clear()
            try:
                self._start_ready()
            except Exception:
                log.exception("the job dispatcher failed to start queued jobs")
            try:
                await asyncio.wait_for(self._wake.wait(), timeout=self._next_delay())
            except asyncio.TimeoutError:
                pass

    def _next_delay(self) -> float:
        row = db.one("SELECT MIN(retry_at) AS due FROM jobs WHERE status = 'queued' AND retry_at IS NOT NULL")
        if row and row["due"]:
            wait = (db.parse_iso(row["due"]) - db.parse_iso(db.now_iso())).total_seconds()
            return max(0.05, min(wait, IDLE_WAKE_SEC))
        return IDLE_WAKE_SEC

    def _start_ready(self) -> None:
        busy = {lane: 0 for lane in LANE_LIMITS}
        for ctx in self._contexts.values():
            owner = _runners.get(ctx.kind)
            lane = owner.lane if owner is not None and owner.lane in LANE_LIMITS else "local"
            busy[lane] += 1
        if all(busy[lane] >= limit for lane, limit in LANE_LIMITS.items()):
            return
        rows = db.many(
            "SELECT * FROM jobs WHERE status = 'queued' AND (retry_at IS NULL OR retry_at <= ?) ORDER BY seq ASC LIMIT ?",
            (db.now_iso(), QUEUE_SCAN),
        )
        for row in rows:
            queued = to_job(row)
            runner = _runners.get(queued["kind"])
            if runner is None:
                transition(queued["id"], "failed", sources=("queued",), error_category="unsupported_kind", error_message=short(f"This build cannot run jobs of kind '{queued['kind']}'."))
                continue
            lane = runner.lane if runner.lane in LANE_LIMITS else "local"
            if busy[lane] >= LANE_LIMITS[lane]:
                continue
            busy[lane] += 1
            timeout_sec = row["timeout_sec"] or DEFAULT_TIMEOUT_SEC
            started = transition(
                queued["id"], "running", sources=("queued",),
                attempts=queued["attempts"] + 1, started_at=db.now_iso(), timeout_at=db.iso_after(timeout_sec),
                progress=None, retry_at=None, error_category=None, error_message=None,
            )
            if started is None:
                continue
            ctx = JobContext(started)
            task = asyncio.create_task(self._execute(started, runner, ctx, timeout_sec), name=f"formcraft-job-{started['id']}")
            self._contexts[started["id"]] = ctx
            self._tasks[started["id"]] = task
            task.add_done_callback(lambda _t, job_id=started["id"]: self._done(job_id))

    def _done(self, job_id: str) -> None:
        self._tasks.pop(job_id, None)
        self._contexts.pop(job_id, None)
        self._cancel_requested.discard(job_id)
        self.poke()

    def _end(self, job_id: str, to: str, **cols) -> dict | None:
        return transition(job_id, to, sources=("running",), **cols)

    async def _execute(self, job: dict, runner: Runner, ctx: JobContext, timeout_sec: int) -> None:
        job_id = job["id"]
        guard = asyncio.timeout(timeout_sec)
        try:
            async with guard:
                await runner.run(ctx)
            if job_id not in self._cancel_requested:
                for finalize in list(_finalizers):
                    await finalize(ctx, runner)
        except asyncio.CancelledError:
            if self._stopping:
                raise
            self._end(job_id, "cancelled")
        except TimeoutError as exc:
            if guard.expired():
                self._end(job_id, "timed_out", error_category="timeout", error_message=short(f"The job did not finish within {timeout_sec} seconds and was stopped."))
            else:
                self._end(job_id, "failed", error_category="timeout", error_message=short(str(exc) or "The provider timed out."))
        except RetryableJobError as err:
            if job["attempts"] < runner.max_attempts and not self._stopping:
                self._end(job_id, "queued", retry_at=db.iso_after(err.delay_sec), started_at=None, timeout_at=None, error_category=err.category, error_message=short(err.message))
            else:
                self._end(job_id, "failed", error_category=err.category, error_message=short(err.message))
        except JobError as err:
            self._end(job_id, "failed", error_category=err.category, error_message=short(err.message))
        except Exception as exc:
            log.exception("job %s (%s) failed unexpectedly", job_id, job["kind"])
            self._end(job_id, "failed", error_category="internal", error_message=short(f"Unexpected error: {exc}"))
        else:
            if job_id in self._cancel_requested:
                self._end(job_id, "cancelled")
            else:
                self._end(job_id, "succeeded", progress=1.0)
        finally:
            ctx.cancel_flag.set()

    async def cancel(self, job_id: str) -> dict | None:
        current = get(job_id)
        if current is None or current["status"] in TERMINAL:
            return current
        if current["status"] == "queued":
            ended = transition(job_id, "cancelled", sources=("queued",))
            if ended is not None:
                return ended
        task, ctx = self._tasks.get(job_id), self._contexts.get(job_id)
        if task is None or ctx is None:
            return transition(job_id, "cancelled", sources=("running",)) or get(job_id)
        self._cancel_requested.add(job_id)
        ctx.cancel_flag.set()
        task.cancel()
        await asyncio.wait({task}, timeout=CANCEL_WAIT_SEC)
        if not task.done():
            log.warning("job %s did not stop within %s seconds of cancel; recorded as cancelled", job_id, CANCEL_WAIT_SEC)
            transition(job_id, "cancelled", sources=("running",))
        return get(job_id)


manager = JobManager()

from __future__ import annotations

import asyncio
import collections
import contextlib
import logging
import os
import subprocess
import threading
import time
import uuid
from typing import AsyncIterator

from app.core.errors import ApiError
from app.services import binaries, encoders, ffmpeg_fetch, ffmpeg_run, media

log = logging.getLogger("formcraft.encode")

MAX_SESSIONS = 6
IDLE_SECONDS = 600.0
STALE_SECONDS = 90.0
SWEEP_SECONDS = 15.0
FINISH_SECONDS = 300
MIN_EDGE = 64
MAX_EDGE = 4096
MAX_FPS = 120
MAX_FRAMES = 18000
FLUSH_BYTES = 1 << 20
TAIL_LINES = 12
TAIL_CHARS = 300
DEFAULT_NAME = "Scene video"
GONE = "That recording session is not open. It was cancelled, it expired after ten minutes without frames, or the encoder failed."


class EncoderStopped(Exception):
    pass


def idle_seconds() -> float:
    try:
        value = float(os.environ.get("FORMCRAFT_ENCODE_IDLE_SEC", ""))
    except ValueError:
        return IDLE_SECONDS
    return value if value >= 1 else IDLE_SECONDS


class Session:
    def __init__(self, session_id: str, width: int, height: int, fps: int, frames: int, name: str, found: ffmpeg_fetch.Found, profile: encoders.Profile) -> None:
        self.id = session_id
        self.width, self.height, self.fps, self.frames = width, height, fps, frames
        self.name = name
        self.frame_bytes = width * height * 4
        self.received = 0
        self.reason = ""
        self.touched = time.monotonic()
        self.tail: collections.deque[str] = collections.deque(maxlen=TAIL_LINES)
        self._state = threading.Lock()
        self._busy = False
        self.part = media._tmp_path()
        args = encoders.command(found, profile, width, height, fps, ["-movflags", "+faststart", "-f", "mp4", str(self.part)])
        self.proc = subprocess.Popen(
            args, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, env=ffmpeg_fetch.run_env(found.libs),
            creationflags=ffmpeg_fetch.NO_WINDOW,
        )
        self.reader = threading.Thread(target=self._drain, name="encode-stderr", daemon=True)
        self.reader.start()

    def _drain(self) -> None:
        try:
            for raw in self.proc.stderr:
                line = raw.decode("utf-8", "replace").strip()
                if line:
                    self.tail.append(line)
        except (OSError, ValueError):
            return

    def touch(self) -> None:
        self.touched = time.monotonic()

    def claim(self) -> bool:
        with self._state:
            if self._busy:
                return False
            self._busy = True
            return True

    def release(self) -> None:
        with self._state:
            self._busy = False

    def write(self, data: bytes) -> None:
        try:
            self.proc.stdin.write(data)
            self.proc.stdin.flush()
        except (OSError, ValueError):
            raise EncoderStopped() from None

    def failure(self, lead: str) -> str:
        self.reader.join(timeout=2)
        detail = " ".join(list(self.tail)[-3:]).replace(str(self.part), "the output file")
        detail = detail[-TAIL_CHARS:].strip()
        return f"{lead}: {detail}." if detail else f"{lead}."

    def kill(self) -> None:
        with contextlib.suppress(OSError):
            self.proc.kill()
        with contextlib.suppress(Exception):
            self.proc.wait(timeout=5)
        with contextlib.suppress(Exception):
            self.proc.stdin.close()
        self.part.unlink(missing_ok=True)


_sessions: dict[str, Session] = {}
_lock = threading.Lock()
_sweeper: threading.Thread | None = None


def _forget(session: Session) -> None:
    with _lock:
        _sessions.pop(session.id, None)


def _lookup(session_id: str) -> Session:
    with _lock:
        session = _sessions.get(session_id)
    if session is None:
        raise ApiError(404, "encode_not_found", GONE)
    return session


def _sweep() -> None:
    global _sweeper
    while True:
        limit = idle_seconds()
        time.sleep(min(SWEEP_SECONDS, max(0.5, limit / 4)))
        now = time.monotonic()
        with _lock:
            stale = [s for s in _sessions.values() if now - s.touched > limit]
            for session in stale:
                _sessions.pop(session.id, None)
        for session in stale:
            session.reason = "expired"
            session.kill()
            log.info("recording session %s expired after %.0f s without frames", session.id, limit)
        with _lock:
            if not _sessions:
                _sweeper = None
                return


def _ensure_sweeper() -> None:
    global _sweeper
    if _sweeper is None:
        _sweeper = threading.Thread(target=_sweep, name="encode-sweep", daemon=True)
        _sweeper.start()


def _title(raw) -> str:
    text = "".join(ch for ch in raw if ch >= " " and ch != "\x7f").strip() if isinstance(raw, str) else ""
    if text.lower().endswith(".mp4"):
        text = text[:-4].rstrip()
    return media.clean_name(f"{(text or DEFAULT_NAME)[:200]}.mp4")


def _dimension(label: str, value: int) -> None:
    if not MIN_EDGE <= value <= MAX_EDGE:
        raise ApiError(400, "invalid_size", f"The video {label} must be between {MIN_EDGE} and {MAX_EDGE} pixels.")
    if value % 2:
        raise ApiError(400, "invalid_size", f"The video {label} must be an even number of pixels (H.264 in yuv420p stores colour at half size).")


def open_session(width: int, height: int, fps: int, frames: int, name: str | None) -> str:
    _dimension("width", width)
    _dimension("height", height)
    if not 1 <= fps <= MAX_FPS:
        raise ApiError(400, "invalid_fps", f"fps must be a whole number from 1 to {MAX_FPS}.")
    if not 1 <= frames <= MAX_FRAMES:
        raise ApiError(400, "invalid_frames", f"frames must be a whole number from 1 to {MAX_FRAMES}.")
    choice = encoders.selected()
    if choice is None:
        why = "formcraft has no ffmpeg to encode with yet." if binaries.locate() is None else "The ffmpeg formcraft found has no H.264 encoder that works on this computer."
        raise ApiError(409, "no_video_encoder", f"{why} Video recording from the engine is not available.")
    found, profile = choice
    with _lock:
        now = time.monotonic()
        stale = [s for s in _sessions.values() if now - s.touched > STALE_SECONDS and not s._busy]
        for old in stale:
            _sessions.pop(old.id, None)
    for old in stale:
        old.reason = "expired"
        old.kill()
        log.info("recording session %s closed: no frames for %.0f s and a new recording started", old.id, STALE_SECONDS)
    with _lock:
        if len(_sessions) >= MAX_SESSIONS:
            raise ApiError(429, "encode_busy", "Too many recordings are being encoded at once. Finish or cancel one first.")
        try:
            session = Session("enc_" + uuid.uuid4().hex[:16], width, height, fps, frames, _title(name), found, profile)
        except OSError as exc:
            raise ApiError(500, "encode_failed", f"The encoder could not be started: {exc.strerror or 'unknown error'}.") from None
        _sessions[session.id] = session
        _ensure_sweeper()
    log.info("recording session %s opened: %dx%d, %d fps, %d frames, %s", session.id, width, height, fps, frames, profile.name)
    return session.id


async def feed(session_id: str, declared: str | None, chunks: AsyncIterator[bytes]) -> dict:
    session = _lookup(session_id)
    if declared is None:
        raise ApiError(411, "length_required", "Send the frames as one request with a Content-Length header.")
    try:
        size = int(declared)
    except ValueError:
        raise ApiError(400, "invalid_request", "The Content-Length header is not a number.") from None
    unit = f"One {session.width} x {session.height} RGBA frame is {session.frame_bytes} bytes."
    if size <= 0 or size % session.frame_bytes:
        raise ApiError(400, "ragged_frames", f"The body is {size} bytes, which is not a whole number of frames. {unit}")
    count = size // session.frame_bytes
    if session.received + count > session.frames:
        raise ApiError(400, "too_many_frames", f"This recording takes {session.frames} frames and {session.received} are in; {count} more do not fit.")
    if not session.claim():
        raise ApiError(409, "frames_in_progress", "Frames from another request are still being sent to this recording.")
    try:
        total, held, pending = 0, 0, []
        async for chunk in chunks:
            if not chunk:
                continue
            total += len(chunk)
            if total > size:
                raise ApiError(400, "ragged_frames", "The body is longer than its Content-Length.")
            pending.append(chunk)
            held += len(chunk)
            session.touch()
            if held >= FLUSH_BYTES:
                await asyncio.to_thread(session.write, b"".join(pending))
                pending, held = [], 0
        if held:
            await asyncio.to_thread(session.write, b"".join(pending))
        if total != size:
            raise ApiError(400, "ragged_frames", f"The body ended after {total} of {size} bytes.")
        session.received += count
        session.touch()
        return {"received": session.received}
    except EncoderStopped:
        _forget(session)
        session.kill()
        if session.reason == "cancelled":
            raise ApiError(409, "encode_cancelled", "This recording was cancelled.") from None
        raise ApiError(500, "encode_failed", session.failure("The encoder stopped while frames were being sent")) from None
    except BaseException:
        _forget(session)
        session.kill()
        raise
    finally:
        session.release()


def _verify(session: Session) -> None:
    found = binaries.locate()
    if found is None or found.ffprobe is None:
        if session.part.stat().st_size == 0:
            raise ApiError(500, "encode_failed", "The encoder wrote an empty file.")
        return
    info = ffmpeg_run.video_stream(session.part)
    if info is None:
        raise ApiError(500, "encode_failed", "The encoder wrote a file that cannot be read back, so it was not added to the library.")
    problems = []
    if info.get("codec_name") != "h264":
        problems.append(f"the codec is {info.get('codec_name')}, not H.264")
    if (info.get("width"), info.get("height")) != (session.width, session.height):
        problems.append(f"the size is {info.get('width')} x {info.get('height')}, not {session.width} x {session.height}")
    if info.get("pix_fmt") != "yuv420p":
        problems.append(f"the pixel format is {info.get('pix_fmt')}, not yuv420p")
    try:
        written = int(info.get("nb_read_packets") or info.get("nb_frames") or 0)
    except (TypeError, ValueError):
        written = 0
    if written != session.frames:
        problems.append(f"it holds {written} frames, not {session.frames}")
    if problems:
        raise ApiError(500, "encode_failed", "The encoder wrote a file that does not match the recording: " + "; ".join(problems) + ".")


def finish(session_id: str) -> dict:
    session = _lookup(session_id)
    if session.received != session.frames:
        raise ApiError(409, "encode_incomplete", f"{session.received} of {session.frames} frames were sent. Send the rest, or cancel the recording.")
    if not session.claim():
        raise ApiError(409, "frames_in_progress", "Frames are still being sent to this recording.")
    try:
        with contextlib.suppress(OSError, ValueError):
            session.proc.stdin.close()
        try:
            session.proc.wait(timeout=FINISH_SECONDS)
        except subprocess.TimeoutExpired:
            raise ApiError(500, "encode_failed", "The encoder did not finish in time.") from None
        if session.proc.returncode != 0:
            raise ApiError(500, "encode_failed", session.failure("The encoder stopped before it finished"))
        _verify(session)
        with open(session.part, "rb") as stream:
            item, _ = media.ingest(stream, session.name, salt=session.id)
        return media.fresh(item["id"])
    except ApiError:
        raise
    except OSError as exc:
        raise ApiError(500, "encode_failed", f"The video could not be read back: {exc.strerror or 'disk error'}.") from None
    finally:
        _forget(session)
        session.kill()
        session.release()


def cancel(session_id: str) -> None:
    with _lock:
        session = _sessions.pop(session_id, None)
    if session is not None:
        session.reason = "cancelled"
        session.kill()


def shutdown() -> None:
    with _lock:
        pending = list(_sessions.values())
        _sessions.clear()
    for session in pending:
        session.reason = "cancelled"
        session.kill()

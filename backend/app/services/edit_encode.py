from __future__ import annotations

import asyncio
import collections
import contextlib
import logging
import subprocess
import threading
import time
import uuid
from pathlib import Path
from typing import AsyncIterator

from app.core.errors import ApiError
from app.services import encode_sessions, encoders, ffmpeg_fetch, ffmpeg_run, media

log = logging.getLogger("formcraft.encode")

MAX_SESSIONS = 2
MIN_EDGE = 16
MAX_EDGE = 4096
MAX_FPS = 120
MAX_FRAMES = 108000
FRAME_BUDGET = 256 << 30
FLUSH_BYTES = 1 << 20
FINISH_SECONDS = 600
SWEEP_SECONDS = 5.0
IDLE_SECONDS = 60.0
AUDIO_SLACK = 5.0
TAIL_LINES = 12
TAIL_CHARS = 300
DEFAULT_NAME = "Edit export"
FORMATS = ("mp4", "webm")
QUALITIES = ("low", "medium", "high", "veryhigh")
SAMPLES = {"f32le": 8, "s16le": 4}
VIDEO_CODEC = {"mp4": "h264", "webm": "vp9"}
AUDIO_CODEC = {"mp4": "aac", "webm": "opus"}
BITS_PER_PIXEL = {"low": 0.08, "medium": 0.16, "high": 0.3, "veryhigh": 0.5}
MIN_RATE = 500_000
CRF_H264 = {"low": "28", "medium": "23", "high": "18", "veryhigh": "14"}
CRF_VP9 = {"low": "42", "medium": "35", "high": "30", "veryhigh": "24"}
AUDIO_RATE = {"aac": {"low": "96k", "medium": "128k", "high": "192k", "veryhigh": "256k"}, "opus": {"low": "64k", "medium": "96k", "high": "128k", "veryhigh": "192k"}}
GONE = "That export session is not open. It was cancelled, it expired after a minute without data, or the encoder failed."


class EncoderStopped(Exception):
    pass


def max_frames(width: int, height: int) -> int:
    return max(1, min(MAX_FRAMES, FRAME_BUDGET // (width * height * 4)))


def limits() -> dict:
    return {
        "minEdge": MIN_EDGE, "maxEdge": MAX_EDGE, "maxFps": MAX_FPS, "maxFrames": MAX_FRAMES, "frameBudgetBytes": FRAME_BUDGET,
        "maxSessions": MAX_SESSIONS, "qualities": list(QUALITIES),
        "audio": {"sampleRate": encoders.SAMPLE_RATE, "channels": 2, "formats": list(SAMPLES)},
    }


class Session:
    def __init__(self, session_id, width, height, fps_num, fps_den, frames, fmt, quality, has_audio, name, found, profile) -> None:
        self.id = session_id
        self.width, self.height, self.frames = width, height, frames
        self.fps_num, self.fps_den = fps_num, fps_den
        self.format, self.quality, self.has_audio, self.name = fmt, quality, has_audio, name
        self.found, self.profile = found, profile
        self.frame_bytes = width * height * 4
        self.received = 0
        self.audio_bytes = 0
        self.audio_format: str | None = None
        self.reason = ""
        self.finishing = False
        self.touched = time.monotonic()
        self.tail: collections.deque[str] = collections.deque(maxlen=TAIL_LINES)
        self._state = threading.Lock()
        self._busy: set[str] = set()
        self.video = media._tmp_path()
        self.audio = media._tmp_path()
        self.output = media._tmp_path()
        self.mux: subprocess.Popen | None = None
        self.proc = None
        try:
            self.proc = subprocess.Popen(
                self._video_command(), stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, env=ffmpeg_fetch.run_env(found.libs),
                creationflags=ffmpeg_fetch.NO_WINDOW,
            )
        except OSError:
            self._unlink()
            raise
        self.reader = threading.Thread(target=self._drain, name="edit-encode-stderr", daemon=True)
        self.reader.start()

    @property
    def rate(self) -> str:
        return f"{self.fps_num}/{self.fps_den}"

    @property
    def seconds(self) -> float:
        return self.frames * self.fps_den / self.fps_num

    def _head(self) -> list[str]:
        return [str(self.found.ffmpeg), "-hide_banner", "-loglevel", "error", "-nostats", "-nostdin"]

    def _tail_flags(self) -> list[str]:
        return ["-movflags", "+faststart", "-f", "mp4"] if self.format == "mp4" else ["-f", "webm"]

    def _video_command(self) -> list[str]:
        if self.format == "mp4":
            profile = self.profile
            args = [*self._head(), *profile.before]
            chain = f"{encoders.TO_VIDEO_RANGE},{profile.chain}"
            if profile.name == "libx264":
                codec = ["-c:v", "libx264", "-preset", "fast", "-crf", CRF_H264[self.quality]]
            else:
                wanted = int(self.width * self.height * self.fps_num / self.fps_den * BITS_PER_PIXEL[self.quality])
                codec = [*profile.codec, "-b:v", str(max(MIN_RATE, min(encoders.MAX_RATE, wanted)))]
        else:
            args = self._head()
            chain = f"{encoders.TO_VIDEO_RANGE},{encoders.VP9_CHAIN}"
            codec = [*encoders.VP9_CODEC, "-crf", CRF_VP9[self.quality]]
        args += ["-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{self.width}x{self.height}", "-framerate", self.rate, "-i", "pipe:0"]
        args += ["-an", "-sn", "-dn", "-vf", chain, *codec, *encoders.TAGS]
        return [*args, *self._tail_flags(), str(self.video if self.has_audio else self.output)]

    def mux_command(self) -> list[str]:
        key = AUDIO_CODEC[self.format]
        args = self._head()
        args += ["-i", str(self.video), "-f", self.audio_format or "f32le", "-ar", str(encoders.SAMPLE_RATE), "-ac", "2", "-i", str(self.audio)]
        args += ["-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", *encoders.AUDIO_CODECS[key], "-b:a", AUDIO_RATE[key][self.quality]]
        args += ["-af", "apad", "-t", f"{self.seconds:.6f}", *self._tail_flags(), str(self.output)]
        return args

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

    def claim(self, what: str) -> bool:
        with self._state:
            if what in self._busy:
                return False
            self._busy.add(what)
            return True

    def idle(self) -> bool:
        with self._state:
            return not self._busy

    def release(self, what: str) -> None:
        with self._state:
            self._busy.discard(what)

    def write(self, data: bytes) -> None:
        try:
            self.proc.stdin.write(data)
            self.proc.stdin.flush()
        except (OSError, ValueError):
            raise EncoderStopped() from None

    def failure(self, lead: str) -> str:
        self.reader.join(timeout=2)
        detail = " ".join(list(self.tail)[-3:])
        for path in (self.video, self.audio, self.output):
            detail = detail.replace(str(path), "the output file")
        detail = detail[-TAIL_CHARS:].strip()
        return f"{lead}: {detail}." if detail else f"{lead}."

    def _unlink(self) -> None:
        for path in (self.video, self.audio, self.output):
            path.unlink(missing_ok=True)

    def kill(self) -> None:
        for proc in (self.proc, self.mux):
            if proc is None:
                continue
            with contextlib.suppress(OSError):
                proc.kill()
            with contextlib.suppress(Exception):
                proc.wait(timeout=5)
        if self.proc is not None:
            with contextlib.suppress(Exception):
                self.proc.stdin.close()
        self._unlink()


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
        limit = min(IDLE_SECONDS, encode_sessions.idle_seconds())
        time.sleep(min(SWEEP_SECONDS, max(0.5, limit / 4)))
        now = time.monotonic()
        with _lock:
            stale = [s for s in _sessions.values() if not s.finishing and now - s.touched > limit]
            for session in stale:
                _sessions.pop(session.id, None)
        for session in stale:
            session.reason = "expired"
            session.kill()
            log.info("export session %s expired after %.0f s without data", session.id, limit)
        with _lock:
            if not _sessions:
                _sweeper = None
                return


def _ensure_sweeper() -> None:
    global _sweeper
    if _sweeper is None:
        _sweeper = threading.Thread(target=_sweep, name="edit-encode-sweep", daemon=True)
        _sweeper.start()


def _title(raw, fmt: str) -> str:
    text = "".join(ch for ch in raw if ch >= " " and ch != "\x7f").strip() if isinstance(raw, str) else ""
    if text.lower().endswith("." + fmt):
        text = text[: -len(fmt) - 1].rstrip()
    return media.clean_name(f"{(text or DEFAULT_NAME)[:200]}.{fmt}")


def _dimension(label: str, value: int) -> None:
    if not MIN_EDGE <= value <= MAX_EDGE:
        raise ApiError(400, "invalid_size", f"The video {label} must be between {MIN_EDGE} and {MAX_EDGE} pixels.")
    if value % 2:
        raise ApiError(400, "invalid_size", f"The video {label} must be an even number of pixels (the video stores colour at half size).")


def open_session(width: int, height: int, fps_num: int, fps_den: int, frames: int, fmt: str, quality: str, has_audio: bool, name: str | None) -> str:
    if fmt not in FORMATS:
        raise ApiError(400, "invalid_format", "format must be mp4 or webm.")
    if quality not in QUALITIES:
        raise ApiError(400, "invalid_quality", f"quality must be one of {', '.join(QUALITIES)}.")
    _dimension("width", width)
    _dimension("height", height)
    if fps_num < 1 or fps_den < 1 or fps_num > 1_000_000 or fps_den > 1_000_000 or fps_num / fps_den > MAX_FPS:
        raise ApiError(400, "invalid_fps", f"The frame rate must be a fraction of whole numbers from 1 to {MAX_FPS} frames per second.")
    cap = max_frames(width, height)
    if not 1 <= frames <= cap:
        raise ApiError(400, "invalid_frames", f"frames must be a whole number from 1 to {cap} at {width} x {height}.")
    if ffmpeg_fetch.locate() is None:
        raise ApiError(409, "no_video_encoder", encoders.NO_FFMPEG + " Video export from the engine is not available.")
    entry = encoders.edit_formats()[fmt]
    if not entry["available"]:
        raise ApiError(409, "no_video_encoder", entry["reason"])
    if has_audio and entry["audio"] is None:
        raise ApiError(409, "no_audio_encoder", entry["reason"])
    choice = encoders.selected() if fmt == "mp4" else None
    found = choice[0] if choice else ffmpeg_fetch.locate()
    if found is None or (fmt == "mp4" and choice is None):
        raise ApiError(409, "no_video_encoder", encoders.NO_FFMPEG)
    with _lock:
        if len(_sessions) >= MAX_SESSIONS:
            raise ApiError(429, "encode_busy", f"{MAX_SESSIONS} exports are already being encoded. Finish or cancel one first.")
        try:
            session = Session(
                "edt_" + uuid.uuid4().hex[:16], width, height, fps_num, fps_den, frames, fmt, quality, has_audio, _title(name, fmt), found,
                choice[1] if choice else None,
            )
        except OSError as exc:
            raise ApiError(500, "encode_failed", f"The encoder could not be started: {exc.strerror or 'unknown error'}.") from None
        _sessions[session.id] = session
        _ensure_sweeper()
    log.info("export session %s opened: %s %dx%d, %d/%d fps, %d frames, audio %s", session.id, fmt, width, height, fps_num, fps_den, frames, has_audio)
    return session.id


def _declared(declared: str | None) -> int:
    if declared is None:
        raise ApiError(411, "length_required", "Send the data as one request with a Content-Length header.")
    try:
        return int(declared)
    except ValueError:
        raise ApiError(400, "invalid_request", "The Content-Length header is not a number.") from None


async def feed(session_id: str, declared: str | None, chunks: AsyncIterator[bytes]) -> dict:
    session = _lookup(session_id)
    size = _declared(declared)
    unit = f"One {session.width} x {session.height} RGBA frame is {session.frame_bytes} bytes."
    if size <= 0 or size % session.frame_bytes:
        raise ApiError(400, "ragged_frames", f"The body is {size} bytes, which is not a whole number of frames. {unit}")
    count = size // session.frame_bytes
    if session.received + count > session.frames:
        raise ApiError(400, "too_many_frames", f"This export takes {session.frames} frames and {session.received} are in; {count} more do not fit.")
    if not session.claim("frames"):
        raise ApiError(409, "frames_in_progress", "Frames from another request are still being sent to this export.")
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
            raise ApiError(409, "encode_cancelled", "This export was cancelled.") from None
        raise ApiError(500, "encode_failed", session.failure("The encoder stopped while frames were being sent")) from None
    except BaseException:
        _forget(session)
        session.kill()
        raise
    finally:
        session.release("frames")


def _append(path: Path, data: bytes) -> None:
    with open(path, "ab") as out:
        out.write(data)


def _truncate(path: Path, size: int) -> None:
    with contextlib.suppress(OSError):
        with open(path, "r+b") as out:
            out.truncate(size)


async def feed_audio(session_id: str, declared: str | None, sample_format: str, chunks: AsyncIterator[bytes]) -> dict:
    session = _lookup(session_id)
    if not session.has_audio:
        raise ApiError(409, "audio_not_expected", "This export was opened without audio.")
    if sample_format not in SAMPLES:
        raise ApiError(400, "invalid_audio_format", "format must be f32le (interleaved 32-bit float) or s16le (interleaved 16-bit integer).")
    if session.audio_format not in (None, sample_format):
        raise ApiError(400, "invalid_audio_format", f"This export already took {session.audio_format} audio; send the rest in the same format.")
    size = _declared(declared)
    unit = SAMPLES[sample_format]
    if size <= 0 or size % unit:
        raise ApiError(400, "ragged_audio", f"The body is {size} bytes, which is not a whole number of stereo sample pairs. One pair of {sample_format} is {unit} bytes.")
    limit = int((session.seconds + AUDIO_SLACK) * encoders.SAMPLE_RATE) * unit
    if session.audio_bytes + size > limit:
        raise ApiError(400, "audio_too_long", "The audio is longer than the video plus five seconds.")
    if not session.claim("audio"):
        raise ApiError(409, "audio_in_progress", "Audio from another request is still being sent to this export.")
    mark = session.audio_bytes
    try:
        total, held, pending = 0, 0, []
        async for chunk in chunks:
            if not chunk:
                continue
            total += len(chunk)
            if total > size:
                raise ApiError(400, "ragged_audio", "The body is longer than its Content-Length.")
            pending.append(chunk)
            held += len(chunk)
            session.touch()
            if held >= FLUSH_BYTES:
                await asyncio.to_thread(_append, session.audio, b"".join(pending))
                pending, held = [], 0
        if held:
            await asyncio.to_thread(_append, session.audio, b"".join(pending))
        if total != size:
            raise ApiError(400, "ragged_audio", f"The body ended after {total} of {size} bytes.")
        session.audio_bytes = mark + size
        session.audio_format = sample_format
        session.touch()
        return {"received": session.audio_bytes, "seconds": round(session.audio_bytes / unit / encoders.SAMPLE_RATE, 3)}
    except OSError as exc:
        _truncate(session.audio, mark)
        raise ApiError(500, "storage_failed", f"The audio could not be stored: {exc.strerror or 'disk error'}.") from None
    except BaseException:
        _truncate(session.audio, mark)
        raise
    finally:
        session.release("audio")


def _verify(session: Session) -> None:
    found = ffmpeg_fetch.locate()
    if found is None or found.ffprobe is None:
        if session.output.stat().st_size == 0:
            raise ApiError(500, "encode_failed", "The encoder wrote an empty file.")
        return
    info = ffmpeg_run.video_stream(session.output)
    if info is None:
        raise ApiError(500, "encode_failed", "The encoder wrote a file that cannot be read back, so it was not added to the library.")
    problems = []
    if info.get("codec_name") != VIDEO_CODEC[session.format]:
        problems.append(f"the video codec is {info.get('codec_name')}, not {VIDEO_CODEC[session.format]}")
    if (info.get("width"), info.get("height")) != (session.width, session.height):
        problems.append(f"the size is {info.get('width')} x {info.get('height')}, not {session.width} x {session.height}")
    try:
        written = int(info.get("nb_read_packets") or info.get("nb_frames") or 0)
    except (TypeError, ValueError):
        written = 0
    if written != session.frames:
        problems.append(f"it holds {written} frames, not {session.frames}")
    if session.has_audio:
        summary = ffmpeg_run.probe(session.output)
        if summary is None or summary.get("audioCodec") != AUDIO_CODEC[session.format]:
            problems.append("the audio track is missing")
    if problems:
        raise ApiError(500, "encode_failed", "The encoder wrote a file that does not match the export: " + "; ".join(problems) + ".")


def _run_mux(session: Session) -> None:
    try:
        session.mux = subprocess.Popen(
            session.mux_command(), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, env=ffmpeg_fetch.run_env(session.found.libs),
            creationflags=ffmpeg_fetch.NO_WINDOW,
        )
    except OSError as exc:
        raise ApiError(500, "encode_failed", f"The audio step could not be started: {exc.strerror or 'unknown error'}.") from None
    try:
        _, err = session.mux.communicate(timeout=FINISH_SECONDS)
    except subprocess.TimeoutExpired:
        raise ApiError(500, "encode_failed", "The audio step did not finish in time.") from None
    if session.mux.returncode != 0:
        for line in err.decode("utf-8", "replace").strip().splitlines()[-3:]:
            session.tail.append(line)
        raise ApiError(500, "encode_failed", session.failure("The audio step stopped before it finished"))


def finish(session_id: str) -> dict:
    session = _lookup(session_id)
    if session.received != session.frames:
        raise ApiError(409, "encode_incomplete", f"{session.received} of {session.frames} frames were sent. Send the rest, or cancel the export.")
    if session.has_audio and session.audio_bytes == 0:
        raise ApiError(409, "audio_missing", "This export was opened with audio but none was sent. Send the audio, or cancel the export.")
    if not session.idle():
        raise ApiError(409, "frames_in_progress", "Data is still being sent to this export.")
    if not session.claim("finish"):
        raise ApiError(409, "finish_in_progress", "This export is already finishing.")
    session.finishing = True
    try:
        with contextlib.suppress(OSError, ValueError):
            session.proc.stdin.close()
        try:
            session.proc.wait(timeout=FINISH_SECONDS)
        except subprocess.TimeoutExpired:
            raise ApiError(500, "encode_failed", "The encoder did not finish in time.") from None
        if session.proc.returncode != 0:
            if session.reason == "cancelled":
                raise ApiError(409, "encode_cancelled", "This export was cancelled.")
            raise ApiError(500, "encode_failed", session.failure("The encoder stopped before it finished"))
        if session.has_audio:
            _run_mux(session)
        _verify(session)
        with open(session.output, "rb") as stream:
            item, _ = media.ingest(stream, session.name, salt=session.id)
        return media.fresh(item["id"])
    except ApiError:
        raise
    except OSError as exc:
        raise ApiError(500, "encode_failed", f"The video could not be read back: {exc.strerror or 'disk error'}.") from None
    finally:
        _forget(session)
        session.kill()
        session.release("finish")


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

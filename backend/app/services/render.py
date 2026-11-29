from __future__ import annotations

import asyncio
import collections
import contextlib
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from fractions import Fraction
from pathlib import Path
from typing import Callable

from app.services import binaries, encoders, ffmpeg_fetch, ffmpeg_run, jobs, media

log = logging.getLogger("formcraft.render")

KIND = "render"
FORMATS = ("mp4", "webm")
QUALITIES = ("low", "medium", "high", "veryhigh")
IMAGE_CODECS = {".png": "png", ".jpg": "mjpeg", ".jpeg": "mjpeg", ".webp": "webp"}
MAX_FRAMES = 200_000
MAX_CLIPS = 200
MIN_EDGE, MAX_EDGE = 16, 8192
MAX_FPS = 240
PROBE_SECONDS = 20
CLEANUP_SECONDS = 8
MIN_TIMEOUT, MAX_TIMEOUT = 120, 6 * 3600
RATE_SCALE = {"low": 0.35, "medium": 0.6, "high": 1.0, "veryhigh": 1.6}
X264_CRF = {"low": "28", "medium": "23", "high": "19", "veryhigh": "16"}
VP9_CRF = {"low": "42", "medium": "36", "high": "31", "veryhigh": "24"}
AAC_RATE = {"low": "96k", "medium": "128k", "high": "192k", "veryhigh": "256k"}
OPUS_RATE = {"low": "64k", "medium": "96k", "high": "128k", "veryhigh": "160k"}
PRESETS = {
    "mp4-web": {"label": "MP4 for the web", "format": "mp4", "quality": "high", "maxEdge": 1920},
    "mp4-master": {"label": "MP4 master", "format": "mp4", "quality": "veryhigh", "maxEdge": None},
    "mp4-small": {"label": "MP4 small", "format": "mp4", "quality": "low", "maxEdge": 1280},
    "webm-web": {"label": "WebM for the web", "format": "webm", "quality": "high", "maxEdge": 1920},
    "webm-small": {"label": "WebM small", "format": "webm", "quality": "medium", "maxEdge": 1280},
}
NATURAL = re.compile(r"(\d+)")

_guard = threading.Lock()
_h264: dict[tuple, encoders.Profile | None] = {}


class RenderError(jobs.JobError):
    pass


class Cancelled(Exception):
    pass


def presets() -> list[dict]:
    return [{"id": key, **value} for key, value in PRESETS.items()]


def _natural(path: Path) -> list:
    return [int(p) if p.isdigit() else p.lower() for p in NATURAL.split(path.name)]


def _even(n: float) -> int:
    return max(2, int(n) // 2 * 2)


def _rate(raw) -> Fraction:
    try:
        if isinstance(raw, dict):
            value = Fraction(int(raw["num"]), int(raw["den"]))
        else:
            value = Fraction(str(raw)).limit_denominator(1001)
    except (KeyError, TypeError, ValueError, ZeroDivisionError):
        raise RenderError("invalid_input", "fps must be a number or {num, den}.") from None
    if not 0 < value <= MAX_FPS:
        raise RenderError("invalid_input", f"fps must be above 0 and at most {MAX_FPS}.")
    return value


def _media_path(media_id) -> Path:
    if not isinstance(media_id, str) or not media_id:
        raise RenderError("invalid_input", "Every media id must be a non-empty string.")
    row = media.live_row(media_id)
    if row is None:
        raise RenderError("invalid_input", f"No library item with the id {media_id[:40]}.")
    path = media.file_path(row)
    if not path.is_file():
        raise RenderError("invalid_input", f"The file for library item {media_id[:40]} is missing.")
    return path


def _file(raw) -> Path:
    if not isinstance(raw, str) or not raw.strip() or not os.path.isabs(raw):
        raise RenderError("invalid_input", "Every path must be an absolute file path.")
    path = Path(raw)
    if not path.is_file():
        raise RenderError("invalid_input", f"{path.name} does not exist or is not a file.")
    return path


def _frames(spec: dict) -> list[Path]:
    if spec.get("framesDir"):
        folder = Path(str(spec["framesDir"]))
        if not folder.is_absolute() or not folder.is_dir():
            raise RenderError("invalid_input", "framesDir must be an absolute folder path.")
        found = [p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_CODECS]
        if not found:
            raise RenderError("invalid_input", "framesDir holds no PNG, JPEG or WebP frames.")
        counts = collections.Counter(IMAGE_CODECS[p.suffix.lower()] for p in found)
        codec = counts.most_common(1)[0][0]
        frames = sorted((p for p in found if IMAGE_CODECS[p.suffix.lower()] == codec), key=_natural)
    else:
        ids = spec.get("mediaIds")
        if not isinstance(ids, list) or not ids:
            raise RenderError("invalid_input", "A sequence needs framesDir or a list of image mediaIds.")
        frames = [_media_path(i) for i in ids]
        if len({IMAGE_CODECS.get(p.suffix.lower()) for p in frames}) != 1 or IMAGE_CODECS.get(frames[0].suffix.lower()) is None:
            raise RenderError("invalid_input", "Every frame of a sequence must be the same kind of image: PNG, JPEG or WebP.")
    if len(frames) > MAX_FRAMES:
        raise RenderError("invalid_input", f"A sequence can hold at most {MAX_FRAMES} frames.")
    return frames


def _clips(spec: dict) -> list[Path]:
    paths = [_media_path(i) for i in spec.get("mediaIds") or []] + [_file(p) for p in spec.get("paths") or []]
    if not paths:
        raise RenderError("invalid_input", "A concat needs mediaIds or paths of video clips.")
    if len(paths) > MAX_CLIPS:
        raise RenderError("invalid_input", f"A concat can join at most {MAX_CLIPS} clips.")
    return paths


def _audio(spec: dict) -> Path | None:
    if spec.get("audioMediaId"):
        return _media_path(spec["audioMediaId"])
    if spec.get("audioPath"):
        return _file(spec["audioPath"])
    return None


def options(spec: dict) -> dict:
    preset = spec.get("preset")
    if preset is not None and preset not in PRESETS:
        raise RenderError("invalid_input", f"Unknown preset. Use one of: {', '.join(PRESETS)}.")
    base = PRESETS.get(preset or "", {})
    fmt = spec.get("format") or base.get("format") or "mp4"
    quality = spec.get("quality") or base.get("quality") or "high"
    if fmt not in FORMATS:
        raise RenderError("invalid_input", "format must be mp4 or webm.")
    if quality not in QUALITIES:
        raise RenderError("invalid_input", f"quality must be one of {', '.join(QUALITIES)}.")
    size = []
    for key in ("width", "height"):
        value = spec.get(key)
        if value is not None and (isinstance(value, bool) or not isinstance(value, int) or not MIN_EDGE <= value <= MAX_EDGE):
            raise RenderError("invalid_input", f"{key} must be a whole number from {MIN_EDGE} to {MAX_EDGE}.")
        size.append(value)
    if spec.get("type") not in ("sequence", "concat"):
        raise RenderError("invalid_input", "type must be sequence or concat.")
    return {"format": fmt, "quality": quality, "maxEdge": base.get("maxEdge"), "width": size[0], "height": size[1]}


def _env(found: ffmpeg_fetch.Found):
    return ffmpeg_fetch.run_env(found.libs)


def _probe(found: ffmpeg_fetch.Found, path: Path) -> dict:
    if found.ffprobe is None:
        raise RenderError("no_ffprobe", "formcraft has no ffprobe to read the clips with.")
    try:
        done = subprocess.run(
            [str(found.ffprobe), "-v", "error", "-hide_banner", "-show_format", "-show_streams", "-of", "json", str(path)],
            capture_output=True, timeout=PROBE_SECONDS, stdin=subprocess.DEVNULL, env=_env(found), creationflags=ffmpeg_fetch.NO_WINDOW, check=False,
        )
        info = ffmpeg_run.summarise(json.loads(done.stdout)) if done.returncode == 0 else None
    except (OSError, subprocess.SubprocessError, ValueError):
        info = None
    if not info or not info.get("width") or not info.get("durationSec"):
        raise RenderError("invalid_input", f"{path.name} could not be read as a video clip.")
    return info


def _image_size(found: ffmpeg_fetch.Found, path: Path) -> tuple[int, int]:
    if found.ffprobe is not None:
        with contextlib.suppress(OSError, subprocess.SubprocessError, ValueError):
            done = subprocess.run(
                [str(found.ffprobe), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", str(path)],
                capture_output=True, timeout=PROBE_SECONDS, stdin=subprocess.DEVNULL, env=_env(found), creationflags=ffmpeg_fetch.NO_WINDOW, check=False,
            )
            stream = json.loads(done.stdout)["streams"][0]
            return int(stream["width"]), int(stream["height"])
    raise RenderError("invalid_input", f"The size of {path.name} could not be read.")


def h264(found: ffmpeg_fetch.Found) -> encoders.Profile | None:
    try:
        info = found.ffmpeg.stat()
    except OSError:
        return None
    key = (str(found.ffmpeg), info.st_mtime_ns, info.st_size, found.source)
    with _guard:
        if key in _h264:
            return _h264[key]
    listed = encoders._listed(found)
    chosen = None
    for profile in encoders.PROFILES:
        if profile.name == "libx264" and found.source == "shared":
            continue
        if profile.name in listed and encoders._works(found, profile):
            chosen = profile
            break
    with _guard:
        _h264[key] = chosen
    return chosen


def _target(opts: dict, width: int, height: int) -> tuple[int, int]:
    w, h = opts["width"], opts["height"]
    if w and h:
        return _even(w), _even(h)
    if w:
        return _even(w), _even(w * height / width)
    if h:
        return _even(h * width / height), _even(h)
    edge = opts["maxEdge"]
    if edge and max(width, height) > edge:
        scale = edge / max(width, height)
        return _even(width * scale), _even(height * scale)
    return _even(width), _even(height)


def _video_codec(found: ffmpeg_fetch.Found, opts: dict, width: int, height: int, fps: Fraction) -> tuple[list[str], list[str], str, str]:
    quality = opts["quality"]
    if opts["format"] == "webm":
        return [], ["-c:v", "libvpx-vp9", "-row-mt", "1", "-deadline", "good", "-cpu-used", "4", "-b:v", "0", "-crf", VP9_CRF[quality]], "libvpx-vp9", encoders.VP9_CHAIN
    profile = h264(found)
    if profile is None:
        raise RenderError("no_encoder", "The ffmpeg formcraft found has no H.264 encoder that works on this computer. Choose WebM, or check the binaries in Preferences, Rendering.")
    codec = list(profile.codec)
    if profile.by_rate:
        rate = int(encoders.bitrate(width, height, max(1, round(float(fps)))) * RATE_SCALE[quality])
        codec += ["-b:v", str(rate)]
    else:
        codec += ["-crf", X264_CRF[quality]]
    return list(profile.before), codec, profile.name, profile.chain


def _audio_codec(opts: dict) -> list[str]:
    if opts["format"] == "webm":
        return ["-c:a", "libopus", "-ar", "48000", "-b:a", OPUS_RATE[opts["quality"]]]
    return ["-c:a", "aac", "-b:a", AAC_RATE[opts["quality"]]]


def _fit(width: int, height: int) -> str:
    return f"scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1"


def build(spec: dict, output: Path, found: ffmpeg_fetch.Found, cancel: threading.Event | None = None) -> dict:
    opts = options(spec)
    kind = spec["type"]
    audio = _audio(spec)
    head = [str(found.ffmpeg), "-hide_banner", "-loglevel", "error", "-nostdin", "-nostats", "-progress", "pipe:1", "-y"]
    tail = ["-movflags", "+faststart"] if opts["format"] == "mp4" else []
    if kind == "sequence":
        frames = _frames(spec)
        fps = _rate(spec.get("fps") or 30)
        width, height = _target(opts, *_image_size(found, frames[0]))
        before, codec, name, chain = _video_codec(found, opts, width, height, fps)
        args = [*head, *before, "-f", "image2pipe", "-framerate", f"{fps.numerator}/{fps.denominator}", "-c:v", IMAGE_CODECS[frames[0].suffix.lower()], "-i", "pipe:0"]
        if audio:
            args += ["-i", str(audio)]
        args += ["-map", "0:v:0", "-vf", f"{_fit(width, height)},{encoders.TO_VIDEO_RANGE},{chain}", *codec, *encoders.TAGS]
        args += ["-map", "1:a:0", *_audio_codec(opts), "-shortest"] if audio else ["-an"]
        seconds = len(frames) / float(fps)
        return {"args": [*args, *tail, str(output)], "frames": frames, "total": seconds, "count": len(frames), "width": width, "height": height,
                "fps": float(fps), "format": opts["format"], "quality": opts["quality"], "video": name, "audio": bool(audio)}
    clips = _clips(spec)
    infos = []
    for p in clips:
        if cancel is not None and cancel.is_set():
            raise Cancelled()
        infos.append(_probe(found, p))
    first = infos[0]
    fps = _rate(spec.get("fps") or first.get("fps") or 30)
    width, height = _target(opts, first["width"], first["height"])
    before, codec, name, chain = _video_codec(found, opts, width, height, fps)
    sound = audio is None and any(i["hasAudio"] for i in infos)
    args = [*head, *before]
    for p in clips:
        args += ["-i", str(p)]
    if audio:
        args += ["-i", str(audio)]
    parts, joined = [], ""
    for n, info in enumerate(infos):
        parts.append(f"[{n}:v:0]{_fit(width, height)},fps={fps.numerator}/{fps.denominator},format=yuv420p[v{n}]")
        joined += f"[v{n}]"
        if sound:
            d = f"{info['durationSec']:.3f}"
            if info["hasAudio"]:
                parts.append(f"[{n}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=duration={d}[a{n}]")
            else:
                parts.append(f"anullsrc=r=48000:cl=stereo,atrim=duration={d}[a{n}]")
            joined += f"[a{n}]"
    parts.append(f"{joined}concat=n={len(clips)}:v=1:a={1 if sound else 0}[cv]{'[ca]' if sound else ''}")
    parts.append(f"[cv]{encoders.TO_VIDEO_RANGE},{chain}[v]")
    args += ["-filter_complex", ";".join(parts), "-map", "[v]", *codec, *encoders.TAGS]
    if sound:
        args += ["-map", "[ca]", *_audio_codec(opts)]
    elif audio:
        args += ["-map", f"{len(clips)}:a:0", *_audio_codec(opts), "-shortest"]
    else:
        args += ["-an"]
    seconds = sum(i["durationSec"] for i in infos)
    return {"args": [*args, *tail, str(output)], "frames": None, "total": seconds, "count": len(clips), "width": width, "height": height,
            "fps": float(fps), "format": opts["format"], "quality": opts["quality"], "video": name, "audio": sound or bool(audio)}


def timeout_for(seconds: float) -> int:
    return int(min(MAX_TIMEOUT, max(MIN_TIMEOUT, 120 + seconds * 20)))


def _feed(proc: subprocess.Popen, frames: list[Path], stop: threading.Event) -> None:
    try:
        for frame in frames:
            if stop.is_set():
                break
            proc.stdin.write(frame.read_bytes())
    except (OSError, ValueError):
        pass
    finally:
        with contextlib.suppress(OSError, ValueError):
            proc.stdin.close()


def _progress(proc: subprocess.Popen, plan: dict, report: Callable[[float], None]) -> None:
    total = plan["total"] or 0
    count = plan["count"] if plan["frames"] else 0
    for raw in proc.stdout:
        key, _, value = raw.decode("utf-8", "replace").strip().partition("=")
        try:
            if key == "frame" and count:
                report(min(0.99, int(value) / count))
            elif key == "out_time_us" and total and not count:
                report(min(0.99, max(0, int(value)) / 1e6 / total))
        except ValueError:
            continue


def _drain(stream, tail: collections.deque) -> None:
    for raw in stream:
        line = raw.decode("utf-8", "replace").strip()
        if line:
            tail.append(line[-300:])


def _kill(proc: subprocess.Popen) -> None:
    if proc.poll() is None:
        with contextlib.suppress(OSError):
            proc.kill()
    with contextlib.suppress(subprocess.SubprocessError, OSError):
        proc.wait(timeout=5)


def encode(spec: dict, output: Path, report: Callable[[float], None] | None = None, cancel: threading.Event | None = None, timeout: float | None = None) -> dict:
    found = binaries.locate()
    if found is None:
        raise RenderError("no_ffmpeg", "formcraft has no ffmpeg to render with yet. Open Preferences, Rendering, and press Check binaries.")
    cancel = cancel or threading.Event()
    report = report or (lambda _v: None)
    output.parent.mkdir(parents=True, exist_ok=True)
    scratch = Path(tempfile.mkdtemp(prefix="render-", dir=output.parent))
    partial = scratch / f"out.{options(spec)['format']}"
    stop = threading.Event()
    proc = None
    try:
        report(0.0)
        plan = build(spec, partial, found, cancel)
        limit = timeout if timeout else timeout_for(plan["total"])
        deadline = time.monotonic() + limit
        proc = subprocess.Popen(
            plan["args"], stdin=subprocess.PIPE if plan["frames"] else subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            env=_env(found), creationflags=ffmpeg_fetch.NO_WINDOW,
        )
        tail: collections.deque = collections.deque(maxlen=8)
        helpers = [threading.Thread(target=_progress, args=(proc, plan, report), daemon=True), threading.Thread(target=_drain, args=(proc.stderr, tail), daemon=True)]
        if plan["frames"]:
            helpers.append(threading.Thread(target=_feed, args=(proc, plan["frames"], stop), daemon=True))
        for t in helpers:
            t.start()
        while proc.poll() is None:
            if cancel.is_set():
                raise Cancelled()
            if time.monotonic() > deadline:
                raise RenderError("timeout", f"The render did not finish within {int(limit)} seconds and was stopped.")
            time.sleep(0.1)
        for t in helpers:
            t.join(timeout=2)
        if cancel.is_set():
            raise Cancelled()
        if proc.returncode != 0 or not partial.is_file() or partial.stat().st_size == 0:
            why = tail[-1] if tail else f"ffmpeg exited with code {proc.returncode}"
            raise RenderError("encode_failed", f"The render stopped before it finished: {why}")
        os.replace(partial, output)
        report(1.0)
        return {"path": str(output), "format": plan["format"], "quality": plan["quality"], "width": plan["width"], "height": plan["height"], "fps": plan["fps"],
                "seconds": round(plan["total"], 3), "items": plan["count"], "video": plan["video"], "audio": plan["audio"], "ffmpeg": found.version, "source": found.source}
    finally:
        stop.set()
        if proc is not None:
            _kill(proc)
        shutil.rmtree(scratch, ignore_errors=True)


def _name(spec: dict, fmt: str) -> str:
    raw = media.clean_name(spec.get("name") or "") if spec.get("name") else ""
    stem = Path(raw).stem if raw else "render"
    return f"{stem}.{fmt}"


class RenderRunner(jobs.Runner):
    kind = KIND
    auto_download = False

    def validate(self, payload: dict) -> None:
        options(payload)
        if payload["type"] == "sequence":
            _frames(payload)
            _rate(payload.get("fps") or 30)
        else:
            _clips(payload)
        _audio(payload)

    async def run(self, ctx: jobs.JobContext) -> None:
        loop = asyncio.get_running_loop()
        fmt = options(ctx.payload)["format"]
        output = media.library_dir() / ".tmp" / f"{ctx.job_id}.{fmt}"

        def report(value: float) -> None:
            loop.call_soon_threadsafe(ctx.progress, value)

        work = asyncio.ensure_future(asyncio.to_thread(encode, ctx.payload, output, report, ctx.cancel_flag, ctx.payload.get("timeoutSec")))
        try:
            result = await asyncio.shield(work)
        except asyncio.CancelledError:
            ctx.cancel_flag.set()
            await asyncio.wait({work}, timeout=CLEANUP_SECONDS)
            with contextlib.suppress(OSError):
                output.unlink()
            raise
        except Cancelled:
            raise asyncio.CancelledError() from None
        try:
            item, _ = await asyncio.to_thread(media.add_generated, output, _name(ctx.payload, fmt), job_id=ctx.job_id)
        finally:
            with contextlib.suppress(OSError):
                output.unlink()
        ctx.add_result(item["id"])
        ctx.record("output", {**result, "path": None, "mediaId": item["id"]})


def submit(spec: dict, title: str | None = None) -> dict:
    seconds = 0.0
    with contextlib.suppress(jobs.JobError, ValueError, TypeError):
        if spec.get("type") == "sequence":
            seconds = len(_frames(spec)) / float(_rate(spec.get("fps") or 30))
    limit = int(spec.get("timeoutSec") or timeout_for(seconds if seconds else 600))
    return jobs.create(kind=KIND, title=title or "Render", provider=None, model=None, subscriber_id=None, payload=spec, timeout_sec=min(MAX_TIMEOUT, max(1, limit)))


def register() -> None:
    jobs.register(RenderRunner())


def capability() -> dict:
    found = binaries.locate()
    if found is None:
        return {"available": False, "mp4": False, "webm": False, "h264": None}
    listed = encoders._listed(found)
    profile = h264(found)
    return {"available": True, "mp4": profile is not None and "aac" in listed, "webm": "libvpx-vp9" in listed and "libopus" in listed, "h264": profile.name if profile else None}

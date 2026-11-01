from __future__ import annotations

import logging
import math
import subprocess
import threading

from PIL import Image, ImageOps

from app.core.errors import ApiError
from app.services import ffmpeg_fetch, ffmpeg_run, media

log = logging.getLogger("formcraft.maskvideo")

MAX_EDGE = 8192
MAX_FPS = 120
MAX_FRAMES = 36000
MAX_MASK_PIXELS = 100_000_000
MIN_SECONDS = 60
SLOTS = threading.BoundedSemaphore(2)
FRAME_WIDTH = 8192
TAIL_CHARS = 300


def _fps(info: dict) -> float:
    for key in ("avg_frame_rate", "r_frame_rate"):
        raw = str(info.get(key) or "")
        try:
            top, _, bottom = raw.partition("/")
            value = float(top) / float(bottom or 1)
        except (ValueError, ZeroDivisionError):
            continue
        if math.isfinite(value) and value > 0:
            return min(value, MAX_FPS)
    return 0.0


def _count(info: dict, fps: float) -> int:
    for key in ("nb_read_packets", "nb_frames"):
        try:
            value = int(info.get(key) or 0)
        except (TypeError, ValueError):
            value = 0
        if value > 0:
            return value
    try:
        seconds = float(info.get("duration") or 0)
    except (TypeError, ValueError):
        seconds = 0.0
    return max(1, round(seconds * fps)) if seconds > 0 and fps else 0


def _rate_text(fps: float) -> str:
    whole = round(fps)
    if abs(fps - whole) < 0.001:
        return str(whole)
    for scale in (1001, 1000):
        top = round(fps * scale)
        if abs(top / scale - fps) < 0.001:
            return f"{top}/{scale}"
    return f"{fps:.5f}"


def _prepare(mask_path, width: int, height: int, invert: bool, target) -> None:
    try:
        Image.MAX_IMAGE_PIXELS = MAX_MASK_PIXELS
        with Image.open(mask_path) as source:
            source.load()
            rgba = source.convert("RGBA")
    except Exception:
        raise ApiError(400, "invalid_mask", "The mask image could not be read.") from None
    base = Image.new("RGB", rgba.size, (0, 0, 0))
    base.paste(rgba, mask=rgba.getchannel("A"))
    gray = base.convert("L").resize((width, height), Image.Resampling.BILINEAR)
    if invert:
        gray = ImageOps.invert(gray)
    gray.convert("RGB").save(target, "PNG")


def render(video_id, mask_id, invert) -> dict:
    if not isinstance(video_id, str) or not video_id.strip() or not isinstance(mask_id, str) or not mask_id.strip():
        raise ApiError(400, "invalid_request", "videoId and maskId must be library item ids.")
    if not isinstance(invert, bool):
        raise ApiError(400, "invalid_request", "invert must be true or false.")
    video = media.live_row(video_id)
    if video is None:
        raise ApiError(404, "video_not_found", "The video is not in the library.")
    if video["kind"] != "video":
        raise ApiError(400, "not_a_video", "videoId must be a video.")
    mask = media.live_row(mask_id)
    if mask is None:
        raise ApiError(404, "mask_not_found", "The mask image is not in the library.")
    if mask["kind"] != "image":
        raise ApiError(400, "not_an_image", "maskId must be an image.")
    found = ffmpeg_fetch.locate()
    if found is None or found.ffprobe is None:
        raise ApiError(409, "no_ffmpeg", "formcraft has no ffmpeg to render the mask video with yet.")
    source = media.file_path(video)
    info = ffmpeg_run.video_stream(source)
    summary = ffmpeg_run.probe(source)
    if info is None or summary is None or not summary["width"] or not summary["height"]:
        raise ApiError(400, "video_unreadable", "formcraft could not read that video.")
    width, height = summary["width"], summary["height"]
    fps = _fps(info)
    frames = _count(info, fps)
    if not fps or not frames:
        raise ApiError(400, "video_unreadable", "formcraft could not read the frame rate or length of that video.")
    if width > MAX_EDGE or height > MAX_EDGE or frames > MAX_FRAMES:
        raise ApiError(413, "video_too_large", "That video is too large to make a mask video for.")
    part = media._tmp_path()
    still = part.with_suffix(".png")
    try:
        _prepare(media.file_path(mask), width, height, invert, still)
        rate = _rate_text(fps)
        args = [str(found.ffmpeg), "-hide_banner", "-loglevel", "error", "-nostats", "-nostdin", "-y", "-loop", "1", "-framerate", rate, "-i", str(still)]
        args += ["-an", "-sn", "-dn", "-vf", "format=yuv420p", "-c:v", "mpeg4", "-q:v", "2", "-r", rate, "-frames:v", str(frames), "-movflags", "+faststart", "-f", "mp4", str(part)]
        try:
            with SLOTS:
                done = subprocess.run(
                    args, capture_output=True, timeout=max(MIN_SECONDS, frames // 10), stdin=subprocess.DEVNULL,
                    env=ffmpeg_fetch.run_env(found.libs), creationflags=ffmpeg_fetch.NO_WINDOW, check=False,
                )
        except (OSError, subprocess.SubprocessError):
            raise ApiError(500, "mask_video_failed", "The mask video could not be rendered in time.") from None
        if done.returncode != 0:
            tail = done.stderr.decode("utf-8", "replace").strip().splitlines()[-1:] or [""]
            log.warning("mask video ffmpeg failed: %s", tail[0])
            raise ApiError(500, "mask_video_failed", "The ffmpeg formcraft found could not write an MPEG-4 mask video: " + tail[0][:TAIL_CHARS])
        out = ffmpeg_run.video_stream(part)
        if out is None or (out.get("width"), out.get("height")) != (width, height) or _count(out, fps) != frames:
            raise ApiError(500, "mask_video_failed", "The mask video that was written does not match the source video, so it was not added.")
        stem = media.clean_name(video["name"]).rsplit(".", 1)[0] or "video"
        with open(part, "rb") as stream:
            item, _ = media.ingest(stream, f"{stem} mask.mp4", source="generated", hidden=True)
        return media.fresh(item["id"])
    except OSError as exc:
        raise ApiError(500, "mask_video_failed", f"The mask video could not be written: {exc.strerror or 'disk error'}.") from None
    finally:
        part.unlink(missing_ok=True)
        still.unlink(missing_ok=True)


def frame(media_id: str, at: float) -> bytes:
    row = media.live_row(media_id)
    if row is None:
        raise ApiError(404, "media_not_found", "No library item with that id.")
    if row["kind"] != "video":
        raise ApiError(400, "not_a_video", "Only a video has frames.")
    if not ffmpeg_run.available():
        raise ApiError(409, "no_ffmpeg", "formcraft has no ffmpeg to read frames with yet.")
    if not math.isfinite(at):
        raise ApiError(400, "invalid_time", "t must be a number of seconds.")
    path = media.file_path(row)
    if not path.is_file():
        raise ApiError(404, "file_missing", "The file for this item is missing from the library.")
    duration = row["duration_sec"] or 0.0
    info = ffmpeg_run.video_stream(path) or {}
    fps = _fps(info) or 30.0
    last = max(0.0, duration - 1.5 / fps) if duration else 0.0
    target = min(max(at, 0.0), last) if duration else max(at, 0.0)
    width = min(row["width"] or FRAME_WIDTH, FRAME_WIDTH)
    for back in (0.0, 0.1, 0.3, 1.0):
        data = ffmpeg_run.frame_at(path, max(0.0, target - back), width)
        if data is not None:
            return data
    raise ApiError(500, "frame_failed", "formcraft could not read a frame from that video.")

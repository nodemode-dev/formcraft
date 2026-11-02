from __future__ import annotations

import json
import logging
import math
import subprocess
import threading
from pathlib import Path

from app.services import ffmpeg_fetch

log = logging.getLogger("formcraft.ffmpeg")

PROBE_TIMEOUT = 20
FRAME_TIMEOUT = 20
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
FRAME_SLOTS = threading.BoundedSemaphore(2)


def _run(args: list[str], found: ffmpeg_fetch.Found, timeout: int) -> subprocess.CompletedProcess | None:
    try:
        return subprocess.run(
            args, capture_output=True, timeout=timeout, stdin=subprocess.DEVNULL, env=ffmpeg_fetch.run_env(found.libs), creationflags=ffmpeg_fetch.NO_WINDOW, check=False
        )
    except (OSError, subprocess.SubprocessError) as exc:
        log.warning("%s did not finish: %s", Path(args[0]).name, exc)
        return None


def available() -> bool:
    return ffmpeg_fetch.locate() is not None


def _positive(value) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) and number > 0 else None


def _whole(value) -> int | None:
    number = _positive(value)
    return int(number) if number else None


def _rotation(stream: dict) -> float:
    for side in stream.get("side_data_list") or []:
        if isinstance(side, dict) and "rotation" in side:
            return _positive(abs(float(side["rotation"]))) or 0.0
    return _positive(abs(float((stream.get("tags") or {}).get("rotate") or 0))) or 0.0


def _rate(stream: dict) -> dict | None:
    for key in ("avg_frame_rate", "r_frame_rate"):
        text = stream.get(key)
        if not isinstance(text, str):
            continue
        top, _, bottom = text.partition("/")
        try:
            num, den = int(top), int(bottom or 1)
        except ValueError:
            continue
        if num > 0 and den > 0 and num / den <= 1000:
            common = math.gcd(num, den)
            return {"num": num // common, "den": den // common}
    return None


def _clockwise(stream: dict) -> int:
    try:
        for side in stream.get("side_data_list") or []:
            if isinstance(side, dict) and "rotation" in side:
                return round(-float(side["rotation"])) % 360
        return round(float((stream.get("tags") or {}).get("rotate") or 0)) % 360
    except (TypeError, ValueError, OverflowError):
        return 0


def summarise(data: dict) -> dict:
    streams = [s for s in data.get("streams") or [] if isinstance(s, dict)]
    video = next((s for s in streams if s.get("codec_type") == "video" and not (s.get("disposition") or {}).get("attached_pic")), None)
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    container = data.get("format") or {}
    duration = _positive(container.get("duration"))
    if duration is None:
        duration = max((_positive(s.get("duration")) or 0.0 for s in streams), default=0.0) or None
    width = height = None
    if video:
        width, height = _whole(video.get("width")), _whole(video.get("height"))
        try:
            turned = round(_rotation(video)) % 180 == 90
        except (TypeError, ValueError):
            turned = False
        if turned and width and height:
            width, height = height, width
    return {
        "durationSec": round(duration, 3) if duration else None,
        "width": width,
        "height": height,
        "videoCodec": video.get("codec_name") if video else None,
        "audioCodec": audio.get("codec_name") if audio else None,
        "container": container.get("format_name"),
        "fps": _rate(video) if video else None,
        "hasAudio": audio is not None,
        "rotation": _clockwise(video) if video else 0,
    }


def probe(path: Path) -> dict | None:
    found = ffmpeg_fetch.locate()
    if found is None or found.ffprobe is None:
        return None
    done = _run([str(found.ffprobe), "-v", "error", "-hide_banner", "-show_format", "-show_streams", "-of", "json", str(path)], found, PROBE_TIMEOUT)
    if done is None or done.returncode != 0:
        return None
    try:
        data = json.loads(done.stdout)
    except ValueError:
        return None
    return summarise(data) if isinstance(data, dict) else None


def video_stream(path: Path) -> dict | None:
    found = ffmpeg_fetch.locate()
    if found is None or found.ffprobe is None:
        return None
    args = [str(found.ffprobe), "-v", "error", "-hide_banner", "-select_streams", "v:0", "-count_packets", "-show_streams", "-of", "json", str(path)]
    done = _run(args, found, PROBE_TIMEOUT)
    if done is None or done.returncode != 0:
        return None
    try:
        data = json.loads(done.stdout)
    except ValueError:
        return None
    streams = data.get("streams") if isinstance(data, dict) else None
    return streams[0] if isinstance(streams, list) and streams and isinstance(streams[0], dict) else None


def frame(path: Path, at: float, width: int) -> bytes | None:
    found = ffmpeg_fetch.locate()
    if found is None:
        return None
    filters = f"scale=w='min(iw,{int(width)})':h=-2,format=rgb24"
    for second in (at, 0.0) if at > 0 else (0.0,):
        args = [str(found.ffmpeg), "-hide_banner", "-loglevel", "error", "-nostdin", "-ss", f"{second:.3f}", "-i", str(path)]
        args += ["-map", "0:v:0", "-an", "-sn", "-dn", "-frames:v", "1", "-vf", filters, "-f", "image2pipe", "-c:v", "png", "pipe:1"]
        with FRAME_SLOTS:
            done = _run(args, found, FRAME_TIMEOUT)
        if done is not None and done.returncode == 0 and done.stdout.startswith(PNG_SIGNATURE):
            return done.stdout
    return None


def frame_at(path: Path, at: float, width: int) -> bytes | None:
    found = ffmpeg_fetch.locate()
    if found is None:
        return None
    filters = f"scale=w='min(iw,{int(width)})':h=-2,format=rgb24"
    args = [str(found.ffmpeg), "-hide_banner", "-loglevel", "error", "-nostdin", "-ss", f"{max(at, 0.0):.3f}", "-i", str(path)]
    args += ["-map", "0:v:0", "-an", "-sn", "-dn", "-frames:v", "1", "-vf", filters, "-f", "image2pipe", "-c:v", "png", "pipe:1"]
    with FRAME_SLOTS:
        done = _run(args, found, FRAME_TIMEOUT)
    if done is not None and done.returncode == 0 and done.stdout.startswith(PNG_SIGNATURE):
        return done.stdout
    return None

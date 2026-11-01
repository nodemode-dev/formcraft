from __future__ import annotations

import logging
import re
import subprocess
import threading
from pathlib import Path
from typing import NamedTuple

from app.services import ffmpeg_fetch

log = logging.getLogger("formcraft.encode")

PROBE_SECONDS = 12
LIST_SECONDS = 15
PROBE_WIDTH = 256
PROBE_HEIGHT = 144
PROBE_FPS = 30
PROBE_FRAMES = 6
BITS_PER_PIXEL = 0.3
MIN_RATE = 2_000_000
MAX_RATE = 60_000_000
RENDER_NODE = "/dev/dri/renderD128"
TO_VIDEO_RANGE = "scale=out_color_matrix=bt709:out_range=tv"
TAGS = ("-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv")
LISTED = re.compile(r"^\s[VAS][A-Za-z.]{5}\s+(\S+)", re.M)


class Profile(NamedTuple):
    name: str
    before: tuple[str, ...]
    chain: str
    codec: tuple[str, ...]
    by_rate: bool


PROFILES = (
    Profile("libopenh264", (), "format=yuv420p", ("-c:v", "libopenh264"), True),
    Profile("h264_videotoolbox", (), "format=yuv420p", ("-c:v", "h264_videotoolbox"), True),
    Profile("h264_mf", (), "format=yuv420p", ("-c:v", "h264_mf"), True),
    Profile("h264_nvenc", (), "format=yuv420p", ("-c:v", "h264_nvenc"), True),
    Profile("h264_qsv", (), "format=nv12", ("-c:v", "h264_qsv"), True),
    Profile("h264_vaapi", ("-vaapi_device", RENDER_NODE), "format=nv12,hwupload", ("-c:v", "h264_vaapi"), True),
    Profile("libx264", (), "format=yuv420p", ("-c:v", "libx264", "-preset", "fast", "-crf", "17"), False),
)

_guard = threading.Lock()
_probing = threading.Lock()
_chosen: dict[tuple, Profile | None] = {}


def bitrate(width: int, height: int, fps: int) -> int:
    return int(min(MAX_RATE, max(MIN_RATE, width * height * fps * BITS_PER_PIXEL)))


def command(found: ffmpeg_fetch.Found, profile: Profile, width: int, height: int, fps: int, output: list[str]) -> list[str]:
    args = [str(found.ffmpeg), "-hide_banner", "-loglevel", "error", "-nostats", "-nostdin", *profile.before]
    args += ["-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{width}x{height}", "-r", str(fps), "-i", "pipe:0"]
    args += ["-an", "-sn", "-dn", "-vf", f"{TO_VIDEO_RANGE},{profile.chain}", *profile.codec]
    if profile.by_rate:
        args += ["-b:v", str(bitrate(width, height, fps))]
    args += [*TAGS, *output]
    return args


def _key(found: ffmpeg_fetch.Found) -> tuple | None:
    try:
        info = found.ffmpeg.stat()
    except OSError:
        return None
    return (str(found.ffmpeg), info.st_mtime_ns, info.st_size)


def _listed(found: ffmpeg_fetch.Found) -> set[str]:
    try:
        done = subprocess.run(
            [str(found.ffmpeg), "-hide_banner", "-encoders"], capture_output=True, text=True, timeout=LIST_SECONDS, stdin=subprocess.DEVNULL,
            env=ffmpeg_fetch.run_env(found.libs), creationflags=ffmpeg_fetch.NO_WINDOW, check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return set()
    return set(LISTED.findall(done.stdout)) if done.returncode == 0 else set()


def _works(found: ffmpeg_fetch.Found, profile: Profile) -> bool:
    args = command(found, profile, PROBE_WIDTH, PROBE_HEIGHT, PROBE_FPS, ["-f", "null", "-"])
    sample = bytes(PROBE_WIDTH * PROBE_HEIGHT * 4 * PROBE_FRAMES)
    try:
        done = subprocess.run(
            args, input=sample, capture_output=True, timeout=PROBE_SECONDS, env=ffmpeg_fetch.run_env(found.libs),
            creationflags=ffmpeg_fetch.NO_WINDOW, check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        log.info("%s did not finish its test encode: %s", profile.name, exc)
        return False
    if done.returncode != 0:
        lines = done.stderr.decode("utf-8", "replace").strip().splitlines()
        log.info("%s cannot encode here: %s", profile.name, lines[-1] if lines else "no message")
    return done.returncode == 0


def _probe(found: ffmpeg_fetch.Found) -> Profile | None:
    listed = _listed(found)
    lgpl = found.source == "shared"
    for profile in PROFILES:
        if profile.name == "libx264" and lgpl:
            continue
        if profile.name in listed and _works(found, profile):
            log.info("video encoding through %s (%s)", profile.name, Path(found.ffmpeg).name)
            return profile
    log.info("this ffmpeg has no H.264 encoder that works here")
    return None


def selected() -> tuple[ffmpeg_fetch.Found, Profile] | None:
    found = ffmpeg_fetch.locate()
    if found is None:
        return None
    key = _key(found)
    if key is None:
        return None
    with _guard:
        known = key in _chosen
        profile = _chosen.get(key)
    if not known:
        with _probing:
            with _guard:
                known = key in _chosen
                profile = _chosen.get(key)
            if not known:
                profile = _probe(found)
                with _guard:
                    _chosen[key] = profile
    return (found, profile) if profile is not None else None


def capability() -> dict:
    choice = selected()
    return {"engine": choice is not None, "encoder": choice[1].name if choice else None}


def warm() -> None:
    try:
        selected()
    except Exception:
        log.warning("the video encoder probe failed", exc_info=True)
